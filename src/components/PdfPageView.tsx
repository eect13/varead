import React, { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api';
import { computePdfSearchRects, hitTestAnnotationAtPoint } from '../data/highlightRects';
import { resolveFixedBadgeLayout } from '../data/pageFooter';
import { extractSentenceAround } from '../data/ttsRangeFinder';
import { renderPdfPageToDom } from '../parsers/pdfEngine';
import type {
  Annotation,
  HighlightRect,
  PageFooterMode,
  PageNumberAlign,
  WordLookupRequest,
} from '../types/reader';

export interface PdfPageViewProps {
  pdf: PDFDocumentProxy;
  docId: string;
  docTitle: string;
  pageNumber: number;
  totalPages?: number;
  pageFooterMode?: PageFooterMode;
  pageNumberAlign?: PageNumberAlign;
  spreadSide?: 'single' | 'left' | 'right';
  pageText: string;
  scale: number;
  smartDark: boolean;
  softDim: boolean;
  pageAnnotations: Annotation[];
  searchQuery: string;
  activeOccurrenceInPage?: number;
  activeTtsSentence?: string | null;
  onSelectAnnotation?: (ann: Annotation, x: number, y: number) => void;
  onLookupWord: (req: WordLookupRequest) => void;
  onCanvasReady?: (pageNumber: number, canvas: HTMLCanvasElement) => void;
  onCyclePageFooterMode?: () => void;
}

export const PdfPageView: React.FC<PdfPageViewProps> = ({
  pdf,
  docId,
  docTitle,
  pageNumber,
  totalPages,
  pageFooterMode = 'classic',
  pageNumberAlign = 'outer',
  spreadSide = 'single',
  pageText,
  scale,
  smartDark,
  softDim,
  pageAnnotations,
  searchQuery,
  activeOccurrenceInPage,
  activeTtsSentence,
  onSelectAnnotation,
  onLookupWord,
  onCanvasReady,
  onCyclePageFooterMode,
}) => {
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const onCanvasReadyRef = useRef(onCanvasReady);
  onCanvasReadyRef.current = onCanvasReady;
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [renderVersion, setRenderVersion] = useState(0);
  const [searchRectGroups, setSearchRectGroups] = useState<HighlightRect[][]>([]);
  const [ttsRects, setTtsRects] = useState<HighlightRect[]>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const textLayer = textLayerRef.current;
    if (!canvas || !textLayer) return;

    let disposed = false;
    let cancelHandle: (() => void) | null = null;
    setErrorMsg(null);

    (async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        if (disposed) return;
        const handle = renderPdfPageToDom({
          page,
          canvas,
          textLayerEl: textLayer,
          scale,
        });
        cancelHandle = handle.cancel;
        await handle.promise;
        if (!disposed) {
          onCanvasReadyRef.current?.(pageNumber, canvas);
          setRenderVersion((v) => v + 1);
        }
      } catch (err) {
        if (!disposed) {
          setErrorMsg(err instanceof Error ? err.message : 'Failed to render PDF page.');
        }
      }
    })();

    return () => {
      disposed = true;
      cancelHandle?.();
    };
  }, [pdf, pageNumber, scale]);

  // Toggle `.selecting` class so PDF.js v6 `.endOfContent` prevents stray blank selections
  useEffect(() => {
    const textLayer = textLayerRef.current;
    if (!textLayer) return;
    const onMouseDown = () => textLayer.classList.add('selecting');
    const onMouseUp = () => textLayer.classList.remove('selecting');
    textLayer.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      textLayer.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  // Recompute visual Ctrl+F match quads whenever textLayer renders or search query changes
  useEffect(() => {
    const textLayer = textLayerRef.current;
    const frame = frameRef.current;
    if (!textLayer || !frame || !searchQuery.trim()) {
      setSearchRectGroups([]);
      return;
    }
    const groups = computePdfSearchRects(textLayer, frame, searchQuery);
    setSearchRectGroups(groups);
  }, [searchQuery, renderVersion, scale]);

  // Scroll the active PDF search match into view cleanly
  useEffect(() => {
    if (!activeOccurrenceInPage || !frameRef.current) return;
    const el = frameRef.current.querySelector<HTMLElement>('.pdf-search-rect.active');
    el?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
  }, [activeOccurrenceInPage, searchRectGroups]);

  // Highlight active Read Aloud sentence on rendered PDF page
  useEffect(() => {
    const textLayer = textLayerRef.current;
    const frame = frameRef.current;
    if (!textLayer || !frame || !activeTtsSentence?.trim()) {
      setTtsRects([]);
      return;
    }
    const clean = activeTtsSentence.replace(/\s+/g, ' ').trim();
    let groups = computePdfSearchRects(textLayer, frame, clean.slice(0, 72));
    if (groups.length === 0 && clean.length >= 24) {
      groups = computePdfSearchRects(textLayer, frame, clean.slice(0, 36));
    }
    setTtsRects(groups[0] ?? []);
  }, [activeTtsSentence, renderVersion, scale]);

  useEffect(() => {
    if (ttsRects.length === 0 || !frameRef.current) return;
    const el = frameRef.current.querySelector<HTMLElement>('.pdf-tts-rect');
    el?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
  }, [ttsRects]);

  const handleTextLayerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!onSelectAnnotation || pageAnnotations.length === 0) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    const frame = frameRef.current;
    if (!frame) return;
    const rect = frame.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const normX = (e.clientX - rect.left) / rect.width;
    const normY = (e.clientY - rect.top) / rect.height;
    const hit = hitTestAnnotationAtPoint(pageAnnotations, normX, normY);
    if (hit) {
      e.stopPropagation();
      onSelectAnnotation(hit, e.clientX, e.clientY);
    }
  };

  const handleTextLayerDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const sel = window.getSelection();
    const word = sel?.toString().trim().replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '');
    if (!word || word.includes(' ') || word.length < 2) return;
    const layerText = textLayerRef.current?.textContent || pageText || word;
    onLookupWord({
      word,
      contextSentence: extractSentenceAround(layerText, word),
      x: e.clientX,
      y: e.clientY,
      docId,
      docTitle,
      page: pageNumber,
      initialTab: 'dictionary',
    });
  };

  const darkClass = smartDark ? '' : 'no-dark-filter';
  const dimClass = softDim ? 'soft-dim' : '';

  return (
    <div ref={frameRef} className={`pdf-page-frame ${darkClass} ${dimClass}`.trim()} data-page={pageNumber}>
      <canvas ref={canvasRef} />
      {/* On-canvas persistent PDF highlight quads */}
      <div className="pdf-highlight-layer" aria-hidden="true">
        {pageAnnotations.map((ann) =>
          (ann.rects ?? []).map((rect, idx) => (
            <div
              key={`${ann.id}-${idx}`}
              className={`pdf-hl-rect color-${ann.color}`}
              title={ann.note ? `${ann.quote} — ${ann.note}` : ann.quote}
              style={{
                left: `${rect.x * 100}%`,
                top: `${rect.y * 100}%`,
                width: `${rect.w * 100}%`,
                height: `${rect.h * 100}%`,
              }}
            />
          ))
        )}
      </div>
      {/* Visual Ctrl+F match quads & Read Aloud sentence overlay */}
      {(searchRectGroups.length > 0 || ttsRects.length > 0) && (
        <div className="pdf-search-layer" aria-hidden="true">
          {searchRectGroups.map((group, matchIdx) => {
            const isActive = activeOccurrenceInPage === matchIdx + 1;
            return group.map((rect, rIdx) => (
              <div
                key={`sr-${matchIdx}-${rIdx}`}
                className={`pdf-search-rect ${isActive ? 'active' : ''}`}
                style={{
                  left: `${rect.x * 100}%`,
                  top: `${rect.y * 100}%`,
                  width: `${rect.w * 100}%`,
                  height: `${rect.h * 100}%`,
                }}
              />
            ));
          })}
          {ttsRects.map((rect, rIdx) => (
            <div
              key={`tts-${rIdx}`}
              className="pdf-tts-rect"
              style={{
                left: `${rect.x * 100}%`,
                top: `${rect.y * 100}%`,
                width: `${rect.w * 100}%`,
                height: `${rect.h * 100}%`,
              }}
            />
          ))}
        </div>
      )}
      <div
        ref={textLayerRef}
        className="textLayer"
        onClick={handleTextLayerClick}
        onDoubleClick={handleTextLayerDoubleClick}
      />
      {(() => {
        const badge = resolveFixedBadgeLayout(
          pageFooterMode,
          pageNumberAlign,
          pageNumber,
          totalPages ?? pageNumber,
          spreadSide
        );
        if (!badge.visible) return null;
        return (
          <button
            type="button"
            className={`page-badge-corner pos-${badge.position} mode-${pageFooterMode}`}
            onClick={(e) => {
              e.stopPropagation();
              onCyclePageFooterMode?.();
            }}
            title="Click to cycle page number style"
            data-varead-fixed-badge="true"
          >
            {badge.text}
          </button>
        );
      })()}
      {errorMsg && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
            background: 'rgba(0,0,0,0.65)',
            color: '#fff',
            fontSize: 12,
          }}
        >
          {errorMsg}
        </div>
      )}
    </div>
  );
};

