import { initKf8File, initMobiFile } from '@lingo-reader/mobi-parser';
import type {
  ChapterContent,
  DocumentFormat,
  DocumentIntegrityReport,
  ReaderDocument,
  TocItem,
} from '../types/reader';
import { decodeTextSmart, hasVisibleContent, safeDecodeUri, sanitizeEbookHtml } from './integrity';

function decompressPalmdocLz77(input: Uint8Array): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < input.length) {
    const c = input[i++];
    if (c === 0 || (c >= 0x09 && c <= 0x7f)) {
      out.push(c);
    } else if (c >= 0x01 && c <= 0x08) {
      for (let j = 0; j < c && i < input.length; j++) out.push(input[i++]);
    } else if (c >= 0x80 && c <= 0xbf) {
      if (i >= input.length) break;
      const next = input[i++];
      const combined = ((c << 8) | next) & 0x3fff;
      const distance = combined >> 3;
      const length = (combined & 0x07) + 3;
      if (distance > 0 && distance <= out.length) {
        for (let k = 0; k < length; k++) {
          out.push(out[out.length - distance]);
        }
      }
    } else {
      // 0xc0..0xff: space followed by (c ^ 0x80)
      out.push(0x20, c ^ 0x80);
    }
  }
  return new Uint8Array(out);
}

/**
 * Recovers DRM-free legacy PalmDOC / EXTH-less MOBI files directly from PDB records
 * when `@lingo-reader/mobi-parser` throws (e.g., missing EXTH metadata table).
 */
function parseLegacyPalmdocFallback(options: {
  docId: string;
  bytes: Uint8Array;
  fileName: string;
  fallbackTitle: string;
  format: Extract<DocumentFormat, 'mobi' | 'azw3'>;
  path?: string;
}): ReaderDocument | null {
  const { docId, bytes, fileName, fallbackTitle, format, path } = options;
  if (bytes.length < 100) return null;

  const sig = String.fromCharCode(...bytes.subarray(60, 68));
  if (sig !== 'BOOKMOBI' && sig !== 'TEXtREAd') return null;

  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const numRecords = dv.getUint16(76, false);
  if (numRecords < 2 || 78 + numRecords * 8 > bytes.length) return null;

  const offsets: number[] = [];
  for (let i = 0; i < numRecords; i++) {
    offsets.push(dv.getUint32(78 + i * 8, false));
  }
  const rec0Start = offsets[0];
  const rec0End = offsets[1];
  if (rec0Start + 16 > bytes.length || rec0End <= rec0Start || rec0End > bytes.length) return null;

  const rec0 = new DataView(bytes.buffer, bytes.byteOffset + rec0Start, rec0End - rec0Start);
  const compression = rec0.getUint16(0, false);
  const encryption = rec0.getUint16(12, false);
  if (encryption !== 0) {
    throw new Error(
      `This ${format.toUpperCase()} file appears to be DRM-protected. Varead can only open DRM-free e-books.`
    );
  }
  if (compression !== 1 && compression !== 2) return null;

  const textRecordCount = Math.min(rec0.getUint16(8, false), numRecords - 1);
  if (textRecordCount <= 0) return null;

  let title = fallbackTitle;
  if (rec0End - rec0Start >= 92) {
    const magic = String.fromCharCode(...bytes.subarray(rec0Start + 16, rec0Start + 20));
    if (magic === 'MOBI') {
      const tOff = rec0.getUint32(84, false);
      const tLen = rec0.getUint32(88, false);
      if (tOff > 0 && tLen > 0 && rec0Start + tOff + tLen <= rec0End) {
        const parsedTitle = decodeTextSmart(bytes.subarray(rec0Start + tOff, rec0Start + tOff + tLen)).trim();
        if (parsedTitle) title = parsedTitle;
      }
    }
  }

  const chunks: Uint8Array[] = [];
  let totalLen = 0;
  for (let r = 1; r <= textRecordCount; r++) {
    const start = offsets[r];
    const end = r + 1 < offsets.length ? offsets[r + 1] : bytes.length;
    if (start >= end || end > bytes.length) continue;
    const rawSlice = bytes.subarray(start, end);
    const decoded = compression === 2 ? decompressPalmdocLz77(rawSlice) : rawSlice;
    chunks.push(decoded);
    totalLen += decoded.byteLength;
  }
  if (totalLen === 0) return null;

  const combined = new Uint8Array(totalLen);
  let cursor = 0;
  for (const c of chunks) {
    combined.set(c, cursor);
    cursor += c.byteLength;
  }
  const decodedText = decodeTextSmart(combined).trim();
  if (!decodedText) return null;

  const looksHtml = /<(html|body|p|div|h[1-6]|br)\b/i.test(decodedText);
  const rawHtml = looksHtml
    ? decodedText
    : decodedText
        .split(/\n{2,}/)
        .map((p) => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`)
        .join('\n');
  const cleanHtml = sanitizeEbookHtml(rawHtml);
  const tmpDoc = new DOMParser().parseFromString(cleanHtml, 'text/html');
  const plainText = (tmpDoc.body.textContent || '').replace(/\s+/g, ' ').trim();
  if (!plainText) return null;

  return {
    id: docId,
    title,
    fileName,
    format,
    path,
    totalPages: 1,
    toc: [{ id: `${format}-legacy-toc-1`, label: title, page: 1, level: 0 }],
    chapters: [{ index: 1, id: `${format}-ch-1`, title, html: cleanHtml, plainText }],
    pageTexts: [plainText],
    cleanupUrls: [],
    integrity: {
      status: 'recovered',
      warnings: [`Recovered legacy PalmDOC/${format.toUpperCase()} without EXTH metadata header.`],
      expectedSections: 1,
      loadedSections: 1,
      detectedFormat: format,
    },
    loadedAt: Date.now(),
  };
}

function extractAnchorFromSelector(selector?: string): string | undefined {
  if (!selector) return undefined;
  const hashMatch = selector.match(/#([A-Za-z0-9_.:-]+)/);
  if (hashMatch) return hashMatch[1];
  const idMatch = selector.match(/id\s*=\s*["']([^"']+)["']/i);
  if (idMatch) return idMatch[1];
  return undefined;
}

function stripEmbeddedChromeAndRewriteLinks(
  rawHtml: string,
  pageIndex: number,
  spineIdToPage: Map<string, number>,
  resolveHref: (href: string) => { id: string; selector: string } | undefined
): { html: string; plainText: string } {
  const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
  doc
    .querySelectorAll('style, script, iframe, object, embed, link[rel="stylesheet"]')
    .forEach((el) => el.remove());

  doc.querySelectorAll('a[href]').forEach((a) => {
    const rawHref = (a.getAttribute('href') || '').trim();
    if (!rawHref) return;
    if (/^(https?:|mailto:|tel:)/i.test(rawHref)) {
      if (/^https?:/i.test(rawHref)) {
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
      }
      return;
    }
    if (rawHref.startsWith('#')) {
      const frag = safeDecodeUri(rawHref.slice(1).trim());
      a.setAttribute('data-varead-page', String(pageIndex));
      if (frag) a.setAttribute('data-varead-anchor', frag);
      a.setAttribute('href', `#${frag}`);
      return;
    }
    try {
      const resolved = resolveHref(rawHref);
      const targetPage = resolved ? spineIdToPage.get(resolved.id) : undefined;
      if (targetPage !== undefined) {
        a.setAttribute('data-varead-page', String(targetPage));
        const anchor = extractAnchorFromSelector(resolved?.selector);
        if (anchor) a.setAttribute('data-varead-anchor', anchor);
        a.setAttribute('href', `#varead-p-${targetPage}`);
      } else {
        a.setAttribute('href', '#');
        a.setAttribute('data-varead-broken', 'true');
      }
    } catch {
      a.setAttribute('href', '#');
      a.setAttribute('data-varead-broken', 'true');
    }
  });

  const cleanHtml = sanitizeEbookHtml(doc.body.innerHTML);
  const plainText = (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
  return { html: cleanHtml, plainText };
}

