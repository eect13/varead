use serde::{Serialize, Serializer, ser::SerializeStruct};

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),

    #[error("Unsupported document format: {0}")]
    UnsupportedFormat(String),

    #[error("File exceeds the 250 MB safety limit ({0} bytes)")]
    FileTooLarge(u64),

    #[error("Invalid or missing file path: {0}")]
    PathInvalid(String),

    #[error("Serialization error: {0}")]
    Serialization(#[from] serde_json::Error),

    #[error("Could not resolve application data directory")]
    StateDirUnavailable,

    #[error("OS keychain error: {0}")]
    Keyring(String),
}

impl AppError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::Io(_) => "IO_ERROR",
            Self::UnsupportedFormat(_) => "UNSUPPORTED_FORMAT",
            Self::FileTooLarge(_) => "FILE_TOO_LARGE",
            Self::PathInvalid(_) => "PATH_INVALID",
            Self::Serialization(_) => "SERIALIZATION_ERROR",
            Self::StateDirUnavailable => "STATE_DIR_UNAVAILABLE",
            Self::Keyring(_) => "KEYRING_ERROR",
        }
    }
}

impl Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        let mut s = serializer.serialize_struct("AppError", 2)?;
        s.serialize_field("code", self.code())?;
        s.serialize_field("message", &self.to_string())?;
        s.end()
    }
}