export interface VirtualizedPdfPageProps extends PdfPageViewProps {
  rootEl: HTMLElement | null;
  estWidth: number;
  estHeight: number;
}

/**
 * Keeps continuous PDF scroll flat in memory across 1,000+ page books by mounting
 * `<PdfPageView>` only within the buffered viewport window.
 */
export const VirtualizedPdfPage: React.FC<VirtualizedPdfPageProps> = ({
  rootEl,
  estWidth,
  estHeight,
  ...pageProps
}) => {
  const holderRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(pageProps.pageNumber <= 3);

  useEffect(() => {
    const el = holderRef.current;
    if (!el || !rootEl) return;
    const obs = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setVisible(entry.isIntersecting);
        }
      },
      { root: rootEl, rootMargin: '750px 0px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [rootEl]);

  return (
    <div
      ref={holderRef}
      data-vpage={pageProps.pageNumber}
      style={{
        minWidth: `${Math.round(estWidth)}px`,
        minHeight: `${Math.round(estHeight)}px`,
        display: 'flex',
        justifyContent: 'center',
      }}
    >
      {visible ? (
        <PdfPageView {...pageProps} />
      ) : (
        <div
          className="pdf-page-placeholder"
          style={{ width: `${Math.round(estWidth)}px`, height: `${Math.round(estHeight)}px` }}
        >
          <span>Page {pageProps.pageNumber}</span>
        </div>
      )}
    </div>
  );
};
