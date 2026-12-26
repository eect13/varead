import DOMPurify from 'dompurify';
import type { DocumentFormat, DocumentIntegrityReport } from '../types/reader';

/**
 * DOMPurify config tailored for offline e-books:
 * - Allows `blob:` and `data:` URIs so embedded EPUB/MOBI/AZW3/FB2 images are NOT stripped.
 * - Preserves internal navigation attributes (`data-varead-page`, `data-varead-anchor`, etc.) and SVG `href`/`xlink:href`.
 * - Strictly forbids scripts, iframes, style tags, forms, and inline event handlers / CSS bleed.
 */
export const SAFE_EBOOK_PURIFY_CONFIG = {
  ALLOWED_URI_REGEXP:
    /^(?:(?:https?|mailto|tel|blob):|data:image\/(?:png|jpe?g|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon);|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i,
  FORBID_TAGS: ['script', 'iframe', 'style', 'object', 'embed', 'form'],
  FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'style'],
  ADD_ATTR: [
    'data-varead-page',
    'data-varead-anchor',
    'data-varead-broken',
    'target',
    'rel',
    'href',
    'xlink:href',
    'loading',
    'decoding',
  ],
};

const NON_VOID_SELF_CLOSING_RE =
  /<(title|script|style|textarea|iframe|div|span|p|a|h[1-6]|em|strong|b|i|u|sup|sub|small|section|article|aside|header|footer|nav|figure|figcaption|content|navlabel|td|th|tr|li|ul|ol|dt|dd|blockquote|pre|code|cite|mark|label|button)(\b[^>]*?)\s*\/>/gi;

export function rewriteSelfClosingNonVoidTags(raw: string): string {
  return raw.replace(NON_VOID_SELF_CLOSING_RE, '<$1$2></$1>');
}

const UNSAFE_DATA_URI_RE =
  /^\s*data:(?!image\/(?:png|jpe?g|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon);)/i;

let purifyDataHookInstalled = false;
function ensurePurifyDataUriHook(): void {
  if (purifyDataHookInstalled) return;
  purifyDataHookInstalled = true;
  DOMPurify.addHook('uponSanitizeAttribute', (_node, data) => {
    if (
      (data.attrName === 'src' || data.attrName === 'href' || data.attrName === 'xlink:href') &&
      UNSAFE_DATA_URI_RE.test(data.attrValue)
    ) {
      data.keepAttr = false;
    }
  });
}

export function sanitizeEbookHtml(html: string): string {
  ensurePurifyDataUriHook();
  return DOMPurify.sanitize(rewriteSelfClosingNonVoidTags(html), SAFE_EBOOK_PURIFY_CONFIG);
}

/**
 * Returns true if a sanitized chapter contains readable text OR visual/structured content
 * (including SVG cover pages, `<image>`, tables, canvas, audio, or video).
 */
export function hasVisibleContent(sanitizedHtml: string, plainText: string): boolean {
  if (plainText.length > 0) return true;
  return /<(img|svg|image|table|canvas|audio|video)\b/i.test(sanitizedHtml);
}

export function safeDecodeUri(str: string): string {
  try {
    return decodeURIComponent(str);
  } catch {
    return str;
  }
}

/**
 * Smart text decoder supporting UTF-8 BOM, UTF-16LE/BE BOM, BOM-less UTF-16 heuristic,
 * UTF-8, and automatic Windows-1252 fallback when UTF-8 yields excessive replacement chars.
 */
