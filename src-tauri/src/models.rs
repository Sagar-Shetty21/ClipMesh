use serde::{Deserialize, Serialize};
use chrono::{DateTime, Utc};

// ── Content types ──────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ContentType {
    Text,
    Image,
    Document,
}

// ── A single clipboard item ────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipItem {
    pub id: String,
    pub content_type: ContentType,
    /// For text: the raw string.  For image/doc: base64-encoded bytes or file path.
    pub payload: String,
    pub source_device_id: String,
    pub timestamp: DateTime<Utc>,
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
pub struct RoomSettings {
    pub max_devices: u8,
    pub allowed_content_types: Vec<ContentType>,
    pub auto_sync_on_join: bool,
    pub history_limit: usize,
}

impl Default for RoomSettings {
    fn default() -> Self {
        Self {
            max_devices: 5,
            allowed_content_types: vec![ContentType::Text, ContentType::Image, ContentType::Document],
            auto_sync_on_join: true,
            history_limit: 50,
        }
    }
}
