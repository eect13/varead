import DOMPurify from 'dompurify';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import type {
  CbzPage,
  ChapterContent,
  DocumentIntegrityReport,
  ReaderDocument,
  TocItem,
} from '../types/reader';
import {
  decodeTextSmart,
  parseXhtmlBestEffort,
  parseXmlBestEffort,
  queryByLocalName,
  safeDecodeUri,
  sanitizeEbookHtml,
} from './integrity';

function rewriteSinglePageLinks(doc: Document, pageIndex = 1): void {
  doc.querySelectorAll('a[href]').forEach((a) => {
    const rawHref = (a.getAttribute('href') || '').trim();
    if (!rawHref) return;
    if (/^https?:/i.test(rawHref)) {
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    } else if (rawHref.startsWith('#')) {
      const frag = safeDecodeUri(rawHref.slice(1).trim());
      a.setAttribute('data-varead-page', String(pageIndex));
      if (frag) a.setAttribute('data-varead-anchor', frag);
    }
  });
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 64);
}

function buildHeadingsToc(container: Document): TocItem[] {
  const toc: TocItem[] = [];
  const used = new Set<string>();
  container.querySelectorAll('h1, h2, h3').forEach((h, idx) => {
    const label = h.textContent?.trim();
    if (!label) return;
    const existingId = h.getAttribute('id')?.trim();
    let id = existingId && !used.has(existingId) ? existingId : '';
    if (!id) {
      const base = slugify(label) || `section-${idx + 1}`;
      let candidate = base;
      let suffix = 1;
      while (used.has(candidate)) {
        candidate = `${base}-${suffix}`;
        suffix += 1;
      }
      id = candidate;
      h.setAttribute('id', id);
    }
    used.add(id);
    toc.push({
      id: `extra-toc-${idx}`,
      label,
      page: 1,
      anchor: id,
      level: Math.max(0, parseInt(h.tagName.slice(1), 10) - 1),
    });
  });
  return toc;
}

/**
 * Parses Word .docx manuscripts using mammoth.js with DOMPurify sanitization.
 */
