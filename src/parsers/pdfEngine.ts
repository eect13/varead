import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type {
  PDFDocumentLoadingTask,
  PDFDocumentProxy,
  PDFPageProxy,
  RenderTask,
} from 'pdfjs-dist/types/src/display/api';
import type { TocItem } from '../types/reader';

// Strictly bundle worker locally via Vite so PDFs work 100% offline with zero CDN dependency.
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface CachedPdf {
  task: PDFDocumentLoadingTask;
  proxy: PDFDocumentProxy;
}

const docCache = new Map<string, CachedPdf>();

export async function getOrLoadPdfProxy(docId: string, bytes: Uint8Array): Promise<PDFDocumentProxy> {
  const cached = docCache.get(docId);
  if (cached) return cached.proxy;

  // Clone buffer because PDF.js transfers the underlying ArrayBuffer to the worker thread.
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);

  const task = pdfjsLib.getDocument({
    data: copy,
    useSystemFonts: true,
  });
  let proxy: PDFDocumentProxy;
  try {
    proxy = await task.promise;
  } catch (err) {
    const name = err && typeof err === 'object' ? (err as { name?: string }).name || '' : '';
    const msg = err instanceof Error ? err.message : String(err);
    if (name === 'PasswordException' || /password|encrypted/i.test(msg)) {
      throw new Error('This PDF is password-protected or encrypted. Unlock it before opening in Varead.');
    }
    if (name === 'InvalidPDFException' || /invalid pdf|corrupt/i.test(msg)) {
      throw new Error('This PDF appears corrupted, incomplete, or truncated and could not be opened.');
    }
    throw err;
  }
  docCache.set(docId, { task, proxy });
  return proxy;
}

export function destroyPdfProxy(docId: string): void {
  const cached = docCache.get(docId);
  if (cached) {
    docCache.delete(docId);
    void cached.task.destroy().catch(() => {
      // Ignore cleanup errors
    });
  }
}

export async function inspectPdfMetadata(
  docId: string,
  bytes: Uint8Array,
  fallbackTitle: string
): Promise<{
  title: string;
  author?: string;
  totalPages: number;
  toc: TocItem[];
  pageTexts: string[];
}> {
  const pdf = await getOrLoadPdfProxy(docId, bytes);
  let title = fallbackTitle;
  let author: string | undefined;

  try {
    const meta = await pdf.getMetadata();
    const info = meta.info as Record<string, unknown> | undefined;
    if (info && typeof info.Title === 'string' && info.Title.trim().length > 0) {
      title = info.Title.trim();
    }
    if (info && typeof info.Author === 'string' && info.Author.trim().length > 0) {
      author = info.Author.trim();
    }
  } catch {
    // Metadata optional
  }

  const toc = await extractOutline(pdf);

  // Cap eager text extraction to the first 12 pages so large PDFs open near-instantly.
  // Later pages are extracted lazily on demand (e.g., for Read Aloud).
  const totalPages = pdf.numPages;
  const pageTexts: string[] = [];
  const indexLimit = Math.min(totalPages, 12);
  for (let p = 1; p <= totalPages; p++) {
    if (p <= indexLimit) {
      try {
        const page = await pdf.getPage(p);
        const content = await page.getTextContent();
        const text = content.items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        pageTexts.push(text);
      } catch {
        pageTexts.push('');
      }
    } else {
      pageTexts.push('');
    }
  }

  return { title, author, totalPages, toc, pageTexts };
}

export async function extractPdfPageText(docId: string, pageNum: number): Promise<string> {
  const cached = docCache.get(docId);
  if (!cached) return '';
  try {
    const page = await cached.proxy.getPage(Math.max(1, Math.min(cached.proxy.numPages, pageNum)));
    const content = await page.getTextContent();
    return content.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  } catch {
    return '';
  }
}

/**
 * Incrementally extracts text for pages `startPage..numPages` during browser idle slices
 * so large PDFs open instantaneously and still become fully searchable in the background.
 */
export function startBackgroundPdfIndexing(
  docId: string,
  startPage: number,
  onPageText: (pageNum: number, text: string) => void
): () => void {
  const cached = docCache.get(docId);
  if (!cached || startPage > cached.proxy.numPages) {
    return () => {};
  }

  let cancelled = false;
  let nextPage = startPage;
  const total = cached.proxy.numPages;

  const schedule = (fn: () => void) => {
    const win = typeof window !== 'undefined' ? (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }) : undefined;
    if (win && typeof win.requestIdleCallback === 'function') {
      win.requestIdleCallback(fn, { timeout: 600 });
    } else {
      globalThis.setTimeout(fn, 45);
    }
  };

  const pump = async () => {
    if (cancelled || nextPage > total || !docCache.has(docId)) return;
    const end = Math.min(total, nextPage + 3); // 4 pages per idle slice for faster full-book search indexing
    for (let p = nextPage; p <= end; p++) {
      if (cancelled) return;
      const text = await extractPdfPageText(docId, p);
      if (cancelled) return;
      onPageText(p, text);
    }
    nextPage = end + 1;
    if (!cancelled && nextPage <= total) {
      schedule(() => void pump());
    }
  };

  schedule(() => void pump());

  return () => {
    cancelled = true;
  };
}

