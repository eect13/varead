use crate::error::AppError;
use crate::state::{PersistedState, read_state, write_state_atomic};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use tauri::Manager;

/// Safety cap (250 MB) to prevent unbounded memory spikes in the WebView bridge.
const MAX_DOCUMENT_BYTES: u64 = 250 * 1024 * 1024;
const KEYRING_SERVICE: &str = "app.varead.reader";
const KEYRING_AI_ACCOUNT: &str = "ai-api-key";
const KEYRING_TTS_ACCOUNT: &str = "tts-api-key";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DocumentFormat {
    Pdf,
    Epub,
    Mobi,
    Azw3,
    Fb2,
    Docx,
    Rtf,
    Html,
    Xps,
    Cbz,
    Cbt,
    Md,
    Txt,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentMeta {
    pub title: String,
    pub file_name: String,
    pub extension: String,
    pub format: DocumentFormat,
    pub size_bytes: u64,
    pub canonical_path: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileCheckResult {
    pub path: String,
    pub exists: bool,
}

pub fn detect_format(path: &Path) -> Option<DocumentFormat> {
    let lower_name = path.file_name()?.to_str()?.to_ascii_lowercase();
    if lower_name.ends_with(".fb2.zip") {
        return Some(DocumentFormat::Fb2);
    }

    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    match ext.as_str() {
        "pdf" => Some(DocumentFormat::Pdf),
        "epub" => Some(DocumentFormat::Epub),
        "mobi" | "prc" | "azw" => Some(DocumentFormat::Mobi),
        "azw3" | "kf8" => Some(DocumentFormat::Azw3),
        "fb2" => Some(DocumentFormat::Fb2),
        "docx" => Some(DocumentFormat::Docx),
        "rtf" => Some(DocumentFormat::Rtf),
        "html" | "htm" | "xhtml" => Some(DocumentFormat::Html),
        "xps" | "oxps" => Some(DocumentFormat::Xps),
        "cbz" | "cbr" => Some(DocumentFormat::Cbz),
        "cbt" => Some(DocumentFormat::Cbt),
        "md" | "markdown" => Some(DocumentFormat::Md),
        "txt" | "text" | "log" => Some(DocumentFormat::Txt),
        _ => None,
    }
}

/// Filters CLI arguments to retain only existing supported e-book/document file paths.
pub fn collect_valid_launch_paths<I, S>(args: I) -> Vec<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    args.into_iter()
        .filter_map(|raw| {
            let trimmed = raw.as_ref().trim();
            if trimmed.is_empty() || trimmed.starts_with('-') {
                return None;
            }
            let path = Path::new(trimmed);
            if path.is_file() && detect_format(path).is_some() {
                let canon = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
                Some(canon.to_string_lossy().to_string())
            } else {
                None
            }
        })
        .collect()
}

fn validate_document_path(raw_path: &str) -> Result<(&Path, DocumentFormat, u64), AppError> {
    let path = Path::new(raw_path);
    if raw_path.trim().is_empty() || !path.exists() || !path.is_file() {
        return Err(AppError::PathInvalid(raw_path.to_string()));
    }

    let format = detect_format(path).ok_or_else(|| {
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("(none)")
            .to_string();
        AppError::UnsupportedFormat(ext)
    })?;

    let metadata = fs::metadata(path)?;
    let size_bytes = metadata.len();
    if size_bytes > MAX_DOCUMENT_BYTES {
        return Err(AppError::FileTooLarge(size_bytes));
    }

    Ok((path, format, size_bytes))
}

pub fn read_document_meta_from_path(raw_path: &str) -> Result<DocumentMeta, AppError> {
    let (path, format, size_bytes) = validate_document_path(raw_path)?;
    let canonical = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("document")
        .to_string();
    let lower_name = file_name.to_ascii_lowercase();
    let title = if lower_name.ends_with(".fb2.zip") {
        file_name[..file_name.len() - 8].to_string()
    } else {
        path.file_stem()
            .and_then(|n| n.to_str())
            .unwrap_or(&file_name)
            .to_string()
    };
    let extension = if lower_name.ends_with(".fb2.zip") {
        "fb2.zip".to_string()
    } else {
        path.extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase()
    };

    Ok(DocumentMeta {
        title,
        file_name,
        extension,
        format,
        size_bytes,
        canonical_path: canonical.to_string_lossy().to_string(),
    })
}

pub fn read_document_raw_bytes(raw_path: &str) -> Result<Vec<u8>, AppError> {
    let (path, _, _) = validate_document_path(raw_path)?;
    Ok(fs::read(path)?)
}

#[tauri::command]
pub fn read_document_meta(path: String) -> Result<DocumentMeta, AppError> {
    read_document_meta_from_path(&path)
}

#[tauri::command]
pub fn read_document_binary(path: String) -> Result<tauri::ipc::Response, AppError> {
    let bytes = read_document_raw_bytes(&path)?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub fn load_app_state(app: tauri::AppHandle) -> Result<PersistedState, AppError> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|_| AppError::StateDirUnavailable)?;
    read_state(&data_dir)
}

