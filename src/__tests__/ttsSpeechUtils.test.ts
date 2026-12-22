import { describe, expect, it } from 'vitest';
import { PATH_MAP } from '@mintplex-labs/piper-tts-web';
import { splitReadAloudSentences } from '../data/reflowHighlights';
import {
  PIPER_LANGUAGES,
  PIPER_VOICE_LIST,
  checkVoiceLanguageMismatch,
  detectTextLanguage,
  findRecommendedPiperVoiceForLang,
  getVoicePreviewSample,
  hasSpeakableContent,
  prepareSpeechText,
  resolveValidVoiceId,
} from '../data/ttsSpeechUtils';

describe('ttsSpeechUtils & Read Aloud language correctness', () => {
  it('exposes 30+ Piper languages and keeps every voice entry valid in PATH_MAP', () => {
    expect(PIPER_LANGUAGES.length).toBeGreaterThanOrEqual(30);
    expect(PIPER_LANGUAGES[0].code).toBe('en');
    expect(PIPER_VOICE_LIST.length).toBe(Object.keys(PATH_MAP).length);
    for (const v of PIPER_VOICE_LIST) {
      expect(Object.prototype.hasOwnProperty.call(PATH_MAP, v.id)).toBe(true);
    }
  });

  it('rejects invalid or legacy voice IDs safely per engine', () => {
    expect(resolveValidVoiceId('kokoro', 'alloy')).toBe('af_heart');
    expect(resolveValidVoiceId('kokoro', 'am_adam')).toBe('af_heart');
    expect(resolveValidVoiceId('kokoro', 'Microsoft Zira Desktop')).toBe('af_heart');
    expect(resolveValidVoiceId('kokoro', 'bm_fable')).toBe('bm_fable');

    expect(resolveValidVoiceId('piper', 'alloy')).toBe('en_US-lessac-medium');
    expect(resolveValidVoiceId('piper', 'fr_FR-siwis-medium')).toBe('fr_FR-siwis-medium');
    expect(resolveValidVoiceId('piper', 'zh_CN-huayan-medium')).toBe('zh_CN-huayan-medium');

    expect(resolveValidVoiceId('system', 'Microsoft Zira')).toBe('Microsoft Zira');
  });

  it('detects languages accurately and flags mismatches without false positives on English', () => {
    expect(
      detectTextLanguage(
        'The quick brown fox jumps over the lazy dog and they were reading in the quiet library for hours.'
      )?.code
    ).toBe('en');
    expect(
      detectTextLanguage(
        'Bonjour et bienvenue dans cette bibliothèque calme. Le livre est sur la table pour vous et nous lisons ensemble.'
      )?.code
    ).toBe('fr');
    expect(
      detectTextLanguage(
        'El libro está sobre la mesa y los estudiantes leen con calma en la biblioteca por la tarde para aprender.'
      )?.code
    ).toBe('es');
    expect(
      detectTextLanguage(
        'Das Buch liegt auf dem Tisch und wir lesen es in der ruhigen Bibliothek mit großer Freude am Abend.'
      )?.code
    ).toBe('de');
    expect(detectTextLanguage('你好，欢迎使用安静的阅读器来阅读中文电子书。')?.code).toBe('zh');
    expect(detectTextLanguage('こんにちは、静かな読書アプリへようこそ。')?.code).toBe('ja');
    expect(detectTextLanguage('مرحبا بكم في قارئ الكتب الهادئ والسريع للقراءة اليومية.')?.code).toBe('ar');
    expect(detectTextLanguage('Привет, добро пожаловать в спокойную программу для чтения книг.')?.code).toBe('ru');

    // English with Kokoro should NOT trigger a mismatch
    expect(
      checkVoiceLanguageMismatch(
        'The quick brown fox jumps over the lazy dog and they were reading in the quiet library for hours.',
        'kokoro',
        'af_heart'
      )
    ).toBeNull();

    // French with Kokoro should suggest Piper French
    const frMismatch = checkVoiceLanguageMismatch(
      'Bonjour et bienvenue dans cette bibliothèque calme. Le livre est sur la table pour vous et nous lisons ensemble.',
      'kokoro',
      'af_heart'
    );
    expect(frMismatch?.detectedCode).toBe('fr');
    expect(frMismatch?.suggestedPiperVoice?.langCode).toBe('fr');

    // French with Piper French should NOT trigger a mismatch
    expect(
      checkVoiceLanguageMismatch(
        'Bonjour et bienvenue dans cette bibliothèque calme. Le livre est sur la table pour vous et nous lisons ensemble.',
        'piper',
        'fr_FR-siwis-medium'
      )
    ).toBeNull();

    // Short text should NOT false-trigger
    expect(detectTextLanguage('Café résumé')).toBeNull();
  });

  it('splits headings from paragraphs, rejoins hyphenated wraps, and skips scene breaks', () => {
    const sentences = splitReadAloudSentences(
      'Chapter 2: Print Edition Comparison\n* * *\nSection 1. We are read-\ning cleanly.\n---\nNext line.'
    );
    expect(sentences).toEqual([
      'Chapter 2: Print Edition Comparison',
      'Section 1.',
      'We are reading cleanly.',
      'Next line.',
    ]);
    expect(hasSpeakableContent('***')).toBe(false);
    expect(hasSpeakableContent('— — —')).toBe(false);
    expect(hasSpeakableContent('Chapter 1')).toBe(true);
  });

  it('cleans soft hyphens, footnotes, raw URLs, and repeated punctuation for speech', () => {
    expect(
      prepareSpeechText('Read\u00ADing is calm[12] — check https://example.com/book!! Now')
    ).toBe('Reading is calm — check Now');
  });

  it('ranks curated single-narrator Piper voices first and returns native preview sentences', () => {
    expect(findRecommendedPiperVoiceForLang('fr')?.id).toBe('fr_FR-siwis-medium');
    expect(findRecommendedPiperVoiceForLang('de')?.id).toBe('de_DE-thorsten-medium');
    expect(findRecommendedPiperVoiceForLang('es')?.id).toBe('es_ES-davefx-medium');
    expect(findRecommendedPiperVoiceForLang('en')?.id).toBe('en_US-lessac-medium');
    expect(findRecommendedPiperVoiceForLang('zh')?.id).toBe('zh_CN-huayan-medium');

    expect(getVoicePreviewSample('fr')).toContain('Varead');
    expect(getVoicePreviewSample('fr')).toMatch(/voix/i);
    expect(getVoicePreviewSample('es')).toMatch(/lectura/i);
    expect(getVoicePreviewSample('zh')).toMatch(/朗读/);
    expect(getVoicePreviewSample(null)).toBe('Varead calm reading voice preview.');
  });
});
