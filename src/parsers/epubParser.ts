import JSZip from 'jszip';
import type {
  ChapterContent,
  DocumentIntegrityReport,
  ReaderDocument,
  TocItem,
} from '../types/reader';
import { computeVirtualBookPageMap } from '../data/virtualPages';
import {
  getAttrAny,
  hasVisibleContent,
  parseXhtmlBestEffort,
  parseXmlBestEffort,
  queryByLocalName,
  safeDecodeUri,
  sanitizeEbookHtml,
} from './integrity';

function normalizePathSlashes(raw: string): string {
  return raw.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').trim();
}

function getDirName(filePath: string): string {
  const norm = normalizePathSlashes(filePath);
  const slash = norm.lastIndexOf('/');
  return slash >= 0 ? norm.slice(0, slash) : '';
}

function resolveZipPath(baseFile: string, relativeRef: string, opfDir = ''): string {
  const withoutFrag = relativeRef.split('#')[0].split('?')[0];
  const cleanRef = safeDecodeUri(withoutFrag).replace(/\\/g, '/').trim();
  if (!cleanRef) return normalizePathSlashes(baseFile);
  if (cleanRef.startsWith('/')) {
    const trimmed = normalizePathSlashes(cleanRef);
    return opfDir && !trimmed.toLowerCase().startsWith(opfDir.toLowerCase() + '/')
      ? trimmed
      : trimmed;
  }
  const normBase = normalizePathSlashes(baseFile);
  const baseParts = normBase.includes('/') ? normBase.split('/').slice(0, -1) : [];
  const relParts = cleanRef.split('/');
  const combined = [...baseParts];
  for (const part of relParts) {
    if (!part || part === '.') continue;
    if (part === '..') combined.pop();
    else combined.push(part);
  }
  return combined.join('/');
}

function splitHrefAndAnchor(rawHref: string): { pathPart: string; anchor?: string } {
  const hashIdx = rawHref.indexOf('#');
  if (hashIdx === -1) return { pathPart: rawHref.trim() };
  const pathPart = rawHref.slice(0, hashIdx).trim();
  const frag = safeDecodeUri(rawHref.slice(hashIdx + 1).trim());
  return { pathPart, anchor: frag || undefined };
}

function baseNameLower(p: string): string {
  const norm = normalizePathSlashes(p).toLowerCase();
  const slash = norm.lastIndexOf('/');
  return slash >= 0 ? norm.slice(slash + 1) : norm;
}

function stemNameLower(p: string): string {
  const base = baseNameLower(p);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(0, dot) : base;
}

function guessMimeType(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.avif')) return 'image/avif';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  return 'application/octet-stream';
}

function isFontUri(uri: string): boolean {
  return /\.(ttf|otf|woff2?|eot)$/i.test(uri.split('?')[0].split('#')[0]);
}

function isHtmlLikePath(p: string): boolean {
  return /\.(xhtml|html|htm)$/i.test(p.split('?')[0].split('#')[0]);
}

function isImagePath(p: string): boolean {
  return /\.(png|jpe?g|webp|gif|svg|avif|bmp)$/i.test(p.split('?')[0].split('#')[0]);
}

function isNavLikeFile(p: string): boolean {
  const base = baseNameLower(p);
  return base === 'nav.xhtml' || base === 'nav.html' || base === 'toc.ncx';
}

