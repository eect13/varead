import React from 'react';
import { PAGE_FOOTER_MODE_META, resolveSpreadVisualPages } from '../data/pageFooter';
import type { PageFooterMode, PageNumberAlign } from '../types/reader';

interface BookFooterProps {
  footerMode: PageFooterMode;
  footerAlign: PageNumberAlign;
  isBookSpread: boolean;
  isRtlNav: boolean;
  bookColW: number;
  bookGap: number;
  docTitle: string;
  chapterTitle: string;
  leftBookPage: number;
  rightBookPage: number | null;
  totalDisplay: number;
  progressPct: number;
  etaLabel: string;
  onCycleMode?: () => void;
}

export const BookFooter: React.FC<BookFooterProps> = ({
  footerMode,
  footerAlign,
  isBookSpread,
  isRtlNav,
  bookColW,
  bookGap,
  docTitle,
  chapterTitle,
  leftBookPage,
  rightBookPage,
  totalDisplay,
  progressPct,
  etaLabel,
  onCycleMode,
}) => {
  const visualSpread = resolveSpreadVisualPages(leftBookPage, rightBookPage, isRtlNav);
  const footerPageLabel =
    rightBookPage && rightBookPage > leftBookPage
      ? `Pages ${leftBookPage}–${rightBookPage} of ${totalDisplay}`
      : `Page ${leftBookPage} of ${totalDisplay}`;
  const footerTooltip =
    footerMode === 'hidden'
      ? 'Click to show page numbers'
      : `${PAGE_FOOTER_MODE_META[footerMode].label} — click to cycle style`;

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onCycleMode?.();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      onCycleMode?.();
    }
  };

  return (
    <>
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
        onClick={handleClick}
        onKeyDown={handleKeyDown}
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
                  {docTitle && docTitle !== chapterTitle && (
                    <span className="reflow-footer-running is-inner-right">{docTitle}</span>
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
                  <span className="reflow-footer-running is-inner-right">{chapterTitle}</span>
                </>
              )}
            </div>
            <div className="reflow-footer-col is-right">
              {footerMode === 'classic' && footerAlign === 'outer' && (
                <>
                  <span className="reflow-footer-running">{chapterTitle}</span>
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
              <span className="reflow-book-chapter">{chapterTitle}</span>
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
            <span className="reflow-book-chapter">{chapterTitle}</span>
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
    </>
  );
};