#[tauri::command]
pub fn save_app_state(app: tauri::AppHandle, state: PersistedState) -> Result<(), AppError> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|_| AppError::StateDirUnavailable)?;
    write_state_atomic(&data_dir, &state)
}

#[tauri::command]
pub fn check_files_exist(paths: Vec<String>) -> Vec<FileCheckResult> {
    paths
        .into_iter()
        .map(|path| {
            let exists = Path::new(&path).is_file();
            FileCheckResult { path, exists }
        })
        .collect()
}

#[tauri::command]
pub fn get_launch_files() -> Vec<String> {
    collect_valid_launch_paths(std::env::args().skip(1))
}

#[tauri::command]
pub fn save_ai_api_key(key: String) -> Result<(), AppError> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_AI_ACCOUNT)
        .map_err(|e| AppError::Keyring(e.to_string()))?;
    if key.trim().is_empty() {
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(AppError::Keyring(e.to_string())),
        }
    } else {
        entry
            .set_password(key.trim())
            .map_err(|e| AppError::Keyring(e.to_string()))
    }
}

#[tauri::command]
pub fn load_ai_api_key() -> Result<Option<String>, AppError> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_AI_ACCOUNT)
        .map_err(|e| AppError::Keyring(e.to_string()))?;
    match entry.get_password() {
        Ok(pw) => Ok(Some(pw)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(AppError::Keyring(e.to_string())),
    }
}

#[tauri::command]
pub fn delete_ai_api_key() -> Result<(), AppError> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_AI_ACCOUNT)
        .map_err(|e| AppError::Keyring(e.to_string()))?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(AppError::Keyring(e.to_string())),
    }
}

#[tauri::command]
pub fn save_tts_api_key(key: String) -> Result<(), AppError> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_TTS_ACCOUNT)
        .map_err(|e| AppError::Keyring(e.to_string()))?;
    if key.trim().is_empty() {
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(AppError::Keyring(e.to_string())),
        }
    } else {
        entry
            .set_password(key.trim())
            .map_err(|e| AppError::Keyring(e.to_string()))
    }
}

