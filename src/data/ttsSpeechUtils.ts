import { PATH_MAP } from '@mintplex-labs/piper-tts-web';
import type { TtsEngineId } from '../types/reader';

export interface PiperVoiceOption {
  id: string;
  label: string;
  langCode: string;
  region: string;
  langLabel: string;
  speaker: string;
  quality: string;
}

export interface LanguageOption {
  code: string;
  label: string;
  count: number;
}

export interface VoiceLanguageMismatch {
  detectedCode: string;
  detectedLabel: string;
  activeVoiceLangLabel: string;
  engineName: string;
  suggestedPiperVoice: PiperVoiceOption | null;
}

export const KOKORO_VOICE_IDS = new Set([
  'af_heart',
  'af_bella',
  'af_nicole',
  'af_sarah',
  'am_fenrir',
  'am_michael',
  'am_puck',
  'bf_emma',
  'bm_george',
  'bm_fable',
]);

const LANGUAGE_NAMES: Record<string, string> = {
  ar: 'Arabic',
  ca: 'Catalan',
  cs: 'Czech',
  cy: 'Welsh',
  da: 'Danish',
  de: 'German',
  el: 'Greek',
  en: 'English',
  es: 'Spanish',
  fa: 'Persian',
  fi: 'Finnish',
  fr: 'French',
  hu: 'Hungarian',
  is: 'Icelandic',
  it: 'Italian',
  ja: 'Japanese',
  ka: 'Georgian',
  kk: 'Kazakh',
  ko: 'Korean',
  lb: 'Luxembourgish',
  ne: 'Nepali',
  nl: 'Dutch',
  no: 'Norwegian',
  pl: 'Polish',
  pt: 'Portuguese',
  ro: 'Romanian',
  ru: 'Russian',
  sk: 'Slovak',
  sl: 'Slovenian',
  sr: 'Serbian',
  sv: 'Swedish',
  sw: 'Swahili',
  tr: 'Turkish',
  uk: 'Ukrainian',
  vi: 'Vietnamese',
  zh: 'Chinese',
};

const REGION_LABELS: Record<string, string> = {
  US: 'US',
  GB: 'UK',
  ES: 'Spain',
  MX: 'Mexico',
  BR: 'Brazil',
  PT: 'Portugal',
  BE: 'Belgium',
  NL: 'Netherlands',
  CN: 'Mandarin',
  JO: 'Jordan',
  DE: 'Germany',
  FR: 'France',
  IT: 'Italy',
  RU: 'Russia',
  UA: 'Ukraine',
  VN: 'Vietnam',
};

const QUALITY_RANK: Record<string, number> = {
  medium: 4,
  high: 3,
  low: 2,
  x_low: 1,
};

const QUALITY_LABEL: Record<string, string> = {
  x_low: 'Compact',
  low: 'Light',
  medium: 'Medium',
  high: 'High',
};

const PREFERRED_PIPER_VOICES: Record<string, string> = {
  en: 'en_US-lessac-medium',
  fr: 'fr_FR-siwis-medium',
  de: 'de_DE-thorsten-medium',
  es: 'es_ES-davefx-medium',
  it: 'it_IT-paola-medium',
  pt: 'pt_BR-faber-medium',
  zh: 'zh_CN-huayan-medium',
  ru: 'ru_RU-irina-medium',
  ar: 'ar_JO-kareem-medium',
  vi: 'vi_VN-vais1000-medium',
  pl: 'pl_PL-gosia-medium',
  nl: 'nl_BE-nathalie-medium',
  tr: 'tr_TR-dfki-medium',
  uk: 'uk_UA-ukrainian_tts-medium',
};

