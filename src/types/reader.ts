export type DocumentFormat =
  | 'pdf'
  | 'epub'
  | 'mobi'
  | 'azw3'
  | 'fb2'
  | 'docx'
  | 'rtf'
  | 'html'
  | 'xps'
  | 'cbz'
  | 'cbt'
  | 'md'
  | 'txt';

export type ThemeMode = 'paper' | 'sepia' | 'slate' | 'oled';

export type ViewLayout = 'single' | 'spread' | 'continuous';

export type ArrowNavMode = 'page' | 'chapter';

export type PageFlipAnimation = 'slide' | 'flip' | 'fade' | 'none';

export type PageFooterMode = 'classic' | 'page-only' | 'detailed' | 'hidden';

export type PageNumberAlign = 'outer' | 'center';

export type EbookViewMode = 'paginated' | 'scroll';

export type FitMode = 'width' | 'page' | 'custom';

export type HighlightColor = 'amber' | 'sage' | 'sky' | 'rose';

export type DeskMode = 1 | 2 | 3 | 4;

export type PaneId = 'pane-1' | 'pane-2' | 'pane-3' | 'pane-4';

export type WritingMode = 'horizontal-ltr' | 'vertical-rl' | 'horizontal-rtl';

export type CefrLevel = 'off' | 'B1' | 'B2' | 'C1' | 'C2';

export type WordCefrTag = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';

export type AiProviderPreset = 'offline' | 'ollama' | 'lmstudio' | 'openai' | 'custom';