interface OutlineNode {
  title: string;
  dest: unknown;
  items?: OutlineNode[];
}

async function extractOutline(pdf: PDFDocumentProxy): Promise<TocItem[]> {
  try {
    const outline = (await pdf.getOutline()) as OutlineNode[] | null;
    if (!outline || outline.length === 0) return [];
    const items: TocItem[] = [];
    let counter = 0;

    const walk = async (nodes: OutlineNode[], level: number) => {
      for (const node of nodes) {
        let pageNum = 1;
        try {
          if (typeof node.dest === 'string') {
            const resolved = await pdf.getDestination(node.dest);
            if (resolved && resolved[0]) {
              pageNum = (await pdf.getPageIndex(resolved[0] as never)) + 1;
            }
          } else if (Array.isArray(node.dest) && node.dest[0]) {
            pageNum = (await pdf.getPageIndex(node.dest[0] as never)) + 1;
          }
        } catch {
          pageNum = 1;
        }
        counter += 1;
        items.push({
          id: `pdf-toc-${counter}`,
          label: node.title?.trim() || `Section ${counter}`,
          page: Math.max(1, Math.min(pdf.numPages, pageNum)),
          level,
        });
        if (node.items && node.items.length > 0 && level < 3) {
          await walk(node.items, level + 1);
        }
      }
    };

    await walk(outline, 0);
    return items;
  } catch {
    return [];
  }
}

export interface PdfRenderHandle {
  cancel: () => void;
  promise: Promise<{ cssWidth: number; cssHeight: number }>;
}

/**
 * Renders a PDF page into a HiDPI <canvas> plus an aligned selectable TextLayer.
 * Strictly cancels in-flight render tasks to prevent visual ghosting or race errors.
 */
export function renderPdfPageToDom(options: {
  page: PDFPageProxy;
  canvas: HTMLCanvasElement;
  textLayerEl: HTMLDivElement;
  scale: number;
}): PdfRenderHandle {
  const { page, canvas, textLayerEl, scale } = options;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const cssViewport = page.getViewport({ scale });
  const renderViewport = page.getViewport({ scale: scale * dpr });

  canvas.width = Math.max(1, Math.floor(renderViewport.width));
  canvas.height = Math.max(1, Math.floor(renderViewport.height));
  canvas.style.width = `${cssViewport.width}px`;
  canvas.style.height = `${cssViewport.height}px`;

  textLayerEl.innerHTML = '';
  textLayerEl.style.width = `${cssViewport.width}px`;
  textLayerEl.style.height = `${cssViewport.height}px`;
  textLayerEl.style.setProperty('--scale-factor', String(cssViewport.scale));
  textLayerEl.style.setProperty('--total-scale-factor', String(cssViewport.scale));

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      cancel: () => {},
      promise: Promise.resolve({ cssWidth: cssViewport.width, cssHeight: cssViewport.height }),
    };
  }

  let cancelled = false;
  let activeRenderTask: RenderTask | null = null;
  let activeTextLayer: pdfjsLib.TextLayer | null = null;

  const promise = (async () => {
    activeRenderTask = page.render({
      canvas,
      canvasContext: ctx,
      viewport: renderViewport,
    });

    try {
      await activeRenderTask.promise;
    } catch (err) {
      if (isCancelledError(err) || cancelled) {
        return { cssWidth: cssViewport.width, cssHeight: cssViewport.height };
      }
      throw err;
    }

    if (cancelled) {
      return { cssWidth: cssViewport.width, cssHeight: cssViewport.height };
    }

    try {
      const textContent = await page.getTextContent();
      if (cancelled) {
        return { cssWidth: cssViewport.width, cssHeight: cssViewport.height };
      }
      activeTextLayer = new pdfjsLib.TextLayer({
        textContentSource: textContent,
        container: textLayerEl,
        viewport: cssViewport,
      });
      await activeTextLayer.render();
    } catch (err) {
      if (!isCancelledError(err)) {
        // Non-fatal: canvas rendering still succeeded
      }
    }

    return { cssWidth: cssViewport.width, cssHeight: cssViewport.height };
  })();

  return {
    cancel: () => {
      cancelled = true;
      try {
        activeRenderTask?.cancel();
      } catch {
        // Ignore
      }
      try {
        activeTextLayer?.cancel();
      } catch {
        // Ignore
      }
    },
    promise,
  };
}

function isCancelledError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: string }).name;
  return name === 'RenderingCancelledException' || name === 'AbortException';
}
