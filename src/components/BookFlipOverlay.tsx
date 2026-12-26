import React from 'react';
import { computeDragFlipFrame } from '../data/dragFlipPhysics';
import { bookColumnTransformX, resolveSpreadFlipLayout } from '../data/navigationDirection';
import type { WritingMode } from '../types/reader';

export interface ReflowFlipSnapshot {
  nonce: number;
  dir: 'next' | 'prev';
  fromCol: number;
  toCol: number;
  fromHtml: string;
  toHtml: string;
  isSpread: boolean;
  isRtl: boolean;
}

interface BookFlipOverlayProps {
  snap: ReflowFlipSnapshot;
  dragProgress?: number;
  writingClass: string;
  writingMode: WritingMode;
  reflowStyle: React.CSSProperties;
  bookPadX: number;
  bookPadY: number;
  bookColW: number;
  bookClipW: number;
  bookClipH: number;
  bookGap: number;
  bookColStride: number;
}

export const BookFlipOverlay: React.FC<BookFlipOverlayProps> = ({
  snap,
  dragProgress,
  writingClass,
  writingMode,
  reflowStyle,
  bookPadX,
  bookPadY,
  bookColW,
  bookClipW,
  bookClipH,
  bookGap,
  bookColStride,
}) => {
  const dragFrame =
    dragProgress !== undefined
      ? computeDragFlipFrame(dragProgress, snap.isSpread, snap.dir, snap.isRtl)
      : undefined;
  const overlayCls = dragFrame ? 'book-flip-overlay is-dragging' : 'book-flip-overlay';

  const renderLeafHalf = (html: string, colIndex: number, side: 'left' | 'right') => (
    <div className="book-leaf-clip">
      <article
        className={`reflow-book-columns no-turn-anim ${writingClass}`.trim()}
        style={
          {
            ...reflowStyle,
            position: 'absolute',
            top: `${bookPadY}px`,
            left: side === 'left' ? `${bookPadX}px` : `${-(bookColW + bookGap / 2)}px`,
            width: `${bookClipW}px`,
            height: `${bookClipH}px`,
            columnWidth: `${bookColW}px`,
            columnGap: `${bookGap}px`,
            transform: bookColumnTransformX(colIndex, bookColStride, writingMode),
            '--book-col-h': `${bookClipH}px`,
          } as React.CSSProperties
        }
      >
        <div dangerouslySetInnerHTML={{ __html: html }} />
      </article>
    </div>
  );

  const renderSingleLeaf = (html: string, colIndex: number) => (
    <div className="book-leaf-clip">
      <article
        className={`reflow-book-columns no-turn-anim ${writingClass}`.trim()}
        style={
          {
            ...reflowStyle,
            position: 'absolute',
            top: `${bookPadY}px`,
            left: `${bookPadX}px`,
            width: `${bookClipW}px`,
            height: `${bookClipH}px`,
            columnWidth: `${bookColW}px`,
            columnGap: `${bookGap}px`,
            transform: bookColumnTransformX(colIndex, bookColStride, writingMode),
            '--book-col-h': `${bookClipH}px`,
          } as React.CSSProperties
        }
      >
        <div dangerouslySetInnerHTML={{ __html: html }} />
      </article>
    </div>
  );

  if (snap.isSpread) {
    const layout = resolveSpreadFlipLayout(snap.fromCol, snap.toCol, snap.dir, snap.isRtl);
    const revealCol =
      layout.frontSide === 'right'
        ? snap.isRtl
          ? snap.toCol
          : snap.toCol + 1
        : snap.isRtl
          ? snap.toCol + 1
          : snap.toCol;

    return (
      <div key={`flip-${snap.nonce}`} className={overlayCls} aria-hidden="true">
        <div className={`book-spread-hold side-${layout.holdSide}`}>
          {renderLeafHalf(snap.fromHtml, layout.holdCol, layout.holdSide)}
        </div>
        {dragFrame && (
          <div className={`book-spread-reveal side-${layout.frontSide}`}>
            {renderLeafHalf(snap.toHtml, revealCol, layout.frontSide)}
          </div>
        )}
        <div
          className={`book-under-shadow shadow-reveal side-${layout.frontSide}`}
          style={
            dragFrame
              ? { opacity: dragFrame.revealShadowOpacity, transform: `scaleX(${dragFrame.revealShadowScaleX})` }
              : undefined
          }
        />
        <div
          className={`book-under-shadow shadow-land side-${layout.backSide}`}
          style={
            dragFrame
              ? { opacity: dragFrame.landShadowOpacity, transform: `scaleX(${dragFrame.landShadowScaleX})` }
              : undefined
          }
        />
        <div
          className={`book-flip-leaf ${layout.turnToLeft ? 'spread-to-left' : 'spread-to-right'}`}
          style={dragFrame ? { transform: dragFrame.leafTransform } : undefined}
        >
          <div
            className="book-flip-face front"
            style={dragFrame ? { opacity: dragFrame.frontOpacity } : undefined}
          >
            {renderLeafHalf(snap.fromHtml, layout.frontCol, layout.frontSide)}
            <div
              className="book-leaf-glare"
              style={
                dragFrame
                  ? { opacity: dragFrame.glareOpacity, backgroundPosition: dragFrame.glareFrontPos }
                  : undefined
              }
            />
          </div>
          <div
            className="book-flip-face back"
            style={dragFrame ? { opacity: dragFrame.backOpacity } : undefined}
          >
            {renderLeafHalf(snap.toHtml, layout.backCol, layout.backSide)}
            <div
              className="book-leaf-glare"
              style={
                dragFrame
                  ? { opacity: dragFrame.glareOpacity, backgroundPosition: dragFrame.glareBackPos }
                  : undefined
              }
            />
          </div>
        </div>
      </div>
    );
  }

  const leafClass =
    snap.dir === 'next'
      ? snap.isRtl
        ? 'single-peel-right'
        : 'single-peel-left'
      : snap.isRtl
        ? 'single-land-right'
        : 'single-land-left';
  const singleCol = snap.dir === 'next' ? snap.fromCol : snap.toCol;
  const singleHtml = snap.dir === 'next' ? snap.fromHtml : snap.toHtml;

  return (
    <div key={`flip-${snap.nonce}`} className={overlayCls} aria-hidden="true">
      {snap.dir === 'prev' && (
        <div className="book-single-hold">{renderSingleLeaf(snap.fromHtml, snap.fromCol)}</div>
      )}
      {dragFrame && snap.dir === 'next' && (
        <div className="book-single-hold">{renderSingleLeaf(snap.toHtml, snap.toCol)}</div>
      )}
      <div
        className={`book-under-shadow ${snap.dir === 'prev' ? 'shadow-land' : 'shadow-reveal'} ${snap.isRtl ? 'side-full-right' : 'side-full-left'}`}
        style={
          dragFrame
            ? snap.dir === 'prev'
              ? { opacity: dragFrame.landShadowOpacity, transform: `scaleX(${dragFrame.landShadowScaleX})` }
              : { opacity: dragFrame.revealShadowOpacity, transform: `scaleX(${dragFrame.revealShadowScaleX})` }
            : undefined
        }
      />
      <div
        className={`book-flip-leaf ${leafClass}`}
        style={dragFrame ? { transform: dragFrame.leafTransform } : undefined}
      >
        <div
          className="book-flip-face front"
          style={dragFrame ? { opacity: dragFrame.frontOpacity } : undefined}
        >
          {renderSingleLeaf(singleHtml, singleCol)}
          <div
            className="book-leaf-glare"
            style={
              dragFrame
                ? { opacity: dragFrame.glareOpacity, backgroundPosition: dragFrame.glareFrontPos }
                : undefined
            }
          />
        </div>
        <div
          className="book-flip-face back paper-underside"
          style={dragFrame ? { opacity: dragFrame.backOpacity } : undefined}
        >
          <div
            className="book-leaf-glare"
            style={
              dragFrame
                ? { opacity: dragFrame.glareOpacity, backgroundPosition: dragFrame.glareBackPos }
                : undefined
            }
          />
        </div>
      </div>
    </div>
  );
};
