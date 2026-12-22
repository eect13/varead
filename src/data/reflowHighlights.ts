import type { Annotation } from '../types/reader';

function escapeAttr(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Non-destructively paints saved annotation quotes inline inside reflowable
 * EPUB/MOBI/AZW3/FB2/DOCX/RTF/HTML/MD/TXT chapter HTML using `<mark class="reflow-hl">`.
 * Skips code, pre, script, style, and already-highlighted `<mark>` elements.
 */
export function applyReflowHighlights(html: string, annotations: Annotation[]): string {
  if (!html || annotations.length === 0) return html;

  const usable = annotations
    .map((ann) => ({
      ann,
      needle: ann.quote.replace(/\s+/g, ' ').trim().slice(0, 140),
    }))
    .filter((entry) => entry.needle.length >= 2)
    .sort((a, b) => b.needle.length - a.needle.length);

  if (usable.length === 0) return html;

  const doc = new DOMParser().parseFromString(html, 'text/html');

  for (const { ann, needle } of usable) {
    const lowerNeedle = needle.toLowerCase();
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    const candidates: Text[] = [];
    let node = walker.nextNode();
    while (node) {
      const parent = node.parentElement;
      if (
        parent &&
        !parent.closest('code, pre, script, style, mark') &&
        node.nodeValue &&
        node.nodeValue.toLowerCase().includes(lowerNeedle)
      ) {
        candidates.push(node as Text);
      }
      node = walker.nextNode();
    }

    for (const textNode of candidates) {
      const value = textNode.nodeValue || '';
      const lowerValue = value.toLowerCase();
      const idx = lowerValue.indexOf(lowerNeedle);
      if (idx === -1) continue;

      const before = value.slice(0, idx);
      const matched = value.slice(idx, idx + needle.length);
      const after = value.slice(idx + needle.length);

      const frag = doc.createDocumentFragment();
      if (before) frag.appendChild(doc.createTextNode(before));

      const mark = doc.createElement('mark');
      mark.className = `reflow-hl color-${ann.color}`;
      mark.setAttribute('data-ann-id', ann.id);
      mark.setAttribute('title', escapeAttr(ann.note ? `${ann.note}` : ann.quote));
      mark.textContent = matched;
      frag.appendChild(mark);

      if (after) frag.appendChild(doc.createTextNode(after));
      textNode.replaceWith(frag);
      break; // Paint first matching occurrence per annotation cleanly
    }
  }

  return doc.body.innerHTML;
}

const TTS_ABBREV_RE =
  /\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e|Ch|p|pp|Fig|No|Vol|Ed|Rev|Gen|Lt|Col|Capt|Hon|Ph\.D|U\.S|U\.K|a\.m|p\.m)\.$/i;

