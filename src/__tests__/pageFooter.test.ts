import { describe, expect, it } from 'vitest';
import {
  cyclePageFooterMode,
  resolveFixedBadgeLayout,
  resolveSpreadVisualPages,
} from '../data/pageFooter';

describe('pageFooter helpers', () => {
  it('cycles through all 4 footer modes in order and defaults undefined to classic', () => {
    expect(cyclePageFooterMode(undefined)).toBe('page-only');
    expect(cyclePageFooterMode('classic')).toBe('page-only');
    expect(cyclePageFooterMode('page-only')).toBe('detailed');
    expect(cyclePageFooterMode('detailed')).toBe('hidden');
    expect(cyclePageFooterMode('hidden')).toBe('classic');
  });

  it('resolves physical left/right page numbers for LTR, RTL, and odd last pages', () => {
    // LTR: page 1 on left, page 2 on right
    expect(resolveSpreadVisualPages(1, 2, false)).toEqual({ leftPage: 1, rightPage: 2 });
    // RTL: page 1 on right, page 2 on left
    expect(resolveSpreadVisualPages(1, 2, true)).toEqual({ leftPage: 2, rightPage: 1 });
    // Last odd page in LTR
    expect(resolveSpreadVisualPages(15, null, false)).toEqual({ leftPage: 15, rightPage: null });
    // Last odd page in RTL
    expect(resolveSpreadVisualPages(15, null, true)).toEqual({ leftPage: null, rightPage: 15 });
  });

  it('resolves fixed-layout PDF/CBZ badge visibility, text, and position across all modes', () => {
    expect(resolveFixedBadgeLayout('hidden', 'outer', 5, 100, 'left')).toEqual({
      visible: false,
      text: '',
      position: 'right',
    });

    expect(resolveFixedBadgeLayout('classic', 'outer', 1, 100, 'left')).toEqual({
      visible: true,
      text: '1',
      position: 'left',
    });

    expect(resolveFixedBadgeLayout('page-only', 'outer', 2, 100, 'right')).toEqual({
      visible: true,
      text: '2',
      position: 'right',
    });

    expect(resolveFixedBadgeLayout('classic', 'center', 2, 100, 'right')).toEqual({
      visible: true,
      text: '2',
      position: 'center',
    });

    expect(resolveFixedBadgeLayout('detailed', 'outer', 80, 245, 'single')).toEqual({
      visible: true,
      text: 'Page 80 of 245 · 33%',
      position: 'right',
    });

    expect(resolveFixedBadgeLayout('detailed', 'center', 80, 245, 'left')).toEqual({
      visible: true,
      text: 'Page 80 of 245 · 33%',
      position: 'center',
    });
  });
});
