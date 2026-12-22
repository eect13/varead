import type { DeskMode, PaneId, VirtualBookPageMap } from '../types/reader';

export const DESK_PANE_ORDER: PaneId[] = ['pane-1', 'pane-2', 'pane-3', 'pane-4'];

export type SplitDirection = 'horizontal' | 'vertical';

export interface PaneSwapTargets {
  horizontal: PaneId | null;
  vertical: PaneId | null;
  horizontalLabel?: string;
  verticalLabel?: string;
}

/**
 * Returns the exact spatial Left/Right (`horizontal`) and Top/Bottom (`vertical`)
 * swap neighbors for a given pane across all 1–4 pane Reading Desk layouts so
 * swapping never jumps diagonally.
 */
export function getPaneSwapTargets(
  deskMode: DeskMode,
  paneId: PaneId,
  splitDirection: SplitDirection = 'horizontal'
): PaneSwapTargets {
  if (deskMode === 1) {
    return { horizontal: null, vertical: null };
  }
  if (deskMode === 2) {
    if (splitDirection === 'vertical') {
      return paneId === 'pane-1'
        ? { horizontal: null, vertical: 'pane-2', verticalLabel: 'Swap Top ↕ Bottom (P1 ↕ P2)' }
        : { horizontal: null, vertical: 'pane-1', verticalLabel: 'Swap Top ↕ Bottom (P2 ↕ P1)' };
    }
    return paneId === 'pane-1'
      ? { horizontal: 'pane-2', vertical: null, horizontalLabel: 'Swap Left ↔ Right (P1 ↔ P2)' }
      : { horizontal: 'pane-1', vertical: null, horizontalLabel: 'Swap Left ↔ Right (P2 ↔ P1)' };
  }
  if (deskMode === 3) {
    switch (paneId) {
      case 'pane-1':
        return { horizontal: 'pane-2', vertical: null, horizontalLabel: 'Swap with Right (P1 ↔ P2)' };
      case 'pane-2':
        return {
          horizontal: 'pane-1',
          vertical: 'pane-3',
          horizontalLabel: 'Swap Left (P2 ↔ P1)',
          verticalLabel: 'Swap Down (P2 ↕ P3)',
        };
      case 'pane-3':
        return {
          horizontal: 'pane-1',
          vertical: 'pane-2',
          horizontalLabel: 'Swap Left (P3 ↔ P1)',
          verticalLabel: 'Swap Up (P3 ↕ P2)',
        };
      default:
        return { horizontal: null, vertical: null };
    }
  }
  // 4-pane 2×2 grid: [P1 | P2] / [P3 | P4]
  switch (paneId) {
    case 'pane-1':
      return {
        horizontal: 'pane-2',
        vertical: 'pane-3',
        horizontalLabel: 'Swap Right (P1 ↔ P2)',
        verticalLabel: 'Swap Down (P1 ↕ P3)',
      };
    case 'pane-2':
      return {
        horizontal: 'pane-1',
        vertical: 'pane-4',
        horizontalLabel: 'Swap Left (P2 ↔ P1)',
        verticalLabel: 'Swap Down (P2 ↕ P4)',
      };
    case 'pane-3':
      return {
        horizontal: 'pane-4',
        vertical: 'pane-1',
        horizontalLabel: 'Swap Right (P3 ↔ P4)',
        verticalLabel: 'Swap Up (P3 ↕ P1)',
      };
    case 'pane-4':
      return {
        horizontal: 'pane-3',
        vertical: 'pane-2',
        horizontalLabel: 'Swap Left (P4 ↔ P3)',
        verticalLabel: 'Swap Up (P4 ↕ P2)',
      };
  }
}

export interface DeskMultiPaneState {
  deskMode: DeskMode;
  paneTabIds: Record<PaneId, string | null>;
  bookPages: Partial<Record<PaneId, number>>;
  measuredPageMaps: Partial<Record<PaneId, { docId: string; map: VirtualBookPageMap }>>;
  effectiveScales: Record<PaneId, number>;
  searchOpenPane: PaneId | null;
  focusedPane: PaneId;
}

function swapRecordKey<T>(
  record: Partial<Record<PaneId, T>>,
  a: PaneId,
  b: PaneId
): Partial<Record<PaneId, T>> {
  const next = { ...record };
  const valA = record[a];
  const valB = record[b];
  if (valB === undefined) delete next[a];
  else next[a] = valB;
  if (valA === undefined) delete next[b];
  else next[b] = valA;
  return next;
}

/**
 * Atomically swaps ALL per-pane state between `paneA` and `paneB`
 * (assigned tab, virtual book page, measured page map, effective scale,
 * open search bar, and active focus).
 */
