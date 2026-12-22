let sharedCtx: AudioContext | null = null;
let cachedBuffer: { sampleRate: number; buffer: AudioBuffer } | null = null;
let cachedWavUrl: string | null = null;
let unlockInstalled = false;
let lastPlayedAtMs = 0;

/**
 * Generates a soft, natural 285ms mono physical book page-turn waveform directly in PCM
 * using a gentle ~220 Hz sub-bass high-pass and a time-varying 3-pole cascaded low-pass
 * filter (-18 dB/oct) that sweeps smoothly across the warm paper band (360–1580 Hz)
 * with zero harsh static hiss, peak-normalized to 0.55.
 */
export function buildPaperTurnSamples(sampleRate = 44100): Float32Array {
  const durationSec = 0.285;
  const sampleCount = Math.max(128, Math.floor(sampleRate * durationSec));
  const out = new Float32Array(sampleCount);

  // Deterministic PRNG (xorshift32) so sound is clean, repeatable, and testable
  let seed = 0x51a7c3d9;
  const nextRand = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return ((seed >>> 0) / 0xffffffff) * 2 - 1;
  };

  // Gentle ~220 Hz high-pass to remove sub-bass rumble without thinning paper warmth
  const hpAlpha = Math.exp((-2 * Math.PI * 220) / sampleRate);
  let prevWhite = 0;
  let hp = 0;
  // 3-pole cascaded low-pass state (-18 dB/oct eliminates harsh >2.5 kHz digital hiss)
  let lp1 = 0;
  let lp2 = 0;
  let lp3 = 0;
  let peak = 0;

  for (let i = 0; i < sampleCount; i++) {
    const t = i / sampleRate;
    const white = nextRand();
    hp = hpAlpha * (hp + white - prevWhite);
    prevWhite = white;

    // Smoothly sweep cutoff across the warm physical paper band
    let fc: number;
    if (t < 0.06) {
      // Soft finger/edge lift: 620 Hz -> 980 Hz
      const u = t / 0.06;
      fc = 620 + (980 - 620) * u;
    } else if (t < 0.2) {
      // Paper arching across spine: 980 Hz -> 1580 Hz -> 580 Hz
      const u = (t - 0.06) / 0.14;
      const arch = Math.sin(u * Math.PI);
      const base = 980 + (580 - 980) * u;
      fc = base + arch * (1580 - 780);
    } else {
      // Cushioned landing onto opposite stack: 580 Hz -> 360 Hz
      const u = Math.min(1, (t - 0.2) / 0.085);
      fc = 580 + (360 - 580) * u;
    }

    const a = 1 - Math.exp((-2 * Math.PI * fc) / sampleRate);
    lp1 += a * (hp - lp1);
    lp2 += a * (lp1 - lp2);
    lp3 += a * (lp2 - lp3);

    // Phase 1: soft edge lift (0..75ms)
    const liftEnv = t <= 0.075 ? Math.sin((t / 0.075) * Math.PI) ** 1.3 * 0.42 : 0;

    // Phase 2: main airy spine-arc swoosh (35..225ms)
    const arcEnv =
      t >= 0.035 && t <= 0.225
        ? Math.sin(((t - 0.035) / 0.19) * Math.PI) ** 1.15 * 0.95
        : 0;

    // Phase 3: soft cushioned settle (195..285ms)
    const settleEnv =
      t >= 0.195 && t <= 0.285
        ? Math.sin(((t - 0.195) / 0.09) * Math.PI) ** 1.2 * 0.46
        : 0;

    // Subtle damped low-mid air cushion body at landing (205..265ms)
    const cushionBody =
      t >= 0.205 && t <= 0.265
        ? Math.sin(2 * Math.PI * 145 * (t - 0.205)) *
          Math.exp(-(t - 0.205) * 65) *
          0.08 *
          settleEnv
        : 0;

    const sample = lp3 * (liftEnv + arcEnv + settleEnv) + cushionBody;
    out[i] = sample;
    const abs = Math.abs(sample);
    if (abs > peak) peak = abs;
  }

  // Peak-normalize to 0.55 for calm, natural loudness without harshness
  if (peak > 1e-6) {
    const scale = 0.55 / peak;
    for (let i = 0; i < sampleCount; i++) {
      out[i] *= scale;
    }
  }
  return out;
}

