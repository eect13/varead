import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  assignTabToPaneUnique,
  closePaneState,
  DESK_PANE_ORDER,
  getPaneSwapTargets,
  reconcileDeskPaneTabs,
  resolveTabSelection,
  swapPaneState,
  type SplitDirection,
} from '../data/deskPanes';
import type { DeskMode, PaneId, TabState, VirtualBookPageMap } from '../types/reader';

export interface NavHistoryEntry {
  docId: string;
  page: number;
  bookPage?: number;
}

export type PaneNavHistory = Record<PaneId, { back: NavHistoryEntry[]; forward: NavHistoryEntry[] }>;

interface UseDeskPanesOptions {
  tabs: TabState[];
  windowWidth: number;
  bookPages: Partial<Record<PaneId, number>>;
  setBookPages: React.Dispatch<React.SetStateAction<Partial<Record<PaneId, number>>>>;
  measuredPageMaps: Partial<Record<PaneId, { docId: string; map: VirtualBookPageMap }>>;
  setMeasuredPageMaps: React.Dispatch<
    React.SetStateAction<Partial<Record<PaneId, { docId: string; map: VirtualBookPageMap }>>>
  >;
  effectiveScales: Record<PaneId, number>;
  setEffectiveScales: React.Dispatch<React.SetStateAction<Record<PaneId, number>>>;
  searchOpenPane: PaneId | null;
  setSearchOpenPane: React.Dispatch<React.SetStateAction<PaneId | null>>;
  pushToast: (text: string, isError?: boolean) => void;
}