export function decodeTextSmart(bytes: Uint8Array): string {
  if (bytes.byteLength === 0) return '';

  // UTF-8 BOM
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(3));
  }
  // UTF-16LE BOM
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le', { fatal: false }).decode(bytes.subarray(2));
  }
  // UTF-16BE BOM
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be', { fatal: false }).decode(bytes.subarray(2));
  }

  // BOM-less UTF-16 heuristic (frequent null bytes in alternating positions)
  const sampleLen = Math.min(bytes.length, 256);
  if (sampleLen >= 8) {
    let evenZeros = 0;
    let oddZeros = 0;
    for (let i = 0; i < sampleLen; i++) {
      if (bytes[i] === 0) {
        if (i % 2 === 0) evenZeros += 1;
        else oddZeros += 1;
      }
    }
    const half = sampleLen / 2;
    if (oddZeros > half * 0.6 && evenZeros < half * 0.15) {
      return new TextDecoder('utf-16le', { fatal: false }).decode(bytes);
    }
    if (evenZeros > half * 0.6 && oddZeros < half * 0.15) {
      return new TextDecoder('utf-16be', { fatal: false }).decode(bytes);
    }
  }

  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  if (!utf8.includes('\uFFFD')) return utf8;

  const sample = utf8.slice(0, 4096);
  let badCount = 0;
  for (let i = 0; i < sample.length; i++) {
    if (sample.charCodeAt(i) === 0xfffd) badCount += 1;
  }
  if (sample.length > 0 && badCount / sample.length > 0.01) {
    try {
      return new TextDecoder('windows-1252', { fatal: false }).decode(bytes);
    } catch {
      return utf8;
    }
  }
  return utf8;
}

function bytesIncludeAscii(bytes: Uint8Array, needle: string, maxOffset: number): boolean {
  const limit = Math.min(bytes.length, maxOffset);
  if (limit < needle.length) return false;
  const target = new TextEncoder().encode(needle);
  outer: for (let i = 0; i <= limit - target.length; i++) {
    for (let j = 0; j < target.length; j++) {
      if (bytes[i + j] !== target[j]) continue outer;
    }
    return true;
  }
  return false;
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  if (offset + length > bytes.length) return '';
  let out = '';
  for (let i = 0; i < length; i++) out += String.fromCharCode(bytes[offset + i]);
  return out;
}

const ZIP_FORMATS = new Set<DocumentFormat>(['epub', 'docx', 'xps', 'cbz', 'fb2']);

/**
 * Validates non-empty file bytes and sniffs magic bytes to detect misnamed files
 * (e.g., a PDF renamed `.epub` or an RTF renamed `.docx`) or unsupported RAR archives.
 */
export function inspectFileIntegrity(
  bytes: Uint8Array,
  declaredFormat: DocumentFormat,
  fileName: string
): { effectiveFormat: DocumentFormat; warnings: string[] } {
  if (!bytes || bytes.byteLength === 0) {
    throw new Error(`"${fileName}" is empty (0 bytes) and cannot be opened.`);
  }

  const warnings: string[] = [];

  // RAR signature check (Rar!)
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x61 &&
    bytes[2] === 0x72 &&
    bytes[3] === 0x21
  ) {
    throw new Error(
      'RAR-compressed archives require an external RAR decoder. Convert to .cbz, .cbt, or an uncompressed format to read offline in Varead.'
    );
  }

  let sniffed: DocumentFormat | null = null;

  if (bytesIncludeAscii(bytes, '%PDF-', 1024)) {
    sniffed = 'pdf';
  } else if (bytes.length >= 5 && readAscii(bytes, 0, 5) === '{\\rtf') {
    sniffed = 'rtf';
  } else if (bytes.length >= 68) {
    const mobiSig = readAscii(bytes, 60, 8);
    if (mobiSig === 'BOOKMOBI' || mobiSig === 'TEXtREAd') {
      sniffed = declaredFormat === 'azw3' ? 'azw3' : 'mobi';
    }
  }
  if (!sniffed && bytes.length >= 263 && readAscii(bytes, 257, 5) === 'ustar') {
    sniffed = 'cbt';
  }
  const isZip =
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    ((bytes[2] === 0x03 && bytes[3] === 0x04) ||
      (bytes[2] === 0x05 && bytes[3] === 0x06) ||
      (bytes[2] === 0x07 && bytes[3] === 0x08));

  if (!sniffed && !isZip) {
    const head = decodeTextSmart(bytes.subarray(0, Math.min(bytes.length, 2048))).trimStart();
    if (/<FictionBook\b/i.test(head)) {
      sniffed = 'fb2';
    } else if (/^<!doctype\s+html\b|^<html\b/i.test(head) && declaredFormat !== 'md') {
      sniffed = 'html';
    }
  }

  if (sniffed && sniffed !== declaredFormat) {
    warnings.push(
      `File extension suggested ${declaredFormat.toUpperCase()}, but contents match ${sniffed.toUpperCase()}. Opened as ${sniffed.toUpperCase()}.`
    );
    return { effectiveFormat: sniffed, warnings };
  }

  if (!isZip && ZIP_FORMATS.has(declaredFormat) && declaredFormat !== 'fb2' && !sniffed) {
    warnings.push(
      `File "${fileName}" does not begin with a standard ZIP header; attempting best-effort recovery.`
    );
  }

  return { effectiveFormat: declaredFormat, warnings };
}