export interface AiProviderConfig {
  providerPreset: AiProviderPreset;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export type TtsProviderMode = 'browser' | 'local-neural';

export type TtsEngineId = 'system' | 'piper' | 'kokoro';

export type TtsRuntimeMode = 'builtin' | 'server';

export interface TtsEngineProfile {
  runtime?: TtsRuntimeMode;
  endpointUrl?: string;
  model?: string;
  voice?: string;
  apiKey?: string;
  rate?: number;
}

export interface TtsConfig {
  mode: TtsProviderMode;
  engine?: TtsEngineId;
  runtime?: TtsRuntimeMode;
  endpointUrl: string;
  model: string;
  voice: string;
  apiKey?: string;
  rate?: number;
  pitch?: number;
  volume?: number;
  sentencePauseMs?: number;
  highlightInPage?: boolean;
  autoAdvance?: boolean;
  /** 0 = Off, 15/30/45/60 = minutes, -1 = End of chapter */
  sleepTimerMinutes?: number;
  voiceProfiles?: Partial<Record<TtsEngineId, TtsEngineProfile>>;
}

export interface ChapterPageSpan {
  chapterIndex: number; // 1-based chapter index
  startPage: number; // 1-based virtual book page
  endPage: number; // inclusive
  pageCount: number;
}

export interface VirtualBookPageMap {
  totalBookPages: number;
  source: 'epub-pagelist' | 'measured' | 'estimated';
  spans: ChapterPageSpan[];
  anchorPages?: Record<string, number>;
}

export interface HighlightRect {
  x: number; // normalized 0..1 relative to page width
  y: number; // normalized 0..1 relative to page height
  w: number;
  h: number;
}

export type AiTaskMode = 'explain' | 'simplify' | 'translate' | 'summarize';

export type SidebarTab = 'library' | 'toc' | 'bookmarks' | 'notes' | 'vocab';

export type FontFamilyMode = 'serif' | 'sans' | 'mono';

export interface TocItem {
  id: string;
  label: string;
  page: number; // 1-based page or chapter index
  anchor?: string;
  level: number;
}

export interface ChapterContent {
  index: number; // 1-based
  id: string;
  title: string;
  html: string; // DOMPurify-sanitized HTML
  plainText: string;
}

export interface CbzPage {
  index: number; // 1-based
  name: string;
  url: string;
}

export interface DocumentIntegrityReport {
  status: 'ok' | 'recovered' | 'partial';
  warnings: string[];
  expectedSections?: number;
  loadedSections?: number;
  detectedFormat?: DocumentFormat;
}

export interface ReaderDocument {
  id: string;
  title: string;
  author?: string;
  fileName: string;
  format: DocumentFormat;
  path?: string;
  isSample?: boolean;
  totalPages: number;
  toc: TocItem[];
  pdfBytes?: Uint8Array;
  chapters?: ChapterContent[];
  cbzPages?: CbzPage[];
  pageTexts: string[];
  cleanupUrls: string[];
  /** Optional cleanup callback for parser instances (e.g. MOBI/FB2) */
  onDispose?: () => void;
  integrity?: DocumentIntegrityReport;
  /** Number of PDF pages text-indexed so far for live search progress */
  indexedPages?: number;
  /** Virtual print-equivalent book page mapping for reflowable e-books */
  bookPageMap?: VirtualBookPageMap;
  loadedAt: number;
}

export interface RecentDocumentRecord {
  id: string;
  title: string;
  author?: string;
  fileName: string;
  format: DocumentFormat;
  path?: string;
  isSample: boolean;
  lastPage: number;
  totalPages: number;
  lastBookPage?: number;
  totalBookPages?: number;
  lastOpenedAt: number;
}

export interface Bookmark {
  id: string;
  docId: string;
  docTitle: string;
  page: number;
  bookPage?: number;
  scrollRatio?: number;
  label: string;
  createdAt: number;
}

export interface Annotation {
  id: string;
  docId: string;
  docTitle: string;
  page: number;
  quote: string;
  note: string;
  color: HighlightColor;
  rects?: HighlightRect[];
  createdAt: number;
}

export interface VocabEntry {
  id: string;
  word: string;
  lemma: string;
  cefr: WordCefrTag;
  pos: string;
  ipa: string;
  definition: string;
  contextSentence: string;
  docId: string;
  docTitle: string;
  page: number;
  createdAt: number;
}

export interface WordLookupRequest {
  word: string;
  contextSentence: string;
  x: number;
  y: number;
  docId: string;
  docTitle: string;
  page: number;
  initialTab?: 'dictionary' | 'ai';
}

export interface DocumentViewPrefs {
  layout: ViewLayout;
  zoom: number;
  fitMode: FitMode;
}

export interface ReaderSettings {
  theme: ThemeMode;
  pdfSmartDark: boolean;
  pdfSoftImages: boolean;
  paperGrain?: boolean;
  readingRuler?: boolean;
  fontFamily: FontFamilyMode;
  fontSize: number;
  lineHeight: number;
  contentMaxWidth: number;
  writingMode: WritingMode;
  cefrThreshold: CefrLevel;
  ebookReadingMode?: EbookViewMode;
  arrowNavMode?: ArrowNavMode;
  upDownArrowNav?: boolean;
  pageFlipAnimation?: PageFlipAnimation;
  spreadCoverPage?: boolean;
  pageTurnSound?: boolean;
  pageFooterMode?: PageFooterMode;
  pageNumberAlign?: PageNumberAlign;
  aiConfig: AiProviderConfig;
  ttsConfig: TtsConfig;
}

export interface SessionTabRecord {
  path: string;
  paneId?: PaneId | null;
  page: number;
}

export interface OpenSessionState {
  deskMode: DeskMode;
  splitDirection: 'horizontal' | 'vertical';
  splitRatio: number;
  focusedPane: PaneId;
  tabs: SessionTabRecord[];
}

export interface PersistedState {
  settings: ReaderSettings;
  recents: RecentDocumentRecord[];
  bookmarks: Bookmark[];
  annotations: Annotation[];
  vocabulary: VocabEntry[];
  positions: Record<string, number>;
  scrollOffsets: Record<string, number>;
  docViewPrefs?: Record<string, DocumentViewPrefs>;
  session?: OpenSessionState;
}

export interface TabState {
  tabId: string;
  docId: string;
  title: string;
  format: DocumentFormat;
  currentPage: number;
  zoom: number;
  fitMode: FitMode;
  layout: ViewLayout;
  activeAnchor?: string;
  anchorNonce?: number;
  targetScrollRatio?: number;
  scrollNonce?: number;
  startAtChapterEnd?: boolean;
  chapterNavNonce?: number;
}

export interface SearchMatch {
  page: number;
  displayPage?: number;
  snippet: string;
  occurrenceInPage: number;
  matchStart: number;
  matchLen: number;
}

export interface SelectionInfo {
  text: string;
  contextSentence: string;
  page: number;
  docId: string;
  paneId: PaneId;
  rects?: HighlightRect[];
  rect: {
    top: number;
    left: number;
    right: number;
    bottom: number;
    width: number;
    height: number;
  };
}

export type ContextMenuKind = 'canvas' | 'selection' | 'tab' | 'library-item' | 'home';

export interface ContextMenuRequest {
  kind: ContextMenuKind;
  x: number;
  y: number;
  paneId: PaneId;
  tabId?: string;
  docId?: string;
  recent?: RecentDocumentRecord;
  selectedText?: string;
  selectionPage?: number;
  contextSentence?: string;
  rects?: HighlightRect[];
  targetAnnotation?: Annotation;
}

export interface HighlightPopoverRequest {
  annotation: Annotation;
  x: number;
  y: number;
}

export const DEFAULT_AI_CONFIG: AiProviderConfig = {
  providerPreset: 'offline',
  baseUrl: 'http://localhost:11434/v1',
  apiKey: '',
  model: 'llama3.2',
};

export const DEFAULT_TTS_CONFIG: TtsConfig = {
  mode: 'browser',
  engine: 'system',
  endpointUrl: 'http://localhost:8880/v1/audio/speech',
  model: 'kokoro',
  voice: 'af_heart',
  rate: 1,
  pitch: 1,
  volume: 1,
  sentencePauseMs: 180,
  highlightInPage: true,
  autoAdvance: true,
  sleepTimerMinutes: 0,
};

export const DEFAULT_SETTINGS: ReaderSettings = {
  theme: 'paper',
  pdfSmartDark: true,
  pdfSoftImages: true,
  paperGrain: false,
  readingRuler: false,
  fontFamily: 'serif',
  fontSize: 17,
  lineHeight: 1.68,
  contentMaxWidth: 720,
  writingMode: 'horizontal-ltr',
  cefrThreshold: 'off',
  ebookReadingMode: 'paginated',
  arrowNavMode: 'page',
  upDownArrowNav: false,
  pageFlipAnimation: 'flip',
  spreadCoverPage: false,
  pageTurnSound: false,
  pageFooterMode: 'classic',
  pageNumberAlign: 'outer',
  aiConfig: DEFAULT_AI_CONFIG,
  ttsConfig: DEFAULT_TTS_CONFIG,
};

export function toRecentRecord(
  doc: ReaderDocument,
  lastPage = 1,
  lastBookPage?: number,
  totalBookPages?: number
): RecentDocumentRecord {
  const safeTotalBook =
    totalBookPages ??
    (doc.bookPageMap && doc.bookPageMap.totalBookPages > doc.totalPages
      ? doc.bookPageMap.totalBookPages
      : undefined);
  return {
    id: doc.id,
    title: doc.title,
    author: doc.author,
    fileName: doc.fileName,
    format: doc.format,
    path: doc.path,
    isSample: false,
    lastPage: Math.max(1, Math.min(doc.totalPages, lastPage)),
    totalPages: doc.totalPages,
    lastBookPage,
    totalBookPages: safeTotalBook,
    lastOpenedAt: Date.now(),
  };
}

export const DEFAULT_PERSISTED_STATE: PersistedState = {
  settings: DEFAULT_SETTINGS,
  recents: [],
  bookmarks: [],
  annotations: [],
  vocabulary: [],
  positions: {},
  scrollOffsets: {},
  docViewPrefs: {},
};

export const HIGHLIGHT_META: Record<HighlightColor, { label: string; swatch: string }> = {
  amber: { label: 'Amber', swatch: '#eab308' },
  sage: { label: 'Sage', swatch: '#22c55e' },
  sky: { label: 'Sky', swatch: '#38bdf8' },
  rose: { label: 'Rose', swatch: '#fb7185' },
};

export const CEFR_BADGE_META: Record<WordCefrTag, { label: string; bg: string; fg: string }> = {
  A1: { label: 'A1', bg: 'rgba(34, 197, 94, 0.14)', fg: '#15803d' },
  A2: { label: 'A2', bg: 'rgba(16, 185, 129, 0.16)', fg: '#047857' },
  B1: { label: 'B1', bg: 'rgba(14, 165, 233, 0.16)', fg: '#0369a1' },
  B2: { label: 'B2', bg: 'rgba(234, 179, 8, 0.22)', fg: '#a16207' },
  C1: { label: 'C1', bg: 'rgba(249, 115, 22, 0.20)', fg: '#c2410c' },
  C2: { label: 'C2', bg: 'rgba(239, 68, 68, 0.18)', fg: '#b91c1c' },
};

export const THEME_META: Record<ThemeMode, { label: string; bg: string; page: string; fg: string }> = {
  paper: { label: 'Paper', bg: '#f4f2ec', page: '#ffffff', fg: '#1d1f23' },
  sepia: { label: 'Sepia', bg: '#ede4d2', page: '#fbf5e8', fg: '#3b3022' },
  slate: { label: 'Slate', bg: '#13171d', page: '#1b2028', fg: '#e5e9f0' },
  oled: { label: 'OLED', bg: '#000000', page: '#09090b', fg: '#f0f0f2' },
};
