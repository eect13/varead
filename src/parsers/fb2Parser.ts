import JSZip from 'jszip';
import { initFb2File } from '@lingo-reader/fb2-parser';
import type {
  ChapterContent,
  DocumentIntegrityReport,
  ReaderDocument,
  TocItem,
} from '../types/reader';
import {
  decodeTextSmart,
  getAttrAny,
  hasVisibleContent,
  parseXmlBestEffort,
  queryByLocalName,
  safeDecodeUri,
  sanitizeEbookHtml,
} from './integrity';

function extractAnchorFromSelector(selector?: string): string | undefined {
  if (!selector) return undefined;
  const hashMatch = selector.match(/#([A-Za-z0-9_.:-]+)/);
  if (hashMatch) return hashMatch[1];
  const idMatch = selector.match(/id\s*=\s*["']([^"']+)["']/i);
  if (idMatch) return idMatch[1];
  return undefined;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function base64ToBlobUrl(base64Data: string, mime: string): string | null {
  try {
    const cleaned = base64Data.replace(/\s+/g, '');
    const binary = atob(cleaned);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: mime || 'image/jpeg' }));
  } catch {
    return null;
  }
}

/**
 * Pure-TypeScript FictionBook 2.0 XML fallback used when `@lingo-reader/fb2-parser`
 * fails (e.g., Node/jsdom Uint8Array handling or malformed XML).
 */
