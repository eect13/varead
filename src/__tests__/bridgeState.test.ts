import { beforeEach, describe, expect, it } from 'vitest';
import {
  loadAiApiKey,
  loadPersistedState,
  loadTtsApiKey,
  saveAiApiKey,
  savePersistedState,
  saveTtsApiKey,
} from '../platform/bridge';
import { DEFAULT_PERSISTED_STATE, type PersistedState } from '../types/reader';

describe('persistence hygiene & legacy sample purging', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('never writes plaintext AI API keys into localStorage', async () => {
    const state: PersistedState = {
      ...DEFAULT_PERSISTED_STATE,
      settings: {
        ...DEFAULT_PERSISTED_STATE.settings,
        aiConfig: {
          providerPreset: 'openai',
          baseUrl: 'https://api.openai.com/v1',
          apiKey: 'sk-do-not-persist-in-localstorage',
          model: 'gpt-4o-mini',
        },
      },
      scrollOffsets: { 'doc-1:2': 0.5 },
    };

    await savePersistedState(state);
    const raw = localStorage.getItem('varead:state:v1') || '';
    expect(raw).not.toContain('sk-do-not-persist-in-localstorage');
    expect(raw).toContain('"doc-1:2":0.5');

    const loaded = await loadPersistedState();
    expect(loaded.settings.aiConfig.apiKey).toBe('');
    expect(loaded.scrollOffsets['doc-1:2']).toBe(0.5);
  });

  it('never writes plaintext TTS API keys or profile keys into localStorage', async () => {
    const state: PersistedState = {
      ...DEFAULT_PERSISTED_STATE,
      settings: {
        ...DEFAULT_PERSISTED_STATE.settings,
        ttsConfig: {
          ...DEFAULT_PERSISTED_STATE.settings.ttsConfig,
          engine: 'kokoro',
          mode: 'local-neural',
          apiKey: 'sk-tts-secret-top',
          voiceProfiles: {
            kokoro: {
              runtime: 'builtin',
              model: 'kokoro',
              voice: 'af_heart',
              apiKey: 'sk-tts-secret-profile',
            },
          },
        },
      },
    };

    await savePersistedState(state);
    const raw = localStorage.getItem('varead:state:v1') || '';
    expect(raw).not.toContain('sk-tts-secret-top');
    expect(raw).not.toContain('sk-tts-secret-profile');

    await saveTtsApiKey('sk-tts-session');
    expect(await loadTtsApiKey()).toBe('sk-tts-session');
    await saveTtsApiKey('');
    expect(await loadTtsApiKey()).toBe('');
  });

  it('stores browser-preview API keys in sessionStorage only', async () => {
    await saveAiApiKey('sk-session-only');
    expect(localStorage.getItem('varead:state:v1')).toBeNull();
    expect(await loadAiApiKey()).toBe('sk-session-only');

    await saveAiApiKey('');
    expect(await loadAiApiKey()).toBe('');
  });

  it('strips legacy sample-* records on load', async () => {
    localStorage.setItem(
      'varead:state:v1',
      JSON.stringify({
        recents: [
          {
            id: 'sample-varead-pdf',
            title: 'Old Sample',
            fileName: 'sample.pdf',
            format: 'pdf',
            isSample: true,
            lastPage: 1,
            totalPages: 3,
            lastOpenedAt: 1,
          },
          {
            id: 'doc-real',
            title: 'Real Book',
            fileName: 'real.epub',
            format: 'epub',
            isSample: false,
            lastPage: 2,
            totalPages: 10,
            lastOpenedAt: 2,
          },
        ],
        bookmarks: [
          { id: 'b1', docId: 'sample-varead-pdf', docTitle: 'Old', page: 1, label: 'p1', createdAt: 1 },
          { id: 'b2', docId: 'doc-real', docTitle: 'Real', page: 2, label: 'p2', createdAt: 2 },
        ],
        positions: { 'sample-varead-pdf': 2, 'doc-real': 4 },
        scrollOffsets: { 'sample-gestalt-epub:1': 0.8, 'doc-real:2': 0.3 },
      })
    );

    const loaded = await loadPersistedState();
    expect(loaded.recents.map((r) => r.id)).toEqual(['doc-real']);
    expect(loaded.bookmarks.map((b) => b.id)).toEqual(['b2']);
    expect(loaded.positions['sample-varead-pdf']).toBeUndefined();
    expect(loaded.positions['doc-real']).toBe(4);
    expect(loaded.scrollOffsets['sample-gestalt-epub:1']).toBeUndefined();
    expect(loaded.scrollOffsets['doc-real:2']).toBe(0.3);
  });
});
