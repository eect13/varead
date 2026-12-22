import { classifyWordCefr, normalizeLemma } from '../data/cefrLexicon';
import type { AiProviderConfig, AiProviderPreset, AiTaskMode } from '../types/reader';

export const AI_PRESETS: Record<
  AiProviderPreset,
  { label: string; baseUrl: string; defaultModel: string; models: string[]; hint: string }
> = {
  offline: {
    label: 'Offline Study Helper',
    baseUrl: '',
    defaultModel: 'varead-offline-local',
    models: ['varead-offline-local'],
    hint: 'Zero-config instant morphological, CEFR, and context hints with no API key required.',
  },
  ollama: {
    label: 'Ollama (Local)',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'llama3.2',
    models: ['llama3.2', 'qwen2.5:7b', 'gemma3:4b', 'mistral', 'phi4-mini'],
    hint: 'Local private inference via Ollama OpenAI-compatible endpoint.',
  },
  lmstudio: {
    label: 'LM Studio (Local)',
    baseUrl: 'http://localhost:1234/v1',
    defaultModel: 'local-model',
    models: ['local-model', 'qwen2.5-7b-instruct', 'llama-3.2-3b-instruct'],
    hint: 'Connects to LM Studio local server on port 1234.',
  },
  openai: {
    label: 'OpenAI / BYOK',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
    hint: 'Bring your own API key (OS Keychain on desktop, session-only in browser preview).',
  },
  custom: {
    label: 'Custom OpenAI-Compatible',
    baseUrl: 'http://localhost:8000/v1',
    defaultModel: 'custom-model',
    models: ['custom-model'],
    hint: 'Works with OpenRouter, Groq, DeepSeek, Together, or any /v1/chat/completions endpoint.',
  },
};

function buildPrompt(
  mode: AiTaskMode,
  term: string,
  contextSentence: string,
  targetLang: string
): string {
  const ctx = contextSentence ? `\nContext sentence: "${contextSentence}"` : '';
  switch (mode) {
    case 'explain':
      return `Explain the meaning and nuance of "${term}" specifically as it is used in this passage. Keep it concise, calm, and clear (max 3 short sentences).${ctx}`;
    case 'simplify':
      return `Rewrite the following text in clear, simple plain English (around A2–B1 reading level) while preserving meaning:\n"${contextSentence || term}"`;
    case 'translate':
      return `Translate "${term}" and its context sentence naturally into ${targetLang}. Provide the translated word first, then one brief sentence translation.${ctx}`;
    case 'summarize':
      return `Summarize the key idea of this passage in 1–2 crisp bullet points:\n"${contextSentence || term}"`;
  }
}

function buildOfflineResponse(
  mode: AiTaskMode,
  term: string,
  contextSentence: string,
  targetLang: string
): string {
  const cefr = classifyWordCefr(term);
  const lemma = normalizeLemma(term);
  const snippet = contextSentence || term;
  switch (mode) {
    case 'explain':
      return `• **Offline Study Hint (${cefr}):** “${term}” (base form: *${lemma}*) acts as a key meaning-carrier in this passage.\n• Look at the surrounding words in *“${snippet.slice(0, 140)}”* to anchor its role.\n• Connect **Ollama**, **LM Studio**, or an **OpenAI-compatible key** in AI Settings for full generative context explanations.`;
    case 'simplify':
      return `• **Plain Reading Tip:** Break the passage into short subject + action clauses around “${term}”.\n• Passage length: ${snippet.split(/\s+/).filter(Boolean).length} words (estimated difficulty: **${cefr}**).\n• Switch AI Provider from *Offline* to a live local/BYOK model for automatic plain-English rewrites.`;
    case 'translate':
      return `• **Offline Mode:** Live translation to **${targetLang}** requires an active AI provider (Ollama, LM Studio, or BYOK key).\n• Tip: Copy the phrase or open **AI Settings** to pick a local multilingual model like \`qwen2.5:7b\`.`;
    case 'summarize':
      return `• **Focus Term:** ${term} (${cefr})\n• **Key Passage:** “${snippet.slice(0, 180)}${snippet.length > 180 ? '…' : ''}”\n• Connect an AI model in **AI Settings** for multi-sentence abstractive summaries.`;
  }
}