function chunkLongSegment(segment: string, maxLen = 200): string[] {
  const trimmed = segment.trim();
  if (trimmed.length <= maxLen) return trimmed ? [trimmed] : [];
  const out: string[] = [];
  let rest = trimmed;
  while (rest.length > maxLen) {
    const windowStr = rest.slice(0, maxLen);
    let cut = Math.max(windowStr.lastIndexOf('; '), windowStr.lastIndexOf(': '));
    if (cut < Math.floor(maxLen * 0.4)) cut = windowStr.lastIndexOf(', ');
    if (cut < Math.floor(maxLen * 0.4)) cut = windowStr.lastIndexOf(' ');
    if (cut <= 0) cut = maxLen;
    else cut += 1;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/**
 * Splits prose into natural Read Aloud sentences without breaking inside decimal/section
 * numbers (`1.2`, `3.14`), common abbreviations (`Dr.`, `Ch. 2`, `e.g.`), or ellipses (`...`).
 * Preserves block line breaks so headings pause before the next paragraph, rejoins hyphenated
 * PDF line wraps, splits CJK terminators (`。！？`), and skips punctuation-only scene breaks.
 */
export function splitReadAloudSentences(raw: string): string[] {
  const unwrapped = raw
    .replace(/\u00AD/g, '')
    .replace(/([A-Za-zÀ-ÖØ-öø-ÿ])-\s*\r?\n\s*([a-zà-öø-ÿ])/g, '$1$2');
  const blocks = unwrapped
    .split(/\r?\n+/)
    .map((b) => b.replace(/\s+/g, ' ').trim())
    .filter((b) => b.length > 0);
  if (blocks.length === 0) return [];

  const sentences: string[] = [];
  const pushSpeakable = (chunk: string) => {
    for (const part of chunkLongSegment(chunk)) {
      if (/[\p{L}\p{N}]/u.test(part)) sentences.push(part);
    }
  };

  for (const cleaned of blocks) {
    let start = 0;

    for (let i = 0; i < cleaned.length; i++) {
      const ch = cleaned[i];
      if (ch === '。' || ch === '！' || ch === '？') {
        const seg = cleaned.slice(start, i + 1).trim();
        if (seg) pushSpeakable(seg);
        start = i + 1;
        continue;
      }

      if (ch !== '.' && ch !== '!' && ch !== '?') continue;

      // Consume repeated terminators / ellipsis (`...`, `?!`)
      let end = i;
      while (
        end + 1 < cleaned.length &&
        (cleaned[end + 1] === '.' || cleaned[end + 1] === '!' || cleaned[end + 1] === '?')
      ) {
        end += 1;
      }
      const isEllipsis = cleaned[i] === '.' && end > i;

      // Decimal / section number check (`1.2`, `3.14`, `1.2:`)
      const prevCh = i > 0 ? cleaned[i - 1] : '';
      const nextCh = end + 1 < cleaned.length ? cleaned[end + 1] : '';
      if (ch === '.' && /\d/.test(prevCh) && /\d/.test(nextCh)) {
        i = end;
        continue;
      }

      // Consume trailing closing quotes/brackets
      let closeEnd = end;
      while (closeEnd + 1 < cleaned.length && /["'”’)\]]/.test(cleaned[closeEnd + 1])) {
        closeEnd += 1;
      }

      const after = closeEnd + 1;
      const atEnd = after >= cleaned.length;
      const hasSpaceAfter = !atEnd && /\s/.test(cleaned[after]);
      if (!atEnd && !hasSpaceAfter) {
        i = closeEnd;
        continue;
      }

      // Skip abbreviations (e.g., `Dr.`, `Mr.`, `Ch.`, `p.m.`, `e.g.`) unless sentence truly ends
      const candidate = cleaned.slice(start, closeEnd + 1).trim();
      if (ch === '.' && !isEllipsis && !atEnd && TTS_ABBREV_RE.test(cleaned.slice(start, end + 1))) {
        i = closeEnd;
        continue;
      }
      if (
        isEllipsis &&
        !atEnd &&
        hasSpaceAfter &&
        /^[a-z]/.test(cleaned.slice(after).trimStart())
      ) {
        i = closeEnd;
        continue;
      }

      if (candidate) {
        pushSpeakable(candidate);
      }
      start = after;
      i = closeEnd;
    }

    const tail = cleaned.slice(start).trim();
    if (tail) pushSpeakable(tail);
  }

  return sentences;
}

/**
 * Highlights the currently spoken Read Aloud sentence inline inside reflowable
 * chapter HTML using `<mark class="tts-reading-span">`. Supports sentences spanning
 * inline tags (`<em>`, `<strong>`, `<span class="cefr-word">`, `<mark>`).
 */
export function applyTtsSentenceHighlight(html: string, sentence: string | null): string {
  if (!html || !sentence) return html;
  const cleaned = sentence.replace(/\s+/g, ' ').trim();
  if (cleaned.length < 2) return html;

  const probes = [cleaned.slice(0, 90), cleaned.slice(0, 48), cleaned.slice(0, 28)].filter(
    (p, idx, arr) => p.length >= 2 && arr.indexOf(p) === idx
  );
  const doc = new DOMParser().parseFromString(html, 'text/html');

  // Fast path: single text-node match
  for (const probe of probes) {
    const lowerProbe = probe.toLowerCase();
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const parent = node.parentElement;
      const val = node.nodeValue ?? '';
      if (parent && !parent.closest('script, style') && val.length > 0) {
        const idx = val.toLowerCase().indexOf(lowerProbe);
        if (idx !== -1) {
          const frag = doc.createDocumentFragment();
          if (idx > 0) frag.appendChild(doc.createTextNode(val.slice(0, idx)));
          const mark = doc.createElement('mark');
          mark.className = 'tts-reading-span';
          mark.textContent = val.slice(idx, idx + probe.length);
          frag.appendChild(mark);
          if (idx + probe.length < val.length) {
            frag.appendChild(doc.createTextNode(val.slice(idx + probe.length)));
          }
          (node as ChildNode).replaceWith(frag);
          return doc.body.innerHTML;
        }
      }
      node = walker.nextNode();
    }
  }

  // Fallback path: sentence spans multiple inline text nodes (e.g., <em>, <strong>, CEFR spans)
  const nodes: Text[] = [];
  const charMap: Array<{ nodeIdx: number; offset: number }> = [];
  let combined = '';
  let lastWasSpace = false;

  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  let cur = walker.nextNode();
  while (cur) {
    const parent = cur.parentElement;
    const raw = cur.nodeValue ?? '';
    if (parent && !parent.closest('script, style') && raw.length > 0) {
      const nodeIdx = nodes.length;
      nodes.push(cur as Text);
      for (let i = 0; i < raw.length; i++) {
        const isSpace = /\s/.test(raw[i]);
        if (isSpace) {
          if (!lastWasSpace && combined.length > 0) {
            combined += ' ';
            charMap.push({ nodeIdx, offset: i });
            lastWasSpace = true;
          }
        } else {
          combined += raw[i];
          charMap.push({ nodeIdx, offset: i });
          lastWasSpace = false;
        }
      }
    }
    cur = walker.nextNode();
  }

  const lowerCombined = combined.toLowerCase();
  for (const probe of probes) {
    const hitStart = lowerCombined.indexOf(probe.toLowerCase());
    if (hitStart === -1) continue;
    const hitEnd = Math.min(charMap.length - 1, hitStart + probe.length - 1);
    const startRef = charMap[hitStart];
    const endRef = charMap[hitEnd];
    if (!startRef || !endRef) continue;

    for (let nIdx = endRef.nodeIdx; nIdx >= startRef.nodeIdx; nIdx--) {
      const textNode = nodes[nIdx];
      const val = textNode.nodeValue ?? '';
      const from = nIdx === startRef.nodeIdx ? startRef.offset : 0;
      const to = nIdx === endRef.nodeIdx ? endRef.offset + 1 : val.length;
      if (from >= to || from < 0 || to > val.length) continue;

      const frag = doc.createDocumentFragment();
      if (from > 0) frag.appendChild(doc.createTextNode(val.slice(0, from)));
      const mark = doc.createElement('mark');
      mark.className = 'tts-reading-span';
      mark.textContent = val.slice(from, to);
      frag.appendChild(mark);
      if (to < val.length) frag.appendChild(doc.createTextNode(val.slice(to)));
      (textNode as ChildNode).replaceWith(frag);
    }
    return doc.body.innerHTML;
  }

  return html;
}

/**
 * Wraps case-insensitive matches of `query` inside reflowable chapter HTML text
 * nodes with `<mark class="search-hit">` (plus `active` on the 1-based
 * `activeOccurrenceInPage`-th match). Skips `<script>` and `<style>` tags.
 */
export function applySearchHighlights(
  html: string,
  query: string,
  activeOccurrenceInPage?: number
): string {
  const needle = query.trim();
  if (!html || !needle) return html;
  const lowerNeedle = needle.toLowerCase();

  const doc = new DOMParser().parseFromString(html, 'text/html');
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let node = walker.nextNode();
  while (node) {
    const parent = node.parentElement;
    if (parent && !parent.closest('script, style') && node.nodeValue) {
      textNodes.push(node as Text);
    }
    node = walker.nextNode();
  }

  let occ = 0;
  for (const textNode of textNodes) {
    const val = textNode.nodeValue ?? '';
    const lowerVal = val.toLowerCase();
    if (!lowerVal.includes(lowerNeedle)) continue;

    const frag = doc.createDocumentFragment();
    let cursor = 0;
    while (cursor < val.length) {
      const idx = lowerVal.indexOf(lowerNeedle, cursor);
      if (idx === -1) {
        frag.appendChild(doc.createTextNode(val.slice(cursor)));
        break;
      }
      if (idx > cursor) {
        frag.appendChild(doc.createTextNode(val.slice(cursor, idx)));
      }
      occ += 1;
      const mark = doc.createElement('mark');
      mark.className =
        activeOccurrenceInPage && occ === activeOccurrenceInPage
          ? 'search-hit active'
          : 'search-hit';
      mark.textContent = val.slice(idx, idx + needle.length);
      frag.appendChild(mark);
      cursor = idx + needle.length;
    }
    textNode.replaceWith(frag);
  }

  return doc.body.innerHTML;
}
