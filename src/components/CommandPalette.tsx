import React, { useEffect, useMemo, useRef, useState } from 'react';
import { HIGHLIGHT_META, HighlightColor } from '../types/reader';

export interface PaletteAction {
  id: string;
  label: string;
  shortcut?: string;
  run: () => void;
}

interface CommandPaletteProps {
  actions: PaletteAction[];
  onClose: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({ actions, onClose }) => {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        (a.shortcut && a.shortcut.toLowerCase().includes(q))
    );
  }, [actions, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        role="dialog"
        aria-label="Command palette"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          className="modal-search-input"
          placeholder="Type a command or shortcut..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              onClose();
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActiveIdx((prev) => (prev + 1) % Math.max(1, filtered.length));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActiveIdx(
                (prev) => (prev - 1 + Math.max(1, filtered.length)) % Math.max(1, filtered.length)
              );
            } else if (e.key === 'Enter' && filtered[activeIdx]) {
              filtered[activeIdx].run();
              onClose();
            }
          }}
        />
        <div className="modal-list">
          {filtered.length > 0 ? (
            filtered.map((action, idx) => (
              <button
                key={action.id}
                className={`modal-item ${idx === activeIdx ? 'active' : ''}`}
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => {
                  action.run();
                  onClose();
                }}
              >
                <span>{action.label}</span>
                {action.shortcut && <span className="ctx-kbd">{action.shortcut}</span>}
              </button>
            ))
          ) : (
            <div className="empty-state">No matching commands.</div>
          )}
        </div>
      </div>
    </div>
  );
};

interface NoteModalProps {
  quote: string;
  page: number;
  onSave: (note: string, color: HighlightColor) => void;
  onClose: () => void;
}

const COLORS: HighlightColor[] = ['amber', 'sage', 'sky', 'rose'];

export const NoteModal: React.FC<NoteModalProps> = ({ quote, page, onSave, onClose }) => {
  const [note, setNote] = useState('');
  const [color, setColor] = useState<HighlightColor>('amber');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ width: 'min(440px, 100%)' }}
        role="dialog"
        aria-label="Add annotation note"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="note-modal-body">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: 13.5 }}>Add Note · Page {page}</strong>
            <div className="swatch-row">
              {COLORS.map((c) => (
                <button
                  key={c}
                  className="color-swatch"
                  title={HIGHLIGHT_META[c].label}
                  style={{
                    background: HIGHLIGHT_META[c].swatch,
                    borderColor: color === c ? 'var(--fg-primary)' : 'transparent',
                    transform: color === c ? 'scale(1.1)' : 'none',
                  }}
                  onClick={() => setColor(c)}
                />
              ))}
            </div>
          </div>
          <div className="note-quote" style={{ fontStyle: 'italic', color: 'var(--fg-secondary)' }}>
            "{quote.slice(0, 260)}"
          </div>
          <textarea
            ref={textareaRef}
            className="note-textarea"
            placeholder="Write your thought or summary..."
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                onSave(note.trim(), color);
                onClose();
              }
            }}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
            <button className="tool-btn" onClick={onClose}>
              Cancel
            </button>
            <button
              className="tool-btn primary"
              onClick={() => {
                onSave(note.trim(), color);
                onClose();
              }}
            >
              Save Note
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
