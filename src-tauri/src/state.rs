use crate::error::AppError;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::Path;

pub const STATE_FILE_NAME: &str = "varead-state.json";
pub const WINDOW_STATE_FILE_NAME: &str = "varead-window.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiProviderConfig {
    #[serde(default = "default_ai_preset")]
    pub provider_preset: String,
    #[serde(default = "default_ai_url")]
    pub base_url: String,
    /// Never written to disk — stored securely in the OS Keychain instead.
    #[allow(dead_code)]
    #[serde(skip_serializing, default)]
    pub api_key: String,
    #[serde(default = "default_ai_model")]
    pub model: String,
}

fn default_ai_preset() -> String {
    "offline".to_string()
}
fn default_ai_url() -> String {
    "http://localhost:11434/v1".to_string()
}
fn default_ai_model() -> String {
    "llama3.2".to_string()
}

impl Default for AiProviderConfig {
    fn default() -> Self {
        Self {
            provider_preset: default_ai_preset(),
            base_url: default_ai_url(),
            api_key: String::new(),
            model: default_ai_model(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TtsEngineProfile {
    #[serde(default)]
    pub runtime: Option<String>,
    #[serde(default)]
    pub endpoint_url: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub voice: Option<String>,
    /// Never written to disk — stored securely in the OS Keychain instead.
    #[allow(dead_code)]
    #[serde(skip_serializing, default)]
    pub api_key: String,
    #[serde(default)]
    pub rate: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsConfig {
    #[serde(default = "default_tts_mode")]
    pub mode: String,
    #[serde(default)]
    pub engine: Option<String>,
    #[serde(default)]
    pub runtime: Option<String>,
    #[serde(default = "default_tts_endpoint")]
    pub endpoint_url: String,
    #[serde(default = "default_tts_model")]
    pub model: String,
    #[serde(default = "default_tts_voice")]
    pub voice: String,
    /// Never written to disk — stored securely in the OS Keychain instead.
    #[allow(dead_code)]
    #[serde(skip_serializing, default)]
    pub api_key: String,
    #[serde(default)]
    pub rate: Option<f64>,
    #[serde(default)]
    pub pitch: Option<f64>,
    #[serde(default)]
    pub volume: Option<f64>,
    #[serde(default)]
    pub sentence_pause_ms: Option<u32>,
    #[serde(default)]
    pub highlight_in_page: Option<bool>,
    #[serde(default)]
    pub auto_advance: Option<bool>,
    #[serde(default)]
    pub sleep_timer_minutes: Option<i32>,
    #[serde(default)]
    pub voice_profiles: HashMap<String, TtsEngineProfile>,
}

fn default_tts_mode() -> String {
    "browser".to_string()
}
fn default_tts_endpoint() -> String {
    "http://localhost:8880/v1/audio/speech".to_string()
}
fn default_tts_model() -> String {
    "kokoro".to_string()
}
fn default_tts_voice() -> String {
    "af_heart".to_string()
}

impl Default for TtsConfig {
    fn default() -> Self {
        Self {
            mode: default_tts_mode(),
            engine: Some("system".to_string()),
            runtime: None,
            endpoint_url: default_tts_endpoint(),
            model: default_tts_model(),
            voice: default_tts_voice(),
            api_key: String::new(),
            rate: Some(1.0),
            pitch: Some(1.0),
            volume: Some(1.0),
            sentence_pause_ms: Some(180),
            highlight_in_page: Some(true),
            auto_advance: Some(true),
            sleep_timer_minutes: Some(0),
            voice_profiles: HashMap::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReaderSettings {
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_true")]
    pub pdf_smart_dark: bool,
    #[serde(default = "default_true")]
    pub pdf_soft_images: bool,
    #[serde(default)]
    pub paper_grain: Option<bool>,
    #[serde(default)]
    pub reading_ruler: Option<bool>,
    #[serde(default = "default_font_family")]
    pub font_family: String,
    #[serde(default = "default_font_size")]
    pub font_size: f64,
    #[serde(default = "default_line_height")]
    pub line_height: f64,
    #[serde(default = "default_measure")]
    pub content_max_width: f64,
    #[serde(default = "default_writing_mode")]
    pub writing_mode: String,
    #[serde(default = "default_cefr")]
    pub cefr_threshold: String,
    #[serde(default)]
    pub ebook_reading_mode: Option<String>,
    #[serde(default)]
    pub arrow_nav_mode: Option<String>,
    #[serde(default)]
    pub up_down_arrow_nav: Option<bool>,
    #[serde(default)]
    pub page_flip_animation: Option<String>,
    #[serde(default)]
    pub spread_cover_page: Option<bool>,
    #[serde(default)]
    pub page_turn_sound: Option<bool>,
    #[serde(default = "default_page_footer_mode")]
    pub page_footer_mode: Option<String>,
    #[serde(default = "default_page_number_align")]
    pub page_number_align: Option<String>,
    #[serde(default)]
    pub ai_config: AiProviderConfig,
    #[serde(default)]
    pub tts_config: TtsConfig,
    /// Preserves any unknown future frontend settings so upgrades never silently wipe them.
    #[serde(flatten)]
    pub extra: HashMap<String, serde_json::Value>,
}

fn default_page_footer_mode() -> Option<String> {
    Some("classic".to_string())
}
fn default_page_number_align() -> Option<String> {
    Some("outer".to_string())
}

fn default_theme() -> String {
    "paper".to_string()
}
fn default_true() -> bool {
    true
}
fn default_font_family() -> String {
    "serif".to_string()
}
fn default_font_size() -> f64 {
    17.0
}
fn default_line_height() -> f64 {
    1.68
}
fn default_measure() -> f64 {
    720.0
}
fn default_writing_mode() -> String {
    "horizontal-ltr".to_string()
}
fn default_cefr() -> String {
    "off".to_string()
}

impl Default for ReaderSettings {
    fn default() -> Self {
        Self {
            theme: default_theme(),
            pdf_smart_dark: true,
            pdf_soft_images: true,
            paper_grain: Some(false),
            reading_ruler: Some(false),
            font_family: default_font_family(),
            font_size: default_font_size(),
            line_height: default_line_height(),
            content_max_width: default_measure(),
            writing_mode: default_writing_mode(),
            cefr_threshold: default_cefr(),
            ebook_reading_mode: Some("paginated".to_string()),
            arrow_nav_mode: Some("page".to_string()),
            up_down_arrow_nav: Some(false),
            page_flip_animation: Some("flip".to_string()),
            spread_cover_page: Some(false),
            page_turn_sound: Some(false),
            page_footer_mode: default_page_footer_mode(),
            page_number_align: default_page_number_align(),
            ai_config: AiProviderConfig::default(),
            tts_config: TtsConfig::default(),
            extra: HashMap::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HighlightRect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentDocumentRecord {
    pub id: String,
    pub title: String,
    pub author: Option<String>,
    pub file_name: String,
    pub format: String,
    pub path: Option<String>,
    pub is_sample: bool,
    pub last_page: u32,
    pub total_pages: u32,
    #[serde(default)]
    pub last_book_page: Option<u32>,
    #[serde(default)]
    pub total_book_pages: Option<u32>,
    pub last_opened_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookmarkRecord {
    pub id: String,
    pub doc_id: String,
    pub doc_title: String,
    pub page: u32,
    #[serde(default)]
    pub book_page: Option<u32>,
    #[serde(default)]
    pub scroll_ratio: Option<f64>,
    pub label: String,
    pub created_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnnotationRecord {
    pub id: String,
    pub doc_id: String,
    pub doc_title: String,
    pub page: u32,
    pub quote: String,
    pub note: String,
    pub color: String,
    #[serde(default)]
    pub rects: Vec<HighlightRect>,
    pub created_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VocabRecord {
    pub id: String,
    pub word: String,
    pub lemma: String,
    pub cefr: String,
    pub pos: String,
    pub ipa: String,
    pub definition: String,
    pub context_sentence: String,
    pub doc_id: String,
    pub doc_title: String,
    pub page: u32,
    pub created_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentViewPrefs {
    pub layout: String,
    pub zoom: f64,
    pub fit_mode: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionTabRecord {
    pub path: String,
    #[serde(default)]
    pub pane_id: Option<String>,
    pub page: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenSessionState {
    pub desk_mode: u8,
    pub split_direction: String,
    pub split_ratio: f64,
    pub focused_pane: String,
    #[serde(default)]
    pub tabs: Vec<SessionTabRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WindowGeometry {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    #[serde(default)]
    pub maximized: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PersistedState {
    #[serde(default)]
    pub settings: ReaderSettings,
    #[serde(default)]
    pub recents: Vec<RecentDocumentRecord>,
    #[serde(default)]
    pub bookmarks: Vec<BookmarkRecord>,
    #[serde(default)]
    pub annotations: Vec<AnnotationRecord>,
    #[serde(default)]
    pub vocabulary: Vec<VocabRecord>,
    #[serde(default)]
    pub positions: HashMap<String, u32>,
    #[serde(default)]
    pub scroll_offsets: HashMap<String, f64>,
    #[serde(default)]
    pub doc_view_prefs: HashMap<String, DocumentViewPrefs>,
    #[serde(default)]
    pub session: Option<OpenSessionState>,
    /// Preserves any unknown future top-level state fields.
    #[serde(flatten)]
    pub extra: HashMap<String, serde_json::Value>,
}

/// Safely writes bytes with `.tmp` sync + `.bak` swap + rollback on rename error
/// so a crash or power loss on Windows can never wipe the user's library/annotations.
fn write_bytes_safely(dir: &Path, file_name: &str, bytes: &[u8]) -> Result<(), AppError> {
    fs::create_dir_all(dir)?;
    let target = dir.join(file_name);
    let tmp = dir.join(format!("{file_name}.tmp"));
    let bak = dir.join(format!("{file_name}.bak"));

    {
        let mut file = fs::File::create(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
    }

    let moved_existing_to_bak = if target.exists() {
        if bak.exists() {
            let _ = fs::remove_file(&bak);
        }
        fs::rename(&target, &bak).is_ok()
    } else {
        false
    };

    if let Err(err) = fs::rename(&tmp, &target) {
        if moved_existing_to_bak && bak.exists() {
            let _ = fs::rename(&bak, &target);
        }
        let _ = fs::remove_file(&tmp);
        return Err(err.into());
    }

    if bak.exists() {
        let _ = fs::remove_file(&bak);
    }
    Ok(())
}

/// Writes JSON state atomically using `.tmp` -> `.bak` -> target replacement.
pub fn write_state_atomic(dir: &Path, state: &PersistedState) -> Result<(), AppError> {
    let json = serde_json::to_vec_pretty(state)?;
    write_bytes_safely(dir, STATE_FILE_NAME, &json)
}

pub fn read_state(dir: &Path) -> Result<PersistedState, AppError> {
    let target = dir.join(STATE_FILE_NAME);
    let bak = dir.join(format!("{STATE_FILE_NAME}.bak"));
    let source = if target.exists() {
        target
    } else if bak.exists() {
        bak
    } else {
        return Ok(PersistedState::default());
    };
    let bytes = fs::read(&source)?;
    let parsed: PersistedState = serde_json::from_slice(&bytes)?;
    Ok(parsed)
}

pub fn write_window_geometry_atomic(dir: &Path, geom: &WindowGeometry) -> Result<(), AppError> {
    let json = serde_json::to_vec_pretty(geom)?;
    write_bytes_safely(dir, WINDOW_STATE_FILE_NAME, &json)
}

pub fn read_window_geometry(dir: &Path) -> Option<WindowGeometry> {
    let target = dir.join(WINDOW_STATE_FILE_NAME);
    let bytes = fs::read(target).ok()?;
    serde_json::from_slice(&bytes).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn atomic_state_roundtrip_and_never_persists_api_key() {
        let temp = tempfile::tempdir().expect("create tempdir");
        let mut state = PersistedState::default();
        state.settings.theme = "slate".to_string();
        state.settings.writing_mode = "vertical-rl".to_string();
        state.settings.cefr_threshold = "C1".to_string();
        state.settings.ai_config.api_key = "sk-super-secret-never-save".to_string();
        state.settings.paper_grain = Some(true);
        state.settings.reading_ruler = Some(true);
        state.settings.ebook_reading_mode = Some("paginated".to_string());
        state.settings.arrow_nav_mode = Some("page".to_string());
        state.settings.spread_cover_page = Some(true);
        state.settings.page_turn_sound = Some(true);
        state.settings.page_footer_mode = Some("page-only".to_string());
        state.settings.page_number_align = Some("center".to_string());
        state.settings.extra.insert(
            "futureToggle".to_string(),
            serde_json::json!(true),
        );
        state.session = Some(OpenSessionState {
            desk_mode: 2,
            split_direction: "horizontal".to_string(),
            split_ratio: 0.45,
            focused_pane: "pane-2".to_string(),
            tabs: vec![SessionTabRecord {
                path: "C:\\Books\\novel.epub".to_string(),
                pane_id: Some("pane-1".to_string()),
                page: 12,
            }],
        });
        state.doc_view_prefs.insert(
            "doc-1".to_string(),
            DocumentViewPrefs {
                layout: "spread".to_string(),
                zoom: 1.25,
                fit_mode: "custom".to_string(),
            },
        );
        state.settings.tts_config.mode = "local-neural".to_string();
        state.settings.tts_config.engine = Some("kokoro".to_string());
        state.settings.tts_config.runtime = Some("builtin".to_string());
        state.settings.tts_config.api_key = "sk-tts-never-save".to_string();
        state.settings.tts_config.rate = Some(1.15);
        state.settings.tts_config.pitch = Some(0.95);
        state.settings.tts_config.volume = Some(0.85);
        state.settings.tts_config.sentence_pause_ms = Some(250);
        state.settings.tts_config.highlight_in_page = Some(true);
        state.settings.tts_config.auto_advance = Some(false);
        state.settings.tts_config.sleep_timer_minutes = Some(30);
        state.settings.tts_config.voice_profiles.insert(
            "openai".to_string(),
            TtsEngineProfile {
                runtime: Some("server".to_string()),
                endpoint_url: Some("https://api.openai.com/v1/audio/speech".to_string()),
                model: Some("tts-1".to_string()),
                voice: Some("alloy".to_string()),
                api_key: "sk-profile-never-save".to_string(),
                rate: Some(1.1),
            },
        );
        state.bookmarks.push(BookmarkRecord {
            id: "bm-1".into(),
            doc_id: "doc-1".into(),
            doc_title: "Book".into(),
            page: 3,
            book_page: Some(27),
            scroll_ratio: Some(0.42),
            label: "Page 27".into(),
            created_at: 1_700_000_000,
        });
        state.positions.insert("doc-1".to_string(), 3);
        state.scroll_offsets.insert("doc-1:3".to_string(), 0.42);
        state.annotations.push(AnnotationRecord {
            id: "a-1".into(),
            doc_id: "doc-1".into(),
            doc_title: "Book".into(),
            page: 3,
            quote: "Highlight me".into(),
            note: "Important".into(),
            color: "amber".into(),
            rects: vec![HighlightRect { x: 0.1, y: 0.2, w: 0.5, h: 0.03 }],
            created_at: 1_700_000_000,
        });

        write_state_atomic(temp.path(), &state).expect("write state");
        let raw_json = fs::read_to_string(temp.path().join(STATE_FILE_NAME)).expect("read raw");
        assert!(!raw_json.contains("sk-super-secret-never-save"), "AI API key leaked into JSON state!");
        assert!(!raw_json.contains("sk-tts-never-save"), "TTS API key leaked into JSON state!");
        assert!(!raw_json.contains("sk-profile-never-save"), "TTS profile API key leaked into JSON state!");
        assert!(!raw_json.contains("apiKey"), "apiKey field must not be serialized!");

        let loaded = read_state(temp.path()).expect("read state");
        assert_eq!(loaded.settings.theme, "slate");
        assert_eq!(loaded.settings.paper_grain, Some(true));
        assert_eq!(loaded.settings.reading_ruler, Some(true));
        assert_eq!(loaded.settings.ebook_reading_mode.as_deref(), Some("paginated"));
        assert_eq!(loaded.settings.arrow_nav_mode.as_deref(), Some("page"));
        assert_eq!(loaded.settings.spread_cover_page, Some(true));
        assert_eq!(loaded.settings.page_turn_sound, Some(true));
        assert_eq!(loaded.settings.page_footer_mode.as_deref(), Some("page-only"));
        assert_eq!(loaded.settings.page_number_align.as_deref(), Some("center"));
        assert_eq!(
            loaded.settings.extra.get("futureToggle"),
            Some(&serde_json::json!(true))
        );
        let sess = loaded.session.expect("session roundtrip");
        assert_eq!(sess.desk_mode, 2);
        assert_eq!(sess.focused_pane, "pane-2");
        assert_eq!(sess.tabs.len(), 1);
        assert_eq!(sess.tabs[0].page, 12);
        assert_eq!(loaded.doc_view_prefs["doc-1"].layout, "spread");
        assert_eq!(loaded.doc_view_prefs["doc-1"].zoom, 1.25);
        assert_eq!(loaded.doc_view_prefs["doc-1"].fit_mode, "custom");
        assert_eq!(loaded.settings.tts_config.mode, "local-neural");
        assert_eq!(loaded.settings.tts_config.engine.as_deref(), Some("kokoro"));
        assert_eq!(loaded.settings.tts_config.rate, Some(1.15));
        assert_eq!(loaded.settings.tts_config.sleep_timer_minutes, Some(30));
        assert_eq!(loaded.settings.tts_config.api_key, "");
        assert_eq!(loaded.settings.tts_config.voice_profiles["openai"].api_key, "");
        assert_eq!(loaded.settings.ai_config.api_key, "");
        assert_eq!(loaded.bookmarks[0].book_page, Some(27));
        assert_eq!(loaded.bookmarks[0].scroll_ratio, Some(0.42));
        assert_eq!(loaded.positions.get("doc-1"), Some(&3));
        assert_eq!(loaded.scroll_offsets.get("doc-1:3"), Some(&0.42));
        assert_eq!(loaded.annotations.len(), 1);
        assert_eq!(loaded.annotations[0].rects.len(), 1);
    }

    #[test]
    fn missing_state_returns_default() {
        let temp = tempfile::tempdir().expect("create tempdir");
        let loaded = read_state(temp.path()).expect("default state");
        assert_eq!(loaded.settings.theme, "paper");
        assert_eq!(loaded.settings.cefr_threshold, "off");
        assert_eq!(loaded.settings.tts_config.mode, "browser");
        assert!(loaded.bookmarks.is_empty());
        assert!(loaded.scroll_offsets.is_empty());
        assert_eq!(loaded.settings.page_footer_mode.as_deref(), Some("classic"));
        assert_eq!(loaded.settings.page_number_align.as_deref(), Some("outer"));
    }

    #[test]
    fn recovers_state_from_backup_and_roundtrips_window_geometry() {
        let temp = tempfile::tempdir().expect("create tempdir");
        let mut state = PersistedState::default();
        state.settings.theme = "sepia".to_string();
        let raw = serde_json::to_vec_pretty(&state).expect("serialize");
        fs::write(temp.path().join(format!("{STATE_FILE_NAME}.bak")), raw).expect("write bak");

        let recovered = read_state(temp.path()).expect("recover from bak");
        assert_eq!(recovered.settings.theme, "sepia");

        let geom = WindowGeometry {
            x: 120,
            y: 80,
            width: 1440,
            height: 900,
            maximized: true,
        };
        write_window_geometry_atomic(temp.path(), &geom).expect("write geom");
        assert_eq!(read_window_geometry(temp.path()), Some(geom));
    }
}
