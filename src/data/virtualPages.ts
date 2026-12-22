import type { ChapterContent, ChapterPageSpan, VirtualBookPageMap } from '../types/reader';

/**
 * Computes print-equivalent virtual book pages for reflowable e-books (EPUB, MOBI, AZW3,
 * FB2, DOCX, RTF, HTML, MD, TXT, XPS).
 * - Uses embedded EPUB `<pageList>` print page counts when they cover at least half the chapters.
 * - Otherwise estimates standard paperback density (~250 words or ~1,450 chars per page + images/tables).
 */
export function computeVirtualBookPageMap(
  chapters: ChapterContent[],
  epubPageListCounts?: Map<number, number>
): VirtualBookPageMap {
  if (chapters.length === 0) {
    return { totalBookPages: 0, source: 'estimated', spans: [] };
  }

  let usePageList = false;
  if (epubPageListCounts && epubPageListCounts.size > 0) {
    let covered = 0;
    let totalList = 0;
    for (const ch of chapters) {
      const cnt = epubPageListCounts.get(ch.index);
      if (cnt && cnt > 0) {
        covered += 1;
        totalList += cnt;
      }
    }
    if (
      (covered >= Math.ceil(chapters.length * 0.5) && totalList > chapters.length) ||
      (covered >= 1 && totalList >= Math.max(10, chapters.length * 2))
    ) {
      usePageList = true;
    }
  }

  const spans: ChapterPageSpan[] = [];
  let cursor = 1;

  for (const ch of chapters) {
    let pageCount = 1;
    if (usePageList && epubPageListCounts) {
      const fromList = epubPageListCounts.get(ch.index);
      if (fromList && fromList > 0) {
        pageCount = Math.max(1, fromList);
      } else {
        pageCount = Math.min(2, estimateChapterPages(ch));
      }
    } else {
      pageCount = estimateChapterPages(ch);
    }

    const startPage = cursor;
    const endPage = cursor + pageCount - 1;
    spans.push({ chapterIndex: ch.index, startPage, endPage, pageCount });
    cursor = endPage + 1;
  }

  return {
    totalBookPages: Math.max(1, cursor - 1),
    source: usePageList ? 'epub-pagelist' : 'estimated',
    spans,
  };
}

function estimateChapterPages(ch: ChapterContent): number {
  const text = ch.plainText || '';
  const words = text ? text.split(/\s+/).filter(Boolean).length : 0;
  const chars = text.length;
  const mediaMatches = ch.html.match(/<(img|svg|table)\b/gi);
  const mediaCount = mediaMatches ? mediaMatches.length : 0;
  return Math.max(1, Math.round(Math.max(words / 240, chars / 1400) + mediaCount * 0.95));
}

