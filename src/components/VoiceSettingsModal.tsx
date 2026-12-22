import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Moon,
  Play,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  TTS_ENGINE_CATALOG,
  getTtsEngineSpec,
  resolveActiveTtsEngine,
} from '../data/ttsEngines';
import {
  PIPER_LANGUAGES,
  PIPER_VOICE_LIST,
  findRecommendedPiperVoiceForLang,
  getVoiceLanguageCode,
  getVoicePreviewSample,
  resolveValidVoiceId,
} from '../data/ttsSpeechUtils';
import {
  VoiceDownloadProgress,
  downloadKokoroModel,
  downloadPiperVoice,
  isKokoroModelDownloaded,
  listDownloadedPiperVoices,
  removeKokoroModel,
  removePiperVoice,
  synthesizeKokoroSpeech,
  synthesizePiperSpeech,
} from '../platform/localTtsEngine';
import type { TtsConfig, TtsEngineId, TtsEngineProfile } from '../types/reader';

interface VoiceSettingsModalProps {
  ttsConfig: TtsConfig;
  initialEngine?: TtsEngineId;
  initialLanguage?: string;
  onSave: (next: TtsConfig) => void;
  onClose: () => void;
}

const SLEEP_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: 'Off' },
  { value: 15, label: '15m' },
  { value: 30, label: '30m' },
  { value: 45, label: '45m' },
  { value: 60, label: '60m' },
  { value: -1, label: 'End of Chapter' },
];

