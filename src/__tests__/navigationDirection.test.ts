import { describe, expect, it } from 'vitest';
import { computeDragFlipFrame } from '../data/dragFlipPhysics';
import {
  bookColumnTransformX,
  canStepFixedSpread,
  computeFixedSpreadPages,
  horizontalArrowToPageDelta,
  isRtlReadingDirection,
  resolveSpreadFlipLayout,
  resolveSpreadFlipPages,
  stepFixedSpreadPage,
  swipeDxToPageDelta,
  verticalArrowToPageDelta,
} from '../data/navigationDirection';

describe('navigationDirection helpers', () => {
  it('identifies RTL and vertical-rl reading flows', () => {
    expect(isRtlReadingDirection('horizontal-ltr')).toBe(false);
    expect(isRtlReadingDirection('horizontal-rtl')).toBe(true);
    expect(isRtlReadingDirection('vertical-rl')).toBe(true);
  });

  it('maps horizontal arrow keys according to writing direction', () => {
    expect(horizontalArrowToPageDelta('ArrowRight', 'horizontal-ltr')).toBe(1);
    expect(horizontalArrowToPageDelta('ArrowLeft', 'horizontal-ltr')).toBe(-1);

    expect(horizontalArrowToPageDelta('ArrowLeft', 'horizontal-rtl')).toBe(1);
    expect(horizontalArrowToPageDelta('ArrowRight', 'horizontal-rtl')).toBe(-1);

    expect(horizontalArrowToPageDelta('ArrowLeft', 'vertical-rl')).toBe(1);
    expect(horizontalArrowToPageDelta('ArrowRight', 'vertical-rl')).toBe(-1);
  });

  it('maps vertical arrow keys consistently forward/backward', () => {
    expect(verticalArrowToPageDelta('ArrowDown')).toBe(1);
    expect(verticalArrowToPageDelta('ArrowUp')).toBe(-1);
  });

  it('maps touch swipe direction according to writing direction', () => {
    expect(swipeDxToPageDelta(-80, 'horizontal-ltr')).toBe(1);
    expect(swipeDxToPageDelta(80, 'horizontal-ltr')).toBe(-1);

    expect(swipeDxToPageDelta(80, 'horizontal-rtl')).toBe(1);
    expect(swipeDxToPageDelta(-80, 'horizontal-rtl')).toBe(-1);

    expect(swipeDxToPageDelta(80, 'vertical-rl')).toBe(1);
    expect(swipeDxToPageDelta(-80, 'vertical-rl')).toBe(-1);
  });

  it('computes column translateX sign accurately for LTR vs RTL multi-column', () => {
    expect(bookColumnTransformX(0, 500, 'horizontal-ltr')).toBe('translateX(0px)');
    expect(bookColumnTransformX(2, 500, 'horizontal-ltr')).toBe('translateX(-1000px)');
    expect(bookColumnTransformX(2, 500, 'horizontal-rtl')).toBe('translateX(1000px)');
    expect(bookColumnTransformX(2, 500, 'vertical-rl')).toBe('translateX(-1000px)');
  });

  it('resolves spread flip column mapping for LTR and RTL turns', () => {
    expect(resolveSpreadFlipLayout(0, 2, 'next', false)).toEqual({
      turnToLeft: true,
      frontSide: 'right',
      backSide: 'left',
      holdSide: 'left',
      frontCol: 1,
      backCol: 2,
      holdCol: 0,
    });
    expect(resolveSpreadFlipLayout(2, 0, 'prev', false)).toEqual({
      turnToLeft: false,
      frontSide: 'left',
      backSide: 'right',
      holdSide: 'right',
      frontCol: 2,
      backCol: 1,
      holdCol: 3,
    });
    expect(resolveSpreadFlipLayout(0, 2, 'next', true)).toEqual({
      turnToLeft: false,
      frontSide: 'left',
      backSide: 'right',
      holdSide: 'right',
      frontCol: 1,
      backCol: 2,
      holdCol: 0,
    });
    expect(resolveSpreadFlipLayout(2, 0, 'prev', true)).toEqual({
      turnToLeft: true,
      frontSide: 'right',
      backSide: 'left',
      holdSide: 'left',
      frontCol: 2,
      backCol: 1,
      holdCol: 3,
    });
  });

  it('resolves fixed-layout spread flip pages for LTR and RTL turns', () => {
    expect(resolveSpreadFlipPages([1, 2], [3, 4], 'next', false)).toEqual({
      turnToLeft: true,
      frontSide: 'right',
      backSide: 'left',
      holdSide: 'left',
      frontPage: 2,
      backPage: 3,
      holdPage: 1,
    });
    expect(resolveSpreadFlipPages([3, 4], [1, 2], 'prev', false)).toEqual({
      turnToLeft: false,
      frontSide: 'left',
      backSide: 'right',
      holdSide: 'right',
      frontPage: 3,
      backPage: 2,
      holdPage: 4,
    });
    expect(resolveSpreadFlipPages([1, 2], [3, 4], 'next', true)).toEqual({
      turnToLeft: false,
      frontSide: 'left',
      backSide: 'right',
      holdSide: 'right',
      frontPage: 2,
      backPage: 3,
      holdPage: 1,
    });
    expect(resolveSpreadFlipPages([3, 4], [1, 2], 'prev', true)).toEqual({
      turnToLeft: true,
      frontSide: 'right',
      backSide: 'left',
      holdSide: 'left',
      frontPage: 3,
      backPage: 2,
      holdPage: 4,
    });
  });

  it('computes fixed-layout spreads with and without cover page alone', () => {
    // Standard pairing: [1,2], [3,4], [5]
    expect(computeFixedSpreadPages(1, 5, false)).toEqual([1, 2]);
    expect(computeFixedSpreadPages(2, 5, false)).toEqual([1, 2]);
    expect(computeFixedSpreadPages(4, 4, false)).toEqual([3, 4]);
    expect(computeFixedSpreadPages(5, 5, false)).toEqual([5]);
    expect(canStepFixedSpread(3, 4, 1, false)).toBe(false);
    expect(canStepFixedSpread(1, 4, -1, false)).toBe(false);
    expect(canStepFixedSpread(1, 4, 1, false)).toBe(true);
    expect(stepFixedSpreadPage(1, 4, 1, false)).toBe(3);
    expect(stepFixedSpreadPage(3, 4, 1, false)).toBe(3);
    expect(stepFixedSpreadPage(3, 4, -1, false)).toBe(1);

    // Cover page alone: [1], [2,3], [4,5]
    expect(computeFixedSpreadPages(1, 5, true)).toEqual([1]);
    expect(computeFixedSpreadPages(2, 5, true)).toEqual([2, 3]);
    expect(computeFixedSpreadPages(3, 5, true)).toEqual([2, 3]);
    expect(computeFixedSpreadPages(4, 5, true)).toEqual([4, 5]);
    expect(computeFixedSpreadPages(4, 4, true)).toEqual([4]);
    expect(stepFixedSpreadPage(1, 4, 1, true)).toBe(2);
    expect(stepFixedSpreadPage(2, 4, 1, true)).toBe(4);
    expect(stepFixedSpreadPage(4, 4, -1, true)).toBe(2);
    expect(stepFixedSpreadPage(2, 4, -1, true)).toBe(1);
    expect(canStepFixedSpread(4, 4, 1, true)).toBe(false);
    expect(canStepFixedSpread(1, 4, -1, true)).toBe(false);
  });

  it('computes continuous drag-to-flip frames for spread and single modes', () => {
    const start = computeDragFlipFrame(0, true, 'next', false);
    expect(start.frontOpacity).toBe(1);
    expect(start.backOpacity).toBe(0);
    expect(start.leafTransform).toContain('rotateY(0.00deg)');

    const mid = computeDragFlipFrame(0.5, true, 'next', false);
    expect(mid.frontOpacity).toBe(0);
    expect(mid.backOpacity).toBe(1);
    expect(mid.leafTransform).toContain('rotateY(-90.00deg)');

    const end = computeDragFlipFrame(1, true, 'next', false);
    expect(end.leafTransform).toContain('rotateY(-180.00deg)');
    expect(end.revealShadowOpacity).toBe(0);

    const singlePeelMid = computeDragFlipFrame(0.75, false, 'next', false);
    expect(singlePeelMid.frontOpacity).toBe(0);
    expect(singlePeelMid.backOpacity).toBe(1);

    const singleLandStart = computeDragFlipFrame(0, false, 'prev', false);
    expect(singleLandStart.frontOpacity).toBe(0);
    expect(singleLandStart.backOpacity).toBe(1);
    const singleLandEnd = computeDragFlipFrame(1, false, 'prev', false);
    expect(singleLandEnd.frontOpacity).toBe(1);
    expect(singleLandEnd.backOpacity).toBe(0);
  });
});
