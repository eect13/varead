import React, { useLayoutEffect, useRef, useState } from 'react';
import { RotateCcw, Sparkles, Volume2 } from 'lucide-react';
import {
  PAGE_FOOTER_MODE_META,
  PAGE_FOOTER_MODE_ORDER,
} from '../data/pageFooter';
import { getTtsEngineSpec, resolveActiveTtsEngine } from '../data/ttsEngines';
import { playPageTurnSound } from '../data/pageTurnSound';
import {
  checkForVareadUpdate,
  CURRENT_APP_VERSION,
  type UpdateCheckResult,
} from '../data/updateChecker';
import { AI_PRESETS } from '../platform/aiClient';
import {
  CefrLevel,
  DEFAULT_SETTINGS,
  FontFamilyMode,
  PageFlipAnimation,
  PageNumberAlign,
  ReaderSettings,
  THEME_META,
  ThemeMode,
  WritingMode,
} from '../types/reader';

interface SettingsPopoverProps {
  anchorRect: DOMRect | null;
  settings: ReaderSettings;
  onChange: (patch: Partial<ReaderSettings>) => void;
  onOpenAiSettings: () => void;
  onOpenVoiceSettings: () => void;
  onClose: () => void;
}

type SettingsTab = 'look' | 'reading' | 'study';

const THEMES: ThemeMode[] = ['paper', 'sepia', 'slate', 'oled'];
const FONTS: Array<{ id: FontFamilyMode; label: string }> = [
  { id: 'serif', label: 'Serif' },
  { id: 'sans', label: 'Sans' },
  { id: 'mono', label: 'Mono' },
];
const WRITING_MODES: Array<{ id: WritingMode; label: string }> = [
  { id: 'horizontal-ltr', label: 'LTR' },
  { id: 'vertical-rl', label: 'Vertical' },
  { id: 'horizontal-rtl', label: 'RTL' },
];
const FLIP_ANIMATIONS: Array<{ id: PageFlipAnimation; label: string }> = [
  { id: 'slide', label: 'Slide' },
  { id: 'flip', label: 'Flip' },
  { id: 'fade', label: 'Fade' },
  { id: 'none', label: 'Off' },
];
const CEFR_LEVELS: Array<{ id: CefrLevel; label: string }> = [
  { id: 'off', label: 'Off' },
  { id: 'B1', label: 'B1+' },
  { id: 'B2', label: 'B2+' },
  { id: 'C1', label: 'C1+' },
  { id: 'C2', label: 'C2' },
];
const TABS: Array<{ id: SettingsTab; label: string }> = [
  { id: 'look', label: 'Look' },
  { id: 'reading', label: 'Reading' },
  { id: 'study', label: 'Study' },
];