export function swapPaneState(
  state: DeskMultiPaneState,
  paneA: PaneId,
  paneB: PaneId,
  options?: { focusTarget?: PaneId }
): DeskMultiPaneState {
  if (paneA === paneB) return state;

  const paneTabIds: Record<PaneId, string | null> = {
    ...state.paneTabIds,
    [paneA]: state.paneTabIds[paneB],
    [paneB]: state.paneTabIds[paneA],
  };

  const bookPages = swapRecordKey(state.bookPages, paneA, paneB);
  const measuredPageMaps = swapRecordKey(state.measuredPageMaps, paneA, paneB);

  const effectiveScales: Record<PaneId, number> = {
    ...state.effectiveScales,
    [paneA]: state.effectiveScales[paneB] ?? 1,
    [paneB]: state.effectiveScales[paneA] ?? 1,
  };

  const searchOpenPane: PaneId | null =
    state.searchOpenPane === paneA
      ? paneB
      : state.searchOpenPane === paneB
        ? paneA
        : state.searchOpenPane;

  const focusedPane: PaneId =
    options?.focusTarget ??
    (state.focusedPane === paneA
      ? paneB
      : state.focusedPane === paneB
        ? paneA
        : state.focusedPane);

  return {
    ...state,
    paneTabIds,
    bookPages,
    measuredPageMaps,
    effectiveScales,
    searchOpenPane,
    focusedPane,
  };
}

/**
 * Closes the specific `paneToClose` and compacts all remaining active panes
 * left-to-right into `pane-1..pane-N`, preserving each surviving pane's tab,
 * virtual page, measured page map, effective scale, search state, and focus.
 */
export function closePaneState(
  state: DeskMultiPaneState,
  activePaneIds: PaneId[],
  paneToClose: PaneId
): DeskMultiPaneState {
  if (activePaneIds.length <= 1 || !activePaneIds.includes(paneToClose)) {
    return state;
  }

  const remaining = activePaneIds.filter((pid) => pid !== paneToClose);
  const oldToNew = new Map<PaneId, PaneId>();

  const paneTabIds: Record<PaneId, string | null> = {
    'pane-1': null,
    'pane-2': null,
    'pane-3': null,
    'pane-4': null,
  };
  const bookPages: Partial<Record<PaneId, number>> = {};
  const measuredPageMaps: Partial<Record<PaneId, { docId: string; map: VirtualBookPageMap }>> = {};
  const effectiveScales: Record<PaneId, number> = {
    'pane-1': 1,
    'pane-2': 1,
    'pane-3': 1,
    'pane-4': 1,
  };

  remaining.forEach((oldPid, idx) => {
    const newPid = DESK_PANE_ORDER[idx];
    oldToNew.set(oldPid, newPid);
    paneTabIds[newPid] = state.paneTabIds[oldPid];
    if (state.bookPages[oldPid] !== undefined) bookPages[newPid] = state.bookPages[oldPid];
    if (state.measuredPageMaps[oldPid] !== undefined) {
      measuredPageMaps[newPid] = state.measuredPageMaps[oldPid];
    }
    effectiveScales[newPid] = state.effectiveScales[oldPid] ?? 1;
  });

  const searchOpenPane: PaneId | null =
    state.searchOpenPane && oldToNew.has(state.searchOpenPane)
      ? oldToNew.get(state.searchOpenPane)!
      : null;

  const focusedPane: PaneId =
    oldToNew.get(state.focusedPane) ?? 'pane-1';

  return {
    deskMode: Math.max(1, remaining.length) as DeskMode,
    paneTabIds,
    bookPages,
    measuredPageMaps,
    effectiveScales,
    searchOpenPane,
    focusedPane,
  };
}

/**
 * Assigns `tabId` to `targetPane` while clearing it from every other slot across
 * `pane-1..pane-4`, guaranteeing no `tabId` is ever duplicated across panes.
 */
export function assignTabToPaneUnique(
  paneTabIds: Record<PaneId, string | null>,
  targetPane: PaneId,
  tabId: string | null
): Record<PaneId, string | null> {
  const next: Record<PaneId, string | null> = { ...paneTabIds };
  if (tabId !== null) {
    for (const pid of DESK_PANE_ORDER) {
      if (pid !== targetPane && next[pid] === tabId) {
        next[pid] = null;
      }
    }
  }
  next[targetPane] = tabId;
  return next;
}

export interface TabSelectionResolution {
  paneTabIds: Record<PaneId, string | null>;
  focusedPane: PaneId;
  switchedFocusOnly: boolean;
}