function findZipEntry(
  zip: JSZip,
  targetPath: string,
  opfDir = '',
  warnings?: string[]
): { entry: JSZip.JSZipObject; resolvedPath: string } | null {
  const clean = targetPath.replace(/\\/g, '/').trim();
  const trimmed = clean.replace(/^\.\//, '').replace(/^\/+/, '');
  const decoded = normalizePathSlashes(safeDecodeUri(trimmed));
  const opfPrefixed = opfDir ? `${opfDir}/${trimmed}` : '';
  const opfPrefixedDecoded = opfDir ? `${opfDir}/${decoded}` : '';

  // 1. Direct lookup (including opfDir-relative fallback for root-relative /Images/... refs)
  for (const candidate of [clean, trimmed, decoded, opfPrefixed, opfPrefixedDecoded]) {
    if (!candidate) continue;
    const direct = zip.file(candidate);
    if (direct && !direct.dir) return { entry: direct, resolvedPath: direct.name };
  }

  // 2. Case-insensitive normalized match
  const targetLowers = new Set(
    [trimmed, decoded, opfPrefixed, opfPrefixedDecoded]
      .filter(Boolean)
      .map((s) => s.toLowerCase())
  );
  const allFiles = Object.values(zip.files).filter((f) => !f.dir);
  for (const f of allFiles) {
    const fNorm = normalizePathSlashes(f.name);
    const fLower = fNorm.toLowerCase();
    const fDecodedLower = normalizePathSlashes(safeDecodeUri(fNorm)).toLowerCase();
    if (targetLowers.has(fLower) || targetLowers.has(fDecodedLower)) {
      return { entry: f, resolvedPath: f.name };
    }
  }

  // 3. Unique basename fallback
  const wantBase = baseNameLower(decoded || trimmed);
  if (wantBase) {
    const matches = allFiles.filter(
      (f) => !f.name.includes('__MACOSX/') && baseNameLower(f.name) === wantBase
    );
    if (matches.length === 1) {
      warnings?.push(`Resolved moved archive asset "${targetPath}" → "${matches[0].name}".`);
      return { entry: matches[0], resolvedPath: matches[0].name };
    }
  }

  return null;
}

function firstLocalText(doc: Document, localNames: string[]): string | undefined {
  for (const name of localNames) {
    const matches = queryByLocalName(doc, name);
    for (const el of matches) {
      const text = el.textContent?.trim();
      if (text) return text;
    }
  }
  return undefined;
}

const FONT_OBFUSCATION_ALGS = [
  'http://www.idpf.org/2008/embedding',
  'http://ns.adobe.com/pdf/enc#RC',
];

async function inspectEncryptionXml(zip: JSZip): Promise<Set<string>> {
  const encryptedContentPaths = new Set<string>();
  const encFound = findZipEntry(zip, 'META-INF/encryption.xml');
  if (!encFound) return encryptedContentPaths;

  try {
    const xmlText = await encFound.entry.async('text');
    const { doc } = parseXmlBestEffort(xmlText);
    const encDataNodes = queryByLocalName(doc, 'EncryptedData');
    for (const node of encDataNodes) {
      const methodNode = queryByLocalName(node, 'EncryptionMethod')[0];
      const alg = (methodNode && getAttrAny(methodNode, ['Algorithm'])) || '';
      const isFontObf = FONT_OBFUSCATION_ALGS.some((known) => alg.includes(known));

      const cipherRef = queryByLocalName(node, 'CipherReference')[0];
      const uri = cipherRef ? getAttrAny(cipherRef, ['URI']) || '' : '';
      const normalized = normalizePathSlashes(safeDecodeUri(uri)).toLowerCase();

      if (!normalized || isFontObf || isFontUri(normalized)) continue;
      if (/\.(xhtml|html|htm|xml|svg)$/i.test(normalized)) {
        encryptedContentPaths.add(normalized);
      }
    }
  } catch {
    // Ignore malformed encryption.xml
  }
  return encryptedContentPaths;
}

interface ChapterCandidate {
  id: string;
  href: string;
  entry: JSZip.JSZipObject;
}

interface ParsedChapterDraft {
  id: string;
  href: string;
  index: number;
  title: string;
  parsedDoc: Document;
  bodyEl: HTMLElement | Element;
  plainText: string;
}

function registerChapterKey(
  hrefMap: Map<string, number>,
  stemMap: Map<string, number | null>,
  href: string,
  pageIndex: number
): void {
  const norm = normalizePathSlashes(href).toLowerCase();
  const decoded = normalizePathSlashes(safeDecodeUri(href)).toLowerCase();
  const base = baseNameLower(href);
  const stem = stemNameLower(href);
  hrefMap.set(norm, pageIndex);
  hrefMap.set(decoded, pageIndex);
  if (base && !hrefMap.has(base)) hrefMap.set(base, pageIndex);
  if (stem) {
    if (!stemMap.has(stem)) stemMap.set(stem, pageIndex);
    else if (stemMap.get(stem) !== pageIndex) stemMap.set(stem, null); // ambiguous
  }
}

function resolveChapterIndex(
  hrefMap: Map<string, number>,
  anchorMap: Map<string, number>,
  stemMap: Map<string, number | null>,
  baseHref: string,
  opfDir: string,
  targetPath: string,
  anchor?: string
): number | undefined {
  if (targetPath) {
    const resolved = resolveZipPath(baseHref, targetPath, opfDir).toLowerCase();
    const decoded = normalizePathSlashes(safeDecodeUri(resolved)).toLowerCase();
    const opfPrefixed =
      opfDir && !decoded.startsWith(opfDir.toLowerCase() + '/')
        ? `${opfDir.toLowerCase()}/${decoded}`
        : '';

    const direct =
      hrefMap.get(resolved) ??
      hrefMap.get(decoded) ??
      (opfPrefixed ? hrefMap.get(opfPrefixed) : undefined);
    if (direct !== undefined) return direct;

    const base = baseNameLower(decoded || resolved);
    if (base) {
      const byBase = hrefMap.get(base);
      if (byBase !== undefined) return byBase;
    }

    const stem = stemNameLower(decoded || resolved);
    if (stem) {
      const byStem = stemMap.get(stem);
      if (typeof byStem === 'number') return byStem;
    }
  }

  if (anchor) {
    return anchorMap.get(anchor) ?? anchorMap.get(anchor.toLowerCase());
  }

  return undefined;
}

function directChildByLocalName(el: Element, localName: string): Element | undefined {
  const lower = localName.toLowerCase();
  for (let i = 0; i < el.children.length; i++) {
    const c = el.children[i];
    const tag = (c.localName || c.tagName).toLowerCase();
    if (tag === lower || tag.endsWith(`:${lower}`)) return c;
  }
  return undefined;
}

/**
 * Finds the first `<a>` descendant inside `li` that is NOT nested inside a child `<ol>` or `<ul>`.
 */
function findDirectItemLink(li: Element): HTMLAnchorElement | null {
  const queue: Element[] = Array.from(li.children);
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const tag = (cur.localName || cur.tagName).toLowerCase();
    if (tag === 'ol' || tag === 'ul') continue;
    if (tag === 'a' && cur.getAttribute('href')) return cur as HTMLAnchorElement;
    for (let i = 0; i < cur.children.length; i++) {
      queue.push(cur.children[i]);
    }
  }
  return null;
}

/**
 * Parses an EPUB2/EPUB3 archive offline using JSZip with complete asset, chapter, and TOC recovery.
 */