export async function parseDocxBytes(options: {
  docId: string;
  bytes: Uint8Array;
  fileName: string;
  fallbackTitle: string;
  path?: string;
}): Promise<ReaderDocument> {
  const { docId, bytes, fileName, fallbackTitle, path } = options;
  const warnings: string[] = [];
  let htmlValue = '';

  try {
    const isNode =
      typeof (globalThis as { Buffer?: unknown }).Buffer !== 'undefined' &&
      typeof (globalThis as { process?: { versions?: { node?: string } } }).process?.versions?.node === 'string';
    const result = isNode
      ? await mammoth.convertToHtml({
          buffer: (globalThis as unknown as { Buffer: { from: (u: Uint8Array) => ArrayBuffer } }).Buffer.from(bytes),
        } as unknown as Parameters<typeof mammoth.convertToHtml>[0])
      : await mammoth.convertToHtml({
          arrayBuffer: bytes.buffer.slice(
            bytes.byteOffset,
            bytes.byteOffset + bytes.byteLength
          ) as ArrayBuffer,
        });
    htmlValue = result.value;
    if (result.messages.some((m) => m.type === 'error')) {
      warnings.push('Some complex DOCX elements could not be converted cleanly.');
    }
  } catch (err) {
    // Fallback: extract raw paragraph text directly from word/document.xml (+ footnotes/endnotes)
    try {
      const zip = await JSZip.loadAsync(bytes);
      const findCaseInsensitive = (target: string) =>
        Object.values(zip.files).find(
          (f) => !f.dir && f.name.replace(/\\/g, '/').toLowerCase() === target.toLowerCase()
        ) ?? null;

      const docXmlEntry = findCaseInsensitive('word/document.xml');
      if (!docXmlEntry) throw err;

      const extractParagraphs = async (entry: JSZip.JSZipObject): Promise<string[]> => {
        const xmlText = await entry.async('text');
        const { doc: xmlDoc } = parseXmlBestEffort(xmlText);
        return queryByLocalName(xmlDoc, 'p')
          .map((p) =>
            queryByLocalName(p, 't')
              .map((t) => t.textContent || '')
              .join('')
              .trim()
          )
          .filter(Boolean);
      };

      const paragraphs = await extractParagraphs(docXmlEntry);
      for (const extraName of ['word/footnotes.xml', 'word/endnotes.xml']) {
        const extraEntry = findCaseInsensitive(extraName);
        if (extraEntry) {
          const extraParas = await extractParagraphs(extraEntry);
          if (extraParas.length > 0) paragraphs.push(...extraParas);
        }
      }

      htmlValue = paragraphs
        .map(
          (p) =>
            `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`
        )
        .join('\n');
      warnings.push(
        'DOCX formatting engine failed; recovered readable paragraphs from word/document.xml.'
      );
    } catch {
      throw new Error(
        `Could not parse DOCX file: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  const clean = sanitizeEbookHtml(htmlValue);
  const doc = new DOMParser().parseFromString(clean, 'text/html');
  rewriteSinglePageLinks(doc, 1);
  const toc = buildHeadingsToc(doc);
  const title = doc.querySelector('h1')?.textContent?.trim() || fallbackTitle;
  const plainText = (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
  const integrity: DocumentIntegrityReport = {
    status: warnings.length > 0 ? 'recovered' : 'ok',
    warnings,
    expectedSections: 1,
    loadedSections: 1,
    detectedFormat: 'docx',
  };

  return {
    id: docId,
    title,
    fileName,
    format: 'docx',
    path,
    totalPages: 1,
    toc,
    chapters: [{ index: 1, id: 'docx-main', title, html: doc.body.innerHTML, plainText }],
    pageTexts: [plainText],
    cleanupUrls: [],
    integrity,
    loadedAt: Date.now(),
  };
}

/**
 * Parses standalone HTML / HTM / XHTML e-book chapters cleanly with CSS bleed protection.
 */
export function parseHtmlBytes(options: {
  docId: string;
  bytes: Uint8Array;
  fileName: string;
  fallbackTitle: string;
  path?: string;
}): ReaderDocument {
  const { docId, bytes, fileName, fallbackTitle, path } = options;
  const raw = decodeTextSmart(bytes);
  const { doc: rawDoc } = parseXhtmlBestEffort(raw);
  const bodyEl = rawDoc.body || rawDoc.documentElement;
  const docTitle = rawDoc.title?.trim() || bodyEl.querySelector('h1')?.textContent?.trim() || fallbackTitle;
  bodyEl.querySelectorAll('script, style, iframe, object, embed, link[rel="stylesheet"]').forEach((el) => {
    el.remove();
  });
  const clean = sanitizeEbookHtml(bodyEl.innerHTML);
  const doc = new DOMParser().parseFromString(clean, 'text/html');
  rewriteSinglePageLinks(doc, 1);
  const toc = buildHeadingsToc(doc);
  const plainText = (doc.body.textContent || '').replace(/\s+/g, ' ').trim();

  return {
    id: docId,
    title: docTitle,
    fileName,
    format: 'html',
    path,
    totalPages: 1,
    toc,
    chapters: [{ index: 1, id: 'html-main', title: docTitle, html: doc.body.innerHTML, plainText }],
    pageTexts: [plainText],
    cleanupUrls: [],
    loadedAt: Date.now(),
  };
}

/**
 * Lightweight pure-TypeScript RTF decoder (strips metadata/font/color tables and extracts readable paragraphs).
 */
export function parseRtfBytes(options: {
  docId: string;
  bytes: Uint8Array;
  fileName: string;
  fallbackTitle: string;
  path?: string;
}): ReaderDocument {
  const { docId, bytes, fileName, fallbackTitle, path } = options;
  const src = new TextDecoder('latin1').decode(bytes);

  const SKIP_GROUPS = new Set([
    'fonttbl',
    'colortbl',
    'stylesheet',
    'info',
    'pict',
    'object',
    'header',
    'footer',
    'headerl',
    'headerr',
    'footerl',
    'footerr',
    'generator',
    'listtable',
    'listoverridetable',
  ]);

  let i = 0;
  let depth = 0;
  let skipDepth: number | null = null;
  let ucSkipCount = 1;
  let out = '';

  while (i < src.length) {
    const ch = src[i];
    if (ch === '{') {
      depth += 1;
      i += 1;
      if (skipDepth === null) {
        const peek = src.slice(i, i + 28);
        const star = /^\s*\\\*/.test(peek);
        const wordMatch = peek.match(/^\s*\\([a-z]+)/i);
        if (star || (wordMatch && SKIP_GROUPS.has(wordMatch[1].toLowerCase()))) {
          skipDepth = depth;
        }
      }
      continue;
    }
    if (ch === '}') {
      if (skipDepth !== null && depth === skipDepth) skipDepth = null;
      depth = Math.max(0, depth - 1);
      i += 1;
      continue;
    }
    if (ch === '\\') {
      i += 1;
      const next = src[i];
      if (next === '\\' || next === '{' || next === '}') {
        if (skipDepth === null) out += next;
        i += 1;
      } else if (next === '~') {
        if (skipDepth === null) out += '\u00A0';
        i += 1;
      } else if (next === '_') {
        if (skipDepth === null) out += '-';
        i += 1;
      } else if (next === "'") {
        const hex = src.slice(i + 1, i + 3);
        const code = parseInt(hex, 16);
        if (skipDepth === null && !Number.isNaN(code)) out += String.fromCharCode(code);
        i += 3;
      } else if (next === '\n' || next === '\r') {
        if (skipDepth === null) out += '\n';
        i += 1;
      } else {
        const m = src.slice(i).match(/^([a-z]+)(-?\d+)? ?/i);
        if (m) {
          const word = m[1].toLowerCase();
          const param = m[2] !== undefined ? parseInt(m[2], 10) : undefined;
          i += m[0].length;
          if (word === 'bin' && param !== undefined && param > 0) {
            // Skip raw binary payload so embedded braces never corrupt depth tracking
            i += param;
            continue;
          }
          if (skipDepth !== null) continue;
          if (word === 'uc' && param !== undefined && param >= 0) {
            ucSkipCount = param;
          } else if (word === 'par' || word === 'line') {
            out += '\n\n';
          } else if (word === 'tab') {
            out += '\t';
          } else if (word === 'u' && param !== undefined) {
            const code = param < 0 ? param + 65536 : param;
            out += String.fromCharCode(code);
            // Skip `ucSkipCount` ANSI fallback tokens (single char or \'xx hex escape)
            let skipped = 0;
            while (skipped < ucSkipCount && i < src.length) {
              if (src[i] === '\\' && src[i + 1] === "'") {
                i += 4;
              } else {
                i += 1;
              }
              skipped += 1;
            }
          } else if (word === 'emdash') out += '—';
          else if (word === 'endash') out += '–';
          else if (word === 'lquote') out += '‘';
          else if (word === 'rquote') out += '’';
          else if (word === 'ldblquote') out += '“';
          else if (word === 'rdblquote') out += '”';
        } else {
          i += 1;
        }
      }
      continue;
    }
    if (skipDepth !== null) {
      i += 1;
      continue;
    }
    if (ch !== '\r' && ch !== '\n') out += ch;
    i += 1;
  }

  const paragraphs = out
    .split(/\n{2,}/)
    .map((p) => p.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean);

  const html = (paragraphs.length > 0 ? paragraphs : ['(No readable text extracted from RTF)'])
    .map((p) => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`)
    .join('\n');

  const plainText = paragraphs.join(' ');
  return {
    id: docId,
    title: fallbackTitle,
    fileName,
    format: 'rtf',
    path,
    totalPages: 1,
    toc: [{ id: 'rtf-top', label: fallbackTitle, page: 1, level: 0 }],
    chapters: [{ index: 1, id: 'rtf-main', title: fallbackTitle, html: DOMPurify.sanitize(html), plainText }],
    pageTexts: [plainText],
    cleanupUrls: [],
    loadedAt: Date.now(),
  };
}

/**
 * Parses XPS / OXPS fixed-page archives by extracting <Glyphs UnicodeString="..."/> text runs.
 */
export async function parseXpsBytes(options: {
  docId: string;
  bytes: Uint8Array;
  fileName: string;
  fallbackTitle: string;
  path?: string;
}): Promise<ReaderDocument> {
  const { docId, bytes, fileName, fallbackTitle, path } = options;
  const zip = await JSZip.loadAsync(bytes);

  const allFpages = Object.values(zip.files)
    .filter((f) => !f.dir && f.name.toLowerCase().endsWith('.fpage'))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

  const findArchiveFile = (target: string, baseFile = ''): JSZip.JSZipObject | null => {
    const clean = safeDecodeUri(target.replace(/\\/g, '/')).trim();
    const resolveRel = (b: string, r: string) => {
      if (r.startsWith('/')) return r.replace(/^\/+/, '');
      const baseParts = b.replace(/\\/g, '/').split('/').slice(0, -1);
      const out = [...baseParts];
      for (const seg of r.split('/')) {
        if (!seg || seg === '.') continue;
        if (seg === '..') out.pop();
        else out.push(seg);
      }
      return out.join('/');
    };
    const candidates = [clean.replace(/^\/+/, ''), baseFile ? resolveRel(baseFile, clean) : ''].filter(Boolean);
    for (const c of candidates) {
      const direct = zip.file(c);
      if (direct && !direct.dir) return direct;
      const lower = c.toLowerCase();
      const found = Object.values(zip.files).find((f) => !f.dir && f.name.replace(/\\/g, '/').toLowerCase() === lower);
      if (found) return found;
    }
    return null;
  };

  // Use FixedDocument (*.fdoc) PageContent ordering when available, then append any omitted .fpage entries
  const orderedFpages: JSZip.JSZipObject[] = [];
  const seenPages = new Set<string>();
  const fdocFiles = Object.values(zip.files).filter((f) => !f.dir && f.name.toLowerCase().endsWith('.fdoc'));
  for (const fdoc of fdocFiles) {
    try {
      const fdocXml = await fdoc.async('text');
      const { doc: parsed } = parseXmlBestEffort(fdocXml);
      queryByLocalName(parsed, 'PageContent').forEach((pc) => {
        const src = pc.getAttribute('Source') || pc.getAttribute('source');
        if (!src) return;
        const entry = findArchiveFile(src, fdoc.name);
        if (entry && !seenPages.has(entry.name.toLowerCase())) {
          seenPages.add(entry.name.toLowerCase());
          orderedFpages.push(entry);
        }
      });
    } catch {
      // Ignore malformed .fdoc and fall back to natural .fpage order
    }
  }
  for (const fp of allFpages) {
    if (!seenPages.has(fp.name.toLowerCase())) {
      seenPages.add(fp.name.toLowerCase());
      orderedFpages.push(fp);
    }
  }

  if (orderedFpages.length === 0) {
    throw new Error('No FixedPage (.fpage) entries found in this XPS/OXPS document.');
  }

  const chapters: ChapterContent[] = [];
  const pageTexts: string[] = [];
  const cleanupUrls: string[] = [];
  const imgUrlCache = new Map<string, string>();
  const warnings: string[] = [];
  let skippedCount = 0;

  for (let i = 0; i < orderedFpages.length; i++) {
    try {
      const fpage = orderedFpages[i];
      const xmlText = await fpage.async('text');
      const { doc: xml, usedFallback } = parseXmlBestEffort(xmlText);
      if (usedFallback) {
        warnings.push(`Repaired malformed XML on XPS page ${i + 1}.`);
      }

      // Extract embedded ImageBrush raster/graphic sources so scanned XPS pages remain visible
      const imgTags: string[] = [];
      const brushes = queryByLocalName(xml, 'ImageBrush');
      for (const brush of brushes) {
        const src = brush.getAttribute('ImageSource') || brush.getAttribute('imagesource');
        if (!src) continue;
        const entry = findArchiveFile(src, fpage.name);
        if (!entry) continue;
        const cacheKey = entry.name.toLowerCase();
        let url = imgUrlCache.get(cacheKey);
        if (!url) {
          const blob = await entry.async('blob');
          if (blob.size > 0) {
            const typed = blob.type ? blob : new Blob([blob], { type: guessImageMime(entry.name) });
            url = URL.createObjectURL(typed);
            imgUrlCache.set(cacheKey, url);
            cleanupUrls.push(url);
          }
        }
        if (url && !imgTags.includes(url)) {
          imgTags.push(url);
        }
      }

      const lines: string[] = [];
      queryByLocalName(xml, 'Glyphs').forEach((g) => {
        const str = g.getAttribute('UnicodeString');
        if (str && str.trim()) lines.push(str.trim());
      });
      const plainText = lines.join(' ').replace(/\s+/g, ' ').trim();
      const textHtml = lines
        .map((l) => `<p>${l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`)
        .join('\n');
      const imagesHtml = imgTags
        .map((u) => `<figure><img src="${u}" alt="XPS page graphic" loading="lazy"/></figure>`)
        .join('\n');
      const combinedHtml = [imagesHtml, textHtml].filter(Boolean).join('\n');
      const pageNum = chapters.length + 1;
      chapters.push({
        index: pageNum,
        id: `xps-p-${pageNum}`,
        title: `Page ${pageNum}`,
        html: sanitizeEbookHtml(combinedHtml || '<p>(Graphic page — no embedded text)</p>'),
        plainText,
      });
      pageTexts.push(plainText);
    } catch {
      skippedCount += 1;
      warnings.push(`Skipped unreadable XPS page "${orderedFpages[i].name}".`);
    }
  }

  if (chapters.length === 0) {
    throw new Error('Could not read any pages from this XPS/OXPS document.');
  }

  const integrity: DocumentIntegrityReport = {
    status: warnings.length === 0 ? 'ok' : skippedCount > 0 ? 'partial' : 'recovered',
    warnings,
    expectedSections: orderedFpages.length,
    loadedSections: chapters.length,
    detectedFormat: 'xps',
  };

  return {
    id: docId,
    title: fallbackTitle,
    fileName,
    format: 'xps',
    path,
    totalPages: chapters.length,
    toc: chapters.map((ch) => ({ id: `xps-toc-${ch.index}`, label: ch.title, page: ch.index, level: 0 })),
    chapters,
    pageTexts,
    cleanupUrls,
    integrity,
    loadedAt: Date.now(),
  };
}

const IMAGE_EXT = /\.(png|jpe?g|jfif|webp|gif|bmp|avif|svg)$/i;

function guessImageMime(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  if (lower.endsWith('.avif')) return 'image/avif';
  return 'image/jpeg';
}

/**
 * Pure-TypeScript USTAR + GNU LongLink TAR reader for .cbt comic archives.
 */
export function parseCbtBytes(options: {
  docId: string;
  bytes: Uint8Array;
  fileName: string;
  fallbackTitle: string;
  path?: string;
}): ReaderDocument {
  const { docId, bytes, fileName, fallbackTitle, path } = options;
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const entries: Array<{ name: string; data: Uint8Array }> = [];
  const warnings: string[] = [];
  let skippedCount = 0;
  let pendingLongName: string | null = null;

  let offset = 0;
  while (offset + 512 <= bytes.length) {
    // End of archive = two empty 512-byte blocks
    let allZero = true;
    for (let k = 0; k < 512; k++) {
      if (bytes[offset + k] !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero) break;

    const headerName = decoder.decode(bytes.subarray(offset, offset + 100)).replace(/\0.*$/, '').trim();
    const ustarPrefix = decoder.decode(bytes.subarray(offset + 345, offset + 500)).replace(/\0.*$/, '').trim();
    const rawSize = decoder.decode(bytes.subarray(offset + 124, offset + 136)).replace(/\0.*$/, '').trim();
    const typeFlag = bytes[offset + 156];
    const size = parseInt(rawSize, 8);
    if (!Number.isFinite(size) || size < 0) {
      warnings.push(`Stopped scanning CBT archive at corrupt header offset ${offset}.`);
      break;
    }
    const dataStart = offset + 512;
    const dataEnd = dataStart + size;

    // GNU TAR LongLink ('L' = 76) supplies full filename for the immediately following entry
    if (typeFlag === 76 && dataEnd <= bytes.length) {
      pendingLongName = decoder.decode(bytes.subarray(dataStart, dataEnd)).replace(/\0.*$/, '').trim();
      offset = dataStart + Math.ceil(size / 512) * 512;
      continue;
    }

    const fullName =
      pendingLongName ?? (ustarPrefix ? `${ustarPrefix}/${headerName}` : headerName);
    pendingLongName = null;

    if (
      (typeFlag === 0 || typeFlag === 48) &&
      fullName &&
      !fullName.startsWith('.') &&
      !fullName.includes('__MACOSX/') &&
      IMAGE_EXT.test(fullName)
    ) {
      if (dataEnd > bytes.length || size === 0) {
        skippedCount += 1;
        warnings.push(`Skipped truncated or empty image "${fullName}".`);
      } else {
        entries.push({ name: fullName, data: bytes.subarray(dataStart, dataEnd) });
      }
    }

    offset = dataStart + Math.ceil(size / 512) * 512;
  }

  entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

  if (entries.length === 0) {
    throw new Error('No supported images found inside this CBT archive.');
  }

  const cleanupUrls: string[] = [];
  const cbzPages: CbzPage[] = entries.map((entry, idx) => {
    const copy = new Uint8Array(entry.data.byteLength);
    copy.set(entry.data);
    const url = URL.createObjectURL(new Blob([copy], { type: guessImageMime(entry.name) }));
    cleanupUrls.push(url);
    return {
      index: idx + 1,
      name: entry.name.split('/').pop() || `Page ${idx + 1}`,
      url,
    };
  });

  const integrity: DocumentIntegrityReport = {
    status: warnings.length === 0 ? 'ok' : skippedCount > 0 ? 'partial' : 'recovered',
    warnings,
    expectedSections: entries.length + skippedCount,
    loadedSections: cbzPages.length,
    detectedFormat: 'cbt',
  };

  return {
    id: docId,
    title: fallbackTitle,
    fileName,
    format: 'cbt',
    path,
    totalPages: cbzPages.length,
    toc: cbzPages.map((p) => ({ id: `cbt-p-${p.index}`, label: `Page ${p.index} — ${p.name}`, page: p.index, level: 0 })),
    cbzPages,
    pageTexts: cbzPages.map((p) => p.name),
    cleanupUrls,
    integrity,
    loadedAt: Date.now(),
  };
}