export const SettingsPopover: React.FC<SettingsPopoverProps> = ({
  anchorRect,
  settings,
  onChange,
  onOpenAiSettings,
  onOpenVoiceSettings,
  onClose,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const [activeTab, setActiveTab] = useState<SettingsTab>('look');
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [pos, setPos] = useState({ left: 16, top: 88, maxHeight: 680, ready: false });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 8;
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = document.documentElement.clientHeight || window.innerHeight;
    const idealLeft = anchorRect ? anchorRect.right - rect.width : vw - rect.width - 12;
    const idealTop = anchorRect ? anchorRect.bottom + 8 : 88;
    const availableBelow = vh - idealTop - pad;
    setPos({
      left: Math.min(Math.max(pad, idealLeft), Math.max(pad, vw - rect.width - pad)),
      top: Math.max(pad, idealTop),
      maxHeight: Math.max(240, availableBelow),
      ready: true,
    });
  }, [anchorRect, activeTab]);

  React.useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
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

  const currentFlip = settings.pageFlipAnimation ?? DEFAULT_SETTINGS.pageFlipAnimation ?? 'flip';
  const currentEbookMode = settings.ebookReadingMode ?? 'paginated';
  const currentArrowNav = settings.arrowNavMode ?? 'page';
  const currentFooterMode = settings.pageFooterMode ?? DEFAULT_SETTINGS.pageFooterMode ?? 'classic';
  const currentFooterAlign: PageNumberAlign =
    settings.pageNumberAlign ?? DEFAULT_SETTINGS.pageNumberAlign ?? 'outer';
  const hasModifiedDefaults =
    settings.theme !== DEFAULT_SETTINGS.theme ||
    settings.pdfSmartDark !== DEFAULT_SETTINGS.pdfSmartDark ||
    settings.pdfSoftImages !== DEFAULT_SETTINGS.pdfSoftImages ||
    Boolean(settings.paperGrain) !== Boolean(DEFAULT_SETTINGS.paperGrain) ||
    Boolean(settings.readingRuler) !== Boolean(DEFAULT_SETTINGS.readingRuler) ||
    settings.fontFamily !== DEFAULT_SETTINGS.fontFamily ||
    settings.fontSize !== DEFAULT_SETTINGS.fontSize ||
    Math.abs(settings.lineHeight - DEFAULT_SETTINGS.lineHeight) > 0.001 ||
    settings.contentMaxWidth !== DEFAULT_SETTINGS.contentMaxWidth ||
    settings.writingMode !== DEFAULT_SETTINGS.writingMode ||
    settings.cefrThreshold !== DEFAULT_SETTINGS.cefrThreshold ||
    currentEbookMode !== DEFAULT_SETTINGS.ebookReadingMode ||
    currentArrowNav !== DEFAULT_SETTINGS.arrowNavMode ||
    Boolean(settings.upDownArrowNav) !== Boolean(DEFAULT_SETTINGS.upDownArrowNav) ||
    currentFlip !== DEFAULT_SETTINGS.pageFlipAnimation ||
    Boolean(settings.spreadCoverPage) !== Boolean(DEFAULT_SETTINGS.spreadCoverPage) ||
    Boolean(settings.pageTurnSound) !== Boolean(DEFAULT_SETTINGS.pageTurnSound) ||
    currentFooterMode !== DEFAULT_SETTINGS.pageFooterMode ||
    currentFooterAlign !== DEFAULT_SETTINGS.pageNumberAlign;

  const handleResetAllDefaults = () => {
    onChange({
      theme: DEFAULT_SETTINGS.theme,
      pdfSmartDark: DEFAULT_SETTINGS.pdfSmartDark,
      pdfSoftImages: DEFAULT_SETTINGS.pdfSoftImages,
      paperGrain: DEFAULT_SETTINGS.paperGrain,
      readingRuler: DEFAULT_SETTINGS.readingRuler,
      fontFamily: DEFAULT_SETTINGS.fontFamily,
      fontSize: DEFAULT_SETTINGS.fontSize,
      lineHeight: DEFAULT_SETTINGS.lineHeight,
      contentMaxWidth: DEFAULT_SETTINGS.contentMaxWidth,
      writingMode: DEFAULT_SETTINGS.writingMode,
      cefrThreshold: DEFAULT_SETTINGS.cefrThreshold,
      ebookReadingMode: DEFAULT_SETTINGS.ebookReadingMode,
      arrowNavMode: DEFAULT_SETTINGS.arrowNavMode,
      upDownArrowNav: DEFAULT_SETTINGS.upDownArrowNav,
      pageFlipAnimation: DEFAULT_SETTINGS.pageFlipAnimation,
      spreadCoverPage: DEFAULT_SETTINGS.spreadCoverPage,
      pageTurnSound: DEFAULT_SETTINGS.pageTurnSound,
      pageFooterMode: DEFAULT_SETTINGS.pageFooterMode,
      pageNumberAlign: DEFAULT_SETTINGS.pageNumberAlign,
    });
  };

  return (
    <div
      ref={ref}
      className="settings-popover"
      role="dialog"
      aria-label="Study and Look settings"
      style={{
        left: `${pos.left}px`,
        top: `${pos.top}px`,
        maxHeight: `${pos.maxHeight}px`,
        visibility: pos.ready ? 'visible' : 'hidden',
      }}
    >
      <div className="settings-popover-head">
        <span className="settings-popover-title">Study &amp; Look</span>
        <button
          type="button"
          className="popover-reset-all-btn"
          disabled={!hasModifiedDefaults}
          onClick={handleResetAllDefaults}
          title="Reset appearance, navigation, and typography to defaults (keeps AI & Voice settings)"
          data-varead-settings-reset-all="true"
        >
          <RotateCcw size={11} />
          Reset defaults
        </button>
      </div>

      <div
        className="segmented settings-popover-tabs"
        role="tablist"
        aria-label="Settings sections"
        style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={activeTab === t.id}
            className={`seg-btn ${activeTab === t.id ? 'active' : ''}`}
            onClick={() => setActiveTab(t.id)}
            data-varead-settings-tab={t.id}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeTab === 'look' && (
        <>
          <div className="popover-group">
            <div className="popover-label">Reading Theme</div>
            <div className="theme-pill-row" style={{ padding: 0 }}>
              {THEMES.map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`theme-mini-btn ${settings.theme === t ? 'active' : ''}`}
                  onClick={() => onChange({ theme: t })}
                >
                  <span className="theme-dot" style={{ background: THEME_META[t].page }} />
                  {THEME_META[t].label}
                </button>
              ))}
            </div>
          </div>

          <div className="popover-group">
            <div className="popover-label">Book Font</div>
            <div className="segmented">
              {FONTS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`seg-btn ${settings.fontFamily === f.id ? 'active' : ''}`}
                  onClick={() => onChange({ fontFamily: f.id })}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="popover-group">
            <div className="popover-label">
              <span>Font Size</span>
              <span className="slider-value-wrap">
                {settings.fontSize !== DEFAULT_SETTINGS.fontSize && (
                  <button
                    type="button"
                    className="slider-reset-btn"
                    onClick={() => onChange({ fontSize: DEFAULT_SETTINGS.fontSize })}
                    title={`Reset font size to ${DEFAULT_SETTINGS.fontSize}px`}
                    aria-label="Reset font size"
                    data-varead-reset-font-size="true"
                  >
                    <RotateCcw size={10} />
                  </button>
                )}
                <span>{settings.fontSize}px</span>
              </span>
            </div>
            <input
              className="varead-range"
              type="range"
              min={13}
              max={26}
              step={1}
              value={settings.fontSize}
              onChange={(e) => onChange({ fontSize: Number(e.target.value) })}
              data-varead-slider-font-size="true"
            />
          </div>

          <div className="popover-group">
            <div className="popover-label">
              <span>Line Height</span>
              <span className="slider-value-wrap">
                {Math.abs(settings.lineHeight - DEFAULT_SETTINGS.lineHeight) > 0.001 && (
                  <button
                    type="button"
                    className="slider-reset-btn"
                    onClick={() => onChange({ lineHeight: DEFAULT_SETTINGS.lineHeight })}
                    title={`Reset line height to ${DEFAULT_SETTINGS.lineHeight.toFixed(2)}`}
                    aria-label="Reset line height"
                    data-varead-reset-line-height="true"
                  >
                    <RotateCcw size={10} />
                  </button>
                )}
                <span>{settings.lineHeight.toFixed(2)}</span>
              </span>
            </div>
            <input
              className="varead-range"
              type="range"
              min={1.3}
              max={2.1}
              step={0.01}
              value={settings.lineHeight}
              onChange={(e) => onChange({ lineHeight: Number(e.target.value) })}
              data-varead-slider-line-height="true"
            />
          </div>

          <div className="popover-group">
            <div className="popover-label">
              <span>Line Width</span>
              <span className="slider-value-wrap">
                {settings.contentMaxWidth !== DEFAULT_SETTINGS.contentMaxWidth && (
                  <button
                    type="button"
                    className="slider-reset-btn"
                    onClick={() => onChange({ contentMaxWidth: DEFAULT_SETTINGS.contentMaxWidth })}
                    title={`Reset line width to ${DEFAULT_SETTINGS.contentMaxWidth}px`}
                    aria-label="Reset line width"
                    data-varead-reset-measure="true"
                  >
                    <RotateCcw size={10} />
                  </button>
                )}
                <span>{settings.contentMaxWidth}px</span>
              </span>
            </div>
            <input
              className="varead-range"
              type="range"
              min={540}
              max={1020}
              step={20}
              value={settings.contentMaxWidth}
              onChange={(e) => onChange({ contentMaxWidth: Number(e.target.value) })}
              data-varead-slider-measure="true"
            />
          </div>

          <div className="popover-group">
            <div className="popover-label">Page Footer</div>
            <div className="segmented" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
              {PAGE_FOOTER_MODE_ORDER.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={`seg-btn ${currentFooterMode === mode ? 'active' : ''}`}
                  onClick={() => onChange({ pageFooterMode: mode })}
                  data-varead-footer-mode={mode}
                  title={PAGE_FOOTER_MODE_META[mode].label}
                >
                  {PAGE_FOOTER_MODE_META[mode].shortLabel}
                </button>
              ))}
            </div>
            {currentFooterMode !== 'hidden' && (
              <div style={{ marginTop: 6 }}>
                <div className="popover-label" style={{ marginBottom: 4 }}>Page # Position</div>
                <div className="segmented" style={{ gridTemplateColumns: '1fr 1fr' }}>
                  <button
                    type="button"
                    className={`seg-btn ${currentFooterAlign === 'outer' ? 'active' : ''}`}
                    onClick={() => onChange({ pageNumberAlign: 'outer' })}
                    data-varead-footer-align="outer"
                  >
                    Outer Corners
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${currentFooterAlign === 'center' ? 'active' : ''}`}
                    onClick={() => onChange({ pageNumberAlign: 'center' })}
                    data-varead-footer-align="center"
                  >
                    Centered
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="popover-group">
            <div className="popover-label">Surface &amp; Glare</div>
            <label className="toggle-row">
              <span>Paper Texture</span>
              <input
                type="checkbox"
                checked={Boolean(settings.paperGrain)}
                onChange={(e) => onChange({ paperGrain: e.target.checked })}
              />
            </label>
            <label className="toggle-row">
              <span>
                Smart Dark Filter (PDF)
                {settings.theme === 'paper' && (
                  <span className="popover-inline-hint"> · Sepia/Dark</span>
                )}
              </span>
              <input
                type="checkbox"
                checked={settings.pdfSmartDark}
                onChange={(e) => onChange({ pdfSmartDark: e.target.checked })}
              />
            </label>
            <label className="toggle-row">
              <span>
                Low-Glare Soft Dimming
                <span className="popover-inline-hint"> · All formats</span>
              </span>
              <input
                type="checkbox"
                checked={settings.pdfSoftImages}
                onChange={(e) => onChange({ pdfSoftImages: e.target.checked })}
              />
            </label>
          </div>
        </>
      )}

      {activeTab === 'reading' && (
        <>
          <div className="popover-group">
            <div className="popover-label">Reading &amp; Navigation</div>
            <div className="segmented" style={{ gridTemplateColumns: '1fr 1fr' }}>
              <button
                type="button"
                className={`seg-btn ${(settings.ebookReadingMode ?? 'paginated') === 'paginated' ? 'active' : ''}`}
                onClick={() => onChange({ ebookReadingMode: 'paginated' })}
              >
                Book Pages
              </button>
              <button
                type="button"
                className={`seg-btn ${settings.ebookReadingMode === 'scroll' ? 'active' : ''}`}
                onClick={() => onChange({ ebookReadingMode: 'scroll' })}
              >
                Continuous Scroll
              </button>
            </div>
            <div className="segmented" style={{ gridTemplateColumns: '1fr 1fr', marginTop: 4 }}>
              <button
                type="button"
                className={`seg-btn ${(settings.arrowNavMode ?? 'page') === 'page' ? 'active' : ''}`}
                onClick={() => onChange({ arrowNavMode: 'page' })}
              >
                ←/→ By Page
              </button>
              <button
                type="button"
                className={`seg-btn ${settings.arrowNavMode === 'chapter' ? 'active' : ''}`}
                onClick={() => onChange({ arrowNavMode: 'chapter' })}
              >
                ←/→ By Chapter
              </button>
            </div>
            <label className="toggle-row" style={{ marginTop: 6 }}>
              <span>Also navigate with ↑ / ↓ arrows</span>
              <input
                type="checkbox"
                checked={Boolean(settings.upDownArrowNav)}
                onChange={(e) => onChange({ upDownArrowNav: e.target.checked })}
                data-varead-updown-toggle="true"
              />
            </label>
            <label className="toggle-row" style={{ marginTop: 4 }}>
              <span>Cover page alone in 2-page spread</span>
              <input
                type="checkbox"
                checked={Boolean(settings.spreadCoverPage)}
                onChange={(e) => onChange({ spreadCoverPage: e.target.checked })}
                data-varead-cover-spread-toggle="true"
              />
            </label>
            <div className="toggle-row" style={{ marginTop: 4 }}>
              <label
                htmlFor="varead-turn-sound-checkbox"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  cursor: 'pointer',
                  flex: '1 1 auto',
                  minWidth: 0,
                }}
              >
                <span>Page-turn sound</span>
              </label>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                <button
                  type="button"
                  className="popover-reset-all-btn"
                  onClick={() => playPageTurnSound()}
                  title="Preview page-turn sound"
                  aria-label="Test page-turn sound"
                  data-varead-test-turn-sound="true"
                >
                  <Volume2 size={11} />
                  Test
                </button>
                <input
                  id="varead-turn-sound-checkbox"
                  type="checkbox"
                  aria-label="Page-turn sound"
                  checked={Boolean(settings.pageTurnSound)}
                  onChange={(e) => {
                    const enabled = e.target.checked;
                    onChange({ pageTurnSound: enabled });
                    if (enabled) playPageTurnSound();
                  }}
                  data-varead-turn-sound-toggle="true"
                />
              </div>
            </div>
          </div>

          <div className="popover-group">
            <div className="popover-label">Page Turn Animation</div>
            <div className="segmented" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
              {FLIP_ANIMATIONS.map((anim) => (
                <button
                  key={anim.id}
                  type="button"
                  className={`seg-btn ${currentFlip === anim.id ? 'active' : ''}`}
                  onClick={() => onChange({ pageFlipAnimation: anim.id })}
                  data-varead-flip-anim={anim.id}
                >
                  {anim.label}
                </button>
              ))}
            </div>
            <span style={{ fontSize: 10, color: 'var(--fg-muted)', marginTop: 2 }}>
              Shift+← / Shift+→ always jumps chapters. RTL &amp; Vertical flip arrow direction automatically.
              {settings.ebookReadingMode === 'scroll'
                ? ' 3D Flip activates in Book Page or 2-Page Spread view.'
                : ''}
            </span>
          </div>

          <div className="popover-group">
            <div className="popover-label">Reading Direction</div>
            <div className="segmented">
              {WRITING_MODES.map((wm) => (
                <button
                  key={wm.id}
                  type="button"
                  className={`seg-btn ${settings.writingMode === wm.id ? 'active' : ''}`}
                  onClick={() => onChange({ writingMode: wm.id })}
                >
                  {wm.label}
                </button>
              ))}
            </div>
          </div>

          <div className="popover-group">
            <div className="popover-label">Reading Comfort</div>
            <label className="toggle-row">
              <span>Reading Ruler</span>
              <input
                type="checkbox"
                checked={Boolean(settings.readingRuler)}
                onChange={(e) => onChange({ readingRuler: e.target.checked })}
              />
            </label>
          </div>
        </>
      )}

      {activeTab === 'study' && (
        <>
          <div className="popover-group">
            <div className="popover-label">Vocabulary Highlighting (CEFR)</div>
            <div className="segmented" style={{ gridTemplateColumns: 'repeat(5, 1fr)' }}>
              {CEFR_LEVELS.map((lvl) => (
                <button
                  key={lvl.id}
                  type="button"
                  className={`seg-btn ${settings.cefrThreshold === lvl.id ? 'active' : ''}`}
                  onClick={() => onChange({ cefrThreshold: lvl.id })}
                >
                  {lvl.label}
                </button>
              ))}
            </div>
            <span style={{ fontSize: 10.5, color: 'var(--fg-muted)' }}>
              Shades challenging words inside books. Click any highlighted word for definitions and notes.
            </span>
          </div>

          <div className="popover-group">
            <div className="popover-label">Read Aloud &amp; Voices</div>
            <button
              type="button"
              className="library-card"
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: '8px 10px' }}
              onClick={() => {
                onClose();
                onOpenVoiceSettings();
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600 }}>
                <Volume2 size={13} style={{ color: 'var(--accent)' }} />
                {getTtsEngineSpec(resolveActiveTtsEngine(settings.ttsConfig)).label}
              </span>
              <span style={{ fontSize: 10.5, color: 'var(--fg-muted)' }}>Configure</span>
            </button>
          </div>

          <div className="popover-group">
            <div className="popover-label">AI Study Provider</div>
            <button
              type="button"
              className="library-card"
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: '8px 10px' }}
              onClick={() => {
                onClose();
                onOpenAiSettings();
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600 }}>
                <Sparkles size={13} style={{ color: 'var(--accent)' }} />
                {AI_PRESETS[settings.aiConfig.providerPreset].label}
              </span>
              <span style={{ fontSize: 10.5, color: 'var(--fg-muted)' }}>Configure</span>
            </button>
          </div>
        </>
      )}

      <div className="popover-update-row">
        <span>
          {updateResult?.status === 'update-available' ? (
            <a
              className="popover-update-link"
              href={updateResult.releaseUrl}
              target="_blank"
              rel="noreferrer"
            >
              v{updateResult.latestVersion} available ↗
            </a>
          ) : updateResult?.status === 'up-to-date' ? (
            `Varead v${CURRENT_APP_VERSION} · Up to date`
          ) : updateResult?.status === 'error' ? (
            updateResult.message
          ) : (
            `Varead v${CURRENT_APP_VERSION}`
          )}
        </span>
        <button
          type="button"
          className="popover-update-btn"
          disabled={checkingUpdate}
          data-varead-check-updates="true"
          onClick={() => {
            setCheckingUpdate(true);
            void checkForVareadUpdate().then((res) => {
              setUpdateResult(res);
              setCheckingUpdate(false);
            });
          }}
        >
          {checkingUpdate ? 'Checking…' : 'Check for updates'}
        </button>
      </div>
    </div>
  );
};
