import { invoke } from '@tauri-apps/api/core';
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog';
import { writeTextFile } from '@tauri-apps/plugin-fs';
import {
  DEFAULT_PERSISTED_STATE,
  DocumentFormat,
  PersistedState,
} from '../types/reader';

const STORAGE_KEY = 'varead:state:v1';
const THEME_KEY = 'varead:theme';
const SESSION_AI_KEY = 'varead:session:ai-key';
const SESSION_TTS_KEY = 'varead:session:tts-key';

export const SUPPORTED_EXTENSIONS = [
  'pdf',
  'epub',
  'mobi',
  'prc',
  'azw',
  'azw3',
  'kf8',
  'fb2',
  'docx',
  'rtf',
  'html',
  'htm',
  'xhtml',
  'xps',
  'oxps',
  'cbz',
  'cbt',
  'cbr',
  'md',
  'markdown',
  'txt',
  'text',
  'log',
];

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export interface LoadedRawDocument {
  title: string;
  fileName: string;
  format: DocumentFormat;
  path?: string;
  bytes: Uint8Array;
}

interface TauriDocumentPayload {
  title: string;
  fileName: string;
  extension: string;
  format: DocumentFormat;
  sizeBytes: number;
  canonicalPath: string;
  base64Bytes: string;
}

export function detectFormatFromName(fileName: string): DocumentFormat | null {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.fb2.zip')) return 'fb2';

  const dot = lower.lastIndexOf('.');
  if (dot < 0) return null;
  const ext = lower.slice(dot + 1);
  switch (ext) {
    case 'pdf':
      return 'pdf';
    case 'epub':
      return 'epub';
    case 'mobi':
    case 'prc':
    case 'azw':
      return 'mobi';
    case 'azw3':
    case 'kf8':
      return 'azw3';
    case 'fb2':
      return 'fb2';
    case 'docx':
      return 'docx';
    case 'rtf':
      return 'rtf';
    case 'html':
    case 'htm':
    case 'xhtml':
      return 'html';
    case 'xps':
    case 'oxps':
      return 'xps';
    case 'cbz':
    case 'cbr':
      return 'cbz';
    case 'cbt':
      return 'cbt';
    case 'md':
    case 'markdown':
      return 'md';
    case 'txt':
    case 'text':
    case 'log':
      return 'txt';
    default:
      return null;
  }
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function loadDocumentFromPath(path: string): Promise<LoadedRawDocument> {
  const payload = await invoke<TauriDocumentPayload>('read_document_bytes', { path });
  return {
    title: payload.title,
    fileName: payload.fileName,
    format: payload.format,
    path: payload.canonicalPath,
    bytes: base64ToBytes(payload.base64Bytes),
  };
}

export async function loadDocumentFromFile(file: File): Promise<LoadedRawDocument> {
  const format = detectFormatFromName(file.name);
  if (!format) {
    throw new Error(
      `Unsupported file format: "${file.name}". Supported: PDF, EPUB, MOBI, AZW3, KF8, PRC, FB2, FB2.ZIP, DOCX, RTF, HTML, XPS, CBZ, CBT, MD, TXT.`
    );
  }
  const buffer = await file.arrayBuffer();
  const lower = file.name.toLowerCase();
  const title = lower.endsWith('.fb2.zip')
    ? file.name.slice(0, -8)
    : file.name.lastIndexOf('.') > 0
    ? file.name.slice(0, file.name.lastIndexOf('.'))
    : file.name;
  return {
    title,
    fileName: file.name,
    format,
    bytes: new Uint8Array(buffer),
  };
}

export async function openDocumentPicker(): Promise<LoadedRawDocument | null> {
  if (isTauriRuntime()) {
    const selected = await openDialog({
      multiple: false,
      title: 'Open Document or E-Book in Varead',
      filters: [
        {
          name: 'All Supported E-Books & Docs',
          extensions: SUPPORTED_EXTENSIONS,
        },
        { name: 'E-Books (EPUB, MOBI, AZW3, FB2)', extensions: ['epub', 'mobi', 'prc', 'azw', 'azw3', 'kf8', 'fb2', 'zip'] },
        { name: 'PDF & XPS', extensions: ['pdf', 'xps', 'oxps'] },
        { name: 'Comics (CBZ, CBT, CBR)', extensions: ['cbz', 'cbt', 'cbr'] },
        { name: 'Office & Web (DOCX, RTF, HTML)', extensions: ['docx', 'rtf', 'html', 'htm', 'xhtml'] },
        { name: 'Markdown & Text', extensions: ['md', 'markdown', 'txt', 'text', 'log'] },
      ],
    });
    if (!selected || Array.isArray(selected)) return null;
    return loadDocumentFromPath(selected);
  }

  return new Promise<LoadedRawDocument | null>((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept =
      '.pdf,.epub,.mobi,.prc,.azw,.azw3,.kf8,.fb2,.fb2.zip,.zip,.docx,.rtf,.html,.htm,.xhtml,.xps,.oxps,.cbz,.cbt,.cbr,.md,.markdown,.txt,.text,.log';
    input.style.display = 'none';

    let settled = false;
    const cleanup = () => {
      window.removeEventListener('focus', onWindowFocus);
      input.remove();
    };

    const onWindowFocus = () => {
      window.setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanup();
          resolve(null);
        }
      }, 450);
    };

    input.addEventListener('change', async () => {
      settled = true;
      const file = input.files?.[0];
      cleanup();
      if (!file) {
        resolve(null);
        return;
      }
      try {
        resolve(await loadDocumentFromFile(file));
      } catch (err) {
        reject(err);
      }
    });

    window.addEventListener('focus', onWindowFocus);
    document.body.appendChild(input);
    input.click();
  });
}

