import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import {
  BookmarkPlus,
  BookText,
  Check,
  Settings2,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { DictionaryResult, lookupWord } from '../data/offlineDictionary';
import { runAiContextQuery } from '../platform/aiClient';
import {
  AiProviderConfig,
  AiTaskMode,
  CEFR_BADGE_META,
  VocabEntry,
  WordLookupRequest,
} from '../types/reader';

interface WordLookupCardProps {
  request: WordLookupRequest;
  aiConfig: AiProviderConfig;
  isSaved: boolean;
  onSaveVocab: (entry: Omit<VocabEntry, 'id' | 'createdAt'>) => void;
  onOpenAiSettings: () => void;
  onClose: () => void;
}

const AI_MODES: Array<{ id: AiTaskMode; label: string }> = [
  { id: 'explain', label: 'Explain' },
  { id: 'simplify', label: 'Simplify' },
  { id: 'translate', label: 'Translate' },
  { id: 'summarize', label: 'Summarize' },
];

const LANGUAGES = ['Spanish', 'French', 'German', 'Japanese', 'Chinese', 'Korean', 'Burmese'];

export const WordLookupCard: React.FC<WordLookupCardProps> = ({
  request,
  aiConfig,
  isSaved,
  onSaveVocab,
  onOpenAiSettings,
  onClose,
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: request.x, top: request.y, ready: false });
  const [activeTab, setActiveTab] = useState<'dictionary' | 'ai'>(request.initialTab ?? 'dictionary');
  const [dict, setDict] = useState<DictionaryResult | null>(null);
  const [dictLoading, setDictLoading] = useState(true);

  const [aiMode, setAiMode] = useState<AiTaskMode>('explain');
  const [targetLang, setTargetLang] = useState('Spanish');
  const [aiResult, setAiResult] = useState<{ text: string; providerLabel: string } | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  // Viewport clamp using clientWidth/clientHeight so card never clips off-screen
  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 10;
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = document.documentElement.clientHeight || window.innerHeight;
    const left = Math.min(Math.max(pad, request.x - rect.width / 2), Math.max(pad, vw - rect.width - pad));
    const below = request.y + 16;
    const top =
      below + rect.height <= vh - pad
        ? below
        : Math.max(pad, Math.min(vh - rect.height - pad, request.y - rect.height - 14));
    setPos({ left, top, ready: true });
  }, [request, dict, aiResult, activeTab]);

  // Dismiss on Escape or outside pointerdown
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (cardRef.current && !cardRef.current.contains(e.target as Node)) onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  // Fetch dictionary entry (instant offline + optional online enrichment)
  useEffect(() => {
    let active = true;
    setDictLoading(true);
    lookupWord(request.word)
      .then((res) => {
        if (!active) return;
        setDict(res);
        setDictLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setDict(null);
        setDictLoading(false);
      });
    return () => {
      active = false;
    };
  }, [request.word]);

  // Run AI context query whenever AI tab or mode changes
  useEffect(() => {
    if (activeTab !== 'ai') return;
    let active = true;
    setAiLoading(true);
    runAiContextQuery({
      config: aiConfig,
      mode: aiMode,
      term: request.word,
      contextSentence: request.contextSentence,
      targetLang,
    })
      .then((res) => {
        if (!active) return;
        setAiResult({ text: res.text, providerLabel: res.providerLabel });
        setAiLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setAiResult({
          text: `Could not complete AI lookup: ${err instanceof Error ? err.message : 'unexpected error'}`,
          providerLabel: 'Error',
        });
        setAiLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeTab, aiMode, targetLang, aiConfig, request.word, request.contextSentence]);

  const speakWord = () => {
    if (!('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(dict?.word || request.word);
    u.rate = 0.92;
    if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
      window.speechSynthesis.cancel();
      window.setTimeout(() => window.speechSynthesis.speak(u), 30);
    } else {
      window.speechSynthesis.speak(u);
    }
  };

  const aiHtml = useMemo(() => {
    if (!aiResult?.text) return '';
    const rendered = marked.parse(aiResult.text, { gfm: true, breaks: true, async: false });
    return DOMPurify.sanitize(typeof rendered === 'string' ? rendered : '');
  }, [aiResult?.text]);

  const badge = dict ? CEFR_BADGE_META[dict.cefr] : CEFR_BADGE_META.B2;

  return (
    <div
      ref={cardRef}
      className="word-card"
      role="dialog"
      aria-label={`Word card for ${request.word}`}
      style={{
        left: `${pos.left}px`,
        top: `${pos.top}px`,
        visibility: pos.ready ? 'visible' : 'hidden',
      }}
    >
      {/* Word card header */}
      <div className="word-card-header">
        <div className="word-card-title-row">
          <strong className="word-headword">{dict?.word || request.word}</strong>
          {dict && (
            <span
              className="cefr-badge"
              style={{ background: badge.bg, color: badge.fg }}
            >
              {badge.label}
            </span>
          )}
          <button
            className="tool-btn tool-btn-icon"
            style={{ height: 24, width: 24, marginLeft: 'auto' }}
            onClick={speakWord}
            title="Pronounce word"
            aria-label="Pronounce word"
          >
            <Volume2 size={13} />
          </button>
          <button
            className="tool-btn tool-btn-icon"
            style={{ height: 24, width: 24 }}
            onClick={onClose}
            aria-label="Close word card"
          >
            <X size={13} />
          </button>
        </div>
        <div className="word-meta-row">
          <span className="word-pos">{dict?.pos ?? 'loading…'}</span>
          <span className="word-ipa">{dict?.ipa ?? ''}</span>
        </div>
      </div>

      {/* In-place tab switcher: Dictionary <-> AI in Context */}
      <div className="word-tab-row">
        <button
          className={`word-tab-btn ${activeTab === 'dictionary' ? 'active' : ''}`}
          onClick={() => setActiveTab('dictionary')}
        >
          <BookText size={13} /> Dictionary
        </button>
        <button
          className={`word-tab-btn ${activeTab === 'ai' ? 'active' : ''}`}
          onClick={() => setActiveTab('ai')}
        >
          <Sparkles size={13} /> AI in Context
        </button>
      </div>

      <div className="word-card-body">
        {activeTab === 'dictionary' && (
          <>
            {dictLoading ? (
              <div style={{ color: 'var(--fg-muted)', fontSize: 12 }}>Looking up definition…</div>
            ) : dict ? (
              <>
                <div className="word-definition">{dict.definition}</div>
                {dict.example && <div className="word-example">“{dict.example}”</div>}
                {dict.synonyms && dict.synonyms.length > 0 && (
                  <div className="chip-row">
                    {dict.synonyms.map((s) => (
                      <span key={s} className="filter-chip" style={{ fontSize: 10.5 }}>
                        {s}
                      </span>
                    ))}
                  </div>
                )}
                <div className="word-source-row">
                  <span>Source: {dict.source}</span>
                </div>
              </>
            ) : null}
          </>
        )}

        {activeTab === 'ai' && (
          <>
            <div className="ai-mode-row">
              {AI_MODES.map((m) => (
                <button
                  key={m.id}
                  className={`filter-chip ${aiMode === m.id ? 'active' : ''}`}
                  onClick={() => setAiMode(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>
            {aiMode === 'translate' && (
              <select
                className="tts-select"
                style={{ width: '100%', maxWidth: 'none' }}
                value={targetLang}
                onChange={(e) => setTargetLang(e.target.value)}
              >
                {LANGUAGES.map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
            )}
            <div className="ai-output-box">
              {aiLoading ? (
                'Thinking…'
              ) : aiHtml ? (
                <div className="ai-md" dangerouslySetInnerHTML={{ __html: aiHtml }} />
              ) : (
                'No response.'
              )}
            </div>
            <div className="word-source-row">
              <span>{aiResult?.providerLabel || aiConfig.providerPreset}</span>
              <button
                className="tool-btn"
                style={{ height: 22, fontSize: 11, padding: '0 6px' }}
                onClick={onOpenAiSettings}
              >
                <Settings2 size={11} /> Model
              </button>
            </div>
          </>
        )}
      </div>

      {/* Footer Save to Vocabulary */}
      <div className="word-card-footer">
        <button
          className={`tool-btn ${isSaved ? '' : 'primary'}`}
          style={{ width: '100%' }}
          disabled={isSaved || !dict}
          onClick={() => {
            if (!dict) return;
            onSaveVocab({
              word: dict.word,
              lemma: dict.lemma,
              cefr: dict.cefr,
              pos: dict.pos,
              ipa: dict.ipa,
              definition: dict.definition,
              contextSentence: request.contextSentence,
              docId: request.docId,
              docTitle: request.docTitle,
              page: request.page,
            });
          }}
        >
          {isSaved ? (
            <>
              <Check size={13} /> Saved in Vocabulary
            </>
          ) : (
            <>
              <BookmarkPlus size={13} /> Save to Vocabulary
            </>
          )}
        </button>
      </div>
    </div>
  );
};