function resolveAnchorPages(
  spans: ChapterPageSpan[],
  anchorOffsets?: Map<string, number>
): Record<string, number> | undefined {
  if (!anchorOffsets || anchorOffsets.size === 0) return undefined;
  const spanByChapter = new Map<number, ChapterPageSpan>();
  for (const s of spans) spanByChapter.set(s.chapterIndex, s);
  const out: Record<string, number> = {};
  for (const [key, offset] of anchorOffsets.entries()) {
    const hashIdx = key.indexOf('#');
    if (hashIdx <= 0) continue;
    const chIdx = Number(key.slice(0, hashIdx));
    const span = spanByChapter.get(chIdx);
    if (!span) continue;
    const clampedOffset = Math.max(0, Math.min(span.pageCount - 1, Math.round(offset)));
    out[key] = span.startPage + clampedOffset;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function buildMeasuredBookPageMap(
  chapters: ChapterContent[],
  measuredHeights: Map<number, number>,
  pageViewportSize: number,
  fallbackMap?: VirtualBookPageMap,
  anchorOffsets?: Map<string, number>
): VirtualBookPageMap {
  if (chapters.length === 0) {
    return { totalBookPages: 0, source: 'estimated', spans: [] };
  }

  const unit = Math.max(320, pageViewportSize);
  const spans: ChapterPageSpan[] = [];
  let cursor = 1;

  for (const ch of chapters) {
    const rawH = measuredHeights.get(ch.index);
    const pageCount =
      rawH !== undefined && rawH > 0
        ? Math.max(1, Math.ceil(Math.max(1, rawH - 32) / unit))
        : (fallbackMap?.spans.find((s) => s.chapterIndex === ch.index)?.pageCount ??
          estimateChapterPages(ch));
    const startPage = cursor;
    const endPage = cursor + pageCount - 1;
    spans.push({ chapterIndex: ch.index, startPage, endPage, pageCount });
    cursor = endPage + 1;
  }

  return {
    totalBookPages: Math.max(1, cursor - 1),
    source: measuredHeights.size > 0 ? 'measured' : (fallbackMap?.source ?? 'estimated'),
    spans,
    anchorPages: resolveAnchorPages(spans, anchorOffsets),
  };
}

export function updateBookPageMapWithChapterCounts(
  chapters: ChapterContent[],
  exactCounts: Map<number, number>,
  fallbackMap?: VirtualBookPageMap,
  anchorOffsets?: Map<string, number>
): VirtualBookPageMap {
  if (chapters.length === 0) {
    return { totalBookPages: 0, source: 'estimated', spans: [] };
  }

  const spans: ChapterPageSpan[] = [];
  let cursor = 1;

  for (const ch of chapters) {
    const exact = exactCounts.get(ch.index);
    const pageCount =
      exact !== undefined && exact > 0
        ? Math.max(1, Math.round(exact))
        : (fallbackMap?.spans.find((s) => s.chapterIndex === ch.index)?.pageCount ??
          estimateChapterPages(ch));
    const startPage = cursor;
    const endPage = cursor + pageCount - 1;
    spans.push({ chapterIndex: ch.index, startPage, endPage, pageCount });
    cursor = endPage + 1;
  }

  return {
    totalBookPages: Math.max(1, cursor - 1),
    source: exactCounts.size > 0 ? 'measured' : (fallbackMap?.source ?? 'estimated'),
    spans,
    anchorPages: resolveAnchorPages(spans, anchorOffsets),
  };
}

export function chapterStartBookPage(map: VirtualBookPageMap, chapterIndex: number): number {
  const span = map.spans.find((s) => s.chapterIndex === chapterIndex);
  return span ? span.startPage : Math.max(1, Math.min(map.totalBookPages, chapterIndex));
}

export function tocItemBookPage(
  map: VirtualBookPageMap,
  chapterIndex: number,
  anchor?: string
): number {
  if (anchor) {
    const exact = map.anchorPages?.[`${chapterIndex}#${anchor}`];
    if (exact !== undefined && exact > 0) return exact;
  }
  return chapterStartBookPage(map, chapterIndex);
}

export function chapterOffsetToBookPage(
  map: VirtualBookPageMap,
  chapterIndex: number,
  ratioInChapter: number
): number {
  const span = map.spans.find((s) => s.chapterIndex === chapterIndex);
  if (!span) return Math.max(1, Math.min(map.totalBookPages, chapterIndex));
  if (span.pageCount <= 1) return span.startPage;
  const clamped = Math.max(0, Math.min(1, ratioInChapter));
  const offset = Math.round(clamped * (span.pageCount - 1));
  return Math.max(span.startPage, Math.min(span.endPage, span.startPage + offset));
}

export function bookPageToChapterTarget(
  map: VirtualBookPageMap,
  targetBookPage: number
): { chapterIndex: number; intraChapterRatio: number } {
  const clamped = Math.max(1, Math.min(map.totalBookPages, Math.round(targetBookPage)));
  for (const span of map.spans) {
    if (clamped >= span.startPage && clamped <= span.endPage) {
      const intraChapterRatio =
        span.pageCount <= 1 ? 0 : (clamped - span.startPage) / (span.pageCount - 1);
      return {
        chapterIndex: span.chapterIndex,
        intraChapterRatio: Math.max(0, Math.min(1, intraChapterRatio)),
      };
    }
  }
  const last = map.spans[map.spans.length - 1];
  return { chapterIndex: last ? last.chapterIndex : 1, intraChapterRatio: 0 };
}

const MAX_BOOK_PAGE_CACHE = 48;
const bookPageMapCache = new Map<string, VirtualBookPageMap>();

export function getCachedBookPageMap(layoutKey: string): VirtualBookPageMap | undefined {
  const hit = bookPageMapCache.get(layoutKey);
  if (!hit) return undefined;
  // Refresh insertion order for lightweight LRU behavior
  bookPageMapCache.delete(layoutKey);
  bookPageMapCache.set(layoutKey, hit);
  return hit;
}

export function setCachedBookPageMap(layoutKey: string, map: VirtualBookPageMap): void {
  if (bookPageMapCache.has(layoutKey)) {
    bookPageMapCache.delete(layoutKey);
  } else if (bookPageMapCache.size >= MAX_BOOK_PAGE_CACHE) {
    const oldest = bookPageMapCache.keys().next().value;
    if (oldest !== undefined) bookPageMapCache.delete(oldest);
  }
  bookPageMapCache.set(layoutKey, map);
}

export function clearBookPageMapCache(docId?: string): void {
  if (!docId) {
    bookPageMapCache.clear();
    return;
  }
  const prefix = `${docId}|`;
  for (const key of Array.from(bookPageMapCache.keys())) {
    if (key.startsWith(prefix)) bookPageMapCache.delete(key);
  }
}