/**
 * Parses MOBI, PRC, AZW, AZW3, and KF8 e-books using @lingo-reader/mobi-parser.
 * - Preserves embedded `blob:` images via shared `sanitizeEbookHtml`.
 * - Isolates per-chapter errors and rewrites internal links to stay inside Varead.
 */
export async function parseMobiOrAzw3Bytes(options: {
  docId: string;
  bytes: Uint8Array;
  fileName: string;
  fallbackTitle: string;
  format: Extract<DocumentFormat, 'mobi' | 'azw3'>;
  path?: string;
}): Promise<ReaderDocument> {
  const { docId, bytes, fileName, fallbackTitle, format, path } = options;
  const warnings: string[] = [];

  let parser: Awaited<ReturnType<typeof initMobiFile>> | Awaited<ReturnType<typeof initKf8File>>;
  try {
    if (format === 'azw3') {
      try {
        parser = await initKf8File(bytes);
      } catch {
        parser = await initMobiFile(bytes);
        warnings.push('KF8 parser fell back to MOBI engine.');
      }
    } else {
      try {
        parser = await initMobiFile(bytes);
      } catch {
        parser = await initKf8File(bytes);
        warnings.push('MOBI parser fell back to KF8 engine.');
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/drm|encrypt|cipher/i.test(msg)) {
      throw new Error(
        `This ${format.toUpperCase()} file appears to be DRM-protected. Varead can only open DRM-free e-books.`
      );
    }
    const recovered = parseLegacyPalmdocFallback(options);
    if (recovered) return recovered;
    throw new Error(`Could not parse ${format.toUpperCase()} file: ${msg}`);
  }

  const meta = parser.getMetadata();
  const title = meta.title?.trim() || fallbackTitle;
  const author =
    Array.isArray(meta.author) && meta.author.length > 0 ? meta.author.join(', ') : undefined;
  const spine = parser.getSpine();

  // Pass 1: Load raw chapters with per-chapter error isolation
  const rawChapters: Array<{ id: string; html: string; index: number; title: string }> = [];
  const spineIdToPage = new Map<string, number>();
  let skippedCount = 0;

  for (let i = 0; i < spine.length; i++) {
    const item = spine[i];
    try {
      const processed = parser.loadChapter(item.id);
      if (!processed?.html) continue;

      const tmpDoc = new DOMParser().parseFromString(processed.html, 'text/html');
      const tmpText = (tmpDoc.body.textContent || '').replace(/\s+/g, ' ').trim();
      if (!hasVisibleContent(processed.html, tmpText)) continue;

      const chapterIndex = rawChapters.length + 1;
      const heading =
        tmpDoc.querySelector('h1, h2, h3')?.textContent?.trim() || `Section ${chapterIndex}`;

      spineIdToPage.set(item.id, chapterIndex);
      rawChapters.push({ id: item.id, html: processed.html, index: chapterIndex, title: heading });
    } catch {
      skippedCount += 1;
      warnings.push(`Skipped unreadable ${format.toUpperCase()} section #${i + 1}.`);
    }
  }

  // Prepend standalone cover image if present and not already shown in chapter 1
  try {
    const coverUrl = parser.getCoverImage?.();
    if (
      coverUrl &&
      /^(blob:|data:|https?:)/i.test(coverUrl) &&
      (rawChapters.length === 0 || !rawChapters[0].html.includes(coverUrl))
    ) {
      for (const [k, v] of spineIdToPage.entries()) spineIdToPage.set(k, v + 1);
      for (const ch of rawChapters) ch.index += 1;
      rawChapters.unshift({
        id: '__cover__',
        html: `<figure><img src="${coverUrl.replace(/"/g, '&quot;')}" alt="Book cover" loading="lazy"/></figure>`,
        index: 1,
        title: 'Cover',
      });
    }
  } catch {
    // Cover optional
  }

  if (rawChapters.length === 0) {
    parser.destroy();
    throw new Error(`No readable chapters found inside this ${format.toUpperCase()} file.`);
  }

  // Pass 2: Rewrite internal links & sanitize with blob-preserving config
  const chapters: ChapterContent[] = [];
  const pageTexts: string[] = [];

  for (const raw of rawChapters) {
    const { html, plainText } = stripEmbeddedChromeAndRewriteLinks(
      raw.html,
      raw.index,
      spineIdToPage,
      (href) => {
        try {
          return parser.resolveHref(href);
        } catch {
          return undefined;
        }
      }
    );
    chapters.push({
      index: raw.index,
      id: `${format}-ch-${raw.index}`,
      title: raw.title,
      html,
      plainText,
    });
    pageTexts.push(plainText);
  }

  const toc: TocItem[] = [];
  try {
    const rawToc = parser.getToc();
    const walkToc = (items: typeof rawToc, level: number) => {
      items.forEach((entry, idx) => {
        let resolved: { id: string; selector: string } | undefined;
        try {
          resolved = entry.href ? parser.resolveHref(entry.href) : undefined;
        } catch {
          resolved = undefined;
        }
        const page = (resolved && spineIdToPage.get(resolved.id)) || 1;
        const anchor = extractAnchorFromSelector(resolved?.selector);
        if (entry.label?.trim()) {
          toc.push({
            id: `${format}-toc-${toc.length}-${idx}`,
            label: entry.label.trim(),
            page,
            anchor,
            level,
          });
        }
        if (entry.children && entry.children.length > 0 && level < 3) {
          walkToc(entry.children, level + 1);
        }
      });
    };
    walkToc(rawToc, 0);
  } catch {
    warnings.push(`Could not parse ${format.toUpperCase()} table of contents.`);
  }

  if (toc.length === 0) {
    chapters.forEach((ch) => {
      toc.push({
        id: `${format}-fallback-toc-${ch.index}`,
        label: ch.title,
        page: ch.index,
        level: 0,
      });
    });
  }

  const integrity: DocumentIntegrityReport = {
    status: warnings.length === 0 ? 'ok' : skippedCount > 0 ? 'partial' : 'recovered',
    warnings,
    expectedSections: spine.length,
    loadedSections: chapters.length,
    detectedFormat: format,
  };

  return {
    id: docId,
    title,
    author,
    fileName,
    format,
    path,
    totalPages: chapters.length,
    toc,
    chapters,
    pageTexts,
    cleanupUrls: [],
    integrity,
    onDispose: () => {
      try {
        parser.destroy();
      } catch {
        // Ignore teardown issues
      }
    },
    loadedAt: Date.now(),
  };
}
