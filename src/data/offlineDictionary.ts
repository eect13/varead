import { classifyWordCefr, normalizeLemma } from './cefrLexicon';
import type { WordCefrTag } from '../types/reader';

export interface DictionaryResult {
  word: string;
  lemma: string;
  cefr: WordCefrTag;
  pos: string;
  ipa: string;
  definition: string;
  example?: string;
  synonyms?: string[];
  source: 'offline' | 'online' | 'morphological';
}

interface OfflineEntry {
  pos: string;
  ipa: string;
  definition: string;
  example?: string;
  synonyms?: string[];
}

const OFFLINE_DICT: Record<string, OfflineEntry> = {
  perception: {
    pos: 'noun',
    ipa: '/pərˈsɛp.ʃən/',
    definition: 'The way the brain organizes and interprets sensory information from the environment.',
    example: 'Figure–ground perception lets the eye separate text cleanly from the page surface.',
    synonyms: ['awareness', 'comprehension', 'discernment'],
  },
  figure: {
    pos: 'noun',
    ipa: '/ˈfɪɡ.jər/',
    definition: 'The primary object of visual focus that stands out against a receding background.',
    synonyms: ['subject', 'foreground', 'form'],
  },
  principle: {
    pos: 'noun',
    ipa: '/ˈprɪn.sə.pəl/',
    definition: 'A foundational truth, rule, or design law that guides consistent decisions.',
    synonyms: ['rule', 'tenet', 'axiom'],
  },
  psychology: {
    pos: 'noun',
    ipa: '/saɪˈkɒl.ə.dʒi/',
    definition: 'The scientific study of the human mind, perception, attention, and behavior.',
  },
  interface: {
    pos: 'noun',
    ipa: '/ˈɪn.tər.feɪs/',
    definition: 'The boundary or set of controls through which a person interacts with software.',
    synonyms: ['surface', 'shell', 'layer'],
  },
  cluttered: {
    pos: 'adjective',
    ipa: '/ˈklʌt.ərd/',
    definition: 'Crowded with too many competing objects or controls, causing visual fatigue.',
    synonyms: ['crowded', 'messy', 'congested'],
  },
  exhausting: {
    pos: 'adjective',
    ipa: '/ɪɡˈzɔː.stɪŋ/',
    definition: 'Draining physical or mental energy through sustained effort or noise.',
  },
  saturated: {
    pos: 'adjective',
    ipa: '/ˈsætʃ.ə.reɪ.tɪd/',
    definition: 'Having intense color purity that strongly draws visual attention.',
  },
  restraint: {
    pos: 'noun',
    ipa: '/rɪˈstreɪnt/',
    definition: 'Deliberate simplicity and moderation; avoiding unnecessary ornamentation.',
    synonyms: ['moderation', 'discipline', 'simplicity'],
  },
  austerity: {
    pos: 'noun',
    ipa: '/ɔːˈstɛr.ə.ti/',
    definition: 'Extreme plainness or stark simplicity in visual style or living.',
    synonyms: ['starkness', 'severity', 'bareness'],
  },
  tactile: {
    pos: 'adjective',
    ipa: '/ˈtæk.taɪl/',
    definition: 'Evoking a pleasant sense of touch, texture, or physical responsiveness.',
  },
  harmonize: {
    pos: 'verb',
    ipa: '/ˈhɑːr.mə.naɪz/',
    definition: 'To bring separate visual or functional elements into balanced agreement.',
    synonyms: ['unify', 'align', 'coordinate'],
  },
  unified: {
    pos: 'adjective',
    ipa: '/ˈjuː.nɪ.faɪd/',
    definition: 'Combined into a single coherent whole with consistent behavior and tone.',
  },
  optical: {
    pos: 'adjective',
    ipa: '/ˈɒp.tɪ.kəl/',
    definition: 'Relating to vision, light balance, and how the eye perceives contrast.',
  },
  proximity: {
    pos: 'noun',
    ipa: '/prɒkˈsɪm.ə.ti/',
    definition: 'Nearness in space; Gestalt principle stating nearby items are perceived as grouped.',
    synonyms: ['closeness', 'nearness', 'adjacency'],
  },
  symmetry: {
    pos: 'noun',
    ipa: '/ˈsɪm.ə.tri/',
    definition: 'Balanced proportion across an axis, producing visual calm and stability.',
    synonyms: ['balance', 'proportion', 'harmony'],
  },
  symmetric: {
    pos: 'adjective',
    ipa: '/sɪˈmɛt.rɪk/',
    definition: 'Mirror-balanced in shape, angle, or spacing around a central line.',
  },
  closure: {
    pos: 'noun',
    ipa: '/ˈkloʊ.ʒər/',
    definition: 'The mind’s tendency to complete missing contours to perceive whole shapes.',
  },
  silhouette: {
    pos: 'noun',
    ipa: '/ˌsɪl.uˈɛt/',
    definition: 'The crisp outer shape or shadow profile of a form against a contrasting ground.',
  },
  unmistakable: {
    pos: 'adjective',
    ipa: '/ˌʌn.mɪˈsteɪ.kə.bəl/',
    definition: 'Immediately recognizable and impossible to confuse with anything else.',
  },
  simultaneous: {
    pos: 'adjective',
    ipa: '/ˌsaɪ.məlˈteɪ.ni.əs/',
    definition: 'Occurring, perceived, or operating at the exact same moment.',
  },
  converge: {
    pos: 'verb',
    ipa: '/kənˈvɜːrdʒ/',
    definition: 'To move toward or meet cleanly at a single central point or spine.',
  },
  anchor: {
    pos: 'noun',
    ipa: '/ˈæŋ.kər/',
    definition: 'A visual or structural reference point that grounds composition and eye flow.',
  },
  typography: {
    pos: 'noun',
    ipa: '/taɪˈpɒɡ.rə.fi/',
    definition: 'The craft of arranging type, measure, spacing, and hierarchy for effortless reading.',
  },
  optimal: {
    pos: 'adjective',
    ipa: '/ˈɒp.tɪ.məl/',
    definition: 'Best or most favorable under the given reading conditions.',
  },
  sustained: {
    pos: 'adjective',
    ipa: '/səˈsteɪnd/',
    definition: 'Continuing steadily over a long duration without loss of comfort or focus.',
  },
  sliver: {
    pos: 'noun',
    ipa: '/ˈslɪv.ər/',
    definition: 'A very thin, cramped strip too narrow to remain usable.',
  },
  jitter: {
    pos: 'noun',
    ipa: '/ˈdʒɪt.ər/',
    definition: 'Unwanted horizontal or vertical micro-shifting of UI controls during updates.',
  },
  atomic: {
    pos: 'adjective',
    ipa: '/əˈtɒm.ɪk/',
    definition: 'Completed as a single indivisible step so partial crashes never corrupt data.',
  },
  sanitize: {
    pos: 'verb',
    ipa: '/ˈsæn.ɪ.taɪz/',
    definition: 'To strip unsafe tags, scripts, or bleeding CSS before rendering untrusted HTML.',
  },
  salient: {
    pos: 'adjective',
    ipa: '/ˈseɪ.li.ənt/',
    definition: 'Standing out noticeably as the most important or relevant detail.',
  },
  coherent: {
    pos: 'adjective',
    ipa: '/koʊˈhɪə.rənt/',
    definition: 'Logically connected, clear, and visually unified throughout.',
  },
  ergonomics: {
    pos: 'noun',
    ipa: '/ˌɜːr.ɡəˈnɒm.ɪks/',
    definition: 'Designing tools for human comfort, efficiency, and reduced fatigue.',
  },
  monogram: {
    pos: 'noun',
    ipa: '/ˈmɒn.ə.ɡræm/',
    definition: 'An emblem formed from one or more interwoven letters.',
  },
};

