import type { PageFooterMode, PageNumberAlign } from '../types/reader';

export const PAGE_FOOTER_MODE_ORDER: PageFooterMode[] = [
  'classic',
  'page-only',
  'detailed',
  'hidden',
];

export const PAGE_FOOTER_MODE_META: Record<
  PageFooterMode,
  { label: string; shortLabel: string; toast: string }
> = {
  classic: {
    label: 'Classic Book',
    shortLabel: 'Classic',
    toast: 'Page footer: Classic Book',
  },
  'page-only': {
    label: 'Page Only',
    shortLabel: 'Page #',
    toast: 'Page footer: Page Only',
  },
  detailed: {
    label: 'Detailed',
    shortLabel: 'Detailed',
    toast: 'Page footer: Detailed',
  },
  hidden: {
    label: 'Hidden',
    shortLabel: 'Hidden',
    toast: 'Page footer hidden — click bottom margin to restore',
  },
};

export function cyclePageFooterMode(current?: PageFooterMode): PageFooterMode {
  const active: PageFooterMode = current ?? 'classic';
  const idx = PAGE_FOOTER_MODE_ORDER.indexOf(active);
  return PAGE_FOOTER_MODE_ORDER[(idx + 1) % PAGE_FOOTER_MODE_ORDER.length];
}

export function resolveSpreadVisualPages(
  firstPage: number,
  secondPage: number | null,
  isRtl: boolean
): { leftPage: number | null; rightPage: number | null } {
  if (isRtl) {
    return {
      leftPage: secondPage,
      rightPage: firstPage,
    };
  }
  return {
    leftPage: firstPage,
    rightPage: secondPage,
  };
}

export interface FixedBadgeLayout {
  visible: boolean;
  text: string;
  position: 'left' | 'center' | 'right';
}

export function resolveFixedBadgeLayout(
  mode: PageFooterMode,
  align: PageNumberAlign,
  pageNumber: number,
  totalPages: number,
  spreadSide: 'single' | 'left' | 'right'
): FixedBadgeLayout {
  if (mode === 'hidden') {
    return { visible: false, text: '', position: 'right' };
  }
  const position: 'left' | 'center' | 'right' =
    align === 'center' ? 'center' : spreadSide === 'left' ? 'left' : 'right';

  if (mode === 'detailed') {
    const safeTotal = Math.max(1, totalPages);
    const pct = Math.max(1, Math.min(100, Math.round((pageNumber / safeTotal) * 100)));
    return {
      visible: true,
      text: `Page ${pageNumber} of ${safeTotal} · ${pct}%`,
      position,
    };
  }

  return {
    visible: true,
    text: String(pageNumber),
    position,
  };
}