export function useDeskPanes({
  tabs,
  windowWidth,
  bookPages,
  setBookPages,
  measuredPageMaps,
  setMeasuredPageMaps,
  effectiveScales,
  setEffectiveScales,
  searchOpenPane,
  setSearchOpenPane,
  pushToast,
}: UseDeskPanesOptions) {
  const [deskMode, setDeskMode] = useState<DeskMode>(1);
  const [splitDirection, setSplitDirection] = useState<SplitDirection>('horizontal');
  const [splitRatio, setSplitRatio] = useState(0.5);
  const [isResizingSplit, setIsResizingSplit] = useState(false);
  const [focusedPane, setFocusedPane] = useState<PaneId>('pane-1');
  const [draggingPaneId, setDraggingPaneId] = useState<PaneId | null>(null);
  const [paneTabIds, setPaneTabIds] = useState<Record<PaneId, string | null>>({
    'pane-1': null,
    'pane-2': null,
    'pane-3': null,
    'pane-4': null,
  });

  const navHistoryRef = useRef<PaneNavHistory>({
    'pane-1': { back: [], forward: [] },
    'pane-2': { back: [], forward: [] },
    'pane-3': { back: [], forward: [] },
    'pane-4': { back: [], forward: [] },
  });

  useEffect(() => {
    const clearDrag = () => setDraggingPaneId(null);
    window.addEventListener('dragend', clearDrag);
    return () => window.removeEventListener('dragend', clearDrag);
  }, []);

  const effectiveDeskCount: DeskMode = useMemo(() => {
    if (tabs.length === 0 || windowWidth < 760) return 1;
    if (windowWidth < 1080) return Math.min(deskMode, 2) as DeskMode;
    return deskMode;
  }, [deskMode, windowWidth, tabs.length]);

  const activePaneIds = useMemo(
    () => DESK_PANE_ORDER.slice(0, effectiveDeskCount),
    [effectiveDeskCount]
  );

  const tabPaneBadges = useMemo<Record<string, string>>(() => {
    if (effectiveDeskCount <= 1) return {};
    const badges: Record<string, string> = {};
    activePaneIds.forEach((pid, idx) => {
      const tid = paneTabIds[pid];
      if (tid) badges[tid] = `P${idx + 1}`;
    });
    return badges;
  }, [effectiveDeskCount, activePaneIds, paneTabIds]);

  const clearPaneMeasurementCache = useCallback(
    (paneId: PaneId) => {
      setBookPages((prev) => {
        if (!(paneId in prev)) return prev;
        const next = { ...prev };
        delete next[paneId];
        return next;
      });
      setMeasuredPageMaps((prev) => {
        if (!(paneId in prev)) return prev;
        const next = { ...prev };
        delete next[paneId];
        return next;
      });
    },
    [setBookPages, setMeasuredPageMaps]
  );

  const selectTabInDesk = useCallback(
    (tabId: string, targetPane: PaneId = focusedPane) => {
      const res = resolveTabSelection(paneTabIds, activePaneIds, targetPane, tabId);
      setFocusedPane(res.focusedPane);
      if (!res.switchedFocusOnly) {
        setPaneTabIds(res.paneTabIds);
        clearPaneMeasurementCache(targetPane);
      }
    },
    [paneTabIds, activePaneIds, focusedPane, clearPaneMeasurementCache]
  );

  const swapTwoPanes = useCallback(
    (paneA: PaneId, paneB: PaneId, options?: { focusTarget?: PaneId; toastLabel?: string }) => {
      if (paneA === paneB) return;
      if (paneTabIds[paneA] === paneTabIds[paneB]) {
        pushToast('Both panes already show the same tab — open or drag another tab to compare.');
        return;
      }
      const next = swapPaneState(
        {
          deskMode,
          paneTabIds,
          bookPages,
          measuredPageMaps,
          effectiveScales,
          searchOpenPane,
          focusedPane,
        },
        paneA,
        paneB,
        { focusTarget: options?.focusTarget }
      );
      const tmpHist = navHistoryRef.current[paneA];
      navHistoryRef.current[paneA] = navHistoryRef.current[paneB];
      navHistoryRef.current[paneB] = tmpHist;

      setPaneTabIds(next.paneTabIds);
      setBookPages(next.bookPages);
      setMeasuredPageMaps(next.measuredPageMaps);
      setEffectiveScales(next.effectiveScales);
      setSearchOpenPane(next.searchOpenPane);
      setFocusedPane(next.focusedPane);
      if (options?.toastLabel) pushToast(options.toastLabel);
    },
    [
      deskMode,
      paneTabIds,
      bookPages,
      measuredPageMaps,
      effectiveScales,
      searchOpenPane,
      focusedPane,
      pushToast,
      setBookPages,
      setMeasuredPageMaps,
      setEffectiveScales,
      setSearchOpenPane,
    ]
  );

  const handleSwapPaneDirection = useCallback(
    (paneId: PaneId, axis: 'horizontal' | 'vertical') => {
      const idx = activePaneIds.indexOf(paneId);
      if (effectiveDeskCount < 2 || idx === -1) return;
      const targets = getPaneSwapTargets(effectiveDeskCount, paneId, splitDirection);
      const partnerPane = axis === 'horizontal' ? targets.horizontal : targets.vertical;
      if (!partnerPane) return;
      const partnerIdx = activePaneIds.indexOf(partnerPane);
      if (partnerIdx === -1) return;
      const arrow = axis === 'vertical' ? '↕' : '↔';
      swapTwoPanes(paneId, partnerPane, {
        toastLabel: `Swapped Pane ${idx + 1} ${arrow} Pane ${partnerIdx + 1}`,
      });
    },
    [effectiveDeskCount, activePaneIds, splitDirection, swapTwoPanes]
  );

  const handleToggleSplitDirection = useCallback(() => {
    const next: SplitDirection = splitDirection === 'horizontal' ? 'vertical' : 'horizontal';
    setSplitDirection(next);
    pushToast(next === 'vertical' ? 'Split stacked Top / Bottom' : 'Split side-by-side Left / Right');
  }, [splitDirection, pushToast]);

  const handleClosePane = useCallback(
    (paneId: PaneId) => {
      if (effectiveDeskCount <= 1) return;
      const remaining = activePaneIds.filter((pid) => pid !== paneId);
      const nextHistory: PaneNavHistory = {
        'pane-1': { back: [], forward: [] },
        'pane-2': { back: [], forward: [] },
        'pane-3': { back: [], forward: [] },
        'pane-4': { back: [], forward: [] },
      };
      remaining.forEach((oldPid, idx) => {
        nextHistory[DESK_PANE_ORDER[idx]] = navHistoryRef.current[oldPid];
      });
      navHistoryRef.current = nextHistory;

      const next = closePaneState(
        {
          deskMode,
          paneTabIds,
          bookPages,
          measuredPageMaps,
          effectiveScales,
          searchOpenPane,
          focusedPane,
        },
        activePaneIds,
        paneId
      );
      setDeskMode(next.deskMode);
      setPaneTabIds(next.paneTabIds);
      setBookPages(next.bookPages);
      setMeasuredPageMaps(next.measuredPageMaps);
      setEffectiveScales(next.effectiveScales);
      setSearchOpenPane(next.searchOpenPane);
      setFocusedPane(next.focusedPane);
    },
    [
      effectiveDeskCount,
      activePaneIds,
      deskMode,
      paneTabIds,
      bookPages,
      measuredPageMaps,
      effectiveScales,
      searchOpenPane,
      focusedPane,
      setBookPages,
      setMeasuredPageMaps,
      setEffectiveScales,
      setSearchOpenPane,
    ]
  );

  const applyDeskMode = useCallback(
    (nextMode: DeskMode) => {
      if (nextMode > 1 && tabs.length === 0) {
        pushToast('Open a document first to use the multi-pane Reading Desk.');
        return;
      }
      const nextAssignments = reconcileDeskPaneTabs(paneTabIds, tabs, nextMode);
      setDeskMode(nextMode);
      setPaneTabIds(nextAssignments);
      if (nextMode === 1) {
        setFocusedPane('pane-1');
        return;
      }
      const nextActiveIds = DESK_PANE_ORDER.slice(0, nextMode);
      if (!nextActiveIds.includes(focusedPane)) {
        setFocusedPane('pane-1');
      }
      if (windowWidth < 760) {
        pushToast('Widen window to 760px+ for multi-pane desk');
      } else if (nextMode >= 3 && windowWidth < 1080) {
        pushToast('Showing 2 panes here — widen window to 1080px+ for 3–4 panes');
      }
    },
    [tabs, paneTabIds, focusedPane, windowWidth, pushToast]
  );

  const handleAssignOrSwapTabDrop = useCallback(
    (draggedTabId: string, targetPane: PaneId) => {
      if (paneTabIds[targetPane] === draggedTabId) {
        setFocusedPane(targetPane);
        return;
      }
      const sourcePane = activePaneIds.find((p) => p !== targetPane && paneTabIds[p] === draggedTabId);
      if (sourcePane) {
        const sIdx = activePaneIds.indexOf(sourcePane);
        const tIdx = activePaneIds.indexOf(targetPane);
        swapTwoPanes(sourcePane, targetPane, {
          focusTarget: targetPane,
          toastLabel: `Swapped Pane ${sIdx + 1} ↔ Pane ${tIdx + 1}`,
        });
        return;
      }
      setPaneTabIds((prev) => assignTabToPaneUnique(prev, targetPane, draggedTabId));
      clearPaneMeasurementCache(targetPane);
      setFocusedPane(targetPane);
    },
    [activePaneIds, paneTabIds, swapTwoPanes, clearPaneMeasurementCache]
  );

  const handleDropPaneOnPane = useCallback(
    (sourcePane: PaneId, targetPane: PaneId) => {
      setDraggingPaneId(null);
      if (sourcePane === targetPane) return;
      const sIdx = activePaneIds.indexOf(sourcePane);
      const tIdx = activePaneIds.indexOf(targetPane);
      if (sIdx === -1 || tIdx === -1) return;
      swapTwoPanes(sourcePane, targetPane, {
        focusTarget: targetPane,
        toastLabel: `Swapped Pane ${sIdx + 1} ↔ Pane ${tIdx + 1}`,
      });
    },
    [activePaneIds, swapTwoPanes]
  );

  return {
    deskMode,
    setDeskMode,
    splitDirection,
    setSplitDirection,
    splitRatio,
    setSplitRatio,
    isResizingSplit,
    setIsResizingSplit,
    focusedPane,
    setFocusedPane,
    draggingPaneId,
    setDraggingPaneId,
    paneTabIds,
    setPaneTabIds,
    effectiveDeskCount,
    activePaneIds,
    tabPaneBadges,
    navHistoryRef,
    clearPaneMeasurementCache,
    selectTabInDesk,
    swapTwoPanes,
    handleSwapPaneDirection,
    handleToggleSplitDirection,
    handleClosePane,
    applyDeskMode,
    handleAssignOrSwapTabDrop,
    handleDropPaneOnPane,
  };
}
