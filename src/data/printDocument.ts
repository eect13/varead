import type { ReaderDocument, TabState } from '../types/reader';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function printViaHiddenIframe(html: string): Promise<void> {
  return new Promise((resolve) => {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.visibility = 'hidden';
    iframe.setAttribute('aria-hidden', 'true');

    const cleanup = () => {
      window.setTimeout(() => {
        iframe.remove();
        resolve();
      }, 250);
    };

    iframe.onload = () => {
      try {
        const win = iframe.contentWindow;
        if (!win) {
          cleanup();
          return;
        }
        win.addEventListener('afterprint', cleanup, { once: true });
        win.focus();
        win.print();
        // Fallback cleanup in case WebView2 does not emit afterprint
        window.setTimeout(cleanup, 2500);
      } catch {
        cleanup();
      }
    };

    iframe.srcdoc = html;
    document.body.appendChild(iframe);
  });
}

/**
 * Prints the active document/chapter cleanly without Varead chrome, sidebars, or toolbars.
 * - Reflowable books: prints the active chapter with clean book typography.
 * - PDFs: prints rendered canvas snapshot(s) from the focused pane (or falls back to window.print()).
 * - Comics (CBZ/CBT): prints the active visible page image(s) scaled to fit.
 */
export async function printReaderDocument(doc: ReaderDocument, tab: TabState): Promise<void> {
  if (doc.chapters && doc.format !== 'pdf' && doc.format !== 'cbz' && doc.format !== 'cbt') {
    const ch = doc.chapters[Math.max(0, Math.min(doc.chapters.length - 1, tab.currentPage - 1))];
    if (!ch) return;
    const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(doc.title)} — ${escapeHtml(ch.title)}</title>
    <style>
      @page { margin: 18mm; }
      body {
        font-family: Georgia, "Times New Roman", serif;
        font-size: 12pt;
        line-height: 1.65;
        color: #111827;
        max-width: 72ch;
        margin: 0 auto;
      }
      .print-meta {
        font-family: system-ui, sans-serif;
        font-size: 9pt;
        color: #6b7280;
        border-bottom: 1px solid #e5e7eb;
        padding-bottom: 6px;
        margin-bottom: 18px;
      }
      img, svg { max-width: 100%; height: auto; page-break-inside: avoid; }
      h1, h2, h3 { page-break-after: avoid; }
    </style>
  </head>
  <body>
    <div class="print-meta">${escapeHtml(doc.title)} · ${escapeHtml(ch.title)}</div>
    ${ch.html}
  </body>
</html>`;
    await printViaHiddenIframe(html);
    return;
  }

  if (doc.format === 'cbz' || doc.format === 'cbt') {
    const page = doc.cbzPages?.[Math.max(0, Math.min(doc.totalPages - 1, tab.currentPage - 1))];
    if (!page) return;
    const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(doc.title)} — Page ${page.index}</title>
    <style>
      @page { margin: 8mm; }
      html, body { margin: 0; padding: 0; text-align: center; background: #fff; }
      img { max-width: 100%; max-height: 98vh; object-fit: contain; }
    </style>
  </head>
  <body>
    <img src="${escapeHtml(page.url)}" alt="Page ${page.index}" />
  </body>
</html>`;
    await printViaHiddenIframe(html);
    return;
  }

  // PDF: grab currently rendered canvas(es) inside focused pane for crisp isolated output
  const canvases = Array.from(
    document.querySelectorAll<HTMLCanvasElement>('[data-pane-focused="true"] .pdf-page-frame canvas')
  );
  if (canvases.length > 0) {
    try {
      const imgs = canvases
        .map((c) => `<img src="${c.toDataURL('image/png')}" alt="PDF page" />`)
        .join('');
      const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(doc.title)}</title>
    <style>
      @page { margin: 6mm; }
      html, body { margin: 0; padding: 0; text-align: center; background: #fff; }
      img { max-width: 100%; max-height: 98vh; object-fit: contain; page-break-after: always; }
      img:last-child { page-break-after: auto; }
    </style>
  </head>
  <body>${imgs}</body>
</html>`;
      await printViaHiddenIframe(html);
      return;
    } catch {
      // Fall through to native window.print()
    }
  }

  window.print();
}
