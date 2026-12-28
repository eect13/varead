import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  SlidersHorizontal,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { splitReadAloudSentences } from '../data/reflowHighlights';
import { getTtsEngineSpec, resolveActiveTtsEngine } from '../data/ttsEngines';
import {
  checkVoiceLanguageMismatch,
  hasSpeakableContent,
  prepareSpeechText,
  resolveValidVoiceId,
} from '../data/ttsSpeechUtils';
import {
  synthesizeKokoroSpeech,
  synthesizePiperSpeech,
  warmupTtsEngine,
} from '../platform/localTtsEngine';
import type { TtsConfig, TtsEngineId } from '../types/reader';

interface ReadAloudBarProps {
  text: string;
  label: string;
  ttsConfig: TtsConfig;
  autoStart?: boolean;
  requestNonce?: number;
  playPauseNonce?: number;
  onUpdateTtsConfig: (patch: Partial<TtsConfig>) => void;
  onActiveSentenceChange?: (sentence: string | null) => void;
  onAdvanceNextPage?: () => Promise<boolean>;
  onOpenVoiceSettings?: (opts?: { engine?: TtsEngineId; language?: string }) => void;
  onClose: () => void;
}

const RATES = [0.75, 1, 1.25, 1.5, 2];

function formatMmSs(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const ReadAloudBar: React.FC<ReadAloudBarProps> = ({
  text,
  label,
  ttsConfig,
  autoStart = false,
  requestNonce,
  playPauseNonce = 0,
  onUpdateTtsConfig,
  onActiveSentenceChange,
  onAdvanceNextPage,
  onOpenVoiceSettings,
  onClose,
}) => {
  const browserSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const sentences = useMemo(() => splitReadAloudSentences(text), [text]);
  const activeEngineId = resolveActiveTtsEngine(ttsConfig);
  const activeEngineSpec = getTtsEngineSpec(activeEngineId);
  const activeVoiceId = useMemo(
    () => resolveValidVoiceId(activeEngineId, ttsConfig.voice),
    [activeEngineId, ttsConfig.voice]
  );

  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceUri, setVoiceUri] = useState<string>(
    activeEngineId === 'system' ? activeVoiceId : ''
  );
  const [rate, setRate] = useState<number>(ttsConfig.rate ?? 1);
  const [autoAdvance, setAutoAdvance] = useState<boolean>(ttsConfig.autoAdvance ?? true);
  const [sentenceIdx, setSentenceIdx] = useState(0);
  const [activeWordRange, setActiveWordRange] = useState<{ start: number; end: number } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);
  const [dismissedMismatchKey, setDismissedMismatchKey] = useState<string | null>(null);

  const manualStopRef = useRef(false);
  const speakTokenRef = useRef(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const keepAliveRef = useRef<number | null>(null);
  const pauseTimerRef = useRef<number | null>(null);
  const speakDelayTimerRef = useRef<number | null>(null);
  const prefetchMapRef = useRef<Map<string, Promise<Blob>>>(new Map());
  // Piper adjusts speed live via audio.playbackRate — no need to restart or clear cache
  const engineSig =
    activeEngineId === 'piper'
      ? `${activeEngineId}|${activeVoiceId}`
      : `${activeEngineId}|${activeVoiceId}|${rate}|${voiceUri}`;
  const prevEngineSigRef = useRef<string>(engineSig);

  const languageMismatch = useMemo(
    () =>
      checkVoiceLanguageMismatch(
        text,
        activeEngineId,
        activeEngineId === 'system' ? voiceUri : activeVoiceId,
        voices
      ),
    [text, activeEngineId, voiceUri, activeVoiceId, voices]
  );
  const mismatchKey = languageMismatch
    ? `${activeEngineId}|${activeVoiceId}|${languageMismatch.detectedCode}`
    : null;
  const showMismatchHint = Boolean(languageMismatch && mismatchKey !== dismissedMismatchKey);

  // Pre-warm already-downloaded neural models in the background so Play starts quickly
  useEffect(() => {
    if (activeEngineId !== 'piper' && activeEngineId !== 'kokoro') return;
    void warmupTtsEngine(activeEngineId, activeVoiceId);
  }, [activeEngineId, activeVoiceId]);

  // Keep live HTMLAudioElement volume synced when user adjusts Volume slider
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = ttsConfig.volume ?? 1;
    }
  }, [ttsConfig.volume]);

  // Apply Piper speed changes instantaneously without re-synthesizing
  useEffect(() => {
    if (activeEngineId === 'piper' && audioRef.current) {
      audioRef.current.playbackRate = rate;
    }
  }, [activeEngineId, rate]);

  // Sync local controls when saved config changes from VoiceSettingsModal
  useEffect(() => {
    setRate(ttsConfig.rate ?? 1);
    setAutoAdvance(ttsConfig.autoAdvance ?? true);
    if (activeEngineId === 'system' && activeVoiceId) {
      setVoiceUri(activeVoiceId);
    }
    const mins = ttsConfig.sleepTimerMinutes ?? 0;
    setSleepRemainingSec(mins > 0 ? mins * 60 : null);
  }, [
    ttsConfig.rate,
    ttsConfig.autoAdvance,
    activeVoiceId,
    ttsConfig.sleepTimerMinutes,
    activeEngineId,
  ]);

  useEffect(() => {
    setSentenceIdx(0);
    setActiveWordRange(null);
    setStatusNote(null);
    prefetchMapRef.current.clear();
  }, [text]);

  useEffect(() => {
    if (!browserSupported) return;
    const loadVoices = () => {
      const list = window.speechSynthesis.getVoices();
      setVoices(list);
      if (list.length > 0 && !voiceUri) {
        const preferred = list.find((v) => v.lang.startsWith('en')) || list[0];
        setVoiceUri(preferred.voiceURI);
      }
    };
    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
  }, [browserSupported, voiceUri]);

  const clearTimers = () => {
    if (keepAliveRef.current !== null) {
      window.clearInterval(keepAliveRef.current);
      keepAliveRef.current = null;
    }
    if (pauseTimerRef.current !== null) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    if (speakDelayTimerRef.current !== null) {
      window.clearTimeout(speakDelayTimerRef.current);
      speakDelayTimerRef.current = null;
    }
  };

  const cleanupAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
  };

  const stopSpeech = (clearHighlight = true) => {
    speakTokenRef.current += 1;
    manualStopRef.current = true;
    clearTimers();
    cleanupAudio();
    if (browserSupported) window.speechSynthesis.cancel();
    setPlaying(false);
    setPaused(false);
    setActiveWordRange(null);
    if (clearHighlight) onActiveSentenceChange?.(null);
  };

  // Live Sleep Timer countdown (pure state decrement inside interval)
  useEffect(() => {
    if (!playing || paused || sleepRemainingSec === null || sleepRemainingSec <= 0) return;
    const id = window.setInterval(() => {
      setSleepRemainingSec((prev) => (prev === null ? null : Math.max(0, prev - 1)));
    }, 1000);
    return () => window.clearInterval(id);
  }, [playing, paused, sleepRemainingSec !== null]);

  // Handle Sleep Timer expiration safely outside setState updater (React 19 strict-mode safe)
  useEffect(() => {
    if (sleepRemainingSec !== 0) return;
    stopSpeech(true);
    onUpdateTtsConfig({ sleepTimerMinutes: 0 });
    setSleepRemainingSec(null);
    setStatusNote('Sleep timer finished');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sleepRemainingSec]);

  const fetchNeuralAudioBlob = (spokenText: string, speed: number): Promise<Blob> => {
    // Omit speed from Piper cache key so changing playback rate reuses prefetched audio instantly
    const key =
      activeEngineId === 'piper'
        ? `piper|${activeVoiceId}|${spokenText}`
        : `kokoro|${activeVoiceId}|${speed}|${spokenText}`;
    const cached = prefetchMapRef.current.get(key);
    if (cached) return cached;

    const p =
      activeEngineId === 'piper'
        ? synthesizePiperSpeech(spokenText, activeVoiceId, (prog) => {
            if (!manualStopRef.current && prog.percent < 100) {
              setStatusNote(
                prog.percent > 0
                  ? `Downloading Piper voice… ${prog.percent}%`
                  : 'Preparing Piper voice…'
              );
            }
          })
        : synthesizeKokoroSpeech(spokenText, activeVoiceId, speed, (prog) => {
            if (!manualStopRef.current && prog.percent < 100) {
              setStatusNote(
                prog.percent > 0 ? `Loading Kokoro-82M… ${prog.percent}%` : 'Loading Kokoro-82M…'
              );
            }
          });

    p.catch(() => {
      prefetchMapRef.current.delete(key);
    });
    prefetchMapRef.current.set(key, p);
    if (prefetchMapRef.current.size > 8) {
      const firstKey = prefetchMapRef.current.keys().next().value;
      if (firstKey) prefetchMapRef.current.delete(firstKey);
    }
    return p;
  };

  const finishOrAdvance = async (bounded: number, token: number) => {
    if (manualStopRef.current || token !== speakTokenRef.current) return;
    if (bounded + 1 < sentences.length) {
      const pauseMs = Math.max(0, ttsConfig.sentencePauseMs ?? 180);
      if (pauseMs > 0) {
        pauseTimerRef.current = window.setTimeout(() => {
          pauseTimerRef.current = null;
          if (!manualStopRef.current && token === speakTokenRef.current) {
            void speakSentenceAt(bounded + 1);
          }
        }, pauseMs);
      } else {
        await speakSentenceAt(bounded + 1);
      }
      return;
    }
    // Stop at end of chapter if Sleep Timer is set to "End of Chapter" (-1)
    if (ttsConfig.sleepTimerMinutes === -1) {
      stopSpeech(true);
      onUpdateTtsConfig({ sleepTimerMinutes: 0 });
      setStatusNote('Paused at end of chapter');
      return;
    }
    if (autoAdvance && onAdvanceNextPage) {
      const advanced = await onAdvanceNextPage();
      if (advanced) return;
    }
    if (token === speakTokenRef.current) {
      stopSpeech(true);
    }
  };

  const speakBrowserSentence = (
    bounded: number,
    spokenText: string,
    token: number,
    speed = rate,
    chosenVoiceUri = voiceUri
  ) => {
    if (!browserSupported) return;
    clearTimers();
    const needsCancel = window.speechSynthesis.speaking || window.speechSynthesis.pending;
    if (needsCancel) window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(spokenText);
    utterance.rate = speed;
    utterance.pitch = ttsConfig.pitch ?? 1;
    utterance.volume = ttsConfig.volume ?? 1;
    const chosen = voices.find((v) => v.voiceURI === chosenVoiceUri || v.name === chosenVoiceUri);
    if (chosen) utterance.voice = chosen;

    utterance.onboundary = (e) => {
      if (token !== speakTokenRef.current || e.name !== 'word') return;
      const start = Math.max(0, e.charIndex);
      let end = e.charLength && e.charLength > 0 ? start + e.charLength : start;
      if (end <= start) {
        const tail = spokenText.slice(start);
        const m = tail.match(/^\S+/);
        end = start + (m ? m[0].length : 0);
      }
      const nextRange = { start, end: Math.min(spokenText.length, end) };
      setActiveWordRange((prev) =>
        prev && prev.start === nextRange.start && prev.end === nextRange.end ? prev : nextRange
      );
    };

    utterance.onend = () => {
      if (token !== speakTokenRef.current) return;
      clearTimers();
      setActiveWordRange(null);
      void finishOrAdvance(bounded, token);
    };
    utterance.onerror = () => {
      if (token !== speakTokenRef.current) return;
      clearTimers();
      setActiveWordRange(null);
      setPlaying(false);
      setPaused(false);
    };

    setPlaying(true);
    setPaused(false);
    const startUtterance = () => {
      if (manualStopRef.current || token !== speakTokenRef.current) return;
      window.speechSynthesis.speak(utterance);
      // Chromium 15-second keep-alive workaround (only needed for remote/cloud voices)
      if (!chosen || !chosen.localService) {
        keepAliveRef.current = window.setInterval(() => {
          if (manualStopRef.current || token !== speakTokenRef.current) {
            clearTimers();
            return;
          }
          if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
            window.speechSynthesis.pause();
            window.speechSynthesis.resume();
          }
        }, 14000);
      }
    };
    // Avoid Chromium/Windows silently swallowing speak() when called synchronously right after cancel()
    if (needsCancel) {
      speakDelayTimerRef.current = window.setTimeout(() => {
        speakDelayTimerRef.current = null;
        startUtterance();
      }, 35);
    } else {
      startUtterance();
    }
  };

  const speakSentenceAt = async (idx: number, speed = rate, chosenVoiceUri = voiceUri) => {
    if (sentences.length === 0) return;
    const bounded = Math.max(0, Math.min(sentences.length - 1, idx));
    stopSpeech(false);
    const token = speakTokenRef.current;
    manualStopRef.current = false;
    setSentenceIdx(bounded);
    setStatusNote(null);

    const rawSentence = sentences[bounded];
    const spokenText = prepareSpeechText(rawSentence);
    if (!hasSpeakableContent(spokenText)) {
      await finishOrAdvance(bounded, token);
      return;
    }

    if (ttsConfig.highlightInPage !== false) {
      onActiveSentenceChange?.(rawSentence);
    } else {
      onActiveSentenceChange?.(null);
    }

    if (activeEngineSpec.isNeural) {
      try {
        setPlaying(true);
        setStatusNote(`Preparing ${activeEngineSpec.shortLabel}…`);
        const blob = await fetchNeuralAudioBlob(spokenText, speed);
        if (manualStopRef.current || token !== speakTokenRef.current) return;
        setStatusNote(null);

        const url = URL.createObjectURL(blob);
        audioUrlRef.current = url;
        const audio = new Audio(url);
        audio.volume = ttsConfig.volume ?? 1;
        if (activeEngineId === 'piper') {
          audio.playbackRate = speed;
        }
        audioRef.current = audio;
        const wordMatches = Array.from(rawSentence.matchAll(/\S+/g)).map((m) => ({
          start: m.index ?? 0,
          end: (m.index ?? 0) + m[0].length,
        }));
        audio.ontimeupdate = () => {
          if (token !== speakTokenRef.current || !audio.duration || wordMatches.length === 0) return;
          const ratio = Math.max(0, Math.min(0.999, audio.currentTime / audio.duration));
          const targetChar = ratio * rawSentence.length;
          const hit =
            wordMatches.find((w) => targetChar <= w.end) || wordMatches[wordMatches.length - 1];
          setActiveWordRange((prev) =>
            prev && prev.start === hit.start && prev.end === hit.end ? prev : hit
          );
        };
        audio.onended = () => {
          if (token !== speakTokenRef.current) return;
          cleanupAudio();
          setActiveWordRange(null);
          void finishOrAdvance(bounded, token);
        };
        audio.onerror = () => {
          if (token !== speakTokenRef.current) return;
          cleanupAudio();
          setPlaying(false);
          setPaused(false);
        };
        await audio.play();
        // Immediately look ahead 2 sentences so transitions stay seamless
        if (token === speakTokenRef.current && !manualStopRef.current) {
          for (const offset of [1, 2]) {
            const nextRaw = sentences[bounded + offset];
            if (!nextRaw) continue;
            const nextSpoken = prepareSpeechText(nextRaw);
            if (hasSpeakableContent(nextSpoken)) {
              void fetchNeuralAudioBlob(nextSpoken, speed).catch(() => {});
            }
          }
        }
        return;
      } catch (err) {
        if (manualStopRef.current || token !== speakTokenRef.current) return;
        const errName = err instanceof Error ? err.name : '';
        const errMsg = err instanceof Error ? err.message : '';
        if (errMsg === 'EMPTY_SPEECH') {
          await finishOrAdvance(bounded, token);
          return;
        }
        if (errName === 'NotAllowedError') {
          cleanupAudio();
          setPlaying(false);
          setPaused(false);
          setStatusNote('Click Play to start audio');
          return;
        }
        setStatusNote(`${activeEngineSpec.shortLabel} unavailable — using System voice`);
      }
    }

    if (manualStopRef.current || token !== speakTokenRef.current) return;
    speakBrowserSentence(bounded, spokenText, token, speed, chosenVoiceUri);
  };

  // Restart seamlessly when voice, engine, or Kokoro/System speed changes while playing
  useEffect(() => {
    if (prevEngineSigRef.current === engineSig) return;
    prevEngineSigRef.current = engineSig;
    prefetchMapRef.current.clear();
    if (playing && !paused && sentences.length > 0) {
      void speakSentenceAt(sentenceIdx, rate, voiceUri);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engineSig]);

  const togglePlayPause = () => {
    if (sentences.length === 0) return;
    if (playing && !paused) {
      if (audioRef.current) audioRef.current.pause();
      else if (browserSupported) window.speechSynthesis.pause();
      clearTimers();
      setPaused(true);
    } else if (playing && paused) {
      if (audioRef.current) void audioRef.current.play();
      else if (browserSupported) window.speechSynthesis.resume();
      setPaused(false);
    } else {
      void speakSentenceAt(sentenceIdx);
    }
  };

  useEffect(() => {
    if (autoStart && sentences.length > 0) {
      void speakSentenceAt(0);
    }
    return () => {
      speakTokenRef.current += 1;
      manualStopRef.current = true;
      clearTimers();
      cleanupAudio();
      prefetchMapRef.current.clear();
      if (browserSupported) window.speechSynthesis.cancel();
      onActiveSentenceChange?.(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, requestNonce]);

  const prevPlayPauseNonceRef = useRef<number>(playPauseNonce);
  useEffect(() => {
    if (prevPlayPauseNonceRef.current === playPauseNonce) return;
    prevPlayPauseNonceRef.current = playPauseNonce;
    togglePlayPause();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playPauseNonce]);

  const noText = sentences.length === 0;
  const previewText = noText
    ? 'No readable text on this page'
    : statusNote || sentences[sentenceIdx] || label;
  const progressPct =
    sentences.length > 0 ? Math.round(((sentenceIdx + 1) / sentences.length) * 100) : 0;

  const renderPreview = () => {
    if (!browserSupported && !activeEngineSpec.isNeural) return 'Speech unavailable in this browser';
    if (noText || statusNote || !activeWordRange || !sentences[sentenceIdx]) return previewText;
    const s = sentences[sentenceIdx];
    const { start, end } = activeWordRange;
    if (start >= end || start < 0 || end > s.length) return s;
    return (
      <>
        {s.slice(0, start)}
        <mark className="tts-active-word">{s.slice(start, end)}</mark>
        {s.slice(end)}
      </>
    );
  };

  const handleSwitchForMismatch = () => {
    if (!languageMismatch || !onOpenVoiceSettings) return;
    if (languageMismatch.suggestedPiperVoice) {
      onOpenVoiceSettings({ engine: 'piper', language: languageMismatch.detectedCode });
    } else {
      onOpenVoiceSettings({ engine: 'system' });
    }
  };

  return (
    <>
      {showMismatchHint && languageMismatch && (
        <div className="tts-lang-hint" role="status" aria-live="polite">
          <span>
            Text looks like <strong>{languageMismatch.detectedLabel}</strong> ·{' '}
            {languageMismatch.engineName} speaks {languageMismatch.activeVoiceLangLabel}
          </span>
          {onOpenVoiceSettings && (
            <button
              type="button"
              className="tts-lang-hint-btn"
              onClick={handleSwitchForMismatch}
            >
              {languageMismatch.suggestedPiperVoice
                ? `Switch to ${languageMismatch.detectedLabel}`
                : 'Choose Voice'}
            </button>
          )}
          <button
            type="button"
            className="tts-lang-hint-dismiss"
            onClick={() => setDismissedMismatchKey(mismatchKey)}
            aria-label="Dismiss language hint"
            title="Dismiss"
          >
            <X size={12} />
          </button>
        </div>
      )}

      <div className="read-aloud-bar" role="region" aria-label="Read Aloud controls">
        <div className="tts-progress-track" aria-hidden="true">
          <div className="tts-progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
        <Volume2 size={15} style={{ color: 'var(--accent)', flexShrink: 0 }} />
        <div className="tts-preview-wrap">
          <span className="tts-status" title={previewText}>
            {renderPreview()}
          </span>
          {sentences.length > 0 && (
            <span className="tts-counter">
              {sentenceIdx + 1}/{sentences.length}
            </span>
          )}
        </div>

        <button
          className="tts-mode-badge active"
          title={`Voice engine: ${activeEngineSpec.label} — click to change`}
          onClick={() => onOpenVoiceSettings?.()}
        >
          {activeEngineSpec.shortLabel}
        </button>

        <button
          className={`tts-mode-badge ${autoAdvance ? 'active' : ''}`}
          title={autoAdvance ? 'Auto-advance: ON (continues to next page)' : 'Auto-advance: OFF'}
          aria-pressed={autoAdvance}
          onClick={() => {
            const next = !autoAdvance;
            setAutoAdvance(next);
            onUpdateTtsConfig({ autoAdvance: next });
          }}
        >
          {autoAdvance ? 'Auto On' : 'Auto Off'}
        </button>

        {(sleepRemainingSec !== null || ttsConfig.sleepTimerMinutes === -1) && (
          <span
            className="tts-sleep-badge"
            title="Sleep timer active — change in Read Aloud & Voices"
          >
            {ttsConfig.sleepTimerMinutes === -1 ? 'Chapter end' : formatMmSs(sleepRemainingSec ?? 0)}
          </span>
        )}

        <button
          className="tool-btn tool-btn-icon"
          style={{ width: 24, height: 24 }}
          disabled={noText || sentenceIdx <= 0}
          onClick={() => void speakSentenceAt(sentenceIdx - 1)}
          aria-label="Previous sentence"
          title="Previous sentence"
        >
          <ChevronLeft size={13} />
        </button>
        <button
          className="tool-btn tool-btn-icon primary"
          disabled={noText}
          onClick={togglePlayPause}
          aria-label={playing && !paused ? 'Pause reading' : 'Play reading'}
          title={playing && !paused ? 'Pause' : 'Play'}
        >
          {playing && !paused ? <Pause size={13} /> : <Play size={13} />}
        </button>
        <button
          className="tool-btn tool-btn-icon"
          style={{ width: 24, height: 24 }}
          disabled={noText || sentenceIdx >= sentences.length - 1}
          onClick={() => void speakSentenceAt(sentenceIdx + 1)}
          aria-label="Next sentence"
          title="Next sentence"
        >
          <ChevronRight size={13} />
        </button>
        <button
          className="tool-btn tool-btn-icon"
          onClick={() => stopSpeech(true)}
          disabled={!playing}
          aria-label="Stop reading"
          title="Stop"
        >
          <Square size={11} />
        </button>
        <select
          className="tts-select"
          aria-label="Reading speed"
          value={rate}
          onChange={(e) => {
            const next = Number(e.target.value);
            setRate(next);
            onUpdateTtsConfig({ rate: next });
          }}
        >
          {(RATES.includes(rate) ? RATES : [...RATES, rate].sort((a, b) => a - b)).map((r) => (
            <option key={r} value={r}>
              {Number(r.toFixed(2))}x
            </option>
          ))}
        </select>
        {activeEngineId === 'system' && voices.length > 0 && (
          <select
            className="tts-select hide-md"
            aria-label="Speech voice"
            title={voices.find((v) => v.voiceURI === voiceUri)?.name || 'Speech voice'}
            value={voiceUri}
            onChange={(e) => {
              const next = e.target.value;
              setVoiceUri(next);
              onUpdateTtsConfig({ voice: next });
            }}
          >
            {voices.map((v) => (
              <option key={v.voiceURI} value={v.voiceURI}>
                {v.name}
              </option>
            ))}
          </select>
        )}
        {onOpenVoiceSettings && (
          <button
            className="tool-btn tool-btn-icon"
            onClick={() => onOpenVoiceSettings()}
            aria-label="Read Aloud & Voices"
            title="Read Aloud & Voices"
          >
            <SlidersHorizontal size={13} />
          </button>
        )}
        <button
          className="tool-btn tool-btn-icon"
          onClick={() => {
            stopSpeech(true);
            onClose();
          }}
          aria-label="Close Read Aloud"
          title="Close"
        >
          <X size={14} />
        </button>
      </div>
    </>
  );
};
