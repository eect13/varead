import JSZip from 'jszip';
import type { CbzPage, DocumentIntegrityReport, ReaderDocument } from '../types/reader';

const IMAGE_EXTENSIONS = /\.(png|jpe?g|jfif|webp|gif|bmp|avif|svg)$/i;

function mimeFromName(name: string): string {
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
 * Parses a CBZ comic/manga archive.
 * - Filters out macOS metadata (`__MACOSX/`) and hidden dotfiles.
 * - Uses natural numeric sorting so `page2.jpg` always precedes `page10.jpg`.
 * - Tracks all created object URLs for deterministic revocation on close.
 */
export async function parseCbzBytes(options: {
  docId: string;
  bytes: Uint8Array;
  fileName: string;
  fallbackTitle: string;
  path?: string;
}): Promise<ReaderDocument> {
  const { docId, bytes, fileName, fallbackTitle, path } = options;

  // Detect RAR magic signature inside misnamed or true .cbr comic archives
  if (bytes.length >= 4 && bytes[0] === 0x52 && bytes[1] === 0x61 && bytes[2] === 0x72 && bytes[3] === 0x21) {
    throw new Error(
      'RAR-compressed .cbr archives require an external RAR decoder. Convert to .cbz or .cbt to read offline in Varead.'
    );
  }

  // Detect 7-Zip magic signature inside misnamed comic archives
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x37 &&
    bytes[1] === 0x7a &&
    bytes[2] === 0xbc &&
    bytes[3] === 0xaf &&
    bytes[4] === 0x27 &&
    bytes[5] === 0x1c
  ) {
    throw new Error(
      '7-Zip compressed comic archives require conversion to .cbz or .cbt to read offline in Varead.'
    );
  }

  const zip = await JSZip.loadAsync(bytes);

  const imageEntries = Object.values(zip.files)
    .filter((entry) => {
      if (entry.dir) return false;
      if (entry.name.includes('__MACOSX/')) return false;
      const base = entry.name.split('/').pop() || '';
      if (base.startsWith('.')) return false;
      return IMAGE_EXTENSIONS.test(base);
    })
    .sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    );

  if (imageEntries.length === 0) {
    throw new Error('No supported images found inside this CBZ archive.');
  }

  const cleanupUrls: string[] = [];
  const cbzPages: CbzPage[] = [];
  const warnings: string[] = [];
  let skippedCount = 0;

  for (let i = 0; i < imageEntries.length; i++) {
    const entry = imageEntries[i];
    try {
      const blob = await entry.async('blob');
      if (blob.size === 0) {
        skippedCount += 1;
        warnings.push(`Skipped empty image "${entry.name}".`);
        continue;
      }
      const typed = blob.type ? blob : new Blob([blob], { type: mimeFromName(entry.name) });
      const url = URL.createObjectURL(typed);
      cleanupUrls.push(url);
      cbzPages.push({
        index: cbzPages.length + 1,
        name: entry.name.split('/').pop() || `Page ${cbzPages.length + 1}`,
        url,
      });
    } catch {
      skippedCount += 1;
      warnings.push(`Skipped corrupted image "${entry.name}".`);
    }
  }

  if (cbzPages.length === 0) {
    throw new Error('No readable images could be extracted from this CBZ archive.');
  }

  const integrity: DocumentIntegrityReport = {
    status: warnings.length === 0 ? 'ok' : skippedCount > 0 ? 'partial' : 'recovered',
    warnings,
    expectedSections: imageEntries.length,
    loadedSections: cbzPages.length,
    detectedFormat: 'cbz',
  };

  return {
    id: docId,
    title: fallbackTitle,
    fileName,
    format: 'cbz',
    path,
    totalPages: cbzPages.length,
    toc: cbzPages.map((p) => ({
      id: `cbz-p-${p.index}`,
      label: `Page ${p.index} — ${p.name}`,
      page: p.index,
      level: 0,
    })),
    cbzPages,
    pageTexts: cbzPages.map((p) => p.name),
    cleanupUrls,
    integrity,
    loadedAt: Date.now(),
  };
}
