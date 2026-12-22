export interface TextSegment {
  node: Text;
  start: number;
  end: number;
}

export function extractSentenceAround(text: string, target: string): string {
  if (!text) return target;
  const idx = text.toLowerCase().indexOf(target.toLowerCase());
  if (idx === -1) return text.slice(0, 260);
  const start = Math.max(
    0,
    Math.max(text.lastIndexOf('.', idx), text.lastIndexOf('!', idx), text.lastIndexOf('?', idx)) + 1
  );
  const nextDots = [
    text.indexOf('.', idx + target.length),
    text.indexOf('!', idx + target.length),
    text.indexOf('?', idx + target.length),
  ].filter((n) => n !== -1);
  const end =
    nextDots.length > 0 ? Math.min(...nextDots) + 1 : Math.min(text.length, idx + target.length + 120);
  return text.slice(start, end).replace(/\s+/g, ' ').trim();
}

/**
 * Finds the DOM Range for a spoken sentence without mutating any DOM nodes.
 * When multiple occurrences exist in Book Paginated mode, prefers the match
 * already visible on screen or ahead of the current column so repeated text
 * never snaps back to Page 1.
 */
export function findTtsSentenceRangeInElement(
  root: HTMLElement,
  sentence: string,
  preferLeftPx?: number,
  clipRightPx?: number
): Range | null {
  const clean = sentence.replace(/\s+/g, ' ').trim();
  if (!clean) return null;

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      const tag = parent.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const segments: TextSegment[] = [];
  let normalized = '';
  const charToNodePos: Array<{ segIdx: number; offset: number }> = [];
  let prevWasSpace = true;

  let current: Node | null;
  while ((current = walker.nextNode())) {
    const textNode = current as Text;
    const raw = textNode.nodeValue ?? '';
    if (!raw) continue;
    const segIdx = segments.length;
    segments.push({ node: textNode, start: normalized.length, end: normalized.length });
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (/\s/.test(ch)) {
        if (!prevWasSpace) {
          normalized += ' ';
          charToNodePos.push({ segIdx, offset: i });
          prevWasSpace = true;
        }
      } else {
        normalized += ch;
        charToNodePos.push({ segIdx, offset: i });
        prevWasSpace = false;
      }
    }
    segments[segIdx].end = normalized.length;
  }

  if (!normalized || charToNodePos.length === 0) return null;

  const lowerHay = normalized.toLowerCase();
  const candidates = [clean];
  if (clean.length > 72) candidates.push(clean.slice(0, 72).trim());
  if (clean.length > 36) candidates.push(clean.slice(0, 36).trim());

  const matchedRanges: Range[] = [];
  for (const needle of candidates) {
    const lowerNeedle = needle.toLowerCase();
    if (!lowerNeedle) continue;
    let from = 0;
    while (from <= lowerHay.length - lowerNeedle.length) {
      const idx = lowerHay.indexOf(lowerNeedle, from);
      if (idx === -1) break;
      const endIdx = Math.min(charToNodePos.length - 1, idx + lowerNeedle.length - 1);
      const startPos = charToNodePos[idx];
      const endPos = charToNodePos[endIdx];
      if (startPos && endPos) {
        try {
          const r = document.createRange();
          r.setStart(segments[startPos.segIdx].node, startPos.offset);
          r.setEnd(segments[endPos.segIdx].node, endPos.offset + 1);
          matchedRanges.push(r);
        } catch {
          // Ignore invalid range endpoints
        }
      }
      from = idx + Math.max(1, lowerNeedle.length);
      if (matchedRanges.length >= 24) break;
    }
    if (matchedRanges.length > 0) break;
  }

  if (matchedRanges.length === 0) return null;
  if (matchedRanges.length === 1 || preferLeftPx === undefined) {
    return matchedRanges[0];
  }

  const rightBound = (clipRightPx ?? preferLeftPx + 900) + 8;
  const leftBound = preferLeftPx - 8;
  // 1) Prefer a match already inside the visible page/spread
  for (const r of matchedRanges) {
    const rect = r.getClientRects()[0] ?? r.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    if (rect.left >= leftBound && rect.left <= rightBound) return r;
  }
  // 2) Otherwise prefer the first match ahead of the current column
  for (const r of matchedRanges) {
    const rect = r.getClientRects()[0] ?? r.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    if (rect.left >= leftBound) return r;
  }
  return matchedRanges[0];
}
