import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  BookText,
  ChevronDown,
  ChevronRight,
  FilePlus2,
  Highlighter,
  LayoutGrid,
  SlidersHorizontal,
  Volume2,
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
    title: 'Wide Format Support',
    body: 'Opens DRM-free EPUB, PDF, MOBI, AZW3, FB2, XPS, CBZ/CBT comics, DOCX, RTF, HTML, Markdown, and plain text.',
  },
  {
    icon: LayoutGrid,
    title: 'Split Reading Desk',
    body: 'Read up to 4 books at once side-by-side or stacked top-to-bottom. Swap panes directly without duplicating tabs.',
  },
  {
    icon: SlidersHorizontal,
    title: 'Book Spread & Themes',
    body: 'Single page or two-page spread with subtle page-turn animation, sound, and four themes: Paper, Sepia, Slate, and OLED.',
  },
  {
    icon: BookText,
    title: 'Word Lookup & Vocabulary',
    body: 'Double-click any word for definitions, pronunciation, optional AI explanations, and Anki flashcard export.',
  },
  {
    icon: Highlighter,
    title: 'Notes, Search & Print',
    body: 'Highlight in four colors, attach margin notes, export to Markdown, search across a book, or print clean chapters.',
  },
  {
    icon: Volume2,
    title: 'Offline Read Aloud',
    body: 'Listen with your system voice or downloadable offline neural voices with sentence-by-sentence follow-along.',
  },
];

const SHORTCUTS: Array<[string, string]> = [
  ['Ctrl + O', 'Open file'],
  ['Ctrl + K', 'Command palette'],
  ['Ctrl + F', 'Find in document'],
  ['Ctrl + G', 'Go to page'],
  ['Ctrl + P', 'Print page / chapter'],
  ['Ctrl + B', 'Toggle sidebar'],
  ['Ctrl + \\', 'Toggle split desk'],
  ['Ctrl + Tab', 'Next / previous tab'],
  ['Ctrl + W', 'Close active tab'],
  ['← / →', 'Turn one page'],
  ['Shift + ← / →', 'Previous / next chapter'],
  ['Alt + ← / →', 'Back / forward history'],
  ['+ / - / 0', 'Zoom in, out, or reset'],
  ['Space', 'Play / pause or next page'],
  ['Z / F11', 'Toggle Zen mode'],
  ['Right-Click', 'Context menu'],
  ['Double-Click', 'Define word'],
  ['Esc', 'Close menu or Zen mode'],
];

export const HomeGuide: React.FC<HomeGuideProps> = ({
  recents,
  missingPaths,
  onOpenFile,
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
        {/* Quiet Start Hero */}
        <section className={`home-hero ${hasRecents ? 'is-compact' : ''}`}>
          <VareadLogo size={hasRecents ? 42 : 52} />
          <h1 className="home-title">Varead</h1>
          <p className="home-sub">
            {hasRecents
              ? 'Continue reading below, or drop a file anywhere to open it.'
              : 'Drop any book or document onto this window to start reading. Your files stay on your device.'}
          </p>
          <div className="home-actions">
            <button className="tool-btn primary" onClick={onOpenFile}>
              <FilePlus2 size={14} /> Open File
            </button>
          </div>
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

              <h2 className="home-section-title" style={{ marginTop: 14 }}>
                Keyboard Shortcuts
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
