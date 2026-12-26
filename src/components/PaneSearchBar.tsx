import React from 'react';
import { BookText, ChevronDown, ChevronUp, X } from 'lucide-react';
import type { SearchMatch } from '../types/reader';

interface PaneSearchBarProps {
  inputRef: React.RefObject<HTMLInputElement | null>;
  searchQuery: string;
  searchMatches: SearchMatch[];
  activeMatchIdx: number;
  searchListOpen: boolean;
  pdfIndexingLabel?: string | null;
  onChangeQuery: (q: string) => void;
  onToggleList: () => void;
  onJumpToMatch: (idx: number) => void;
  onClose: () => void;
}

export const PaneSearchBar: React.FC<PaneSearchBarProps> = ({
  inputRef,
  searchQuery,
  searchMatches,
  activeMatchIdx,
  searchListOpen,
  pdfIndexingLabel,
  onChangeQuery,
  onToggleList,
  onJumpToMatch,
  onClose,
}) => (
  <div className="pane-search-wrap" role="search">
    <div className="pane-search-bar">
      <input
        ref={inputRef}
        className="pane-search-input"
        placeholder="Find in document..."
        value={searchQuery}
        onChange={(e) => onChangeQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            if (searchListOpen && searchMatches.length > 0) onToggleList();
            else onClose();
          } else if (e.key === 'Enter') {
            onJumpToMatch(e.shiftKey ? activeMatchIdx - 1 : activeMatchIdx + 1);
          }
        }}
      />
      <span className="search-count">
        {searchMatches.length > 0 ? `${activeMatchIdx + 1}/${searchMatches.length}` : '0/0'}
      </span>
      {pdfIndexingLabel && (
        <span
          className="search-count"
          style={{ color: 'var(--accent)', fontSize: 10 }}
          title="Indexing remaining PDF pages in the background for full-book search"
        >
          {pdfIndexingLabel}
        </span>
      )}
      {searchMatches.length > 0 && (
        <button
          className={`tool-btn tool-btn-icon ${searchListOpen ? 'active' : ''}`}
          style={{ height: 24, width: 24 }}
          onClick={onToggleList}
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
        onClick={() => onJumpToMatch(activeMatchIdx - 1)}
        aria-label="Previous match"
      >
        <ChevronUp size={13} />
      </button>
      <button
        className="tool-btn tool-btn-icon"
        style={{ height: 24, width: 24 }}
        disabled={searchMatches.length === 0}
        onClick={() => onJumpToMatch(activeMatchIdx + 1)}
        aria-label="Next match"
      >
        <ChevronDown size={13} />
      </button>
      <button
        className="tool-btn tool-btn-icon"
        style={{ height: 24, width: 24 }}
        onClick={onClose}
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
            onClick={() => onJumpToMatch(idx)}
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
);
