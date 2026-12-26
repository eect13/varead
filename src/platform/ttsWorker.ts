import {
  hasSpeakableContent,
  prepareSpeechText,
  resolveValidVoiceId,
} from '../data/ttsSpeechUtils';

export interface WorkerProgressPayload {
  percent: number;
  label: string;
  loaded?: number;
  total?: number;
}

export type TtsWorkerAction =
  | 'piper:list'
  | 'piper:download'
  | 'piper:remove'
  | 'piper:warmup'
  | 'piper:synthesize'
  | 'kokoro:isDownloaded'
  | 'kokoro:download'
  | 'kokoro:remove'
  | 'kokoro:warmup'
  | 'kokoro:synthesize';

export interface TtsWorkerRequest {
  id: number;
  action: TtsWorkerAction;
  voiceId?: string;
  text?: string;
  speed?: number;
}

export interface TtsWorkerAudioResult {
  buffer: ArrayBuffer;
  mimeType: string;
}

export type TtsWorkerResponse =
  | { id: number; type: 'progress'; progress: WorkerProgressPayload }
  | { id: number; type: 'result'; data: unknown }
  | { id: number; type: 'error'; error: string };

interface MinimalWorkerScope {
  postMessage: (message: TtsWorkerResponse, transfer?: Transferable[]) => void;
  onmessage: ((event: MessageEvent<TtsWorkerRequest>) => void) | null;
}

const workerScope = globalThis as unknown as MinimalWorkerScope;

const KOKORO_MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const KOKORO_VOICE_BASE =
  'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices';
const TRANSFORMERS_CACHE = 'transformers-cache';
const KOKORO_VOICES_CACHE = 'kokoro-voices';
const KOKORO_RUNTIME_CACHE = 'kokoro-runtime-v1';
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

// Serialize heavy ONNX/WASM operations so prefetch never races active synthesis
let opChain: Promise<void> = Promise.resolve();

function runSerialized<T>(fn: () => Promise<T>): Promise<T> {
  const next = opChain.then(fn, fn);
  opChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

async function getPiper(): Promise<PiperModule> {
  if (!piperModulePromise) {
    piperModulePromise = import('@mintplex-labs/piper-tts-web');
  }
  return piperModulePromise;
}

function formatBytesMb(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1);
}

