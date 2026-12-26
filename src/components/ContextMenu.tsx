import React, { useLayoutEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  BookOpen,
  BookText,
  Columns2,
  Copy,
  FilePlus2,
  Maximize2,
  Minimize2,
  Pencil,
  Printer,
  RotateCcw,
  Scan,
  Sparkles,
  SplitSquareHorizontal,
  StickyNote,
  Trash2,
  Volume2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  Annotation,
  ContextMenuRequest,
  HIGHLIGHT_META,
  HighlightColor,
  THEME_META,
  ThemeMode,
  ViewLayout,
} from '../types/reader';

interface ContextMenuProps {
  request: ContextMenuRequest;
  currentTheme: ThemeMode;
  currentLayout: ViewLayout;
  isZen: boolean;
  isBookmarked: boolean;
  onClose: () => void;
  onCopyText: (text: string) => void;
  onHighlight: (text: string, page: number, color: HighlightColor) => void;
  onAddNote: (text: string, page: number) => void;
  onLookupWord: (text: string, page: number, contextSentence: string, tab: 'dictionary' | 'ai') => void;
  onReadAloud: (text: string) => void;
  onToggleBookmark: () => void;
  onFitWidth: () => void;
  onFitPage: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
  onSetLayout: (layout: ViewLayout) => void;
  onSetTheme: (theme: ThemeMode) => void;
  onToggleZen: () => void;
  onOpenFile: () => void;
  onOpenPalette: () => void;
  onOpenAiSettings: () => void;
  onOpenVoiceSettings?: () => void;
  onToggleSidebar: () => void;
  onPrint?: () => void;
  onOpenInPane: (docId: string, paneIndex: 2 | 3 | 4) => void;
  onDuplicateTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onCloseOtherTabs: (tabId: string) => void;
  onOpenLibraryItem: (docId: string, paneIndex?: 2 | 3 | 4) => void;
  onRemoveRecent: (docId: string) => void;
  onEditAnnotation?: (ann: Annotation, x: number, y: number) => void;
  onRecolorAnnotation?: (id: string, color: HighlightColor) => void;
  onRemoveAnnotation?: (id: string) => void;
}

const COLORS: HighlightColor[] = ['amber', 'sage', 'sky', 'rose'];
const THEMES: ThemeMode[] = ['paper', 'sepia', 'slate', 'oled'];