function stripBomAndIllegalXmlChars(text: string): string {
  return text.replace(/^\uFEFF/, '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
}

const STANDARD_HTML_ENTITIES =
  /&(?:nbsp|mdash|ndash|ldquo|rdquo|lsquo|rsquo|copy|hellip|trade|reg|apos|bull|middot|sect|para|deg|times|divide|laquo|raquo|shy|ensp|emsp|thinsp|zwj|zwnj|euro|pound|yen|cent);/i;

/**
 * Parses XML via `application/xml`; falls back to forgiving `text/html` after expanding
 * self-closing non-void tags (like `<content src="..."/>` and `<navLabel/>`) so malformed
 * EPUB2 `toc.ncx` files never swallow subsequent `<navPoint>` entries.
 */
export function parseXmlBestEffort(xmlText: string): { doc: Document; usedFallback: boolean } {
  const cleaned = stripBomAndIllegalXmlChars(xmlText);
  const xmlDoc = new DOMParser().parseFromString(cleaned, 'application/xml');
  if (!xmlDoc.querySelector('parsererror')) {
    return { doc: xmlDoc, usedFallback: false };
  }
  const repaired = rewriteSelfClosingNonVoidTags(cleaned);
  const htmlDoc = new DOMParser().parseFromString(repaired, 'text/html');
  return { doc: htmlDoc, usedFallback: true };
}

function importXmlDocumentIntoHtml(xmlDoc: Document): Document {
  const htmlDoc = document.implementation.createHTMLDocument('');
  const root = xmlDoc.documentElement;
  if (!root) return htmlDoc;

  const titleEl = queryByLocalName(xmlDoc, 'title')[0];
  if (titleEl?.textContent?.trim()) {
    htmlDoc.title = titleEl.textContent.trim();
  }

  // Standalone SVG spine page (e.g. cover.svg)
  if ((root.localName || root.tagName).toLowerCase() === 'svg') {
    htmlDoc.body.appendChild(htmlDoc.importNode(root, true));
    return htmlDoc;
  }

  const xmlBody = xmlDoc.body || queryByLocalName(xmlDoc, 'body')[0];
  if (xmlBody) {
    for (let i = 0; i < xmlBody.childNodes.length; i++) {
      htmlDoc.body.appendChild(htmlDoc.importNode(xmlBody.childNodes[i], true));
    }
  } else {
    htmlDoc.body.appendChild(htmlDoc.importNode(root, true));
  }
  return htmlDoc;
}

/**
 * Parses XHTML/HTML/SVG chapter content cleanly into an `HTMLDocument`:
 * - Tries strict `application/xhtml+xml` first when content looks like XML/XHTML/SVG.
 * - Imports strictly parsed XML nodes into a real `HTMLDocument` so `.innerHTML` ALWAYS
 *   serializes valid HTML5 closing tags (never Chromium XML `<a id="p12"/>` self-closing tags).
 * - If strict XML parsing fails only because of standard HTML named entities (`&nbsp;`, `&mdash;`, etc.),
 *   repairs self-closing tags and parses via `text/html` without emitting a false warning.
 */
export function parseXhtmlBestEffort(raw: string): { doc: Document; usedFallback: boolean } {
  const cleaned = stripBomAndIllegalXmlChars(raw);
  const looksXhtml =
    /^\s*<\?xml\b/i.test(cleaned) ||
    /xmlns\s*=\s*["']http:\/\/www\.w3\.org\/1999\/xhtml["']/i.test(cleaned) ||
    /xmlns\s*=\s*["']http:\/\/www\.w3\.org\/2000\/svg["']/i.test(cleaned) ||
    /<!DOCTYPE\s+html[^>]*XHTML/i.test(cleaned) ||
    /^\s*<svg\b/i.test(cleaned);

  if (looksXhtml) {
    const xhtmlDoc = new DOMParser().parseFromString(cleaned, 'application/xhtml+xml');
    if (!xhtmlDoc.querySelector('parsererror') && (xhtmlDoc.body || xhtmlDoc.documentElement)) {
      return { doc: importXmlDocumentIntoHtml(xhtmlDoc), usedFallback: false };
    }
    const entityOnlyMismatch = STANDARD_HTML_ENTITIES.test(cleaned);
    const repaired = rewriteSelfClosingNonVoidTags(cleaned);
    return {
      doc: new DOMParser().parseFromString(repaired, 'text/html'),
      usedFallback: !entityOnlyMismatch,
    };
  }

  const repaired = rewriteSelfClosingNonVoidTags(cleaned);
  return {
    doc: new DOMParser().parseFromString(repaired, 'text/html'),
    usedFallback: false,
  };
}

/**
 * Namespace- and case-tolerant element query matching `<opf:item>`, `<item>`, `<dc:title>`, etc.
 */
export function queryByLocalName(root: Document | Element, localName: string): Element[] {
  const lower = localName.toLowerCase();
  const seen = new Set<Element>();
  const out: Element[] = [];

  const collect = (list: HTMLCollectionOf<Element>) => {
    for (let i = 0; i < list.length; i++) {
      const el = list[i];
      if (!seen.has(el)) {
        seen.add(el);
        out.push(el);
      }
    }
  };

  try {
    collect(root.getElementsByTagNameNS('*', localName));
  } catch {
    // Ignore unsupported NS query
  }
  collect(root.getElementsByTagName(localName));
  if (lower !== localName) {
    collect(root.getElementsByTagName(lower));
  }

  if (out.length === 0) {
    const all = root.getElementsByTagName('*');
    for (let i = 0; i < all.length; i++) {
      const el = all[i];
      const tag = el.tagName.toLowerCase();
      if (tag === lower || tag.endsWith(`:${lower}`)) {
        if (!seen.has(el)) {
          seen.add(el);
          out.push(el);
        }
      }
    }
  }

  return out;
}

/**
 * Case- and prefix-tolerant attribute lookup.
 */
export function getAttrAny(el: Element, names: string[]): string | null {
  for (const name of names) {
    const direct = el.getAttribute(name);
    if (direct !== null) return direct;
  }
  const lowerNames = names.map((n) => n.toLowerCase());
  for (let i = 0; i < el.attributes.length; i++) {
    const attr = el.attributes[i];
    const attrLower = attr.name.toLowerCase();
    const attrLocal = attrLower.includes(':') ? attrLower.split(':').pop()! : attrLower;
    if (lowerNames.includes(attrLower) || lowerNames.includes(attrLocal)) {
      return attr.value;
    }
  }
  return null;
}

/**
 * Merges parser integrity reports cleanly with optional extra warnings (e.g., magic-byte mismatch).
 */
export function mergeIntegrity(
  base: DocumentIntegrityReport | undefined,
  extraWarnings: string[],
  detectedFormat?: DocumentFormat
): DocumentIntegrityReport | undefined {
  const warnings = [...extraWarnings, ...(base?.warnings ?? [])];
  if (warnings.length === 0 && (!base || base.status === 'ok')) {
    return base ?? { status: 'ok', warnings: [], detectedFormat };
  }
  const status: DocumentIntegrityReport['status'] =
    base?.status === 'partial' ? 'partial' : 'recovered';
  return {
    status,
    warnings,
    expectedSections: base?.expectedSections,
    loadedSections: base?.loadedSections,
    detectedFormat: detectedFormat ?? base?.detectedFormat,
  };
}