export async function parseEpubBytes(options: {
  docId: string;
  bytes: Uint8Array;
  fileName: string;
  fallbackTitle: string;
  path?: string;
}): Promise<ReaderDocument> {
  const { docId, bytes, fileName, fallbackTitle, path } = options;
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch (err) {
    throw new Error(
      `Invalid or corrupted EPUB archive: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  const cleanupUrls: string[] = [];
  const warnings: string[] = [];
  let skippedCount = 0;

  // 1. Check META-INF/encryption.xml (ignore font obfuscation)
  const encryptedContent = await inspectEncryptionXml(zip);

  // 2. Locate OPF package file
  let opfPath: string | null = null;
  let opfEntry: JSZip.JSZipObject | null = null;

  const containerFound = findZipEntry(zip, 'META-INF/container.xml');
  if (containerFound) {
    try {
      const containerXml = await containerFound.entry.async('text');
      const { doc: containerDoc, usedFallback } = parseXmlBestEffort(containerXml);
      if (usedFallback) {
        warnings.push('META-INF/container.xml was malformed; parsed using fallback mode.');
      }
      const rootfiles = queryByLocalName(containerDoc, 'rootfile');
      for (const rf of rootfiles) {
        const candidatePath = getAttrAny(rf, ['full-path']);
        if (candidatePath) {
          const foundOpf = findZipEntry(zip, candidatePath, '', warnings);
          if (foundOpf) {
            opfPath = foundOpf.resolvedPath;
            opfEntry = foundOpf.entry;
            break;
          }
        }
      }
    } catch {
      warnings.push('Could not read META-INF/container.xml; scanning archive for package file.');
    }
  } else {
    warnings.push('Missing META-INF/container.xml; scanning archive for EPUB content.');
  }

  if (!opfEntry) {
    const anyOpf = Object.values(zip.files).find(
      (f) => !f.dir && !f.name.includes('__MACOSX/') && f.name.toLowerCase().endsWith('.opf')
    );
    if (anyOpf) {
      opfEntry = anyOpf;
      opfPath = anyOpf.name;
      warnings.push(`Recovered package file directly from "${anyOpf.name}".`);
    }
  }

  const opfDir = opfPath ? getDirName(opfPath) : '';

  // 3. Extract metadata, manifest (case-tolerant), and spine
  let title = fallbackTitle;
  let author: string | undefined;
  const manifest = new Map<string, { href: string; mediaType: string; properties: string }>();
  const manifestLower = new Map<string, string>();
  const navPaths = new Set<string>();
  const spineIds: string[] = [];
  let spinePageMapId: string | null = null;

  if (opfEntry && opfPath) {
    try {
      const opfXml = await opfEntry.async('text');
      const { doc: opfDoc, usedFallback } = parseXmlBestEffort(opfXml);
      if (usedFallback) {
        warnings.push('OPF package XML was malformed; recovered using forgiving parser.');
      }

      title = firstLocalText(opfDoc, ['title']) || fallbackTitle;
      author = firstLocalText(opfDoc, ['creator']);

      const items = queryByLocalName(opfDoc, 'item');
      for (const item of items) {
        const id = getAttrAny(item, ['id'])?.trim();
        const href = getAttrAny(item, ['href'])?.trim();
        if (!id || !href) continue;
        const resolvedHref = resolveZipPath(opfPath, href, opfDir);
        const mediaType = getAttrAny(item, ['media-type']) || '';
        const properties = getAttrAny(item, ['properties']) || '';
        manifest.set(id, { href: resolvedHref, mediaType, properties });
        manifestLower.set(id.toLowerCase(), id);
        if (properties.split(/\s+/).includes('nav')) {
          navPaths.add(normalizePathSlashes(resolvedHref).toLowerCase());
        }
      }

      const spineEl = queryByLocalName(opfDoc, 'spine')[0];
      if (spineEl) {
        const pmAttr = getAttrAny(spineEl, ['page-map'])?.trim();
        if (pmAttr) spinePageMapId = pmAttr;
      }

      const itemrefs = queryByLocalName(opfDoc, 'itemref');
      for (const ref of itemrefs) {
        const idref = getAttrAny(ref, ['idref'])?.trim();
        if (!idref) continue;
        const matchedKey = manifest.has(idref) ? idref : manifestLower.get(idref.toLowerCase());
        if (matchedKey) {
          spineIds.push(matchedKey);
        } else {
          warnings.push(`Spine referenced missing manifest id "${idref}".`);
        }
      }
    } catch {
      warnings.push(`Failed to read OPF package "${opfPath}"; recovering chapters from archive.`);
    }
  }

  // 4. Build candidate chapter list (spine + omitted manifest/archive recovery)
  const candidates: ChapterCandidate[] = [];
  const addedPaths = new Set<string>();

  const pushCandidate = (id: string, entry: JSZip.JSZipObject) => {
    const norm = normalizePathSlashes(entry.name).toLowerCase();
    if (addedPaths.has(norm)) return;
    addedPaths.add(norm);
    candidates.push({ id, href: entry.name, entry });
  };

  let orderedIds = spineIds;
  if (orderedIds.length === 0 && manifest.size > 0) {
    orderedIds = Array.from(manifest.entries())
      .filter(([, meta]) => {
        if (meta.properties.split(/\s+/).includes('nav')) return false;
        return (
          meta.mediaType.includes('html') ||
          meta.mediaType === 'image/svg+xml' ||
          isHtmlLikePath(meta.href)
        );
      })
      .map(([id]) => id);
    if (orderedIds.length > 0) {
      warnings.push('OPF spine was empty; ordered readable chapters from manifest.');
    }
  }

  let drmSkipped = 0;
  for (const id of orderedIds) {
    const item = manifest.get(id);
    if (!item) continue;
    const normHref = normalizePathSlashes(safeDecodeUri(item.href)).toLowerCase();
    if (encryptedContent.has(normHref)) {
      drmSkipped += 1;
      skippedCount += 1;
      continue;
    }
    const found = findZipEntry(zip, item.href, opfDir, warnings);
    if (!found) {
      skippedCount += 1;
      warnings.push(`Missing chapter file "${item.href}" referenced by spine.`);
      continue;
    }
    pushCandidate(id, found.entry);
  }

  // Recover omitted non-nav readable HTML/XHTML files from manifest OR ZIP archive
  const omittedEntries: Array<{ id: string; entry: JSZip.JSZipObject }> = [];
  const omittedSeen = new Set<string>();

  for (const [id, meta] of manifest.entries()) {
    if (meta.properties.split(/\s+/).includes('nav')) continue;
    if (!meta.mediaType.includes('html') && !isHtmlLikePath(meta.href)) continue;
    const found = findZipEntry(zip, meta.href, opfDir);
    if (!found) continue;
    const norm = normalizePathSlashes(found.resolvedPath).toLowerCase();
    if (
      addedPaths.has(norm) ||
      omittedSeen.has(norm) ||
      navPaths.has(norm) ||
      encryptedContent.has(norm) ||
      isNavLikeFile(norm)
    ) {
      continue;
    }
    omittedSeen.add(norm);
    omittedEntries.push({ id, entry: found.entry });
  }

  Object.values(zip.files).forEach((f, idx) => {
    if (f.dir || f.name.includes('__MACOSX/')) return;
    const base = f.name.split('/').pop() || '';
    if (base.startsWith('.')) return;
    if (!isHtmlLikePath(f.name)) return;
    const norm = normalizePathSlashes(f.name).toLowerCase();
    if (
      addedPaths.has(norm) ||
      omittedSeen.has(norm) ||
      navPaths.has(norm) ||
      encryptedContent.has(norm) ||
      isNavLikeFile(norm)
    ) {
      return;
    }
    omittedSeen.add(norm);
    omittedEntries.push({ id: `archive-extra-${idx + 1}`, entry: f });
  });

  omittedEntries.sort((a, b) =>
    a.entry.name.localeCompare(b.entry.name, undefined, { numeric: true, sensitivity: 'base' })
  );

  if (candidates.length === 0) {
    if (drmSkipped > 0 && drmSkipped === orderedIds.length) {
      throw new Error(
        'This EPUB appears to be DRM-protected (encrypted chapters). Varead can only open DRM-free e-books.'
      );
    }
    if (omittedEntries.length > 0) {
      warnings.push(
        `Recovered ${omittedEntries.length} chapter file(s) directly from archive order.`
      );
      omittedEntries.forEach(({ id, entry }) => pushCandidate(id, entry));
    }
  } else {
    if (drmSkipped > 0) {
      warnings.push(`Skipped ${drmSkipped} DRM-encrypted chapter(s).`);
    }
    if (omittedEntries.length > 0) {
      warnings.push(
        `Appended ${omittedEntries.length} chapter(s) found in archive/manifest but omitted from OPF spine.`
      );
      omittedEntries.forEach(({ id, entry }) => pushCandidate(id, entry));
    }
  }

  const expectedSections = orderedIds.length > 0 ? orderedIds.length : candidates.length;

  // Cache blob URLs for embedded images
  const assetUrlCache = new Map<string, string>();
  const getAssetUrl = async (zipPath: string): Promise<string | null> => {
    const cacheKey = normalizePathSlashes(safeDecodeUri(zipPath)).toLowerCase();
    const cached = assetUrlCache.get(cacheKey);
    if (cached) return cached;
    const found = findZipEntry(zip, zipPath, opfDir);
    if (!found) return null;
    try {
      const rawBlob = await found.entry.async('blob');
      if (rawBlob.size === 0) return null;
      const typedBlob = rawBlob.type
        ? rawBlob
        : new Blob([rawBlob], { type: guessMimeType(found.resolvedPath) });
      const url = URL.createObjectURL(typedBlob);
      assetUrlCache.set(cacheKey, url);
      cleanupUrls.push(url);
      return url;
    } catch {
      return null;
    }
  };

  // Pass 1: Parse each chapter, preserve all visual assets, build anchor & stem indexes
  const drafts: ParsedChapterDraft[] = [];
  const hrefToChapterIndex = new Map<string, number>();
  const stemToChapterIndex = new Map<string, number | null>();
  const anchorToChapterIndex = new Map<string, number>();
  const explicitInlinePagebreaks = new Map<number, number>();
  const anchorInlinePagebreaks = new Map<number, number>();

  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i];
    try {
      const rawHtml = await cand.entry.async('text');
      const { doc: parsed, usedFallback } = parseXhtmlBestEffort(rawHtml);
      if (usedFallback) {
        warnings.push(`Repaired malformed XHTML syntax in "${cand.href}".`);
      }

      const bodyEl = parsed.body || parsed.documentElement;
      if (!bodyEl) {
        skippedCount += 1;
        warnings.push(`Skipped empty chapter "${cand.href}".`);
        continue;
      }

      // Convert <object type="image/*" data="..."> (common SVG illustration embed) to <img> BEFORE stripping <object>
      const objects = Array.from(bodyEl.querySelectorAll('object[data]'));
      for (const obj of objects) {
        const dataRef = obj.getAttribute('data')?.trim() || '';
        const objType = obj.getAttribute('type')?.trim().toLowerCase() || '';
        if (!dataRef || (!objType.startsWith('image/') && !isImagePath(dataRef))) continue;
        if (/^(https?:|data:|blob:)/i.test(dataRef)) {
          const img = parsed.createElement('img');
          img.setAttribute('src', dataRef);
          img.setAttribute('alt', obj.textContent?.trim() || 'Illustration');
          img.setAttribute('decoding', 'async');
          obj.replaceWith(img);
        } else {
          const url = await getAssetUrl(resolveZipPath(cand.href, dataRef, opfDir));
          if (url) {
            const img = parsed.createElement('img');
            img.setAttribute('src', url);
            img.setAttribute('alt', obj.textContent?.trim() || 'Illustration');
            img.setAttribute('decoding', 'async');
            obj.replaceWith(img);
          }
        }
      }

      // Rescue inline background-image: url(...) on empty visual containers before stripping `style`
      const styledNodes = Array.from(bodyEl.querySelectorAll('[style*="background"]'));
      for (const node of styledNodes) {
        if ((node.textContent || '').trim() || node.querySelector('img, svg')) continue;
        const styleVal = node.getAttribute('style') || '';
        const bgMatch = styleVal.match(/background(?:-image)?\s*:[^;]*url\(\s*['"]?([^'")]+)['"]?\s*\)/i);
        if (!bgMatch?.[1]) continue;
        const bgRef = bgMatch[1].trim();
        const url = /^(https?:|data:|blob:)/i.test(bgRef)
          ? bgRef
          : await getAssetUrl(resolveZipPath(cand.href, bgRef, opfDir));
        if (url) {
          const img = parsed.createElement('img');
          img.setAttribute('src', url);
          img.setAttribute('alt', 'Illustration');
          img.setAttribute('decoding', 'async');
          node.appendChild(img);
        }
      }

      // Resolve img[src] and lazy-loaded img[data-src]
      const imgs = Array.from(bodyEl.querySelectorAll('img[src], img[data-src]'));
      for (const img of imgs) {
        const src = img.getAttribute('src') || img.getAttribute('data-src');
        if (!src || /^(https?:|data:|blob:)/i.test(src)) continue;
        const url = await getAssetUrl(resolveZipPath(cand.href, src, opfDir));
        if (url) {
          img.setAttribute('src', url);
          img.setAttribute('decoding', 'async');
        }
      }

      // Resolve source[srcset]
      const sources = Array.from(bodyEl.querySelectorAll('source[srcset]'));
      for (const source of sources) {
        const srcset = source.getAttribute('srcset');
        if (!srcset) continue;
        const parts = srcset.split(',').map((p) => p.trim()).filter(Boolean);
        const rewritten: string[] = [];
        for (const part of parts) {
          const [ref, descriptor] = part.split(/\s+/, 2);
          if (!ref || /^(https?:|data:|blob:)/i.test(ref)) {
            rewritten.push(part);
            continue;
          }
          const url = await getAssetUrl(resolveZipPath(cand.href, ref, opfDir));
          if (url) rewritten.push(descriptor ? `${url} ${descriptor}` : url);
        }
        if (rewritten.length > 0) source.setAttribute('srcset', rewritten.join(', '));
      }

      // Resolve SVG <image> (both <image> and <svg:image>)
      const svgImgs = queryByLocalName(bodyEl, 'image');
      for (const img of svgImgs) {
        const src = getAttrAny(img, ['href', 'xlink:href']);
        if (!src || /^(https?:|data:|blob:)/i.test(src)) continue;
        const url = await getAssetUrl(resolveZipPath(cand.href, src, opfDir));
        if (url) {
          img.setAttribute('href', url);
          img.removeAttribute('xlink:href');
          try {
            img.removeAttributeNS('http://www.w3.org/1999/xlink', 'href');
          } catch {
            // Ignore
          }
        }
      }

      // Convert ALL single-image <svg><image href="blob:..."/></svg> wrappers (no vector primitives) into responsive <img>
      const svgs = queryByLocalName(bodyEl, 'svg');
      for (const svg of svgs) {
        const images = queryByLocalName(svg, 'image');
        const hasVector =
          queryByLocalName(svg, 'path').length > 0 ||
          queryByLocalName(svg, 'circle').length > 0 ||
          queryByLocalName(svg, 'rect').length > 0 ||
          queryByLocalName(svg, 'polygon').length > 0 ||
          queryByLocalName(svg, 'text').length > 0;
        if (images.length === 1 && !hasVector) {
          const href = getAttrAny(images[0], ['href', 'xlink:href']);
          if (href && /^(blob:|data:|https?:)/i.test(href)) {
            const replacement = parsed.createElement('img');
            replacement.setAttribute('src', href);
            replacement.setAttribute('alt', 'Cover illustration');
            replacement.setAttribute('decoding', 'async');
            svg.replaceWith(replacement);
          }
        }
      }

      // Strip embedded <style>, <script>, <iframe>, <object>, <embed>, external stylesheets
      bodyEl
        .querySelectorAll('style, script, iframe, object, embed, link[rel="stylesheet"]')
        .forEach((el) => el.remove());

      const preCheckHtml = bodyEl.innerHTML;
      const plainText = (bodyEl.textContent || '').replace(/\s+/g, ' ').trim();
      if (!hasVisibleContent(preCheckHtml, plainText)) {
        continue;
      }

      const chapterIndex = drafts.length + 1;
      const heading =
        bodyEl.querySelector('h1, h2, h3')?.textContent?.trim() ||
        parsed.title?.trim() ||
        `Chapter ${chapterIndex}`;

      registerChapterKey(hrefToChapterIndex, stemToChapterIndex, cand.href, chapterIndex);

      // Index all element IDs & legacy <a name="..."> anchors for accurate link & TOC fallback
      const seenExplicitPb = new Set<Element>();
      const seenAnchorPbNums = new Set<string>();
      bodyEl.querySelectorAll('*').forEach((el) => {
        const id = el.getAttribute('id')?.trim();
        const name = el.getAttribute('name')?.trim();
        if (id && !anchorToChapterIndex.has(id)) {
          anchorToChapterIndex.set(id, chapterIndex);
          anchorToChapterIndex.set(id.toLowerCase(), chapterIndex);
        }
        if (name && !anchorToChapterIndex.has(name)) {
          anchorToChapterIndex.set(name, chapterIndex);
          anchorToChapterIndex.set(name.toLowerCase(), chapterIndex);
        }

        // Detect inline EPUB print pagebreak markers before DOMPurify strips epub:type / role
        const epubType = (getAttrAny(el, ['epub:type', 'type']) || '').toLowerCase();
        const roleAttr = (el.getAttribute('role') || '').toLowerCase();
        if (
          !seenExplicitPb.has(el) &&
          (epubType.includes('pagebreak') ||
            roleAttr === 'doc-pagebreak' ||
            el.classList.contains('pagebreak') ||
            el.classList.contains('page-break'))
        ) {
          seenExplicitPb.add(el);
          return;
        }

        const tag = el.tagName.toLowerCase();
        if ((tag === 'a' || tag === 'span') && id) {
          const textLen = (el.textContent || '').trim().length;
          if (textLen <= 5) {
            const match = id.match(/^(?:page|pg|p)[-_]?(\d{1,5})$/i);
            if (match?.[1]) {
              seenAnchorPbNums.add(match[1]);
            }
          }
        }
      });
      if (seenExplicitPb.size > 0) {
        explicitInlinePagebreaks.set(chapterIndex, seenExplicitPb.size);
      }
      if (seenAnchorPbNums.size > 0) {
        anchorInlinePagebreaks.set(chapterIndex, seenAnchorPbNums.size);
      }

      drafts.push({
        id: cand.id,
        href: cand.href,
        index: chapterIndex,
        title: heading,
        parsedDoc: parsed,
        bodyEl,
        plainText,
      });
    } catch (err) {
      skippedCount += 1;
      warnings.push(
        `Failed to parse chapter "${cand.href}": ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  if (drafts.length === 0) {
    throw new Error('Could not extract readable chapters from this EPUB file.');
  }

  // Pass 2: Rewrite internal <a href> links to stay inside Varead, then sanitize final HTML
  const chapters: ChapterContent[] = [];
  const pageTexts: string[] = [];

  for (const draft of drafts) {
    const anchors = Array.from(draft.bodyEl.querySelectorAll('a[href]'));
    for (const a of anchors) {
      const rawHref = (a.getAttribute('href') || '').trim();
      if (!rawHref) continue;

      if (/^(https?:|mailto:|tel:)/i.test(rawHref)) {
        if (/^https?:/i.test(rawHref)) {
          a.setAttribute('target', '_blank');
          a.setAttribute('rel', 'noopener noreferrer');
        }
        continue;
      }

      if (rawHref.startsWith('#')) {
        const frag = safeDecodeUri(rawHref.slice(1).trim());
        a.setAttribute('data-varead-page', String(draft.index));
        if (frag) a.setAttribute('data-varead-anchor', frag);
        a.setAttribute('href', `#${frag}`);
        continue;
      }

      const { pathPart, anchor } = splitHrefAndAnchor(rawHref);
      const targetPage = resolveChapterIndex(
        hrefToChapterIndex,
        anchorToChapterIndex,
        stemToChapterIndex,
        draft.href,
        opfDir,
        pathPart,
        anchor
      );
      if (targetPage !== undefined) {
        a.setAttribute('data-varead-page', String(targetPage));
        if (anchor) a.setAttribute('data-varead-anchor', anchor);
        a.setAttribute('href', `#varead-p-${targetPage}`);
      } else {
        a.setAttribute('href', '#');
        a.setAttribute('data-varead-broken', 'true');
      }
    }

    const sanitizedHtml = sanitizeEbookHtml(draft.bodyEl.innerHTML);
    chapters.push({
      index: draft.index,
      id: `epub-ch-${draft.index}`,
      title: draft.title,
      html: sanitizedHtml,
      plainText: draft.plainText,
    });
    pageTexts.push(draft.plainText);
  }

  // 5. Parse BOTH EPUB3 <nav> and EPUB2 .ncx TOCs, pick the richest accurate one
  const navToc: TocItem[] = [];
  const navEntryMeta = Array.from(manifest.values()).find((m) =>
    m.properties.split(/\s+/).includes('nav')
  );
  if (navEntryMeta) {
    const navFound = findZipEntry(zip, navEntryMeta.href, opfDir);
    if (navFound) {
      try {
        const navHtml = await navFound.entry.async('text');
        const { doc: navDoc } = parseXhtmlBestEffort(navHtml);
        const navRoots = queryByLocalName(navDoc, 'nav');
        const tocNav =
          navRoots.find((n) => {
            const typeAttr = (getAttrAny(n, ['epub:type', 'type']) || '').toLowerCase();
            const roleAttr = (getAttrAny(n, ['role']) || '').toLowerCase();
            const idAttr = (n.getAttribute('id') || '').toLowerCase();
            return (
              typeAttr.includes('toc') ||
              roleAttr.includes('doc-toc') ||
              idAttr.includes('toc')
            );
          }) || navRoots[0];

        const walkList = (listEl: Element, level: number) => {
          for (let i = 0; i < listEl.children.length; i++) {
            const li = listEl.children[i];
            if ((li.localName || li.tagName).toLowerCase() !== 'li') continue;
            const link = findDirectItemLink(li);
            if (link) {
              const label = link.textContent?.replace(/\s+/g, ' ').trim();
              const rawHref = link.getAttribute('href') || '';
              const { pathPart, anchor } = splitHrefAndAnchor(rawHref);
              const page =
                resolveChapterIndex(
                  hrefToChapterIndex,
                  anchorToChapterIndex,
                  stemToChapterIndex,
                  navFound.resolvedPath,
                  opfDir,
                  pathPart,
                  anchor
                ) ?? 1;
              if (label) {
                navToc.push({
                  id: `epub-toc-${navToc.length + 1}`,
                  label,
                  page,
                  anchor,
                  level: Math.min(3, level),
                });
              }
            }
            const subLists = queryByLocalName(li, 'ol')
              .concat(queryByLocalName(li, 'ul'))
              .filter((sub) => sub.parentElement === li || sub.closest('li') === li);
            const seenSub = new Set<Element>();
            for (const sub of subLists) {
              if (seenSub.has(sub)) continue;
              seenSub.add(sub);
              walkList(sub, level + 1);
            }
          }
        };

        if (tocNav) {
          const allLists = Array.from(tocNav.querySelectorAll('ol, ul'));
          const topList = allLists.find((l) => !l.parentElement?.closest('ol, ul'));
          if (topList) walkList(topList, 0);
        }
      } catch {
        warnings.push('Could not parse EPUB3 navigation document.');
      }
    }
  }

  const ncxToc: TocItem[] = [];
  const ncxMeta = Array.from(manifest.values()).find(
    (m) => m.mediaType === 'application/x-dtbncx+xml' || m.href.toLowerCase().endsWith('.ncx')
  );
  if (ncxMeta) {
    const ncxFound = findZipEntry(zip, ncxMeta.href, opfDir);
    if (ncxFound) {
      try {
        const ncxXml = await ncxFound.entry.async('text');
        const { doc: ncxDoc } = parseXmlBestEffort(ncxXml);
        const navMap = queryByLocalName(ncxDoc, 'navMap')[0] || ncxDoc.documentElement;

        const walkNavPoints = (container: Element, level: number) => {
          for (let i = 0; i < container.children.length; i++) {
            const np = container.children[i];
            const tag = (np.localName || np.tagName).toLowerCase();
            if (tag !== 'navpoint' && !tag.endsWith(':navpoint')) continue;

            // Read ONLY direct navLabel & content children (never descendant navPoints)
            const navLabelEl = directChildByLocalName(np, 'navLabel');
            const labelEl = navLabelEl ? queryByLocalName(navLabelEl, 'text')[0] : undefined;
            const label = labelEl?.textContent?.replace(/\s+/g, ' ').trim();
            const contentEl = directChildByLocalName(np, 'content');
            const rawSrc = contentEl ? getAttrAny(contentEl, ['src']) || '' : '';
            const { pathPart, anchor } = splitHrefAndAnchor(rawSrc);
            const page =
              resolveChapterIndex(
                hrefToChapterIndex,
                anchorToChapterIndex,
                stemToChapterIndex,
                ncxFound.resolvedPath,
                opfDir,
                pathPart,
                anchor
              ) ?? 1;

            if (label) {
              ncxToc.push({
                id: `ncx-toc-${ncxToc.length + 1}`,
                label,
                page,
                anchor,
                level: Math.min(3, level),
              });
            }
            walkNavPoints(np, level + 1);
          }
        };

        if (navMap) walkNavPoints(navMap, 0);
      } catch {
        warnings.push('Could not parse EPUB2 NCX table of contents.');
      }
    }
  }

  let toc: TocItem[] =
    ncxToc.length > navToc.length ? ncxToc : navToc.length > 0 ? navToc : ncxToc;

  // Fallback: inspect inline HTML "Table of Contents" chapter if nav/ncx are sparse
  if (toc.length <= 1 && chapters.length > 1) {
    const candidateTocChapters = chapters.filter(
      (ch, idx) => idx < 3 || /^(table of )?contents$/i.test(ch.title.trim())
    );
    for (const ch of candidateTocChapters) {
      const chDoc = new DOMParser().parseFromString(ch.html, 'text/html');
      const links = Array.from(chDoc.querySelectorAll('a[data-varead-page]'));
      if (links.length >= 2) {
        const extracted: TocItem[] = [];
        links.forEach((a, idx) => {
          const label = a.textContent?.replace(/\s+/g, ' ').trim();
          const page = Number(a.getAttribute('data-varead-page'));
          const anchor = a.getAttribute('data-varead-anchor') || undefined;
          if (label && Number.isFinite(page) && page > 0) {
            extracted.push({ id: `html-toc-${idx + 1}`, label, page, anchor, level: 0 });
          }
        });
        if (extracted.length >= 2) {
          toc = extracted;
          break;
        }
      }
    }
  }

  if (toc.length === 0) {
    chapters.forEach((ch) => {
      toc.push({ id: `ch-toc-${ch.index}`, label: ch.title, page: ch.index, level: 0 });
    });
  }

  // 6. Extract optional EPUB3 <nav epub:type="page-list"> or EPUB2 NCX <pageList> print page counts
  const pageListCounts = new Map<number, number>();
  const bumpPageCount = (chapterIdx: number) => {
    pageListCounts.set(chapterIdx, (pageListCounts.get(chapterIdx) ?? 0) + 1);
  };

  if (navEntryMeta) {
    const navFound = findZipEntry(zip, navEntryMeta.href, opfDir);
    if (navFound) {
      try {
        const navHtml = await navFound.entry.async('text');
        const { doc: navDoc } = parseXhtmlBestEffort(navHtml);
        const pageListNav = queryByLocalName(navDoc, 'nav').find((n) => {
          const typeAttr = (getAttrAny(n, ['epub:type', 'type']) || '').toLowerCase();
          const roleAttr = (getAttrAny(n, ['role']) || '').toLowerCase();
          return typeAttr.includes('page-list') || roleAttr.includes('doc-pagelist');
        });
        if (pageListNav) {
          pageListNav.querySelectorAll('a[href]').forEach((a) => {
            const { pathPart, anchor } = splitHrefAndAnchor(a.getAttribute('href') || '');
            const chIdx = resolveChapterIndex(
              hrefToChapterIndex,
              anchorToChapterIndex,
              stemToChapterIndex,
              navFound.resolvedPath,
              opfDir,
              pathPart,
              anchor
            );
            if (chIdx !== undefined) bumpPageCount(chIdx);
          });
        }
      } catch {
        // Page list optional
      }
    }
  }

  if (pageListCounts.size === 0 && ncxMeta) {
    const ncxFound = findZipEntry(zip, ncxMeta.href, opfDir);
    if (ncxFound) {
      try {
        const ncxXml = await ncxFound.entry.async('text');
        const { doc: ncxDoc } = parseXmlBestEffort(ncxXml);
        const pageTargets = queryByLocalName(ncxDoc, 'pageTarget');
        for (const pt of pageTargets) {
          const contentEl = directChildByLocalName(pt, 'content');
          const rawSrc = contentEl ? getAttrAny(contentEl, ['src']) || '' : '';
          const { pathPart, anchor } = splitHrefAndAnchor(rawSrc);
          const chIdx = resolveChapterIndex(
            hrefToChapterIndex,
            anchorToChapterIndex,
            stemToChapterIndex,
            ncxFound.resolvedPath,
            opfDir,
            pathPart,
            anchor
          );
          if (chIdx !== undefined) bumpPageCount(chIdx);
        }
      } catch {
        // Page list optional
      }
    }
  }

  // 3rd source: Adobe InDesign page-map.xml (application/oebps-page-map+xml)
  if (pageListCounts.size === 0) {
    let pageMapHref: string | null = null;
    if (spinePageMapId) {
      const matchedId = manifest.has(spinePageMapId)
        ? spinePageMapId
        : manifestLower.get(spinePageMapId.toLowerCase());
      if (matchedId) pageMapHref = manifest.get(matchedId)?.href ?? null;
    }
    if (!pageMapHref) {
      for (const meta of manifest.values()) {
        if (
          meta.mediaType.toLowerCase().includes('page-map') ||
          meta.href.toLowerCase().endsWith('page-map.xml')
        ) {
          pageMapHref = meta.href;
          break;
        }
      }
    }
    let pageMapFound = pageMapHref ? findZipEntry(zip, pageMapHref, opfDir) : null;
    if (!pageMapFound) {
      const fallbackEntry = Object.values(zip.files).find(
        (f) => !f.dir && /(^|\/)page-map\.xml$/i.test(f.name)
      );
      if (fallbackEntry) {
        pageMapFound = { entry: fallbackEntry, resolvedPath: fallbackEntry.name };
      }
    }
    if (pageMapFound) {
      try {
        const pmXml = await pageMapFound.entry.async('text');
        const { doc: pmDoc } = parseXmlBestEffort(pmXml);
        const pageEls = queryByLocalName(pmDoc, 'page');
        for (const pageEl of pageEls) {
          const rawHref = getAttrAny(pageEl, ['href']) || '';
          const { pathPart, anchor } = splitHrefAndAnchor(rawHref);
          const chIdx = resolveChapterIndex(
            hrefToChapterIndex,
            anchorToChapterIndex,
            stemToChapterIndex,
            pageMapFound.resolvedPath,
            opfDir,
            pathPart,
            anchor
          );
          if (chIdx !== undefined) bumpPageCount(chIdx);
        }
      } catch {
        // page-map.xml optional
      }
    }
  }

  // 4th source: Inline print pagebreak markers inside chapter XHTML
  if (pageListCounts.size === 0) {
    let explicitTotal = 0;
    for (const c of explicitInlinePagebreaks.values()) explicitTotal += c;
    if (explicitTotal >= Math.max(5, chapters.length)) {
      for (const [chIdx, cnt] of explicitInlinePagebreaks.entries()) {
        pageListCounts.set(chIdx, cnt);
      }
    } else {
      let anchorTotal = 0;
      for (const c of anchorInlinePagebreaks.values()) anchorTotal += c;
      if (anchorTotal >= Math.max(10, chapters.length * 2)) {
        for (const [chIdx, cnt] of anchorInlinePagebreaks.entries()) {
          pageListCounts.set(chIdx, cnt);
        }
      }
    }
  }

  const bookPageMap = computeVirtualBookPageMap(
    chapters,
    pageListCounts.size > 0 ? pageListCounts : undefined
  );

  const integrity: DocumentIntegrityReport = {
    status: warnings.length === 0 ? 'ok' : skippedCount > 0 ? 'partial' : 'recovered',
    warnings,
    expectedSections,
    loadedSections: chapters.length,
    detectedFormat: 'epub',
  };

  return {
    id: docId,
    title,
    author,
    fileName,
    format: 'epub',
    path,
    totalPages: chapters.length,
    toc,
    chapters,
    pageTexts,
    cleanupUrls,
    integrity,
    bookPageMap,
    loadedAt: Date.now(),
  };
}
