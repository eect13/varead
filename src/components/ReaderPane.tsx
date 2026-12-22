import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpDown,
  BookText,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Columns2,
  Copy,
  FileUp,
  GripVertical,
  Rows2,
  Sparkles,
  StickyNote,
  Volume2,
  X,
} from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api';
import { shadeHtmlWithCefr } from '../data/cefrLexicon';
import { computeDragFlipFrame } from '../data/dragFlipPhysics';
import {
  computeTightNormalizedRects,
  hitTestAnnotationAtPoint,
} from '../data/highlightRects';
import {
  bookColumnTransformX,
  canStepFixedSpread,
  computeFixedSpreadPages,
  isRtlReadingDirection,
  resolveSpreadFlipLayout,
  resolveSpreadFlipPages,
  stepFixedSpreadPage,
  swipeDxToPageDelta,
} from '../data/navigationDirection';
import { playPageTurnSound } from '../data/pageTurnSound';
import {
  PAGE_FOOTER_MODE_META,
  resolveFixedBadgeLayout,
  resolveSpreadVisualPages,
} from '../data/pageFooter';
import {
  applyReflowHighlights,
  applySearchHighlights,
} from '../data/reflowHighlights';
import {
  extractSentenceAround,
  findTtsSentenceRangeInElement,
} from '../data/ttsRangeFinder';
import {
  buildMeasuredBookPageMap,
  chapterOffsetToBookPage,
  getCachedBookPageMap,
  setCachedBookPageMap,
  updateBookPageMapWithChapterCounts,
} from '../data/virtualPages';
import { getOrLoadPdfProxy } from '../parsers/pdfEngine';
import { PdfPageView, VirtualizedPdfPage } from './PdfPageView';
import {
  Annotation,
  HIGHLIGHT_META,
  HighlightColor,
  HighlightRect,
  PaneId,
  ReaderDocument,
  ReaderSettings,
  SearchMatch,
  SelectionInfo,
  TabState,
  VirtualBookPageMap,
  WordLookupRequest,
} from '../types/reader';

interface ReaderPaneProps {
  paneId: PaneId;
  doc: ReaderDocument;
  tab: TabState;
  settings: ReaderSettings;
  annotations: Annotation[];
  savedScrollOffset?: number;
  isFocusedPane: boolean;
  showMiniHeader: boolean;
  paneLabel?: string;
  swapHorizontalTitle?: string;
  swapVerticalTitle?: string;
  splitDirection?: 'horizontal' | 'vertical';
  isPaneDragTarget?: boolean;
  displayBookPage?: number;
  displayTotalBookPages?: number;
  searchOpen: boolean;
  ttsOpen: boolean;
  activeTtsSentence?: string | null;
  bookPageMap?: VirtualBookPageMap;
  bookTurnCommand?: { delta: -1 | 1; nonce: number } | null;
  onFocusPane: (paneId: PaneId) => void;
  onCloseSearch: () => void;
  onChangePage: (page: number, anchor?: string, startAtEnd?: boolean) => void;
  onStepFixedPage?: (delta: -1 | 1) => void;
  onBookPageChange?: (bookPage: number) => void;
  onMeasuredPageMap?: (docId: string, map: VirtualBookPageMap) => void;
  onZoomDelta: (delta: number) => void;
  onEffectiveScaleChange?: (scale: number) => void;
  onSelectAnnotation?: (ann: Annotation, x: number, y: number) => void;
  onScrollOffsetChange: (docId: string, page: number, ratio: number) => void;
  onContextMenuRequest: (payload: {
    x: number;
    y: number;
    selectedText?: string;
    selectionPage?: number;
    contextSentence?: string;
    rects?: HighlightRect[];
    targetAnnotation?: Annotation;
  }) => void;
  onCopyText: (text: string) => void;
  onQuickHighlight: (text: string, page: number, color: HighlightColor, rects?: HighlightRect[]) => void;
  onOpenNoteModal: (text: string, page: number, rects?: HighlightRect[]) => void;
  onLookupWord: (req: WordLookupRequest) => void;
  onReadSelection: (text: string) => void;
  onDropFile: (file: File) => void;
  onDropTab?: (tabId: string) => void;
  onDropPane?: (sourcePaneId: PaneId) => void;
  onSwapHorizontal?: () => void;
  onSwapVertical?: () => void;
  onToggleSplitDirection?: () => void;
  onPaneDragStart?: (paneId: PaneId) => void;
  onPaneDragEnd?: () => void;
  onClosePane?: () => void;
  onCyclePageFooterMode?: () => void;
}

interface BookFlipSnapshot {
  nonce: number;
  dir: 'next' | 'prev';
  fromCol: number;
  toCol: number;
  fromHtml: string;
  toHtml: string;
  isSpread: boolean;
  isRtl: boolean;
}

interface FixedFlipSnapshot {
  nonce: number;
  dir: 'next' | 'prev';
  kind: 'pdf' | 'cbz';
  fromPages: number[];
  toPages: number[];
  pageUrls: Map<number, string>;
  isSpread: boolean;
  isRtl: boolean;
  smartDark: boolean;
  softDim: boolean;
}

interface DragFlipState {
  mode: 'reflow' | 'pdf' | 'cbz';
  dir: 'next' | 'prev';
  progress: number;
  settling: null | { target: 0 | 1; ms: number };
  isSpread: boolean;
  isRtl: boolean;
  fromCol?: number;
  toCol?: number;
  fromHtml?: string;
  toHtml?: string;
  crossChapterTarget?: number;
  crossChapterEnd?: boolean;
  fromPages?: number[];
  toPages?: number[];
  targetFixedPage?: number;
  pageUrls?: Map<number, string>;
  smartDark?: boolean;
  softDim?: boolean;
}

interface ActiveDragSession {
  pointerId: number;
  startX: number;
  lastX: number;
  lastTime: number;
  velocity: number;
  edge: 'left' | 'right';
  dir: 'next' | 'prev';
  width: number;
  dragging: boolean;
  base: Omit<DragFlipState, 'progress' | 'settling'>;
}

const COLORS: HighlightColor[] = ['amber', 'sage', 'sky', 'rose'];

