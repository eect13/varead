import DOMPurify from 'dompurify';
import { marked } from 'marked';
import type { ChapterContent, ReaderDocument, TocItem } from '../types/reader';
import { decodeTextSmart, safeDecodeUri, sanitizeEbookHtml } from './integrity';

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 64);
}

/**
 * Parses Markdown documents with sanitized HTML and auto-generated heading TOC.
 */
export function parseMarkdownBytes(options: {
  docId: string;
  bytes: Uint8Array;
  fileName: string;
  fallbackTitle: string;
  path?: string;
}): ReaderDocument {
  const { docId, bytes, fileName, fallbackTitle, path } = options;
  const text = decodeTextSmart(bytes);
  const rendered = marked.parse(text, { gfm: true, breaks: false, async: false });
  const sanitized = sanitizeEbookHtml(typeof rendered === 'string' ? rendered : '');

  const parsed = new DOMParser().parseFromString(sanitized, 'text/html');
  parsed.querySelectorAll('a[href]').forEach((a) => {
    const rawHref = (a.getAttribute('href') || '').trim();
    if (/^https?:/i.test(rawHref)) {
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    } else if (rawHref.startsWith('#')) {
      const frag = safeDecodeUri(rawHref.slice(1).trim());
      a.setAttribute('data-varead-page', '1');
      if (frag) a.setAttribute('data-varead-anchor', frag);
    }
  });
  const toc: TocItem[] = [];
  const usedIds = new Set<string>();

  parsed.querySelectorAll('h1, h2, h3').forEach((heading, idx) => {
    const label = heading.textContent?.trim();
    if (!label) return;
    const existingId = heading.getAttribute('id')?.trim();
    let id = existingId && !usedIds.has(existingId) ? existingId : '';
    if (!id) {
      const base = slugify(label) || `section-${idx + 1}`;
      let candidate = base;
      let suffix = 1;
      while (usedIds.has(candidate)) {
        candidate = `${base}-${suffix}`;
        suffix += 1;
      }
      id = candidate;
      heading.setAttribute('id', id);
    }
    usedIds.add(id);
    const level = Math.max(0, parseInt(heading.tagName.slice(1), 10) - 1);
    toc.push({ id: `md-toc-${idx}`, label, page: 1, anchor: id, level });
  });

  const derivedTitle =
    parsed.querySelector('h1')?.textContent?.trim() || fallbackTitle;
  const plainText = (parsed.body.textContent || '').replace(/\s+/g, ' ').trim();

  const chapter: ChapterContent = {
    index: 1,
    id: 'md-main',
    title: derivedTitle,
    html: parsed.body.innerHTML,
    plainText,
  };

  return {
    id: docId,
    title: derivedTitle,
    fileName,
    format: 'md',
    path,
    totalPages: 1,
    toc,
    chapters: [chapter],
    pageTexts: [plainText],
    cleanupUrls: [],
    loadedAt: Date.now(),
  };
}

/**
 * Parses plain text files into calm, typographically formatted paragraphs
 * split into readable chapters if large.
 */
export function parseTextBytes(options: {
  docId: string;
  bytes: Uint8Array;
  fileName: string;
  fallbackTitle: string;
  path?: string;
}): ReaderDocument {
  const { docId, bytes, fileName, fallbackTitle, path } = options;
  const raw = decodeTextSmart(bytes).replace(/\r\n/g, '\n');
  let paragraphs = raw
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  // Paginate single-spaced novels/logs cleanly instead of rendering one giant block
  if (paragraphs.length <= 1) {
    const singleLines = raw
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (singleLines.length > 40) {
      paragraphs = singleLines;
    }
  }

  const chunks: string[][] = [];
  const perPage = 16;
  for (let i = 0; i < paragraphs.length; i += perPage) {
    chunks.push(paragraphs.slice(i, i + perPage));
  }
  if (chunks.length === 0) chunks.push(['(Empty text file)']);

  const chapters: ChapterContent[] = chunks.map((group, idx) => {
    const html = group
      .map((para) => {
        const safe = para
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/\n/g, '<br/>');
        return `<p>${safe}</p>`;
      })
      .join('\n');
    return {
      index: idx + 1,
      id: `txt-part-${idx + 1}`,
      title: chunks.length === 1 ? fallbackTitle : `Part ${idx + 1}`,
      html: DOMPurify.sanitize(html),
      plainText: group.join(' '),
    };
  });

  return {
    id: docId,
    title: fallbackTitle,
    fileName,
    format: 'txt',
    path,
    totalPages: chapters.length,
    toc: chapters.map((ch) => ({
      id: `txt-toc-${ch.index}`,
      label: ch.title,
      page: ch.index,
      level: 0,
    })),
    chapters,
    pageTexts: chapters.map((c) => c.plainText),
    cleanupUrls: [],
    loadedAt: Date.now(),
  };
}
