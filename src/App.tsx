import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Minimize2, SlidersHorizontal, Volume2 } from 'lucide-react';
import { AiSettingsModal } from './components/AiSettingsModal';
import { CommandPalette, NoteModal, PaletteAction } from './components/CommandPalette';
import { ContextMenu } from './components/ContextMenu';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HighlightPopover } from './components/HighlightPopover';
import { HomeGuide } from './components/HomeGuide';
import { PaneHeader } from './components/PaneHeader';
import { ReadAloudBar } from './components/ReadAloudBar';
import { ReaderPane } from './components/ReaderPane';
import { SettingsPopover } from './components/SettingsPopover';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { VareadLogo } from './components/VareadLogo';
import { VoiceSettingsModal } from './components/VoiceSettingsModal';
import { WordLookupCard } from './components/WordLookupCard';
import {
  assignTabToPaneUnique,
  closeTabInDesk,
  getPaneSwapTargets,
} from './data/deskPanes';
import { canStepFixedSpread, stepFixedSpreadPage } from './data/navigationDirection';
import { cyclePageFooterMode, PAGE_FOOTER_MODE_META } from './data/pageFooter';
import { installAudioUnlockListeners } from './data/pageTurnSound';
import { printReaderDocument } from './data/printDocument';
import { getTtsEngineSpec, resolveActiveTtsEngine } from './data/ttsEngines';
import { checkForVareadUpdate } from './data/updateChecker';
import type { OpenSessionState, TtsEngineId } from './types/reader';
import { bookPageToChapterTarget, chapterStartBookPage } from './data/virtualPages';
import { useDeskPanes } from './hooks/useDeskPanes';
import { isEditableTarget, useReaderShortcuts } from './hooks/useReaderShortcuts';
import { useTauriFileEvents } from './hooks/useTauriFileEvents';
import { parseLoadedDocument, releaseDocumentResources } from './parsers';
import { extractPdfPageText, startBackgroundPdfIndexing } from './parsers/pdfEngine';
import {
  checkFilesExist,
  exportMarkdownFile,
  exportTextFile,
  isTauriRuntime,
  loadAiApiKey,
  loadDocumentFromFile,
  loadDocumentFromPath,
  loadPersistedState,
  openDocumentPicker,
  saveAiApiKey,
  savePersistedState,
} from './platform/bridge';
import {
  Annotation,
  Bookmark,
  ContextMenuRequest,
  DEFAULT_PERSISTED_STATE,
  DeskMode,
  DocumentViewPrefs,
  EbookViewMode,
  HIGHLIGHT_META,
  HighlightColor,
  HighlightPopoverRequest,
  HighlightRect,
  PaneId,
  PersistedState,
  ReaderDocument,
  ReaderSettings,
  SidebarTab,
  TabState,
  ThemeMode,
  TtsConfig,
  ViewLayout,
  VirtualBookPageMap,
  VocabEntry,
  WordLookupRequest,
  toRecentRecord,
} from './types/reader';

interface ToastItem {
  id: number;
  text: string;
  isError?: boolean;
  undoLabel?: string;
  onUndo?: () => void;
}

const PANE_ORDER: PaneId[] = ['pane-1', 'pane-2', 'pane-3', 'pane-4'];

function makeTab(
  doc: ReaderDocument,
  page = 1,
  ebookMode: EbookViewMode = 'paginated',
  savedPrefs?: DocumentViewPrefs
): TabState {
  const isReflowable = Boolean(
    doc.chapters && doc.format !== 'pdf' && doc.format !== 'cbz' && doc.format !== 'cbt'
  );
  const defaultLayout: ViewLayout = isReflowable
    ? ebookMode === 'scroll'
      ? 'continuous'
      : 'single'
    : 'single';
  return {
    tabId: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    docId: doc.id,
    title: doc.title,
    format: doc.format,
    currentPage: Math.max(1, Math.min(doc.totalPages, page)),
    zoom: savedPrefs ? Math.max(0.35, Math.min(3.0, savedPrefs.zoom)) : 1,
    fitMode: savedPrefs ? savedPrefs.fitMode : doc.format === 'pdf' ? 'width' : 'custom',
    layout: savedPrefs ? savedPrefs.layout : defaultLayout,
  };
}

