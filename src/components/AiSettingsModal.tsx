import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw, ShieldCheck, Sparkles, Volume2, X } from 'lucide-react';
import { AI_PRESETS, fetchAvailableModels } from '../platform/aiClient';
import { isTauriRuntime } from '../platform/bridge';
import type { AiProviderConfig, AiProviderPreset, TtsConfig } from '../types/reader';

interface AiSettingsModalProps {
  config: AiProviderConfig;
  ttsConfig: TtsConfig;
  onSave: (nextAi: AiProviderConfig, nextTts: TtsConfig) => void;
  onOpenVoiceSettings?: () => void;
  onClose: () => void;
}

const PRESET_ORDER: AiProviderPreset[] = ['offline', 'ollama', 'lmstudio', 'openai', 'custom'];

export const AiSettingsModal: React.FC<AiSettingsModalProps> = ({
  config,
  ttsConfig,
  onSave,
  onOpenVoiceSettings,
  onClose,
}) => {
  const [draft, setDraft] = useState<AiProviderConfig>(config);
  const [ttsDraft] = useState<TtsConfig>(ttsConfig);
  const [modelFilter, setModelFilter] = useState('');
  const [models, setModels] = useState<string[]>(() => AI_PRESETS[config.providerPreset].models);
  const [loadingModels, setLoadingModels] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);

  const inDesktop = isTauriRuntime();

  useEffect(() => {
    setModels(AI_PRESETS[draft.providerPreset].models);
    setActiveIdx(0);
  }, [draft.providerPreset]);

  const filteredModels = useMemo(() => {
    const q = modelFilter.trim().toLowerCase();
    const base = new Set([draft.model, ...models].filter(Boolean));
    const list = Array.from(base);
    if (!q) return list;
    return list.filter((m) => m.toLowerCase().includes(q));
  }, [models, modelFilter, draft.model]);

  const refreshModels = async () => {
    setLoadingModels(true);
    const list = await fetchAvailableModels(draft);
    setModels(list);
    if (list.length > 0 && !list.includes(draft.model)) {
      setDraft((d) => ({ ...d, model: list[0] }));
    }
    setLoadingModels(false);
  };

  return (
    <div className="modal-backdrop" style={{ alignItems: 'center', padding: 16 }} onClick={onClose}>
      <div
        className="modal-card"
        style={{ width: 'min(540px, 100%)', maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto' }}
        role="dialog"
        aria-label="AI Study Assistant settings"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="note-modal-body" style={{ gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 14 }}>
              <Sparkles size={15} style={{ color: 'var(--accent)' }} />
              AI Study Assistant
            </strong>
            <button className="tool-btn tool-btn-icon" onClick={onClose} aria-label="Close AI settings">
              <X size={14} />
            </button>
          </div>

          <div className="popover-group">
            <div className="popover-label">AI Provider Preset</div>
            <div className="chip-row">
              {PRESET_ORDER.map((preset) => (
                <button
                  key={preset}
                  className={`filter-chip ${draft.providerPreset === preset ? 'active' : ''}`}
                  onClick={() =>
                    setDraft((d) => ({
                      ...d,
                      providerPreset: preset,
                      baseUrl: AI_PRESETS[preset].baseUrl || d.baseUrl,
                      model: AI_PRESETS[preset].defaultModel,
                    }))
                  }
                >
                  {AI_PRESETS[preset].label}
                </button>
              ))}
            </div>
            <span style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>
              {AI_PRESETS[draft.providerPreset].hint}
            </span>
          </div>

          {draft.providerPreset !== 'offline' && (
            <>
              <div className="popover-group">
                <div className="popover-label">OpenAI-Compatible Base URL</div>
                <input
                  className="pane-search-input"
                  style={{ width: '100%', maxWidth: 'none', height: 32 }}
                  value={draft.baseUrl}
                  onChange={(e) => setDraft((d) => ({ ...d, baseUrl: e.target.value }))}
                  placeholder="http://localhost:11434/v1"
                />
              </div>

              <div className="popover-group">
                <div className="popover-label">
                  <span>API Key</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, textTransform: 'none', letterSpacing: 0, fontWeight: 500, color: 'var(--accent)' }}>
                    <ShieldCheck size={12} />
                    {inDesktop ? 'OS Keychain (never written to JSON)' : 'Session-only (cleared on close)'}
                  </span>
                </div>
                <input
                  type="password"
                  className="pane-search-input"
                  style={{ width: '100%', maxWidth: 'none', height: 32 }}
                  value={draft.apiKey}
                  onChange={(e) => setDraft((d) => ({ ...d, apiKey: e.target.value }))}
                  placeholder="sk-..."
                />
              </div>

              <div className="popover-group">
                <div className="popover-label">
                  <span>Searchable Model Picker</span>
                  <button
                    className="tool-btn"
                    style={{ height: 22, fontSize: 11, padding: '0 6px' }}
                    onClick={() => void refreshModels()}
                    disabled={loadingModels}
                  >
                    <RefreshCw size={11} />
                    {loadingModels ? 'Fetching…' : 'Fetch Models'}
                  </button>
                </div>
                <input
                  className="pane-search-input"
                  style={{ width: '100%', maxWidth: 'none', height: 32 }}
                  value={modelFilter}
                  placeholder={`Filter models (selected: ${draft.model})`}
                  onChange={(e) => {
                    setModelFilter(e.target.value);
                    setActiveIdx(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setActiveIdx((i) => (i + 1) % Math.max(1, filteredModels.length));
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setActiveIdx((i) => (i - 1 + Math.max(1, filteredModels.length)) % Math.max(1, filteredModels.length));
                    } else if (e.key === 'Enter' && filteredModels[activeIdx]) {
                      setDraft((d) => ({ ...d, model: filteredModels[activeIdx] }));
                    }
                  }}
                />
                <div className="model-picker-list">
                  {filteredModels.map((m, idx) => (
                    <button
                      key={m}
                      className={`modal-item ${draft.model === m || idx === activeIdx ? 'active' : ''}`}
                      style={{ padding: '6px 10px', fontSize: 12 }}
                      onClick={() => setDraft((d) => ({ ...d, model: m }))}
                    >
                      <span>{m}</span>
                      {draft.model === m && <span className="ctx-kbd">Active</span>}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          <div className="ctx-sep" />

          {/* Link to Read Aloud & Voices */}
          <div className="popover-group">
            <div className="popover-label">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Volume2 size={12} /> Read Aloud &amp; Voices
              </span>
            </div>
            <button
              type="button"
              className="library-card"
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: '8px 11px' }}
              onClick={() => {
                onClose();
                onOpenVoiceSettings?.();
              }}
            >
              <span style={{ fontSize: 12, fontWeight: 600 }}>
                Configure System, Piper &amp; Kokoro voices…
              </span>
              <span style={{ fontSize: 10.5, color: 'var(--accent)', fontWeight: 600 }}>Configure</span>
            </button>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 4 }}>
            <button className="tool-btn" onClick={onClose}>Cancel</button>
            <button
              className="tool-btn primary"
              onClick={() => {
                onSave(draft, ttsDraft);
                onClose();
              }}
            >
              Save Settings
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