export const ContextMenu: React.FC<ContextMenuProps> = ({
  request,
  currentTheme,
  currentLayout,
  isZen,
  isBookmarked,
  onClose,
  onCopyText,
  onHighlight,
  onAddNote,
  onLookupWord,
  onReadAloud,
  onToggleBookmark,
  onFitWidth,
  onFitPage,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  onSetLayout,
  onSetTheme,
  onToggleZen,
  onOpenFile,
  onOpenPalette,
  onOpenAiSettings,
  onOpenVoiceSettings,
  onToggleSidebar,
  onPrint,
  onOpenInPane,
  onDuplicateTab,
  onCloseTab,
  onCloseOtherTabs,
  onOpenLibraryItem,
  onRemoveRecent,
  onEditAnnotation,
  onRecolorAnnotation,
  onRemoveAnnotation,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: request.x, top: request.y, ready: false });

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 8;
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = document.documentElement.clientHeight || window.innerHeight;
    const maxLeft = Math.max(pad, vw - rect.width - pad);
    const maxTop = Math.max(pad, vh - rect.height - pad);
    setPos({
      left: Math.min(Math.max(pad, request.x), maxLeft),
      top: Math.min(Math.max(pad, request.y), maxTop),
      ready: true,
    });
  }, [request]);

  React.useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const items = Array.from(
          menuRef.current?.querySelectorAll<HTMLButtonElement>('.ctx-item:not(:disabled)') ?? []
        );
        if (items.length === 0) return;
        e.preventDefault();
        const activeIdx = items.indexOf(document.activeElement as HTMLButtonElement);
        const nextIdx =
          e.key === 'ArrowDown'
            ? (activeIdx + 1) % items.length
            : (activeIdx - 1 + items.length) % items.length;
        items[nextIdx]?.focus();
      }
    };
    const onDismiss = () => onClose();
    const onScrollDismiss = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) return;
      onClose();
    };

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onDismiss);
    window.addEventListener('scroll', onScrollDismiss, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onDismiss);
      window.removeEventListener('scroll', onScrollDismiss, true);
    };
  }, [onClose]);

  const run = (fn: () => void) => {
    fn();
    onClose();
  };

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label="Varead context menu"
      className="context-menu"
      style={{
        left: `${pos.left}px`,
        top: `${pos.top}px`,
        visibility: pos.ready ? 'visible' : 'hidden',
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {request.targetAnnotation && (
        <>
          <button
            role="menuitem"
            className="ctx-item"
            onClick={() =>
              run(() =>
                onEditAnnotation?.(request.targetAnnotation!, request.x, request.y)
              )
            }
          >
            <span className="ctx-item-left"><Pencil size={14} /> Edit Highlight / Note</span>
          </button>
          <div className="ctx-section-row">
            <span className="ctx-row-label">Recolor</span>
            <div className="swatch-row">
              {COLORS.map((color) => (
                <button
                  key={color}
                  role="menuitem"
                  title={`Recolor to ${HIGHLIGHT_META[color].label}`}
                  aria-label={`Recolor to ${HIGHLIGHT_META[color].label}`}
                  className={`color-swatch ${request.targetAnnotation!.color === color ? 'active' : ''}`}
                  style={{ width: 17, height: 17, background: HIGHLIGHT_META[color].swatch }}
                  onClick={() =>
                    run(() => onRecolorAnnotation?.(request.targetAnnotation!.id, color))
                  }
                />
              ))}
            </div>
          </div>
          <button
            role="menuitem"
            className="ctx-item danger"
            onClick={() => run(() => onRemoveAnnotation?.(request.targetAnnotation!.id))}
          >
            <span className="ctx-item-left"><Trash2 size={14} /> Remove Highlight</span>
          </button>
          <div className="ctx-sep" />
        </>
      )}

      {request.kind === 'selection' && request.selectedText && (
        <>
          <button
            role="menuitem"
            className="ctx-item"
            onClick={() =>
              run(() =>
                onLookupWord(
                  request.selectedText!,
                  request.selectionPage ?? 1,
                  request.contextSentence || request.selectedText!,
                  'dictionary'
                )
              )
            }
          >
            <span className="ctx-item-left"><BookText size={14} /> Define Word</span>
          </button>
          <button
            role="menuitem"
            className="ctx-item"
            onClick={() =>
              run(() =>
                onLookupWord(
                  request.selectedText!,
                  request.selectionPage ?? 1,
                  request.contextSentence || request.selectedText!,
                  'ai'
                )
              )
            }
          >
            <span className="ctx-item-left"><Sparkles size={14} /> Ask AI in Context</span>
          </button>
          <div className="ctx-sep" />
          <button
            role="menuitem"
            className="ctx-item"
            onClick={() => run(() => onCopyText(request.selectedText!))}
          >
            <span className="ctx-item-left"><Copy size={14} /> Copy Text</span>
            <span className="ctx-kbd">Ctrl+C</span>
          </button>
          <div className="ctx-section-row">
            <span className="ctx-row-label">Highlight</span>
            <div className="swatch-row">
              {COLORS.map((color) => (
                <button
                  key={color}
                  role="menuitem"
                  title={`Highlight ${HIGHLIGHT_META[color].label}`}
                  aria-label={`Highlight ${HIGHLIGHT_META[color].label}`}
                  className="color-swatch"
                  style={{ background: HIGHLIGHT_META[color].swatch }}
                  onClick={() =>
                    run(() => onHighlight(request.selectedText!, request.selectionPage ?? 1, color))
                  }
                />
              ))}
            </div>
          </div>
          <button
            role="menuitem"
            className="ctx-item"
            onClick={() => run(() => onAddNote(request.selectedText!, request.selectionPage ?? 1))}
          >
            <span className="ctx-item-left"><StickyNote size={14} /> Add Note</span>
          </button>
          <button
            role="menuitem"
            className="ctx-item"
            onClick={() => run(() => onReadAloud(request.selectedText!))}
          >
            <span className="ctx-item-left"><Volume2 size={14} /> Read Selection Aloud</span>
          </button>
          <div className="ctx-sep" />
        </>
      )}

      {request.kind === 'tab' && request.tabId && (
        <>
          {request.docId && (
            <div className="ctx-section-row">
              <span className="ctx-row-label">Send to Pane</span>
              <div className="desk-switcher">
                {([2, 3, 4] as const).map((p) => (
                  <button
                    key={p}
                    role="menuitem"
                    className="desk-mode-btn"
                    onClick={() => run(() => onOpenInPane(request.docId!, p))}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          )}
          <button
            role="menuitem"
            className="ctx-item"
            onClick={() => run(() => onDuplicateTab(request.tabId!))}
          >
            <span className="ctx-item-left"><Copy size={14} /> Duplicate Tab</span>
          </button>
          <div className="ctx-sep" />
          <button
            role="menuitem"
            className="ctx-item"
            onClick={() => run(() => onCloseTab(request.tabId!))}
          >
            <span className="ctx-item-left"><X size={14} /> Close Tab</span>
            <span className="ctx-kbd">Ctrl+W</span>
          </button>
          <button
            role="menuitem"
            className="ctx-item"
            onClick={() => run(() => onCloseOtherTabs(request.tabId!))}
          >
            <span className="ctx-item-left"><X size={14} /> Close Other Tabs</span>
          </button>
        </>
      )}

      {request.kind === 'library-item' && request.recent && (
        <>
          <button
            role="menuitem"
            className="ctx-item"
            onClick={() => run(() => onOpenLibraryItem(request.recent!.id))}
          >
            <span className="ctx-item-left"><BookOpen size={14} /> Open in Active Pane</span>
          </button>
          <div className="ctx-section-row">
            <span className="ctx-row-label">Open in Desk</span>
            <div className="desk-switcher">
              {([2, 3, 4] as const).map((p) => (
                <button
                  key={p}
                  role="menuitem"
                  className="desk-mode-btn"
                  onClick={() => run(() => onOpenLibraryItem(request.recent!.id, p))}
                >
                  P{p}
                </button>
              ))}
            </div>
          </div>
          {!request.recent.isSample && (
            <>
              <div className="ctx-sep" />
              <button
                role="menuitem"
                className="ctx-item danger"
                onClick={() => run(() => onRemoveRecent(request.recent!.id))}
              >
                <span className="ctx-item-left"><Trash2 size={14} /> Remove from Recent</span>
              </button>
            </>
          )}
        </>
      )}

      {request.kind === 'home' && (
        <>
          <button role="menuitem" className="ctx-item" onClick={() => run(onOpenFile)}>
            <span className="ctx-item-left"><FilePlus2 size={14} /> Open E-Book / File…</span>
            <span className="ctx-kbd">Ctrl+O</span>
          </button>
          <button role="menuitem" className="ctx-item" onClick={() => run(onOpenPalette)}>
            <span className="ctx-item-left"><BookOpen size={14} /> Command Palette</span>
            <span className="ctx-kbd">Ctrl+K</span>
          </button>
          <button role="menuitem" className="ctx-item" onClick={() => run(onOpenAiSettings)}>
            <span className="ctx-item-left"><Sparkles size={14} /> AI Study Assistant</span>
          </button>
          {onOpenVoiceSettings && (
            <button role="menuitem" className="ctx-item" onClick={() => run(onOpenVoiceSettings)}>
              <span className="ctx-item-left"><Volume2 size={14} /> Read Aloud &amp; Voices</span>
            </button>
          )}
          {onPrint && (
            <button role="menuitem" className="ctx-item" onClick={() => run(onPrint)}>
              <span className="ctx-item-left"><Printer size={14} /> Print…</span>
              <span className="ctx-kbd">Ctrl+P</span>
            </button>
          )}
          <button role="menuitem" className="ctx-item" onClick={() => run(onToggleSidebar)}>
            <span className="ctx-item-left"><Columns2 size={14} /> Toggle Sidebar</span>
            <span className="ctx-kbd">Ctrl+B</span>
          </button>
          <div className="ctx-sep" />
          <div className="ctx-row-label" style={{ padding: '2px 10px' }}>Theme</div>
          <div className="theme-pill-row">
            {THEMES.map((t) => (
              <button
                key={t}
                role="menuitem"
                className={`theme-mini-btn ${currentTheme === t ? 'active' : ''}`}
                onClick={() => run(() => onSetTheme(t))}
              >
                <span className="theme-dot" style={{ background: THEME_META[t].page }} />
                {THEME_META[t].label}
              </button>
            ))}
          </div>
        </>
      )}

      {(request.kind === 'canvas' || request.kind === 'selection') && (
        <>
          <button role="menuitem" className="ctx-item" onClick={() => run(onToggleBookmark)}>
            <span className="ctx-item-left">
              <BookmarkPlus size={14} /> {isBookmarked ? 'Remove Bookmark' : 'Bookmark Page'}
            </span>
          </button>
          <button role="menuitem" className="ctx-item" onClick={() => run(onFitWidth)}>
            <span className="ctx-item-left"><Scan size={14} /> Fit to Width</span>
          </button>
          <button role="menuitem" className="ctx-item" onClick={() => run(onFitPage)}>
            <span className="ctx-item-left"><Maximize2 size={14} /> Fit to Page</span>
          </button>
          <button
            role="menuitem"
            className="ctx-item"
            onClick={() =>
              run(() => onSetLayout(currentLayout === 'spread' ? 'single' : 'spread'))
            }
          >
            <span className="ctx-item-left">
              <Columns2 size={14} /> {currentLayout === 'spread' ? 'Book Page View' : 'Two-Page Spread'}
            </span>
          </button>
          <button
            role="menuitem"
            className="ctx-item"
            onClick={() =>
              run(() => onSetLayout(currentLayout === 'continuous' ? 'single' : 'continuous'))
            }
          >
            <span className="ctx-item-left">
              <BookOpen size={14} /> {currentLayout === 'continuous' ? 'Switch to Book Pages' : 'Continuous Scroll'}
            </span>
          </button>
          {onOpenVoiceSettings && (
            <button role="menuitem" className="ctx-item" onClick={() => run(onOpenVoiceSettings)}>
              <span className="ctx-item-left"><Volume2 size={14} /> Read Aloud &amp; Voices</span>
            </button>
          )}
          {onPrint && (
            <button role="menuitem" className="ctx-item" onClick={() => run(onPrint)}>
              <span className="ctx-item-left"><Printer size={14} /> Print…</span>
              <span className="ctx-kbd">Ctrl+P</span>
            </button>
          )}
          <div className="ctx-sep" />
          <button role="menuitem" className="ctx-item" onClick={() => run(onZoomIn)}>
            <span className="ctx-item-left"><ZoomIn size={14} /> Zoom In</span>
            <span className="ctx-kbd">+</span>
          </button>
          <button role="menuitem" className="ctx-item" onClick={() => run(onZoomOut)}>
            <span className="ctx-item-left"><ZoomOut size={14} /> Zoom Out</span>
            <span className="ctx-kbd">-</span>
          </button>
          <button role="menuitem" className="ctx-item" onClick={() => run(onResetZoom)}>
            <span className="ctx-item-left"><RotateCcw size={14} /> Reset Zoom (100%)</span>
            <span className="ctx-kbd">0</span>
          </button>
          {request.docId && (
            <button
              role="menuitem"
              className="ctx-item"
              onClick={() => run(() => onOpenInPane(request.docId!, 2))}
            >
              <span className="ctx-item-left"><SplitSquareHorizontal size={14} /> Open in Pane 2</span>
              <span className="ctx-kbd">Ctrl+\</span>
            </button>
          )}
          <div className="ctx-sep" />
          <div className="ctx-row-label" style={{ padding: '2px 10px' }}>Theme</div>
          <div className="theme-pill-row">
            {THEMES.map((t) => (
              <button
                key={t}
                role="menuitem"
                className={`theme-mini-btn ${currentTheme === t ? 'active' : ''}`}
                onClick={() => run(() => onSetTheme(t))}
              >
                <span className="theme-dot" style={{ background: THEME_META[t].page }} />
                {THEME_META[t].label}
              </button>
            ))}
          </div>
          <div className="ctx-sep" />
          <button role="menuitem" className="ctx-item" onClick={() => run(onToggleZen)}>
            <span className="ctx-item-left">
              {isZen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              {isZen ? 'Exit Zen Mode' : 'Zen Reading Mode'}
            </span>
            <span className="ctx-kbd">Z</span>
          </button>
          <button role="menuitem" className="ctx-item" onClick={() => run(onOpenFile)}>
            <span className="ctx-item-left"><FilePlus2 size={14} /> Open E-Book / File…</span>
            <span className="ctx-kbd">Ctrl+O</span>
          </button>
        </>
      )}
    </div>
  );
};