const VOICE_PREVIEW_SAMPLES: Record<string, string> = {
  en: 'Varead calm reading voice preview.',
  fr: 'Voici un aperçu calme de la voix de lecture dans Varead.',
  es: 'Esta es una vista previa tranquila de la voz de lectura en Varead.',
  de: 'Dies ist eine ruhige Vorschau der Vorlesestimme in Varead.',
  it: 'Questa è un’anteprima calma della voce di lettura in Varead.',
  pt: 'Esta é uma prévia tranquila da voz de leitura no Varead.',
  zh: '这是 Varead 朗读声音的平静预览。',
  ja: 'これは Varead の読み上げ音声のプレビューです。',
  ko: 'Varead 읽기 음성 미리 듣기입니다.',
  ru: 'Это спокойный образец голоса для чтения в Varead.',
  ar: 'هذا نموذج هادئ لصوت القراءة في فاريد.',
  nl: 'Dit is een rustig voorbeeld van de voorleesstem in Varead.',
  pl: 'To jest spokojny przykład głosu lektora w Varead.',
  tr: 'Bu, Varead okuma sesinin sakin bir önizlemesidir.',
  vi: 'Đây là bản nghe thử giọng đọc nhẹ nhàng trong Varead.',
  uk: 'Це спокійний зразок голосу для читання у Varead.',
  sv: 'Det här är ett lugnt prov på uppläsningsrösten i Varead.',
  fi: 'Tämä on rauhallinen esimerkkipuhunta Vareadissa.',
  cs: 'Toto je klidná ukázka hlasu pro čtení ve Vareadu.',
  el: 'Αυτό είναι ένα ήρεμο δείγμα φωνής ανάγνωσης στο Varead.',
  fa: 'این یک پیش‌نمایش آرام از صدای خواندن در Varead است.',
  ro: 'Aceasta este o previzualizare calmă a vocii de citire în Varead.',
  hu: 'Ez a Varead olvasóhangjának nyugodt előnézete.',
  da: 'Dette er en rolig forhåndsvisning af oplæsningsstemmen i Varead.',
  no: 'Dette er en rolig forhåndsvisning av lesestemmen i Varead.',
  ca: 'Aquesta és una vista prèvia tranquil·la de la veu de lectura a Varead.',
};

export function getVoicePreviewSample(langCode: string | null): string {
  const norm = (langCode ?? '').toLowerCase().split(/[-_]/)[0];
  return VOICE_PREVIEW_SAMPLES[norm] ?? VOICE_PREVIEW_SAMPLES.en;
}

export function getLanguageDisplayName(code: string): string {
  const norm = (code || '').toLowerCase().split(/[-_]/)[0];
  return LANGUAGE_NAMES[norm] ?? (norm ? norm.toUpperCase() : 'Unknown');
}

