import type { TtsConfig, TtsEngineId } from '../types/reader';
import { PIPER_VOICE_LIST } from './ttsSpeechUtils';

export interface TtsVoiceOption {
  id: string;
  label: string;
  langCode?: string;
}

export interface TtsEngineSpec {
  id: TtsEngineId;
  label: string;
  shortLabel: string;
  badge: string;
  tagline: string;
  isNeural: boolean;
  supportsInAppDownload: boolean;
  downloadSizeHint?: string;
  defaultModel: string;
  defaultVoice: string;
  voices: TtsVoiceOption[];
}

export const TTS_ENGINE_CATALOG: TtsEngineSpec[] = [
  {
    id: 'system',
    label: 'System Voices',
    shortLabel: 'System',
    badge: 'Instant',
    tagline: "Uses your device's built-in voices with zero download.",
    isNeural: false,
    supportsInAppDownload: false,
    defaultModel: 'system',
    defaultVoice: '',
    voices: [],
  },
  {
    id: 'piper',
    label: 'Piper Neural',
    shortLabel: 'Piper',
    badge: '30+ Languages · Fast',
    tagline: 'Fast offline neural voices across 30+ languages. Downloaded per voice.',
    isNeural: true,
    supportsInAppDownload: true,
    downloadSizeHint: '~20–65 MB per voice',
    defaultModel: 'piper',
    defaultVoice: 'en_US-lessac-medium',
    voices: PIPER_VOICE_LIST.map((v) => ({
      id: v.id,
      label: v.label,
      langCode: v.langCode,
    })),
  },
  {
    id: 'kokoro',
    label: 'Kokoro-82M',
    shortLabel: 'Kokoro',
    badge: 'English · Studio',
    tagline: 'Expressive English (US & UK) neural voices. One download unlocks all voices.',
    isNeural: true,
    supportsInAppDownload: true,
    downloadSizeHint: '~92 MB one-time download',
    defaultModel: 'kokoro',
    defaultVoice: 'af_heart',
    voices: [
      { id: 'af_heart', label: 'Heart — US Female (Warm)', langCode: 'en' },
      { id: 'af_bella', label: 'Bella — US Female (Expressive)', langCode: 'en' },
      { id: 'af_nicole', label: 'Nicole — US Female (Calm Narrator)', langCode: 'en' },
      { id: 'af_sarah', label: 'Sarah — US Female (Clear)', langCode: 'en' },
      { id: 'am_fenrir', label: 'Fenrir — US Male (Deep)', langCode: 'en' },
      { id: 'am_michael', label: 'Michael — US Male (Balanced)', langCode: 'en' },
      { id: 'am_puck', label: 'Puck — US Male (Bright)', langCode: 'en' },
      { id: 'bf_emma', label: 'Emma — UK Female (Crisp)', langCode: 'en' },
      { id: 'bm_george', label: 'George — UK Male (Classic)', langCode: 'en' },
      { id: 'bm_fable', label: 'Fable — UK Male (Storyteller)', langCode: 'en' },
    ],
  },
];

export function getTtsEngineSpec(id: TtsEngineId): TtsEngineSpec {
  return TTS_ENGINE_CATALOG.find((e) => e.id === id) ?? TTS_ENGINE_CATALOG[0];
}

export function resolveActiveTtsEngine(cfg: TtsConfig): TtsEngineId {
  const rawEngine = cfg.engine as string | undefined;
  if (rawEngine === 'system' || rawEngine === 'piper' || rawEngine === 'kokoro') {
    return rawEngine;
  }
  if (cfg.mode === 'browser') return 'system';
  const m = (cfg.model || '').toLowerCase();
  const u = (cfg.endpointUrl || '').toLowerCase();
  if (m.includes('piper') || u.includes(':5000')) return 'piper';
  return 'kokoro';
}
