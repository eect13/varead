import {
  hasSpeakableContent,
  prepareSpeechText,
  resolveValidVoiceId,
} from '../data/ttsSpeechUtils';
import type {
  TtsWorkerAction,
  TtsWorkerAudioResult,
  TtsWorkerResponse,
} from './ttsWorker';

export interface VoiceDownloadProgress {
  percent: number;
  label: string;
  loaded?: number;
  total?: number;
}

const KOKORO_MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const KOKORO_VOICE_BASE =
  'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices';
const KOKORO_READY_KEY = 'varead-kokoro-ready';
const TRANSFORMERS_CACHE = 'transformers-cache';
const KOKORO_VOICES_CACHE = 'kokoro-voices';
const PIPER_RUNTIME_CACHE = 'piper-runtime-v1';

type PiperModule = typeof import('@mintplex-labs/piper-tts-web');
type PiperSession = InstanceType<PiperModule['TtsSession']>;
type KokoroModule = typeof import('kokoro-js');
type KokoroInstance = Awaited<ReturnType<KokoroModule['KokoroTTS']['from_pretrained']>>;

let piperModulePromise: Promise<PiperModule> | null = null;
let cachedPiperSession: { voiceId: string; session: PiperSession } | null = null;
let cachedPiperWasmUrls: { piperWasm: string; piperData: string } | null = null;
let kokoroInstancePromise: Promise<KokoroInstance> | null = null;
let kokoroInstance: KokoroInstance | null = null;

// Dedicated ES Module Web Worker keeps ONNX/WASM synthesis & downloads off the UI thread
interface PendingWorkerCall {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  onProgress?: (p: VoiceDownloadProgress) => void;
}

let ttsWorker: Worker | null = null;
let ttsWorkerDisabled = false;
let nextWorkerReqId = 1;
const pendingWorkerCalls = new Map<number, PendingWorkerCall>();

function getTtsWorker(): Worker | null {
  if (ttsWorkerDisabled || typeof Worker === 'undefined') return null;
  if (ttsWorker) return ttsWorker;
  try {
    const worker = new Worker(new URL('./ttsWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<TtsWorkerResponse>) => {
      const msg = event.data;
      if (!msg || typeof msg.id !== 'number') return;
      const pending = pendingWorkerCalls.get(msg.id);
      if (!pending) return;
      if (msg.type === 'progress') {
        pending.onProgress?.(msg.progress);
        return;
      }
      pendingWorkerCalls.delete(msg.id);
      if (msg.type === 'error') {
        pending.reject(new Error(msg.error || 'TTS worker error'));
      } else {
        pending.resolve(msg.data);
      }
    };
    worker.onerror = (err) => {
      const message = err instanceof ErrorEvent && err.message ? err.message : 'TTS worker failed';
      for (const [id, pending] of pendingWorkerCalls) {
        pendingWorkerCalls.delete(id);
        pending.reject(new Error(message));
      }
      worker.terminate();
      ttsWorker = null;
      ttsWorkerDisabled = true;
    };
    ttsWorker = worker;
    return worker;
  } catch {
    ttsWorkerDisabled = true;
    return null;
  }
}

function callTtsWorker<T>(
  action: TtsWorkerAction,
  payload: { voiceId?: string; text?: string; speed?: number },
  onProgress?: (p: VoiceDownloadProgress) => void
): Promise<T> | null {
  const worker = getTtsWorker();
  if (!worker) return null;
  const id = nextWorkerReqId++;
  return new Promise<T>((resolve, reject) => {
    pendingWorkerCalls.set(id, {
      resolve: (v) => resolve(v as T),
      reject,
      onProgress,
    });
    worker.postMessage({ id, action, ...payload });
  });
}

function setKokoroReadyFlag(ready: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (ready) localStorage.setItem(KOKORO_READY_KEY, '1');
    else localStorage.removeItem(KOKORO_READY_KEY);
  } catch {
    // Ignore storage errors
  }
}

