import { describe, expect, it } from 'vitest';
import {
  classifyWordCefr,
  meetsCefrThreshold,
  normalizeLemma,
  shadeHtmlWithCefr,
} from '../data/cefrLexicon';
import { hitTestAnnotationAtPoint, mergeLineRects } from '../data/highlightRects';
import { lookupWord } from '../data/offlineDictionary';
import {
  applyReflowHighlights,
  applySearchHighlights,
  applyTtsSentenceHighlight,
  splitReadAloudSentences,
} from '../data/reflowHighlights';
import { findTtsSentenceRangeInElement } from '../data/ttsRangeFinder';
import { TTS_ENGINE_CATALOG, resolveActiveTtsEngine } from '../data/ttsEngines';
import {
  bookPageToChapterTarget,
  buildMeasuredBookPageMap,
  chapterOffsetToBookPage,
  clearBookPageMapCache,
  computeVirtualBookPageMap,
  getCachedBookPageMap,
  setCachedBookPageMap,
  tocItemBookPage,
  updateBookPageMapWithChapterCounts,
} from '../data/virtualPages';
import { parseApiKeys } from '../platform/aiClient';
import { encodeFloat32WavBlob } from '../platform/localTtsEngine';
import { DEFAULT_SETTINGS, type Annotation, type ChapterContent } from '../types/reader';

describe('CEFR lexicon and HTML shading', () => {
  it('classifies lemmas and thresholds accurately', () => {
    expect(normalizeLemma('principles')).toBe('principle');
    expect(normalizeLemma('cohesively')).toBe('cohesive');
    expect(classifyWordCefr('ubiquitous')).toBe('C2');
    expect(classifyWordCefr('perception')).toBe('C1');
    expect(classifyWordCefr('the')).toBe('A1');
    expect(meetsCefrThreshold('C1', 'B2')).toBe(true);
    expect(meetsCefrThreshold('B1', 'B2')).toBe(false);
    expect(meetsCefrThreshold('C2', 'off')).toBe(false);
  });

  it('wraps qualifying words while leaving code, pre, and mark highlights untouched', () => {
    const input =
      '<p>Good <mark class="reflow-hl color-amber">perception</mark> avoids cluttered UI and <code>typography</code>.</p>';
    const shaded = shadeHtmlWithCefr(input, 'B2');

    expect(shaded).toContain('data-word="cluttered"');
    expect(shaded).toContain('<mark class="reflow-hl color-amber">perception</mark>');
    expect(shaded).toContain('<code>typography</code>');
    expect(shaded).not.toContain('data-word="typography"');
  });
});

describe('applyReflowHighlights', () => {
  it('paints matching quotes inline with semantic color classes and escapes titles', () => {
    const anns: Annotation[] = [
      {
        id: 'ann-1',
        docId: 'doc-1',
        docTitle: 'Book',
        page: 1,
        quote: 'quiet reading desk',
        note: 'Key "design" goal',
        color: 'sage',
        createdAt: 1,
      },
    ];
    const html = '<p>A quiet reading desk improves focus. <code>quiet reading desk</code></p>';
    const out = applyReflowHighlights(html, anns);

    expect(out).toContain('<mark class="reflow-hl color-sage"');
    expect(out).toContain('data-ann-id="ann-1"');
    expect(out).toContain('<code>quiet reading desk</code>');
  });
});

describe('offlineDictionary', () => {
  it('returns instant offline definitions with IPA, POS, and CEFR tag', async () => {
    const res = await lookupWord('perception');
    expect(res.source).toBe('offline');
    expect(res.cefr).toBe('C1');
    expect(res.pos).toBe('noun');
    expect(res.ipa).toBe('/pərˈsɛp.ʃən/');
    expect(res.definition.length).toBeGreaterThan(10);
  });
});