export const ReaderPane: React.FC<ReaderPaneProps> = ({
  paneId,
  doc,
  tab,
  settings,
  annotations,
  savedScrollOffset,
  isFocusedPane,
  showMiniHeader,
  paneLabel,
  swapHorizontalTitle,
  swapVerticalTitle,
  splitDirection,
  isPaneDragTarget,
  displayBookPage,
  displayTotalBookPages,
  searchOpen,
  ttsOpen,
  activeTtsSentence,
  bookPageMap,
  bookTurnCommand,
  onFocusPane,
  onCloseSearch,
  onChangePage,
  onStepFixedPage,
  onBookPageChange,
  onMeasuredPageMap,
  onZoomDelta,
  onEffectiveScaleChange,
  onSelectAnnotation,
  onScrollOffsetChange,
  onContextMenuRequest,
  onCopyText,
  onQuickHighlight,
  onOpenNoteModal,
  onLookupWord,
  onReadSelection,
  onDropFile,
  onDropTab,
  onDropPane,
  onSwapHorizontal,
  onSwapVertical,
  onToggleSplitDirection,
  onPaneDragStart,
  onPaneDragEnd,
  onClosePane,
  onCyclePageFooterMode,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const pillRef = useRef<HTMLDivElement>(null);
  const scrollSaveTimerRef = useRef<number | null>(null);
  const continuousSyncTimerRef = useRef<number | null>(null);
  const scrollDrivenPageRef = useRef<number | null>(null);
  const programmaticScrollUntilRef = useRef<number>(0);
  const restoredKeyRef = useRef<string>('');
  const measuredHeightsRef = useRef<Map<number, number>>(new Map());
  const lastEmittedPageMapSigRef = useRef<string>('');
  const bookColsRef = useRef<HTMLDivElement>(null);
  const bookClipRef = useRef<HTMLDivElement>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const paginatedCountsRef = useRef<Map<number, number>>(new Map());
  const anchorOffsetsRef = useRef<Map<string, number>>(new Map());
  const lastPaginatedSigRef = useRef<string>('');
  const pendingAnchorRef = useRef<string | null>(null);
  const pendingRestoreRatioRef = useRef<number | null>(null);
  const savedScrollOffsetRef = useRef<number | undefined>(savedScrollOffset);
  savedScrollOffsetRef.current = savedScrollOffset;
  const displayBookPageRef = useRef<number | undefined>(displayBookPage);
  displayBookPageRef.current = displayBookPage;
  const bookPageMapRef = useRef<VirtualBookPageMap | undefined>(bookPageMap);
  bookPageMapRef.current = bookPageMap;
  const prevBookNavKeyRef = useRef<string>('');
  const bookOffsetSaveTimerRef = useRef<number | null>(null);
  const latestBookOffsetRef = useRef<{ docId: string; page: number; ratio: number } | null>(null);
  const onScrollOffsetChangeRef = useRef(onScrollOffsetChange);
  onScrollOffsetChangeRef.current = onScrollOffsetChange;
  const onMeasuredPageMapRef = useRef(onMeasuredPageMap);
  onMeasuredPageMapRef.current = onMeasuredPageMap;
  const lastCachedSigRef = useRef<string>('');
  const restoredBookKeyRef = useRef<string>('');
  const lastWheelTurnAtRef = useRef<number>(0);
  const lastHandledTurnNonceRef = useRef<number>(0);
  const pendingChapterEndRef = useRef<boolean>(false);
  const [bookColIndex, setBookColIndex] = useState(0);
  const [bookTotalCols, setBookTotalCols] = useState(1);
  const [suppressTurnAnim, setSuppressTurnAnim] = useState(false);
  const [turnAnim, setTurnAnim] = useState<{ dir: 'next' | 'prev'; nonce: number } | null>(null);
  const [flipSnapshot, setFlipSnapshot] = useState<BookFlipSnapshot | null>(null);
  const [fixedFlipSnapshot, setFixedFlipSnapshot] = useState<FixedFlipSnapshot | null>(null);
  const [fixedTurnAnim, setFixedTurnAnim] = useState<{ dir: 'next' | 'prev'; nonce: number } | null>(null);
  const [dragFlip, setDragFlip] = useState<DragFlipState | null>(null);
  const [clipFlipH, setClipFlipH] = useState(false);
  const turnAnimTimerRef = useRef<number | null>(null);
  const flipSnapshotTimerRef = useRef<number | null>(null);
  const fixedFlipTimerRef = useRef<number | null>(null);
  const fixedTurnAnimTimerRef = useRef<number | null>(null);
  const dragSettleTimerRef = useRef<number | null>(null);
  const dragSettleRafRef = useRef<number | null>(null);
  const dragSessionRef = useRef<ActiveDragSession | null>(null);
  const suppressNextFixedAutoFlipRef = useRef(false);
  const suppressNextReflowChapterFlipRef = useRef(false);
  const prevBookChapterRef = useRef<{
    docId: string;
    page: number;
    html: string;
    col: number;
  } | null>(null);
  const pdfSnapshotCacheRef = useRef<Map<number, string>>(new Map());
  const prevFixedViewRef = useRef<{ docId: string; layout: string; pages: number[] } | null>(null);
  const turnAnimNonceRef = useRef(0);
  const currentDisplayHtmlRef = useRef<string>('');

  const [pdfProxy, setPdfProxy] = useState<PDFDocumentProxy | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 820, height: 680 });
  const [pdfNaturalSize, setPdfNaturalSize] = useState({ width: 612, height: 792 });
  const [selection, setSelection] = useState<SelectionInfo | null>(null);
  const [pillPos, setPillPos] = useState<{ left: number; top: number; ready: boolean }>({
    left: 0,
    top: 0,
    ready: false,
  });
  const [draggingFile, setDraggingFile] = useState(false);
  const [draggingPaneOver, setDraggingPaneOver] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [searchListOpen, setSearchListOpen] = useState(true);
  const [integrityDismissedFor, setIntegrityDismissedFor] = useState<string | null>(null);
  const [integrityExpanded, setIntegrityExpanded] = useState(false);
  const [rulerY, setRulerY] = useState<number | null>(null);

  useEffect(() => {
    setIntegrityExpanded(false);
  }, [doc.id]);

  // Group annotations by page for O(1) lookup inside PdfPageView
  const annotationsByPage = useMemo(() => {
    const map = new Map<number, Annotation[]>();
    for (const ann of annotations) {
      if (ann.docId !== doc.id) continue;
      const list = map.get(ann.page) ?? [];
      list.push(ann);
      map.set(ann.page, list);
    }
    return map;
  }, [annotations, doc.id]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => {
      setViewportSize({
        width: Math.max(200, el.clientWidth),
        height: Math.max(180, el.clientHeight),
      });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (doc.format !== 'pdf' || !doc.pdfBytes) {
      setPdfProxy(null);
      setPdfError(null);
      return;
    }
    let cancelled = false;
    setPdfError(null);
    getOrLoadPdfProxy(doc.id, doc.pdfBytes)
      .then(async (pdf) => {
        if (cancelled) return;
        setPdfProxy(pdf);
        try {
          const firstPage = await pdf.getPage(1);
          const vp = firstPage.getViewport({ scale: 1 });
          if (!cancelled) setPdfNaturalSize({ width: vp.width, height: vp.height });
        } catch {
          // Keep default US Letter dimensions
        }
      })
      .catch((err) => {
        if (!cancelled) setPdfError(err instanceof Error ? err.message : 'Unable to load PDF.');
      });

    return () => {
      cancelled = true;
    };
  }, [doc.id, doc.format, doc.pdfBytes]);

  useEffect(() => {
    if (searchOpen) window.setTimeout(() => searchInputRef.current?.focus(), 30);
  }, [searchOpen]);

  const isReflowableBook = Boolean(
    doc.chapters && doc.format !== 'pdf' && doc.format !== 'cbz' && doc.format !== 'cbt'
  );
  const isBookPaginated =
    isReflowableBook &&
    (tab.layout === 'single' || tab.layout === 'spread') &&
    settings.writingMode !== 'vertical-rl';
  const isBookSpread = isBookPaginated && tab.layout === 'spread' && viewportSize.width >= 780;
  const bookGap = isBookSpread ? 48 : 40;
  const bookPadX = isBookSpread ? 38 : 44;
  const bookPadY = 28;
  const bookFooterH = 32;
  const bookZoomScale = tab.fitMode === 'custom' ? tab.zoom : 1;
  const bookFrameMaxW = isBookSpread
    ? Math.min(
        Math.round(settings.contentMaxWidth * 1.92 * bookZoomScale),
        Math.max(620, Math.floor(viewportSize.width - 76))
      )
    : Math.min(
        Math.round(settings.contentMaxWidth * bookZoomScale),
        Math.max(300, Math.floor(viewportSize.width - 88))
      );
  const bookColW = isBookSpread
    ? Math.max(220, Math.floor((bookFrameMaxW - bookPadX * 2 - bookGap) / 2))
    : Math.max(240, bookFrameMaxW - bookPadX * 2);
  const bookClipW = isBookSpread ? bookColW * 2 + bookGap : bookColW;
  const bookFrameOuterW = bookClipW + bookPadX * 2;
  const bookFrameOuterH = Math.max(340, Math.floor(viewportSize.height - 28));
  const bookClipH = Math.max(240, bookFrameOuterH - bookPadY * 2 - bookFooterH);
  const bookColStride = bookColW + bookGap;
  const bookStepCols = isBookSpread ? 2 : 1;
  const bookMaxColIndex = isBookSpread
    ? Math.max(0, Math.floor((bookTotalCols - 1) / 2) * 2)
    : Math.max(0, bookTotalCols - 1);
  const isRtlBook = settings.writingMode === 'horizontal-rtl';
  const isRtlNav = isRtlReadingDirection(settings.writingMode);
  const flipAnim = settings.pageFlipAnimation ?? 'flip';
  const bookLayoutCacheKey = `${doc.id}|${bookColW}|${bookClipH}|${bookGap}|${isBookSpread ? 2 : 1}|${settings.fontFamily}|${settings.fontSize}|${settings.lineHeight}|${settings.writingMode}|${tab.fitMode === 'custom' ? tab.zoom : 1}`;
  const cachedBookMap = isBookPaginated ? getCachedBookPageMap(bookLayoutCacheKey) : undefined;
  const activeBookPageMap = cachedBookMap ?? bookPageMap ?? doc.bookPageMap;

  useEffect(() => {
    return () => {
      if (turnAnimTimerRef.current !== null) window.clearTimeout(turnAnimTimerRef.current);
      if (flipSnapshotTimerRef.current !== null) window.clearTimeout(flipSnapshotTimerRef.current);
      if (fixedFlipTimerRef.current !== null) window.clearTimeout(fixedFlipTimerRef.current);
      if (fixedTurnAnimTimerRef.current !== null) window.clearTimeout(fixedTurnAnimTimerRef.current);
      if (dragSettleTimerRef.current !== null) window.clearTimeout(dragSettleTimerRef.current);
      if (dragSettleRafRef.current !== null) window.cancelAnimationFrame(dragSettleRafRef.current);
    };
  }, []);

  const computeShouldClipFlipH = useCallback((): boolean => {
    const vp = viewportRef.current;
    return Boolean(vp && vp.scrollLeft <= 1 && vp.scrollWidth <= vp.clientWidth + 6);
  }, []);

  const triggerTurnAnim = useCallback(
    (delta: -1 | 1) => {
      if (flipAnim !== 'fade') return;
      if (turnAnimTimerRef.current !== null) window.clearTimeout(turnAnimTimerRef.current);
      turnAnimNonceRef.current += 1;
      setTurnAnim({ dir: delta > 0 ? 'next' : 'prev', nonce: turnAnimNonceRef.current });
      turnAnimTimerRef.current = window.setTimeout(() => {
        turnAnimTimerRef.current = null;
        setTurnAnim(null);
      }, 220);
    },
    [flipAnim]
  );

  const startFlipSnapshot = useCallback(
    (delta: -1 | 1, toCol: number, toHtml: string) => {
      if (settings.pageTurnSound) playPageTurnSound();
      if (flipAnim !== 'flip') return;
      if (flipSnapshotTimerRef.current !== null) window.clearTimeout(flipSnapshotTimerRef.current);
      turnAnimNonceRef.current += 1;
      setClipFlipH(computeShouldClipFlipH());
      setFlipSnapshot({
        nonce: turnAnimNonceRef.current,
        dir: delta > 0 ? 'next' : 'prev',
        fromCol: bookColIndex,
        toCol,
        fromHtml: currentDisplayHtmlRef.current,
        toHtml,
        isSpread: isBookSpread,
        isRtl: isRtlNav,
      });
      flipSnapshotTimerRef.current = window.setTimeout(() => {
        flipSnapshotTimerRef.current = null;
        setFlipSnapshot(null);
        setClipFlipH(false);
      }, isBookSpread ? 580 : 560);
    },
    [flipAnim, bookColIndex, isBookSpread, isRtlNav, settings.pageTurnSound, computeShouldClipFlipH]
  );

  const flipToElementInColumns = useCallback(
    (el: HTMLElement | null) => {
      const colsEl = bookColsRef.current;
      if (!el || !colsEl || !isBookPaginated) return;
      const liveCols = Math.max(1, Math.round((colsEl.scrollWidth + bookGap) / bookColStride));
      const liveMaxCol = isBookSpread
        ? Math.max(0, Math.floor((liveCols - 1) / 2) * 2)
        : Math.max(0, liveCols - 1);
      const colsRect = colsEl.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const elOffset = isRtlBook ? colsRect.right - elRect.right : elRect.left - colsRect.left;
      const rawCol = Math.max(0, Math.floor((elOffset + 4) / bookColStride));
      const aligned = isBookSpread ? Math.floor(rawCol / 2) * 2 : rawCol;
      setBookTotalCols(liveCols);
      setBookColIndex(Math.min(liveMaxCol, aligned));
    },
    [isBookPaginated, isBookSpread, isRtlBook, bookGap, bookColStride]
  );

  const turnBookPage = useCallback(
    (delta: -1 | 1) => {
      if (!isBookPaginated) return;
      pendingAnchorRef.current = null;
      pendingRestoreRatioRef.current = null;
      if (bookClipRef.current && bookClipRef.current.scrollLeft !== 0) {
        bookClipRef.current.scrollLeft = 0;
      }
      const maxCol = isBookSpread
        ? Math.max(0, Math.floor((bookTotalCols - 1) / 2) * 2)
        : Math.max(0, bookTotalCols - 1);
      if (delta > 0) {
        if (bookColIndex + bookStepCols <= maxCol) {
          const nextCol = bookColIndex + bookStepCols;
          startFlipSnapshot(1, nextCol, currentDisplayHtmlRef.current);
          triggerTurnAnim(1);
          setBookColIndex(nextCol);
        } else if (tab.currentPage < doc.totalPages) {
          const nextCh = doc.chapters?.[tab.currentPage];
          suppressNextReflowChapterFlipRef.current = true;
          startFlipSnapshot(1, 0, nextCh?.html ?? currentDisplayHtmlRef.current);
          triggerTurnAnim(1);
          onChangePage(tab.currentPage + 1, undefined, false);
        }
      } else {
        if (bookColIndex - bookStepCols >= 0) {
          const nextCol = bookColIndex - bookStepCols;
          startFlipSnapshot(-1, nextCol, currentDisplayHtmlRef.current);
          triggerTurnAnim(-1);
          setBookColIndex(nextCol);
        } else if (bookColIndex > 0) {
          startFlipSnapshot(-1, 0, currentDisplayHtmlRef.current);
          triggerTurnAnim(-1);
          setBookColIndex(0);
        } else if (tab.currentPage > 1) {
          const prevCh = doc.chapters?.[tab.currentPage - 2];
          const prevChapterCols =
            paginatedCountsRef.current.get(tab.currentPage - 1) ??
            activeBookPageMap?.spans.find((s) => s.chapterIndex === tab.currentPage - 1)?.pageCount ??
            1;
          const prevMaxCol = isBookSpread
            ? Math.max(0, Math.floor((prevChapterCols - 1) / 2) * 2)
            : Math.max(0, prevChapterCols - 1);
          suppressNextReflowChapterFlipRef.current = true;
          startFlipSnapshot(-1, prevMaxCol, prevCh?.html ?? currentDisplayHtmlRef.current);
          triggerTurnAnim(-1);
          onChangePage(tab.currentPage - 1, undefined, true);
        }
      }
    },
    [
      isBookPaginated,
      isBookSpread,
      bookTotalCols,
      bookColIndex,
      bookStepCols,
      tab.currentPage,
      doc.totalPages,
      doc.chapters,
      activeBookPageMap,
      onChangePage,
      triggerTurnAnim,
      startFlipSnapshot,
    ]
  );

  // Handle keyboard / TopBar page turn commands in Book Paginated mode
  useEffect(() => {
    if (!isBookPaginated || !bookTurnCommand) return;
    if (bookTurnCommand.nonce === lastHandledTurnNonceRef.current) return;
    lastHandledTurnNonceRef.current = bookTurnCommand.nonce;
    turnBookPage(bookTurnCommand.delta);
  }, [isBookPaginated, bookTurnCommand, turnBookPage]);

  // Reset column index ONLY when an explicit navigation occurs (never when savedScrollOffset updates!)
  useEffect(() => {
    if (!isBookPaginated) return;
    const navKey = `${doc.id}:${tab.currentPage}:${tab.chapterNavNonce ?? 0}:${tab.activeAnchor ?? ''}:${tab.anchorNonce ?? 0}:${tab.targetScrollRatio ?? ''}:${tab.scrollNonce ?? 0}:${tab.startAtChapterEnd ? 1 : 0}`;
    if (prevBookNavKeyRef.current === navKey) return;
    prevBookNavKeyRef.current = navKey;

    pendingChapterEndRef.current = Boolean(tab.startAtChapterEnd);
    pendingAnchorRef.current = tab.activeAnchor || null;
    const key = `${doc.id}:${tab.currentPage}`;
    const saved = savedScrollOffsetRef.current;
    const shouldRestore =
      !tab.activeAnchor &&
      !tab.startAtChapterEnd &&
      tab.targetScrollRatio === undefined &&
      restoredBookKeyRef.current !== key &&
      typeof saved === 'number' &&
      saved > 0.01;
    if (shouldRestore) {
      restoredBookKeyRef.current = key;
      pendingRestoreRatioRef.current = saved;
    } else if (!tab.activeAnchor && tab.targetScrollRatio === undefined) {
      restoredBookKeyRef.current = key;
      pendingRestoreRatioRef.current = null;
      const dPage = displayBookPageRef.current;
      const mapSpan = bookPageMapRef.current?.spans.find((s) => s.chapterIndex === tab.currentPage);
      if (
        !tab.startAtChapterEnd &&
        typeof dPage === 'number' &&
        mapSpan &&
        dPage >= mapSpan.startPage &&
        dPage <= mapSpan.endPage &&
        dPage > mapSpan.startPage
      ) {
        const rawCol = dPage - mapSpan.startPage;
        setBookColIndex(isBookSpread ? Math.floor(rawCol / 2) * 2 : rawCol);
      } else {
        setBookColIndex(0);
      }
    }
  }, [
    doc.id,
    tab.currentPage,
    tab.chapterNavNonce,
    tab.startAtChapterEnd,
    tab.activeAnchor,
    tab.anchorNonce,
    tab.targetScrollRatio,
    tab.scrollNonce,
    isBookPaginated,
  ]);

  // Clear per-chapter column count & anchor caches when layout geometry or typography changes
  useEffect(() => {
    paginatedCountsRef.current.clear();
    anchorOffsetsRef.current.clear();
    lastPaginatedSigRef.current = '';
    lastCachedSigRef.current = '';
  }, [
    doc.id,
    bookColW,
    bookClipH,
    bookGap,
    isBookSpread,
    settings.fontSize,
    settings.lineHeight,
    settings.fontFamily,
    settings.writingMode,
    tab.zoom,
  ]);

  // Measure CSS multi-column count & TOC anchor offsets for the active chapter
  useEffect(() => {
    if (!isBookPaginated || !doc.chapters) return;
    const colsEl = bookColsRef.current;
    if (!colsEl) return;
    let timerId: number | null = null;

    const measureCols = () => {
      const el = bookColsRef.current;
      if (!el || !doc.chapters) return;
      const cols = Math.max(1, Math.round((el.scrollWidth + bookGap) / bookColStride));
      setBookTotalCols(cols);
      const maxCol = isBookSpread
        ? Math.max(0, Math.floor((cols - 1) / 2) * 2)
        : Math.max(0, cols - 1);

      if (pendingAnchorRef.current) {
        const escaped = CSS.escape(pendingAnchorRef.current);
        const anchorTarget = el.querySelector<HTMLElement>(
          `[id="${escaped}"], a[name="${escaped}"]`
        );
        if (anchorTarget) {
          const colsRect = el.getBoundingClientRect();
          const targetRect = anchorTarget.getBoundingClientRect();
          const elOffset = isRtlBook ? colsRect.right - targetRect.right : targetRect.left - colsRect.left;
          const rawCol = Math.max(0, Math.floor((elOffset + 4) / bookColStride));
          const aligned = isBookSpread ? Math.floor(rawCol / 2) * 2 : rawCol;
          setBookColIndex(Math.min(maxCol, aligned));
          pendingAnchorRef.current = null;
        } else {
          setBookColIndex((cur) => Math.min(cur, maxCol));
        }
      } else if (pendingChapterEndRef.current) {
        pendingChapterEndRef.current = false;
        setBookColIndex(maxCol);
      } else if (pendingRestoreRatioRef.current !== null) {
        const restoreRatio = Math.max(0, Math.min(1, pendingRestoreRatioRef.current));
        pendingRestoreRatioRef.current = null;
        const target = Math.round(restoreRatio * Math.max(0, cols - 1));
        const aligned = isBookSpread ? Math.floor(target / 2) * 2 : target;
        setBookColIndex(Math.min(maxCol, aligned));
      } else {
        setBookColIndex((cur) => Math.min(cur, maxCol));
      }

      paginatedCountsRef.current.set(tab.currentPage, cols);
      const elRect = el.getBoundingClientRect();
      for (const item of doc.toc) {
        if (item.page !== tab.currentPage || !item.anchor) continue;
        const esc = CSS.escape(item.anchor);
        const node = el.querySelector<HTMLElement>(`[id="${esc}"], a[name="${esc}"]`);
        if (node) {
          const nRect = node.getBoundingClientRect();
          const offsetPx = isRtlBook ? elRect.right - nRect.right : nRect.left - elRect.left;
          const colOffset = Math.max(0, Math.min(cols - 1, Math.floor((offsetPx + 4) / bookColStride)));
          anchorOffsetsRef.current.set(`${item.page}#${item.anchor}`, colOffset);
        }
      }

      const nextMap = updateBookPageMapWithChapterCounts(
        doc.chapters,
        paginatedCountsRef.current,
        doc.bookPageMap,
        anchorOffsetsRef.current
      );
      const anchorSig = nextMap.anchorPages
        ? Object.entries(nextMap.anchorPages).map(([k, v]) => `${k}=${v}`).sort().join(',')
        : '';
      const sig = `${doc.id}:cols:${nextMap.totalBookPages}:${nextMap.spans.map((s) => s.pageCount).join(',')}|${anchorSig}`;
      if (sig !== lastPaginatedSigRef.current) {
        lastPaginatedSigRef.current = sig;
        onMeasuredPageMapRef.current?.(doc.id, nextMap);
      }
    };

    const schedule = () => {
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(measureCols, 60);
    };

    measureCols();
    const raf = window.requestAnimationFrame(measureCols);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(schedule);
      ro.observe(colsEl);
    }
    colsEl.addEventListener('load', schedule, true);

    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      window.cancelAnimationFrame(raf);
      ro?.disconnect();
      colsEl.removeEventListener('load', schedule, true);
    };
  }, [
    isBookPaginated,
    isBookSpread,
    bookGap,
    bookColStride,
    bookColW,
    bookClipH,
    doc.id,
    doc.chapters,
    doc.toc,
    doc.bookPageMap,
    tab.currentPage,
    settings.fontSize,
    settings.lineHeight,
    settings.fontFamily,
    settings.writingMode,
    isRtlBook,
    tab.zoom,
  ]);

  // Background offscreen full-book column & TOC anchor measurement (debounced 250ms for smooth resize)
  useEffect(() => {
    if (!isBookPaginated || !doc.chapters || doc.chapters.length === 0) return;
    if (typeof document === 'undefined') return;

    const cached = getCachedBookPageMap(bookLayoutCacheKey);
    if (cached) {
      paginatedCountsRef.current.clear();
      for (const span of cached.spans) {
        paginatedCountsRef.current.set(span.chapterIndex, span.pageCount);
      }
      if (bookLayoutCacheKey !== lastCachedSigRef.current) {
        lastCachedSigRef.current = bookLayoutCacheKey;
        onMeasuredPageMapRef.current?.(doc.id, cached);
      }
      return;
    }

    let cancelled = false;
    let rafId: number | null = null;
    let debounceTimer: number | null = null;
    let host: HTMLDivElement | null = null;

    const startMeasurement = () => {
      if (cancelled || !doc.chapters) return;

      const fontCss =
        settings.fontFamily === 'sans'
          ? 'var(--font-sans)'
          : settings.fontFamily === 'mono'
            ? 'var(--font-mono)'
            : 'var(--font-serif)';
      const readingSizePx = Math.round(settings.fontSize * (tab.fitMode === 'custom' ? tab.zoom : 1));

      host = document.createElement('div');
      host.setAttribute('aria-hidden', 'true');
      host.style.cssText =
        'position:fixed;left:-20000px;top:0;visibility:hidden;pointer-events:none;contain:layout style;';
      const probeWritingClass =
        settings.writingMode === 'vertical-rl'
          ? 'mode-vertical-rl'
          : settings.writingMode === 'horizontal-rtl'
            ? 'mode-horizontal-rtl'
            : '';
      const probe = document.createElement('article');
      probe.className = `reflow-book-columns ${probeWritingClass}`.trim();
      probe.style.width = `${bookClipW}px`;
      probe.style.height = `${bookClipH}px`;
      probe.style.columnWidth = `${bookColW}px`;
      probe.style.columnGap = `${bookGap}px`;
      probe.style.setProperty('--reading-font', fontCss);
      probe.style.setProperty('--reading-size', `${readingSizePx}px`);
      probe.style.setProperty('--reading-lh', String(settings.lineHeight));
      probe.style.setProperty('--book-col-h', `${bookClipH}px`);
      host.appendChild(probe);
      document.body.appendChild(host);

      const anchorsByChapter = new Map<number, string[]>();
      for (const item of doc.toc) {
        if (!item.anchor) continue;
        const list = anchorsByChapter.get(item.page) ?? [];
        if (!list.includes(item.anchor)) list.push(item.anchor);
        anchorsByChapter.set(item.page, list);
      }

      const chapters = doc.chapters;
      const waitFrame = () =>
        new Promise<void>((resolve) => {
          rafId = window.requestAnimationFrame(() => resolve());
        });

      const emitIfChanged = () => {
        const nextMap = updateBookPageMapWithChapterCounts(
          chapters,
          paginatedCountsRef.current,
          doc.bookPageMap,
          anchorOffsetsRef.current
        );
        const anchorSig = nextMap.anchorPages
          ? Object.entries(nextMap.anchorPages).map(([k, v]) => `${k}=${v}`).sort().join(',')
          : '';
        const sig = `${doc.id}:cols:${nextMap.totalBookPages}:${nextMap.spans.map((s) => s.pageCount).join(',')}|${anchorSig}`;
        if (sig !== lastPaginatedSigRef.current) {
          lastPaginatedSigRef.current = sig;
          lastCachedSigRef.current = bookLayoutCacheKey;
          setCachedBookPageMap(bookLayoutCacheKey, nextMap);
          onMeasuredPageMapRef.current?.(doc.id, nextMap);
        }
      };

      const run = async () => {
        for (let i = 0; i < chapters.length; i++) {
          if (cancelled) return;
          const ch = chapters[i];
          const wrapper = document.createElement('div');
          wrapper.innerHTML = ch.html;
          probe.innerHTML = '';
          probe.appendChild(wrapper);

          const imgs = Array.from(probe.querySelectorAll('img'));
          if (imgs.length > 0) {
            await Promise.race([
              Promise.all(
                imgs.map((img) =>
                  img.complete
                    ? Promise.resolve()
                    : img.decode().catch(() => undefined)
                )
              ),
              new Promise<void>((resolve) => window.setTimeout(resolve, 180)),
            ]);
          }
          if (cancelled) return;

          const cols = Math.max(1, Math.round((probe.scrollWidth + bookGap) / bookColStride));
          paginatedCountsRef.current.set(ch.index, cols);

          const chAnchors = anchorsByChapter.get(ch.index);
          if (chAnchors && chAnchors.length > 0) {
            const probeRect = probe.getBoundingClientRect();
            for (const anchor of chAnchors) {
              const esc = CSS.escape(anchor);
              const node = probe.querySelector<HTMLElement>(`[id="${esc}"], a[name="${esc}"]`);
              if (node) {
                const nRect = node.getBoundingClientRect();
                const offsetPx = isRtlBook ? probeRect.right - nRect.right : nRect.left - probeRect.left;
                const colOffset = Math.max(
                  0,
                  Math.min(cols - 1, Math.floor((offsetPx + 4) / bookColStride))
                );
                anchorOffsetsRef.current.set(`${ch.index}#${anchor}`, colOffset);
              }
            }
          }

          if ((i + 1) % 3 === 0) {
            await waitFrame();
          }
        }
        if (!cancelled) {
          emitIfChanged();
        }
      };

      void run().finally(() => {
        host?.remove();
        host = null;
      });
    };

    debounceTimer = window.setTimeout(startMeasurement, 250);

    return () => {
      cancelled = true;
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      host?.remove();
      host = null;
    };
  }, [
    isBookPaginated,
    isBookSpread,
    bookClipW,
    bookClipH,
    bookColW,
    bookGap,
    bookColStride,
    doc.id,
    doc.chapters,
    doc.toc,
    doc.bookPageMap,
    settings.fontFamily,
    settings.fontSize,
    settings.lineHeight,
    settings.writingMode,
    tab.fitMode,
    tab.zoom,
    bookLayoutCacheKey,
  ]);

  // Keep TopBar virtual book page synced strictly 1:1 & persist mid-chapter position in Book Paginated mode
  useEffect(() => {
    if (!isBookPaginated || !activeBookPageMap || !onBookPageChange) return;
    const span = activeBookPageMap.spans.find((s) => s.chapterIndex === tab.currentPage);
    if (span && span.pageCount === bookTotalCols) {
      onBookPageChange(span.startPage + Math.min(bookColIndex, span.pageCount - 1));
    } else {
      const ratio =
        bookTotalCols <= 1 ? 0 : Math.max(0, Math.min(1, bookColIndex / Math.max(1, bookTotalCols - 1)));
      onBookPageChange(chapterOffsetToBookPage(activeBookPageMap, tab.currentPage, ratio));
    }
    if (pendingRestoreRatioRef.current !== null || pendingChapterEndRef.current) return;
    if (bookOffsetSaveTimerRef.current !== null) window.clearTimeout(bookOffsetSaveTimerRef.current);
    const ratio =
      bookTotalCols <= 1 ? 0 : Math.max(0, Math.min(1, bookColIndex / Math.max(1, bookTotalCols - 1)));
    latestBookOffsetRef.current = { docId: doc.id, page: tab.currentPage, ratio: Number(ratio.toFixed(4)) };
    bookOffsetSaveTimerRef.current = window.setTimeout(() => {
      bookOffsetSaveTimerRef.current = null;
      const pending = latestBookOffsetRef.current;
      if (pending) onScrollOffsetChange(pending.docId, pending.page, pending.ratio);
    }, 220);
    return () => {
      if (bookOffsetSaveTimerRef.current !== null) {
        window.clearTimeout(bookOffsetSaveTimerRef.current);
        bookOffsetSaveTimerRef.current = null;
      }
    };
  }, [
    isBookPaginated,
    activeBookPageMap,
    doc.id,
    tab.currentPage,
    bookColIndex,
    bookTotalCols,
    onBookPageChange,
    onScrollOffsetChange,
  ]);

  // Flush unsaved mid-chapter reading offset immediately on unmount (e.g., Swap Pane / Close Tab)
  useEffect(() => {
    return () => {
      if (latestBookOffsetRef.current) {
        const { docId, page, ratio } = latestBookOffsetRef.current;
        onScrollOffsetChangeRef.current(docId, page, ratio);
      }
    };
  }, []);

  // Suppress horizontal slide animation briefly when column geometry or zoom changes
  useEffect(() => {
    setSuppressTurnAnim(true);
    const raf = window.requestAnimationFrame(() => setSuppressTurnAnim(false));
    return () => window.cancelAnimationFrame(raf);
  }, [bookColW, bookClipH, tab.zoom, isBookSpread]);

  useEffect(() => {
    if (!tab.activeAnchor || !viewportRef.current) return;
    const escaped = CSS.escape(tab.activeAnchor);
    const target =
      viewportRef.current.querySelector<HTMLElement>(
        `[data-page="${tab.currentPage}"] [id="${escaped}"], [data-page="${tab.currentPage}"] a[name="${escaped}"]`
      ) ??
      viewportRef.current.querySelector<HTMLElement>(
        `[id="${escaped}"], a[name="${escaped}"]`
      );
    if (target) {
      if (isBookPaginated) {
        const raf = window.requestAnimationFrame(() => flipToElementInColumns(target));
        return () => window.cancelAnimationFrame(raf);
      }
      programmaticScrollUntilRef.current = Date.now() + 750;
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [tab.activeAnchor, tab.anchorNonce, tab.currentPage, doc.id, isBookPaginated, flipToElementInColumns]);

  // Restore saved normalized scroll offset when opening a reflowable chapter/page
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp || tab.layout === 'continuous' || isBookPaginated || tab.activeAnchor) return;
    const key = `${doc.id}:${tab.currentPage}`;
    if (restoredKeyRef.current === key) return;
    restoredKeyRef.current = key;

    if (typeof savedScrollOffset === 'number' && savedScrollOffset > 0.01) {
      const raf = window.requestAnimationFrame(() => {
        const maxScroll = Math.max(0, vp.scrollHeight - vp.clientHeight);
        vp.scrollTop = savedScrollOffset * maxScroll;
      });
      return () => window.cancelAnimationFrame(raf);
    }
    vp.scrollTop = 0;
  }, [doc.id, tab.currentPage, tab.layout, isBookPaginated, tab.activeAnchor, savedScrollOffset]);

  const effectivePdfScale = useMemo(() => {
    // Account for viewport padding + sticky left/right edge turn arrows in paginated modes
    const horizontalPad = tab.layout === 'continuous' ? 48 : 124;
    const verticalPad = 56;
    const pagesAcross = tab.layout === 'spread' && doc.totalPages > 1 ? 2 : 1;
    const gap = 0;

    if (tab.fitMode === 'width') {
      const avail = Math.max(160, viewportSize.width - horizontalPad - gap);
      return Math.max(0.35, Math.min(2.6, avail / (pdfNaturalSize.width * pagesAcross)));
    }
    if (tab.fitMode === 'page') {
      const availW = Math.max(160, viewportSize.width - horizontalPad - gap);
      const availH = Math.max(160, viewportSize.height - verticalPad);
      return Math.max(
        0.35,
        Math.min(2.6, Math.min(availW / (pdfNaturalSize.width * pagesAcross), availH / pdfNaturalSize.height))
      );
    }
    return Math.max(0.35, Math.min(3.0, tab.zoom));
  }, [tab.fitMode, tab.zoom, tab.layout, doc.totalPages, viewportSize, pdfNaturalSize]);

  // Keep TopBar readout & zoom deltas synced with actual effective Fit-to-Width/Page scale
  useEffect(() => {
    if (!onEffectiveScaleChange) return;
    const scale = doc.format === 'pdf' ? effectivePdfScale : (tab.fitMode === 'custom' ? tab.zoom : 1);
    onEffectiveScaleChange(scale);
  }, [doc.format, effectivePdfScale, tab.fitMode, tab.zoom, onEffectiveScaleChange]);

  // Only shade/render 1 chapter in Book Paginated mode (even in 2-page Spread, which flows 1 chapter across 2 columns)
  const visiblePages = useMemo(() => {
    if (isBookPaginated) {
      return [Math.max(1, Math.min(doc.totalPages, tab.currentPage))];
    }
    if (tab.layout === 'continuous') {
      return Array.from({ length: doc.totalPages }, (_, i) => i + 1);
    }
    if (tab.layout === 'spread' && doc.totalPages > 1) {
      return computeFixedSpreadPages(
        tab.currentPage,
        doc.totalPages,
        Boolean(settings.spreadCoverPage)
      );
    }
    return [Math.max(1, Math.min(doc.totalPages, tab.currentPage))];
  }, [isBookPaginated, tab.layout, tab.currentPage, doc.totalPages, settings.spreadCoverPage]);

  const visiblePagesKey = visiblePages.join(',');

  // Clear bounded PDF snapshot LRU cache only when switching documents
  useEffect(() => {
    pdfSnapshotCacheRef.current.clear();
    setFixedFlipSnapshot(null);
    setFixedTurnAnim(null);
  }, [doc.id]);

  // Trigger 3D flip / fade when switching chapters externally in EPUB Book Mode (By Chapter, Shift+Arrows, TOC)
  useLayoutEffect(() => {
    if (!isBookPaginated || !doc.chapters) {
      prevBookChapterRef.current = null;
      return;
    }
    const ch = doc.chapters[Math.max(0, Math.min(doc.totalPages - 1, tab.currentPage - 1))];
    const curHtml = currentDisplayHtmlRef.current || ch?.html || '';
    const prev = prevBookChapterRef.current;
    prevBookChapterRef.current = {
      docId: doc.id,
      page: tab.currentPage,
      html: curHtml,
      col: bookColIndex,
    };

    if (!prev || prev.docId !== doc.id || prev.page === tab.currentPage) return;
    if (suppressNextReflowChapterFlipRef.current) {
      suppressNextReflowChapterFlipRef.current = false;
      return;
    }
    const dir: -1 | 1 = tab.currentPage > prev.page ? 1 : -1;
    if (settings.pageTurnSound) playPageTurnSound();
    if (flipAnim === 'fade') {
      triggerTurnAnim(dir);
      return;
    }
    if (flipAnim !== 'flip') return;
    if (flipSnapshotTimerRef.current !== null) window.clearTimeout(flipSnapshotTimerRef.current);
    const nextCols =
      paginatedCountsRef.current.get(tab.currentPage) ??
      activeBookPageMap?.spans.find((s) => s.chapterIndex === tab.currentPage)?.pageCount ??
      1;
    const targetCol = tab.startAtChapterEnd
      ? isBookSpread
        ? Math.max(0, Math.floor((nextCols - 1) / 2) * 2)
        : Math.max(0, nextCols - 1)
      : 0;
    turnAnimNonceRef.current += 1;
    setClipFlipH(computeShouldClipFlipH());
    setFlipSnapshot({
      nonce: turnAnimNonceRef.current,
      dir: dir > 0 ? 'next' : 'prev',
      fromCol: prev.col,
      toCol: targetCol,
      fromHtml: prev.html,
      toHtml: ch?.html ?? curHtml,
      isSpread: isBookSpread,
      isRtl: isRtlNav,
    });
    flipSnapshotTimerRef.current = window.setTimeout(() => {
      flipSnapshotTimerRef.current = null;
      setFlipSnapshot(null);
      setClipFlipH(false);
    }, isBookSpread ? 580 : 560);
  }, [
    isBookPaginated,
    doc.id,
    doc.chapters,
    doc.totalPages,
    tab.currentPage,
    tab.startAtChapterEnd,
    bookColIndex,
    activeBookPageMap,
    isBookSpread,
    isRtlNav,
    flipAnim,
    settings.pageTurnSound,
    triggerTurnAnim,
    computeShouldClipFlipH,
  ]);

  const handlePdfCanvasReady = useCallback((pageNumber: number, canvas: HTMLCanvasElement) => {
    if (canvas.width <= 0 || canvas.height <= 0) return;
    try {
      let dataUrl = '';
      try {
        dataUrl = canvas.toDataURL('image/webp', 0.86);
      } catch {
        dataUrl = '';
      }
      if (!dataUrl || !dataUrl.startsWith('data:image/')) {
        dataUrl = canvas.toDataURL('image/png');
      }
      const cache = pdfSnapshotCacheRef.current;
      cache.delete(pageNumber);
      cache.set(pageNumber, dataUrl);
      if (cache.size > 10) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey !== undefined) cache.delete(oldestKey);
      }
    } catch {
      // Ignore tainted or unsupported canvas exports cleanly
    }
  }, []);

  // Trigger 3D flip / slide / fade on PDF, CBZ/CBT, and non-paginated reflowable chapter turns
  useLayoutEffect(() => {
    const isFixedMedia = doc.format === 'pdf' || doc.format === 'cbz' || doc.format === 'cbt';
    const isNonPaginatedReflow = isReflowableBook && !isBookPaginated;
    if ((!isFixedMedia && !isNonPaginatedReflow) || tab.layout === 'continuous') {
      prevFixedViewRef.current = null;
      return;
    }

    const prev = prevFixedViewRef.current;
    prevFixedViewRef.current = { docId: doc.id, layout: tab.layout, pages: visiblePages };
    if (!prev || prev.docId !== doc.id || prev.layout !== tab.layout) return;
    if (prev.pages[0] === visiblePages[0]) return;

    if (suppressNextFixedAutoFlipRef.current) {
      suppressNextFixedAutoFlipRef.current = false;
      return;
    }

    const dir: 'next' | 'prev' = visiblePages[0] > prev.pages[0] ? 'next' : 'prev';
    if (settings.pageTurnSound) playPageTurnSound();

    if (flipAnim === 'flip' && isFixedMedia) {
      if (fixedFlipTimerRef.current !== null) window.clearTimeout(fixedFlipTimerRef.current);
      const urls = new Map<number, string>();
      const allNums = new Set<number>([...prev.pages, ...visiblePages]);
      for (const pNum of allNums) {
        if (doc.format === 'pdf') {
          const cached = pdfSnapshotCacheRef.current.get(pNum);
          if (cached) urls.set(pNum, cached);
        } else {
          const cbzUrl = doc.cbzPages?.[pNum - 1]?.url;
          if (cbzUrl) urls.set(pNum, cbzUrl);
        }
      }
      const isSpreadFlip = tab.layout === 'spread' && prev.pages.length > 1 && visiblePages.length > 1;
      turnAnimNonceRef.current += 1;
      setClipFlipH(computeShouldClipFlipH());
      setFixedFlipSnapshot({
        nonce: turnAnimNonceRef.current,
        dir,
        kind: doc.format === 'pdf' ? 'pdf' : 'cbz',
        fromPages: prev.pages,
        toPages: visiblePages,
        pageUrls: urls,
        isSpread: isSpreadFlip,
        isRtl: isRtlNav,
        smartDark: settings.pdfSmartDark,
        softDim: settings.pdfSoftImages,
      });
      fixedFlipTimerRef.current = window.setTimeout(() => {
        fixedFlipTimerRef.current = null;
        setFixedFlipSnapshot(null);
        setClipFlipH(false);
      }, isSpreadFlip ? 580 : 560);
    } else if (flipAnim === 'fade' || flipAnim === 'slide' || (flipAnim === 'flip' && isNonPaginatedReflow)) {
      if (fixedTurnAnimTimerRef.current !== null) window.clearTimeout(fixedTurnAnimTimerRef.current);
      turnAnimNonceRef.current += 1;
      setFixedTurnAnim({ dir, nonce: turnAnimNonceRef.current });
      fixedTurnAnimTimerRef.current = window.setTimeout(() => {
        fixedTurnAnimTimerRef.current = null;
        setFixedTurnAnim(null);
      }, 240);
    }
  }, [
    doc.id,
    doc.format,
    doc.cbzPages,
    tab.layout,
    visiblePagesKey,
    isReflowableBook,
    isBookPaginated,
    flipAnim,
    isRtlNav,
    settings.pdfSmartDark,
    settings.pdfSoftImages,
    settings.pageTurnSound,
    computeShouldClipFlipH,
  ]);

  const totalDocWords = useMemo(() => {
    let total = 0;
    for (const t of doc.pageTexts) {
      if (t) total += t.split(/\s+/).filter(Boolean).length;
    }
    return total;
  }, [doc.pageTexts]);

  // Live DOM screen-page measurement for reflowable books in continuous/vertical scroll mode
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp || !isReflowableBook || isBookPaginated || !doc.chapters) {
      return;
    }
    if (doc.bookPageMap?.source === 'epub-pagelist') {
      return;
    }

    measuredHeightsRef.current.clear();
    let timerId: number | null = null;

    const measureNow = () => {
      const container = viewportRef.current;
      if (!container || !doc.chapters) return;
      const isVertical = settings.writingMode === 'vertical-rl';
      const articles = container.querySelectorAll<HTMLElement>('article.reflow-sheet[data-page]');
      for (const el of articles) {
        const rawNum = Number(el.getAttribute('data-page'));
        if (!Number.isFinite(rawNum) || rawNum <= 0) continue;
        const size = isVertical ? el.offsetWidth : el.offsetHeight;
        if (size > 0) {
          measuredHeightsRef.current.set(rawNum, size);
        }
      }
      if (measuredHeightsRef.current.size === 0) return;

      const pageViewportSize = isVertical
        ? Math.max(320, Math.round(viewportSize.width * 0.88))
        : Math.max(320, Math.round(viewportSize.height * 0.88));
      const contAnchorOffsets = new Map<string, number>();
      const unit = Math.max(320, pageViewportSize);
      for (const item of doc.toc) {
        if (!item.anchor) continue;
        const chEl = container.querySelector<HTMLElement>(
          `article.reflow-sheet[data-page="${item.page}"]`
        );
        if (!chEl) continue;
        const chSize = isVertical ? chEl.offsetWidth : chEl.offsetHeight;
        const chPages = Math.max(1, Math.ceil(Math.max(1, chSize - 32) / unit));
        const esc = CSS.escape(item.anchor);
        const node = chEl.querySelector<HTMLElement>(`[id="${esc}"], a[name="${esc}"]`);
        if (node && chSize > 0) {
          const chRect = chEl.getBoundingClientRect();
          const nRect = node.getBoundingClientRect();
          const rel = isVertical
            ? (chRect.right - nRect.right) / chSize
            : (nRect.top - chRect.top) / chSize;
          const ratio = Math.max(0, Math.min(1, rel));
          contAnchorOffsets.set(
            `${item.page}#${item.anchor}`,
            Math.round(ratio * Math.max(0, chPages - 1))
          );
        }
      }
      const nextMap = buildMeasuredBookPageMap(
        doc.chapters,
        measuredHeightsRef.current,
        pageViewportSize,
        doc.bookPageMap,
        contAnchorOffsets
      );
      const anchorSig = nextMap.anchorPages
        ? Object.entries(nextMap.anchorPages).map(([k, v]) => `${k}=${v}`).sort().join(',')
        : '';
      const sig = `${doc.id}:${nextMap.totalBookPages}:${nextMap.spans.map((s) => s.pageCount).join(',')}|${anchorSig}`;
      if (sig !== lastEmittedPageMapSigRef.current) {
        lastEmittedPageMapSigRef.current = sig;
        onMeasuredPageMap?.(doc.id, nextMap);
      }
    };

    const scheduleMeasure = () => {
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(measureNow, 120);
    };

    scheduleMeasure();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(scheduleMeasure);
      const stack = vp.querySelector('.pages-stack, .pages-spread');
      if (stack) ro.observe(stack);
      vp.querySelectorAll('article.reflow-sheet[data-page]').forEach((el) => ro?.observe(el));
    }

    const onMediaLoad = () => scheduleMeasure();
    vp.addEventListener('load', onMediaLoad, true);

    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      ro?.disconnect();
      vp.removeEventListener('load', onMediaLoad, true);
    };
  }, [
    doc.id,
    doc.format,
    doc.chapters,
    doc.bookPageMap,
    tab.layout,
    tab.currentPage,
    tab.zoom,
    viewportSize.width,
    viewportSize.height,
    settings.fontSize,
    settings.lineHeight,
    settings.contentMaxWidth,
    settings.fontFamily,
    settings.writingMode,
    onMeasuredPageMap,
  ]);

  // Keep TopBar virtual book page synced smoothly when measured page map settles (scroll modes)
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp || !activeBookPageMap || !onBookPageChange || isBookPaginated) return;
    if (tab.layout === 'continuous') {
      const vpRect = vp.getBoundingClientRect();
      const chEl = vp.querySelector<HTMLElement>(`[data-page="${tab.currentPage}"]`);
      if (chEl) {
        const chRect = chEl.getBoundingClientRect();
        const anchorLine = vpRect.top + vpRect.height * 0.25;
        const ratio =
          chRect.height > 0
            ? Math.max(0, Math.min(1, (anchorLine - chRect.top) / chRect.height))
            : 0;
        onBookPageChange(chapterOffsetToBookPage(activeBookPageMap, tab.currentPage, ratio));
      }
      return;
    }
    const maxScroll = vp.scrollHeight - vp.clientHeight;
    const ratio = maxScroll > 20 ? Math.max(0, Math.min(1, vp.scrollTop / maxScroll)) : 0;
    onBookPageChange(chapterOffsetToBookPage(activeBookPageMap, tab.currentPage, ratio));
  }, [activeBookPageMap, tab.currentPage, tab.layout, isBookPaginated, onBookPageChange]);

  // Jump to an exact intra-chapter offset when user types a Virtual Book Page in TopBar / Ctrl+G
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp || tab.targetScrollRatio === undefined || tab.scrollNonce === undefined) return;
    const raf = window.requestAnimationFrame(() => {
      const ratio = Math.max(0, Math.min(1, tab.targetScrollRatio ?? 0));
      if (isBookPaginated) {
        pendingChapterEndRef.current = false;
        const target = Math.round(ratio * Math.max(0, bookTotalCols - 1));
        const aligned = isBookSpread ? Math.floor(target / 2) * 2 : target;
        setBookColIndex(Math.min(bookMaxColIndex, aligned));
        return;
      }
      programmaticScrollUntilRef.current = Date.now() + 750;
      if (tab.layout === 'continuous') {
        const chEl = vp.querySelector<HTMLElement>(`[data-page="${tab.currentPage}"]`);
        if (chEl) {
          const vpRect = vp.getBoundingClientRect();
          const chRect = chEl.getBoundingClientRect();
          const chTopInScroll = chRect.top - vpRect.top + vp.scrollTop;
          const targetTop = Math.max(0, chTopInScroll + ratio * chRect.height - vp.clientHeight * 0.25);
          vp.scrollTo({ top: targetTop, behavior: 'smooth' });
          return;
        }
      }
      const maxScroll = Math.max(0, vp.scrollHeight - vp.clientHeight);
      vp.scrollTo({ top: ratio * maxScroll, behavior: 'smooth' });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [
    tab.targetScrollRatio,
    tab.scrollNonce,
    tab.currentPage,
    tab.layout,
    isBookPaginated,
    isBookSpread,
    bookTotalCols,
    bookMaxColIndex,
  ]);

  // Continuous-mode programmatic jump (TOC, Ctrl+G, Search, page input)
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp || tab.layout !== 'continuous' || tab.activeAnchor || tab.targetScrollRatio !== undefined) return;
    if (scrollDrivenPageRef.current === tab.currentPage) {
      scrollDrivenPageRef.current = null;
      return;
    }
    const target =
      vp.querySelector<HTMLElement>(`[data-vpage="${tab.currentPage}"]`) ??
      vp.querySelector<HTMLElement>(`[data-page="${tab.currentPage}"]`);
    if (target) {
      programmaticScrollUntilRef.current = Date.now() + 750;
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [doc.id, tab.currentPage, tab.layout, tab.activeAnchor]);

  // Non-passive Ctrl+Wheel smooth zoom (SumatraPDF muscle memory)
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const onNativeWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        onZoomDelta(e.deltaY < 0 ? 0.12 : -0.12);
      }
    };
    vp.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => vp.removeEventListener('wheel', onNativeWheel);
  }, [onZoomDelta]);

  const searchMatches = useMemo<SearchMatch[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: SearchMatch[] = [];
    doc.pageTexts.forEach((text, idx) => {
      const lower = text.toLowerCase();
      let start = 0;
      let occ = 0;
      while (true) {
        const pos = lower.indexOf(q, start);
        if (pos === -1) break;
        occ += 1;
        const snippetStart = Math.max(0, pos - 28);
        const snippetEnd = Math.min(text.length, pos + q.length + 34);
        const displayPage =
          activeBookPageMap && activeBookPageMap.totalBookPages > doc.totalPages
            ? chapterOffsetToBookPage(
                activeBookPageMap,
                idx + 1,
                text.length > 0 ? pos / text.length : 0
              )
            : idx + 1;
        results.push({
          page: idx + 1,
          displayPage,
          snippet: text.slice(snippetStart, snippetEnd),
          occurrenceInPage: occ,
          matchStart: pos - snippetStart,
          matchLen: q.length,
        });
        start = pos + q.length;
        if (results.length >= 200) return;
      }
    });
    return results;
  }, [searchQuery, doc.pageTexts, activeBookPageMap, doc.totalPages]);

  const activeSearchMatch =
    searchOpen && searchQuery.trim() && searchMatches.length > 0
      ? searchMatches[activeMatchIdx] ?? searchMatches[0]
      : null;

  const activeSearchQuery = searchOpen ? searchQuery : '';

  const shadedChaptersHtml = useMemo(() => {
    if (!doc.chapters) return new Map<string, string>();
    const map = new Map<string, string>();
    for (const p of visiblePages) {
      const ch = doc.chapters[p - 1];
      if (!ch) continue;
      // Apply inline saved highlights FIRST so CEFR shading leaves <mark> clean and readable
      const withHighlights = applyReflowHighlights(ch.html, annotationsByPage.get(p) ?? []);
      const withCefr =
        settings.cefrThreshold === 'off'
          ? withHighlights
          : shadeHtmlWithCefr(withHighlights, settings.cefrThreshold);
      const activeOcc =
        activeSearchMatch && activeSearchMatch.page === p
          ? activeSearchMatch.occurrenceInPage
          : undefined;
      const withSearch = activeSearchQuery.trim()
        ? applySearchHighlights(withCefr, activeSearchQuery, activeOcc)
        : withCefr;
      map.set(ch.id, withSearch);
    }
    return map;
  }, [
    doc.chapters,
    visiblePages,
    settings.cefrThreshold,
    annotationsByPage,
    activeSearchQuery,
    activeSearchMatch,
  ]);

  // Zero-DOM-mutation Read Aloud sentence highlighting via CSS Custom Highlight API
  useEffect(() => {
    const cssHighlights =
      typeof CSS !== 'undefined' && 'highlights' in CSS
        ? (CSS as unknown as {
            highlights: {
              set: (name: string, h: unknown) => void;
              delete: (name: string) => boolean;
            };
          }).highlights
        : null;

    const clearHighlight = () => {
      try {
        cssHighlights?.delete('varead-tts');
      } catch {
        // Ignore in unsupported environments
      }
    };

    if (!activeTtsSentence?.trim() || doc.format === 'pdf') {
      clearHighlight();
      return;
    }

    const raf = window.requestAnimationFrame(() => {
      const vp = viewportRef.current;
      const root = isBookPaginated
        ? bookColsRef.current
        : vp?.querySelector<HTMLElement>(`article.reflow-sheet[data-page="${tab.currentPage}"]`) ??
          null;
      if (!root) {
        clearHighlight();
        return;
      }

      const clipRect = isBookPaginated ? bookClipRef.current?.getBoundingClientRect() : undefined;
      const range = findTtsSentenceRangeInElement(
        root,
        activeTtsSentence,
        clipRect?.left,
        clipRect?.right
      );
      if (!range) {
        clearHighlight();
        return;
      }

      if (cssHighlights && typeof Highlight !== 'undefined') {
        try {
          cssHighlights.set('varead-tts', new Highlight(range));
        } catch {
          // Ignore highlight constructor errors
        }
      }

      const rect = range.getClientRects()[0] ?? range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;

      if (isBookPaginated) {
        const colsEl = bookColsRef.current;
        if (!colsEl) return;
        const liveCols = Math.max(1, Math.round((colsEl.scrollWidth + bookGap) / bookColStride));
        const liveMaxCol = isBookSpread
          ? Math.max(0, Math.floor((liveCols - 1) / 2) * 2)
          : Math.max(0, liveCols - 1);
        const colsRect = colsEl.getBoundingClientRect();
        const elOffset = isRtlBook ? colsRect.right - rect.right : rect.left - colsRect.left;
        const rawCol = Math.max(0, Math.floor((elOffset + 4) / bookColStride));
        const aligned = isBookSpread ? Math.floor(rawCol / 2) * 2 : rawCol;
        const target = Math.min(liveMaxCol, aligned);
        setBookTotalCols((cur) => (cur === liveCols ? cur : liveCols));
        setBookColIndex((cur) => (cur === target ? cur : target));
      } else if (vp) {
        const vpRect = vp.getBoundingClientRect();
        if (rect.top < vpRect.top + 32 || rect.bottom > vpRect.bottom - 32) {
          vp.scrollBy({
            top: rect.top - (vpRect.top + vpRect.height * 0.42),
            behavior: 'smooth',
          });
        }
      }
    });

    return () => {
      window.cancelAnimationFrame(raf);
      clearHighlight();
    };
  }, [
    activeTtsSentence,
    doc.format,
    doc.id,
    tab.currentPage,
    isBookPaginated,
    isBookSpread,
    bookGap,
    bookColStride,
  ]);

  useEffect(() => {
    if (!activeSearchQuery.trim() || !activeSearchMatch || doc.format === 'pdf') return;
    const raf = window.requestAnimationFrame(() => {
      const el = viewportRef.current?.querySelector<HTMLElement>('.search-hit.active');
      if (isBookPaginated) flipToElementInColumns(el ?? null);
      else el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activeSearchQuery, activeSearchMatch, doc.format, isBookPaginated, flipToElementInColumns]);

  useEffect(() => {
    setActiveMatchIdx(0);
    setSearchListOpen(true);
  }, [searchQuery, doc.id]);

  const jumpToMatch = (idx: number) => {
    if (searchMatches.length === 0) return;
    const wrapped = (idx + searchMatches.length) % searchMatches.length;
    setActiveMatchIdx(wrapped);
    onChangePage(searchMatches[wrapped].page);
  };

  const refreshSelection = useCallback(() => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !viewportRef.current) {
      setSelection(null);
      return;
    }
    const text = sel.toString().trim();
    if (!text) {
      setSelection(null);
      return;
    }
    const anchor = sel.anchorNode;
    if (!anchor || !viewportRef.current.contains(anchor)) {
      setSelection(null);
      return;
    }
    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      setSelection(null);
      return;
    }
    const el = anchor instanceof Element ? anchor : anchor.parentElement;
    const pageEl = el?.closest('[data-page]');
    const pageNum = pageEl ? Number(pageEl.getAttribute('data-page')) : tab.currentPage;
    const resolvedPage = Number.isFinite(pageNum) && pageNum > 0 ? pageNum : tab.currentPage;
    const sentenceSource =
      el?.closest('p, li, blockquote, article')?.textContent ||
      doc.pageTexts[resolvedPage - 1] ||
      text;
    const pdfFrame = el?.closest('.pdf-page-frame');
    const rects = computeTightNormalizedRects(range, pdfFrame ?? null);

    setSelection({
      text,
      contextSentence: extractSentenceAround(sentenceSource, text),
      page: resolvedPage,
      docId: doc.id,
      paneId,
      rects,
      rect: {
        top: rect.top,
        left: rect.left,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      },
    });
  }, [doc.id, doc.pageTexts, paneId, tab.currentPage]);

  useLayoutEffect(() => {
    if (!selection || !pillRef.current) return;
    const pillRect = pillRef.current.getBoundingClientRect();
    const pad = 10;
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = document.documentElement.clientHeight || window.innerHeight;
    const left = Math.min(
      Math.max(pad, selection.rect.left + selection.rect.width / 2 - pillRect.width / 2),
      Math.max(pad, vw - pillRect.width - pad)
    );
    const aboveTop = selection.rect.top - pillRect.height - 10;
    const belowTop = selection.rect.bottom + 10;
    const top = aboveTop >= 88 ? aboveTop : Math.min(vh - pillRect.height - pad, belowTop);
    setPillPos({ left, top, ready: true });
  }, [selection]);

  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const onScroll = () => {
      setSelection(null);
      if (tab.layout === 'continuous') {
        if (continuousSyncTimerRef.current) window.clearTimeout(continuousSyncTimerRef.current);
        continuousSyncTimerRef.current = window.setTimeout(() => {
          if (Date.now() < programmaticScrollUntilRef.current) return;
          const vpRect = vp.getBoundingClientRect();
          const anchorY = vpRect.top + vpRect.height * 0.25;
          const nodes = Array.from(
            vp.querySelectorAll<HTMLElement>('[data-vpage], [data-page]')
          );
          let bestPage: number | null = null;
          let bestDist = Infinity;
          for (const node of nodes) {
            const rect = node.getBoundingClientRect();
            const rawNum = node.getAttribute('data-vpage') || node.getAttribute('data-page');
            const num = rawNum ? Number(rawNum) : NaN;
            if (!Number.isFinite(num) || num <= 0) continue;
            const dist =
              rect.top <= anchorY && rect.bottom >= anchorY
                ? 0
                : Math.min(Math.abs(rect.top - anchorY), Math.abs(rect.bottom - anchorY));
            if (dist < bestDist) {
              bestDist = dist;
              bestPage = num;
            }
          }
          if (bestPage !== null && bestPage !== tab.currentPage) {
            scrollDrivenPageRef.current = bestPage;
            onChangePage(bestPage);
          }
          if (activeBookPageMap && onBookPageChange) {
            const activeNum = bestPage ?? tab.currentPage;
            const chEl = vp.querySelector<HTMLElement>(`[data-page="${activeNum}"]`);
            if (chEl) {
              const chRect = chEl.getBoundingClientRect();
              const anchorLine = vpRect.top + vpRect.height * 0.25;
              const ratio =
                chRect.height > 0
                  ? Math.max(0, Math.min(1, (anchorLine - chRect.top) / chRect.height))
                  : 0;
              onBookPageChange(chapterOffsetToBookPage(activeBookPageMap, activeNum, ratio));
            }
          }
        }, 120);
        return;
      }
      if (scrollSaveTimerRef.current) window.clearTimeout(scrollSaveTimerRef.current);
      scrollSaveTimerRef.current = window.setTimeout(() => {
        const maxScroll = vp.scrollHeight - vp.clientHeight;
        if (maxScroll > 20) {
          const ratio = Math.max(0, Math.min(1, vp.scrollTop / maxScroll));
          onScrollOffsetChange(doc.id, tab.currentPage, Number(ratio.toFixed(4)));
          if (activeBookPageMap && onBookPageChange) {
            onBookPageChange(chapterOffsetToBookPage(activeBookPageMap, tab.currentPage, ratio));
          }
        }
      }, 180);
    };
    vp.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      vp.removeEventListener('scroll', onScroll);
      if (scrollSaveTimerRef.current) window.clearTimeout(scrollSaveTimerRef.current);
      if (continuousSyncTimerRef.current) window.clearTimeout(continuousSyncTimerRef.current);
    };
  }, [doc.id, activeBookPageMap, tab.currentPage, tab.layout, onChangePage, onBookPageChange, onScrollOffsetChange]);

  const handleArticleClick = (e: React.MouseEvent, pageNum: number) => {
    const target = e.target as HTMLElement;
    const linkEl = target.closest('a') as HTMLAnchorElement | null;
    if (linkEl) {
      const targetPageAttr = linkEl.getAttribute('data-varead-page');
      const targetAnchor = linkEl.getAttribute('data-varead-anchor') || undefined;
      if (targetPageAttr) {
        const targetPage = Number(targetPageAttr);
        if (Number.isFinite(targetPage) && targetPage > 0) {
          e.preventDefault();
          e.stopPropagation();
          onChangePage(targetPage, targetAnchor);
          return;
        }
      }
      const rawHref = (linkEl.getAttribute('href') || '').trim();
      if (rawHref.startsWith('#')) {
        e.preventDefault();
        e.stopPropagation();
        const id = rawHref.slice(1).trim();
        if (id && viewportRef.current) {
          const escaped = CSS.escape(id);
          const anchorEl = viewportRef.current.querySelector<HTMLElement>(
            `[id="${escaped}"], a[name="${escaped}"]`
          );
          anchorEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        return;
      }
      if (/^https?:\/\//i.test(rawHref)) {
        e.preventDefault();
        e.stopPropagation();
        window.open(rawHref, '_blank', 'noopener,noreferrer');
        return;
      }
      if (/^(mailto:|tel:)/i.test(rawHref)) {
        return;
      }
      // Prevent ANY unrewritten relative href from navigating away from Varead
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) {
      const hlEl = target.closest('mark.reflow-hl') as HTMLElement | null;
      const annId = hlEl?.getAttribute('data-ann-id');
      if (annId && onSelectAnnotation) {
        const found = annotations.find((a) => a.id === annId);
        if (found) {
          e.stopPropagation();
          onSelectAnnotation(found, e.clientX, e.clientY);
          return;
        }
      }
    }
    const cefrEl = target.closest('.cefr-word') as HTMLElement | null;
    if (!cefrEl) return;
    const word = cefrEl.getAttribute('data-word') || cefrEl.textContent?.trim();
    if (!word) return;
    const rect = cefrEl.getBoundingClientRect();
    const blockText =
      cefrEl.closest('p, li, blockquote, article')?.textContent || doc.pageTexts[pageNum - 1] || word;
    onLookupWord({
      word,
      contextSentence: extractSentenceAround(blockText, word),
      x: rect.left + rect.width / 2,
      y: rect.bottom,
      docId: doc.id,
      docTitle: doc.title,
      page: pageNum,
      initialTab: 'dictionary',
    });
  };

  const handleArticleDoubleClick = (e: React.MouseEvent, pageNum: number) => {
    const sel = window.getSelection();
    const word = sel?.toString().trim().replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '');
    if (!word || word.includes(' ') || word.length < 2) return;
    const target = e.target as HTMLElement;
    const blockText =
      target.closest('p, li, blockquote, article')?.textContent || doc.pageTexts[pageNum - 1] || word;
    onLookupWord({
      word,
      contextSentence: extractSentenceAround(blockText, word),
      x: e.clientX,
      y: e.clientY,
      docId: doc.id,
      docTitle: doc.title,
      page: pageNum,
      initialTab: 'dictionary',
    });
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (isBookPaginated && !e.ctrlKey && !e.metaKey) {
      const dominant = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (Math.abs(dominant) >= 36) {
        const now = Date.now();
        if (now - lastWheelTurnAtRef.current >= 420) {
          lastWheelTurnAtRef.current = now;
          turnBookPage(dominant > 0 ? 1 : -1);
        }
      }
      return;
    }
    if (
      settings.writingMode === 'vertical-rl' &&
      viewportRef.current &&
      Math.abs(e.deltaY) > Math.abs(e.deltaX)
    ) {
      viewportRef.current.scrollLeft -= e.deltaY;
    }
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    onFocusPane(paneId);
    const sel = window.getSelection();
    const selectedText = sel && !sel.isCollapsed ? sel.toString().trim() : '';
    const el = sel?.anchorNode instanceof Element ? sel.anchorNode : sel?.anchorNode?.parentElement;
    const pageEl = el?.closest('[data-page]');
    const selectionPage = pageEl ? Number(pageEl.getAttribute('data-page')) : tab.currentPage;
    const sentenceSource =
      el?.closest('p, li, blockquote, article')?.textContent ||
      doc.pageTexts[selectionPage - 1] ||
      selectedText;
    const rects =
      sel && !sel.isCollapsed
        ? computeTightNormalizedRects(sel.getRangeAt(0), el?.closest('.pdf-page-frame') ?? null)
        : undefined;

    let targetAnnotation: Annotation | undefined;
    const targetEl = e.target instanceof Element ? e.target : null;
    const hlMark = targetEl?.closest('mark.reflow-hl');
    if (hlMark) {
      const annId = hlMark.getAttribute('data-ann-id');
      if (annId) targetAnnotation = annotations.find((a) => a.id === annId);
    } else {
      const pdfFrame = targetEl?.closest('.pdf-page-frame');
      if (pdfFrame) {
        const fRect = pdfFrame.getBoundingClientRect();
        const pAttr = pdfFrame.getAttribute('data-page');
        const pNum = pAttr ? Number(pAttr) : selectionPage;
        if (fRect.width > 0 && fRect.height > 0) {
          const hit = hitTestAnnotationAtPoint(
            annotationsByPage.get(pNum) ?? [],
            (e.clientX - fRect.left) / fRect.width,
            (e.clientY - fRect.top) / fRect.height
          );
          if (hit) targetAnnotation = hit;
        }
      }
    }

    onContextMenuRequest({
      x: e.clientX,
      y: e.clientY,
      selectedText: selectedText || undefined,
      selectionPage,
      contextSentence: selectedText ? extractSentenceAround(sentenceSource, selectedText) : undefined,
      rects,
      targetAnnotation,
    });
  };

  const handleDragOver = (e: React.DragEvent) => {
    const types = e.dataTransfer.types;
    const isPaneDrag = types.includes('application/x-varead-pane');
    const isTabDrag = types.includes('application/x-varead-tab');
    const isFileDrag = types.includes('Files');
    if (isFileDrag || isTabDrag || isPaneDrag) {
      e.preventDefault();
      if (isFileDrag && !draggingFile) setDraggingFile(true);
      if ((isPaneDrag && isPaneDragTarget !== false) || isTabDrag) {
        if (!draggingPaneOver) setDraggingPaneOver(true);
      }
    }
  };
  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setDraggingFile(false);
      setDraggingPaneOver(false);
    }
  };
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDraggingFile(false);
    setDraggingPaneOver(false);
    const sourcePane = e.dataTransfer.getData('application/x-varead-pane') as PaneId;
    if (sourcePane && sourcePane !== paneId && onDropPane) {
      onDropPane(sourcePane);
      return;
    }
    const draggedTabId = e.dataTransfer.getData('application/x-varead-tab');
    if (draggedTabId && onDropTab) {
      onDropTab(draggedTabId);
      return;
    }
    const file = e.dataTransfer.files?.[0];
    if (file) onDropFile(file);
  };

  const fontCssVar =
    settings.fontFamily === 'sans'
      ? 'var(--font-sans)'
      : settings.fontFamily === 'mono'
      ? 'var(--font-mono)'
      : 'var(--font-serif)';

  const reflowStyle = {
    '--reading-font': fontCssVar,
    '--reading-size': `${Math.max(9, Math.min(72, Math.round(settings.fontSize * (tab.fitMode === 'custom' ? tab.zoom : 1))))}px`,
    '--reading-lh': String(settings.lineHeight),
    '--reading-max-w': `${settings.contentMaxWidth}px`,
  } as React.CSSProperties;

  const writingClass =
    settings.writingMode === 'vertical-rl'
      ? 'mode-vertical-rl'
      : settings.writingMode === 'horizontal-rtl'
      ? 'mode-horizontal-rtl'
      : '';

  const fixedAnimClass =
    fixedTurnAnim && tab.layout !== 'continuous'
      ? flipAnim === 'fade'
        ? 'media-anim-target anim-fade-turn'
        : flipAnim === 'slide' || (flipAnim === 'flip' && isReflowableBook && !isBookPaginated)
          ? `media-anim-target ${(fixedTurnAnim.dir === 'next') !== isRtlNav ? 'anim-media-slide-left' : 'anim-media-slide-right'}`
          : ''
      : '';

  const stepFixedMedia = useCallback(
    (delta: -1 | 1) => {
      if (onStepFixedPage) {
        onStepFixedPage(delta);
        return;
      }
      if (tab.layout === 'spread') {
        const nextPg = stepFixedSpreadPage(
          tab.currentPage,
          doc.totalPages,
          delta,
          Boolean(settings.spreadCoverPage)
        );
        if (nextPg !== tab.currentPage) onChangePage(nextPg);
      } else {
        onChangePage(Math.max(1, Math.min(doc.totalPages, tab.currentPage + delta)));
      }
    },
    [onStepFixedPage, tab.layout, tab.currentPage, doc.totalPages, settings.spreadCoverPage, onChangePage]
  );

  const buildReflowDragBase = useCallback(
    (dir: 'next' | 'prev'): Omit<DragFlipState, 'progress' | 'settling'> | null => {
      const maxCol = isBookSpread
        ? Math.max(0, Math.floor((bookTotalCols - 1) / 2) * 2)
        : Math.max(0, bookTotalCols - 1);
      if (dir === 'next') {
        if (bookColIndex + bookStepCols <= maxCol) {
          return {
            mode: 'reflow',
            dir,
            isSpread: isBookSpread,
            isRtl: isRtlNav,
            fromCol: bookColIndex,
            toCol: bookColIndex + bookStepCols,
            fromHtml: currentDisplayHtmlRef.current,
            toHtml: currentDisplayHtmlRef.current,
          };
        }
        if (tab.currentPage < doc.totalPages) {
          const nextCh = doc.chapters?.[tab.currentPage];
          return {
            mode: 'reflow',
            dir,
            isSpread: isBookSpread,
            isRtl: isRtlNav,
            fromCol: bookColIndex,
            toCol: 0,
            fromHtml: currentDisplayHtmlRef.current,
            toHtml: nextCh?.html ?? currentDisplayHtmlRef.current,
            crossChapterTarget: tab.currentPage + 1,
            crossChapterEnd: false,
          };
        }
        return null;
      }
      if (bookColIndex - bookStepCols >= 0) {
        return {
          mode: 'reflow',
          dir,
          isSpread: isBookSpread,
          isRtl: isRtlNav,
          fromCol: bookColIndex,
          toCol: bookColIndex - bookStepCols,
          fromHtml: currentDisplayHtmlRef.current,
          toHtml: currentDisplayHtmlRef.current,
        };
      }
      if (bookColIndex > 0) {
        return {
          mode: 'reflow',
          dir,
          isSpread: isBookSpread,
          isRtl: isRtlNav,
          fromCol: bookColIndex,
          toCol: 0,
          fromHtml: currentDisplayHtmlRef.current,
          toHtml: currentDisplayHtmlRef.current,
        };
      }
      if (tab.currentPage > 1) {
        const prevCh = doc.chapters?.[tab.currentPage - 2];
        const prevChapterCols =
          paginatedCountsRef.current.get(tab.currentPage - 1) ??
          activeBookPageMap?.spans.find((s) => s.chapterIndex === tab.currentPage - 1)?.pageCount ??
          1;
        const prevMaxCol = isBookSpread
          ? Math.max(0, Math.floor((prevChapterCols - 1) / 2) * 2)
          : Math.max(0, prevChapterCols - 1);
        return {
          mode: 'reflow',
          dir,
          isSpread: isBookSpread,
          isRtl: isRtlNav,
          fromCol: bookColIndex,
          toCol: prevMaxCol,
          fromHtml: currentDisplayHtmlRef.current,
          toHtml: prevCh?.html ?? currentDisplayHtmlRef.current,
          crossChapterTarget: tab.currentPage - 1,
          crossChapterEnd: true,
        };
      }
      return null;
    },
    [
      isBookSpread,
      bookTotalCols,
      bookColIndex,
      bookStepCols,
      isRtlNav,
      tab.currentPage,
      doc.totalPages,
      doc.chapters,
      activeBookPageMap,
    ]
  );

  const buildFixedDragBase = useCallback(
    (dir: 'next' | 'prev'): Omit<DragFlipState, 'progress' | 'settling'> | null => {
      if (doc.format !== 'pdf' && doc.format !== 'cbz' && doc.format !== 'cbt') return null;
      const delta: -1 | 1 = dir === 'next' ? 1 : -1;
      const targetPg =
        tab.layout === 'spread'
          ? stepFixedSpreadPage(tab.currentPage, doc.totalPages, delta, Boolean(settings.spreadCoverPage))
          : Math.max(1, Math.min(doc.totalPages, tab.currentPage + delta));
      if (tab.layout === 'spread') {
        if (!canStepFixedSpread(tab.currentPage, doc.totalPages, delta, Boolean(settings.spreadCoverPage))) {
          return null;
        }
      } else if (targetPg === tab.currentPage) {
        return null;
      }
      const nextPages =
        tab.layout === 'spread'
          ? computeFixedSpreadPages(targetPg, doc.totalPages, Boolean(settings.spreadCoverPage))
          : [targetPg];
      const urls = new Map<number, string>();
      for (const pNum of new Set([...visiblePages, ...nextPages])) {
        if (doc.format === 'pdf') {
          const cached = pdfSnapshotCacheRef.current.get(pNum);
          if (cached) urls.set(pNum, cached);
        } else {
          const u = doc.cbzPages?.[pNum - 1]?.url;
          if (u) urls.set(pNum, u);
        }
      }
      return {
        mode: doc.format === 'pdf' ? 'pdf' : 'cbz',
        dir,
        isSpread: tab.layout === 'spread' && visiblePages.length > 1 && nextPages.length > 1,
        isRtl: isRtlNav,
        fromPages: visiblePages,
        toPages: nextPages,
        targetFixedPage: targetPg,
        pageUrls: urls,
        smartDark: settings.pdfSmartDark,
        softDim: settings.pdfSoftImages,
      };
    },
    [
      doc.format,
      doc.totalPages,
      doc.cbzPages,
      tab.layout,
      tab.currentPage,
      settings.spreadCoverPage,
      settings.pdfSmartDark,
      settings.pdfSoftImages,
      visiblePages,
      isRtlNav,
    ]
  );

  const handleEdgePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, edge: 'left' | 'right', mode: 'reflow' | 'fixed') => {
      if (flipAnim !== 'flip' || e.button !== 0) return;
      if (dragSettleRafRef.current !== null) {
        window.cancelAnimationFrame(dragSettleRafRef.current);
        dragSettleRafRef.current = null;
      }
      const dir: 'next' | 'prev' = (edge === 'right') !== isRtlNav ? 'next' : 'prev';
      const base = mode === 'reflow' ? buildReflowDragBase(dir) : buildFixedDragBase(dir);
      if (!base) return;
      e.preventDefault();
      e.stopPropagation();
      const shell = e.currentTarget.parentElement;
      const width = Math.max(220, shell?.getBoundingClientRect().width ?? 600);
      dragSessionRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        lastX: e.clientX,
        lastTime: performance.now(),
        velocity: 0,
        edge,
        dir,
        width,
        dragging: false,
        base,
      };
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable
      }
    },
    [flipAnim, isRtlNav, buildReflowDragBase, buildFixedDragBase]
  );

  const handleEdgePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const s = dragSessionRef.current;
      if (!s || s.pointerId !== e.pointerId) return;
      const now = performance.now();
      const dt = Math.max(1, now - s.lastTime);
      const stepX = e.clientX - s.lastX;
      const rawDx = s.edge === 'right' ? s.startX - e.clientX : e.clientX - s.startX;
      s.velocity = (s.edge === 'right' ? -stepX : stepX) / dt;
      s.lastX = e.clientX;
      s.lastTime = now;

      if (!s.dragging) {
        if (Math.abs(rawDx) < 6) return;
        s.dragging = true;
        setClipFlipH(computeShouldClipFlipH());
        setFlipSnapshot(null);
        setFixedFlipSnapshot(null);
      }
      const progress = Math.max(0, Math.min(1, rawDx / (s.width * 0.72)));
      setDragFlip({ ...s.base, progress, settling: null });
    },
    [computeShouldClipFlipH]
  );

  const handleEdgePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const s = dragSessionRef.current;
      if (!s || s.pointerId !== e.pointerId) return;
      dragSessionRef.current = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      if (!s.dragging) {
        const delta: -1 | 1 = s.dir === 'next' ? 1 : -1;
        if (s.base.mode === 'reflow') turnBookPage(delta);
        else stepFixedMedia(delta);
        return;
      }

      const rawDx = s.edge === 'right' ? s.startX - e.clientX : e.clientX - s.startX;
      const startProgress = Math.max(0, Math.min(1, rawDx / (s.width * 0.72)));
      const shouldCommit = startProgress >= 0.28 || s.velocity > 0.45;
      const target: 0 | 1 = shouldCommit ? 1 : 0;
      const ms = shouldCommit ? Math.max(160, Math.round((1 - startProgress) * 320)) : 210;

      if (dragSettleRafRef.current !== null) {
        window.cancelAnimationFrame(dragSettleRafRef.current);
        dragSettleRafRef.current = null;
      }
      if (dragSettleTimerRef.current !== null) {
        window.clearTimeout(dragSettleTimerRef.current);
        dragSettleTimerRef.current = null;
      }

      const startTime = performance.now();
      const tick = (now: number) => {
        const rawT = Math.min(1, (now - startTime) / ms);
        const eased = 1 - Math.pow(1 - rawT, 3);
        const curProgress = startProgress + (target - startProgress) * eased;
        setDragFlip({ ...s.base, progress: curProgress, settling: { target, ms } });

        if (rawT < 1) {
          dragSettleRafRef.current = window.requestAnimationFrame(tick);
          return;
        }
        dragSettleRafRef.current = null;
        if (shouldCommit) {
          if (s.base.mode === 'reflow') {
            if (s.base.crossChapterTarget !== undefined) {
              suppressNextReflowChapterFlipRef.current = true;
              onChangePage(s.base.crossChapterTarget, undefined, s.base.crossChapterEnd);
            } else if (s.base.toCol !== undefined) {
              setBookColIndex(s.base.toCol);
            }
          } else if (s.base.targetFixedPage !== undefined) {
            suppressNextFixedAutoFlipRef.current = true;
            onChangePage(s.base.targetFixedPage);
          }
        }
        setDragFlip(null);
        setClipFlipH(false);
      };
      if (shouldCommit && settings.pageTurnSound) playPageTurnSound();
      dragSettleRafRef.current = window.requestAnimationFrame(tick);
    },
    [turnBookPage, stepFixedMedia, settings.pageTurnSound, onChangePage]
  );

  const renderFixedFlipOverlay = (
    snap: FixedFlipSnapshot,
    dragFrame?: ReturnType<typeof computeDragFlipFrame>,
    _settlingMs?: number
  ) => {
    const renderMediaFace = (pageNum: number | undefined) => {
      if (!pageNum) return <div className="media-flip-placeholder" />;
      const url = snap.pageUrls.get(pageNum);
      if (!url) {
        return <div className="media-flip-placeholder">Page {pageNum}</div>;
      }
      const cls =
        snap.kind === 'pdf'
          ? `media-flip-img pdf-flip-img ${snap.smartDark ? '' : 'no-dark-filter'} ${snap.softDim ? 'soft-dim' : ''}`.trim()
          : 'media-flip-img';
      return <img src={url} alt="" className={cls} draggable={false} />;
    };

    const overlayCls = dragFrame ? 'book-flip-overlay is-dragging' : 'book-flip-overlay';
    const overlayStyle = undefined;

    if (snap.isSpread) {
      const layout = resolveSpreadFlipPages(snap.fromPages, snap.toPages, snap.dir, snap.isRtl);
      const revealPage =
        layout.frontSide === 'right'
          ? snap.isRtl
            ? snap.toPages[0]
            : snap.toPages[1]
          : snap.isRtl
            ? snap.toPages[1]
            : snap.toPages[0];
      return (
        <div key={`fxflip-${snap.nonce}`} className={overlayCls} style={overlayStyle} aria-hidden="true">
          <div className={`book-spread-hold side-${layout.holdSide}`}>
            {renderMediaFace(layout.holdPage)}
          </div>
          {dragFrame && (
            <div className={`book-spread-reveal side-${layout.frontSide}`}>
              {renderMediaFace(revealPage)}
            </div>
          )}
          <div
            className={`book-under-shadow shadow-reveal side-${layout.frontSide}`}
            style={
              dragFrame
                ? { opacity: dragFrame.revealShadowOpacity, transform: `scaleX(${dragFrame.revealShadowScaleX})` }
                : undefined
            }
          />
          <div
            className={`book-under-shadow shadow-land side-${layout.backSide}`}
            style={
              dragFrame
                ? { opacity: dragFrame.landShadowOpacity, transform: `scaleX(${dragFrame.landShadowScaleX})` }
                : undefined
            }
          />
          <div
            className={`book-flip-leaf ${layout.turnToLeft ? 'spread-to-left' : 'spread-to-right'}`}
            style={dragFrame ? { transform: dragFrame.leafTransform } : undefined}
          >
            <div
              className="book-flip-face front"
              style={dragFrame ? { opacity: dragFrame.frontOpacity } : undefined}
            >
              <div className="book-leaf-clip">{renderMediaFace(layout.frontPage)}</div>
              <div
                className="book-leaf-glare"
                style={
                  dragFrame
                    ? { opacity: dragFrame.glareOpacity, backgroundPosition: dragFrame.glareFrontPos }
                    : undefined
                }
              />
            </div>
            <div
              className="book-flip-face back"
              style={dragFrame ? { opacity: dragFrame.backOpacity } : undefined}
            >
              <div className="book-leaf-clip">{renderMediaFace(layout.backPage)}</div>
              <div
                className="book-leaf-glare"
                style={
                  dragFrame
                    ? { opacity: dragFrame.glareOpacity, backgroundPosition: dragFrame.glareBackPos }
                    : undefined
                }
              />
            </div>
          </div>
        </div>
      );
    }

    const leafClass =
      snap.dir === 'next'
        ? snap.isRtl
          ? 'single-peel-right'
          : 'single-peel-left'
        : snap.isRtl
          ? 'single-land-right'
          : 'single-land-left';
    const singlePage = snap.dir === 'next' ? snap.fromPages[0] : snap.toPages[0];
    return (
      <div key={`fxflip-${snap.nonce}`} className={overlayCls} style={overlayStyle} aria-hidden="true">
        {snap.dir === 'prev' && (
          <div className="book-single-hold">{renderMediaFace(snap.fromPages[0])}</div>
        )}
        {dragFrame && snap.dir === 'next' && (
          <div className="book-single-hold">{renderMediaFace(snap.toPages[0])}</div>
        )}
        <div
          className={`book-under-shadow ${snap.dir === 'prev' ? 'shadow-land' : 'shadow-reveal'} ${snap.isRtl ? 'side-full-right' : 'side-full-left'}`}
          style={
            dragFrame
              ? snap.dir === 'prev'
                ? { opacity: dragFrame.landShadowOpacity, transform: `scaleX(${dragFrame.landShadowScaleX})` }
                : { opacity: dragFrame.revealShadowOpacity, transform: `scaleX(${dragFrame.revealShadowScaleX})` }
              : undefined
          }
        />
        <div
          className={`book-flip-leaf ${leafClass}`}
          style={dragFrame ? { transform: dragFrame.leafTransform } : undefined}
        >
          <div
            className="book-flip-face front"
            style={dragFrame ? { opacity: dragFrame.frontOpacity } : undefined}
          >
            <div className="book-leaf-clip">{renderMediaFace(singlePage)}</div>
            <div
              className="book-leaf-glare"
              style={
                dragFrame
                  ? { opacity: dragFrame.glareOpacity, backgroundPosition: dragFrame.glareFrontPos }
                  : undefined
              }
            />
          </div>
          <div
            className="book-flip-face back paper-underside"
            style={dragFrame ? { opacity: dragFrame.backOpacity } : undefined}
          >
            <div
              className="book-leaf-glare"
              style={
                dragFrame
                  ? { opacity: dragFrame.glareOpacity, backgroundPosition: dragFrame.glareBackPos }
                  : undefined
              }
            />
          </div>
        </div>
      </div>
    );
  };

  return (
    <section
      className={`reader-pane ${isFocusedPane && showMiniHeader ? 'focused-pane' : ''} ${(draggingPaneOver || isPaneDragTarget) ? 'pane-drop-target' : ''}`.trim()}
      data-pane-focused={isFocusedPane ? 'true' : 'false'}
      data-pane-id={paneId}
      onPointerDown={() => onFocusPane(paneId)}
      onMouseMove={(e) => {
        if (!settings.readingRuler) return;
        const rect = e.currentTarget.getBoundingClientRect();
        setRulerY(e.clientY - rect.top);
      }}
      onMouseLeave={() => setRulerY(null)}
      onContextMenu={handleContextMenu}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      aria-label={`Reader pane showing ${doc.title}`}
    >
      {showMiniHeader && (
        <div
          className="pane-mini-header"
          draggable={Boolean(onSwapHorizontal || onSwapVertical)}
          onDragStart={(e) => {
            if (!onSwapHorizontal && !onSwapVertical) return;
            e.dataTransfer.setData('application/x-varead-pane', paneId);
            e.dataTransfer.effectAllowed = 'move';
            onPaneDragStart?.(paneId);
          }}
          onDragEnd={() => onPaneDragEnd?.()}
          title={onSwapHorizontal || onSwapVertical ? 'Drag header onto any pane to swap positions' : undefined}
        >
          <span className="pane-mini-title">
            {(onSwapHorizontal || onSwapVertical) && (
              <GripVertical size={12} className="pane-drag-grip" aria-hidden="true" />
            )}
            {paneLabel && <span className="pane-num-pill">{paneLabel}</span>}
            <span className={`tab-format-dot fmt-${doc.format}`} style={{ marginRight: 6 }}>
              {doc.format}
            </span>
            {doc.title} · p.{displayBookPage ?? tab.currentPage}/{displayTotalBookPages ?? doc.totalPages}
          </span>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
            {onToggleSplitDirection && (
              <button
                className="tool-btn tool-btn-icon"
                style={{ height: 22, width: 22 }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  e.currentTarget.blur();
                  onToggleSplitDirection();
                }}
                title={splitDirection === 'vertical' ? 'Split panes Left / Right' : 'Stack panes Top / Bottom'}
                aria-label={splitDirection === 'vertical' ? 'Split panes Left and Right' : 'Stack panes Top and Bottom'}
                data-varead-split-orient="true"
              >
                {splitDirection === 'vertical' ? <Columns2 size={12} /> : <Rows2 size={12} />}
              </button>
            )}
            {onSwapHorizontal && (
              <button
                className="tool-btn tool-btn-icon"
                style={{ height: 22, width: 22 }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  e.currentTarget.blur();
                  onSwapHorizontal();
                }}
                title={swapHorizontalTitle || 'Swap Left ↔ Right'}
                aria-label={swapHorizontalTitle || 'Swap Left and Right'}
                data-varead-swap-h="true"
              >
                <ArrowLeftRight size={12} />
              </button>
            )}
            {onSwapVertical && (
              <button
                className="tool-btn tool-btn-icon"
                style={{ height: 22, width: 22 }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  e.currentTarget.blur();
                  onSwapVertical();
                }}
                title={swapVerticalTitle || 'Swap Top ↕ Bottom'}
                aria-label={swapVerticalTitle || 'Swap Top and Bottom'}
                data-varead-swap-v="true"
              >
                <ArrowUpDown size={12} />
              </button>
            )}
            {onClosePane && (
              <button
                className="tool-btn tool-btn-icon"
                style={{ height: 22, width: 22 }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  e.currentTarget.blur();
                  onClosePane();
                }}
                title={paneLabel ? `Close Pane ${paneLabel.replace('P', '')}` : 'Close pane'}
                aria-label={paneLabel ? `Close Pane ${paneLabel.replace('P', '')}` : 'Close pane'}
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>
      )}

      {doc.integrity &&
        doc.integrity.status !== 'ok' &&
        doc.integrity.warnings.length > 0 &&
        integrityDismissedFor !== doc.id && (
          <div className="integrity-banner" role="status">
            <div className="integrity-banner-row">
              <span className="integrity-banner-summary">
                <AlertTriangle size={14} style={{ color: '#ca8a04', flexShrink: 0 }} />
                <span>
                  {doc.integrity.status === 'partial'
                    ? `Opened with partial recovery (${doc.integrity.loadedSections ?? '?'}/${doc.integrity.expectedSections ?? '?'} sections)`
                    : 'Opened with automatic recovery'}
                  {` · ${doc.integrity.warnings.length} notice${doc.integrity.warnings.length === 1 ? '' : 's'}`}
                </span>
              </span>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                <button
                  type="button"
                  className="tool-btn"
                  style={{ height: 22, fontSize: 11, padding: '0 7px' }}
                  onClick={() => setIntegrityExpanded((v) => !v)}
                >
                  {integrityExpanded ? 'Hide details' : 'Details'}
                </button>
                <button
                  type="button"
                  className="tool-btn tool-btn-icon"
                  style={{ height: 22, width: 22 }}
                  onClick={() => setIntegrityDismissedFor(doc.id)}
                  title="Dismiss notice"
                  aria-label="Dismiss integrity notice"
                >
                  <X size={13} />
                </button>
              </div>
            </div>
            {integrityExpanded && (
              <ul className="integrity-banner-list">
                {doc.integrity.warnings.slice(0, 12).map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
                {doc.integrity.warnings.length > 12 && (
                  <li>…and {doc.integrity.warnings.length - 12} more notice(s).</li>
                )}
              </ul>
            )}
          </div>
        )}

      {searchOpen && (
        <div className="pane-search-wrap" role="search">
          <div className="pane-search-bar">
            <input
              ref={searchInputRef}
              className="pane-search-input"
              placeholder="Find in document..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  if (searchListOpen && searchMatches.length > 0) setSearchListOpen(false);
                  else onCloseSearch();
                } else if (e.key === 'Enter') {
                  jumpToMatch(e.shiftKey ? activeMatchIdx - 1 : activeMatchIdx + 1);
                }
              }}
            />
            <span className="search-count">
              {searchMatches.length > 0 ? `${activeMatchIdx + 1}/${searchMatches.length}` : '0/0'}
            </span>
            {doc.format === 'pdf' &&
              doc.indexedPages !== undefined &&
              doc.indexedPages < doc.totalPages && (
                <span
                  className="search-count"
                  style={{ color: 'var(--accent)', fontSize: 10 }}
                  title="Indexing remaining PDF pages in the background for full-book search"
                >
                  Indexing {doc.indexedPages}/{doc.totalPages}…
                </span>
              )}
            {searchMatches.length > 0 && (
              <button
                className={`tool-btn tool-btn-icon ${searchListOpen ? 'active' : ''}`}
                style={{ height: 24, width: 24 }}
                onClick={() => setSearchListOpen((v) => !v)}
                aria-label="Toggle match previews"
                title={searchListOpen ? 'Hide match snippets' : 'Show match snippets'}
              >
                <BookText size={12} />
              </button>
            )}
            <button
              className="tool-btn tool-btn-icon"
              style={{ height: 24, width: 24 }}
              disabled={searchMatches.length === 0}
              onClick={() => jumpToMatch(activeMatchIdx - 1)}
              aria-label="Previous match"
            >
              <ChevronUp size={13} />
            </button>
            <button
              className="tool-btn tool-btn-icon"
              style={{ height: 24, width: 24 }}
              disabled={searchMatches.length === 0}
              onClick={() => jumpToMatch(activeMatchIdx + 1)}
              aria-label="Next match"
            >
              <ChevronDown size={13} />
            </button>
            <button
              className="tool-btn tool-btn-icon"
              style={{ height: 24, width: 24 }}
              onClick={onCloseSearch}
              aria-label="Close search"
            >
              <X size={13} />
            </button>
          </div>
          {searchListOpen && searchQuery.trim() && searchMatches.length > 0 && (
            <div className="search-results-dropdown" role="listbox" aria-label="Search results">
              {searchMatches.slice(0, 60).map((m, idx) => (
                <button
                  key={`sm-${m.page}-${m.occurrenceInPage}-${idx}`}
                  type="button"
                  role="option"
                  aria-selected={idx === activeMatchIdx}
                  className={`search-result-row ${idx === activeMatchIdx ? 'active' : ''}`}
                  onClick={() => jumpToMatch(idx)}
                >
                  <span className="search-result-page">p.{m.displayPage ?? m.page}</span>
                  <span className="search-result-snippet">
                    {m.snippet.slice(0, m.matchStart)}
                    <mark className="search-result-hit">
                      {m.snippet.slice(m.matchStart, m.matchStart + m.matchLen)}
                    </mark>
                    {m.snippet.slice(m.matchStart + m.matchLen)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div
        ref={viewportRef}
        className={`reader-viewport ${isBookPaginated ? 'is-book-paginated' : ''} ${ttsOpen ? 'has-tts' : ''} ${settings.paperGrain ? 'has-paper-grain' : ''} ${settings.pdfSoftImages ? 'soft-dim-media' : ''} ${clipFlipH ? 'is-flipping-clipped' : ''}`.trim()}
        onMouseUp={refreshSelection}
        onKeyUp={refreshSelection}
        onWheel={handleWheel}
      >
        {doc.format === 'pdf' && (
          <>
            {pdfError ? (
              <div className="empty-state">
                <strong>Could not render PDF</strong>
                <span>{pdfError}</span>
              </div>
            ) : !pdfProxy ? (
              <div className="empty-state">Rendering document pages…</div>
            ) : tab.layout === 'continuous' ? (
              <div className="pages-stack">
                {visiblePages.map((pageNum) => (
                  <VirtualizedPdfPage
                    key={`${doc.id}-vp${pageNum}`}
                    rootEl={viewportRef.current}
                    estWidth={pdfNaturalSize.width * effectivePdfScale}
                    estHeight={pdfNaturalSize.height * effectivePdfScale}
                    pdf={pdfProxy}
                    docId={doc.id}
                    docTitle={doc.title}
                    pageNumber={pageNum}
                    totalPages={doc.totalPages}
                    pageFooterMode={settings.pageFooterMode ?? 'classic'}
                    pageNumberAlign={settings.pageNumberAlign ?? 'outer'}
                    spreadSide="single"
                    pageText={doc.pageTexts[pageNum - 1] ?? ''}
                    scale={effectivePdfScale}
                    smartDark={settings.pdfSmartDark}
                    softDim={settings.pdfSoftImages}
                    pageAnnotations={annotationsByPage.get(pageNum) ?? []}
                    searchQuery={activeSearchQuery}
                    activeOccurrenceInPage={
                      activeSearchMatch?.page === pageNum
                        ? activeSearchMatch.occurrenceInPage
                        : undefined
                    }
                    activeTtsSentence={
                      pageNum === tab.currentPage ? activeTtsSentence : null
                    }
                    onSelectAnnotation={onSelectAnnotation}
                    onLookupWord={onLookupWord}
                    onCanvasReady={handlePdfCanvasReady}
                    onCyclePageFooterMode={onCyclePageFooterMode}
                  />
                ))}
              </div>
            ) : (
              (() => {
                const isSpreadView = tab.layout === 'spread' && visiblePages.length > 1;
                const canPrev = isSpreadView
                  ? canStepFixedSpread(tab.currentPage, doc.totalPages, -1, Boolean(settings.spreadCoverPage))
                  : tab.currentPage > 1;
                const canNext = isSpreadView
                  ? canStepFixedSpread(tab.currentPage, doc.totalPages, 1, Boolean(settings.spreadCoverPage))
                  : tab.currentPage < doc.totalPages;
                const activeDrag = dragFlip?.mode === 'pdf' ? dragFlip : null;
                const dragFrame = activeDrag
                  ? computeDragFlipFrame(activeDrag.progress, activeDrag.isSpread, activeDrag.dir, activeDrag.isRtl)
                  : undefined;
                return (
                  <div
                    className="media-book-stage"
                    onTouchStart={(e) => {
                      if (e.target instanceof Element && e.target.closest('.book-edge-drag-zone')) {
                        touchStartRef.current = null;
                        return;
                      }
                      const t = e.touches[0];
                      if (t) touchStartRef.current = { x: t.clientX, y: t.clientY };
                    }}
                    onTouchEnd={(e) => {
                      const start = touchStartRef.current;
                      touchStartRef.current = null;
                      if (dragSessionRef.current || dragFlip) return;
                      const t = e.changedTouches[0];
                      if (!start || !t) return;
                      const sel = window.getSelection();
                      if (sel && !sel.isCollapsed) return;
                      const dx = t.clientX - start.x;
                      const dy = t.clientY - start.y;
                      if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
                        stepFixedMedia(swipeDxToPageDelta(dx, settings.writingMode));
                      }
                    }}
                  >
                    <button
                      type="button"
                      className="book-turn-zone prev"
                      disabled={isRtlNav ? !canNext : !canPrev}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        stepFixedMedia(isRtlNav ? 1 : -1);
                      }}
                      aria-label={isRtlNav ? 'Next page' : 'Previous page'}
                      title={isRtlNav ? 'Next page (←)' : 'Previous page (←)'}
                    >
                      <ChevronLeft size={18} />
                    </button>
                    <div className="media-book-3d-shell">
                      <div
                        key={fixedTurnAnim ? `pdf-anim-${fixedTurnAnim.nonce}` : undefined}
                        className={`${isSpreadView ? 'media-book-spread' : 'pages-stack'} ${fixedAnimClass}`.trim()}
                        data-rtl={isRtlNav ? 'true' : 'false'}
                      >
                        {visiblePages.map((pageNum, idx) => {
                          const spreadSide: 'single' | 'left' | 'right' =
                            visiblePages.length <= 1
                              ? 'single'
                              : !isRtlNav
                                ? idx === 0
                                  ? 'left'
                                  : 'right'
                                : idx === 0
                                  ? 'right'
                                  : 'left';
                          return (
                            <PdfPageView
                              key={`${doc.id}-p${pageNum}`}
                              pdf={pdfProxy}
                              docId={doc.id}
                              docTitle={doc.title}
                              pageNumber={pageNum}
                              totalPages={doc.totalPages}
                              pageFooterMode={settings.pageFooterMode ?? 'classic'}
                              pageNumberAlign={settings.pageNumberAlign ?? 'outer'}
                              spreadSide={spreadSide}
                              pageText={doc.pageTexts[pageNum - 1] ?? ''}
                              scale={effectivePdfScale}
                              smartDark={settings.pdfSmartDark}
                              softDim={settings.pdfSoftImages}
                              pageAnnotations={annotationsByPage.get(pageNum) ?? []}
                              searchQuery={activeSearchQuery}
                              activeOccurrenceInPage={
                                activeSearchMatch?.page === pageNum
                                  ? activeSearchMatch.occurrenceInPage
                                  : undefined
                              }
                              activeTtsSentence={
                                pageNum === tab.currentPage ? activeTtsSentence : null
                              }
                              onSelectAnnotation={onSelectAnnotation}
                              onLookupWord={onLookupWord}
                              onCanvasReady={handlePdfCanvasReady}
                              onCyclePageFooterMode={onCyclePageFooterMode}
                            />
                          );
                        })}
                        {isSpreadView && <div className="reflow-book-spine" aria-hidden="true" />}
                      </div>
                      {flipAnim === 'flip' && (isRtlNav ? canNext : canPrev) && (
                        <div
                          className="book-edge-drag-zone edge-left"
                          title="Drag or click edge to flip page"
                          aria-hidden="true"
                          onPointerDown={(e) => handleEdgePointerDown(e, 'left', 'fixed')}
                          onPointerMove={handleEdgePointerMove}
                          onPointerUp={handleEdgePointerUp}
                          onPointerCancel={handleEdgePointerUp}
                        />
                      )}
                      {flipAnim === 'flip' && (isRtlNav ? canPrev : canNext) && (
                        <div
                          className="book-edge-drag-zone edge-right"
                          title="Drag or click edge to flip page"
                          aria-hidden="true"
                          onPointerDown={(e) => handleEdgePointerDown(e, 'right', 'fixed')}
                          onPointerMove={handleEdgePointerMove}
                          onPointerUp={handleEdgePointerUp}
                          onPointerCancel={handleEdgePointerUp}
                        />
                      )}
                      {flipAnim === 'flip' && activeDrag && activeDrag.fromPages && activeDrag.toPages &&
                        renderFixedFlipOverlay(
                          {
                            nonce: -1,
                            dir: activeDrag.dir,
                            kind: 'pdf',
                            fromPages: activeDrag.fromPages,
                            toPages: activeDrag.toPages,
                            pageUrls: activeDrag.pageUrls ?? new Map(),
                            isSpread: activeDrag.isSpread,
                            isRtl: activeDrag.isRtl,
                            smartDark: Boolean(activeDrag.smartDark),
                            softDim: Boolean(activeDrag.softDim),
                          },
                          dragFrame,
                          activeDrag.settling?.ms
                        )}
                      {!activeDrag && flipAnim === 'flip' && fixedFlipSnapshot && fixedFlipSnapshot.kind === 'pdf' &&
                        renderFixedFlipOverlay(fixedFlipSnapshot)}
                    </div>
                    <button
                      type="button"
                      className="book-turn-zone next"
                      disabled={isRtlNav ? !canPrev : !canNext}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        stepFixedMedia(isRtlNav ? -1 : 1);
                      }}
                      aria-label={isRtlNav ? 'Previous page' : 'Next page'}
                      title={isRtlNav ? 'Previous page (→)' : 'Next page (→)'}
                    >
                      <ChevronRight size={18} />
                    </button>
                  </div>
                );
              })()
            )}
          </>
        )}

        {isReflowableBook && doc.chapters && isBookPaginated && (() => {
          const activeChapter = doc.chapters[Math.max(0, Math.min(doc.totalPages - 1, tab.currentPage - 1))];
          if (!activeChapter) return null;
          const displayHtml = shadedChaptersHtml.get(activeChapter.id) ?? activeChapter.html;
          currentDisplayHtmlRef.current = displayHtml;
          const span = activeBookPageMap?.spans.find((s) => s.chapterIndex === activeChapter.index);
          const ratio =
            bookTotalCols <= 1 ? 0 : Math.max(0, Math.min(1, bookColIndex / Math.max(1, bookTotalCols - 1)));
          const leftBookPage =
            span && span.pageCount === bookTotalCols
              ? span.startPage + Math.min(bookColIndex, span.pageCount - 1)
              : activeBookPageMap
                ? chapterOffsetToBookPage(activeBookPageMap, activeChapter.index, ratio)
                : activeChapter.index;
          const rightRatio =
            bookTotalCols <= 1
              ? 0
              : Math.max(0, Math.min(1, (bookColIndex + 1) / Math.max(1, bookTotalCols - 1)));
          const rightBookPage =
            isBookSpread && bookColIndex + 1 < bookTotalCols && activeBookPageMap
              ? span && span.pageCount === bookTotalCols
                ? span.startPage + Math.min(bookColIndex + 1, span.pageCount - 1)
                : chapterOffsetToBookPage(activeBookPageMap, activeChapter.index, rightRatio)
              : null;
          const totalDisplay = activeBookPageMap?.totalBookPages ?? doc.totalPages;
          const progressPct = Math.max(
            1,
            Math.min(100, Math.round((leftBookPage / Math.max(1, totalDisplay)) * 100))
          );
          const remWords = Math.max(0, Math.round(totalDocWords * (1 - leftBookPage / Math.max(1, totalDisplay))));
          const remMin = remWords > 0 ? Math.max(1, Math.round(remWords / 230)) : 0;
          const etaLabel =
            progressPct >= 100 || remMin === 0
              ? ''
              : remMin >= 60
                ? ` · ~${Math.floor(remMin / 60)}h ${remMin % 60}m left`
                : ` · ~${remMin}m left`;
          const footerMode = settings.pageFooterMode ?? 'classic';
          const footerAlign = settings.pageNumberAlign ?? 'outer';
          const visualSpread = resolveSpreadVisualPages(leftBookPage, rightBookPage, isRtlNav);
          const footerPageLabel =
            rightBookPage && rightBookPage > leftBookPage
              ? `Pages ${leftBookPage}–${rightBookPage} of ${totalDisplay}`
              : `Page ${leftBookPage} of ${totalDisplay}`;
          const footerTooltip =
            footerMode === 'hidden'
              ? 'Click to show page numbers'
              : `${PAGE_FOOTER_MODE_META[footerMode].label} — click to cycle style`;
          const handleFooterClick = (e: React.MouseEvent | React.KeyboardEvent) => {
            e.stopPropagation();
            onCyclePageFooterMode?.();
          };
          const handleFooterKeyDown = (e: React.KeyboardEvent) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              onCyclePageFooterMode?.();
            }
          };

          return (
            <div
              className="reflow-book-stage"
              onTouchStart={(e) => {
                if (e.target instanceof Element && e.target.closest('.book-edge-drag-zone')) {
                  touchStartRef.current = null;
                  return;
                }
                const t = e.touches[0];
                if (t) touchStartRef.current = { x: t.clientX, y: t.clientY };
              }}
              onTouchEnd={(e) => {
                const start = touchStartRef.current;
                touchStartRef.current = null;
                if (dragSessionRef.current || dragFlip) return;
                const t = e.changedTouches[0];
                if (!start || !t) return;
                const sel = window.getSelection();
                if (sel && !sel.isCollapsed) return;
                const dx = t.clientX - start.x;
                const dy = t.clientY - start.y;
                if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
                  turnBookPage(swipeDxToPageDelta(dx, settings.writingMode));
                }
              }}
            >
              <button
                type="button"
                className="book-turn-zone prev"
                disabled={
                  isRtlNav
                    ? tab.currentPage >= doc.totalPages && bookColIndex >= bookMaxColIndex
                    : tab.currentPage <= 1 && bookColIndex <= 0
                }
                onClick={(e) => {
                  e.currentTarget.blur();
                  turnBookPage(isRtlNav ? 1 : -1);
                }}
                aria-label={isRtlNav ? 'Next book page' : 'Previous book page'}
                title={isRtlNav ? 'Next page (←)' : 'Previous page (←)'}
              >
                <ChevronLeft size={18} />
              </button>

              <div
                className="reflow-book-3d-shell"
                style={{ width: `${bookFrameOuterW}px`, height: `${bookFrameOuterH}px` }}
              >
                <div
                  className={`reflow-book-frame ${isBookSpread ? 'is-spread' : ''}`.trim()}
                  data-rtl={isRtlNav ? 'true' : 'false'}
                  style={{
                    width: `${bookFrameOuterW}px`,
                    height: `${bookFrameOuterH}px`,
                    padding: `${bookPadY}px ${bookPadX}px 12px`,
                  }}
                >
                  {isBookSpread && <div className="reflow-book-spine" aria-hidden="true" />}
                  <div
                    ref={bookClipRef}
                    className={`reflow-book-clip ${flipAnim === 'fade' && turnAnim ? 'anim-fade-turn' : ''}`.trim()}
                    style={{ width: `${bookClipW}px`, height: `${bookClipH}px` }}
                    onScroll={(e) => {
                      if (e.currentTarget.scrollLeft !== 0) {
                        e.currentTarget.scrollLeft = 0;
                      }
                    }}
                  >
                    <article
                      key={`${doc.id}-bk-${activeChapter.id}`}
                      ref={bookColsRef}
                      data-page={activeChapter.index}
                      className={`reflow-book-columns ${suppressTurnAnim || flipAnim !== 'slide' ? 'no-turn-anim' : ''} ${writingClass}`.trim()}
                      style={{
                        ...reflowStyle,
                        width: `${bookClipW}px`,
                        height: `${bookClipH}px`,
                        columnWidth: `${bookColW}px`,
                        columnGap: `${bookGap}px`,
                        transform: bookColumnTransformX(bookColIndex, bookColStride, settings.writingMode),
                        '--book-col-h': `${bookClipH}px`,
                      } as React.CSSProperties}
                      onClick={(e) => handleArticleClick(e, activeChapter.index)}
                      onDoubleClick={(e) => handleArticleDoubleClick(e, activeChapter.index)}
                    >
                      <div dangerouslySetInnerHTML={{ __html: displayHtml }} />
                    </article>
                  </div>
                  <div
                    className={`reflow-book-footer mode-${footerMode} align-${footerAlign} ${isBookSpread ? 'is-spread' : 'is-single'}`}
                    style={
                      isBookSpread && footerMode !== 'hidden'
                        ? { gridTemplateColumns: `${bookColW}px ${bookColW}px`, columnGap: `${bookGap}px` }
                        : undefined
                    }
                    role="button"
                    tabIndex={0}
                    data-varead-book-footer="true"
                    data-footer-mode={footerMode}
                    data-footer-align={footerAlign}
                    title={footerTooltip}
                    aria-label={footerTooltip}
                    onClick={handleFooterClick}
                    onKeyDown={handleFooterKeyDown}
                  >
                    {footerMode === 'hidden' ? (
                      <span className="reflow-footer-restore-hint">Click to show page numbers</span>
                    ) : isBookSpread ? (
                      <>
                        <div className="reflow-footer-col is-left">
                          {footerMode === 'classic' && footerAlign === 'outer' && (
                            <>
                              {visualSpread.leftPage !== null && (
                                <span className="reflow-book-folio-num" data-varead-folio-left="true">
                                  {visualSpread.leftPage}
                                </span>
                              )}
                              {doc.title && doc.title !== activeChapter.title && (
                                <span className="reflow-footer-running is-inner-right">{doc.title}</span>
                              )}
                            </>
                          )}
                          {footerMode === 'classic' && footerAlign === 'center' && visualSpread.leftPage !== null && (
                            <span className="reflow-book-folio-num" data-varead-folio-left="true">
                              {visualSpread.leftPage}
                            </span>
                          )}
                          {footerMode === 'page-only' && visualSpread.leftPage !== null && (
                            <span className="reflow-book-folio-num" data-varead-folio-left="true">
                              {visualSpread.leftPage}
                            </span>
                          )}
                          {footerMode === 'detailed' && (
                            <>
                              {visualSpread.leftPage !== null && (
                                <span className="reflow-book-folio-num" data-varead-folio-left="true">
                                  {visualSpread.leftPage}
                                </span>
                              )}
                              <span className="reflow-footer-running is-inner-right">{activeChapter.title}</span>
                            </>
                          )}
                        </div>
                        <div className="reflow-footer-col is-right">
                          {footerMode === 'classic' && footerAlign === 'outer' && (
                            <>
                              <span className="reflow-footer-running">{activeChapter.title}</span>
                              {visualSpread.rightPage !== null && (
                                <span className="reflow-book-folio-num" data-varead-folio-right="true">
                                  {visualSpread.rightPage}
                                </span>
                              )}
                            </>
                          )}
                          {footerMode === 'classic' && footerAlign === 'center' && visualSpread.rightPage !== null && (
                            <span className="reflow-book-folio-num" data-varead-folio-right="true">
                              {visualSpread.rightPage}
                            </span>
                          )}
                          {footerMode === 'page-only' && visualSpread.rightPage !== null && (
                            <span className="reflow-book-folio-num" data-varead-folio-right="true">
                              {visualSpread.rightPage}
                            </span>
                          )}
                          {footerMode === 'detailed' && (
                            <>
                              <span className="reflow-footer-running">
                                {totalDisplay} pp. · {progressPct}%{etaLabel}
                              </span>
                              {visualSpread.rightPage !== null && (
                                <span className="reflow-book-folio-num" data-varead-folio-right="true">
                                  {visualSpread.rightPage}
                                </span>
                              )}
                            </>
                          )}
                        </div>
                      </>
                    ) : footerMode === 'classic' ? (
                      footerAlign === 'center' ? (
                        <span className="reflow-book-folio-num" data-varead-folio-single="true">
                          {leftBookPage}
                        </span>
                      ) : (
                        <>
                          <span className="reflow-book-chapter">{activeChapter.title}</span>
                          <span className="reflow-book-folio-num" data-varead-folio-single="true">
                            {leftBookPage}
                          </span>
                        </>
                      )
                    ) : footerMode === 'page-only' ? (
                      <span className="reflow-book-folio-num" data-varead-folio-single="true">
                        {leftBookPage}
                      </span>
                    ) : (
                      <>
                        <span className="reflow-book-chapter">{activeChapter.title}</span>
                        <span className="reflow-book-folio" data-varead-folio-single="true">
                          {footerPageLabel} · {progressPct}%{etaLabel}
                        </span>
                      </>
                    )}
                  </div>
                  {footerMode === 'detailed' && (
                    <div className="reflow-book-progress" aria-hidden="true">
                      <div className="reflow-book-progress-fill" style={{ width: `${progressPct}%` }} />
                    </div>
                  )}
                </div>

                {flipAnim === 'flip' &&
                  (isRtlNav
                    ? tab.currentPage < doc.totalPages || bookColIndex < bookMaxColIndex
                    : tab.currentPage > 1 || bookColIndex > 0) && (
                    <div
                      className="book-edge-drag-zone edge-left"
                      title="Drag or click edge to flip page"
                      aria-hidden="true"
                      onPointerDown={(e) => handleEdgePointerDown(e, 'left', 'reflow')}
                      onPointerMove={handleEdgePointerMove}
                      onPointerUp={handleEdgePointerUp}
                      onPointerCancel={handleEdgePointerUp}
                    />
                  )}
                {flipAnim === 'flip' &&
                  (isRtlNav
                    ? tab.currentPage > 1 || bookColIndex > 0
                    : tab.currentPage < doc.totalPages || bookColIndex < bookMaxColIndex) && (
                    <div
                      className="book-edge-drag-zone edge-right"
                      title="Drag or click edge to flip page"
                      aria-hidden="true"
                      onPointerDown={(e) => handleEdgePointerDown(e, 'right', 'reflow')}
                      onPointerMove={handleEdgePointerMove}
                      onPointerUp={handleEdgePointerUp}
                      onPointerCancel={handleEdgePointerUp}
                    />
                  )}

                {flipAnim === 'flip' && (() => {
                  const activeDrag = dragFlip?.mode === 'reflow' ? dragFlip : null;
                  const snap: BookFlipSnapshot | null = activeDrag
                    ? {
                        nonce: -1,
                        dir: activeDrag.dir,
                        fromCol: activeDrag.fromCol ?? bookColIndex,
                        toCol: activeDrag.toCol ?? bookColIndex,
                        fromHtml: activeDrag.fromHtml ?? displayHtml,
                        toHtml: activeDrag.toHtml ?? displayHtml,
                        isSpread: activeDrag.isSpread,
                        isRtl: activeDrag.isRtl,
                      }
                    : flipSnapshot;
                  if (!snap) return null;
                  const dragFrame = activeDrag
                    ? computeDragFlipFrame(activeDrag.progress, activeDrag.isSpread, activeDrag.dir, activeDrag.isRtl)
                    : undefined;
                  const overlayCls = dragFrame ? 'book-flip-overlay is-dragging' : 'book-flip-overlay';
                  const overlayStyle = undefined;

                  const renderLeafHalf = (
                    html: string,
                    colIndex: number,
                    side: 'left' | 'right'
                  ) => (
                    <div className="book-leaf-clip">
                      <article
                        className={`reflow-book-columns no-turn-anim ${writingClass}`.trim()}
                        style={{
                          ...reflowStyle,
                          position: 'absolute',
                          top: `${bookPadY}px`,
                          left: side === 'left' ? `${bookPadX}px` : `${-(bookColW + bookGap / 2)}px`,
                          width: `${bookClipW}px`,
                          height: `${bookClipH}px`,
                          columnWidth: `${bookColW}px`,
                          columnGap: `${bookGap}px`,
                          transform: bookColumnTransformX(colIndex, bookColStride, settings.writingMode),
                          '--book-col-h': `${bookClipH}px`,
                        } as React.CSSProperties}
                      >
                        <div dangerouslySetInnerHTML={{ __html: html }} />
                      </article>
                    </div>
                  );

                  const renderSingleLeaf = (html: string, colIndex: number) => (
                    <div className="book-leaf-clip">
                      <article
                        className={`reflow-book-columns no-turn-anim ${writingClass}`.trim()}
                        style={{
                          ...reflowStyle,
                          position: 'absolute',
                          top: `${bookPadY}px`,
                          left: `${bookPadX}px`,
                          width: `${bookClipW}px`,
                          height: `${bookClipH}px`,
                          columnWidth: `${bookColW}px`,
                          columnGap: `${bookGap}px`,
                          transform: bookColumnTransformX(colIndex, bookColStride, settings.writingMode),
                          '--book-col-h': `${bookClipH}px`,
                        } as React.CSSProperties}
                      >
                        <div dangerouslySetInnerHTML={{ __html: html }} />
                      </article>
                    </div>
                  );

                  if (snap.isSpread) {
                    const layout = resolveSpreadFlipLayout(
                      snap.fromCol,
                      snap.toCol,
                      snap.dir,
                      snap.isRtl
                    );
                    const revealCol =
                      layout.frontSide === 'right'
                        ? snap.isRtl
                          ? snap.toCol
                          : snap.toCol + 1
                        : snap.isRtl
                          ? snap.toCol + 1
                          : snap.toCol;

                    return (
                      <div key={`flip-${snap.nonce}`} className={overlayCls} style={overlayStyle} aria-hidden="true">
                        <div className={`book-spread-hold side-${layout.holdSide}`}>
                          {renderLeafHalf(snap.fromHtml, layout.holdCol, layout.holdSide)}
                        </div>
                        {dragFrame && (
                          <div className={`book-spread-reveal side-${layout.frontSide}`}>
                            {renderLeafHalf(snap.toHtml, revealCol, layout.frontSide)}
                          </div>
                        )}
                        <div
                          className={`book-under-shadow shadow-reveal side-${layout.frontSide}`}
                          style={
                            dragFrame
                              ? { opacity: dragFrame.revealShadowOpacity, transform: `scaleX(${dragFrame.revealShadowScaleX})` }
                              : undefined
                          }
                        />
                        <div
                          className={`book-under-shadow shadow-land side-${layout.backSide}`}
                          style={
                            dragFrame
                              ? { opacity: dragFrame.landShadowOpacity, transform: `scaleX(${dragFrame.landShadowScaleX})` }
                              : undefined
                          }
                        />
                        <div
                          className={`book-flip-leaf ${layout.turnToLeft ? 'spread-to-left' : 'spread-to-right'}`}
                          style={dragFrame ? { transform: dragFrame.leafTransform } : undefined}
                        >
                          <div
                            className="book-flip-face front"
                            style={dragFrame ? { opacity: dragFrame.frontOpacity } : undefined}
                          >
                            {renderLeafHalf(snap.fromHtml, layout.frontCol, layout.frontSide)}
                            <div
                              className="book-leaf-glare"
                              style={
                                dragFrame
                                  ? { opacity: dragFrame.glareOpacity, backgroundPosition: dragFrame.glareFrontPos }
                                  : undefined
                              }
                            />
                          </div>
                          <div
                            className="book-flip-face back"
                            style={dragFrame ? { opacity: dragFrame.backOpacity } : undefined}
                          >
                            {renderLeafHalf(snap.toHtml, layout.backCol, layout.backSide)}
                            <div
                              className="book-leaf-glare"
                              style={
                                dragFrame
                                  ? { opacity: dragFrame.glareOpacity, backgroundPosition: dragFrame.glareBackPos }
                                  : undefined
                              }
                            />
                          </div>
                        </div>
                      </div>
                    );
                  }

                  const leafClass =
                    snap.dir === 'next'
                      ? snap.isRtl
                        ? 'single-peel-right'
                        : 'single-peel-left'
                      : snap.isRtl
                        ? 'single-land-right'
                        : 'single-land-left';
                  const singleCol = snap.dir === 'next' ? snap.fromCol : snap.toCol;
                  const singleHtml = snap.dir === 'next' ? snap.fromHtml : snap.toHtml;

                  return (
                    <div key={`flip-${snap.nonce}`} className={overlayCls} style={overlayStyle} aria-hidden="true">
                      {snap.dir === 'prev' && (
                        <div className="book-single-hold">
                          {renderSingleLeaf(snap.fromHtml, snap.fromCol)}
                        </div>
                      )}
                      {dragFrame && snap.dir === 'next' && (
                        <div className="book-single-hold">
                          {renderSingleLeaf(snap.toHtml, snap.toCol)}
                        </div>
                      )}
                      <div
                        className={`book-under-shadow ${snap.dir === 'prev' ? 'shadow-land' : 'shadow-reveal'} ${snap.isRtl ? 'side-full-right' : 'side-full-left'}`}
                        style={
                          dragFrame
                            ? snap.dir === 'prev'
                              ? { opacity: dragFrame.landShadowOpacity, transform: `scaleX(${dragFrame.landShadowScaleX})` }
                              : { opacity: dragFrame.revealShadowOpacity, transform: `scaleX(${dragFrame.revealShadowScaleX})` }
                            : undefined
                        }
                      />
                      <div
                        className={`book-flip-leaf ${leafClass}`}
                        style={dragFrame ? { transform: dragFrame.leafTransform } : undefined}
                      >
                        <div
                          className="book-flip-face front"
                          style={dragFrame ? { opacity: dragFrame.frontOpacity } : undefined}
                        >
                          {renderSingleLeaf(singleHtml, singleCol)}
                          <div
                            className="book-leaf-glare"
                            style={
                              dragFrame
                                ? { opacity: dragFrame.glareOpacity, backgroundPosition: dragFrame.glareFrontPos }
                                : undefined
                            }
                          />
                        </div>
                        <div
                          className="book-flip-face back paper-underside"
                          style={dragFrame ? { opacity: dragFrame.backOpacity } : undefined}
                        >
                          <div
                            className="book-leaf-glare"
                            style={
                              dragFrame
                                ? { opacity: dragFrame.glareOpacity, backgroundPosition: dragFrame.glareBackPos }
                                : undefined
                            }
                          />
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>

              <button
                type="button"
                className="book-turn-zone next"
                disabled={
                  isRtlNav
                    ? tab.currentPage <= 1 && bookColIndex <= 0
                    : tab.currentPage >= doc.totalPages && bookColIndex >= bookMaxColIndex
                }
                onClick={(e) => {
                  e.currentTarget.blur();
                  turnBookPage(isRtlNav ? -1 : 1);
                }}
                aria-label={isRtlNav ? 'Previous book page' : 'Next book page'}
                title={isRtlNav ? 'Previous page (→)' : 'Next page (→)'}
              >
                <ChevronRight size={18} />
              </button>
            </div>
          );
        })()}

        {isReflowableBook && doc.chapters && !isBookPaginated && (
          <div
            key={fixedTurnAnim && tab.layout !== 'continuous' ? `reflow-anim-${fixedTurnAnim.nonce}` : undefined}
            className={`${
              tab.layout === 'spread' && visiblePages.length > 1
                ? 'pages-spread reflow-spread'
                : 'pages-stack'
            } ${fixedAnimClass}`.trim()}
            style={{ minWidth: 0, width: '100%' }}
          >
            {visiblePages.map((pageNum) => {
              const chapter = doc.chapters?.[pageNum - 1];
              if (!chapter) return null;
              const displayHtml = shadedChaptersHtml.get(chapter.id) ?? chapter.html;
              const unitLabel = doc.format === 'epub' ? 'Chapter' : 'Section';
              return (
                <article
                  key={`${doc.id}-${chapter.id}`}
                  data-page={chapter.index}
                  className={`reflow-sheet ${writingClass}`.trim()}
                  style={reflowStyle}
                  onClick={(e) => handleArticleClick(e, chapter.index)}
                  onDoubleClick={(e) => handleArticleDoubleClick(e, chapter.index)}
                >
                  <div dangerouslySetInnerHTML={{ __html: displayHtml }} />
                  {doc.totalPages > 1 &&
                    tab.layout !== 'continuous' &&
                    settings.writingMode !== 'vertical-rl' && (
                      <div className="reflow-chapter-footer">
                        <button
                          className="tool-btn"
                          disabled={chapter.index <= 1}
                          onClick={() => onChangePage(chapter.index - 1)}
                        >
                          <ChevronLeft size={14} /> Previous {unitLabel}
                        </button>
                        <span style={{ color: 'var(--fg-muted)', fontVariantNumeric: 'tabular-nums' }}>
                          {unitLabel} {chapter.index} of {doc.totalPages}
                        </span>
                        <button
                          className="tool-btn"
                          disabled={chapter.index >= doc.totalPages}
                          onClick={() => onChangePage(chapter.index + 1)}
                        >
                          Next {unitLabel} <ChevronRight size={14} />
                        </button>
                      </div>
                    )}
                </article>
              );
            })}
          </div>
        )}

        {(doc.format === 'cbz' || doc.format === 'cbt') && doc.cbzPages && (
          tab.layout === 'continuous' ? (
            <div className="pages-stack">
              {visiblePages.map((pageNum) => {
                const page = doc.cbzPages?.[pageNum - 1];
                if (!page) return null;
                const widthPx = tab.fitMode === 'custom' ? Math.round(780 * tab.zoom) : undefined;
                return (
                  <div key={`${doc.id}-cbz-${page.index}`} className="cbz-page-frame" data-page={page.index}>
                    <img
                      src={page.url}
                      alt={`${doc.title} — page ${page.index}`}
                      style={{
                        width: widthPx ? `${widthPx}px` : 'auto',
                        maxWidth: '92vw',
                        maxHeight: tab.fitMode === 'page' ? 'calc(100dvh - 140px)' : 'none',
                      }}
                    />
                    <span className="page-badge-corner">p. {page.index}</span>
                  </div>
                );
              })}
            </div>
          ) : (
            (() => {
              const isSpreadView = tab.layout === 'spread' && visiblePages.length > 1;
              const canPrev = isSpreadView
                ? canStepFixedSpread(tab.currentPage, doc.totalPages, -1, Boolean(settings.spreadCoverPage))
                : tab.currentPage > 1;
              const canNext = isSpreadView
                ? canStepFixedSpread(tab.currentPage, doc.totalPages, 1, Boolean(settings.spreadCoverPage))
                : tab.currentPage < doc.totalPages;
              const activeDrag = dragFlip?.mode === 'cbz' ? dragFlip : null;
              const dragFrame = activeDrag
                ? computeDragFlipFrame(activeDrag.progress, activeDrag.isSpread, activeDrag.dir, activeDrag.isRtl)
                : undefined;
              return (
                <div
                  className="media-book-stage"
                  onTouchStart={(e) => {
                    if (e.target instanceof Element && e.target.closest('.book-edge-drag-zone')) {
                      touchStartRef.current = null;
                      return;
                    }
                    const t = e.touches[0];
                    if (t) touchStartRef.current = { x: t.clientX, y: t.clientY };
                  }}
                  onTouchEnd={(e) => {
                    const start = touchStartRef.current;
                    touchStartRef.current = null;
                    if (dragSessionRef.current || dragFlip) return;
                    const t = e.changedTouches[0];
                    if (!start || !t) return;
                    const sel = window.getSelection();
                    if (sel && !sel.isCollapsed) return;
                    const dx = t.clientX - start.x;
                    const dy = t.clientY - start.y;
                    if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
                      stepFixedMedia(swipeDxToPageDelta(dx, settings.writingMode));
                    }
                  }}
                >
                  <button
                    type="button"
                    className="book-turn-zone prev"
                    disabled={isRtlNav ? !canNext : !canPrev}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      stepFixedMedia(isRtlNav ? 1 : -1);
                    }}
                    aria-label={isRtlNav ? 'Next page' : 'Previous page'}
                    title={isRtlNav ? 'Next page (←)' : 'Previous page (←)'}
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <div className="media-book-3d-shell">
                    <div
                      key={fixedTurnAnim ? `cbz-anim-${fixedTurnAnim.nonce}` : undefined}
                      className={`${isSpreadView ? 'media-book-spread' : 'pages-stack'} ${fixedAnimClass}`.trim()}
                      data-rtl={isRtlNav ? 'true' : 'false'}
                    >
                      {visiblePages.map((pageNum, idx) => {
                        const page = doc.cbzPages?.[pageNum - 1];
                        if (!page) return null;
                        const widthPx = tab.fitMode === 'custom' ? Math.round(780 * tab.zoom) : undefined;
                        const spreadSide: 'single' | 'left' | 'right' =
                          visiblePages.length <= 1
                            ? 'single'
                            : !isRtlNav
                              ? idx === 0
                                ? 'left'
                                : 'right'
                              : idx === 0
                                ? 'right'
                                : 'left';
                        const badge = resolveFixedBadgeLayout(
                          settings.pageFooterMode ?? 'classic',
                          settings.pageNumberAlign ?? 'outer',
                          page.index,
                          doc.totalPages,
                          spreadSide
                        );
                        return (
                          <div key={`${doc.id}-cbz-${page.index}`} className="cbz-page-frame" data-page={page.index}>
                            <img
                              src={page.url}
                              alt={`${doc.title} — page ${page.index}`}
                              style={{
                                width: widthPx ? `${widthPx}px` : 'auto',
                                maxWidth: tab.layout === 'spread' ? '44vw' : '90vw',
                                maxHeight: tab.fitMode === 'page' ? 'calc(100dvh - 140px)' : 'none',
                              }}
                            />
                            {badge.visible && (
                              <button
                                type="button"
                                className={`page-badge-corner pos-${badge.position} mode-${settings.pageFooterMode ?? 'classic'}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onCyclePageFooterMode?.();
                                }}
                                title="Click to cycle page number style"
                                data-varead-fixed-badge="true"
                              >
                                {badge.text}
                              </button>
                            )}
                          </div>
                        );
                      })}
                      {isSpreadView && <div className="reflow-book-spine" aria-hidden="true" />}
                    </div>
                    {flipAnim === 'flip' && (isRtlNav ? canNext : canPrev) && (
                      <div
                        className="book-edge-drag-zone edge-left"
                        title="Drag or click edge to flip page"
                        aria-hidden="true"
                        onPointerDown={(e) => handleEdgePointerDown(e, 'left', 'fixed')}
                        onPointerMove={handleEdgePointerMove}
                        onPointerUp={handleEdgePointerUp}
                        onPointerCancel={handleEdgePointerUp}
                      />
                    )}
                    {flipAnim === 'flip' && (isRtlNav ? canPrev : canNext) && (
                      <div
                        className="book-edge-drag-zone edge-right"
                        title="Drag or click edge to flip page"
                        aria-hidden="true"
                        onPointerDown={(e) => handleEdgePointerDown(e, 'right', 'fixed')}
                        onPointerMove={handleEdgePointerMove}
                        onPointerUp={handleEdgePointerUp}
                        onPointerCancel={handleEdgePointerUp}
                      />
                    )}
                    {flipAnim === 'flip' && activeDrag && activeDrag.fromPages && activeDrag.toPages &&
                      renderFixedFlipOverlay(
                        {
                          nonce: -1,
                          dir: activeDrag.dir,
                          kind: 'cbz',
                          fromPages: activeDrag.fromPages,
                          toPages: activeDrag.toPages,
                          pageUrls: activeDrag.pageUrls ?? new Map(),
                          isSpread: activeDrag.isSpread,
                          isRtl: activeDrag.isRtl,
                          smartDark: false,
                          softDim: false,
                        },
                        dragFrame,
                        activeDrag.settling?.ms
                      )}
                    {!activeDrag && flipAnim === 'flip' && fixedFlipSnapshot && fixedFlipSnapshot.kind === 'cbz' &&
                      renderFixedFlipOverlay(fixedFlipSnapshot)}
                  </div>
                  <button
                    type="button"
                    className="book-turn-zone next"
                    disabled={isRtlNav ? !canPrev : !canNext}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      stepFixedMedia(isRtlNav ? -1 : 1);
                    }}
                    aria-label={isRtlNav ? 'Previous page' : 'Next page'}
                    title={isRtlNav ? 'Previous page (→)' : 'Next page (→)'}
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>
              );
            })()
          )
        )}
      </div>

      {/* Floating non-blocking Selection Pill */}
      {selection && selection.paneId === paneId && (
        <div
          ref={pillRef}
          className="selection-pill"
          style={{
            left: `${pillPos.left}px`,
            top: `${pillPos.top}px`,
            visibility: pillPos.ready ? 'visible' : 'hidden',
          }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <button
            className="selection-pill-btn"
            onClick={() => {
              const info = selection;
              setSelection(null);
              onLookupWord({
                word: info.text.split(/\s+/)[0] || info.text,
                contextSentence: info.contextSentence,
                x: info.rect.left + info.rect.width / 2,
                y: info.rect.bottom,
                docId: doc.id,
                docTitle: doc.title,
                page: info.page,
                initialTab: 'dictionary',
              });
            }}
            title="Define word"
          >
            <BookText size={13} /> Define
          </button>
          <button
            className="selection-pill-btn"
            onClick={() => {
              const info = selection;
              setSelection(null);
              onLookupWord({
                word: info.text.slice(0, 60),
                contextSentence: info.contextSentence,
                x: info.rect.left + info.rect.width / 2,
                y: info.rect.bottom,
                docId: doc.id,
                docTitle: doc.title,
                page: info.page,
                initialTab: 'ai',
              });
            }}
            title="Ask AI in context"
          >
            <Sparkles size={13} /> AI
          </button>
          <div className="selection-pill-sep" />
          <button
            className="selection-pill-btn"
            onClick={() => {
              onCopyText(selection.text);
              setSelection(null);
            }}
            title="Copy selected text"
            aria-label="Copy"
          >
            <Copy size={13} />
          </button>
          <div className="swatch-row">
            {COLORS.map((c) => (
              <button
                key={c}
                className="color-swatch"
                style={{ width: 15, height: 15, background: HIGHLIGHT_META[c].swatch }}
                title={`Highlight ${HIGHLIGHT_META[c].label}`}
                aria-label={`Highlight ${HIGHLIGHT_META[c].label}`}
                onClick={() => {
                  onQuickHighlight(selection.text, selection.page, c, selection.rects);
                  window.getSelection()?.removeAllRanges();
                  setSelection(null);
                }}
              />
            ))}
          </div>
          <button
            className="selection-pill-btn"
            onClick={() => {
              const info = selection;
              setSelection(null);
              onOpenNoteModal(info.text, info.page, info.rects);
            }}
            title="Add note"
            aria-label="Add note"
          >
            <StickyNote size={13} />
          </button>
          <button
            className="selection-pill-btn"
            onClick={() => {
              onReadSelection(selection.text);
              setSelection(null);
            }}
            title="Read selection aloud"
            aria-label="Read selection aloud"
          >
            <Volume2 size={13} />
          </button>
        </div>
      )}

      {settings.readingRuler && rulerY !== null && (
        <div
          className="reading-ruler-bar"
          aria-hidden="true"
          style={{ top: `${Math.max(0, rulerY - 18)}px` }}
        />
      )}

      {draggingFile && (
        <div className="pane-drop-overlay">
          <FileUp size={32} />
          <span>Drop any e-book or doc (PDF, EPUB, MOBI, AZW3, FB2, DOCX, RTF, CBZ…)</span>
        </div>
      )}
    </section>
  );
};