export function parseApiKeys(raw: string): string[] {
  return raw
    .split(/[\r\n,;]+/)
    .map((k) => k.trim())
    .filter(Boolean);
}

let keyRotationCursor = 0;

export async function runAiContextQuery(options: {
  config: AiProviderConfig;
  mode: AiTaskMode;
  term: string;
  contextSentence: string;
  targetLang?: string;
}): Promise<{ text: string; providerLabel: string; isOfflineFallback: boolean }> {
  const { config, mode, term, contextSentence, targetLang = 'Spanish' } = options;

  if (config.providerPreset === 'offline' || !config.baseUrl.trim()) {
    return {
      text: buildOfflineResponse(mode, term, contextSentence, targetLang),
      providerLabel: 'Offline Study Helper',
      isOfflineFallback: true,
    };
  }

  const endpoint = `${config.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const keys = parseApiKeys(config.apiKey);
  const attempts = Math.max(1, keys.length);
  const startIdx = keys.length > 0 ? keyRotationCursor % keys.length : 0;

  let lastError: unknown = null;
  for (let i = 0; i < attempts; i++) {
    const keyIdx = keys.length > 0 ? (startIdx + i) % keys.length : -1;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (keyIdx >= 0) {
      headers.Authorization = `Bearer ${keys[keyIdx]}`;
    }

    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 18000);
      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model: config.model || AI_PRESETS[config.providerPreset].defaultModel,
          temperature: 0.3,
          max_tokens: 280,
          messages: [
            {
              role: 'system',
              content: 'You are Varead Study Assistant. Respond concisely in clear Markdown with calm reading-companion tone.',
            },
            { role: 'user', content: buildPrompt(mode, term, contextSentence, targetLang) },
          ],
        }),
      });
      window.clearTimeout(timer);

      // Automatically rotate to next API key on rate limit / unauthorized when multiple keys exist
      if ((response.status === 429 || response.status === 401) && i + 1 < attempts) {
        keyRotationCursor = (keyIdx + 1) % keys.length;
        lastError = new Error(`HTTP ${response.status} (rotated API key)`);
        continue;
      }

      if (!response.ok) {
        throw new Error(`HTTP ${response.status} from ${config.model}`);
      }
      if (keys.length > 1 && keyIdx >= 0) {
        keyRotationCursor = keyIdx;
      }
      const data = await response.json();
      const text = data?.choices?.[0]?.message?.content?.trim();
      if (!text) throw new Error('Empty AI response.');
      const keyTag = keys.length > 1 && keyIdx >= 0 ? ` · Key #${keyIdx + 1}` : '';
      return {
        text,
        providerLabel: `${AI_PRESETS[config.providerPreset].label} · ${config.model}${keyTag}`,
        isOfflineFallback: false,
      };
    } catch (err) {
      lastError = err;
      if (i + 1 >= attempts) break;
    }
  }

  const reason = lastError instanceof Error ? lastError.message : 'Endpoint unreachable';
  return {
    text: `> Could not reach **${config.baseUrl}** (${reason}). Showing offline study guidance instead:\n\n${buildOfflineResponse(mode, term, contextSentence, targetLang)}`,
    providerLabel: 'Offline Fallback',
    isOfflineFallback: true,
  };
}

export async function fetchAvailableModels(config: AiProviderConfig): Promise<string[]> {
  if (config.providerPreset === 'offline' || !config.baseUrl.trim()) {
    return AI_PRESETS.offline.models;
  }
  const endpoint = `${config.baseUrl.replace(/\/+$/, '')}/models`;
  const keys = parseApiKeys(config.apiKey);
  const headers: Record<string, string> = {};
  if (keys.length > 0) {
    headers.Authorization = `Bearer ${keys[0]}`;
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(endpoint, { headers, signal: controller.signal });
    window.clearTimeout(timer);
    if (!res.ok) return AI_PRESETS[config.providerPreset].models;
    const data = await res.json();
    const ids = Array.isArray(data?.data)
      ? data.data.map((m: { id?: string }) => m.id).filter((id: unknown): id is string => typeof id === 'string')
      : [];
    return ids.length > 0 ? ids : AI_PRESETS[config.providerPreset].models;
  } catch {
    return AI_PRESETS[config.providerPreset].models;
  }
}