function morphologicalHint(word: string, lemma: string): string {
  const w = word.toLowerCase();
  if (w.endsWith('tion') || w.endsWith('sion')) return `Noun form expressing the state or action of “${lemma}”.`;
  if (w.endsWith('ly')) return `Adverb describing how an action is carried out (“in a ${lemma} way”).`;
  if (w.endsWith('ment')) return `Noun denoting the result or process related to “${lemma}”.`;
  if (w.endsWith('able') || w.endsWith('ible')) return `Adjective meaning capable of being or suitable to be acted upon.`;
  if (w.endsWith('ing')) return `Present participle / gerund derived from “${lemma}”.`;
  if (w.endsWith('ed')) return `Past tense or adjective form derived from “${lemma}”.`;
  return `Headword “${word}” (base lemma: “${lemma}”). Switch to “AI in Context” for a sentence-aware explanation.`;
}

/**
 * Looks up a word offline first for instant calm feedback; optionally enriches from
 * Free Dictionary API when online, falling back silently with zero console errors.
 */
export async function lookupWord(rawWord: string): Promise<DictionaryResult> {
  const clean = rawWord.trim().replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '');
  const lower = clean.toLowerCase();
  const lemma = normalizeLemma(lower);
  const cefr = classifyWordCefr(clean);

  const hit = OFFLINE_DICT[lower] || OFFLINE_DICT[lemma];
  if (hit) {
    return {
      word: clean,
      lemma,
      cefr,
      pos: hit.pos,
      ipa: hit.ipa,
      definition: hit.definition,
      example: hit.example,
      synonyms: hit.synonyms,
      source: 'offline',
    };
  }

  // Try non-blocking online dictionary enrichment with tight 2.5s timeout
  try {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 2500);
    const res = await fetch(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(lower)}`,
      { signal: controller.signal }
    );
    window.clearTimeout(timeout);
    if (res.ok) {
      const data = await res.json();
      const first = Array.isArray(data) ? data[0] : null;
      const meaning = first?.meanings?.[0];
      const def = meaning?.definitions?.[0];
      if (def?.definition) {
        const phonetic =
          first?.phonetic ||
          (Array.isArray(first?.phonetics) ? first.phonetics.find((p: { text?: string }) => p.text)?.text : '') ||
          `/${lower}/`;
        return {
          word: first?.word || clean,
          lemma,
          cefr,
          pos: meaning?.partOfSpeech || 'term',
          ipa: phonetic,
          definition: def.definition,
          example: def.example,
          synonyms: Array.isArray(meaning?.synonyms) ? meaning.synonyms.slice(0, 4) : undefined,
          source: 'online',
        };
      }
    }
  } catch {
    // Graceful offline fallback with zero error noise
  }

  return {
    word: clean,
    lemma,
    cefr,
    pos: lower.endsWith('ly') ? 'adverb' : lower.endsWith('ing') ? 'verb / noun' : 'word',
    ipa: `/${lower}/`,
    definition: morphologicalHint(clean, lemma),
    source: 'morphological',
  };
}
