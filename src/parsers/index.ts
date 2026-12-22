import type { LoadedRawDocument } from '../platform/bridge';
import type { ReaderDocument } from '../types/reader';
import { clearBookPageMapCache, computeVirtualBookPageMap } from '../data/virtualPages';
import { parseCbzBytes } from './cbzParser';
import {
  parseCbtBytes,
  parseDocxBytes,
  parseHtmlBytes,
  parseRtfBytes,
  parseXpsBytes,
} from './ebookExtrasParser';
import { parseEpubBytes } from './epubParser';
import { parseFb2Bytes } from './fb2Parser';
import { inspectFileIntegrity, mergeIntegrity } from './integrity';
import { parseMobiOrAzw3Bytes } from './mobiParser';
import { destroyPdfProxy, inspectPdfMetadata } from './pdfEngine';
import { parseMarkdownBytes, parseTextBytes } from './textParser';

export function buildDocumentId(raw: Pick<LoadedRawDocument, 'fileName' | 'path' | 'format'>): string {
  const key = raw.path || `${raw.format}:${raw.fileName}`;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `doc-${(hash >>> 0).toString(36)}`;
}

export async function parseLoadedDocument(raw: LoadedRawDocument): Promise<ReaderDocument> {
  const { effectiveFormat, warnings } = inspectFileIntegrity(
    raw.bytes,
    raw.format,
    raw.fileName
  );
  const docId = buildDocumentId({ ...raw, format: effectiveFormat });
  const common = {
    docId,
    bytes: raw.bytes,
    fileName: raw.fileName,
    fallbackTitle: raw.title,
    path: raw.path,
  };

  let parsed: ReaderDocument;
  switch (effectiveFormat) {
    case 'pdf': {
      const meta = await inspectPdfMetadata(docId, raw.bytes, raw.title);
      parsed = {
        id: docId,
        title: meta.title,
        author: meta.author,
        fileName: raw.fileName,
        format: 'pdf',
        path: raw.path,
        totalPages: meta.totalPages,
        toc: meta.toc,
        pdfBytes: raw.bytes,
        pageTexts: meta.pageTexts,
        cleanupUrls: [],
        indexedPages: Math.min(meta.totalPages, 12),
        loadedAt: Date.now(),
      };
      break;
    }
    case 'epub':
      parsed = await parseEpubBytes(common);
      break;
    case 'mobi':
      parsed = await parseMobiOrAzw3Bytes({ ...common, format: 'mobi' });
      break;
    case 'azw3':
      parsed = await parseMobiOrAzw3Bytes({ ...common, format: 'azw3' });
      break;
    case 'fb2':
      parsed = await parseFb2Bytes(common);
      break;
    case 'docx':
      parsed = await parseDocxBytes(common);
      break;
    case 'rtf':
      parsed = parseRtfBytes(common);
      break;
    case 'html':
      parsed = parseHtmlBytes(common);
      break;
    case 'xps':
      parsed = await parseXpsBytes(common);
      break;
    case 'cbz':
      parsed = await parseCbzBytes(common);
      break;
    case 'cbt':
      parsed = parseCbtBytes(common);
      break;
    case 'md':
      parsed = parseMarkdownBytes(common);
      break;
    case 'txt':
      parsed = parseTextBytes(common);
      break;
  }

  return {
    ...parsed,
    bookPageMap:
      parsed.chapters && !parsed.bookPageMap
        ? computeVirtualBookPageMap(parsed.chapters)
        : parsed.bookPageMap,
    integrity: mergeIntegrity(parsed.integrity, warnings, effectiveFormat),
  };
}

export function releaseDocumentResources(doc: ReaderDocument): void {
  clearBookPageMapCache(doc.id);
  if (doc.format === 'pdf') {
    destroyPdfProxy(doc.id);
  }
  doc.onDispose?.();
  for (const url of doc.cleanupUrls) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore already-revoked URLs
    }
  }
}