function encodeMonoWavUrl(samples: Float32Array, sampleRate: number): string | null {
  try {
    if (typeof URL === 'undefined' || typeof Blob === 'undefined') return null;
    const dataSize = samples.length * 2;
    const buf = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buf);
    const writeStr = (offset: number, str: string) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, dataSize, true);
    let offset = 44;
    for (let i = 0; i < samples.length; i++, offset += 2) {
      const s = Math.max(-1, Math.min(1, samples[i] ?? 0));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
  } catch {
    return null;
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new AudioCtx();
    cachedBuffer = null;
  }
  return sharedCtx;
}

function getPaperAudioBuffer(ctx: AudioContext): AudioBuffer {
  if (cachedBuffer && cachedBuffer.sampleRate === ctx.sampleRate) {
    return cachedBuffer.buffer;
  }
  const samples = buildPaperTurnSamples(ctx.sampleRate);
  const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
  buffer.getChannelData(0).set(samples);
  cachedBuffer = { sampleRate: ctx.sampleRate, buffer };
  return buffer;
}

function playWavFallback(volume: number): void {
  try {
    if (typeof Audio === 'undefined') return;
    if (!cachedWavUrl) {
      cachedWavUrl = encodeMonoWavUrl(buildPaperTurnSamples(44100), 44100);
    }
    if (!cachedWavUrl) return;
    const rateJitter = 0.94 + Math.random() * 0.11;
    const gainJitter = 0.92 + Math.random() * 0.14;
    const audio = new Audio(cachedWavUrl);
    audio.volume = Math.max(0, Math.min(1, volume * gainJitter));
    try {
      audio.playbackRate = rateJitter;
    } catch {
      // Ignore if playbackRate is immutable
    }
    void audio.play().catch(() => undefined);
  } catch {
    // Ignore restricted audio playback environments
  }
}

function playViaContext(ctx: AudioContext, volume: number): void {
  const rateJitter = 0.94 + Math.random() * 0.11;
  const gainJitter = 0.92 + Math.random() * 0.14;
  const src = ctx.createBufferSource();
  src.buffer = getPaperAudioBuffer(ctx);
  if (src.playbackRate) {
    src.playbackRate.value = rateJitter;
  }
  const gain = ctx.createGain();
  gain.gain.value = Math.max(0, Math.min(1, volume * gainJitter));
  src.connect(gain);
  gain.connect(ctx.destination);
  src.start(ctx.currentTime);
}

/**
 * Registers idempotent capture-phase first-gesture listeners to unlock Web Audio
 * cleanly in Chromium / WebView2 so subsequent page turns are never silently dropped.
 */
export function installAudioUnlockListeners(): void {
  if (unlockInstalled || typeof window === 'undefined') return;
  unlockInstalled = true;

  const cleanup = () => {
    window.removeEventListener('pointerdown', onGesture, true);
    window.removeEventListener('keydown', onGesture, true);
  };

  const onGesture = () => {
    try {
      const ctx = getAudioContext();
      if (!ctx) {
        cleanup();
        return;
      }
      if (ctx.state === 'suspended') {
        void ctx
          .resume()
          .then(() => {
            if (ctx.state === 'running') cleanup();
          })
          .catch(() => undefined);
      } else if (ctx.state === 'running') {
        cleanup();
      }
    } catch {
      // Ignore
    }
  };

  window.addEventListener('pointerdown', onGesture, { capture: true, passive: true });
  window.addEventListener('keydown', onGesture, { capture: true, passive: true });
}

/**
 * Plays a soft, natural 285ms physical book page turn.
 * Uses peak-normalized Web Audio PCM with gentle per-turn pitch/gain nuance,
 * automatic resume(), and HTMLAudioElement fallback.
 */
export function playPageTurnSound(volume = 0.24): void {
  try {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowMs - lastPlayedAtMs < 45) return;
    lastPlayedAtMs = nowMs;

    const ctx = getAudioContext();
    if (!ctx) {
      playWavFallback(volume);
      return;
    }

    if (ctx.state === 'running') {
      playViaContext(ctx, volume);
      return;
    }

    void ctx
      .resume()
      .then(() => {
        if (ctx.state === 'running') {
          playViaContext(ctx, volume);
        } else {
          playWavFallback(volume);
        }
      })
      .catch(() => {
        playWavFallback(volume);
      });
  } catch {
    playWavFallback(volume);
  }
}

/** Test helper to reset module-level audio caches and unlock flag between unit tests. */
export function __resetPageTurnSoundForTests(): void {
  sharedCtx = null;
  cachedBuffer = null;
  if (cachedWavUrl && typeof URL !== 'undefined') {
    try {
      URL.revokeObjectURL(cachedWavUrl);
    } catch {
      // Ignore
    }
  }
  cachedWavUrl = null;
  unlockInstalled = false;
  lastPlayedAtMs = 0;
}
