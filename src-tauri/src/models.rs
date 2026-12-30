use serde::{Deserialize, Serialize};
use chrono::{DateTime, Utc};

// ── Content types ──────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ContentType {
    Text,
    Image,
    Document,
    File,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum FileCategory {
    Image,
    Document,
    Archive,
    Media,
    Code,
    Other,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum FileTransferStatus {
    Available,
    Downloading,
    Saved,
    Declined,
    Unavailable,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileMeta {
    pub transfer_id: String,
    pub file_name: String,
    pub size_bytes: u64,
    pub mime_type: String,
    pub extension: String,
    pub category: FileCategory,
    pub sha256: String,
    pub status: FileTransferStatus,
    #[serde(default)]
    pub progress: u8,
    #[serde(default)]
    pub bytes_transferred: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preview_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sender_ip: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sender_port: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub token: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileCategoryPrefs {
    pub image: bool,
    pub document: bool,
    pub archive: bool,
    pub media: bool,
    pub code: bool,
    pub other: bool,
}

impl Default for FileCategoryPrefs {
    fn default() -> Self {
        Self {
            image: true,
            document: true,
            archive: true,
            media: true,
            code: true,
            other: false, // Safer default: block executables & unknown types unless enabled
        }
    }
}

impl FileCategoryPrefs {
    pub fn allows(&self, category: &FileCategory) -> bool {
        match category {
            FileCategory::Image => self.image,
            FileCategory::Document => self.document,
            FileCategory::Archive => self.archive,
            FileCategory::Media => self.media,
            FileCategory::Code => self.code,
            FileCategory::Other => self.other,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileShareSettings {
    pub enabled: bool,
    pub watch_clipboard: bool,
    pub prompt_before_save: bool,
    /// Max file size in MB (0 = no limit). Default: 100 MB.
    pub max_file_size_mb: u64,
    pub save_dir: String,
    pub categories: FileCategoryPrefs,
}

impl Default for FileShareSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            watch_clipboard: true,
            prompt_before_save: true,
            max_file_size_mb: 100,
            save_dir: String::new(), // populated at runtime with ~/Downloads/ClipMesh
            categories: FileCategoryPrefs::default(),
        }
    }
}

// ── A single clipboard item ────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipItem {
    pub id: String,
    pub content_type: ContentType,
    /// For text: the raw string. For file: display filename.
    pub payload: String,
    pub source_device_id: String,
    pub timestamp: DateTime<Utc>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file_meta: Option<FileMeta>,
}

// ── Device ─────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Platform {
    Windows,
    Macos,
    Linux,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ConnectionType {
    Lan,
    Internet,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum DeviceStatus {
    Connected,
    Disconnected,
    Pending,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    pub id: String,
    pub name: String,
    pub platform: Platform,
    pub connection_type: ConnectionType,
    pub sync_enabled: bool,
    pub status: DeviceStatus,
    /// WebSocket address for LAN peers (e.g. "ws://192.168.1.x:49152")
    pub address: Option<String>,
}

// ── Room ───────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ConnectionMode {
    Local,
    Internet,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Room {
    pub id: String,
    pub code: String,
    pub mode: ConnectionMode,
    pub host_device_id: String,
    pub max_devices: u8,
    pub allowed_content_types: Vec<ContentType>,
    pub devices: Vec<Device>,
}

// ── Wire messages exchanged between peers / relay ──────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "SCREAMING_SNAKE_CASE")]
pub enum MeshMessage {
    /// A clipboard item being broadcast
    ClipSync { item: ClipItem },
    /// Peer announces itself on join
    Hello { device: Device },
    /// Host accepted an incoming LAN pairing request
    PairAccepted { device: Device },
    /// Host rejected (or timed out) an incoming LAN pairing request
    PairRejected { reason: String },
    /// Peer offers a file for deferred/streaming download over LAN HTTP
    FileOffer { item: ClipItem },
    /// Peer declined an incoming file offer (with optional reason)
    FileDecline { transfer_id: String, reason: String },
    /// Peer is leaving cleanly
    Bye { device_id: String },
    /// Host updates room settings
    SettingsUpdate { settings: RoomSettings },
    /// Relay-only: create a new room
    CreateRoom { room_code: String, settings: RoomSettings },
    /// Relay-only: join an existing room
    JoinRoom { room_code: String, device: Device },
    /// Relay-only: room not found / expired
    RoomError { message: String },
    /// Relay-only: acknowledgement
    Ack { room_code: String },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrustedDevice {
    pub id: String,
    pub name: String,
    pub platform: Platform,
    pub last_connected: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ApprovalMode {
    AlwaysPrompt,
    KnownOnly,
    AutoAccept,
}

impl Default for ApprovalMode {
    fn default() -> Self {
        Self::AlwaysPrompt
    }
}

impl ApprovalMode {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::AlwaysPrompt => "always_prompt",
            Self::KnownOnly => "known_only",
            Self::AutoAccept => "auto_accept",
        }
    }

    pub fn from_str_lossy(s: &str) -> Self {
        match s.trim().to_lowercase().as_str() {
            "known_only" | "known" => Self::KnownOnly,
            "auto_accept" | "no" | "never" => Self::AutoAccept,
            _ => Self::AlwaysPrompt,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomSettings {
    pub max_devices: u8,
    pub allowed_content_types: Vec<ContentType>,
    pub auto_sync_on_join: bool,
    pub history_limit: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub room_closed: Option<bool>,
}

impl Default for RoomSettings {
    fn default() -> Self {
        Self {
            max_devices: 5,
            allowed_content_types: vec![ContentType::Text, ContentType::Image, ContentType::Document],
            auto_sync_on_join: true,
            history_limit: 50,
            room_closed: None,
        }
    }
}
