import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  FilePlus2,
  FileUp,
  Highlighter,
  LayoutGrid,
  MousePointerClick,
  Palette,
  Sparkles,
  SquareTerminal,
  X,
} from 'lucide-react';
import type { RecentDocumentRecord } from '../types/reader';
import { VareadLogo } from './VareadLogo';

interface HomeGuideProps {
  recents: RecentDocumentRecord[];
  missingPaths: Set<string>;
  onOpenFile: () => void;
  onOpenPalette: () => void;
  onOpenRecent: (record: RecentDocumentRecord) => void;
  onRemoveRecent: (id: string) => void;
  onRecentContextMenu: (e: React.MouseEvent, record: RecentDocumentRecord) => void;
  onHomeContextMenu: (e: React.MouseEvent) => void;
  onDropFile: (file: File) => void;
}

const FEATURES = [
  {
    icon: BookOpen,
    title: 'Universal Formats (16+)',
    body: 'E-Books: EPUB, MOBI, AZW, AZW3, KF8, PRC, FB2, FB2.ZIP. Fixed: PDF, XPS, OXPS. Comics: CBZ, CBT, CBR*. Docs: DOCX, RTF, HTML/XHTML, MD, TXT.',
  },
  {
    icon: LayoutGrid,
    title: '1–4 Pane Reading Desk',
    body: 'Switch between focused 1-pane, resizable 2-pane split, 3-pane desk, or 2×2 quad grid using the 1 2 3 4 buttons or right-click Send to Pane.',
  },
  {
    icon: Palette,
    title: 'Book Pages, Spread & Themes',
    body: 'True book page-by-page reading, 2-page spread with Cover Page Alone, 3D Book Flip, interactive drag-to-flip, and subtle natural page-turn sound. Paper, Sepia, Slate, and OLED sync chrome and pages with neutral Paper Texture & Reading Ruler.',
  },
  {
    icon: Sparkles,
    title: 'Dictionary, CEFR & AI in Context',
    body: 'Turn on Vocabulary Highlighting (CEFR B1+–C2) in Study & Look. Click any highlighted word or double-click any word for IPA, audio, offline definitions, AI hints, and Anki TSV export.',
  },
  {
    icon: Highlighter,
    title: 'Highlights, Search & Offline Voices',
    body: 'Select text for 4-color highlights, notes, and Markdown export. Search with Ctrl+F, switch between LTR, Vertical, and RTL layouts, and listen offline with instant System, fast Piper, or studio Kokoro voices.',
  },
  {
    icon: MousePointerClick,
    title: 'Context Menu & Zen Mode',
    body: 'Right-click anywhere for a viewport-clamped menu covering bookmarks, zoom, fit, spread, themes, split panes, and Word Lookup. Press Z or F11 for Zen Mode.',
  },
];

const SHORTCUTS: Array<[string, string]> = [
  ['Ctrl + O', 'Open e-book or document'],
  ['Ctrl + K', 'Open Command Palette'],
  ['Ctrl + F', 'Search inside active document'],
  ['Ctrl + G', 'Jump directly to page number'],
  ['Ctrl + B', 'Toggle Library / TOC / Notes / Vocab sidebar'],
  ['Ctrl + \\', 'Toggle 2-pane Split Desk'],
  ['Ctrl + Tab', 'Cycle open tabs forward (Shift reverses)'],
  ['Ctrl + Wheel', 'Smooth zoom in / out'],
  ['Alt + ← / →', 'Jump back / forward in reading history'],
  ['Space', 'Play / Pause Read Aloud, or turn page'],
  ['PageUp / Down', 'Previous / next page (single or spread)'],
  ['Ctrl + W', 'Close active tab'],
  ['Z / F11', 'Enter or exit distraction-free Zen Mode'],
  ['← / →', 'Turn 1 book page (configurable in Study & Look)'],
  ['Shift + ← / →', 'Jump to previous or next chapter'],
  ['+ / - / 0', 'Zoom in, zoom out, or reset fit'],
  ['Right-Click', 'Open context menu (canvas, tab, library, text)'],
  ['Double-Click', 'Define word & open AI-in-Context card'],
  ['Esc', 'Dismiss menu, word card, popover, or Zen Mode'],
];