export async function loadPersistedState(): Promise<PersistedState> {
  if (isTauriRuntime()) {
    try {
      const loaded = await invoke<PersistedState>('load_app_state');
      return mergeState(loaded);
    } catch {
      return DEFAULT_PERSISTED_STATE;
    }
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PERSISTED_STATE;
    return mergeState(JSON.parse(raw));
  } catch {
    return DEFAULT_PERSISTED_STATE;
  }
}

export async function saveAiApiKey(key: string): Promise<void> {
  const clean = key.trim();
  if (isTauriRuntime()) {
    await invoke('save_ai_api_key', { key: clean });
    return;
  }
  try {
    if (clean) sessionStorage.setItem(SESSION_AI_KEY, clean);
    else sessionStorage.removeItem(SESSION_AI_KEY);
  } catch {
    // Ignore restricted sessionStorage
  }
}

export async function loadAiApiKey(): Promise<string> {
  if (isTauriRuntime()) {
    try {
      const value = await invoke<string | null>('load_ai_api_key');
      return value ?? '';
    } catch {
      return '';
    }
  }
  try {
    return sessionStorage.getItem(SESSION_AI_KEY) ?? '';
  } catch {
    return '';
  }
}

export async function saveTtsApiKey(key: string): Promise<void> {
  const clean = key.trim();
  if (isTauriRuntime()) {
    await invoke('save_tts_api_key', { key: clean });
    return;
  }
  try {
    if (clean) sessionStorage.setItem(SESSION_TTS_KEY, clean);
    else sessionStorage.removeItem(SESSION_TTS_KEY);
  } catch {
    // Ignore restricted sessionStorage
  }
}

export async function loadTtsApiKey(): Promise<string> {
  if (isTauriRuntime()) {
    try {
      const value = await invoke<string | null>('load_tts_api_key');
      return value ?? '';
    } catch {
      return '';
    }
  }
  try {
    return sessionStorage.getItem(SESSION_TTS_KEY) ?? '';
  } catch {
    return '';
  }
}

export async function getLaunchFiles(): Promise<string[]> {
  if (!isTauriRuntime()) return [];
  try {
    return await invoke<string[]>('get_launch_files');
  } catch {
    return [];
  }
}

export async function checkFilesExist(paths: string[]): Promise<Record<string, boolean>> {
  const out: Record<string, boolean> = {};
  if (!isTauriRuntime() || paths.length === 0) return out;
  try {
    const results = await invoke<Array<{ path: string; exists: boolean }>>('check_files_exist', {
      paths,
    });
    for (const r of results) out[r.path] = r.exists;
  } catch {
    // Non-fatal
  }
  return out;
}

function stripTtsSecrets(ttsConfig: PersistedState['settings']['ttsConfig']) {
  const cleanProfiles: NonNullable<PersistedState['settings']['ttsConfig']['voiceProfiles']> = {};
  if (ttsConfig.voiceProfiles && typeof ttsConfig.voiceProfiles === 'object') {
    for (const [k, v] of Object.entries(ttsConfig.voiceProfiles)) {
      if (v && typeof v === 'object') {
        cleanProfiles[k as keyof typeof cleanProfiles] = { ...v, apiKey: '' };
      }
    }
  }
  return {
    ...ttsConfig,
    apiKey: '',
    voiceProfiles: Object.keys(cleanProfiles).length > 0 ? cleanProfiles : undefined,
  };
}

