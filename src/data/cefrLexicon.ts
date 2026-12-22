import type { CefrLevel, WordCefrTag } from '../types/reader';

const LEVEL_RANK: Record<WordCefrTag, number> = {
  A1: 1,
  A2: 2,
  B1: 3,
  B2: 4,
  C1: 5,
  C2: 6,
};

// High-signal offline CEFR lexicon for academic, literary, reading, and UX prose.
// Common unlisted words fall back cleanly to morphological & length heuristics.
const C2_WORDS = new Set([
  'ubiquitous', 'perspicacious', 'ephemeral', 'quintessential', 'ameliorate', 'obfuscate',
  'pellucid', 'laconic', 'esoteric', 'verisimilitude', 'serendipity', 'recalcitrant',
  'inexorable', 'fastidious', 'superfluous', 'idiosyncratic', 'verbiage', 'equanimity',
  'cacophony', 'diaphanous', 'evanescent', 'ineffable', 'loquacious', 'magnanimous',
  'parsimonious', 'sagacious', 'salubrious', 'surreptitious', 'ubiquity', 'austerity',
  'monotonic', 'epistemology', 'heuristic', 'orthographic', 'typography', 'lexicon',
  'morphological', 'typographic', 'reflowable', 'monolithic', 'ergonomics', 'bevel',
]);

const C1_WORDS = new Set([
  'coherent', 'cohesive', 'salient', 'juxtapose', 'paradigm', 'pragmatic', 'ambiguous',
  'implicit', 'explicit', 'subtle', 'unmistakable', 'perceive', 'perception', 'simultaneous',
  'simultaneously', 'converge', 'converges', 'divergent', 'autonomous', 'hierarchy',
  'cognitive', 'sustained', 'optimal', 'harmonize', 'harmonizes', 'minimalist', 'distraction',
  'restraint', 'cluttered', 'competes', 'proportional', 'equilibrium', 'asymmetric',
  'symmetry', 'symmetric', 'monogram', 'silhouette', 'anchor', 'resilient', 'deterministic',
  'atomic', 'serialized', 'serialize', 'sanitize', 'sanitized', 'sanitization', 'malformed',
  'obstruct', 'obscure', 'obscures', 'jitter', 'sliver', 'unreadable', 'tactile', 'serene',
  'profound', 'intricate', 'comprehensive', 'eloquent', 'exhaustive', 'meticulous',
  'consequently', 'furthermore', 'nevertheless', 'whereas', 'albeit', 'mitigate',
  'facilitate', 'integrate', 'integrated', 'synthesize', 'articulate', 'underscore',
  'adjacent', 'granular', 'latency', 'arbitrary', 'redundant', 'invariant', 'canonical',
]);

const B2_WORDS = new Set([
  'principle', 'principles', 'psychology', 'interface', 'application', 'exhausting',
  'saturated', 'contrast', 'attention', 'memory', 'disconnected', 'surface', 'surfaces',
  'interrupt', 'interrupted', 'dialog', 'dialogs', 'orientation', 'orient', 'unified',
  'optical', 'plane', 'cluster', 'clusters', 'spatial', 'vertical', 'horizontal',
  'navigation', 'composition', 'continuous', 'measure', 'generous', 'spacing', 'column',
  'responsive', 'collapse', 'collapsing', 'awkwardly', 'geometry', 'geometric', 'balance',
  'balanced', 'comparison', 'compare', 'reference', 'workflow', 'workflows', 'context',
  'contextual', 'vocabulary', 'translate', 'summary', 'summarize', 'simplify', 'annotation',
  'annotations', 'bookmark', 'bookmarks', 'highlight', 'highlights', 'journal', 'export',
  'capsule', 'viewport', 'clamped', 'overflow', 'boundary', 'boundaries', 'persistent',
  'persistence', 'framework', 'architecture', 'component', 'responsive', 'behavior',
  'efficient', 'flexible', 'alternative', 'perspective', 'concept', 'structure', 'pattern',
  'primary', 'secondary', 'distinct', 'relative', 'sequence', 'consistent', 'neutral',
  'visual', 'chapter', 'paragraph', 'sentence', 'footnote', 'document', 'margin', 'outline',
]);

const B1_WORDS = new Set([
  'assume', 'function', 'shared', 'group', 'groups', 'separate', 'separated', 'border',
  'borders', 'layout', 'design', 'reading', 'reader', 'screen', 'toolbar', 'sidebar',
  'search', 'switch', 'toggle', 'scroll', 'button', 'buttons', 'label', 'labels', 'option',
  'choose', 'attach', 'remove', 'cancel', 'update', 'create', 'notice', 'adjust', 'control',
  'controls', 'feature', 'features', 'default', 'smooth', 'gentle', 'clear', 'clean', 'calm',
  'focus', 'margin', 'window', 'shadow', 'badge', 'layer', 'format', 'export', 'import',
  'library', 'archive', 'device', 'offline', 'online', 'listen', 'speech', 'speed', 'voice',
]);

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'your', 'have', 'been', 'will', 'would',
  'into', 'more', 'when', 'where', 'which', 'their', 'there', 'about', 'after', 'before',
  'while', 'they', 'them', 'then', 'than', 'only', 'just', 'like', 'make', 'even', 'very',
  'also', 'back', 'both', 'each', 'some', 'many', 'most', 'much', 'such', 'what', 'here',
  'does', 'done', 'made', 'over', 'down', 'keep', 'turn', 'open', 'close', 'left', 'right',
]);