function titleCaseSpeaker(raw: string): string {
  return raw
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => {
      const lower = part.toLowerCase();
      if (lower === 'hfc' || lower === 'mls' || lower === 'nst' || lower === 'upmc' || lower === 'dfki' || lower === 'rdh' || lower === 'upc') {
        return lower.toUpperCase();
      }
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join(' ');
}

function parsePiperVoiceId(id: string): PiperVoiceOption {
  const match = id.match(/^([a-z]{2})_([A-Z]{2})-(.+)-(x_low|low|medium|high)$/);
  if (!match) {
    const langCode = id.split('_')[0]?.toLowerCase() || 'en';
    return {
      id,
      label: id,
      langCode,
      region: '',
      langLabel: getLanguageDisplayName(langCode),
      speaker: id,
      quality: 'medium',
    };
  }
  const [, langCode, region, rawSpeaker, quality] = match;
  const langLabel = getLanguageDisplayName(langCode);
  const speaker = titleCaseSpeaker(rawSpeaker);
  const qLabel = QUALITY_LABEL[quality] ?? quality;
  const showRegion =
    langCode === 'en' || langCode === 'es' || langCode === 'pt' || langCode === 'nl';
  const regionText = showRegion ? ` ${REGION_LABELS[region] ?? region}` : '';
  return {
    id,
    label: `${speaker} — ${langLabel}${regionText} (${qLabel})`,
    langCode,
    region,
    langLabel,
    speaker,
    quality,
  };
}

export const PIPER_VOICE_LIST: PiperVoiceOption[] = Object.keys(PATH_MAP)
  .map(parsePiperVoiceId)
  .sort((a, b) => {
    if (a.langCode !== b.langCode) {
      if (a.langCode === 'en') return -1;
      if (b.langCode === 'en') return 1;
      return a.langLabel.localeCompare(b.langLabel);
    }
    const pref = PREFERRED_PIPER_VOICES[a.langCode];
    if (pref) {
      if (a.id === pref && b.id !== pref) return -1;
      if (b.id === pref && a.id !== pref) return 1;
    }
    const qDiff = (QUALITY_RANK[b.quality] ?? 0) - (QUALITY_RANK[a.quality] ?? 0);
    if (qDiff !== 0) return qDiff;
    if (a.region !== b.region) return a.region.localeCompare(b.region);
    return a.speaker.localeCompare(b.speaker);
  });

export const PIPER_LANGUAGES: LanguageOption[] = (() => {
  const counts = new Map<string, { label: string; count: number }>();
  for (const v of PIPER_VOICE_LIST) {
    const cur = counts.get(v.langCode);
    if (cur) cur.count += 1;
    else counts.set(v.langCode, { label: v.langLabel, count: 1 });
  }
  return Array.from(counts.entries())
    .map(([code, meta]) => ({ code, label: meta.label, count: meta.count }))
    .sort((a, b) => {
      if (a.code === 'en') return -1;
      if (b.code === 'en') return 1;
      return a.label.localeCompare(b.label);
    });
})();

export function isValidVoiceForEngine(engine: TtsEngineId, voiceId: string): boolean {
  if (!voiceId) return engine === 'system';
  if (engine === 'system') return true;
  if (engine === 'kokoro') return KOKORO_VOICE_IDS.has(voiceId);
  if (engine === 'piper') return Object.prototype.hasOwnProperty.call(PATH_MAP, voiceId);
  return false;
}

export function resolveValidVoiceId(engine: TtsEngineId, voiceId: string | undefined): string {
  const cleaned = (voiceId ?? '').trim();
  if (engine === 'system') return cleaned;
  if (engine === 'kokoro') {
    return KOKORO_VOICE_IDS.has(cleaned) ? cleaned : 'af_heart';
  }
  if (engine === 'piper') {
    return Object.prototype.hasOwnProperty.call(PATH_MAP, cleaned)
      ? cleaned
      : 'en_US-lessac-medium';
  }
  return cleaned;
}

export function findRecommendedPiperVoiceForLang(langCode: string): PiperVoiceOption | null {
  const norm = langCode.toLowerCase().split(/[-_]/)[0];
  const matches = PIPER_VOICE_LIST.filter((v) => v.langCode === norm);
  if (matches.length === 0) return null;
  if (norm === 'en') {
    return matches.find((v) => v.id === 'en_US-lessac-medium') ?? matches[0];
  }
  return matches[0];
}

export function getVoiceLanguageCode(
  engine: TtsEngineId,
  voiceId: string,
  systemVoices?: SpeechSynthesisVoice[]
): string | null {
  if (engine === 'kokoro') return 'en';
  if (engine === 'piper') {
    const valid = resolveValidVoiceId('piper', voiceId);
    const code = valid.split('_')[0]?.toLowerCase();
    return code || 'en';
  }
  if (engine === 'system' && systemVoices && systemVoices.length > 0) {
    const chosen =
      (voiceId
        ? systemVoices.find((v) => v.voiceURI === voiceId || v.name === voiceId)
        : undefined) ??
      systemVoices.find((v) => v.default) ??
      systemVoices[0];
    if (chosen?.lang) {
      return chosen.lang.toLowerCase().split(/[-_]/)[0] || null;
    }
  }
  return null;
}

const LATIN_STOPWORDS: Record<string, Set<string>> = {
  en: new Set(['the', 'and', 'of', 'to', 'in', 'is', 'that', 'for', 'it', 'with', 'as', 'was', 'on', 'are', 'be', 'not', 'this', 'have', 'from', 'or', 'by', 'at', 'which', 'but', 'they', 'you', 'had', 'were', 'their', 'would']),
  es: new Set(['el', 'la', 'los', 'las', 'de', 'que', 'en', 'y', 'un', 'una', 'es', 'por', 'con', 'para', 'del', 'se', 'al', 'como', 'más', 'pero', 'sus', 'sobre', 'esta', 'este', 'son', 'fue', 'muy', 'sin', 'también', 'entre']),
  fr: new Set(['le', 'la', 'les', 'de', 'des', 'du', 'un', 'une', 'et', 'est', 'en', 'que', 'qui', 'pour', 'dans', 'par', 'sur', 'pas', 'plus', 'avec', 'mais', 'sont', 'cette', 'vous', 'nous', 'elle', 'aux', 'était', 'tout', 'fait']),
  de: new Set(['der', 'die', 'das', 'und', 'ist', 'in', 'zu', 'den', 'von', 'mit', 'auf', 'für', 'ein', 'eine', 'nicht', 'auch', 'als', 'sich', 'dem', 'des', 'es', 'ich', 'sie', 'wir', 'sind', 'war', 'bei', 'noch', 'nach', 'über']),
  it: new Set(['il', 'lo', 'la', 'gli', 'le', 'di', 'del', 'della', 'che', 'e', 'è', 'un', 'una', 'in', 'per', 'con', 'non', 'sono', 'come', 'più', 'anche', 'ma', 'nel', 'nella', 'su', 'questo', 'questa', 'alla', 'dei', 'degli']),
  pt: new Set(['o', 'a', 'os', 'as', 'de', 'do', 'da', 'em', 'que', 'e', 'um', 'uma', 'para', 'com', 'não', 'por', 'mais', 'como', 'mas', 'foi', 'são', 'dos', 'das', 'na', 'no', 'se', 'está', 'seu', 'sua', 'isso']),
  nl: new Set(['de', 'het', 'een', 'van', 'en', 'in', 'is', 'op', 'dat', 'voor', 'met', 'zijn', 'niet', 'maar', 'ook', 'aan', 'om', 'als', 'bij', 'die', 'door', 'worden', 'naar', 'was', 'heeft', 'wordt', 'uit']),
  pl: new Set(['i', 'w', 'na', 'z', 'do', 'nie', 'że', 'się', 'jest', 'to', 'ale', 'jak', 'od', 'po', 'za', 'tak', 'już', 'dla', 'czy', 'przez', 'może', 'tylko', 'bardzo', 'jestem', 'są', 'był', 'lub']),
  tr: new Set(['ve', 'bir', 'bu', 'da', 'de', 'için', 'ile', 'gibi', 'daha', 'çok', 'olarak', 'olan', 'kadar', 'ama', 'var', 'yok', 'ben', 'sen', 'biz', 'sonra', 'ancak', 'olan', 'hem', 'her', 'ne']),
  vi: new Set(['và', 'của', 'là', 'có', 'trong', 'được', 'cho', 'không', 'với', 'một', 'các', 'những', 'này', 'đã', 'người', 'từ', 'về', 'khi', 'cũng', 'như', 'rất', 'nhiều', 'sau', 'tại', 'trên']),
  sv: new Set(['och', 'i', 'att', 'det', 'som', 'en', 'på', 'är', 'av', 'för', 'med', 'till', 'den', 'har', 'inte', 'om', 'ett', 'men', 'var', 'kan', 'från', 'eller', 'vid', 'också', 'efter']),
  ro: new Set(['și', 'în', 'de', 'la', 'cu', 'din', 'pe', 'care', 'este', 'pentru', 'nu', 'mai', 'sunt', 'sau', 'fost', 'dar', 'ca', 'un', 'o', 'cel', 'cea', 'lor', 'acest', 'foarte', 'prin']),
  cs: new Set(['a', 'v', 'na', 'se', 'je', 'to', 'že', 'do', 'pro', 's', 'z', 'i', 'ale', 'jako', 'jsou', 'byl', 'ne', 'k', 'si', 'jen', 'už', 'který', 'tento', 'velmi', 'tak']),
};

export function detectTextLanguage(raw: string): { code: string; label: string } | null {
  const sample = raw.slice(0, 4000).trim();
  if (!sample) return null;

  // Count distinct writing scripts first (high confidence)
  const count = (re: RegExp) => (sample.match(re) ?? []).length;
  const hiraganaKatakana = count(/[\u3040-\u30FF]/g);
  const hangul = count(/[\uAC00-\uD7AF\u1100-\u11FF]/g);
  const cjk = count(/[\u4E00-\u9FFF]/g);
  const arabic = count(/[\u0600-\u06FF]/g);
  const cyrillic = count(/[\u0400-\u04FF]/g);
  const greek = count(/[\u0370-\u03FF]/g);
  const georgian = count(/[\u10A0-\u10FF]/g);
  const devanagari = count(/[\u0900-\u097F]/g);

  const nonAsciiTotal =
    hiraganaKatakana + hangul + cjk + arabic + cyrillic + greek + georgian + devanagari;
  const latinLetters = count(/[A-Za-zÀ-ÖØ-öø-ÿĀ-ž]/g);

  if (nonAsciiTotal >= 6 && nonAsciiTotal >= latinLetters * 0.25) {
    if (hiraganaKatakana >= 4) return { code: 'ja', label: getLanguageDisplayName('ja') };
    if (hangul >= 4) return { code: 'ko', label: getLanguageDisplayName('ko') };
    if (cjk >= 6) return { code: 'zh', label: getLanguageDisplayName('zh') };
    if (arabic >= 6) {
      const persianChars = count(/[\u067E\u0686\u0698\u06AF\u06CC\u06A9]/g);
      const code = persianChars >= 2 ? 'fa' : 'ar';
      return { code, label: getLanguageDisplayName(code) };
    }
    if (cyrillic >= 6) {
      const ukChars = count(/[іїєґІЇЄҐ]/g);
      const code = ukChars >= 2 ? 'uk' : 'ru';
      return { code, label: getLanguageDisplayName(code) };
    }
    if (greek >= 6) return { code: 'el', label: getLanguageDisplayName('el') };
    if (georgian >= 6) return { code: 'ka', label: getLanguageDisplayName('ka') };
    if (devanagari >= 6) return { code: 'ne', label: getLanguageDisplayName('ne') };
  }

  // Latin-script language heuristic (strict threshold to prevent false positives)
  const words = sample
    .toLowerCase()
    .split(/[^a-zà-öø-ÿā-žăâîșțłńóśźżćęčďěňřšťůýžđơưảạăắằẳẵặâấầẩẫậẻẹẽêếềểễệỉịọỏốồổỗộơớờởỡợụủứừửữựỳỵỷỹğışç']+/)
    .filter((w) => w.length >= 1);

  if (words.length < 10) return null;

  let bestCode = '';
  let bestScore = 0;
  let secondScore = 0;

  for (const [code, set] of Object.entries(LATIN_STOPWORDS)) {
    let score = 0;
    for (const w of words) {
      if (set.has(w)) score += 1;
    }
    if (score > bestScore) {
      secondScore = bestScore;
      bestScore = score;
      bestCode = code;
    } else if (score > secondScore) {
      secondScore = score;
    }
  }

  // Characteristic diacritic tie-breaker bonuses
  const hasViDiacritics = /[ăâđêôơưảạấầẩẫậắằẳẵặẻẽẹếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i.test(sample);
  if (hasViDiacritics && count(/[ăâđêôơư]/gi) >= 3) {
    return { code: 'vi', label: getLanguageDisplayName('vi') };
  }

  if (bestScore >= 4 && bestScore >= secondScore + 2 && bestCode) {
    return { code: bestCode, label: getLanguageDisplayName(bestCode) };
  }
  return null;
}

export function checkVoiceLanguageMismatch(
  docText: string,
  engine: TtsEngineId,
  voiceId: string,
  systemVoices?: SpeechSynthesisVoice[]
): VoiceLanguageMismatch | null {
  const detected = detectTextLanguage(docText);
  if (!detected) return null;
  const activeLang = getVoiceLanguageCode(engine, voiceId, systemVoices);
  if (!activeLang || activeLang === detected.code) return null;
  const engineName = engine === 'kokoro' ? 'Kokoro' : engine === 'piper' ? 'Piper' : 'System voice';
  return {
    detectedCode: detected.code,
    detectedLabel: detected.label,
    activeVoiceLangLabel: getLanguageDisplayName(activeLang),
    engineName,
    suggestedPiperVoice: findRecommendedPiperVoiceForLang(detected.code),
  };
}

export function hasSpeakableContent(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}

/**
 * Cleans extracted book/PDF prose right before sending it to a TTS engine:
 * rejoins soft/line-break hyphens, removes inline footnote brackets `[12]`,
 * strips raw URLs, and normalizes repeated punctuation.
 */
export function prepareSpeechText(text: string): string {
  if (!text) return '';
  return text
    .replace(/\u00AD/g, '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/([A-Za-zÀ-ÖØ-öø-ÿ])-\s*\r?\n\s*([a-zà-öø-ÿ])/g, '$1$2')
    .replace(/(\S)\[\d{1,3}\]/g, '$1')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/([!?])\1+/g, '$1')
    .replace(/—{2,}/g, '—')
    .replace(/\s+/g, ' ')
    .trim();
}