/**
 * Resolves selecting `tabId` for `targetPane`:
 * - If `tabId` is already visible in an active pane, focus that pane instead of duplicating it.
 * - Otherwise assign `tabId` uniquely to `targetPane` and focus `targetPane`.
 */
export function resolveTabSelection(
  paneTabIds: Record<PaneId, string | null>,
  activePaneIds: PaneId[],
  targetPane: PaneId,
  tabId: string
): TabSelectionResolution {
  const ownerPane = activePaneIds.find((pid) => paneTabIds[pid] === tabId);
  if (ownerPane) {
    return {
      paneTabIds,
      focusedPane: ownerPane,
      switchedFocusOnly: true,
    };
  }
  return {
    paneTabIds: assignTabToPaneUnique(paneTabIds, targetPane, tabId),
    focusedPane: targetPane,
    switchedFocusOnly: false,
  };
}

/**
 * Reconciles pane assignments when switching Reading Desk modes (1–4 panes):
 * - Deduplicates any shared `tabId` across active and inactive slots.
 * - Preserves valid existing unique active assignments.
 * - Fills empty active slots strictly from unused existing tabs (preferring distinct docs).
 * - Leaves remaining slots `null` (Empty pane) and NEVER clones duplicate tabs.
 */
export function reconcileDeskPaneTabs(
  paneTabIds: Record<PaneId, string | null>,
  tabs: Array<{ tabId: string; docId: string }>,
  nextMode: DeskMode
): Record<PaneId, string | null> {
  const next: Record<PaneId, string | null> = {
    'pane-1': null,
    'pane-2': null,
    'pane-3': null,
    'pane-4': null,
  };
  const validTabMap = new Map(tabs.map((t) => [t.tabId, t]));
  const usedTabIds = new Set<string>();
  const usedDocIds = new Set<string>();
  const activeIds = DESK_PANE_ORDER.slice(0, nextMode);

  // Pass 1: preserve valid unique assignments in active panes
  for (const pid of activeIds) {
    const tid = paneTabIds[pid];
    if (!tid || usedTabIds.has(tid)) continue;
    const tab = validTabMap.get(tid);
    if (!tab) continue;
    next[pid] = tid;
    usedTabIds.add(tid);
    usedDocIds.add(tab.docId);
  }

  // Pass 2: fill empty active slots strictly from unused existing tabs
  for (const pid of activeIds) {
    if (next[pid] !== null) continue;
    const candidate =
      tabs.find((t) => !usedTabIds.has(t.tabId) && !usedDocIds.has(t.docId)) ??
      tabs.find((t) => !usedTabIds.has(t.tabId));
    if (candidate) {
      next[pid] = candidate.tabId;
      usedTabIds.add(candidate.tabId);
      usedDocIds.add(candidate.docId);
    }
  }

  // Pass 3: keep inactive pane slots clean (valid & not already used anywhere)
  for (const pid of DESK_PANE_ORDER.slice(nextMode)) {
    const tid = paneTabIds[pid];
    if (!tid || usedTabIds.has(tid) || !validTabMap.has(tid)) continue;
    next[pid] = tid;
    usedTabIds.add(tid);
  }

  return next;
}

/**
 * Updates pane assignments and focus when `closedTabId` is closed:
 * - Clears `closedTabId` from every pane slot (active or inactive).
 * - Fills vacated active panes only with remaining tabs not already visible in another active pane.
 * - Leaves vacated panes `null` (Empty pane) if all remaining tabs are already shown elsewhere.
 */
export function closeTabInDesk(
  paneTabIds: Record<PaneId, string | null>,
  activePaneIds: PaneId[],
  remainingTabs: Array<{ tabId: string }>,
  closedTabId: string,
  focusedPane: PaneId
): { paneTabIds: Record<PaneId, string | null>; focusedPane: PaneId } {
  let next: Record<PaneId, string | null> = { ...paneTabIds };
  for (const pid of DESK_PANE_ORDER) {
    if (next[pid] === closedTabId) {
      next[pid] = null;
    }
  }

  const activeUsed = new Set<string>();
  for (const pid of activePaneIds) {
    const tid = next[pid];
    if (tid) activeUsed.add(tid);
  }

  for (const pid of activePaneIds) {
    if (paneTabIds[pid] !== closedTabId) continue;
    const fallback = [...remainingTabs].reverse().find((t) => !activeUsed.has(t.tabId));
    if (fallback) {
      next = assignTabToPaneUnique(next, pid, fallback.tabId);
      activeUsed.add(fallback.tabId);
    }
  }

  const nextFocus: PaneId = next[focusedPane]
    ? focusedPane
    : activePaneIds.find((pid) => next[pid] !== null) ?? 'pane-1';

  return { paneTabIds: next, focusedPane: nextFocus };
}