export const VoiceSettingsModal: React.FC<VoiceSettingsModalProps> = ({
  ttsConfig,
  initialEngine,
  initialLanguage,
  onSave,
  onClose,
}) => {
  const browserSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const resolvedEngine = initialEngine ?? resolveActiveTtsEngine(ttsConfig);

  const [engine, setEngine] = useState<TtsEngineId>(resolvedEngine);
  const [profiles, setProfiles] = useState<Partial<Record<TtsEngineId, TtsEngineProfile>>>(
    () => ({ ...(ttsConfig.voiceProfiles ?? {}) })
  );
  const [piperLanguage, setPiperLanguage] = useState<string>(() => {
    if (initialLanguage && PIPER_LANGUAGES.some((l) => l.code === initialLanguage)) {
      return initialLanguage;
    }
    const savedPiper = resolveValidVoiceId(
      'piper',
      ttsConfig.voiceProfiles?.piper?.voice ?? (resolveActiveTtsEngine(ttsConfig) === 'piper' ? ttsConfig.voice : undefined)
    );
    return savedPiper.split('_')[0]?.toLowerCase() || 'en';
  });
  const [voice, setVoice] = useState(() => {
    if (resolvedEngine === 'piper' && initialLanguage) {
      const rec = findRecommendedPiperVoiceForLang(initialLanguage);
      if (rec) return rec.id;
    }
    const savedVoice = ttsConfig.voiceProfiles?.[resolvedEngine]?.voice ?? ttsConfig.voice;
    return resolveValidVoiceId(resolvedEngine, savedVoice);
  });
  const [rate, setRate] = useState(ttsConfig.rate ?? 1);
  const [pitch, setPitch] = useState(ttsConfig.pitch ?? 1);
  const [volume, setVolume] = useState(ttsConfig.volume ?? 1);
  const [sentencePauseMs, setSentencePauseMs] = useState(ttsConfig.sentencePauseMs ?? 180);
  const [sleepTimerMinutes, setSleepTimerMinutes] = useState(ttsConfig.sleepTimerMinutes ?? 0);
  const [autoAdvance, setAutoAdvance] = useState(ttsConfig.autoAdvance ?? true);
  const [highlightInPage, setHighlightInPage] = useState(ttsConfig.highlightInPage ?? true);
  const [systemVoices, setSystemVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [testing, setTesting] = useState(false);
  const [testStatus, setTestStatus] = useState<{ text: string; isError?: boolean } | null>(null);
  const [downloadedPiperVoices, setDownloadedPiperVoices] = useState<Set<string>>(() => new Set());
  const [kokoroDownloaded, setKokoroDownloaded] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<VoiceDownloadProgress | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const previewDelayRef = useRef<number | null>(null);

  const filteredPiperVoices = useMemo(() => {
    if (piperLanguage === 'all') return PIPER_VOICE_LIST;
    return PIPER_VOICE_LIST.filter((v) => v.langCode === piperLanguage);
  }, [piperLanguage]);

  const refreshDownloadStates = async () => {
    const [piperList, kokoroReady] = await Promise.all([
      listDownloadedPiperVoices(),
      isKokoroModelDownloaded(),
    ]);
    setDownloadedPiperVoices(new Set(piperList));
    setKokoroDownloaded(kokoroReady);
  };

  useEffect(() => {
    void refreshDownloadStates();
  }, [engine]);

  useEffect(() => {
    if (!browserSupported) return;
    const load = () => setSystemVoices(window.speechSynthesis.getVoices());
    load();
    window.speechSynthesis.addEventListener?.('voiceschanged', load);
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', load);
  }, [browserSupported]);

  const stopPreview = () => {
    if (previewDelayRef.current !== null) {
      window.clearTimeout(previewDelayRef.current);
      previewDelayRef.current = null;
    }
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.src = '';
      previewAudioRef.current = null;
    }
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    if (browserSupported) window.speechSynthesis.cancel();
    setTesting(false);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopPreview();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      stopPreview();
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose]);

  const activeSpec = getTtsEngineSpec(engine);
  const activeVoiceId = resolveValidVoiceId(engine, voice);
  const isCurrentVoiceDownloaded =
    engine === 'piper'
      ? downloadedPiperVoices.has(activeVoiceId)
      : engine === 'kokoro'
        ? kokoroDownloaded
        : false;

  const handleSelectEngine = (nextId: TtsEngineId) => {
    if (nextId === engine) return;
    stopPreview();
    setTestStatus(null);
    setDownloadProgress(null);

    const updatedProfiles: Partial<Record<TtsEngineId, TtsEngineProfile>> = {
      ...profiles,
      [engine]: { runtime: 'builtin', model: activeSpec.defaultModel, voice: activeVoiceId, rate },
    };
    setProfiles(updatedProfiles);

    const saved = updatedProfiles[nextId];
    setEngine(nextId);
    const nextVoice = resolveValidVoiceId(nextId, saved?.voice);
    setVoice(nextVoice);
    if (nextId === 'piper') {
      const code = nextVoice.split('_')[0]?.toLowerCase() || 'en';
      if (PIPER_LANGUAGES.some((l) => l.code === code)) setPiperLanguage(code);
    }
    setRate(saved?.rate ?? rate);
  };

  const handlePiperLanguageChange = (nextLang: string) => {
    setPiperLanguage(nextLang);
    stopPreview();
    setTestStatus(null);
    if (nextLang === 'all') return;
    const stillValid = PIPER_VOICE_LIST.some((v) => v.id === activeVoiceId && v.langCode === nextLang);
    if (!stillValid) {
      const rec = findRecommendedPiperVoiceForLang(nextLang);
      if (rec) setVoice(rec.id);
    }
  };

  const handleDownloadModel = async () => {
    if (downloading || !activeSpec.supportsInAppDownload) return;
    setDownloading(true);
    setTestStatus(null);
    setDownloadProgress({ percent: 0, label: `Preparing ${activeSpec.shortLabel}…` });
    try {
      if (engine === 'piper') {
        await downloadPiperVoice(activeVoiceId, setDownloadProgress);
        setDownloadedPiperVoices((prev) => new Set(prev).add(activeVoiceId));
        setTestStatus({ text: 'Downloaded Piper voice for offline use.' });
      } else if (engine === 'kokoro') {
        await downloadKokoroModel(setDownloadProgress, activeVoiceId);
        setKokoroDownloaded(true);
        setTestStatus({ text: 'Kokoro-82M downloaded and ready offline.' });
      }
    } catch (err) {
      setTestStatus({
        text: `Download failed: ${err instanceof Error ? err.message : String(err)}`,
        isError: true,
      });
    } finally {
      setDownloading(false);
      window.setTimeout(() => setDownloadProgress(null), 1500);
    }
  };

  const handleDeleteModel = async () => {
    if (downloading || !activeSpec.supportsInAppDownload) return;
    stopPreview();
    try {
      if (engine === 'piper') {
        await removePiperVoice(activeVoiceId);
        setDownloadedPiperVoices((prev) => {
          const next = new Set(prev);
          next.delete(activeVoiceId);
          return next;
        });
        setTestStatus({ text: 'Removed downloaded Piper voice.' });
      } else if (engine === 'kokoro') {
        await removeKokoroModel();
        setKokoroDownloaded(false);
        setTestStatus({ text: 'Removed downloaded Kokoro-82M files.' });
      }
    } catch (err) {
      setTestStatus({
        text: `Could not remove files: ${err instanceof Error ? err.message : String(err)}`,
        isError: true,
      });
    }
  };

  const playBlobPreview = async (blob: Blob, label: string, playbackRate = 1) => {
    const url = URL.createObjectURL(blob);
    previewUrlRef.current = url;
    const audio = new Audio(url);
    audio.volume = volume;
    audio.playbackRate = playbackRate;
    previewAudioRef.current = audio;
    audio.onended = () => {
      stopPreview();
      setTestStatus({ text: `${label} is ready.` });
    };
    audio.onerror = () => {
      stopPreview();
      setTestStatus({ text: 'Generated audio could not be played.', isError: true });
    };
    setTestStatus({ text: `Playing ${label} preview…` });
    await audio.play();
  };

  const handleTestVoice = async () => {
    if (testing) {
      stopPreview();
      setTestStatus(null);
      return;
    }
    const previewLang = getVoiceLanguageCode(engine, activeVoiceId, systemVoices);
    const sample = getVoicePreviewSample(previewLang);
    setTestStatus({ text: 'Starting preview…' });
    setTesting(true);

    if (!activeSpec.isNeural) {
      if (!browserSupported) {
        setTesting(false);
        setTestStatus({ text: 'Speech is unavailable in this browser.', isError: true });
        return;
      }
      const needsCancel = window.speechSynthesis.speaking || window.speechSynthesis.pending;
      if (needsCancel) window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(sample);
      u.rate = rate;
      u.pitch = pitch;
      u.volume = volume;
      const chosen = systemVoices.find((v) => v.voiceURI === voice || v.name === voice);
      if (chosen) u.voice = chosen;
      u.onend = () => {
        setTesting(false);
        setTestStatus({ text: 'Preview completed.' });
      };
      u.onerror = () => {
        setTesting(false);
        setTestStatus({ text: 'System voice playback failed.', isError: true });
      };
      const startSpeak = () => {
        setTestStatus({ text: 'Playing preview…' });
        window.speechSynthesis.speak(u);
      };
      if (needsCancel) {
        previewDelayRef.current = window.setTimeout(() => {
          previewDelayRef.current = null;
          startSpeak();
        }, 35);
      } else {
        startSpeak();
      }
      return;
    }

    try {
      if (engine === 'piper') {
        setTestStatus({ text: 'Preparing Piper preview…' });
        const blob = await synthesizePiperSpeech(sample, activeVoiceId, (p) => {
          setDownloadProgress(p);
          setTestStatus({ text: `${p.label} (${p.percent}%)` });
        });
        setDownloadedPiperVoices((prev) => new Set(prev).add(activeVoiceId));
        setDownloadProgress(null);
        await playBlobPreview(blob, 'Piper', rate);
      } else {
        setTestStatus({ text: 'Preparing Kokoro-82M preview…' });
        const blob = await synthesizeKokoroSpeech(sample, activeVoiceId, rate, (p) => {
          setDownloadProgress(p);
          setTestStatus({ text: `${p.label} (${p.percent}%)` });
        });
        setKokoroDownloaded(true);
        setDownloadProgress(null);
        await playBlobPreview(blob, 'Kokoro-82M', 1);
      }
    } catch (err) {
      setDownloadProgress(null);
      setTesting(false);
      setTestStatus({
        text: `${activeSpec.shortLabel} preview failed: ${err instanceof Error ? err.message : String(err)}`,
        isError: true,
      });
    }
  };

  const handleSave = () => {
    stopPreview();
    const updatedProfiles: Partial<Record<TtsEngineId, TtsEngineProfile>> = {
      ...profiles,
      [engine]: {
        runtime: 'builtin',
        endpointUrl: '',
        model: activeSpec.defaultModel,
        voice: activeVoiceId,
        apiKey: '',
        rate,
      },
    };
    onSave({
      mode: activeSpec.isNeural ? 'local-neural' : 'browser',
      engine,
      runtime: 'builtin',
      endpointUrl: '',
      model: activeSpec.defaultModel,
      voice: activeVoiceId,
      apiKey: '',
      rate,
      pitch,
      volume,
      sentencePauseMs,
      sleepTimerMinutes,
      autoAdvance,
      highlightInPage,
      voiceProfiles: updatedProfiles,
    });
    onClose();
  };

  return (
    <div
      className="modal-backdrop"
      style={{ alignItems: 'center', padding: 16 }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          stopPreview();
          onClose();
        }
      }}
    >
      <div
        className="modal-card"
        style={{
          width: 'min(600px, calc(100vw - 24px))',
          maxHeight: 'calc(100dvh - 32px)',
          display: 'flex',
          flexDirection: 'column',
        }}
        role="dialog"
        aria-label="Read Aloud and Voice Settings"
      >
        <div
          className="palette-input-row"
          style={{
            justifyContent: 'space-between',
            alignItems: 'center',
            flexShrink: 0,
            padding: '12px 16px',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14 }}>
            <Volume2 size={16} style={{ color: 'var(--accent)' }} />
            Read Aloud &amp; Voices
          </span>
          <button
            className="tool-btn tool-btn-icon"
            onClick={() => {
              stopPreview();
              onClose();
            }}
            aria-label="Close voice settings"
          >
            <X size={15} />
          </button>
        </div>

        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14, overflowY: 'auto' }}>
          {/* 3-Engine In-App Voice Selector */}
          <div className="popover-group">
            <div className="popover-label">Voice Engine</div>
            <div className="voice-engine-grid" role="radiogroup" aria-label="Voice engines">
              {TTS_ENGINE_CATALOG.map((spec) => (
                <button
                  key={spec.id}
                  type="button"
                  role="radio"
                  aria-checked={engine === spec.id}
                  className={`voice-engine-card ${engine === spec.id ? 'active' : ''}`}
                  onClick={() => handleSelectEngine(spec.id)}
                >
                  <div className="voice-engine-top">
                    <strong>{spec.shortLabel}</strong>
                    <span className="voice-engine-badge">{spec.badge}</span>
                  </div>
                  <span className="voice-engine-desc">{spec.tagline}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Voice Selection & Offline Download */}
          <div className="popover-group">
            <div className="popover-label">
              <span>Voice</span>
              <button
                type="button"
                className="tool-btn"
                style={{ height: 24, fontSize: 11, padding: '0 8px' }}
                disabled={downloading}
                onClick={() => void handleTestVoice()}
              >
                {testing ? <Square size={10} /> : <Play size={11} />}
                {testing ? 'Stop' : 'Test Voice'}
              </button>
            </div>

            {!activeSpec.isNeural ? (
              <select
                className="pane-search-input"
                style={{ width: '100%', maxWidth: 'none', height: 32 }}
                value={voice}
                onChange={(e) => setVoice(e.target.value)}
                aria-label="System voice"
              >
                <option value="">Default System Voice</option>
                {systemVoices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {engine === 'piper' && (
                  <select
                    className="pane-search-input"
                    style={{ width: '100%', maxWidth: 'none', height: 32 }}
                    value={piperLanguage}
                    onChange={(e) => handlePiperLanguageChange(e.target.value)}
                    aria-label="Piper language"
                  >
                    <option value="all">
                      All Languages ({PIPER_LANGUAGES.length} languages · {PIPER_VOICE_LIST.length} voices)
                    </option>
                    {PIPER_LANGUAGES.map((lang) => (
                      <option key={lang.code} value={lang.code}>
                        {lang.label} ({lang.count})
                      </option>
                    ))}
                  </select>
                )}

                <select
                  className="pane-search-input"
                  style={{ width: '100%', maxWidth: 'none', height: 32 }}
                  value={activeVoiceId}
                  onChange={(e) => setVoice(e.target.value)}
                  aria-label={`${activeSpec.shortLabel} voice`}
                >
                  {(engine === 'piper' ? filteredPiperVoices : activeSpec.voices).map((v) => {
                    const dl = engine === 'piper' && downloadedPiperVoices.has(v.id);
                    return (
                      <option key={v.id} value={v.id}>
                        {v.label}
                        {dl ? ' ✓ Offline' : ''}
                      </option>
                    );
                  })}
                </select>

                {engine === 'kokoro' && (
                  <span style={{ fontSize: 11, color: 'var(--fg-muted)' }}>
                    English (US &amp; UK) only — for other languages, choose Piper or System.
                  </span>
                )}

                <div className="voice-download-box">
                  <div className="voice-download-top">
                    <div className="voice-download-status">
                      {isCurrentVoiceDownloaded ? (
                        <span className="voice-dl-ready">
                          <Check size={13} />
                          {engine === 'kokoro'
                            ? 'Ready offline · all voices unlocked'
                            : 'Ready offline'}
                        </span>
                      ) : (
                        <span className="voice-dl-missing">
                          Not downloaded · {activeSpec.downloadSizeHint}
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'inline-flex', gap: 6, flexShrink: 0 }}>
                      {!isCurrentVoiceDownloaded ? (
                        <button
                          type="button"
                          className="tool-btn primary"
                          style={{ height: 26, fontSize: 11.5, padding: '0 10px' }}
                          disabled={downloading}
                          onClick={() => void handleDownloadModel()}
                        >
                          <Download size={12} />
                          {downloading
                            ? 'Downloading…'
                            : engine === 'kokoro'
                              ? 'Download Model'
                              : 'Download Voice'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="tool-btn danger"
                          style={{ height: 26, fontSize: 11.5, padding: '0 8px' }}
                          disabled={downloading}
                          onClick={() => void handleDeleteModel()}
                          title="Delete downloaded voice files to free storage"
                        >
                          <Trash2 size={12} />
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                  {downloadProgress && (
                    <div className="voice-download-progress">
                      <div className="voice-download-bar">
                        <div
                          className="voice-download-fill"
                          style={{ width: `${Math.max(3, downloadProgress.percent)}%` }}
                        />
                      </div>
                      <div className="voice-download-caption">
                        <span>{downloadProgress.label}</span>
                        <span>{downloadProgress.percent}%</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {testStatus && (
              <div
                style={{
                  fontSize: 11.5,
                  color: testStatus.isError ? '#dc3545' : 'var(--accent)',
                  marginTop: 2,
                }}
              >
                {testStatus.text}
              </div>
            )}
          </div>

          <div className="ctx-sep" />

          {/* Tuning Sliders */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <div className="popover-group">
              <div className="popover-label">
                <span>Speed</span>
                <span>{rate.toFixed(2)}×</span>
              </div>
              <input
                className="varead-range"
                type="range"
                min={0.5}
                max={2.5}
                step={0.05}
                value={rate}
                onChange={(e) => setRate(Number(e.target.value))}
              />
            </div>

            <div className="popover-group">
              <div className="popover-label">
                <span>Volume</span>
                <span>{Math.round(volume * 100)}%</span>
              </div>
              <input
                className="varead-range"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={volume}
                onChange={(e) => setVolume(Number(e.target.value))}
              />
            </div>

            {!activeSpec.isNeural && (
              <div className="popover-group">
                <div className="popover-label">
                  <span>Pitch</span>
                  <span>{pitch.toFixed(2)}</span>
                </div>
                <input
                  className="varead-range"
                  type="range"
                  min={0.5}
                  max={1.5}
                  step={0.05}
                  value={pitch}
                  onChange={(e) => setPitch(Number(e.target.value))}
                />
              </div>
            )}

            <div className="popover-group">
              <div className="popover-label">
                <span>Sentence Pause</span>
                <span>{sentencePauseMs}ms</span>
              </div>
              <input
                className="varead-range"
                type="range"
                min={0}
                max={600}
                step={50}
                value={sentencePauseMs}
                onChange={(e) => setSentencePauseMs(Number(e.target.value))}
              />
            </div>
          </div>

          {/* Sleep Timer */}
          <div className="popover-group">
            <div className="popover-label">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Moon size={12} /> Sleep Timer
              </span>
            </div>
            <div className="chip-row">
              {SLEEP_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`filter-chip ${sleepTimerMinutes === opt.value ? 'active' : ''}`}
                  onClick={() => setSleepTimerMinutes(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Playback Toggles */}
          <div className="popover-group">
            <label className="toggle-row">
              <span>Auto-advance to next chapter / page</span>
              <input
                type="checkbox"
                checked={autoAdvance}
                onChange={(e) => setAutoAdvance(e.target.checked)}
              />
            </label>
            <label className="toggle-row">
              <span>Highlight spoken sentence on page</span>
              <input
                type="checkbox"
                checked={highlightInPage}
                onChange={(e) => setHighlightInPage(e.target.checked)}
              />
            </label>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 4 }}>
            <button
              className="tool-btn"
              onClick={() => {
                stopPreview();
                onClose();
              }}
            >
              Cancel
            </button>
            <button className="tool-btn primary" onClick={handleSave}>
              Save Settings
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