describe('highlightRects and search highlights', () => {
  it('merges adjacent same-line rects and filters degenerate blank boxes', () => {
    const merged = mergeLineRects([
      { x: 0.1, y: 0.2, w: 0.15, h: 0.025 },
      { x: 0.255, y: 0.201, w: 0.12, h: 0.025 },
      { x: 0.5, y: 0.2, w: 0.001, h: 0.025 }, // too narrow
      { x: 0.1, y: 0.25, w: 0.8, h: 0.45 }, // overly tall blank box
      { x: 0.1, y: 0.3, w: 0.2, h: 0.025 },
    ]);

    expect(merged).toHaveLength(2);
    expect(merged[0].x).toBeCloseTo(0.1, 3);
    expect(merged[0].w).toBeCloseTo(0.275, 3);
    expect(merged[1].y).toBeCloseTo(0.3, 3);
  });

  it('hit-tests normalized points against saved highlight quads', () => {
    const anns: Annotation[] = [
      {
        id: 'ann-a',
        docId: 'doc-1',
        docTitle: 'PDF',
        page: 1,
        quote: 'alpha',
        note: '',
        color: 'amber',
        rects: [{ x: 0.2, y: 0.3, w: 0.25, h: 0.03 }],
        createdAt: 1,
      },
    ];
    expect(hitTestAnnotationAtPoint(anns, 0.25, 0.31)?.id).toBe('ann-a');
    expect(hitTestAnnotationAtPoint(anns, 0.197, 0.31)?.id).toBe('ann-a'); // within padding
    expect(hitTestAnnotationAtPoint(anns, 0.8, 0.8)).toBeNull();
  });

  it('wraps search hits and marks the active occurrence in reflowable HTML', () => {
    const html = '<p>Calm reading makes calm focus. <style>.calm{}</style></p>';
    const out = applySearchHighlights(html, 'calm', 2);

    expect(out).toContain('<mark class="search-hit">Calm</mark>');
    expect(out).toContain('<mark class="search-hit active">calm</mark>');
    expect(out).toContain('<style>.calm{}</style>');
    expect(out).not.toContain('<mark class="search-hit">calm</mark>{}');
  });

  it('parses comma/newline/semicolon-separated API keys for automatic rotation', () => {
    expect(parseApiKeys('sk-one, sk-two\nsk-three; sk-four')).toEqual([
      'sk-one',
      'sk-two',
      'sk-three',
      'sk-four',
    ]);
    expect(parseApiKeys('   ')).toEqual([]);
  });

  it('highlights the active Read Aloud sentence while skipping style tags', () => {
    const html = '<p>First sentence here. Calm reading helps deep focus. <style>.calm{}</style></p>';
    const out = applyTtsSentenceHighlight(html, 'Calm reading helps deep focus.');
    expect(out).toContain('<mark class="tts-reading-span">Calm reading helps deep focus.</mark>');
    expect(out).toContain('<style>.calm{}</style>');
  });
});