async function getPiper(): Promise<PiperModule> {
  if (!piperModulePromise) {
    piperModulePromise = import('@mintplex-labs/piper-tts-web');
  }
  return piperModulePromise;
}

export function encodeFloat32WavBlob(samples: Float32Array, sampleRate: number): Blob {
  const numChannels = 1;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const dataSize = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function formatBytesMb(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1);
}

// ---------------------------------------------------------------------------
// Piper Neural (OPFS-backed offline neural voices with cached TtsSession)
// ---------------------------------------------------------------------------

async function writeOpfsPiperFile(url: string, blob: Blob): Promise<void> {
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle('piper', { create: true });
  const fileName = url.split('/').at(-1);
  if (!fileName) throw new Error(`Invalid Piper asset URL: ${url}`);
  const fileHandle = await dir.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(blob);
  await writable.close();
}

async function fetchStreamBlob(
  url: string,
  onProgress?: (loaded: number, total: number) => void
): Promise<Blob> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url.split('/').at(-1) || url}`);
  const total = Number(res.headers.get('Content-Length') ?? 0);
  const reader = res.body?.getReader();
  if (!reader) {
    const blob = await res.blob();
    onProgress?.(blob.size, blob.size);
    return blob;
  }
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loaded += value.length;
      onProgress?.(loaded, total);
    }
  }
  const parts = chunks.map((c) => c.slice().buffer as ArrayBuffer);
  return new Blob(parts, { type: res.headers.get('Content-Type') ?? undefined });
}

async function getCachedRuntimeBlobUrl(url: string, fallbackMime: string): Promise<string> {
  try {
    if (typeof caches === 'undefined') return url;
    const cache = await caches.open(PIPER_RUNTIME_CACHE);
    let res = await cache.match(url);
    if (!res) {
      const fetched = await fetch(url);
      if (!fetched.ok) return url;
      await cache.put(url, fetched.clone());
      res = fetched;
    }
    const buf = await res.arrayBuffer();
    const blob = new Blob([buf], { type: res.headers.get('Content-Type') || fallbackMime });
    return URL.createObjectURL(blob);
  } catch {
    return url;
  }
}

async function getPiperWasmPaths(
  wasmBase: string
): Promise<{ piperWasm: string; piperData: string }> {
  if (cachedPiperWasmUrls) return cachedPiperWasmUrls;
  const [piperWasm, piperData] = await Promise.all([
    getCachedRuntimeBlobUrl(`${wasmBase}.wasm`, 'application/wasm'),
    getCachedRuntimeBlobUrl(`${wasmBase}.data`, 'application/octet-stream'),
  ]);
  cachedPiperWasmUrls = { piperWasm, piperData };
  return cachedPiperWasmUrls;
}

async function clearCachedPiperSession(voiceId?: string): Promise<void> {
  if (!voiceId || cachedPiperSession?.voiceId === voiceId) {
    cachedPiperSession = null;
    try {
      const piper = await getPiper();
      piper.TtsSession._instance = null;
    } catch {
      // Ignore
    }
  }
}

async function getOrCreatePiperSession(
  rawVoiceId: string,
  onProgress?: (p: VoiceDownloadProgress) => void
): Promise<PiperSession> {
  const voiceId = resolveValidVoiceId('piper', rawVoiceId);
  if (cachedPiperSession && cachedPiperSession.voiceId === voiceId) {
    return cachedPiperSession.session;
  }
  const piper = await getPiper();
  const runtimePaths = await getPiperWasmPaths(piper.WASM_BASE);
  piper.TtsSession._instance = null;
  const session = await piper.TtsSession.create({
    voiceId: voiceId as never,
    wasmPaths: {
      onnxWasm: undefined as unknown as string,
      piperWasm: runtimePaths.piperWasm,
      piperData: runtimePaths.piperData,
    },
    progress: onProgress
      ? (prog) => {
          if (prog.url === 'tts://inference-progress') return;
          const loaded = prog.loaded ?? 0;
          const total = prog.total ?? 0;
          const percent = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
          const fileLabel = prog.url ? prog.url.split('/').pop() || voiceId : voiceId;
          const sizeInfo =
            total > 1024 * 1024 ? ` (${formatBytesMb(loaded)} / ${formatBytesMb(total)} MB)` : '';
          onProgress({
            percent,
            loaded,
            total,
            label: `Downloading ${fileLabel}${sizeInfo}`,
          });
        }
      : undefined,
  });
  cachedPiperSession = { voiceId, session };
  return session;
}

async function downloadPiperVoiceSafely(
  rawVoiceId: string,
  onProgress?: (p: VoiceDownloadProgress) => void
): Promise<void> {
  const piper = await getPiper();
  const voiceId = resolveValidVoiceId('piper', rawVoiceId);
  const path = piper.PATH_MAP[voiceId as keyof typeof piper.PATH_MAP];
  if (!path) throw new Error(`Unknown Piper voice: ${voiceId}`);

  const onnxUrl = `${piper.HF_BASE}/${path}`;
  const jsonUrl = `${piper.HF_BASE}/${path}.json`;
  const fileLabel = onnxUrl.split('/').at(-1) || voiceId;

  const [modelBlob, configBlob] = await Promise.all([
    fetchStreamBlob(onnxUrl, (loaded, total) => {
      const percent = total > 0 ? Math.min(95, Math.round((loaded / total) * 95)) : 0;
      const sizeInfo =
        total > 1024 * 1024 ? ` (${formatBytesMb(loaded)} / ${formatBytesMb(total)} MB)` : '';
      onProgress?.({
        percent,
        loaded,
        total,
        label: `Downloading ${fileLabel}${sizeInfo}`,
      });
    }),
    fetchStreamBlob(jsonUrl),
  ]);

  await Promise.all([
    writeOpfsPiperFile(onnxUrl, modelBlob),
    writeOpfsPiperFile(jsonUrl, configBlob),
    getPiperWasmPaths(piper.WASM_BASE),
  ]);
  onProgress?.({ percent: 100, label: `Ready offline (${voiceId})` });
}

export async function listDownloadedPiperVoices(): Promise<string[]> {
  const workerCall = callTtsWorker<string[]>('piper:list', {});
  if (workerCall) {
    try {
      return await workerCall;
    } catch {
      return [];
    }
  }
  try {
    const piper = await getPiper();
    const list = await piper.stored();
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export async function downloadPiperVoice(
  rawVoiceId: string,
  onProgress?: (p: VoiceDownloadProgress) => void
): Promise<void> {
  const voiceId = resolveValidVoiceId('piper', rawVoiceId);
  const workerCall = callTtsWorker<boolean>('piper:download', { voiceId }, onProgress);
  if (workerCall) {
    await workerCall;
    return;
  }
  await downloadPiperVoiceSafely(voiceId, onProgress);
}

export async function removePiperVoice(voiceId: string): Promise<void> {
  const workerCall = callTtsWorker<boolean>('piper:remove', { voiceId });
  if (workerCall) {
    await workerCall;
    return;
  }
  await clearCachedPiperSession(voiceId);
  const piper = await getPiper();
  await piper.remove(voiceId as never);
}

export async function synthesizePiperSpeech(
  text: string,
  rawVoiceId: string,
  onProgress?: (p: VoiceDownloadProgress) => void
): Promise<Blob> {
  const cleanText = prepareSpeechText(text);
  if (!hasSpeakableContent(cleanText)) throw new Error('EMPTY_SPEECH');
  const voiceId = resolveValidVoiceId('piper', rawVoiceId);
  const workerCall = callTtsWorker<TtsWorkerAudioResult>(
    'piper:synthesize',
    { text: cleanText, voiceId },
    onProgress
  );
  if (workerCall) {
    const res = await workerCall;
    return new Blob([res.buffer], { type: res.mimeType || 'audio/wav' });
  }
  const stored = await listDownloadedPiperVoices();
  if (!stored.includes(voiceId)) {
    await downloadPiperVoiceSafely(voiceId, onProgress);
  }
  const session = await getOrCreatePiperSession(voiceId, onProgress);
  return session.predict(cleanText);
}

// ---------------------------------------------------------------------------
// Kokoro-82M (Transformers.js Cache Storage via kokoro-js, WASM q8, EN only)
// ---------------------------------------------------------------------------

async function precacheKokoroVoice(voiceId: string): Promise<void> {
  if (!voiceId) return;
  try {
    if (typeof caches === 'undefined') return;
    const url = `${KOKORO_VOICE_BASE}/${voiceId}.bin`;
    const cache = await caches.open(KOKORO_VOICES_CACHE);
    const existing = await cache.match(url);
    if (existing) return;
    const res = await fetch(url);
    if (res.ok) {
      await cache.put(url, res);
    }
  } catch {
    // Non-fatal fallback
  }
}

export async function isKokoroModelDownloaded(): Promise<boolean> {
  if (kokoroInstance) return true;
  const workerCall = callTtsWorker<boolean>('kokoro:isDownloaded', {});
  if (workerCall) {
    try {
      const ready = await workerCall;
      if (ready) {
        setKokoroReadyFlag(true);
        return true;
      }
    } catch {
      // Fallback to localStorage flag
    }
  } else {
    try {
      if (typeof caches !== 'undefined') {
        const cache = await caches.open(TRANSFORMERS_CACHE);
        const keys = await cache.keys();
        if (keys.some((req) => req.url.toLowerCase().includes('kokoro-82m'))) {
          return true;
        }
      }
    } catch {
      // Fallback to localStorage flag
    }
  }
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(KOKORO_READY_KEY) === '1';
  } catch {
    return false;
  }
}

async function loadKokoroInstance(
  onProgress?: (p: VoiceDownloadProgress) => void
): Promise<KokoroInstance> {
  if (kokoroInstance) return kokoroInstance;
  if (kokoroInstancePromise) return kokoroInstancePromise;

  kokoroInstancePromise = (async () => {
    const { KokoroTTS } = await import('kokoro-js');
    const progressCallback = onProgress
      ? (info: unknown) => {
          if (!info || typeof info !== 'object') return;
          const rec = info as {
            status?: string;
            file?: string;
            progress?: number;
            loaded?: number;
            total?: number;
          };
          const pct =
            typeof rec.progress === 'number'
              ? Math.max(0, Math.min(100, Math.round(rec.progress)))
              : rec.total && rec.total > 0 && rec.loaded
                ? Math.max(0, Math.min(100, Math.round((rec.loaded / rec.total) * 100)))
                : rec.status === 'ready' || rec.status === 'done'
                  ? 100
                  : 0;
          const shortFile = rec.file ? rec.file.split('/').pop() || rec.file : 'Kokoro-82M';
          const sizeInfo =
            rec.total && rec.total > 1024 * 1024
              ? ` (${formatBytesMb(rec.loaded ?? 0)} / ${formatBytesMb(rec.total)} MB)`
              : '';
          onProgress({
            percent: pct,
            loaded: rec.loaded,
            total: rec.total,
            label: rec.status === 'ready' ? 'Kokoro-82M ready' : `Loading ${shortFile}${sizeInfo}`,
          });
        }
      : undefined;

    // Run q8 directly on WASM — avoids WebGPU+q8 dequantization ping-pong stalls
    const inst = await KokoroTTS.from_pretrained(KOKORO_MODEL_ID, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: progressCallback,
    });
    kokoroInstance = inst;
    setKokoroReadyFlag(true);
    return inst;
  })().finally(() => {
    kokoroInstancePromise = null;
  });

  return kokoroInstancePromise;
}

export async function downloadKokoroModel(
  onProgress?: (p: VoiceDownloadProgress) => void,
  rawVoiceId?: string
): Promise<void> {
  const voiceId = resolveValidVoiceId('kokoro', rawVoiceId);
  const workerCall = callTtsWorker<boolean>('kokoro:download', { voiceId }, onProgress);
  if (workerCall) {
    await workerCall;
    setKokoroReadyFlag(true);
    return;
  }
  await loadKokoroInstance(onProgress);
  await Promise.all([
    precacheKokoroVoice('af_heart'),
    voiceId !== 'af_heart' ? precacheKokoroVoice(voiceId) : Promise.resolve(),
  ]);
  onProgress?.({ percent: 100, label: 'Kokoro-82M downloaded & ready offline' });
}

export async function removeKokoroModel(): Promise<void> {
  kokoroInstance = null;
  kokoroInstancePromise = null;
  const workerCall = callTtsWorker<boolean>('kokoro:remove', {});
  if (workerCall) {
    try {
      await workerCall;
    } catch {
      // Ignore worker remove failure
    }
    setKokoroReadyFlag(false);
    return;
  }
  try {
    if (typeof caches !== 'undefined') {
      const cache = await caches.open(TRANSFORMERS_CACHE);
      const keys = await cache.keys();
      await Promise.all(
        keys
          .filter((req) => req.url.toLowerCase().includes('kokoro-82m'))
          .map((req) => cache.delete(req))
      );
      await caches.delete(KOKORO_VOICES_CACHE);
    }
  } catch {
    // Ignore cache delete failure
  }
  setKokoroReadyFlag(false);
}

export async function synthesizeKokoroSpeech(
  text: string,
  rawVoiceId: string,
  speed: number,
  onProgress?: (p: VoiceDownloadProgress) => void
): Promise<Blob> {
  const cleanText = prepareSpeechText(text);
  if (!hasSpeakableContent(cleanText)) throw new Error('EMPTY_SPEECH');
  const voiceId = resolveValidVoiceId('kokoro', rawVoiceId);
  const workerCall = callTtsWorker<TtsWorkerAudioResult>(
    'kokoro:synthesize',
    { text: cleanText, voiceId, speed },
    onProgress
  );
  if (workerCall) {
    const res = await workerCall;
    setKokoroReadyFlag(true);
    return new Blob([res.buffer], { type: res.mimeType || 'audio/wav' });
  }
  const tts = await loadKokoroInstance(onProgress);
  await precacheKokoroVoice(voiceId);
  const audio = await tts.generate(cleanText, {
    voice: voiceId as never,
    speed: Math.max(0.5, Math.min(2.5, speed || 1)),
  });
  const maybeBlobFn = (audio as { toBlob?: () => Blob }).toBlob;
  if (typeof maybeBlobFn === 'function') {
    return maybeBlobFn.call(audio);
  }
  const raw = audio as unknown as { audio: Float32Array; sampling_rate: number };
  return encodeFloat32WavBlob(raw.audio, raw.sampling_rate || 24000);
}

/**
 * Silently pre-loads an already-downloaded neural voice model into RAM so Play starts quickly.
 * Never downloads missing models automatically.
 */
export async function warmupTtsEngine(
  engine: 'piper' | 'kokoro',
  rawVoiceId: string
): Promise<void> {
  const voiceId = resolveValidVoiceId(engine, rawVoiceId);
  const action: TtsWorkerAction = engine === 'piper' ? 'piper:warmup' : 'kokoro:warmup';
  const workerCall = callTtsWorker<boolean>(action, { voiceId });
  if (workerCall) {
    try {
      await workerCall;
    } catch {
      // Non-fatal warmup failure
    }
    return;
  }
  try {
    if (engine === 'piper') {
      const stored = await listDownloadedPiperVoices();
      if (stored.includes(voiceId)) {
        await getOrCreatePiperSession(voiceId);
      }
    } else {
      const ready = await isKokoroModelDownloaded();
      if (ready) {
        await loadKokoroInstance();
        await precacheKokoroVoice(voiceId);
      }
    }
  } catch {
    // Non-fatal warmup failure
  }
}
