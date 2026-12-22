import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __resetPageTurnSoundForTests,
  buildPaperTurnSamples,
  installAudioUnlockListeners,
  playPageTurnSound,
} from '../data/pageTurnSound';

function makeFakeAudioContext(
  initialState: 'running' | 'suspended',
  options?: { failResume?: boolean }
) {
  const startedSources: Array<{
    start: ReturnType<typeof vi.fn>;
    buffer: unknown;
    playbackRate: { value: number };
  }> = [];
  const gains: Array<{ gain: { value: number } }> = [];
  const ctx = {
    state: initialState,
    currentTime: 1.5,
    sampleRate: 44100,
    destination: {},
    resume: vi.fn(async () => {
      if (options?.failResume) throw new Error('blocked');
      ctx.state = 'running';
    }),
    createBuffer: vi.fn((_ch: number, len: number) => {
      const arr = new Float32Array(len);
      return { getChannelData: () => arr };
    }),
    createBufferSource: vi.fn(() => {
      const node = {
        buffer: null as unknown,
        playbackRate: { value: 1 },
        connect: vi.fn(),
        start: vi.fn(),
      };
      startedSources.push(node);
      return node;
    }),
    createGain: vi.fn(() => {
      const g = { gain: { value: 1 }, connect: vi.fn() };
      gains.push(g);
      return g;
    }),
  };
  return { ctx, startedSources, gains };
}

describe('pageTurnSound', () => {
  const origAudioContext = (window as unknown as Record<string, unknown>).AudioContext;
  const origAudio = (globalThis as unknown as Record<string, unknown>).Audio;

  beforeEach(() => {
    __resetPageTurnSoundForTests();
  });

  afterEach(() => {
    (window as unknown as Record<string, unknown>).AudioContext = origAudioContext;
    (globalThis as unknown as Record<string, unknown>).Audio = origAudio;
    vi.restoreAllMocks();
  });

  it('builds peak-normalized 285ms PCM natural book-flip waveform without harsh clipping', () => {
    const samples = buildPaperTurnSamples(44100);
    expect(samples.length).toBe(Math.floor(44100 * 0.285));
    let peak = 0;
    let sumSq = 0;
    for (let i = 0; i < samples.length; i++) {
      const v = samples[i];
      const a = Math.abs(v);
      if (a > peak) peak = a;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / samples.length);
    expect(peak).toBeCloseTo(0.55, 3);
    expect(rms).toBeGreaterThan(0.05);
    expect(rms).toBeLessThan(0.3);
  });

  it('plays via AudioBufferSourceNode with calm natural gain and organic playbackRate jitter', () => {
    const { ctx, startedSources, gains } = makeFakeAudioContext('running');
    (window as unknown as Record<string, unknown>).AudioContext = function MockAudioContext() {
      return ctx;
    };

    playPageTurnSound();
    expect(ctx.resume).not.toHaveBeenCalled();
    expect(startedSources).toHaveLength(1);
    expect(startedSources[0].start).toHaveBeenCalledWith(1.5);
    expect(gains[0].gain.value).toBeGreaterThanOrEqual(0.18);
    expect(gains[0].gain.value).toBeLessThanOrEqual(0.3);
    expect(startedSources[0].playbackRate.value).toBeGreaterThanOrEqual(0.93);
    expect(startedSources[0].playbackRate.value).toBeLessThanOrEqual(1.06);
  });

  it('awaits resume() when suspended and falls back to HTMLAudioElement if resume fails', async () => {
    const { ctx, startedSources } = makeFakeAudioContext('suspended');
    (window as unknown as Record<string, unknown>).AudioContext = function MockAudioContext() {
      return ctx;
    };
    playPageTurnSound();
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(startedSources).toHaveLength(1);

    __resetPageTurnSoundForTests();
    const failCtx = makeFakeAudioContext('suspended', { failResume: true });
    (window as unknown as Record<string, unknown>).AudioContext = function FailAudioContext() {
      return failCtx.ctx;
    };
    const fakePlay = vi.fn(async () => undefined);
    (globalThis as unknown as Record<string, unknown>).Audio = function MockAudio() {
      return { volume: 1, play: fakePlay };
    };
    const origCreateObjectURL = URL.createObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-turn');
    try {
      playPageTurnSound();
      await Promise.resolve();
      await Promise.resolve();
      expect(fakePlay).toHaveBeenCalledTimes(1);
    } finally {
      URL.createObjectURL = origCreateObjectURL;
    }
  });

  it('unlocks AudioContext on first user gesture via installAudioUnlockListeners()', async () => {
    const { ctx } = makeFakeAudioContext('suspended');
    (window as unknown as Record<string, unknown>).AudioContext = function MockAudioContext() {
      return ctx;
    };

    installAudioUnlockListeners();
    window.dispatchEvent(new Event('pointerdown'));
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(ctx.state).toBe('running');
  });
});