function encodeFloat32WavBlob(samples: Float32Array, sampleRate: number): Blob {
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
  view.setUint16(20, 1, true);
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

function postProgress(id: number, progress: WorkerProgressPayload): void {
  workerScope.postMessage({ id, type: 'progress', progress });
}

async function listDownloadedPiperVoices(): Promise<string[]> {
  try {
    const piper = await getPiper();
    const list = await piper.stored();
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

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
  id: number | null,
  rawVoiceId: string
): Promise<PiperSession> {
  const voiceId = resolveValidVoiceId('piper', rawVoiceId);
  if (cachedPiperSession && cachedPiperSession.voiceId === voiceId) {
    return cachedPiperSession.session;
  }
  const piper = await getPiper();
  const runtimePaths = await getPiperWasmPaths(piper.WASM_BASE);
  // Reset library singleton so switching voices always loads the new ONNX model & config
  piper.TtsSession._instance = null;
  const session = await piper.TtsSession.create({
    voiceId: voiceId as never,
    // Omit onnxWasm so onnxruntime-web@1.31.1 uses locally bundled WASM instead of 404 CDNJS 1.18.0
    wasmPaths: {
      onnxWasm: undefined as unknown as string,
      piperWasm: runtimePaths.piperWasm,
      piperData: runtimePaths.piperData,
    },
    progress:
      id !== null
        ? (prog) => {
            if (prog.url === 'tts://inference-progress') return;
            const loaded = prog.loaded ?? 0;
            const total = prog.total ?? 0;
            const percent = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
            const fileLabel = prog.url ? prog.url.split('/').pop() || voiceId : voiceId;
            const sizeInfo =
              total > 1024 * 1024 ? ` (${formatBytesMb(loaded)} / ${formatBytesMb(total)} MB)` : '';
            postProgress(id, {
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

/**
 * Downloads Piper voice `.onnx` + `.json`, explicitly awaiting OPFS writes so an
 * immediate Play/Test never reads a half-written file, and caches runtime WASM offline.
 */
async function downloadPiperVoiceSafely(id: number, rawVoiceId: string): Promise<void> {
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
      postProgress(id, {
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
  postProgress(id, { percent: 100, label: `Ready offline (${voiceId})` });
}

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
    // Non-fatal: kokoro-js will attempt fetch on demand if cache failed
  }
}

async function ensureKokoroWasmCached(
  id: number | null
): Promise<string | null> {
  if (typeof caches === 'undefined') return null;
  try {
    const { env } = await import('@huggingface/transformers');
    const ver = env.version || '3.5.1';
    const url = `https://cdn.jsdelivr.net/npm/@huggingface/transformers@${ver}/dist/ort-wasm-simd-threaded.jsep.wasm`;
    const cache = await caches.open(KOKORO_RUNTIME_CACHE);
    let res = await cache.match(url);
    if (!res) {
      if (id !== null) {
        postProgress(id, { percent: 5, label: 'Caching Kokoro WASM runtime for offline use…' });
      }
      const fetched = await fetch(url);
      if (!fetched.ok) return null;
      await cache.put(url, fetched.clone());
      res = fetched;
    }
    const buf = await res.arrayBuffer();
    const blob = new Blob([buf], { type: 'application/wasm' });
    const blobUrl = URL.createObjectURL(blob);
    const onnxWasm = (env.backends as { onnx?: { wasm?: { wasmPaths?: unknown } } }).onnx?.wasm;
    if (onnxWasm) {
      onnxWasm.wasmPaths = { wasm: blobUrl };
    }
    return blobUrl;
  } catch {
    return null;
  }
}

async function loadKokoroInstance(id: number | null): Promise<KokoroInstance> {
  if (kokoroInstance) return kokoroInstance;
  if (kokoroInstancePromise) return kokoroInstancePromise;

  kokoroInstancePromise = (async () => {
    await ensureKokoroWasmCached(id);
    const { KokoroTTS } = await import('kokoro-js');

    const progressCallback =
      id !== null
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
            postProgress(id, {
              percent: pct,
              loaded: rec.loaded,
              total: rec.total,
              label: rec.status === 'ready' ? 'Kokoro-82M ready' : `Loading ${shortFile}${sizeInfo}`,
            });
          }
        : undefined;

    // Run q8 directly on WASM — avoids WebGPU+q8 dequantization ping-pong stalls across layers
    const inst = await KokoroTTS.from_pretrained(KOKORO_MODEL_ID, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: progressCallback,
    });
    kokoroInstance = inst;
    return inst;
  })().finally(() => {
    kokoroInstancePromise = null;
  });

  return kokoroInstancePromise;
}

async function isKokoroModelDownloaded(): Promise<boolean> {
  if (kokoroInstance) return true;
  try {
    if (typeof caches !== 'undefined') {
      const cache = await caches.open(TRANSFORMERS_CACHE);
      const keys = await cache.keys();
      if (keys.some((req) => req.url.toLowerCase().includes('kokoro-82m'))) {
        return true;
      }
    }
  } catch {
    // Let main thread fallback to localStorage flag
  }
  return false;
}

async function removeKokoroModel(): Promise<void> {
  kokoroInstance = null;
  kokoroInstancePromise = null;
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
      await caches.delete(KOKORO_RUNTIME_CACHE);
    }
  } catch {
    // Ignore cache delete failure
  }
}

workerScope.onmessage = (event: MessageEvent<TtsWorkerRequest>) => {
  const req = event.data;
  if (!req || typeof req.id !== 'number') return;

  const handle = async () => {
    try {
      switch (req.action) {
        case 'piper:list': {
          const data = await listDownloadedPiperVoices();
          workerScope.postMessage({ id: req.id, type: 'result', data });
          return;
        }
        case 'piper:download': {
          const voiceId = resolveValidVoiceId('piper', req.voiceId);
          await runSerialized(() => downloadPiperVoiceSafely(req.id, voiceId));
          workerScope.postMessage({ id: req.id, type: 'result', data: true });
          return;
        }
        case 'piper:remove': {
          const voiceId = req.voiceId || '';
          const piper = await getPiper();
          await runSerialized(async () => {
            await clearCachedPiperSession(voiceId);
            await piper.remove(voiceId as never);
          });
          workerScope.postMessage({ id: req.id, type: 'result', data: true });
          return;
        }
        case 'piper:warmup': {
          const voiceId = resolveValidVoiceId('piper', req.voiceId);
          await runSerialized(async () => {
            const stored = await listDownloadedPiperVoices();
            if (!stored.includes(voiceId)) return; // Never auto-download on warmup
            await getOrCreatePiperSession(null, voiceId);
          });
          workerScope.postMessage({ id: req.id, type: 'result', data: true });
          return;
        }
        case 'piper:synthesize': {
          const cleanText = prepareSpeechText(req.text || '');
          if (!hasSpeakableContent(cleanText)) {
            throw new Error('EMPTY_SPEECH');
          }
          const blob = await runSerialized(async () => {
            const voiceId = resolveValidVoiceId('piper', req.voiceId);
            const stored = await listDownloadedPiperVoices();
            if (!stored.includes(voiceId)) {
              await downloadPiperVoiceSafely(req.id, voiceId);
            }
            const session = await getOrCreatePiperSession(req.id, voiceId);
            return session.predict(cleanText);
          });
          const buffer = await blob.arrayBuffer();
          const payload: TtsWorkerAudioResult = {
            buffer,
            mimeType: blob.type || 'audio/wav',
          };
          workerScope.postMessage({ id: req.id, type: 'result', data: payload }, [buffer]);
          return;
        }
        case 'kokoro:isDownloaded': {
          const data = await isKokoroModelDownloaded();
          workerScope.postMessage({ id: req.id, type: 'result', data });
          return;
        }
        case 'kokoro:download': {
          const activeVoice = resolveValidVoiceId('kokoro', req.voiceId);
          await runSerialized(async () => {
            await loadKokoroInstance(req.id);
            await Promise.all([
              precacheKokoroVoice('af_heart'),
              activeVoice !== 'af_heart' ? precacheKokoroVoice(activeVoice) : Promise.resolve(),
            ]);
          });
          postProgress(req.id, { percent: 100, label: 'Kokoro-82M downloaded & ready offline' });
          workerScope.postMessage({ id: req.id, type: 'result', data: true });
          return;
        }
        case 'kokoro:remove': {
          await runSerialized(() => removeKokoroModel());
          workerScope.postMessage({ id: req.id, type: 'result', data: true });
          return;
        }
        case 'kokoro:warmup': {
          const voiceId = resolveValidVoiceId('kokoro', req.voiceId);
          await runSerialized(async () => {
            const ready = await isKokoroModelDownloaded();
            if (!ready) return; // Never auto-download on warmup
            await loadKokoroInstance(null);
            await precacheKokoroVoice(voiceId);
          });
          workerScope.postMessage({ id: req.id, type: 'result', data: true });
          return;
        }
        case 'kokoro:synthesize': {
          const cleanText = prepareSpeechText(req.text || '');
          if (!hasSpeakableContent(cleanText)) {
            throw new Error('EMPTY_SPEECH');
          }
          const blob = await runSerialized(async () => {
            const tts = await loadKokoroInstance(req.id);
            const voiceId = resolveValidVoiceId('kokoro', req.voiceId);
            await precacheKokoroVoice(voiceId);
            const audio = await tts.generate(cleanText, {
              voice: voiceId as never,
              speed: Math.max(0.5, Math.min(2.5, req.speed || 1)),
            });
            const maybeBlobFn = (audio as { toBlob?: () => Blob }).toBlob;
            if (typeof maybeBlobFn === 'function') {
              return maybeBlobFn.call(audio);
            }
            const raw = audio as unknown as { audio: Float32Array; sampling_rate: number };
            return encodeFloat32WavBlob(raw.audio, raw.sampling_rate || 24000);
          });
          const buffer = await blob.arrayBuffer();
          const payload: TtsWorkerAudioResult = {
            buffer,
            mimeType: blob.type || 'audio/wav',
          };
          workerScope.postMessage({ id: req.id, type: 'result', data: payload }, [buffer]);
          return;
        }
        default:
          throw new Error(`Unknown TTS worker action: ${String(req.action)}`);
      }
    } catch (err) {
      workerScope.postMessage({
        id: req.id,
        type: 'error',
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };

  void handle();
};