describe('virtualPages and TTS engine catalogue', () => {
  it('computes estimated virtual book pages and converts chapter offsets bidirectionally', () => {
    const longText = Array.from({ length: 1250 }, () => 'reading').join(' '); // ~5 pages
    const chapters: ChapterContent[] = [
      { index: 1, id: 'c1', title: 'Cover', html: '<img src="a.png"/>', plainText: '' },
      { index: 2, id: 'c2', title: 'Ch1', html: `<p>${longText}</p>`, plainText: longText },
      { index: 3, id: 'c3', title: 'Ch2', html: `<p>${longText}</p>`, plainText: longText },
    ];
    const map = computeVirtualBookPageMap(chapters);
    expect(map.source).toBe('estimated');
    expect(map.totalBookPages).toBeGreaterThan(10);
    const midBookPage = chapterOffsetToBookPage(map, 2, 0.5);
    const target = bookPageToChapterTarget(map, midBookPage);
    expect(target.chapterIndex).toBe(2);
    expect(target.intraChapterRatio).toBeGreaterThan(0.3);
    expect(target.intraChapterRatio).toBeLessThan(0.7);
  });

  it('uses EPUB pageList print-page counts when provided', () => {
    const chapters: ChapterContent[] = [
      { index: 1, id: 'c1', title: 'Ch1', html: '<p>Short</p>', plainText: 'Short' },
      { index: 2, id: 'c2', title: 'Ch2', html: '<p>Short</p>', plainText: 'Short' },
    ];
    const counts = new Map<number, number>([
      [1, 12],
      [2, 24],
    ]);
    const map = computeVirtualBookPageMap(chapters, counts);
    expect(map.source).toBe('epub-pagelist');
    expect(map.totalBookPages).toBe(36);
    expect(bookPageToChapterTarget(map, 13).chapterIndex).toBe(2);
  });

  it('exposes the 3 built-in voice engines (System, Piper, Kokoro) and migrates legacy configs', () => {
    const ids = TTS_ENGINE_CATALOG.map((e) => e.id);
    expect(ids).toEqual(['system', 'piper', 'kokoro']);
    expect(
      resolveActiveTtsEngine({
        mode: 'local-neural',
        endpointUrl: 'http://localhost:5000/v1/audio/speech',
        model: 'piper',
        voice: 'en_US-lessac-medium',
      })
    ).toBe('piper');
    expect(
      resolveActiveTtsEngine({
        mode: 'local-neural',
        endpointUrl: 'http://localhost:8000/v1/audio/speech',
        model: 'kitten-tts',
        voice: 'expr-voice-2-f',
      })
    ).toBe('kokoro');
    expect(
      resolveActiveTtsEngine({
        mode: 'local-neural',
        endpointUrl: 'https://api.openai.com/v1/audio/speech',
        model: 'tts-1',
        voice: 'alloy',
      })
    ).toBe('kokoro');
    expect(
      resolveActiveTtsEngine({
        mode: 'browser',
        endpointUrl: '',
        model: 'system',
        voice: '',
      })
    ).toBe('system');
  });

  it('builds measured screen-page maps that reflow with viewport height and fallback safely', () => {
    const chapters: ChapterContent[] = [
      { index: 1, id: 'c1', title: 'Ch1', html: '<p>One</p>', plainText: 'One' },
      { index: 2, id: 'c2', title: 'Ch2', html: '<p>Two</p>', plainText: 'Two' },
      { index: 3, id: 'c3', title: 'Ch3', html: '<p>Three</p>', plainText: 'Three' },
    ];
    const fallback = computeVirtualBookPageMap(chapters);
    const heights = new Map<number, number>([
      [1, 600], // ~1 page at 700px unit
      [2, 2400], // ceil((2400-32)/700) = 4 pages at 700px unit
    ]);
    const normalMap = buildMeasuredBookPageMap(chapters, heights, 700, fallback);
    expect(normalMap.source).toBe('measured');
    expect(normalMap.spans[0].pageCount).toBe(1);
    expect(normalMap.spans[1].pageCount).toBe(4);
    expect(normalMap.spans[2].pageCount).toBe(1); // unmeasured fallback
    expect(normalMap.totalBookPages).toBe(6);

    // Smaller viewport (or taller rendered font) dynamically increases page count
    const tallerHeights = new Map<number, number>([
      [1, 900],
      [2, 3600],
    ]);
    const biggerFontMap = buildMeasuredBookPageMap(chapters, tallerHeights, 700, fallback);
    expect(biggerFontMap.totalBookPages).toBeGreaterThan(normalMap.totalBookPages);
  });

  it('encodes valid PCM WAV blobs', async () => {
    const samples = new Float32Array([0, 0.5, -0.5, 0.25]);
    const blob = encodeFloat32WavBlob(samples, 24000);
    expect(blob.type).toBe('audio/wav');
    expect(blob.size).toBe(44 + samples.length * 2);
    const header = new Uint8Array(await blob.arrayBuffer());
    expect(String.fromCharCode(...header.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...header.slice(8, 12))).toBe('WAVE');
  });

  it('updates book page map with exact CSS multi-column chapter counts and defaults to book pages', () => {
    expect(DEFAULT_SETTINGS.ebookReadingMode).toBe('paginated');
    expect(DEFAULT_SETTINGS.arrowNavMode).toBe('page');

    const chapters: ChapterContent[] = [
      { index: 1, id: 'c1', title: 'Ch1', html: '<p>One</p>', plainText: 'One' },
      { index: 2, id: 'c2', title: 'Ch2', html: '<p>Two</p>', plainText: 'Two' },
      { index: 3, id: 'c3', title: 'Ch3', html: '<p>Three</p>', plainText: 'Three' },
    ];
    const fallback = computeVirtualBookPageMap(chapters);
    const exact = new Map<number, number>([
      [1, 3],
      [2, 5],
    ]);
    const updated = updateBookPageMapWithChapterCounts(chapters, exact, fallback);
    expect(updated.source).toBe('measured');
    expect(updated.totalBookPages).toBe(9);
    expect(updated.spans[0]).toMatchObject({ startPage: 1, endPage: 3, pageCount: 3 });
    expect(updated.spans[1]).toMatchObject({ startPage: 4, endPage: 8, pageCount: 5 });
    expect(updated.spans[2]).toMatchObject({ startPage: 9, endPage: 9, pageCount: 1 });

    // Stepping col 0..pageCount-1 produces strictly consecutive +1 page numbers with zero skips
    const ch2Span = updated.spans[1];
    const seq = Array.from({ length: ch2Span.pageCount }, (_, col) =>
      chapterOffsetToBookPage(updated, 2, col / Math.max(1, ch2Span.pageCount - 1))
    );
    expect(seq).toEqual([4, 5, 6, 7, 8]);

    // Sub-section #anchor TOC items resolve to their exact mid-chapter book page
    const anchors = new Map<string, number>([
      ['1#sec1-2', 2],
      ['2#sec2-3', 3],
    ]);
    const withAnchors = updateBookPageMapWithChapterCounts(chapters, exact, fallback, anchors);
    expect(tocItemBookPage(withAnchors, 1)).toBe(1);
    expect(tocItemBookPage(withAnchors, 1, 'sec1-2')).toBe(3);
    expect(tocItemBookPage(withAnchors, 2)).toBe(4);
    expect(tocItemBookPage(withAnchors, 2, 'sec2-3')).toBe(7);
    expect(tocItemBookPage(withAnchors, 2, 'missing')).toBe(4);
  });

  it('splits Read Aloud sentences without breaking decimals, abbreviations, or CJK', () => {
    expect(splitReadAloudSentences('Section 1.2: Mid-Chapter Anchor. Next sentence!')).toEqual([
      'Section 1.2: Mid-Chapter Anchor.',
      'Next sentence!',
    ]);
    expect(splitReadAloudSentences('Dr. Smith met Mr. Jones at 3.14 p.m. in Ch. 2.')).toEqual([
      'Dr. Smith met Mr. Jones at 3.14 p.m. in Ch. 2.',
    ]);
    expect(splitReadAloudSentences('静かに読む。次の文です！最後の質問？')).toEqual([
      '静かに読む。',
      '次の文です！',
      '最後の質問？',
    ]);
    const longRun = Array.from({ length: 80 }, () => 'reading').join(' ');
    const chunks = splitReadAloudSentences(longRun);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => c.length <= 320)).toBe(true);
  });

  it('highlights spoken sentences across inline HTML tags like <em> and CEFR spans', () => {
    const html = '<p>Calm <em>reading</em> helps <span class="cefr-word">deep</span> focus.</p>';
    const highlighted = applyTtsSentenceHighlight(html, 'Calm reading helps deep focus.');
    expect(highlighted).toContain('<mark class="tts-reading-span">Calm </mark>');
    expect(highlighted).toContain('<mark class="tts-reading-span">reading</mark>');
    expect(highlighted).toContain('<mark class="tts-reading-span">deep</mark>');
  });

  it('finds non-mutating DOM ranges across inline tags via findTtsSentenceRangeInElement', () => {
    const container = document.createElement('div');
    container.innerHTML =
      '<p>Calm <em>reading</em> helps <span class="cefr-word">deep</span> focus.</p>';
    const beforeHtml = container.innerHTML;
    const range = findTtsSentenceRangeInElement(container, 'Calm reading helps deep focus.');
    expect(range).not.toBeNull();
    expect(range?.toString().replace(/\s+/g, ' ').trim()).toBe('Calm reading helps deep focus.');
    expect(container.innerHTML).toBe(beforeHtml);
  });

  it('caches virtual book page maps per layout signature and supports selective clearing and LRU cap', () => {
    clearBookPageMapCache();
    const mapA = {
      source: 'estimated' as const,
      totalBookPages: 34,
      spans: [{ chapterIndex: 1, startPage: 1, endPage: 34, pageCount: 34 }],
    };
    const mapB = {
      source: 'estimated' as const,
      totalBookPages: 120,
      spans: [{ chapterIndex: 1, startPage: 1, endPage: 120, pageCount: 120 }],
    };
    setCachedBookPageMap('doc-a|600|500', mapA);
    setCachedBookPageMap('doc-b|600|500', mapB);
    expect(getCachedBookPageMap('doc-a|600|500')?.totalBookPages).toBe(34);
    expect(getCachedBookPageMap('doc-b|600|500')?.totalBookPages).toBe(120);

    clearBookPageMapCache('doc-a');
    expect(getCachedBookPageMap('doc-a|600|500')).toBeUndefined();
    expect(getCachedBookPageMap('doc-b|600|500')?.totalBookPages).toBe(120);

    // LRU cap of 48 evicts oldest untouched entry
    for (let i = 0; i < 48; i++) {
      setCachedBookPageMap(`doc-lru-${i}|600|500`, mapA);
    }
    expect(getCachedBookPageMap('doc-b|600|500')).toBeUndefined();
    expect(getCachedBookPageMap('doc-lru-47|600|500')?.totalBookPages).toBe(34);
    clearBookPageMapCache();
  });
});
