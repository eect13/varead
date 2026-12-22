import type { WritingMode } from '../types/reader';

/**
 * Returns true for right-to-left reading flows where physical left advances forward
 * and physical right goes backward.
 */
export function isRtlReadingDirection(writingMode: WritingMode): boolean {
  return writingMode === 'horizontal-rtl' || writingMode === 'vertical-rl';
}

/**
 * Maps ArrowLeft / ArrowRight to logical page delta (+1 forward, -1 backward)
 * respecting LTR, horizontal RTL, and vertical-rl CJK reading directions.
 */
export function horizontalArrowToPageDelta(
  key: 'ArrowLeft' | 'ArrowRight',
  writingMode: WritingMode
): -1 | 1 {
  const rtl = isRtlReadingDirection(writingMode);
  if (key === 'ArrowRight') return rtl ? -1 : 1;
  return rtl ? 1 : -1;
}

/**
 * Maps ArrowUp / ArrowDown to logical page delta (+1 forward, -1 backward).
 */
export function verticalArrowToPageDelta(key: 'ArrowUp' | 'ArrowDown'): -1 | 1 {
  return key === 'ArrowDown' ? 1 : -1;
}

/**
 * Maps horizontal touch-swipe deltaX to logical page delta (+1 forward, -1 backward)
 * respecting writing direction.
 */
export function swipeDxToPageDelta(dx: number, writingMode: WritingMode): -1 | 1 {
  const rtl = isRtlReadingDirection(writingMode);
  if (rtl) return dx > 0 ? 1 : -1;
  return dx < 0 ? 1 : -1;
}

/**
 * Computes the CSS translateX transform for Book Paginated multi-column flow.
 * CSS RTL multi-column grows leftward, requiring a positive X shift.
 */
export function bookColumnTransformX(
  colIndex: number,
  colStride: number,
  writingMode: WritingMode
): string {
  if (colIndex === 0) return 'translateX(0px)';
  const offset = colIndex * colStride;
  return writingMode === 'horizontal-rtl'
    ? `translateX(${offset}px)`
    : `translateX(-${offset}px)`;
}

export interface SpreadFlipLayout {
  turnToLeft: boolean;
  frontSide: 'left' | 'right';
  backSide: 'left' | 'right';
  holdSide: 'left' | 'right';
  frontCol: number;
  backCol: number;
  holdCol: number;
}

/**
 * Resolves which multi-column indices sit on the departing front leaf, incoming back leaf,
 * and held stationary side during a 2-page spread 3D flip in both LTR and RTL flows.
 */
export function resolveSpreadFlipLayout(
  fromCol: number,
  toCol: number,
  dir: 'next' | 'prev',
  isRtl: boolean
): SpreadFlipLayout {
  const turnToLeft = (dir === 'next') !== isRtl;
  const leftCol = (base: number) => (isRtl ? base + 1 : base);
  const rightCol = (base: number) => (isRtl ? base : base + 1);
  if (turnToLeft) {
    return {
      turnToLeft,
      frontSide: 'right',
      backSide: 'left',
      holdSide: 'left',
      frontCol: rightCol(fromCol),
      backCol: leftCol(toCol),
      holdCol: leftCol(fromCol),
    };
  }
  return {
    turnToLeft,
    frontSide: 'left',
    backSide: 'right',
    holdSide: 'right',
    frontCol: leftCol(fromCol),
    backCol: rightCol(toCol),
    holdCol: rightCol(fromCol),
  };
}

export interface SpreadFlipPages {
  turnToLeft: boolean;
  frontSide: 'left' | 'right';
  backSide: 'left' | 'right';
  holdSide: 'left' | 'right';
  frontPage: number | undefined;
  backPage: number | undefined;
  holdPage: number | undefined;
}

/**
 * Resolves which fixed-layout page numbers (PDF / CBZ) occupy the turning front face,
 * turning back face, and stationary held half in a 2-page spread for LTR and RTL reading.
 */
export function resolveSpreadFlipPages(
  fromPages: number[],
  toPages: number[],
  dir: 'next' | 'prev',
  isRtl: boolean
): SpreadFlipPages {
  const turnToLeft = (dir === 'next') !== isRtl;
  const leftPage = (pages: number[]) => (isRtl ? pages[1] : pages[0]);
  const rightPage = (pages: number[]) => (isRtl ? pages[0] : pages[1]);
  if (turnToLeft) {
    return {
      turnToLeft,
      frontSide: 'right',
      backSide: 'left',
      holdSide: 'left',
      frontPage: rightPage(fromPages),
      backPage: leftPage(toPages),
      holdPage: leftPage(fromPages),
    };
  }
  return {
    turnToLeft,
    frontSide: 'left',
    backSide: 'right',
    holdSide: 'right',
    frontPage: leftPage(fromPages),
    backPage: rightPage(toPages),
    holdPage: rightPage(fromPages),
  };
}

/**
 * Computes which 1-based pages belong in the current fixed-layout (PDF / CBZ) 2-page spread.
 * When `coverPageAlone` is enabled, page 1 stands alone and interior spreads pair [2,3], [4,5], ...
 */
export function computeFixedSpreadPages(
  currentPage: number,
  totalPages: number,
  coverPageAlone: boolean
): number[] {
  if (totalPages <= 1) return [1];
  const p = Math.max(1, Math.min(totalPages, Math.round(currentPage)));
  if (coverPageAlone) {
    if (p === 1) return [1];
    const left = p % 2 === 0 ? p : p - 1;
    return left + 1 <= totalPages ? [left, left + 1] : [left];
  }
  const left = p % 2 === 0 ? Math.max(1, p - 1) : p;
  return left + 1 <= totalPages ? [left, left + 1] : [left];
}

/**
 * Steps a fixed-layout 2-page spread forward or backward cleanly without landing on a dead duplicate spread.
 */
export function stepFixedSpreadPage(
  currentPage: number,
  totalPages: number,
  delta: -1 | 1,
  coverPageAlone: boolean
): number {
  const cur = computeFixedSpreadPages(currentPage, totalPages, coverPageAlone);
  if (delta > 0) {
    const last = cur[cur.length - 1];
    return last >= totalPages ? cur[0] : last + 1;
  }
  const first = cur[0];
  if (first <= 1) return 1;
  return computeFixedSpreadPages(first - 1, totalPages, coverPageAlone)[0];
}

/**
 * Returns true if a fixed-layout 2-page spread can step forward or backward to a distinct spread.
 */
export function canStepFixedSpread(
  currentPage: number,
  totalPages: number,
  delta: -1 | 1,
  coverPageAlone: boolean
): boolean {
  const cur = computeFixedSpreadPages(currentPage, totalPages, coverPageAlone);
  return delta > 0 ? cur[cur.length - 1] < totalPages : cur[0] > 1;
}