function parseFb2XmlFallback(options: {
  docId: string;
  xmlText: string;
  fileName: string;
  fallbackTitle: string;
  path?: string;
  initialWarnings: string[];
}): ReaderDocument {
  const { docId, xmlText, fileName, fallbackTitle, path, initialWarnings } = options;
  const warnings = [...initialWarnings];
  const cleanupUrls: string[] = [];
  const { doc, usedFallback } = parseXmlBestEffort(xmlText);
  if (usedFallback) {
    warnings.push('FB2 XML was malformed; recovered using forgiving fallback parser.');
  }

  // Decode embedded <binary id="..." content-type="..."> images
  const binaryMap = new Map<string, string>();
  queryByLocalName(doc, 'binary').forEach((bin) => {
    const id = getAttrAny(bin, ['id'])?.trim();
    const contentType = getAttrAny(bin, ['content-type']) || 'image/jpeg';
    const raw = bin.textContent || '';
    if (!id || !raw.trim()) return;
    const url = base64ToBlobUrl(raw, contentType);
    if (url) {
      binaryMap.set(id, url);
      binaryMap.set(id.toLowerCase(), url);
      cleanupUrls.push(url);
    }
  });

  const titleEl = queryByLocalName(doc, 'book-title')[0];
  const title = titleEl?.textContent?.trim() || fallbackTitle;
  const authorEl = queryByLocalName(doc, 'author')[0];
  let author: string | undefined;
  if (authorEl) {
    const parts = [
      queryByLocalName(authorEl, 'first-name')[0]?.textContent?.trim(),
      queryByLocalName(authorEl, 'middle-name')[0]?.textContent?.trim(),
      queryByLocalName(authorEl, 'last-name')[0]?.textContent?.trim(),
    ].filter(Boolean);
    if (parts.length > 0) author = parts.join(' ');
  }

  const getImgUrlFromRef = (href: string | null): string | null => {
    if (!href) return null;
    const key = href.replace(/^#/, '').trim();
    return binaryMap.get(key) ?? binaryMap.get(key.toLowerCase()) ?? null;
  };

  // Build inline HTML from FB2 nodes
  const renderNode = (node: Node): string => {
    if (node.nodeType === 3) return escapeHtml(node.nodeValue || '');
    if (node.nodeType !== 1) return '';
    const el = node as Element;
    const tag = (el.localName || el.tagName).toLowerCase();
    const id = el.getAttribute('id');
    const idAttr = id ? ` id="${escapeHtml(id)}"` : '';
    const inner = () => Array.from(el.childNodes).map(renderNode).join('');

    switch (tag) {
      case 'title':
        return `<h2${idAttr}>${Array.from(el.childNodes).map(renderNode).join(' ')}</h2>`;
      case 'subtitle':
        return `<h3${idAttr}>${inner()}</h3>`;
      case 'p':
      case 'v':
        return `<p${idAttr}>${inner()}</p>`;
      case 'emphasis':
        return `<em${idAttr}>${inner()}</em>`;
      case 'strong':
        return `<strong${idAttr}>${inner()}</strong>`;
      case 'strikethrough':
        return `<del${idAttr}>${inner()}</del>`;
      case 'sub':
      case 'sup':
      case 'code':
        return `<${tag}${idAttr}>${inner()}</${tag}>`;
      case 'empty-line':
        return '<br/>';
      case 'poem':
      case 'stanza':
      case 'epigraph':
      case 'cite':
        return `<blockquote${idAttr}>${inner()}</blockquote>`;
      case 'text-author':
        return `<p${idAttr}><em>— ${inner()}</em></p>`;
      case 'image': {
        const href = getAttrAny(el, ['l:href', 'xlink:href', 'href']);
        const url = getImgUrlFromRef(href);
        if (url) return `<figure><img src="${url}" alt="Illustration" loading="lazy"/></figure>`;
        return '';
      }
      case 'a': {
        const href = getAttrAny(el, ['l:href', 'xlink:href', 'href']) || '';
        if (href.startsWith('#')) {
          const frag = safeDecodeUri(href.slice(1).trim());
          return `<a href="#${escapeHtml(frag)}" data-varead-anchor="${escapeHtml(frag)}">${inner()}</a>`;
        }
        if (/^https?:/i.test(href)) {
          return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${inner()}</a>`;
        }
        return inner();
      }
      case 'section':
        return `<section${idAttr}>${inner()}</section>`;
      default:
        return inner();
    }
  };

  // Extract sections (prefer direct child sections of <body>)
  const rawSections: Array<{ html: string; title: string; ids: string[] }> = [];
  const bodies = queryByLocalName(doc, 'body');
  for (const body of bodies) {
    const directSections = Array.from(body.children).filter((c) => {
      const t = (c.localName || c.tagName).toLowerCase();
      return t === 'section';
    });
    const targets = directSections.length > 0 ? directSections : [body];
    for (const sec of targets) {
      const html = renderNode(sec);
      const secTitleEl = queryByLocalName(sec, 'title')[0];
      const secTitle = secTitleEl?.textContent?.replace(/\s+/g, ' ').trim() || `Section ${rawSections.length + 1}`;
      const ids: string[] = [];
      const selfId = sec.getAttribute('id')?.trim();
      if (selfId) ids.push(selfId);
      sec.querySelectorAll('[id]').forEach((el) => {
        const cid = el.getAttribute('id')?.trim();
        if (cid) ids.push(cid);
      });
      rawSections.push({ html, title: secTitle, ids });
    }
  }

  // Prepend cover image if <coverpage><image> exists
  const coverNode = queryByLocalName(doc, 'coverpage')[0];
  const coverImgEl = coverNode ? queryByLocalName(coverNode, 'image')[0] : undefined;
  const coverUrl = coverImgEl
    ? getImgUrlFromRef(getAttrAny(coverImgEl, ['l:href', 'xlink:href', 'href']))
    : null;
  if (coverUrl) {
    rawSections.unshift({
      html: `<figure><img src="${coverUrl}" alt="Book cover" loading="lazy"/></figure>`,
      title: 'Cover',
      ids: [],
    });
  }

  // Build anchor -> page map so internal #links jump to the right section
  const anchorToPage = new Map<string, number>();
  rawSections.forEach((sec, idx) => {
    const page = idx + 1;
    sec.ids.forEach((id) => {
      if (!anchorToPage.has(id)) anchorToPage.set(id, page);
    });
  });

  const chapters: ChapterContent[] = [];
  const pageTexts: string[] = [];
  const toc: TocItem[] = [];

  rawSections.forEach((sec, idx) => {
    const pageNum = idx + 1;
    const htmlDoc = new DOMParser().parseFromString(sec.html, 'text/html');
    htmlDoc.querySelectorAll('a[data-varead-anchor]').forEach((a) => {
      const anchor = a.getAttribute('data-varead-anchor') || '';
      const targetPage = anchorToPage.get(anchor) ?? pageNum;
      a.setAttribute('data-varead-page', String(targetPage));
      a.setAttribute('href', `#varead-p-${targetPage}`);
    });
    const cleanHtml = sanitizeEbookHtml(htmlDoc.body.innerHTML);
    const plainText = (htmlDoc.body.textContent || '').replace(/\s+/g, ' ').trim();
    if (!hasVisibleContent(cleanHtml, plainText)) return;
    const finalIdx = chapters.length + 1;
    chapters.push({
      index: finalIdx,
      id: `fb2-ch-${finalIdx}`,
      title: sec.title,
      html: cleanHtml,
      plainText,
    });
    pageTexts.push(plainText);
    toc.push({ id: `fb2-toc-${finalIdx}`, label: sec.title, page: finalIdx, level: 0 });
  });

  if (chapters.length === 0) {
    throw new Error('No readable chapters found inside this FB2 file.');
  }

  const integrity: DocumentIntegrityReport = {
    status: warnings.length > 0 ? 'recovered' : 'ok',
    warnings,
    expectedSections: rawSections.length,
    loadedSections: chapters.length,
    detectedFormat: 'fb2',
  };

  return {
    id: docId,
    title,
    author,
    fileName,
    format: 'fb2',
    path,
    totalPages: chapters.length,
    toc,
    chapters,
    pageTexts,
    cleanupUrls,
    integrity,
    loadedAt: Date.now(),
  };
}

function cleanAndRewriteFb2Html(
  rawHtml: string,
  pageIndex: number,
  idToPage: Map<string, number>,
  resolveHref: (href: string) => { id: string; selector: string } | undefined
): { html: string; plainText: string } {
  const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
  doc.querySelectorAll('style, script, iframe, object, embed').forEach((el) => el.remove());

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
      const targetPage = resolved ? idToPage.get(resolved.id) : undefined;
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
 * Parses FictionBook (.fb2) and zipped FictionBook (.fb2.zip) archives:
 * - Passes a `File` object in browser runtime to avoid `@lingo-reader/fb2-parser`'s `Uint8Array.toString()` bug.
 * - Falls back seamlessly to a pure-TypeScript XML parser when `initFb2File` fails or in Node/jsdom.
 */
export async function parseFb2Bytes(options: {
  docId: string;
  bytes: Uint8Array;
  fileName: string;
  fallbackTitle: string;
  path?: string;
}): Promise<ReaderDocument> {
  const { docId, bytes, fileName, fallbackTitle, path } = options;
  const warnings: string[] = [];

  let fb2Bytes = bytes;
  const isZip =
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04;
  if (isZip || fileName.toLowerCase().endsWith('.fb2.zip')) {
    const zip = await JSZip.loadAsync(bytes);
    const fb2Entry = Object.values(zip.files).find(
      (f) => !f.dir && f.name.toLowerCase().endsWith('.fb2')
    );
    if (!fb2Entry) {
      throw new Error('ZIP archive does not contain an .fb2 e-book file.');
    }
    fb2Bytes = await fb2Entry.async('uint8array');
  }

  const xmlText = decodeTextSmart(fb2Bytes);

  // Use browser `File` workaround for @lingo-reader/fb2-parser; fall back cleanly to pure-TS XML parser
  let parser: Awaited<ReturnType<typeof initFb2File>> | null = null;
  try {
    const isBrowserLike =
      typeof File !== 'undefined' &&
      typeof window !== 'undefined' &&
      typeof (globalThis as { process?: unknown }).process === 'undefined';
    if (isBrowserLike) {
      const fb2File = new File([xmlText], fileName, { type: 'application/x-fictionbook+xml' });
      parser = await initFb2File(fb2File);
    } else {
      return parseFb2XmlFallback({
        docId,
        xmlText,
        fileName,
        fallbackTitle,
        path,
        initialWarnings: warnings,
      });
    }
  } catch {
    return parseFb2XmlFallback({
      docId,
      xmlText,
      fileName,
      fallbackTitle,
      path,
      initialWarnings: warnings,
    });
  }

  try {
    const meta = parser.getMetadata();
    const title = meta.title?.trim() || meta.bookName?.trim() || fallbackTitle;
    const author = meta.author?.name?.trim() || undefined;

    const spine = parser.getSpine();
    const rawChapters: Array<{ id: string; html: string; index: number; title: string }> = [];
    const idToPage = new Map<string, number>();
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
          tmpDoc.querySelector('h1, h2, h3, title')?.textContent?.trim() ||
          `Section ${chapterIndex}`;
        idToPage.set(item.id, chapterIndex);
        rawChapters.push({ id: item.id, html: processed.html, index: chapterIndex, title: heading });
      } catch {
        skippedCount += 1;
        warnings.push(`Skipped unreadable FB2 section #${i + 1}.`);
      }
    }

    try {
      const coverUrl = parser.getCoverImage?.();
      if (
        coverUrl &&
        /^(blob:|data:|https?:)/i.test(coverUrl) &&
        (rawChapters.length === 0 || !rawChapters[0].html.includes(coverUrl))
      ) {
        for (const [k, v] of idToPage.entries()) idToPage.set(k, v + 1);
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
      return parseFb2XmlFallback({
        docId,
        xmlText,
        fileName,
        fallbackTitle,
        path,
        initialWarnings: warnings,
      });
    }

    const chapters: ChapterContent[] = [];
    const pageTexts: string[] = [];
    for (const raw of rawChapters) {
      const { html, plainText } = cleanAndRewriteFb2Html(
        raw.html,
        raw.index,
        idToPage,
        (href) => {
          try {
            return parser!.resolveHref(href);
          } catch {
            return undefined;
          }
        }
      );
      chapters.push({
        index: raw.index,
        id: `fb2-ch-${raw.index}`,
        title: raw.title,
        html,
        plainText,
      });
      pageTexts.push(plainText);
    }

    const toc: TocItem[] = [];
    try {
      parser.getToc().forEach((entry, idx) => {
        let resolved: { id: string; selector: string } | undefined;
        try {
          resolved = entry.href ? parser!.resolveHref(entry.href) : undefined;
        } catch {
          resolved = undefined;
        }
        const page = (resolved && idToPage.get(resolved.id)) || 1;
        const anchor = extractAnchorFromSelector(resolved?.selector);
        if (entry.label?.trim()) {
          toc.push({ id: `fb2-toc-${idx}`, label: entry.label.trim(), page, anchor, level: 0 });
        }
      });
    } catch {
      warnings.push('Could not parse FB2 table of contents.');
    }
    if (toc.length === 0) {
      chapters.forEach((ch) =>
        toc.push({ id: `fb2-ftoc-${ch.index}`, label: ch.title, page: ch.index, level: 0 })
      );
    }

    const integrity: DocumentIntegrityReport = {
      status: warnings.length === 0 ? 'ok' : skippedCount > 0 ? 'partial' : 'recovered',
      warnings,
      expectedSections: spine.length,
      loadedSections: chapters.length,
      detectedFormat: 'fb2',
    };

    const capturedParser = parser;
    return {
      id: docId,
      title,
      author,
      fileName,
      format: 'fb2',
      path,
      totalPages: chapters.length,
      toc,
      chapters,
      pageTexts,
      cleanupUrls: [],
      integrity,
      onDispose: () => {
        try {
          capturedParser.destroy();
        } catch {
          // Ignore teardown issues
        }
      },
      loadedAt: Date.now(),
    };
  } catch {
    try {
      parser.destroy();
    } catch {
      // Ignore
    }
    return parseFb2XmlFallback({
      docId,
      xmlText,
      fileName,
      fallbackTitle,
      path,
      initialWarnings: warnings,
    });
  }
}
