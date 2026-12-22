import type { HighlightRect } from '../types/reader';

/**
 * Sorts normalized highlight rects top-to-bottom / left-to-right, drops degenerate
 * empty/full-page boxes, and merges adjacent fragments on the same text line.
 */
export function mergeLineRects(rects: HighlightRect[]): HighlightRect[] {
  const valid = rects
    .map((r) => ({
      x: Math.max(0, Math.min(1, r.x)),
      y: Math.max(0, Math.min(1, r.y)),
      w: Math.max(0, Math.min(1, r.w)),
      h: Math.max(0, Math.min(1, r.h)),
    }))
    .filter((r) => r.w >= 0.002 && r.h >= 0.002 && r.h <= 0.22);

  if (valid.length <= 1) return valid;

  valid.sort((a, b) => {
    if (Math.abs(a.y - b.y) <= 0.008) return a.x - b.x;
    return a.y - b.y;
  });

  const merged: HighlightRect[] = [{ ...valid[0] }];
  for (let i = 1; i < valid.length; i++) {
    const cur = valid[i];
    const prev = merged[merged.length - 1];
    const sameBand =
      Math.abs(cur.y - prev.y) <= 0.008 ||
      (cur.y < prev.y + prev.h && cur.y + cur.h > prev.y && Math.abs(cur.h - prev.h) <= 0.012);
    const prevRight = prev.x + prev.w;
    const curRight = cur.x + cur.w;
    const horizGap = cur.x - prevRight;

    if (sameBand && horizGap <= 0.012) {
      const nextX = Math.min(prev.x, cur.x);
      const nextY = Math.min(prev.y, cur.y);
      const nextRight = Math.max(prevRight, curRight);
      const nextBottom = Math.max(prev.y + prev.h, cur.y + cur.h);
      prev.x = nextX;
      prev.y = nextY;
      prev.w = Math.min(1 - nextX, nextRight - nextX);
      prev.h = Math.min(1 - nextY, nextBottom - nextY);
    } else {
      merged.push({ ...cur });
    }
  }

  return merged;
}

function normalizeClientRects(clientRects: DOMRect[], frameRect: DOMRect): HighlightRect[] {
  const norm: HighlightRect[] = [];
  for (const r of clientRects) {
    if (r.width < 1.5 || r.height < 1.5) continue;
    const x = (r.left - frameRect.left) / frameRect.width;
    const y = (r.top - frameRect.top) / frameRect.height;
    const w = r.width / frameRect.width;
    const h = r.height / frameRect.height;
    norm.push({ x, y, w, h });
  }
  return norm;
}

/**
 * Computes tight normalized highlight rectangles by walking only non-whitespace
 * `SHOW_TEXT` nodes inside `range`, avoiding blank `<br>` and wrapper boxes.
 */
export function computeTightNormalizedRects(
  range: Range,
  frameEl: Element | null
): HighlightRect[] | undefined {
  if (!frameEl || range.collapsed) return undefined;
  const frameRect = frameEl.getBoundingClientRect();
  if (frameRect.width <= 0 || frameRect.height <= 0) return undefined;

  const doc = frameEl.ownerDocument || document;
  const rootNode =
    range.commonAncestorContainer.nodeType === Node.TEXT_NODE
      ? range.commonAncestorContainer
      : range.commonAncestorContainer;

  const rawClientRects: DOMRect[] = [];

  const pushTextSlice = (textNode: Text, rawStart: number, rawEnd: number) => {
    const val = textNode.nodeValue ?? '';
    let s = Math.max(0, Math.min(val.length, rawStart));
    let e = Math.max(s, Math.min(val.length, rawEnd));
    // Trim leading/trailing pure whitespace so blank padding isn't highlighted
    while (s < e && /\s/.test(val[s])) s += 1;
    while (e > s && /\s/.test(val[e - 1])) e -= 1;
    if (s >= e) return;
    const sub = doc.createRange();
    sub.setStart(textNode, s);
    sub.setEnd(textNode, e);
    for (const r of Array.from(sub.getClientRects())) {
      if (r.width >= 1.5 && r.height >= 1.5) rawClientRects.push(r);
    }
  };

  if (rootNode.nodeType === Node.TEXT_NODE) {
    const textNode = rootNode as Text;
    pushTextSlice(textNode, range.startOffset, range.endOffset);
  } else {
    const walker = doc.createTreeWalker(rootNode, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const textNode = node as Text;
      if (range.intersectsNode(textNode) && textNode.nodeValue && textNode.nodeValue.length > 0) {
        const s = textNode === range.startContainer ? range.startOffset : 0;
        const e = textNode === range.endContainer ? range.endOffset : textNode.nodeValue.length;
        pushTextSlice(textNode, s, e);
      }
      node = walker.nextNode();
    }
  }

  if (rawClientRects.length === 0) {
    // Fallback for edge cases where TreeWalker finds no intersecting text nodes
    for (const r of Array.from(range.getClientRects())) {
      if (r.width >= 1.5 && r.height >= 1.5) rawClientRects.push(r);
    }
  }

  const merged = mergeLineRects(normalizeClientRects(rawClientRects, frameRect));
  return merged.length > 0 ? merged.slice(0, 64) : undefined;
}

