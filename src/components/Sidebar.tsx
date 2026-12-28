import React, { useMemo, useState } from 'react';
import {
  Bookmark as BookmarkIcon,
  BookOpen,
  Check,
  Download,
  FileUp,
  GraduationCap,
  List,
  MessageSquareText,
  Pencil,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { tocItemBookPage } from '../data/virtualPages';
import {
  Annotation,
  Bookmark,
  CEFR_BADGE_META,
  HIGHLIGHT_META,
  HighlightColor,
  ReaderDocument,
  RecentDocumentRecord,
  SidebarTab,
  VirtualBookPageMap,
  VocabEntry,
} from '../types/reader';

interface SidebarProps {
  open: boolean;
  activeTab: SidebarTab;
  activeDoc: ReaderDocument | null;
  bookPageMap?: VirtualBookPageMap;
  currentPage: number;
  activeAnchor?: string;
  recents: RecentDocumentRecord[];
  bookmarks: Bookmark[];
  annotations: Annotation[];
  vocabulary: VocabEntry[];
  missingPaths: Set<string>;
  onChangeTab: (tab: SidebarTab) => void;
  onCloseMobile: () => void;
  onOpenFile: () => void;
  onOpenRecent: (record: RecentDocumentRecord) => void;
  onRemoveRecent?: (id: string) => void;
  onRecentContextMenu: (e: React.MouseEvent, record: RecentDocumentRecord) => void;
  onJumpToToc: (page: number, anchor?: string) => void;
  onJumpToDocPage: (docId: string, page: number, bookPage?: number, scrollRatio?: number) => void;
  onRemoveBookmark: (id: string) => void;
  onUpdateAnnotation: (id: string, patch: { note?: string; color?: HighlightColor }) => void;
  onDeleteAnnotation: (id: string) => void;
  onDeleteVocab: (id: string) => void;
  onExportNotes: () => void;
  onExportVocabAnki: () => void;
}

const COLOR_FILTERS: Array<HighlightColor | 'all'> = ['all', 'amber', 'sage', 'sky', 'rose'];

export const Sidebar: React.FC<SidebarProps> = ({
  open,
  activeTab,
  activeDoc,
  bookPageMap,
  currentPage,
  activeAnchor,
  recents,
  bookmarks,
  annotations,
  vocabulary,
  missingPaths,
  onChangeTab,
  onCloseMobile,
  onOpenFile,
  onOpenRecent,
  onRemoveRecent,
  onRecentContextMenu,
  onJumpToToc,
  onJumpToDocPage,
  onRemoveBookmark,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onDeleteVocab,
  onExportNotes,
  onExportVocabAnki,
}) => {
  const [colorFilter, setColorFilter] = useState<HighlightColor | 'all'>('all');
  const [scopeFilter, setScopeFilter] = useState<'this' | 'all'>('this');
  const [libraryQuery, setLibraryQuery] = useState('');
  const [tocQuery, setTocQuery] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [colorDraft, setColorDraft] = useState<HighlightColor>('amber');

  const effectiveScope: 'this' | 'all' = activeDoc ? scopeFilter : 'all';

  const sortedRecents = useMemo(() => {
    const base = [...recents].sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
    const q = libraryQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.fileName.toLowerCase().includes(q) ||
        r.format.toLowerCase().includes(q)
    );
  }, [recents, libraryQuery]);

  const filteredToc = useMemo(() => {
    const items = activeDoc?.toc ?? [];
    const q = tocQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => item.label.toLowerCase().includes(q));
  }, [activeDoc?.toc, tocQuery]);

  const scopedBookmarks = useMemo(
    () =>
      effectiveScope === 'this' && activeDoc
        ? bookmarks.filter((b) => b.docId === activeDoc.id)
        : bookmarks,
    [bookmarks, effectiveScope, activeDoc]
  );

  const thisDocBookmarksCount = useMemo(
    () => (activeDoc ? bookmarks.filter((b) => b.docId === activeDoc.id).length : 0),
    [bookmarks, activeDoc]
  );

  const scopedNotes = useMemo(
    () =>
      effectiveScope === 'this' && activeDoc
        ? annotations.filter((a) => a.docId === activeDoc.id)
        : annotations,
    [annotations, effectiveScope, activeDoc]
  );

  const thisDocNotesCount = useMemo(
    () => (activeDoc ? annotations.filter((a) => a.docId === activeDoc.id).length : 0),
    [annotations, activeDoc]
  );

  const filteredNotes = useMemo(() => {
    return scopedNotes
      .filter((a) => (colorFilter === 'all' ? true : a.color === colorFilter))
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [scopedNotes, colorFilter]);

  const sortedVocab = useMemo(() => {
    const scoped =
      effectiveScope === 'this' && activeDoc
        ? vocabulary.filter((v) => v.docId === activeDoc.id)
        : vocabulary;
    return [...scoped].sort((a, b) => b.createdAt - a.createdAt);
  }, [vocabulary, effectiveScope, activeDoc]);

  const thisDocVocabCount = useMemo(
    () => (activeDoc ? vocabulary.filter((v) => v.docId === activeDoc.id).length : 0),
    [vocabulary, activeDoc]
  );

  if (!open) return null;

  const speakWord = (w: string) => {
    if (!('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(w);
    u.rate = 0.92;
    if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
      window.speechSynthesis.cancel();
      window.setTimeout(() => window.speechSynthesis.speak(u), 30);
    } else {
      window.speechSynthesis.speak(u);
    }
  };

  return (
    <>
      <div className="sidebar-backdrop" onClick={onCloseMobile} aria-hidden="true" />
      <aside className="sidebar" aria-label="Reader sidebar">
        <div className="sidebar-tabs" role="tablist">
          <button
            role="tab"
            aria-selected={activeTab === 'library'}
            className={`sidebar-tab-btn ${activeTab === 'library' ? 'active' : ''}`}
            onClick={() => onChangeTab('library')}
          >
            <BookOpen size={14} />
            Library
          </button>
          <button
            role="tab"
            aria-selected={activeTab === 'toc'}
            className={`sidebar-tab-btn ${activeTab === 'toc' ? 'active' : ''}`}
            onClick={() => onChangeTab('toc')}
          >
            <List size={14} />
            TOC
          </button>
          <button
            role="tab"
            aria-selected={activeTab === 'bookmarks'}
            className={`sidebar-tab-btn ${activeTab === 'bookmarks' ? 'active' : ''}`}
            onClick={() => onChangeTab('bookmarks')}
            title="Bookmarks"
          >
            <BookmarkIcon size={14} />
            Marks
          </button>
          <button
            role="tab"
            aria-selected={activeTab === 'notes'}
            className={`sidebar-tab-btn ${activeTab === 'notes' ? 'active' : ''}`}
            onClick={() => onChangeTab('notes')}
          >
            <MessageSquareText size={14} />
            Notes
          </button>
          <button
            role="tab"
            aria-selected={activeTab === 'vocab'}
            className={`sidebar-tab-btn ${activeTab === 'vocab' ? 'active' : ''}`}
            onClick={() => onChangeTab('vocab')}
          >
            <GraduationCap size={14} />
            Vocab
          </button>
        </div>

        <div className="sidebar-scroll">
          {activeTab === 'library' && (
            <>
              {activeDoc || recents.length > 0 ? (
                <button
                  type="button"
                  className="tool-btn"
                  style={{ width: '100%', justifyContent: 'center', marginBottom: 10 }}
                  onClick={onOpenFile}
                >
                  <FileUp size={14} style={{ color: 'var(--accent)' }} />
                  <span>Open File…</span>
                </button>
              ) : (
                <button className="dropzone-card" onClick={onOpenFile}>
                  <FileUp size={18} style={{ color: 'var(--accent)' }} />
                  <span className="dropzone-title">Open or Drop Any E-Book</span>
                  <span className="dropzone-sub">
                    PDF, EPUB, MOBI, AZW3, FB2, DOCX, RTF, HTML, XPS, CBZ/CBT, MD, TXT
                  </span>
                </button>
              )}

              <div className="sidebar-section-label">
                <span>Library &amp; Recents</span>
                <span>{recents.length}</span>
              </div>

              {recents.length > 3 && (
                <input
                  type="search"
                  className="pane-search-input sidebar-filter-input"
                  placeholder="Filter library…"
                  aria-label="Filter library"
                  value={libraryQuery}
                  onChange={(e) => setLibraryQuery(e.target.value)}
                />
              )}

              {sortedRecents.map((rec) => {
                const shownCur = rec.lastBookPage ?? rec.lastPage;
                const shownTotal = rec.totalBookPages ?? rec.totalPages;
                const pct =
                  shownTotal > 0 ? Math.min(100, Math.round((shownCur / shownTotal) * 100)) : 0;
                const isMissing = Boolean(rec.path && missingPaths.has(rec.path));
                return (
                  <div key={rec.id} className="recent-card-wrap">
                    <button
                      type="button"
                      className={`library-card ${activeDoc?.id === rec.id ? 'active' : ''} ${isMissing ? 'is-missing' : ''}`}
                      style={{ width: '100%' }}
                      onClick={() => onOpenRecent(rec)}
                      onContextMenu={(e) => onRecentContextMenu(e, rec)}
                      title={isMissing ? 'File moved or deleted from disk' : rec.fileName}
                    >
                      <div className="library-card-top" style={{ paddingRight: onRemoveRecent ? 18 : 0 }}>
                        <span className={`tab-format-dot fmt-${rec.format}`}>{rec.format}</span>
                        <span className="library-card-title">{rec.title}</span>
                        {isMissing && <span className="missing-badge">Missing</span>}
                      </div>
                      <div className="library-card-meta">
                        <span>{rec.isSample ? 'Built-in sample' : rec.fileName}</span>
                        <span>
                          {shownCur}/{shownTotal} ({pct}%)
                        </span>
                      </div>
                      <div className="progress-track">
                        <div className="progress-fill" style={{ width: `${pct}%` }} />
                      </div>
                    </button>
                    {onRemoveRecent && (
                      <button
                        type="button"
                        className="recent-remove-btn"
                        aria-label={`Remove ${rec.title} from recent`}
                        title="Remove from Recent"
                        onClick={() => onRemoveRecent(rec.id)}
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                );
              })}
            </>
          )}

          {activeTab === 'toc' && (
            <>
              <div className="sidebar-section-label">
                <span>Table of Contents</span>
                <span>{activeDoc?.toc.length ?? 0}</span>
              </div>
              {(activeDoc?.toc.length ?? 0) > 6 && (
                <input
                  type="search"
                  className="pane-search-input sidebar-filter-input"
                  placeholder="Filter chapters…"
                  aria-label="Filter chapters"
                  value={tocQuery}
                  onChange={(e) => setTocQuery(e.target.value)}
                />
              )}
              {activeDoc && filteredToc.length > 0 ? (
                filteredToc.map((item) => {
                  const isActive =
                    item.page === currentPage && (!item.anchor || item.anchor === activeAnchor);
                  return (
                    <button
                      key={item.id}
                      className={`toc-item ${isActive ? 'active' : ''}`}
                      style={{ paddingLeft: `${8 + item.level * 14}px` }}
                      onClick={() => onJumpToToc(item.page, item.anchor)}
                      title={item.label}
                    >
                      <span className="toc-label">{item.label}</span>
                      <span className="toc-page">
                        {(() => {
                          const tocPageMap = bookPageMap ?? activeDoc.bookPageMap;
                          return tocPageMap
                            ? tocItemBookPage(tocPageMap, item.page, item.anchor)
                            : item.page;
                        })()}
                      </span>
                    </button>
                  );
                })
              ) : (
                <div className="empty-state">
                  <span>No table of contents found for this document.</span>
                </div>
              )}
            </>
          )}

          {activeTab === 'bookmarks' && (
            <>
              <div className="sidebar-section-label">
                <span>Saved Bookmarks</span>
                <span>{scopedBookmarks.length}</span>
              </div>
              {activeDoc && (
                <div className="sidebar-scope-row" role="group" aria-label="Bookmark scope">
                  <button
                    type="button"
                    className={`filter-chip ${effectiveScope === 'this' ? 'active' : ''}`}
                    onClick={() => setScopeFilter('this')}
                  >
                    This Book ({thisDocBookmarksCount})
                  </button>
                  <button
                    type="button"
                    className={`filter-chip ${effectiveScope === 'all' ? 'active' : ''}`}
                    onClick={() => setScopeFilter('all')}
                  >
                    All ({bookmarks.length})
                  </button>
                </div>
              )}
              {scopedBookmarks.length > 0 ? (
                scopedBookmarks.map((bm) => (
                  <div key={bm.id} className="library-card" style={{ gap: 5 }}>
                    <button
                      style={{
                        border: 'none',
                        background: 'transparent',
                        padding: 0,
                        textAlign: 'left',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 2,
                      }}
                      onClick={() => onJumpToDocPage(bm.docId, bm.page, bm.bookPage, bm.scrollRatio)}
                    >
                      <span className="library-card-title">{bm.label}</span>
                      <span className="library-card-meta">
                        <span>{bm.docTitle}</span>
                        <span>p. {bm.bookPage ?? bm.page}</span>
                      </span>
                    </button>
                    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                      <button
                        className="tool-btn tool-btn-icon"
                        style={{ height: 22, width: 22 }}
                        onClick={() => onRemoveBookmark(bm.id)}
                        title="Remove bookmark"
                        aria-label="Remove bookmark"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                ))
              ) : (
                <div className="empty-state">
                  <BookmarkIcon size={18} />
                  <span>Click the bookmark icon or right-click a page to save your spot.</span>
                </div>
              )}
            </>
          )}

          {activeTab === 'notes' && (
            <>
              <div className="sidebar-section-label">
                <span>Highlights &amp; Notes</span>
                <button
                  className="tool-btn"
                  style={{ height: 22, fontSize: 11, padding: '0 6px' }}
                  disabled={annotations.length === 0}
                  onClick={onExportNotes}
                  title="Export all notes as Markdown"
                >
                  <Download size={12} />
                  Export MD
                </button>
              </div>

              {activeDoc && (
                <div className="sidebar-scope-row" role="group" aria-label="Notes scope">
                  <button
                    type="button"
                    className={`filter-chip ${effectiveScope === 'this' ? 'active' : ''}`}
                    onClick={() => setScopeFilter('this')}
                  >
                    This Book ({thisDocNotesCount})
                  </button>
                  <button
                    type="button"
                    className={`filter-chip ${effectiveScope === 'all' ? 'active' : ''}`}
                    onClick={() => setScopeFilter('all')}
                  >
                    All ({annotations.length})
                  </button>
                </div>
              )}

              <div className="chip-row">
                {COLOR_FILTERS.map((cf) => (
                  <button
                    key={cf}
                    className={`filter-chip ${colorFilter === cf ? 'active' : ''}`}
                    onClick={() => setColorFilter(cf)}
                  >
                    {cf !== 'all' && (
                      <span
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: '50%',
                          background: HIGHLIGHT_META[cf].swatch,
                        }}
                      />
                    )}
                    {cf === 'all' ? 'All' : HIGHLIGHT_META[cf].label}
                  </button>
                ))}
              </div>

              {filteredNotes.length > 0 ? (
                filteredNotes.map((ann) => {
                  const isEditing = editingNoteId === ann.id;
                  return (
                    <div key={ann.id} className={`note-card color-${isEditing ? colorDraft : ann.color}`}>
                      <button
                        style={{
                          border: 'none',
                          background: 'transparent',
                          padding: 0,
                          textAlign: 'left',
                        }}
                        onClick={() => onJumpToDocPage(ann.docId, ann.page)}
                      >
                        <div className="note-quote">“{ann.quote}”</div>
                      </button>

                      {isEditing ? (
                        <div className="note-edit-form">
                          <div className="swatch-row" role="group" aria-label="Highlight color">
                            {(['amber', 'sage', 'sky', 'rose'] as HighlightColor[]).map((c) => (
                              <button
                                key={c}
                                type="button"
                                className={`color-swatch ${colorDraft === c ? 'active' : ''}`}
                                style={{ width: 16, height: 16, background: HIGHLIGHT_META[c].swatch }}
                                title={HIGHLIGHT_META[c].label}
                                aria-label={`Set color ${HIGHLIGHT_META[c].label}`}
                                onClick={() => setColorDraft(c)}
                              />
                            ))}
                          </div>
                          <textarea
                            className="highlight-popover-note"
                            style={{ minHeight: 54 }}
                            placeholder="Write a note…"
                            value={noteDraft}
                            onChange={(e) => setNoteDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                                e.preventDefault();
                                onUpdateAnnotation(ann.id, {
                                  note: noteDraft.trim(),
                                  color: colorDraft,
                                });
                                setEditingNoteId(null);
                              } else if (e.key === 'Escape') {
                                setEditingNoteId(null);
                              }
                            }}
                          />
                          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 4 }}>
                            <button
                              type="button"
                              className="tool-btn"
                              style={{ height: 24, fontSize: 11, padding: '0 7px' }}
                              onClick={() => setEditingNoteId(null)}
                            >
                              <X size={11} /> Cancel
                            </button>
                            <button
                              type="button"
                              className="tool-btn primary"
                              style={{ height: 24, fontSize: 11, padding: '0 8px' }}
                              onClick={() => {
                                onUpdateAnnotation(ann.id, {
                                  note: noteDraft.trim(),
                                  color: colorDraft,
                                });
                                setEditingNoteId(null);
                              }}
                            >
                              <Check size={11} /> Save
                            </button>
                          </div>
                        </div>
                      ) : (
                        ann.note && <div className="note-text">{ann.note}</div>
                      )}

                      <div className="note-footer">
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {ann.docTitle} · p.{ann.page}
                        </span>
                        <div className="note-actions">
                          <button
                            className="tool-btn tool-btn-icon"
                            style={{ height: 22, width: 22 }}
                            onClick={() => {
                              if (isEditing) {
                                setEditingNoteId(null);
                              } else {
                                setEditingNoteId(ann.id);
                                setNoteDraft(ann.note);
                                setColorDraft(ann.color);
                              }
                            }}
                            title="Edit note or color"
                            aria-label="Edit annotation"
                          >
                            <Pencil size={12} />
                          </button>
                          <button
                            className="tool-btn tool-btn-icon"
                            style={{ height: 22, width: 22 }}
                            onClick={() => onDeleteAnnotation(ann.id)}
                            title="Delete annotation"
                            aria-label="Delete annotation"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="empty-state">
                  <MessageSquareText size={18} />
                  <span>Select any text to highlight or attach a note.</span>
                </div>
              )}
            </>
          )}

          {activeTab === 'vocab' && (
            <>
              <div className="sidebar-section-label">
                <span>Vocabulary Deck ({sortedVocab.length})</span>
                <button
                  className="tool-btn"
                  style={{ height: 22, fontSize: 11, padding: '0 6px' }}
                  disabled={vocabulary.length === 0}
                  onClick={onExportVocabAnki}
                  title="Export vocabulary cards as Anki TSV"
                >
                  <Download size={12} />
                  Anki TSV
                </button>
              </div>
              {activeDoc && (
                <div className="sidebar-scope-row" role="group" aria-label="Vocabulary scope">
                  <button
                    type="button"
                    className={`filter-chip ${effectiveScope === 'this' ? 'active' : ''}`}
                    onClick={() => setScopeFilter('this')}
                  >
                    This Book ({thisDocVocabCount})
                  </button>
                  <button
                    type="button"
                    className={`filter-chip ${effectiveScope === 'all' ? 'active' : ''}`}
                    onClick={() => setScopeFilter('all')}
                  >
                    All ({vocabulary.length})
                  </button>
                </div>
              )}
              {sortedVocab.length > 0 ? (
                sortedVocab.map((entry) => {
                  const badge = CEFR_BADGE_META[entry.cefr] ?? CEFR_BADGE_META.B2;
                  return (
                    <div key={entry.id} className="vocab-card">
                      <div className="word-card-title-row">
                        <button
                          style={{
                            border: 'none',
                            background: 'transparent',
                            padding: 0,
                            fontWeight: 700,
                            fontSize: 13,
                            color: 'var(--fg-primary)',
                            textAlign: 'left',
                          }}
                          onClick={() => onJumpToDocPage(entry.docId, entry.page)}
                        >
                          {entry.word}
                        </button>
                        <span className="cefr-badge" style={{ background: badge.bg, color: badge.fg }}>
                          {badge.label}
                        </span>
                        <button
                          className="tool-btn tool-btn-icon"
                          style={{ height: 22, width: 22, marginLeft: 'auto' }}
                          onClick={() => speakWord(entry.word)}
                          title="Pronounce"
                          aria-label={`Pronounce ${entry.word}`}
                        >
                          <Volume2 size={12} />
                        </button>
                        <button
                          className="tool-btn tool-btn-icon"
                          style={{ height: 22, width: 22 }}
                          onClick={() => onDeleteVocab(entry.id)}
                          title="Delete word"
                          aria-label={`Delete ${entry.word}`}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                      <div className="word-meta-row">
                        <span className="word-pos">{entry.pos}</span>
                        <span className="word-ipa">{entry.ipa}</span>
                      </div>
                      <div className="note-quote" style={{ fontSize: 11.5, color: 'var(--fg-secondary)' }}>
                        {entry.definition}
                      </div>
                      <div className="note-footer">
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {entry.docTitle} · p.{entry.page}
                        </span>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="empty-state">
                  <GraduationCap size={20} />
                  <span>Click any CEFR-shaded word or double-click a word inside a book to save vocabulary cards.</span>
                </div>
              )}
            </>
          )}
        </div>
      </aside>
    </>
  );
};