export const App: React.FC = () => {
  const [docs, setDocs] = useState<Map<string, ReaderDocument>>(() => new Map());
  const [tabs, setTabs] = useState<TabState[]>([]);
  const [tauriDragging, setTauriDragging] = useState(false);
  const [missingPaths, setMissingPaths] = useState<Set<string>>(() => new Set());
  const [windowWidth, setWindowWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('library');
  const [zenMode, setZenMode] = useState(false);
  const [zenHintVisible, setZenHintVisible] = useState(false);
  const [ttsPlayPauseNonce, setTtsPlayPauseNonce] = useState(0);
  const [searchOpenPane, setSearchOpenPane] = useState<PaneId | null>(null);
  const [settingsAnchor, setSettingsAnchor] = useState<DOMRect | null>(null);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [voiceModalInitial, setVoiceModalInitial] = useState<{
    engine?: TtsEngineId;
    language?: string;
  } | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [bookPages, setBookPages] = useState<Partial<Record<PaneId, number>>>({});
  const [measuredPageMaps, setMeasuredPageMaps] = useState<
    Partial<Record<PaneId, { docId: string; map: VirtualBookPageMap }>>
  >({});
  const [bookTurnCommands, setBookTurnCommands] = useState<
    Partial<Record<PaneId, { delta: -1 | 1; nonce: number }>>
  >({});
  const sessionRestoredRef = useRef(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuRequest | null>(null);
  const [highlightPopover, setHighlightPopover] = useState<HighlightPopoverRequest | null>(null);
  const [wordLookup, setWordLookup] = useState<WordLookupRequest | null>(null);
  const [effectiveScales, setEffectiveScales] = useState<Record<PaneId, number>>({
    'pane-1': 1,
    'pane-2': 1,
    'pane-3': 1,
    'pane-4': 1,
  });
  const [noteModal, setNoteModal] = useState<{
    docId: string;
    docTitle: string;
    page: number;
    quote: string;
    rects?: HighlightRect[];
  } | null>(null);

  const [ttsState, setTtsState] = useState<{
    open: boolean;
    text: string;
    label: string;
    autoStart: boolean;
    nonce?: number;
  }>({ open: false, text: '', label: '', autoStart: false, nonce: 0 });
  const [activeTtsSentence, setActiveTtsSentence] = useState<string | null>(null);

  const [persisted, setPersisted] = useState<PersistedState>(DEFAULT_PERSISTED_STATE);
  const [hydrated, setHydrated] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const deskRef = useRef<HTMLDivElement>(null);
  const pdfIndexCancelsRef = useRef<Map<string, () => void>>(new Map());
  const openDocumentRef = useRef<(doc: ReaderDocument, options?: { targetPane?: PaneId; page?: number }) => void>(() => {});

  // Clean up any stale relative pathname left over in web preview (e.g. /06_Chapter02.xhtml)
  // and register capture-phase first-gesture Web Audio unlock for page-turn sounds.
  useEffect(() => {
    installAudioUnlockListeners();
    if (!isTauriRuntime() && window.location.pathname !== '/') {
      window.history.replaceState(null, '', '/');
    }
  }, []);

  // Load persisted state + OS Keychain / session AI API key + check missing recent files
  useEffect(() => {
    let active = true;
    Promise.all([loadPersistedState(), loadAiApiKey()]).then(
      async ([loaded, storedAiKey]) => {
        if (!active) return;
        setPersisted({
          ...loaded,
          settings: {
            ...loaded.settings,
            aiConfig: {
              ...loaded.settings.aiConfig,
              apiKey: storedAiKey,
            },
          },
        });
        setHydrated(true);

      const localPaths = loaded.recents
        .map((r) => r.path)
        .filter((p): p is string => Boolean(p));
      if (localPaths.length > 0 && isTauriRuntime()) {
        const statuses = await checkFilesExist(localPaths);
        if (!active) return;
        const missing = new Set<string>();
        for (const [p, exists] of Object.entries(statuses)) {
          if (!exists) missing.add(p);
        }
        setMissingPaths(missing);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Cancel all background PDF indexers on unmount
  useEffect(() => {
    const map = pdfIndexCancelsRef.current;
    return () => {
      for (const cancel of map.values()) cancel();
      map.clear();
    };
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', persisted.settings.theme);
  }, [persisted.settings.theme]);

  useEffect(() => {
    if (!hydrated) return;
    const timer = window.setTimeout(() => void savePersistedState(persisted), 260);
    return () => window.clearTimeout(timer);
  }, [persisted, hydrated]);

  useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const pushToast = useCallback(
    (text: string, isError = false, undo?: { label: string; onUndo: () => void }) => {
      const id = Date.now() + Math.random();
      setToasts((prev) => [
        ...prev.slice(-3),
        { id, text, isError, undoLabel: undo?.label, onUndo: undo?.onUndo },
      ]);
      const delay = undo ? 5000 : 3000;
      window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), delay);
    },
    []
  );

  const closeFloatingMenus = useCallback(() => {
    setContextMenu(null);
    setHighlightPopover(null);
    setSettingsAnchor(null);
    setWordLookup(null);
    setPaletteOpen(false);
  }, []);

  const {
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
  } = useDeskPanes({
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
  });

  useEffect(() => {
    if (tabs.length === 0) {
      setDeskMode(1);
      setFocusedPane('pane-1');
      setSearchOpenPane(null);
      setWordLookup(null);
      setTtsState((prev) => (prev.open ? { open: false, text: '', label: '', autoStart: false } : prev));
      setActiveTtsSentence(null);
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    }
  }, [tabs.length, setDeskMode, setFocusedPane]);

  const getTabForPane = useCallback(
    (paneId: PaneId): TabState | null => {
      const tid = paneTabIds[paneId];
      return tabs.find((t) => t.tabId === tid) ?? null;
    },
    [paneTabIds, tabs]
  );

  const focusedTab = getTabForPane(focusedPane) ?? getTabForPane('pane-1') ?? tabs[0] ?? null;
  const focusedDoc = focusedTab ? docs.get(focusedTab.docId) ?? null : null;

  const getEffectiveBookPageMap = useCallback(
    (paneId: PaneId, doc: ReaderDocument | null): VirtualBookPageMap | undefined => {
      if (!doc) return undefined;
      const measured = measuredPageMaps[paneId];
      if (measured && measured.docId === doc.id) return measured.map;
      return doc.bookPageMap;
    },
    [measuredPageMaps]
  );

  const handleMeasuredPageMap = useCallback(
    (paneId: PaneId, docId: string, map: VirtualBookPageMap) => {
      setMeasuredPageMaps((prev) => {
        const cur = prev[paneId];
        const sameAnchors = (() => {
          const a = cur?.map.anchorPages;
          const b = map.anchorPages;
          if (!a && !b) return true;
          if (!a || !b) return false;
          const aKeys = Object.keys(a);
          const bKeys = Object.keys(b);
          if (aKeys.length !== bKeys.length) return false;
          return aKeys.every((k) => a[k] === b[k]);
        })();
        if (
          cur &&
          cur.docId === docId &&
          cur.map.totalBookPages === map.totalBookPages &&
          cur.map.spans.length === map.spans.length &&
          cur.map.spans.every((s, idx) => s.pageCount === map.spans[idx]?.pageCount) &&
          sameAnchors
        ) {
          return prev;
        }
        return { ...prev, [paneId]: { docId, map } };
      });
    },
    []
  );

  const isCurrentBookmarked = useMemo(() => {
    if (!focusedTab || !focusedDoc) return false;
    const effMap = getEffectiveBookPageMap(focusedPane, focusedDoc);
    const useVP = Boolean(effMap && effMap.totalBookPages > focusedDoc.totalPages);
    const curBookPg = useVP
      ? bookPages[focusedPane] ?? chapterStartBookPage(effMap!, focusedTab.currentPage)
      : focusedTab.currentPage;
    return persisted.bookmarks.some((b) =>
      b.docId === focusedDoc.id &&
      (useVP ? (b.bookPage ?? b.page) === curBookPg : b.page === focusedTab.currentPage)
    );
  }, [persisted.bookmarks, focusedTab, focusedDoc, focusedPane, bookPages, getEffectiveBookPageMap]);

  // Keep Recent Documents cards synced with exact live book page counts & progress %
  useEffect(() => {
    if (!focusedDoc || !focusedTab) return;
    const effMap = getEffectiveBookPageMap(focusedPane, focusedDoc);
    const useVP = Boolean(effMap && effMap.totalBookPages > focusedDoc.totalPages);
    if (!useVP || !effMap) return;
    const curBookPg = bookPages[focusedPane] ?? chapterStartBookPage(effMap, focusedTab.currentPage);
    const totalBookPg = effMap.totalBookPages;
    setPersisted((prev) => {
      const idx = prev.recents.findIndex((r) => r.id === focusedDoc.id);
      if (idx === -1) return prev;
      const r = prev.recents[idx];
      if (r.lastBookPage === curBookPg && r.totalBookPages === totalBookPg) return prev;
      const nextRecents = [...prev.recents];
      nextRecents[idx] = { ...r, lastBookPage: curBookPg, totalBookPages: totalBookPg };
      return { ...prev, recents: nextRecents };
    });
  }, [focusedDoc, focusedTab, focusedPane, bookPages, getEffectiveBookPageMap]);

  const updateSettings = useCallback((patch: Partial<ReaderSettings>) => {
    setPersisted((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  }, []);

  const updateTtsConfig = useCallback((patch: Partial<TtsConfig>) => {
    setPersisted((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        ttsConfig: { ...prev.settings.ttsConfig, ...patch },
      },
    }));
  }, []);

  const handleCyclePageFooterMode = useCallback(() => {
    const nextMode = cyclePageFooterMode(persisted.settings.pageFooterMode);
    updateSettings({ pageFooterMode: nextMode });
    pushToast(PAGE_FOOTER_MODE_META[nextMode].toast);
  }, [persisted.settings.pageFooterMode, updateSettings, pushToast]);

  const updateTab = useCallback((tabId: string, updater: (t: TabState) => TabState) => {
    setTabs((prev) => prev.map((t) => (t.tabId === tabId ? updater(t) : t)));
  }, []);

  const handleReorderTabs = useCallback((fromIdx: number, toIdx: number) => {
    setTabs((prev) => {
      if (fromIdx < 0 || toIdx < 0 || fromIdx >= prev.length || toIdx >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  }, []);

  const handleScrollOffsetChange = useCallback((docId: string, page: number, ratio: number) => {
    const key = `${docId}:${page}`;
    setPersisted((prev) => ({
      ...prev,
      scrollOffsets: { ...prev.scrollOffsets, [key]: ratio },
    }));
  }, []);

  const openDocument = useCallback(
    (doc: ReaderDocument, options?: { targetPane?: PaneId; page?: number }) => {
      setDocs((prev) => {
        const next = new Map(prev);
        next.set(doc.id, doc);
        return next;
      });
      if (doc.path) {
        setMissingPaths((prev) => {
          if (!prev.has(doc.path!)) return prev;
          const next = new Set(prev);
          next.delete(doc.path!);
          return next;
        });
      }

      // Start background idle text indexing for large PDFs (pages 13..N)
      if (doc.format === 'pdf' && doc.totalPages > 12 && !pdfIndexCancelsRef.current.has(doc.id)) {
        const cancel = startBackgroundPdfIndexing(doc.id, 13, (pageNum, text) => {
          setDocs((prev) => {
            const existing = prev.get(doc.id);
            if (!existing) return prev;
            const nextIndexed = Math.max(existing.indexedPages ?? 12, pageNum);
            if (existing.pageTexts[pageNum - 1] === text && existing.indexedPages === nextIndexed) {
              return prev;
            }
            const nextTexts = [...existing.pageTexts];
            nextTexts[pageNum - 1] = text;
            const next = new Map(prev);
            next.set(doc.id, { ...existing, pageTexts: nextTexts, indexedPages: nextIndexed });
            return next;
          });
        });
        pdfIndexCancelsRef.current.set(doc.id, cancel);
      }

      const targetPage = options?.page ?? persisted.positions[doc.id] ?? 1;

      setPersisted((prev) => {
        const others = prev.recents.filter((r) => r.id !== doc.id);
        return {
          ...prev,
          recents: [toRecentRecord(doc, targetPage), ...others].slice(0, 30),
          positions: { ...prev.positions, [doc.id]: targetPage },
        };
      });

      const paneId = options?.targetPane ?? focusedPane ?? 'pane-1';
      const paneNum = PANE_ORDER.indexOf(paneId) + 1;
      if (paneNum > deskMode) setDeskMode(paneNum as DeskMode);

      const existing = tabs.find((t) => t.docId === doc.id);
      if (existing) {
        const effectiveActive = PANE_ORDER.slice(0, Math.max(effectiveDeskCount, paneNum));
        const otherActivePane = effectiveActive.find(
          (pid) => pid !== paneId && paneTabIds[pid] === existing.tabId
        );
        if (otherActivePane) {
          if (options?.page !== undefined) {
            updateTab(existing.tabId, (t) => ({
              ...t,
              currentPage: Math.max(1, Math.min(doc.totalPages, targetPage)),
            }));
          }
          if (options?.targetPane) {
            // Explicit "Send to Pane N" / drop moves or swaps the existing tab without cloning a duplicate
            swapTwoPanes(otherActivePane, paneId, { focusTarget: paneId });
            return;
          }
          // Already visible in another active pane: focus that pane directly instead of duplicating tabId
          setFocusedPane(otherActivePane);
          return;
        }
        updateTab(existing.tabId, (t) => ({
          ...t,
          currentPage: Math.max(1, Math.min(doc.totalPages, targetPage)),
        }));
        const changedPaneTab = paneTabIds[paneId] !== existing.tabId;
        setPaneTabIds((prev) => assignTabToPaneUnique(prev, paneId, existing.tabId));
        if (changedPaneTab) clearPaneMeasurementCache(paneId);
        setFocusedPane(paneId);
        return;
      }

      const newTab = makeTab(
        doc,
        targetPage,
        persisted.settings.ebookReadingMode ?? 'paginated',
        persisted.docViewPrefs?.[doc.id]
      );
      setTabs((prev) => [...prev, newTab]);
      setPaneTabIds((prev) => assignTabToPaneUnique(prev, paneId, newTab.tabId));
      clearPaneMeasurementCache(paneId);
      setFocusedPane(paneId);
    },
    [
      persisted.positions,
      persisted.docViewPrefs,
      persisted.settings.ebookReadingMode,
      tabs,
      effectiveDeskCount,
      paneTabIds,
      focusedPane,
      deskMode,
      updateTab,
      swapTwoPanes,
      clearPaneMeasurementCache,
    ]
  );

  // Keep latest openDocument reference for long-lived Tauri event listeners (prevents stale closures)
  openDocumentRef.current = openDocument;

  useTauriFileEvents({
    hydrated,
    openDocumentRef,
    pushToast,
    onDraggingChange: setTauriDragging,
  });

  const handleOpenPicker = useCallback(async () => {
    try {
      const raw = await openDocumentPicker();
      if (!raw) return;
      const parsed = await parseLoadedDocument(raw);
      openDocument(parsed);
      const warnCount = parsed.integrity && parsed.integrity.status !== 'ok' ? parsed.integrity.warnings.length : 0;
      pushToast(
        warnCount > 0
          ? `Opened "${parsed.title}" (${parsed.format.toUpperCase()} — recovered with ${warnCount} notice${warnCount === 1 ? '' : 's'})`
          : `Opened "${parsed.title}" (${parsed.format.toUpperCase()})`
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to open file', true);
    }
  }, [openDocument, pushToast]);

  const handleDropFile = useCallback(
    async (file: File, pane: PaneId) => {
      try {
        const raw = await loadDocumentFromFile(file);
        const parsed = await parseLoadedDocument(raw);
        openDocument(parsed, { targetPane: pane });
        const warnCount = parsed.integrity && parsed.integrity.status !== 'ok' ? parsed.integrity.warnings.length : 0;
        pushToast(
          warnCount > 0
            ? `Opened "${parsed.title}" (${parsed.format.toUpperCase()} — recovered with ${warnCount} notice${warnCount === 1 ? '' : 's'})`
            : `Opened "${parsed.title}" (${parsed.format.toUpperCase()})`
        );
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Unsupported or invalid file', true);
      }
    },
    [openDocument, pushToast]
  );

  const handleOpenDocById = useCallback(
    async (docId: string, paneIndex?: 2 | 3 | 4, page?: number) => {
      const targetPane = paneIndex ? PANE_ORDER[paneIndex - 1] : undefined;
      const loaded = docs.get(docId);
      if (loaded) {
        openDocument(loaded, { targetPane, page });
        return;
      }
      const recent = persisted.recents.find((r) => r.id === docId);
      if (recent?.path) {
        try {
          const raw = await loadDocumentFromPath(recent.path);
          const parsed = await parseLoadedDocument(raw);
          openDocument(parsed, { targetPane, page: page ?? recent.lastPage });
        } catch (err) {
          setMissingPaths((prev) => new Set(prev).add(recent.path!));
          pushToast(err instanceof Error ? err.message : 'Could not reopen local file', true);
        }
      } else {
        pushToast('Browser preview cannot reopen disk files after refresh — open it again via Open File.', true);
      }
    },
    [docs, persisted.recents, openDocument, pushToast]
  );

  const handleCloseTab = useCallback(
    (tabId: string) => {
      const target = tabs.find((t) => t.tabId === tabId);
      const remaining = tabs.filter((t) => t.tabId !== tabId);
      const closed = closeTabInDesk(paneTabIds, activePaneIds, remaining, tabId, focusedPane);
      setTabs(remaining);
      setPaneTabIds(closed.paneTabIds);
      setFocusedPane(closed.focusedPane);
      if (target) {
        const stillUsed = remaining.some((t) => t.docId === target.docId);
        const doc = docs.get(target.docId);
        if (!stillUsed && doc) {
          const cancelIdx = pdfIndexCancelsRef.current.get(doc.id);
          if (cancelIdx) {
            cancelIdx();
            pdfIndexCancelsRef.current.delete(doc.id);
          }
          releaseDocumentResources(doc);
          setDocs((prev) => {
            const next = new Map(prev);
            next.delete(doc.id);
            return next;
          });
        }
      }
    },
    [tabs, docs, paneTabIds, activePaneIds, focusedPane]
  );

  const handleCloseAllTabs = useCallback(() => {
    for (const cancel of pdfIndexCancelsRef.current.values()) cancel();
    pdfIndexCancelsRef.current.clear();
    for (const doc of docs.values()) releaseDocumentResources(doc);
    setDocs(new Map());
    setTabs([]);
    setPaneTabIds({
      'pane-1': null,
      'pane-2': null,
      'pane-3': null,
      'pane-4': null,
    });
  }, [docs]);

  const handleCloseOtherTabs = useCallback(
    (keepTabId: string) => {
      const keepTab = tabs.find((t) => t.tabId === keepTabId);
      const keepDocId = keepTab?.docId;
      for (const doc of docs.values()) {
        if (doc.id !== keepDocId) {
          const cancelIdx = pdfIndexCancelsRef.current.get(doc.id);
          if (cancelIdx) {
            cancelIdx();
            pdfIndexCancelsRef.current.delete(doc.id);
          }
          releaseDocumentResources(doc);
        }
      }
      setDocs((prev) => {
        const next = new Map<string, ReaderDocument>();
        if (keepDocId && prev.has(keepDocId)) {
          next.set(keepDocId, prev.get(keepDocId)!);
        }
        return next;
      });
      setTabs((prev) => prev.filter((t) => t.tabId === keepTabId));
      setPaneTabIds({
        'pane-1': keepTabId,
        'pane-2': null,
        'pane-3': null,
        'pane-4': null,
      });
      setDeskMode(1);
      setFocusedPane('pane-1');
    },
    [tabs, docs]
  );

  const handleDuplicateTab = useCallback(
    (tabId: string) => {
      const src = tabs.find((t) => t.tabId === tabId);
      if (!src) return;
      const emptyActivePane = activePaneIds.find((pid) => !paneTabIds[pid]);
      const targetPane = emptyActivePane ?? focusedPane;
      const clone: TabState = {
        ...src,
        tabId: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      };
      setTabs((prev) => [...prev, clone]);
      setPaneTabIds((prev) => assignTabToPaneUnique(prev, targetPane, clone.tabId));
      clearPaneMeasurementCache(targetPane);
      setFocusedPane(targetPane);
    },
    [tabs, activePaneIds, paneTabIds, focusedPane, clearPaneMeasurementCache]
  );

  const triggerBookTurn = useCallback((paneId: PaneId, delta: -1 | 1) => {
    setBookTurnCommands((prev) => ({
      ...prev,
      [paneId]: { delta, nonce: (prev[paneId]?.nonce ?? 0) + 1 },
    }));
  }, []);

  // Briefly peek the hover-top bar whenever entering Zen Mode so Exit is discoverable
  useEffect(() => {
    if (!zenMode) {
      setZenHintVisible(false);
      return;
    }
    setZenHintVisible(true);
    const id = window.setTimeout(() => setZenHintVisible(false), 2200);
    return () => window.clearTimeout(id);
  }, [zenMode]);

  const recordNavJump = useCallback(
    (paneId: PaneId, fromDocId: string, fromPage: number, fromBookPage?: number) => {
      const stack = navHistoryRef.current[paneId];
      const last = stack.back[stack.back.length - 1];
      if (last && last.docId === fromDocId && last.page === fromPage && last.bookPage === fromBookPage) {
        return;
      }
      stack.back.push({ docId: fromDocId, page: fromPage, bookPage: fromBookPage });
      if (stack.back.length > 30) stack.back.shift();
      stack.forward = [];
    },
    []
  );

  const handleRemoveRecent = useCallback((docId: string) => {
    setPersisted((prev) => ({
      ...prev,
      recents: prev.recents.filter((r) => r.id !== docId),
    }));
  }, []);

  const handleGoToPage = useCallback(
    (
      tabId: string,
      page: number,
      anchor?: string,
      targetScrollRatio?: number,
      startAtChapterEnd = false
    ) => {
      const targetTab = tabs.find((t) => t.tabId === tabId);
      if (!targetTab) return;
      const doc = docs.get(targetTab.docId);
      if (!doc) return;
      const clamped = Math.max(1, Math.min(doc.totalPages, page));
      updateTab(tabId, (t) => ({
        ...t,
        currentPage: clamped,
        activeAnchor: anchor,
        anchorNonce: anchor ? (t.anchorNonce ?? 0) + 1 : t.anchorNonce,
        targetScrollRatio,
        scrollNonce: targetScrollRatio !== undefined ? (t.scrollNonce ?? 0) + 1 : t.scrollNonce,
        startAtChapterEnd,
        chapterNavNonce: (t.chapterNavNonce ?? 0) + 1,
      }));
      const hostPane =
        PANE_ORDER.find((pid) => paneTabIds[pid] === tabId) ?? focusedPane;
      const effectiveMap = getEffectiveBookPageMap(hostPane, doc);
      if (effectiveMap) {
        const startPg = chapterStartBookPage(effectiveMap, clamped);
        const span = effectiveMap.spans.find((s) => s.chapterIndex === clamped);
        const resolvedBookPg =
          startAtChapterEnd && span
            ? span.endPage
            : targetScrollRatio !== undefined && span && span.pageCount > 1
              ? Math.min(span.endPage, startPg + Math.round(targetScrollRatio * (span.pageCount - 1)))
              : startPg;
        setBookPages((prev) => {
          const next = { ...prev };
          for (const pid of PANE_ORDER) {
            if (paneTabIds[pid] === tabId) next[pid] = resolvedBookPg;
          }
          return next;
        });
      }
      setPersisted((prev) => ({
        ...prev,
        positions: { ...prev.positions, [doc.id]: clamped },
        recents: prev.recents.map((r) =>
          r.id === doc.id ? { ...r, lastPage: clamped, lastOpenedAt: Date.now() } : r
        ),
      }));
    },
    [tabs, docs, updateTab, paneTabIds, focusedPane, getEffectiveBookPageMap]
  );

  const handleGoToDisplayPage = useCallback(
    (tabId: string, displayPage: number) => {
      const targetTab = tabs.find((t) => t.tabId === tabId);
      if (!targetTab) return;
      const doc = docs.get(targetTab.docId);
      if (!doc) return;
      const hostPane =
        PANE_ORDER.find((pid) => paneTabIds[pid] === tabId) ?? focusedPane;
      const effectiveMap = getEffectiveBookPageMap(hostPane, doc);
      if (effectiveMap && effectiveMap.totalBookPages > doc.totalPages) {
        const { chapterIndex, intraChapterRatio } = bookPageToChapterTarget(
          effectiveMap,
          displayPage
        );
        handleGoToPage(tabId, chapterIndex, undefined, intraChapterRatio);
        return;
      }
      handleGoToPage(tabId, displayPage);
    },
    [tabs, docs, paneTabIds, focusedPane, getEffectiveBookPageMap, handleGoToPage]
  );

  const handleStepFocusedPage = useCallback(
    (delta: -1 | 1, forceChapter = false) => {
      if (!focusedTab || !focusedDoc) return;
      const isReflowable = Boolean(
        focusedDoc.chapters &&
          focusedDoc.format !== 'pdf' &&
          focusedDoc.format !== 'cbz' &&
          focusedDoc.format !== 'cbt'
      );
      if (isReflowable) {
        if (forceChapter || persisted.settings.arrowNavMode === 'chapter') {
          handleGoToPage(focusedTab.tabId, focusedTab.currentPage + delta);
          return;
        }
        const isBookPaginated =
          (focusedTab.layout === 'single' || focusedTab.layout === 'spread') &&
          persisted.settings.writingMode !== 'vertical-rl';
        if (isBookPaginated) {
          triggerBookTurn(focusedPane, delta);
          return;
        }
        if (persisted.settings.writingMode === 'vertical-rl') {
          const sheet = document.querySelector<HTMLElement>(
            '[data-pane-focused="true"] .reflow-sheet.mode-vertical-rl'
          );
          const vp = document.querySelector<HTMLElement>(
            '[data-pane-focused="true"] .reader-viewport'
          );
          const scrollEl =
            sheet && sheet.scrollWidth > sheet.clientWidth + 10
              ? sheet
              : vp && vp.scrollWidth > vp.clientWidth + 10
                ? vp
                : null;
          if (scrollEl) {
            const maxLeft = Math.max(0, scrollEl.scrollWidth - scrollEl.clientWidth);
            const isVerticalContainer = scrollEl === sheet;
            const distFromStart = isVerticalContainer
              ? Math.abs(scrollEl.scrollLeft)
              : Math.max(0, maxLeft - scrollEl.scrollLeft);
            const distFromEnd = Math.max(0, maxLeft - distFromStart);
            const atEdge = delta > 0 ? distFromEnd <= 10 : distFromStart <= 10;
            if (!atEdge) {
              scrollEl.scrollBy({
                left: -delta * Math.round(scrollEl.clientWidth * 0.85),
                behavior: 'smooth',
              });
              return;
            }
          }
          handleGoToPage(focusedTab.tabId, focusedTab.currentPage + delta);
          return;
        }
        const effMap = getEffectiveBookPageMap(focusedPane, focusedDoc);
        if (effMap && effMap.totalBookPages > focusedDoc.totalPages) {
          const curBookPg =
            bookPages[focusedPane] ?? chapterStartBookPage(effMap, focusedTab.currentPage);
          const nextBookPg = Math.max(1, Math.min(effMap.totalBookPages, curBookPg + delta));
          handleGoToDisplayPage(focusedTab.tabId, nextBookPg);
          return;
        }
        const vp = document.querySelector<HTMLElement>('[data-pane-focused="true"] .reader-viewport');
        if (vp) {
          vp.scrollBy({ top: delta * Math.round(vp.clientHeight * 0.85), behavior: 'smooth' });
        }
        return;
      }
      if (focusedTab.layout === 'spread') {
        const nextPg = stepFixedSpreadPage(
          focusedTab.currentPage,
          focusedDoc.totalPages,
          delta,
          Boolean(persisted.settings.spreadCoverPage)
        );
        if (nextPg !== focusedTab.currentPage) handleGoToPage(focusedTab.tabId, nextPg);
        return;
      }
      handleGoToPage(focusedTab.tabId, focusedTab.currentPage + delta);
    },
    [
      focusedTab,
      focusedDoc,
      focusedPane,
      persisted.settings.arrowNavMode,
      persisted.settings.writingMode,
      persisted.settings.spreadCoverPage,
      bookPages,
      getEffectiveBookPageMap,
      handleGoToPage,
      handleGoToDisplayPage,
      triggerBookTurn,
    ]
  );

  const persistDocViewPrefs = useCallback(
    (docId: string, prefs: DocumentViewPrefs) => {
      setPersisted((prev) => ({
        ...prev,
        docViewPrefs: { ...(prev.docViewPrefs ?? {}), [docId]: prefs },
      }));
    },
    []
  );

  const handleSetZoom = useCallback(
    (tabId: string, nextZoom: number) => {
      const clamped = Math.max(0.35, Math.min(3.0, Number(nextZoom.toFixed(2))));
      const target = tabs.find((t) => t.tabId === tabId);
      updateTab(tabId, (t) => ({
        ...t,
        fitMode: 'custom',
        zoom: clamped,
      }));
      if (target) {
        persistDocViewPrefs(target.docId, {
          layout: target.layout,
          zoom: clamped,
          fitMode: 'custom',
        });
      }
    },
    [tabs, updateTab, persistDocViewPrefs]
  );

  const handleSetFit = useCallback(
    (tabId: string, fit: 'width' | 'page') => {
      const target = tabs.find((t) => t.tabId === tabId);
      updateTab(tabId, (t) => ({ ...t, fitMode: fit, zoom: 1 }));
      if (target) {
        persistDocViewPrefs(target.docId, {
          layout: target.layout,
          zoom: 1,
          fitMode: fit,
        });
      }
    },
    [tabs, updateTab, persistDocViewPrefs]
  );

  const handleSetLayout = useCallback(
    (tabId: string, layout: ViewLayout) => {
      const target = tabs.find((t) => t.tabId === tabId);
      updateTab(tabId, (t) => ({ ...t, layout }));
      if (target) {
        persistDocViewPrefs(target.docId, {
          layout,
          zoom: target.zoom,
          fitMode: target.fitMode,
        });
      }
    },
    [tabs, updateTab, persistDocViewPrefs]
  );

  const handleToggleBookmark = useCallback(() => {
    if (!focusedTab || !focusedDoc) return;
    const effMap = getEffectiveBookPageMap(focusedPane, focusedDoc);
    const useVP = Boolean(effMap && effMap.totalBookPages > focusedDoc.totalPages);
    const curBookPg = useVP
      ? bookPages[focusedPane] ?? chapterStartBookPage(effMap!, focusedTab.currentPage)
      : focusedTab.currentPage;
    const curRatio = persisted.scrollOffsets[`${focusedDoc.id}:${focusedTab.currentPage}`] ?? 0;

    setPersisted((prev) => {
      const exists = prev.bookmarks.find(
        (b) =>
          b.docId === focusedDoc.id &&
          (useVP ? (b.bookPage ?? b.page) === curBookPg : b.page === focusedTab.currentPage)
      );
      if (exists) {
        pushToast('Bookmark removed');
        return { ...prev, bookmarks: prev.bookmarks.filter((b) => b.id !== exists.id) };
      }
      const chLabel = focusedDoc.toc.find((item) => item.page === focusedTab.currentPage)?.label;
      const bm: Bookmark = {
        id: `bm-${Date.now()}`,
        docId: focusedDoc.id,
        docTitle: focusedDoc.title,
        page: focusedTab.currentPage,
        bookPage: useVP ? curBookPg : undefined,
        scrollRatio: useVP ? curRatio : undefined,
        label: useVP
          ? chLabel
            ? `Page ${curBookPg} · ${chLabel}`
            : `Page ${curBookPg}`
          : chLabel || `Page ${focusedTab.currentPage}`,
        createdAt: Date.now(),
      };
      pushToast(`Bookmarked page ${curBookPg}`);
      return { ...prev, bookmarks: [bm, ...prev.bookmarks] };
    });
  }, [focusedTab, focusedDoc, focusedPane, bookPages, persisted.scrollOffsets, getEffectiveBookPageMap, pushToast]);

  const handleCopyText = useCallback(
    async (text: string) => {
      try {
        await navigator.clipboard.writeText(text);
        pushToast('Copied to clipboard');
      } catch {
        pushToast('Clipboard permission blocked', true);
      }
    },
    [pushToast]
  );

  const handleCreateAnnotation = useCallback(
    (
      docId: string,
      docTitle: string,
      page: number,
      quote: string,
      note: string,
      color: HighlightColor,
      rects?: HighlightRect[]
    ) => {
      const ann: Annotation = {
        id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        docId,
        docTitle,
        page,
        quote: quote.slice(0, 600),
        note,
        color,
        rects,
        createdAt: Date.now(),
      };
      setPersisted((prev) => ({
        ...prev,
        annotations: [ann, ...prev.annotations],
      }));
      pushToast(`Saved ${HIGHLIGHT_META[color].label.toLowerCase()} highlight`);
    },
    [pushToast]
  );

  const handleUpdateAnnotation = useCallback(
    (id: string, patch: { note?: string; color?: HighlightColor }) => {
      setPersisted((prev) => ({
        ...prev,
        annotations: prev.annotations.map((a) => (a.id === id ? { ...a, ...patch } : a)),
      }));
      setHighlightPopover((cur) =>
        cur && cur.annotation.id === id
          ? { ...cur, annotation: { ...cur.annotation, ...patch } }
          : cur
      );
    },
    []
  );

  const handleDeleteAnnotation = useCallback(
    (id: string) => {
      const removed = persisted.annotations.find((a) => a.id === id);
      if (!removed) return;
      setPersisted((prev) => ({
        ...prev,
        annotations: prev.annotations.filter((a) => a.id !== id),
      }));
      setHighlightPopover((cur) => (cur && cur.annotation.id === id ? null : cur));
      pushToast('Highlight removed', false, {
        label: 'Undo',
        onUndo: () => {
          setPersisted((prev) => {
            if (prev.annotations.some((a) => a.id === removed.id)) return prev;
            return { ...prev, annotations: [removed, ...prev.annotations] };
          });
        },
      });
    },
    [persisted.annotations, pushToast]
  );

  const handleEffectiveScaleChange = useCallback((paneId: PaneId, scale: number) => {
    setEffectiveScales((prev) => {
      if (Math.abs((prev[paneId] ?? 1) - scale) < 0.005) return prev;
      return { ...prev, [paneId]: scale };
    });
  }, []);

  const handleSaveVocab = useCallback(
    (entry: Omit<VocabEntry, 'id' | 'createdAt'>) => {
      setPersisted((prev) => {
        if (prev.vocabulary.some((v) => v.lemma === entry.lemma)) return prev;
        const full: VocabEntry = {
          ...entry,
          id: `vocab-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          createdAt: Date.now(),
        };
        return { ...prev, vocabulary: [full, ...prev.vocabulary] };
      });
      pushToast(`Saved “${entry.word}” to Vocabulary`);
    },
    [pushToast]
  );

  const handleExportNotes = useCallback(async () => {
    if (persisted.annotations.length === 0) return;
    const lines = ['# Varead Highlights & Notes', '', `Exported on ${new Date().toLocaleString()}`, ''];
    for (const ann of persisted.annotations) {
      lines.push(`## ${ann.docTitle} (Page ${ann.page})`);
      lines.push(`> ${ann.quote.replace(/\n/g, '\n> ')}`, '');
      if (ann.note) lines.push(`**Note (${HIGHLIGHT_META[ann.color].label}):** ${ann.note}`, '');
    }
    const ok = await exportMarkdownFile('varead-notes.md', lines.join('\n'));
    if (ok) pushToast('Exported notes to varead-notes.md');
  }, [persisted.annotations, pushToast]);

  const handleExportVocabAnki = useCallback(async () => {
    if (persisted.vocabulary.length === 0) return;
    const esc = (s: string) => s.replace(/[\t\r\n]+/g, ' ').trim();
    const lines = persisted.vocabulary.map(
      (v) =>
        `${esc(v.word)}\t[${v.cefr}] ${esc(v.ipa)} (${esc(v.pos)}) — ${esc(v.definition)}<br/><i>${esc(v.contextSentence)}</i>\t${esc(v.docTitle)} p.${v.page}`
    );
    const ok = await exportTextFile(
      'varead-vocab-anki.tsv',
      lines.join('\n'),
      'text/tab-separated-values;charset=utf-8',
      'Anki TSV',
      'tsv'
    );
    if (ok) pushToast('Exported vocabulary to varead-vocab-anki.tsv');
  }, [persisted.vocabulary, pushToast]);

  const handleOpenTts = useCallback(
    async (customText?: string, label?: string, autoStart = false) => {
      if (customText) {
        setTtsState((prev) => ({
          open: true,
          text: customText,
          label: label || 'Selected text',
          autoStart,
          nonce: (prev.nonce ?? 0) + 1,
        }));
        return;
      }
      if (!focusedDoc || !focusedTab) return;
      let pageText = focusedDoc.pageTexts[focusedTab.currentPage - 1] || '';
      if (!pageText && focusedDoc.format === 'pdf') {
        pageText = await extractPdfPageText(focusedDoc.id, focusedTab.currentPage);
      }
      // In Book Paginated mode, start Read Aloud from the FIRST visible text node on screen (never jump back to Ch. start!)
      const effMap = getEffectiveBookPageMap(focusedPane, focusedDoc);
      const displayPg =
        effMap && effMap.totalBookPages > focusedDoc.totalPages
          ? bookPages[focusedPane] ?? chapterStartBookPage(effMap, focusedTab.currentPage)
          : focusedTab.currentPage;

      if (focusedDoc.chapters && typeof document !== 'undefined') {
        const colsEl = document.querySelector<HTMLElement>(
          '[data-pane-focused="true"] .reflow-book-columns'
        );
        const clipEl = colsEl?.closest<HTMLElement>('.reflow-book-clip');
        if (colsEl && clipEl) {
          const clipRect = clipEl.getBoundingClientRect();
          const walker = document.createTreeWalker(colsEl, NodeFilter.SHOW_TEXT);
          const range = document.createRange();
          const lines: string[] = [];
          let currentLineParts: string[] = [];
          let lastBlock: Element | null = null;
          let started = false;
          let node = walker.nextNode();
          while (node) {
            const val = node.textContent || '';
            if (val.trim()) {
              if (!started) {
                range.selectNodeContents(node);
                const rects = range.getClientRects();
                for (let i = 0; i < rects.length; i++) {
                  const r = rects[i];
                  if (
                    r.width > 0 &&
                    r.height > 0 &&
                    r.left >= clipRect.left - 8 &&
                    r.left < clipRect.right - 4 &&
                    r.bottom > clipRect.top + 4 &&
                    r.top < clipRect.bottom - 4
                  ) {
                    started = true;
                    break;
                  }
                }
              }
              if (started) {
                const block =
                  node.parentElement?.closest(
                    'p,h1,h2,h3,h4,h5,h6,li,blockquote,div,section,article,tr,dt,dd,figcaption,pre'
                  ) ?? null;
                if (lastBlock && block !== lastBlock && currentLineParts.length > 0) {
                  lines.push(currentLineParts.join(' ').replace(/\s+/g, ' ').trim());
                  currentLineParts = [];
                }
                lastBlock = block;
                currentLineParts.push(val.trim());
              }
            }
            node = walker.nextNode();
          }
          if (currentLineParts.length > 0) {
            lines.push(currentLineParts.join(' ').replace(/\s+/g, ' ').trim());
          }
          const visibleFromHere = lines.filter(Boolean).join('\n');
          if (visibleFromHere) {
            pageText = visibleFromHere;
          }
        }
      }

      setTtsState((prev) => ({
        open: true,
        text: pageText.trim() ? pageText : '',
        label: `${focusedDoc.title} · p.${displayPg}`,
        autoStart: false,
        nonce: (prev.nonce ?? 0) + 1,
      }));
    },
    [focusedDoc, focusedTab, focusedPane, bookPages, getEffectiveBookPageMap]
  );

  const handleAdvanceTtsNextPage = useCallback(async (): Promise<boolean> => {
    if (!focusedDoc || !focusedTab) return false;
    for (let nextPage = focusedTab.currentPage + 1; nextPage <= focusedDoc.totalPages; nextPage++) {
      let nextText = focusedDoc.pageTexts[nextPage - 1] || '';
      if (!nextText && focusedDoc.format === 'pdf') {
        nextText = await extractPdfPageText(focusedDoc.id, nextPage);
      }
      if (!nextText.trim()) continue;
      handleGoToPage(focusedTab.tabId, nextPage);
      setTtsState((prev) => ({
        open: true,
        text: nextText,
        label: `${focusedDoc.title} · p.${nextPage}`,
        autoStart: true,
        nonce: (prev.nonce ?? 0) + 1,
      }));
      return true;
    }
    return false;
  }, [focusedDoc, focusedTab, handleGoToPage]);

  const startSplitDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    setIsResizingSplit(true);
    const isVert = splitDirection === 'vertical';
    const onMove = (ev: PointerEvent) => {
      if (!deskRef.current) return;
      const rect = deskRef.current.getBoundingClientRect();
      const raw = isVert
        ? (ev.clientY - rect.top) / Math.max(1, rect.height)
        : (ev.clientX - rect.left) / Math.max(1, rect.width);
      setSplitRatio(Math.min(0.75, Math.max(0.25, raw)));
    };
    const onUp = () => {
      setIsResizingSplit(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleNavHistoryStep = useCallback(
    (dir: 'back' | 'forward') => {
      if (!focusedTab || !focusedDoc) return;
      const stack = navHistoryRef.current[focusedPane];
      const fromStack = dir === 'back' ? stack.back : stack.forward;
      const toStack = dir === 'back' ? stack.forward : stack.back;
      const target = fromStack.pop();
      if (!target) return;
      toStack.push({
        docId: focusedDoc.id,
        page: focusedTab.currentPage,
        bookPage: bookPages[focusedPane],
      });
      if (toStack.length > 30) toStack.shift();

      const openTab = tabs.find((t) => t.docId === target.docId);
      if (openTab) {
        selectTabInDesk(openTab.tabId, focusedPane);
        if (target.bookPage !== undefined) {
          handleGoToDisplayPage(openTab.tabId, target.bookPage);
        } else {
          handleGoToPage(openTab.tabId, target.page);
        }
      } else {
        void handleOpenDocById(target.docId, undefined, target.page);
      }
      const shownPg = target.bookPage ?? target.page;
      pushToast(dir === 'back' ? `Returned to p. ${shownPg}` : `Forward to p. ${shownPg}`);
    },
    [focusedTab, focusedDoc, focusedPane, bookPages, tabs, selectTabInDesk, handleGoToDisplayPage, handleGoToPage, handleOpenDocById, pushToast]
  );

  // Restore last desktop Reading Desk session once after hydration (Tauri only)
  useEffect(() => {
    if (!hydrated || sessionRestoredRef.current) return;
    sessionRestoredRef.current = true;
    if (!isTauriRuntime() || tabs.length > 0) return;
    const savedSession = persisted.session;
    if (!savedSession || savedSession.tabs.length === 0) return;

    let cancelled = false;
    void (async () => {
      let restoredCount = 0;
      for (const entry of savedSession.tabs.slice(0, 8)) {
        if (cancelled || !entry.path) continue;
        try {
          const raw = await loadDocumentFromPath(entry.path);
          const parsed = await parseLoadedDocument(raw);
          if (cancelled) return;
          openDocumentRef.current(parsed, {
            targetPane: entry.paneId ?? undefined,
            page: entry.page,
          });
          restoredCount++;
        } catch {
          // File was moved or deleted — skip silently
        }
      }
      if (cancelled || restoredCount === 0) return;
      if (savedSession.splitDirection === 'horizontal' || savedSession.splitDirection === 'vertical') {
        setSplitDirection(savedSession.splitDirection);
      }
      if (typeof savedSession.splitRatio === 'number' && Number.isFinite(savedSession.splitRatio)) {
        setSplitRatio(Math.min(0.75, Math.max(0.25, savedSession.splitRatio)));
      }
      if (savedSession.deskMode >= 1 && savedSession.deskMode <= 4) {
        setDeskMode(savedSession.deskMode);
      }
      if (savedSession.focusedPane) {
        setFocusedPane(savedSession.focusedPane);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [hydrated, persisted.session, tabs.length, setDeskMode, setFocusedPane, setSplitDirection, setSplitRatio]);

  // Persist open file-backed tabs & Reading Desk layout (Tauri desktop only)
  useEffect(() => {
    if (!hydrated || !sessionRestoredRef.current || !isTauriRuntime()) return;
    const sessionTabs = tabs
      .map((t) => {
        const doc = docs.get(t.docId);
        if (!doc?.path) return null;
        const paneId = PANE_ORDER.find((pid) => paneTabIds[pid] === t.tabId) ?? null;
        return { path: doc.path, paneId, page: t.currentPage };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    const nextSession: OpenSessionState = {
      deskMode,
      splitDirection,
      splitRatio: Number(splitRatio.toFixed(3)),
      focusedPane,
      tabs: sessionTabs,
    };
    setPersisted((prev) => {
      if (JSON.stringify(prev.session ?? null) === JSON.stringify(nextSession)) return prev;
      return { ...prev, session: nextSession };
    });
  }, [hydrated, tabs, docs, paneTabIds, deskMode, splitDirection, splitRatio, focusedPane]);

  const handlePrintFocused = useCallback(() => {
    if (!focusedDoc || !focusedTab) {
      pushToast('Open a document first to print.');
      return;
    }
    void printReaderDocument(focusedDoc, focusedTab).catch(() => {
      pushToast('Could not open print dialog for this document.', true);
    });
  }, [focusedDoc, focusedTab, pushToast]);

  const handleCheckUpdates = useCallback(() => {
    pushToast('Checking GitHub for Varead updates…');
    void checkForVareadUpdate().then((res) => {
      if (res.status === 'update-available') {
        pushToast(`Varead v${res.latestVersion} is available!`, false, {
          label: 'Download',
          onUndo: () => window.open(res.releaseUrl, '_blank', 'noreferrer'),
        });
      } else if (res.status === 'up-to-date') {
        pushToast(`Varead v${res.currentVersion} is up to date.`);
      } else {
        pushToast(res.message, true);
      }
    });
  }, [pushToast]);

  useReaderShortcuts({
    hasContextMenu: Boolean(contextMenu),
    hasHighlightPopover: Boolean(highlightPopover),
    hasWordLookup: Boolean(wordLookup),
    hasSettingsAnchor: Boolean(settingsAnchor),
    aiModalOpen,
    voiceModalOpen,
    paletteOpen,
    hasNoteModal: Boolean(noteModal),
    searchOpenPane,
    zenMode,
    focusedTab,
    focusedDoc,
    focusedPane,
    effectiveScales,
    deskMode,
    tabs,
    writingMode: persisted.settings.writingMode,
    upDownArrowNav: Boolean(persisted.settings.upDownArrowNav),
    ttsOpen: ttsState.open,
    onToggleTtsPlayPause: () => setTtsPlayPauseNonce((n) => n + 1),
    onNavHistoryBack: () => handleNavHistoryStep('back'),
    onNavHistoryForward: () => handleNavHistoryStep('forward'),
    onDismissContextMenu: () => setContextMenu(null),
    onDismissHighlightPopover: () => setHighlightPopover(null),
    onDismissWordLookup: () => setWordLookup(null),
    onDismissSettingsAnchor: () => setSettingsAnchor(null),
    onCloseAiModal: () => setAiModalOpen(false),
    onCloseVoiceModal: () => setVoiceModalOpen(false),
    onSetPaletteOpen: setPaletteOpen,
    onCloseNoteModal: () => setNoteModal(null),
    onSetSearchOpenPane: setSearchOpenPane,
    onSetZenMode: setZenMode,
    onToggleSidebar: () => setSidebarOpen((v) => !v),
    onOpenPicker: handleOpenPicker,
    onPrint: handlePrintFocused,
    onApplyDeskMode: applyDeskMode,
    onCloseTab: handleCloseTab,
    onSelectTabInPane: (paneId, tabId) => selectTabInDesk(tabId, paneId),
    onGoToPage: handleGoToPage,
    onStepFocusedPage: handleStepFocusedPage,
    onTriggerBookTurn: triggerBookTurn,
    onSetZoom: handleSetZoom,
  });

  const paletteActions = useMemo<PaletteAction[]>(() => {
    const base: PaletteAction[] = [
      { id: 'open', label: 'Open Any E-Book or File…', shortcut: 'Ctrl+O', run: () => void handleOpenPicker() },
      { id: 'home', label: 'Home & Instructions Guide (Close Tabs)', run: handleCloseAllTabs },
      { id: 'desk1', label: 'Reading Desk: 1 Pane (Focus)', run: () => applyDeskMode(1) },
      { id: 'desk2', label: 'Reading Desk: 2 Panes (Split)', shortcut: 'Ctrl+\\', run: () => applyDeskMode(2) },
      ...(effectiveDeskCount === 2
        ? [{ id: 'desk2-orient', label: '2-Pane Split: Switch Left/Right ↔ Top/Bottom', run: handleToggleSplitDirection }]
        : []),
      { id: 'desk3', label: 'Reading Desk: 3 Panes', run: () => applyDeskMode(3) },
      { id: 'desk4', label: 'Reading Desk: 4 Panes (2×2 Grid)', run: () => applyDeskMode(4) },
      { id: 'ai-cfg', label: 'AI Study Assistant…', run: () => setAiModalOpen(true) },
      { id: 'voice-cfg', label: 'Read Aloud & Voices (System, Piper, Kokoro)…', run: () => setVoiceModalOpen(true) },
      { id: 'check-updates', label: 'Check for Updates (GitHub Releases)…', run: handleCheckUpdates },
      { id: 'nav-page', label: 'Arrow Navigation: By Book Page (←/→)', run: () => updateSettings({ arrowNavMode: 'page' }) },
      { id: 'nav-chapter', label: 'Arrow Navigation: By Chapter (←/→)', run: () => updateSettings({ arrowNavMode: 'chapter' }) },
      { id: 'grain-toggle', label: persisted.settings.paperGrain ? 'Disable Paper Texture' : 'Enable Paper Texture', run: () => updateSettings({ paperGrain: !persisted.settings.paperGrain }) },
      { id: 'footer-classic', label: 'Page Footer: Classic Book', run: () => updateSettings({ pageFooterMode: 'classic' }) },
      { id: 'footer-page-only', label: 'Page Footer: Page Only', run: () => updateSettings({ pageFooterMode: 'page-only' }) },
      { id: 'footer-detailed', label: 'Page Footer: Detailed', run: () => updateSettings({ pageFooterMode: 'detailed' }) },
      { id: 'footer-hidden', label: 'Page Footer: Hidden', run: () => updateSettings({ pageFooterMode: 'hidden' }) },
      { id: 'footer-align-outer', label: 'Page Number Position: Outer Corners', run: () => updateSettings({ pageNumberAlign: 'outer' }) },
      { id: 'footer-align-center', label: 'Page Number Position: Centered', run: () => updateSettings({ pageNumberAlign: 'center' }) },
      { id: 'ruler-toggle', label: persisted.settings.readingRuler ? 'Disable Reading Ruler' : 'Enable Reading Ruler', run: () => updateSettings({ readingRuler: !persisted.settings.readingRuler }) },
      { id: 'cefr-off', label: 'Vocabulary Highlighting (CEFR): Off', run: () => updateSettings({ cefrThreshold: 'off' }) },
      { id: 'cefr-b2', label: 'Vocabulary Highlighting (CEFR): B2+', run: () => updateSettings({ cefrThreshold: 'B2' }) },
      { id: 'cefr-c1', label: 'Vocabulary Highlighting (CEFR): C1+', run: () => updateSettings({ cefrThreshold: 'C1' }) },
      { id: 'wm-ltr', label: 'Reading Direction: LTR', run: () => updateSettings({ writingMode: 'horizontal-ltr' }) },
      { id: 'wm-vert', label: 'Reading Direction: Vertical', run: () => updateSettings({ writingMode: 'vertical-rl' }) },
      { id: 'wm-rtl', label: 'Reading Direction: RTL', run: () => updateSettings({ writingMode: 'horizontal-rtl' }) },
      { id: 'sidebar', label: sidebarOpen ? 'Hide Sidebar' : 'Show Sidebar', shortcut: 'Ctrl+B', run: () => setSidebarOpen((v) => !v) },
      { id: 'theme-paper', label: 'Theme: Paper (Light)', run: () => updateSettings({ theme: 'paper' }) },
      { id: 'theme-sepia', label: 'Theme: Sepia (Warm)', run: () => updateSettings({ theme: 'sepia' }) },
      { id: 'theme-slate', label: 'Theme: Slate (Dark)', run: () => updateSettings({ theme: 'slate' }) },
      { id: 'theme-oled', label: 'Theme: OLED (Pitch Black)', run: () => updateSettings({ theme: 'oled' }) },
    ];
    if (focusedTab) {
      base.push(
        { id: 'layout-single', label: 'Layout: Book Page (1 page)', run: () => { updateSettings({ ebookReadingMode: 'paginated' }); handleSetLayout(focusedTab.tabId, 'single'); } },
        { id: 'layout-spread', label: 'Layout: Book Spread (2 facing pages)', run: () => { updateSettings({ ebookReadingMode: 'paginated' }); handleSetLayout(focusedTab.tabId, 'spread'); } },
        { id: 'layout-scroll', label: 'Layout: Continuous Scroll', run: () => { updateSettings({ ebookReadingMode: 'scroll' }); handleSetLayout(focusedTab.tabId, 'continuous'); } },
        { id: 'zen', label: zenMode ? 'Exit Zen Mode' : 'Enter Zen Reading Mode', shortcut: 'Z / F11', run: () => setZenMode((v) => !v) },
        { id: 'search', label: 'Search in Document', shortcut: 'Ctrl+F', run: () => setSearchOpenPane(focusedPane) },
        { id: 'zoom-reset', label: 'Reset Zoom to 100%', shortcut: '0', run: () => handleSetZoom(focusedTab.tabId, 1) },
        { id: 'goto', label: 'Go to Page…', shortcut: 'Ctrl+G', run: () => document.querySelector<HTMLInputElement>('[data-varead-page-input="true"]')?.focus() },
        { id: 'print', label: 'Print Current Document / Chapter…', shortcut: 'Ctrl+P', run: handlePrintFocused },
        { id: 'bm', label: isCurrentBookmarked ? 'Remove Bookmark' : 'Bookmark Current Page', run: handleToggleBookmark },
        { id: 'tts', label: 'Read Page Aloud (Sentence Follow-Along)', run: () => void handleOpenTts() }
      );
    }
    for (const d of docs.values()) {
      base.push({
        id: `doc-${d.id}`,
        label: `Open: ${d.title} (${d.format.toUpperCase()})`,
        run: () => openDocument(d),
      });
    }
    return base;
  }, [
    handleOpenPicker,
    handleCloseAllTabs,
    handleCheckUpdates,
    handlePrintFocused,
    applyDeskMode,
    updateSettings,
    sidebarOpen,
    zenMode,
    focusedTab,
    focusedPane,
    isCurrentBookmarked,
    handleToggleBookmark,
    handleOpenTts,
    handleSetLayout,
    handleSetZoom,
    persisted.settings.paperGrain,
    persisted.settings.readingRuler,
    docs,
    openDocument,
  ]);

  const isSavedWord = useMemo(() => {
    if (!wordLookup) return false;
    const key = wordLookup.word.toLowerCase();
    return persisted.vocabulary.some((v) => v.word.toLowerCase() === key || v.lemma === key);
  }, [wordLookup, persisted.vocabulary]);

  const renderSinglePane = (pid: PaneId, showHeader: boolean) => {
    const tab = getTabForPane(pid);
    const doc = tab ? docs.get(tab.docId) ?? null : null;
    const paneIdx = activePaneIds.indexOf(pid);
    const paneNum = paneIdx >= 0 ? paneIdx + 1 : PANE_ORDER.indexOf(pid) + 1;
    const swapTargets = getPaneSwapTargets(effectiveDeskCount, pid, splitDirection);
    const canSwapH = Boolean(swapTargets.horizontal);
    const canSwapV = Boolean(swapTargets.vertical);
    const canOrient = effectiveDeskCount === 2;

    if (!tab || !doc) {
      return (
        <section
          className={`reader-pane ${focusedPane === pid && showHeader ? 'focused-pane' : ''} ${draggingPaneId && draggingPaneId !== pid ? 'pane-drop-target' : ''}`.trim()}
          data-pane-focused={focusedPane === pid ? 'true' : 'false'}
          data-pane-id={pid}
          onPointerDown={() => setFocusedPane(pid)}
          onDragOver={(e) => {
            if (
              e.dataTransfer.types.includes('Files') ||
              e.dataTransfer.types.includes('application/x-varead-tab') ||
              e.dataTransfer.types.includes('application/x-varead-pane')
            ) {
              e.preventDefault();
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            const sourcePane = e.dataTransfer.getData('application/x-varead-pane') as PaneId;
            if (sourcePane && sourcePane !== pid) {
              handleDropPaneOnPane(sourcePane, pid);
              return;
            }
            const draggedTabId = e.dataTransfer.getData('application/x-varead-tab');
            if (draggedTabId) {
              handleAssignOrSwapTabDrop(draggedTabId, pid);
              return;
            }
            const file = e.dataTransfer.files?.[0];
            if (file) void handleDropFile(file, pid);
          }}
        >
          {showHeader && (
            <PaneHeader
              paneId={pid}
              paneLabel={`P${paneNum}`}
              title="Empty pane"
              splitDirection={splitDirection}
              swapHorizontalTitle={swapTargets.horizontalLabel}
              swapVerticalTitle={swapTargets.verticalLabel}
              onToggleSplitDirection={canOrient ? handleToggleSplitDirection : undefined}
              onSwapHorizontal={canSwapH ? () => handleSwapPaneDirection(pid, 'horizontal') : undefined}
              onSwapVertical={canSwapV ? () => handleSwapPaneDirection(pid, 'vertical') : undefined}
              onPaneDragStart={(dragId) => setDraggingPaneId(dragId)}
              onPaneDragEnd={() => setDraggingPaneId(null)}
              onClosePane={effectiveDeskCount > 1 ? () => handleClosePane(pid) : undefined}
            />
          )}
          <div className="empty-state" style={{ flex: 1, justifyContent: 'center' }}>
            <VareadLogo size={36} />
            <span>Empty pane — choose a book from the Library or drop a tab here</span>
          </div>
        </section>
      );
    }

    const effMap = getEffectiveBookPageMap(pid, doc);
    const paneUseVP = Boolean(effMap && effMap.totalBookPages > doc.totalPages);
    const paneDisplayPage = paneUseVP
      ? bookPages[pid] ?? chapterStartBookPage(effMap!, tab.currentPage)
      : tab.currentPage;
    const paneDisplayTotal = paneUseVP ? effMap!.totalBookPages : doc.totalPages;

    return (
      <ErrorBoundary
        key={tab.tabId}
        scope="pane"
        title={`Could not display "${doc.title}"`}
        onClosePane={() => handleCloseTab(tab.tabId)}
      >
        <ReaderPane
        paneId={pid}
        paneLabel={`P${paneNum}`}
        swapHorizontalTitle={swapTargets.horizontalLabel}
        swapVerticalTitle={swapTargets.verticalLabel}
        splitDirection={splitDirection}
        isPaneDragTarget={Boolean(draggingPaneId && draggingPaneId !== pid)}
        displayBookPage={paneDisplayPage}
        displayTotalBookPages={paneDisplayTotal}
        doc={doc}
        tab={tab}
        settings={persisted.settings}
        annotations={persisted.annotations}
        savedScrollOffset={persisted.scrollOffsets[`${doc.id}:${tab.currentPage}`]}
        isFocusedPane={focusedPane === pid}
        showMiniHeader={showHeader}
        searchOpen={searchOpenPane === pid}
        ttsOpen={ttsState.open}
        activeTtsSentence={focusedPane === pid && ttsState.open ? activeTtsSentence : null}
        bookPageMap={effMap}
        bookTurnCommand={bookTurnCommands[pid] ?? null}
        onFocusPane={setFocusedPane}
        onCloseSearch={() => setSearchOpenPane(null)}
        onChangePage={(p, a, startAtEnd) => handleGoToPage(tab.tabId, p, a, undefined, startAtEnd)}
        onStepFixedPage={(delta) => {
          if (tab.layout === 'spread') {
            const nextPg = stepFixedSpreadPage(
              tab.currentPage,
              doc.totalPages,
              delta,
              Boolean(persisted.settings.spreadCoverPage)
            );
            if (nextPg !== tab.currentPage) handleGoToPage(tab.tabId, nextPg);
          } else {
            handleGoToPage(tab.tabId, tab.currentPage + delta);
          }
        }}
        onBookPageChange={(bp) =>
          setBookPages((prev) => (prev[pid] === bp ? prev : { ...prev, [pid]: bp }))
        }
        onMeasuredPageMap={(docId, map) => handleMeasuredPageMap(pid, docId, map)}
        onZoomDelta={(delta) => {
          const base = effectiveScales[pid] ?? tab.zoom;
          handleSetZoom(tab.tabId, base + delta);
        }}
        onEffectiveScaleChange={(s) => handleEffectiveScaleChange(pid, s)}
        onSelectAnnotation={(ann, x, y) => {
          closeFloatingMenus();
          setHighlightPopover({ annotation: ann, x, y });
        }}
        onScrollOffsetChange={handleScrollOffsetChange}
        onContextMenuRequest={(payload) => {
          closeFloatingMenus();
          setContextMenu({
            kind: payload.selectedText ? 'selection' : 'canvas',
            x: payload.x,
            y: payload.y,
            paneId: pid,
            docId: doc.id,
            selectedText: payload.selectedText,
            selectionPage: payload.selectionPage,
            contextSentence: payload.contextSentence,
            rects: payload.rects,
            targetAnnotation: payload.targetAnnotation,
          });
        }}
        onCopyText={(t) => void handleCopyText(t)}
        onQuickHighlight={(text, page, color, rects) =>
          handleCreateAnnotation(doc.id, doc.title, page, text, '', color, rects)
        }
        onOpenNoteModal={(quote, page, rects) =>
          setNoteModal({ docId: doc.id, docTitle: doc.title, page, quote, rects })
        }
        onLookupWord={(req) => {
          closeFloatingMenus();
          setWordLookup(req);
        }}
        onReadSelection={(text) => void handleOpenTts(text, `${doc.title} selection`, true)}
        onDropFile={(file) => void handleDropFile(file, pid)}
        onDropTab={(draggedTabId) => handleAssignOrSwapTabDrop(draggedTabId, pid)}
        onDropPane={(sourcePane) => handleDropPaneOnPane(sourcePane, pid)}
        onSwapHorizontal={canSwapH ? () => handleSwapPaneDirection(pid, 'horizontal') : undefined}
        onSwapVertical={canSwapV ? () => handleSwapPaneDirection(pid, 'vertical') : undefined}
        onToggleSplitDirection={canOrient ? handleToggleSplitDirection : undefined}
        onPaneDragStart={(dragId) => setDraggingPaneId(dragId)}
        onPaneDragEnd={() => setDraggingPaneId(null)}
        onClosePane={effectiveDeskCount > 1 ? () => handleClosePane(pid) : undefined}
        onCyclePageFooterMode={handleCyclePageFooterMode}
      />
      </ErrorBoundary>
    );
  };

  const focusedBookPageMap = getEffectiveBookPageMap(focusedPane, focusedDoc);
  const useVirtualPages = Boolean(
    focusedDoc && focusedBookPageMap && focusedBookPageMap.totalBookPages > focusedDoc.totalPages
  );
  const displayPage = useVirtualPages
    ? bookPages[focusedPane] ??
      chapterStartBookPage(focusedBookPageMap!, focusedTab?.currentPage ?? 1)
    : focusedTab?.currentPage ?? 1;
  const displayTotalPages = useVirtualPages
    ? focusedBookPageMap!.totalBookPages
    : focusedDoc?.totalPages ?? 0;
  const isFixedSpreadFocused = Boolean(
    focusedDoc &&
      focusedTab &&
      focusedTab.layout === 'spread' &&
      (focusedDoc.format === 'pdf' || focusedDoc.format === 'cbz' || focusedDoc.format === 'cbt')
  );
  const canGoPrev = isFixedSpreadFocused && focusedTab && focusedDoc
    ? canStepFixedSpread(
        focusedTab.currentPage,
        focusedDoc.totalPages,
        -1,
        Boolean(persisted.settings.spreadCoverPage)
      )
    : displayPage > 1;
  const canGoNext = isFixedSpreadFocused && focusedTab && focusedDoc
    ? canStepFixedSpread(
        focusedTab.currentPage,
        focusedDoc.totalPages,
        1,
        Boolean(persisted.settings.spreadCoverPage)
      )
    : displayPage < displayTotalPages;
  const pageSourceLabel =
    focusedBookPageMap?.source === 'epub-pagelist'
      ? 'print page list'
      : focusedBookPageMap?.source === 'measured'
        ? focusedDoc?.bookPageMap?.source === 'epub-pagelist'
          ? `live book pages · Print edition: ${focusedDoc.bookPageMap.totalBookPages} pp.`
          : 'live screen pages'
        : 'estimated';
  const pageTooltip = useVirtualPages && focusedTab && focusedDoc
    ? `Book page ${displayPage} of ${displayTotalPages} (${pageSourceLabel}) · Chapter ${focusedTab.currentPage} of ${focusedDoc.totalPages}`
    : undefined;

  return (
    <div
      className={`app-shell ${isResizingSplit ? 'resizing-split' : ''} ${splitDirection === 'vertical' ? 'is-vertical-split' : ''}`.trim()}
      onContextMenu={(e) => {
        if (!isEditableTarget(e.target)) e.preventDefault();
      }}
    >
      {!zenMode && (
        <TopBar
          tabs={tabs}
          activeTabId={focusedTab?.tabId ?? null}
          activeTab={focusedTab}
          activeDoc={focusedDoc}
          displayZoom={focusedTab ? (effectiveScales[focusedPane] ?? focusedTab.zoom) : 1}
          displayPage={displayPage}
          displayTotalPages={displayTotalPages}
          canGoPrev={canGoPrev}
          canGoNext={canGoNext}
          pageTooltip={pageTooltip}
          sidebarOpen={sidebarOpen}
          deskMode={deskMode}
          tabPaneBadges={tabPaneBadges}
          ttsOpen={ttsState.open}
          settingsOpen={Boolean(settingsAnchor)}
          isBookmarked={isCurrentBookmarked}
          onSelectTab={(id) => selectTabInDesk(id, focusedPane)}
          onCloseTab={handleCloseTab}
          onReorderTabs={handleReorderTabs}
          onTabContextMenu={(e, tab) => {
            e.preventDefault();
            e.stopPropagation();
            closeFloatingMenus();
            setContextMenu({
              kind: 'tab',
              x: e.clientX,
              y: e.clientY,
              paneId: focusedPane,
              tabId: tab.tabId,
              docId: tab.docId,
            });
          }}
          onOpenFile={() => void handleOpenPicker()}
          onToggleSidebar={() => setSidebarOpen((v) => !v)}
          onSetDeskMode={applyDeskMode}
          onToggleZen={() => {
            if (focusedTab) setZenMode(true);
            else pushToast('Open a document first to enter Zen Mode.');
          }}
          onGoToPage={(p) => {
            if (!focusedTab || !focusedDoc) return;
            if (Math.abs(p - (bookPages[focusedPane] ?? focusedTab.currentPage)) > 1) {
              recordNavJump(focusedPane, focusedDoc.id, focusedTab.currentPage, bookPages[focusedPane]);
            }
            handleGoToDisplayPage(focusedTab.tabId, p);
          }}
          onStepPage={(delta) => handleStepFocusedPage(delta, false)}
          onSetLayout={(layout) => focusedTab && handleSetLayout(focusedTab.tabId, layout)}
          onZoomIn={() => {
            if (!focusedTab) return;
            const base = effectiveScales[focusedPane] ?? focusedTab.zoom;
            handleSetZoom(focusedTab.tabId, base + 0.15);
          }}
          onZoomOut={() => {
            if (!focusedTab) return;
            const base = effectiveScales[focusedPane] ?? focusedTab.zoom;
            handleSetZoom(focusedTab.tabId, base - 0.15);
          }}
          onSetZoom={(nextZoom) => {
            if (!focusedTab) return;
            handleSetZoom(focusedTab.tabId, nextZoom);
          }}
          onFitWidth={() => focusedTab && handleSetFit(focusedTab.tabId, 'width')}
          onFitPage={() => focusedTab && handleSetFit(focusedTab.tabId, 'page')}
          onResetZoom={() => {
            if (!focusedTab) return;
            handleSetZoom(focusedTab.tabId, 1);
          }}
          onToggleSearch={() =>
            setSearchOpenPane((cur) => (cur === focusedPane ? null : focusedPane))
          }
          onToggleBookmark={handleToggleBookmark}
          onToggleTts={() =>
            ttsState.open ? setTtsState((s) => ({ ...s, open: false })) : void handleOpenTts()
          }
          onToggleSettings={(el) => {
            const rect = el.getBoundingClientRect();
            setSettingsAnchor((cur) => {
              if (cur) return null;
              setContextMenu(null);
              setWordLookup(null);
              setPaletteOpen(false);
              return rect;
            });
          }}
          onOpenPalette={() => {
            closeFloatingMenus();
            setPaletteOpen(true);
          }}
        />
      )}

      {zenMode && (
        <div
          className={`zen-hover-zone ${zenHintVisible ? 'is-peeking' : ''}`}
          aria-label="Zen mode controls"
        >
          <div className="zen-reveal-bar">
            {focusedDoc && (
              <span className="zen-bar-title" title={focusedDoc.title}>
                {focusedDoc.title}
              </span>
            )}
            {focusedDoc && focusedTab && (
              <span className="zen-bar-page">
                {bookPages[focusedPane] ?? focusedTab.currentPage} /{' '}
                {focusedBookPageMap && focusedBookPageMap.totalBookPages > focusedDoc.totalPages
                  ? focusedBookPageMap.totalBookPages
                  : focusedDoc.totalPages}
              </span>
            )}
            {focusedDoc && (
              <button
                type="button"
                className="tool-btn tool-btn-icon"
                style={{ width: 26, height: 26 }}
                onClick={() => {
                  if (ttsState.open) setTtsState((s) => ({ ...s, open: false }));
                  else void handleOpenTts();
                }}
                title="Read Aloud"
                aria-label="Read Aloud"
              >
                <Volume2 size={13} />
              </button>
            )}
            <button
              type="button"
              className="tool-btn tool-btn-icon"
              style={{ width: 26, height: 26 }}
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setSettingsAnchor((cur) => (cur ? null : rect));
              }}
              title="Study & Look"
              aria-label="Study & Look"
            >
              <SlidersHorizontal size={13} />
            </button>
            <button
              type="button"
              className="tool-btn"
              style={{ height: 26, fontSize: 11.5, padding: '0 10px' }}
              onClick={() => setZenMode(false)}
              data-varead-zen-exit="true"
            >
              <Minimize2 size={12} /> Exit Zen (Esc)
            </button>
          </div>
        </div>
      )}

      <div className="workspace-body">
        {!zenMode && (
          <Sidebar
            open={sidebarOpen}
            activeTab={sidebarTab}
            activeDoc={focusedDoc}
            bookPageMap={focusedBookPageMap}
            currentPage={focusedTab?.currentPage ?? 1}
            activeAnchor={focusedTab?.activeAnchor}
            recents={persisted.recents}
            bookmarks={persisted.bookmarks}
            annotations={persisted.annotations}
            vocabulary={persisted.vocabulary}
            missingPaths={missingPaths}
            onChangeTab={setSidebarTab}
            onCloseMobile={() => setSidebarOpen(false)}
            onOpenFile={() => void handleOpenPicker()}
            onOpenRecent={(rec) => {
              void handleOpenDocById(rec.id, undefined, rec.lastPage);
              if (windowWidth < 960) setSidebarOpen(false);
            }}
            onRemoveRecent={handleRemoveRecent}
            onRecentContextMenu={(e, rec) => {
              e.preventDefault();
              e.stopPropagation();
              closeFloatingMenus();
              setContextMenu({
                kind: 'library-item',
                x: e.clientX,
                y: e.clientY,
                paneId: focusedPane,
                recent: rec,
              });
            }}
            onJumpToToc={(page, anchor) => {
              if (focusedTab && focusedDoc) {
                recordNavJump(focusedPane, focusedDoc.id, focusedTab.currentPage, bookPages[focusedPane]);
                handleGoToPage(focusedTab.tabId, page, anchor);
              }
              if (windowWidth < 960) setSidebarOpen(false);
            }}
            onJumpToDocPage={(docId, page, bookPage, scrollRatio) => {
              if (focusedTab && focusedDoc) {
                recordNavJump(focusedPane, focusedDoc.id, focusedTab.currentPage, bookPages[focusedPane]);
              }
              const openTab = tabs.find((t) => t.docId === docId);
              if (openTab) {
                selectTabInDesk(openTab.tabId, focusedPane);
                if (scrollRatio !== undefined) {
                  handleGoToPage(openTab.tabId, page, undefined, scrollRatio);
                } else if (bookPage !== undefined) {
                  handleGoToDisplayPage(openTab.tabId, bookPage);
                } else {
                  handleGoToPage(openTab.tabId, page);
                }
              } else {
                void handleOpenDocById(docId, undefined, page);
              }
              if (windowWidth < 960) setSidebarOpen(false);
            }}
            onRemoveBookmark={(id) =>
              setPersisted((prev) => ({
                ...prev,
                bookmarks: prev.bookmarks.filter((b) => b.id !== id),
              }))
            }
            onUpdateAnnotation={handleUpdateAnnotation}
            onDeleteAnnotation={handleDeleteAnnotation}
            onDeleteVocab={(id) =>
              setPersisted((prev) => ({
                ...prev,
                vocabulary: prev.vocabulary.filter((v) => v.id !== id),
              }))
            }
            onExportNotes={() => void handleExportNotes()}
            onExportVocabAnki={() => void handleExportVocabAnki()}
          />
        )}

        <main
          className={`desk-area ${effectiveDeskCount === 2 && splitDirection === 'vertical' ? 'is-vertical-split' : ''}`.trim()}
          ref={deskRef}
        >
          {tabs.length === 0 ? (
            <HomeGuide
              recents={persisted.recents}
              missingPaths={missingPaths}
              onOpenFile={() => void handleOpenPicker()}
              onOpenPalette={() => {
                closeFloatingMenus();
                setPaletteOpen(true);
              }}
              onOpenRecent={(rec) => void handleOpenDocById(rec.id, undefined, rec.lastPage)}
              onRemoveRecent={handleRemoveRecent}
              onRecentContextMenu={(e, rec) => {
                e.preventDefault();
                e.stopPropagation();
                closeFloatingMenus();
                setContextMenu({
                  kind: 'library-item',
                  x: e.clientX,
                  y: e.clientY,
                  paneId: 'pane-1',
                  recent: rec,
                });
              }}
              onHomeContextMenu={(e) => {
                e.preventDefault();
                closeFloatingMenus();
                setContextMenu({
                  kind: 'home',
                  x: e.clientX,
                  y: e.clientY,
                  paneId: 'pane-1',
                });
              }}
              onDropFile={(file) => void handleDropFile(file, 'pane-1')}
            />
          ) : effectiveDeskCount === 1 ? (
            <div className="desk-pane-slot" style={{ flex: '1 1 auto' }}>
              {deskMode > 1 && windowWidth < 760 && (
                <div className="split-narrow-banner">
                  <span>{deskMode}-Pane Desk paused on narrow viewport to prevent clipping.</span>
                  <button
                    className="tool-btn"
                    style={{ height: 22, fontSize: 11 }}
                    onClick={() => setDeskMode(1)}
                  >
                    1-Pane
                  </button>
                </div>
              )}
              {renderSinglePane('pane-1', false)}
            </div>
          ) : effectiveDeskCount === 2 ? (
            <>
              <div className="desk-pane-slot" style={{ flex: `0 0 ${splitRatio * 100}%` }}>
                {renderSinglePane('pane-1', true)}
              </div>
              <div
                className={`split-divider ${splitDirection === 'vertical' ? 'is-horizontal' : ''}`.trim()}
                role="separator"
                aria-orientation={splitDirection === 'vertical' ? 'horizontal' : 'vertical'}
                aria-label="Resize split desk"
                title="Drag to resize · Double-click to reset 50/50"
                onPointerDown={startSplitDrag}
                onDoubleClick={() => setSplitRatio(0.5)}
              />
              <div className="desk-pane-slot" style={{ flex: '1 1 0%' }}>
                {renderSinglePane('pane-2', true)}
              </div>
            </>
          ) : (
            <div className={`desk-grid desk-grid-${effectiveDeskCount}`}>
              {activePaneIds.map((pid) => (
                <div key={pid} className="desk-grid-cell">
                  {renderSinglePane(pid, true)}
                </div>
              ))}
            </div>
          )}
        </main>
      </div>

      {tauriDragging && (
        <div className="tauri-drop-banner">
          Drop e-book or document to open in Varead
        </div>
      )}

      {contextMenu && (
        <ContextMenu
          request={contextMenu}
          currentTheme={persisted.settings.theme}
          currentLayout={focusedTab?.layout ?? 'single'}
          isZen={zenMode}
          isBookmarked={isCurrentBookmarked}
          onClose={() => setContextMenu(null)}
          onCopyText={(t) => void handleCopyText(t)}
          onHighlight={(text, page, color) => {
            if (!focusedDoc) return;
            handleCreateAnnotation(
              focusedDoc.id,
              focusedDoc.title,
              page,
              text,
              '',
              color,
              contextMenu.rects
            );
          }}
          onAddNote={(quote, page) => {
            if (!focusedDoc) return;
            setNoteModal({
              docId: focusedDoc.id,
              docTitle: focusedDoc.title,
              page,
              quote,
              rects: contextMenu.rects,
            });
          }}
          onLookupWord={(word, page, contextSentence, tab) => {
            if (!focusedDoc) return;
            setWordLookup({
              word,
              contextSentence,
              x: contextMenu.x,
              y: contextMenu.y,
              docId: focusedDoc.id,
              docTitle: focusedDoc.title,
              page,
              initialTab: tab,
            });
          }}
          onReadAloud={(text) => void handleOpenTts(text, 'Selected text', true)}
          onToggleBookmark={handleToggleBookmark}
          onFitWidth={() => focusedTab && handleSetFit(focusedTab.tabId, 'width')}
          onFitPage={() => focusedTab && handleSetFit(focusedTab.tabId, 'page')}
          onZoomIn={() => {
            if (!focusedTab) return;
            const base = effectiveScales[focusedPane] ?? focusedTab.zoom;
            handleSetZoom(focusedTab.tabId, base + 0.15);
          }}
          onZoomOut={() => {
            if (!focusedTab) return;
            const base = effectiveScales[focusedPane] ?? focusedTab.zoom;
            handleSetZoom(focusedTab.tabId, base - 0.15);
          }}
          onResetZoom={() => {
            if (!focusedTab) return;
            handleSetZoom(focusedTab.tabId, 1);
          }}
          onSetLayout={(l) => focusedTab && handleSetLayout(focusedTab.tabId, l)}
          onSetTheme={(theme: ThemeMode) => updateSettings({ theme })}
          onToggleZen={() => setZenMode((v) => !v)}
          onOpenFile={() => void handleOpenPicker()}
          onOpenPalette={() => {
            closeFloatingMenus();
            setPaletteOpen(true);
          }}
          onOpenAiSettings={() => {
            closeFloatingMenus();
            setAiModalOpen(true);
          }}
          onOpenVoiceSettings={() => {
            closeFloatingMenus();
            setVoiceModalOpen(true);
          }}
          onToggleSidebar={() => setSidebarOpen((v) => !v)}
          onPrint={handlePrintFocused}
          onOpenInPane={(docId, paneIdx) => void handleOpenDocById(docId, paneIdx)}
          onDuplicateTab={handleDuplicateTab}
          onCloseTab={handleCloseTab}
          onCloseOtherTabs={handleCloseOtherTabs}
          onOpenLibraryItem={(docId, paneIdx) => void handleOpenDocById(docId, paneIdx)}
          onRemoveRecent={handleRemoveRecent}
          onEditAnnotation={(ann, x, y) => {
            closeFloatingMenus();
            setHighlightPopover({ annotation: ann, x, y });
          }}
          onRecolorAnnotation={(id, color) => handleUpdateAnnotation(id, { color })}
          onRemoveAnnotation={handleDeleteAnnotation}
        />
      )}

      {highlightPopover && (
        <HighlightPopover
          request={highlightPopover}
          onRecolor={(id, color) => handleUpdateAnnotation(id, { color })}
          onSaveNote={(id, note) => {
            handleUpdateAnnotation(id, { note });
            pushToast('Updated highlight note');
          }}
          onCopy={(t) => void handleCopyText(t)}
          onRemove={handleDeleteAnnotation}
          onClose={() => setHighlightPopover(null)}
        />
      )}

      {wordLookup && (
        <WordLookupCard
          request={wordLookup}
          aiConfig={persisted.settings.aiConfig}
          isSaved={isSavedWord}
          onSaveVocab={handleSaveVocab}
          onOpenAiSettings={() => setAiModalOpen(true)}
          onClose={() => setWordLookup(null)}
        />
      )}

      {settingsAnchor && (
        <SettingsPopover
          anchorRect={settingsAnchor}
          settings={persisted.settings}
          onChange={(patch) => {
            const isReflowableFocused = Boolean(
              focusedDoc?.chapters &&
                focusedDoc.format !== 'pdf' &&
                focusedDoc.format !== 'cbz' &&
                focusedDoc.format !== 'cbt'
            );
            if (patch.pageFlipAnimation === 'flip' && focusedTab?.layout === 'continuous') {
              handleSetLayout(focusedTab.tabId, 'single');
              updateSettings(
                isReflowableFocused ? { ...patch, ebookReadingMode: 'paginated' } : patch
              );
              pushToast('Switched to Book Page view for 3D Flip');
              return;
            }
            updateSettings(patch);
            if (patch.ebookReadingMode && focusedTab && isReflowableFocused) {
              if (patch.ebookReadingMode === 'scroll') {
                handleSetLayout(focusedTab.tabId, 'continuous');
              } else if (focusedTab.layout === 'continuous') {
                handleSetLayout(focusedTab.tabId, 'single');
              }
            }
          }}
          onOpenAiSettings={() => setAiModalOpen(true)}
          onOpenVoiceSettings={() => {
            setVoiceModalInitial(null);
            setVoiceModalOpen(true);
          }}
          onClose={() => setSettingsAnchor(null)}
        />
      )}

      {aiModalOpen && (
        <AiSettingsModal
          config={persisted.settings.aiConfig}
          ttsConfig={persisted.settings.ttsConfig}
          onSave={(aiConfig, ttsConfig) => {
            updateSettings({ aiConfig, ttsConfig });
            void saveAiApiKey(aiConfig.apiKey).catch((err) => {
              pushToast(
                err instanceof Error ? `Keychain save warning: ${err.message}` : 'Could not store key in OS keychain',
                true
              );
            });
            pushToast(`Saved AI (${aiConfig.providerPreset})`);
          }}
          onOpenVoiceSettings={() => {
            setVoiceModalInitial(null);
            setVoiceModalOpen(true);
          }}
          onClose={() => setAiModalOpen(false)}
        />
      )}

      {voiceModalOpen && (
        <VoiceSettingsModal
          ttsConfig={persisted.settings.ttsConfig}
          initialEngine={voiceModalInitial?.engine}
          initialLanguage={voiceModalInitial?.language}
          onSave={(nextTts) => {
            updateSettings({ ttsConfig: nextTts });
            const spec = getTtsEngineSpec(resolveActiveTtsEngine(nextTts));
            pushToast(`Voice engine set to ${spec.label}`);
          }}
          onClose={() => {
            setVoiceModalOpen(false);
            setVoiceModalInitial(null);
          }}
        />
      )}

      {paletteOpen && (
        <CommandPalette actions={paletteActions} onClose={() => setPaletteOpen(false)} />
      )}

      {noteModal && (
        <NoteModal
          quote={noteModal.quote}
          page={noteModal.page}
          onSave={(note, color) =>
            handleCreateAnnotation(
              noteModal.docId,
              noteModal.docTitle,
              noteModal.page,
              noteModal.quote,
              note,
              color,
              noteModal.rects
            )
          }
          onClose={() => setNoteModal(null)}
        />
      )}

      {ttsState.open && (
        <ReadAloudBar
          text={ttsState.text}
          label={ttsState.label}
          ttsConfig={persisted.settings.ttsConfig}
          autoStart={ttsState.autoStart}
          requestNonce={ttsState.nonce}
          playPauseNonce={ttsPlayPauseNonce}
          onUpdateTtsConfig={updateTtsConfig}
          onActiveSentenceChange={setActiveTtsSentence}
          onAdvanceNextPage={handleAdvanceTtsNextPage}
          onOpenVoiceSettings={(opts) => {
            setVoiceModalInitial(opts ?? null);
            setVoiceModalOpen(true);
          }}
          onClose={() => {
            setActiveTtsSentence(null);
            setTtsState((s) => ({ ...s, open: false }));
          }}
        />
      )}

      {toasts.length > 0 && (
        <div className="toast-container" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`toast-pill ${t.isError ? 'error' : ''}`}>
              <span>{t.text}</span>
              {t.onUndo && (
                <button
                  type="button"
                  className="toast-undo-btn"
                  onClick={() => {
                    t.onUndo?.();
                    setToasts((prev) => prev.filter((item) => item.id !== t.id));
                  }}
                >
                  {t.undoLabel || 'Undo'}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default App;