export function normalizeLemma(rawWord: string): string {
  const clean = rawWord.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, '');
  if (clean.length <= 3) return clean;
  if (clean.endsWith('ies') && clean.length > 4) return clean.slice(0, -3) + 'y';
  if (clean.endsWith('ing') && clean.length > 5) return clean.slice(0, -3);
  if (clean.endsWith('ed') && clean.length > 4) return clean.slice(0, -2);
  if (clean.endsWith('ly') && clean.length > 5) return clean.slice(0, -2);
  if (/(?:ss|sh|ch|x|z|o)es$/.test(clean) && clean.length > 4) return clean.slice(0, -2);
  if (clean.endsWith('s') && !clean.endsWith('ss') && clean.length > 3) return clean.slice(0, -1);
  return clean;
}

export function classifyWordCefr(rawWord: string): WordCefrTag {
  const clean = rawWord.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, '');
  if (!clean || clean.length <= 3 || STOP_WORDS.has(clean)) return 'A1';
  const lemma = normalizeLemma(clean);

  if (C2_WORDS.has(clean) || C2_WORDS.has(lemma)) return 'C2';
  if (C1_WORDS.has(clean) || C1_WORDS.has(lemma)) return 'C1';
  if (B2_WORDS.has(clean) || B2_WORDS.has(lemma)) return 'B2';
  if (B1_WORDS.has(clean) || B1_WORDS.has(lemma)) return 'B1';

  // Light suffix-aware heuristic for academic vocabulary not in the core map
  if (/(ization|isation|osity|aceous|tious|itous|phobia|ology|esque)$/.test(clean) && clean.length >= 10) {
    return 'C2';
  }
  if (/(tion|sion|ment|ance|ence|able|ible|ivity|ality|ically)$/.test(clean) && clean.length >= 9) {
    return 'C1';
  }
  if (clean.length >= 9) return 'B2';
  if (clean.length >= 7) return 'B1';
  if (clean.length >= 5) return 'A2';
  return 'A1';
}

export function meetsCefrThreshold(tag: WordCefrTag, threshold: CefrLevel): boolean {
  if (threshold === 'off') return false;
  return LEVEL_RANK[tag] >= LEVEL_RANK[threshold];
}

/**
 * Safely walks text nodes inside already-sanitized chapter HTML and wraps words
 * meeting the selected CEFR threshold into interactive clickable `<span class="cefr-word">`.
 * Never alters tags, attributes, links, code blocks, or `<pre>` blocks.
 */
export function shadeHtmlWithCefr(html: string, threshold: CefrLevel): string {
  if (threshold === 'off' || !html) return html;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const walker = document.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const nodesToProcess: Text[] = [];

  let current = walker.nextNode();
  while (current) {
    const parent = current.parentElement;
    if (
      parent &&
      !parent.closest('code, pre, script, style, a, mark, .cefr-word') &&
      current.nodeValue &&
      /[A-Za-z]{4,}/.test(current.nodeValue)
    ) {
      nodesToProcess.push(current as Text);
    }
    current = walker.nextNode();
  }

  for (const textNode of nodesToProcess) {
    const value = textNode.nodeValue || '';
    const regex = /\b([A-Za-z][A-Za-z'-]{3,})\b/g;
    let lastIdx = 0;
    let match: RegExpExecArray | null;
    let modified = false;
    const frag = doc.createDocumentFragment();

    while ((match = regex.exec(value)) !== null) {
      const word = match[1];
      const tag = classifyWordCefr(word);
      if (!meetsCefrThreshold(tag, threshold)) continue;

      modified = true;
      if (match.index > lastIdx) {
        frag.appendChild(doc.createTextNode(value.slice(lastIdx, match.index)));
      }
      const span = doc.createElement('span');
      span.className = `cefr-word cefr-${tag}`;
      span.setAttribute('data-word', word);
      span.setAttribute('data-cefr', tag);
      span.setAttribute('title', `${word} (${tag}) — click for dictionary & AI`);
      span.textContent = word;
      frag.appendChild(span);
      lastIdx = match.index + word.length;
    }

    if (modified) {
      if (lastIdx < value.length) {
        frag.appendChild(doc.createTextNode(value.slice(lastIdx)));
      }
      textNode.replaceWith(frag);
    }
  }

  return doc.body.innerHTML;
}