export async function savePersistedState(state: PersistedState): Promise<void> {
  try {
    localStorage.setItem(THEME_KEY, state.settings.theme);
  } catch {
    // Ignore storage errors
  }

  // Never serialize plaintext API keys (AI or TTS) into JSON state or localStorage
  const sanitized: PersistedState = {
    ...state,
    settings: {
      ...state.settings,
      aiConfig: {
        ...state.settings.aiConfig,
        apiKey: '',
      },
      ttsConfig: stripTtsSecrets(state.settings.ttsConfig),
    },
  };

  if (isTauriRuntime()) {
    try {
      await invoke('save_app_state', { state: sanitized });
    } catch {
      // Non-fatal
    }
    return;
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage errors
  }
}

function isLegacySampleId(id: string | undefined): boolean {
  return Boolean(id && id.startsWith('sample-'));
}

function mergeState(raw: Partial<PersistedState> | null | undefined): PersistedState {
  if (!raw || typeof raw !== 'object') return DEFAULT_PERSISTED_STATE;
  const positions: Record<string, number> = {};
  if (raw.positions && typeof raw.positions === 'object') {
    for (const [k, v] of Object.entries(raw.positions)) {
      if (!isLegacySampleId(k) && typeof v === 'number') positions[k] = v;
    }
  }
  const scrollOffsets: Record<string, number> = {};
  if (raw.scrollOffsets && typeof raw.scrollOffsets === 'object') {
    for (const [k, v] of Object.entries(raw.scrollOffsets)) {
      if (!isLegacySampleId(k) && typeof v === 'number' && Number.isFinite(v)) {
        scrollOffsets[k] = Math.max(0, Math.min(1, v));
      }
    }
  }
  const docViewPrefs: NonNullable<PersistedState['docViewPrefs']> = {};
  if (raw.docViewPrefs && typeof raw.docViewPrefs === 'object') {
    for (const [k, v] of Object.entries(raw.docViewPrefs)) {
      if (isLegacySampleId(k) || !v || typeof v !== 'object') continue;
      const layout =
        v.layout === 'single' || v.layout === 'spread' || v.layout === 'continuous'
          ? v.layout
          : null;
      const fitMode =
        v.fitMode === 'width' || v.fitMode === 'page' || v.fitMode === 'custom'
          ? v.fitMode
          : null;
      const zoom = typeof v.zoom === 'number' && Number.isFinite(v.zoom)
        ? Math.max(0.35, Math.min(3.0, Number(v.zoom.toFixed(2))))
        : null;
      if (layout && fitMode && zoom !== null) {
        docViewPrefs[k] = { layout, zoom, fitMode };
      }
    }
  }
  return {
    settings: {
      ...DEFAULT_PERSISTED_STATE.settings,
      ...(raw.settings ?? {}),
      aiConfig: {
        ...DEFAULT_PERSISTED_STATE.settings.aiConfig,
        ...(raw.settings?.aiConfig ?? {}),
        apiKey: '',
      },
      ttsConfig: stripTtsSecrets({
        ...DEFAULT_PERSISTED_STATE.settings.ttsConfig,
        ...(raw.settings?.ttsConfig ?? {}),
      }),
    },
    recents: Array.isArray(raw.recents)
      ? raw.recents.filter((r) => !r.isSample && !isLegacySampleId(r.id))
      : [],
    bookmarks: Array.isArray(raw.bookmarks)
      ? raw.bookmarks.filter((b) => !isLegacySampleId(b.docId))
      : [],
    annotations: Array.isArray(raw.annotations)
      ? raw.annotations.filter((a) => !isLegacySampleId(a.docId))
      : [],
    vocabulary: Array.isArray(raw.vocabulary)
      ? raw.vocabulary.filter((v) => !isLegacySampleId(v.docId))
      : [],
    positions,
    scrollOffsets,
    docViewPrefs,
  };
}

export async function exportTextFile(
  filename: string,
  content: string,
  mime = 'text/plain;charset=utf-8',
  filterName = 'Text',
  filterExt = 'txt'
): Promise<boolean> {
  if (isTauriRuntime()) {
    const path = await saveDialog({
      title: `Export ${filterName}`,
      defaultPath: filename,
      filters: [{ name: filterName, extensions: [filterExt] }],
    });
    if (!path) return false;
    await writeTextFile(path, content);
    return true;
  }

  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

export async function exportMarkdownFile(filename: string, content: string): Promise<boolean> {
  return exportTextFile(filename, content, 'text/markdown;charset=utf-8', 'Markdown', 'md');
}
