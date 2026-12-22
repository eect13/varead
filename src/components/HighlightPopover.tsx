import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, Copy, Trash2, X } from 'lucide-react';
import {
  HIGHLIGHT_META,
  HighlightColor,
  HighlightPopoverRequest,
} from '../types/reader';

interface HighlightPopoverProps {
  request: HighlightPopoverRequest;
  onRecolor: (id: string, color: HighlightColor) => void;
  onSaveNote: (id: string, note: string) => void;
  onCopy: (text: string) => void;
  onRemove: (id: string) => void;
  onClose: () => void;
}

const COLORS: HighlightColor[] = ['amber', 'sage', 'sky', 'rose'];

export const HighlightPopover: React.FC<HighlightPopoverProps> = ({
  request,
  onRecolor,
  onSaveNote,
  onCopy,
  onRemove,
  onClose,
}) => {
  const { annotation } = request;
  const popRef = useRef<HTMLDivElement>(null);
  const [noteDraft, setNoteDraft] = useState(annotation.note);
  const [activeColor, setActiveColor] = useState<HighlightColor>(annotation.color);
  const [pos, setPos] = useState({ left: request.x, top: request.y, ready: false });

  useEffect(() => {
    setNoteDraft(annotation.note);
    setActiveColor(annotation.color);
  }, [annotation.id, annotation.note, annotation.color]);

  useLayoutEffect(() => {
    const el = popRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 8;
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = document.documentElement.clientHeight || window.innerHeight;
    const left = Math.min(
      Math.max(pad, request.x - rect.width / 2),
      Math.max(pad, vw - rect.width - pad)
    );
    const belowTop = request.y + 10;
    const aboveTop = request.y - rect.height - 10;
    const top =
      belowTop + rect.height + pad <= vh
        ? belowTop
        : Math.max(pad, Math.min(vh - rect.height - pad, aboveTop));
    setPos({ left, top, ready: true });
  }, [request.x, request.y, annotation.id]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const handleSave = () => {
    onSaveNote(annotation.id, noteDraft.trim());
    onClose();
  };

  return (
    <div
      ref={popRef}
      role="dialog"
      aria-label="Edit highlight"
      className="highlight-popover"
      style={{
        left: `${pos.left}px`,
        top: `${pos.top}px`,
        visibility: pos.ready ? 'visible' : 'hidden',
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="highlight-popover-head">
        <div className="swatch-row" role="group" aria-label="Highlight color">
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              className={`color-swatch ${activeColor === c ? 'active' : ''}`}
              style={{ width: 18, height: 18, background: HIGHLIGHT_META[c].swatch }}
              title={`Recolor to ${HIGHLIGHT_META[c].label}`}
              aria-label={`Recolor to ${HIGHLIGHT_META[c].label}`}
              aria-pressed={activeColor === c}
              onClick={() => {
                setActiveColor(c);
                onRecolor(annotation.id, c);
              }}
            />
          ))}
        </div>
        <button
          type="button"
          className="tool-btn tool-btn-icon"
          style={{ height: 22, width: 22 }}
          onClick={onClose}
          title="Close (Esc)"
          aria-label="Close highlight popover"
        >
          <X size={13} />
        </button>
      </div>

      <div
        className="highlight-popover-quote"
        style={{ borderLeftColor: HIGHLIGHT_META[activeColor].swatch }}
      >
        “{annotation.quote}”
      </div>

      <textarea
        className="highlight-popover-note"
        placeholder="Add or edit a note… (Ctrl+Enter to save)"
        value={noteDraft}
        onChange={(e) => setNoteDraft(e.target.value)}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            handleSave();
          }
        }}
      />

      <div className="highlight-popover-actions">
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <button
            type="button"
            className="tool-btn danger"
            style={{ height: 26, fontSize: 11.5, padding: '0 8px' }}
            onClick={() => {
              onRemove(annotation.id);
              onClose();
            }}
            title="Remove highlight"
          >
            <Trash2 size={12} /> Remove
          </button>
          <button
            type="button"
            className="tool-btn tool-btn-icon"
            style={{ height: 26, width: 26 }}
            onClick={() => onCopy(annotation.quote)}
            title="Copy quote"
            aria-label="Copy quote"
          >
            <Copy size={12} />
          </button>
        </div>
        <button
          type="button"
          className="tool-btn primary"
          style={{ height: 26, fontSize: 11.5, padding: '0 10px' }}
          onClick={handleSave}
        >
          <Check size={12} /> Save Note
        </button>
      </div>
    </div>
  );
};