export const HomeGuide: React.FC<HomeGuideProps> = ({
  recents,
  missingPaths,
  onOpenFile,
  onOpenPalette,
  onOpenRecent,
  onRemoveRecent,
  onRecentContextMenu,
  onHomeContextMenu,
  onDropFile,
}) => {
  const [dragging, setDragging] = useState(false);
  const [guideOpen, setGuideOpen] = useState(() => recents.length === 0);
  const userToggledGuideRef = useRef(false);

  // Collapse automatically when persisted recents hydrate after initial empty mount
  useEffect(() => {
    if (userToggledGuideRef.current) return;
    setGuideOpen(recents.length === 0);
  }, [recents.length]);

  const handleDragOver = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      if (!dragging) setDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget === e.target) setDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) onDropFile(file);
  };

  const hasRecents = recents.length > 0;

  return (
    <div
      className={`home-guide ${dragging ? 'is-dragging' : ''}`}
      onContextMenu={onHomeContextMenu}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="home-guide-inner">
        {/* Calm Start Hero */}
        <section className={`home-hero ${hasRecents ? 'is-compact' : ''}`}>
          <VareadLogo size={hasRecents ? 42 : 54} />
          <h1 className="home-title">Varead</h1>
          <p className="home-sub">
            {hasRecents
              ? 'Pick up where you left off, or drop another file anywhere to open.'
              : 'Calm, local-first document and e-book reader. Drop a file anywhere on this window or open one below to begin.'}
          </p>
          <div className="home-actions">
            <button className="tool-btn primary" onClick={onOpenFile}>
              <FilePlus2 size={14} /> Open File
            </button>
            <button className="tool-btn" onClick={onOpenPalette}>
              <SquareTerminal size={14} /> Command Palette
            </button>
          </div>
          {!hasRecents && (
            <div className="home-drop-hint">
              <FileUp size={13} />
              <span>
                Drag &amp; drop PDF, EPUB, MOBI, AZW3, KF8, FB2, DOCX, RTF, HTML, XPS, CBZ/CBT, MD, or TXT
              </span>
            </div>
          )}
        </section>

        {/* Recent Documents front and center when user has opened files */}
        {hasRecents && (
          <section className="home-section">
            <h2 className="home-section-title">Recent Documents</h2>
            <div className="home-grid home-grid-recents">
              {recents.slice(0, 6).map((rec) => {
                const shownCur = rec.lastBookPage ?? rec.lastPage;
                const shownTotal = rec.totalBookPages ?? rec.totalPages;
                const pct =
                  shownTotal > 0 ? Math.min(100, Math.round((shownCur / shownTotal) * 100)) : 0;
                const isMissing = Boolean(rec.path && missingPaths.has(rec.path));
                return (
                  <div key={rec.id} className="recent-card-wrap">
                    <button
                      type="button"
                      className={`library-card ${isMissing ? 'is-missing' : ''}`}
                      style={{ width: '100%' }}
                      onClick={() => onOpenRecent(rec)}
                      onContextMenu={(e) => onRecentContextMenu(e, rec)}
                      title={isMissing ? 'File moved or deleted from disk' : `${rec.title} — ${rec.fileName}`}
                    >
                      <div className="library-card-top" style={{ paddingRight: 18 }}>
                        <span className={`tab-format-dot fmt-${rec.format}`}>{rec.format}</span>
                        <span className="library-card-title">{rec.title}</span>
                        {isMissing && <span className="missing-badge">Missing</span>}
                      </div>
                      <div className="library-card-meta">
                        <span>{rec.fileName}</span>
                        <span>
                          {shownCur}/{shownTotal} ({pct}%)
                        </span>
                      </div>
                      <div className="progress-track">
                        <div className="progress-fill" style={{ width: `${pct}%` }} />
                      </div>
                    </button>
                    <button
                      type="button"
                      className="recent-remove-btn"
                      aria-label={`Remove ${rec.title} from recent`}
                      title="Remove from Recent"
                      onClick={() => onRemoveRecent(rec.id)}
                    >
                      <X size={12} />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Collapsible Quick Guide & Shortcuts */}
        <section className="home-section">
          <button
            type="button"
            className="home-guide-toggle"
            aria-expanded={guideOpen}
            onClick={() => {
              userToggledGuideRef.current = true;
              setGuideOpen((v) => !v);
            }}
            data-varead-home-guide-toggle="true"
          >
            {guideOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            <span>Quick Guide &amp; Shortcuts</span>
          </button>

          {guideOpen && (
            <div className="home-guide-details">
              <div className="home-grid">
                {FEATURES.map(({ icon: Icon, title, body }) => (
                  <div key={title} className="home-card">
                    <div className="home-card-head">
                      <Icon size={15} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                      <strong>{title}</strong>
                    </div>
                    <p>{body}</p>
                  </div>
                ))}
              </div>
              <p className="home-footnote">
                *DRM-free e-books only. ZIP-packed .cbr archives open directly; RAR-compressed .cbr files prompt conversion to .cbz or .cbt.
              </p>

              <h2 className="home-section-title" style={{ marginTop: 10 }}>
                Keyboard Shortcuts &amp; Quick Controls
              </h2>
              <div className="home-shortcuts-grid">
                {SHORTCUTS.map(([keys, desc]) => (
                  <div key={keys} className="home-shortcut-row">
                    <kbd className="home-kbd">{keys}</kbd>
                    <span>{desc}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