/**
 * Returns the first annotation whose normalized quads contain `(normX, normY)`
 * within a small hit-test padding margin.
 */
export function hitTestAnnotationAtPoint<T extends { rects?: HighlightRect[] }>(
  annotations: T[],
  normX: number,
  normY: number,
  pad = 0.004
): T | null {
  for (let i = annotations.length - 1; i >= 0; i--) {
    const ann = annotations[i];
    if (!ann.rects || ann.rects.length === 0) continue;
    for (const r of ann.rects) {
      if (
        normX >= r.x - pad &&
        normX <= r.x + r.w + pad &&
        normY >= r.y - pad &&
        normY <= r.y + r.h + pad
      ) {
        return ann;
      }
    }
  }
  return null;
}

/**
 * Walks text nodes inside a rendered PDF.js `.textLayer` and returns normalized
 * highlight rectangle arrays for every case-insensitive occurrence of `query`.
 */
export function computePdfSearchRects(
  textLayerEl: HTMLElement,
  frameEl: Element,
  query: string
): HighlightRect[][] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const frameRect = frameEl.getBoundingClientRect();
  if (frameRect.width <= 0 || frameRect.height <= 0) return [];

  const doc = frameEl.ownerDocument || document;
  const walker = doc.createTreeWalker(textLayerEl, NodeFilter.SHOW_TEXT);
  const nodes: Array<{ node: Text; start: number; end: number }> = [];
  let combined = '';
  let current = walker.nextNode();
  while (current) {
    const textNode = current as Text;
    const val = textNode.nodeValue ?? '';
    if (val.length > 0) {
      const start = combined.length;
      combined += val;
      nodes.push({ node: textNode, start, end: combined.length });
    }
    current = walker.nextNode();
  }

  if (!combined) return [];
  const lower = combined.toLowerCase();
  const matches: HighlightRect[][] = [];
  let fromIdx = 0;

  while (matches.length < 150) {
    const idx = lower.indexOf(needle, fromIdx);
    if (idx === -1) break;
    const endIdx = idx + needle.length;
    const matchClientRects: DOMRect[] = [];

    for (const seg of nodes) {
      if (seg.end <= idx) continue;
      if (seg.start >= endIdx) break;
      const localStart = Math.max(0, idx - seg.start);
      const localEnd = Math.min(seg.end - seg.start, endIdx - seg.start);
      if (localStart >= localEnd) continue;
      const r = doc.createRange();
      r.setStart(seg.node, localStart);
      r.setEnd(seg.node, localEnd);
      for (const cr of Array.from(r.getClientRects())) {
        if (cr.width >= 1 && cr.height >= 1) matchClientRects.push(cr);
      }
    }

    const merged = mergeLineRects(normalizeClientRects(matchClientRects, frameRect));
    if (merged.length > 0) {
      matches.push(merged);
    }
    fromIdx = endIdx;
  }

  return matches;
}