#[tauri::command]
pub fn load_tts_api_key() -> Result<Option<String>, AppError> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_TTS_ACCOUNT)
        .map_err(|e| AppError::Keyring(e.to_string()))?;
    match entry.get_password() {
        Ok(pw) => Ok(Some(pw)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(AppError::Keyring(e.to_string())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_all_supported_ebook_formats_case_insensitively() {
        assert_eq!(detect_format(Path::new("book.PDF")), Some(DocumentFormat::Pdf));
        assert_eq!(detect_format(Path::new("novel.epub")), Some(DocumentFormat::Epub));
        assert_eq!(detect_format(Path::new("classic.mobi")), Some(DocumentFormat::Mobi));
        assert_eq!(detect_format(Path::new("palm.prc")), Some(DocumentFormat::Mobi));
        assert_eq!(detect_format(Path::new("old.azw")), Some(DocumentFormat::Mobi));
        assert_eq!(detect_format(Path::new("kindle.AZW3")), Some(DocumentFormat::Azw3));
        assert_eq!(detect_format(Path::new("modern.kf8")), Some(DocumentFormat::Azw3));
        assert_eq!(detect_format(Path::new("fiction.fb2")), Some(DocumentFormat::Fb2));
        assert_eq!(detect_format(Path::new("archive.fb2.zip")), Some(DocumentFormat::Fb2));
        assert_eq!(detect_format(Path::new("paper.docx")), Some(DocumentFormat::Docx));
        assert_eq!(detect_format(Path::new("draft.RTF")), Some(DocumentFormat::Rtf));
        assert_eq!(detect_format(Path::new("chapter.xhtml")), Some(DocumentFormat::Html));
        assert_eq!(detect_format(Path::new("spec.oxps")), Some(DocumentFormat::Xps));
        assert_eq!(detect_format(Path::new("issue01.CBZ")), Some(DocumentFormat::Cbz));
        assert_eq!(detect_format(Path::new("issue02.cbt")), Some(DocumentFormat::Cbt));
        assert_eq!(detect_format(Path::new("notes.markdown")), Some(DocumentFormat::Md));
        assert_eq!(detect_format(Path::new("readme.txt")), Some(DocumentFormat::Txt));
        assert_eq!(detect_format(Path::new("archive.exe")), None);
        assert_eq!(detect_format(Path::new("no_extension")), None);
    }

    #[test]
    fn filters_launch_paths_correctly() {
        let temp = tempfile::tempdir().expect("tempdir");
        let valid_epub = temp.path().join("book.epub");
        let bad_exe = temp.path().join("tool.exe");
        fs::write(&valid_epub, b"epub").expect("write epub");
        fs::write(&bad_exe, b"mz").expect("write exe");

        let args = vec![
            "--minimized".to_string(),
            valid_epub.to_string_lossy().to_string(),
            bad_exe.to_string_lossy().to_string(),
            temp.path().join("missing.pdf").to_string_lossy().to_string(),
        ];

        let collected = collect_valid_launch_paths(args);
        assert_eq!(collected.len(), 1);
        assert!(collected[0].ends_with("book.epub"));
    }

    #[test]
    fn rejects_missing_and_unsupported_files() {
        let missing = read_document_meta_from_path("definitely_missing_varead_file.pdf");
        assert!(matches!(missing, Err(AppError::PathInvalid(_))));

        let temp = tempfile::tempdir().expect("tempdir");
        let bad = temp.path().join("payload.bin");
        fs::write(&bad, b"hello").expect("write");
        let result = read_document_meta_from_path(&bad.to_string_lossy());
        assert!(matches!(result, Err(AppError::UnsupportedFormat(_))));
    }

    #[test]
    fn reads_valid_markdown_document_meta_and_raw_bytes() {
        let temp = tempfile::tempdir().expect("tempdir");
        let md_path = temp.path().join("sample.md");
        fs::write(&md_path, b"# Varead\nCalm reading.").expect("write");

        let meta = read_document_meta_from_path(&md_path.to_string_lossy()).expect("read meta");
        assert_eq!(meta.format, DocumentFormat::Md);
        assert_eq!(meta.title, "sample");
        assert_eq!(meta.file_name, "sample.md");
        assert_eq!(meta.size_bytes, 22);
        let bytes = read_document_raw_bytes(&md_path.to_string_lossy()).expect("read raw bytes");
        assert_eq!(bytes, b"# Varead\nCalm reading.");
    }
}
