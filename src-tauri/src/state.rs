use std::sync::{Arc, Mutex};
use std::collections::HashMap;
use tokio::sync::mpsc;
use crate::models::{ClipItem, Device, Room, ContentType, MeshMessage};

/// Sender half of the channel from the sync engine → WebSocket tasks.
pub type BroadcastTx = mpsc::UnboundedSender<MeshMessage>;
/// Receiver half consumed by each peer's write task.
pub type BroadcastRx = mpsc::UnboundedReceiver<MeshMessage>;

/// Per-peer send handle (the write half of a WebSocket connection).
pub type PeerTx = mpsc::UnboundedSender<MeshMessage>;

/// The central shared state, held behind Arc<Mutex<>> and injected into Tauri's manage().
#[derive(Debug, Default)]
pub struct AppState {
    /// Stable identity for this device (generated once, stored in app config dir).
    pub device_id: String,
    pub device_name: String,
    pub platform: String,

    /// Active room (None when not connected to any room).
    pub current_room: Option<Room>,

    /// Recent clipboard items (newest first, capped at history_limit).
    pub clip_history: Vec<ClipItem>,
    pub history_limit: usize,

    /// Whether this device is actively syncing (sending & receiving).
    pub sync_enabled: bool,

    /// Loop-prevention: set to true while we're programmatically writing to the OS clipboard.
    pub is_writing_clipboard: bool,

    /// Last clipboard content hash — used by the watcher to detect changes.
    pub last_clip_hash: String,

    /// Allowed content types (mirrors room settings but kept locally too).
    pub allowed_content_types: Vec<ContentType>,

    /// Connected peer WebSocket senders: device_id → tx
    pub peers: HashMap<String, PeerTx>,

    /// Relay WebSocket send handle (Some while connected to relay).
    pub relay_tx: Option<PeerTx>,

    /// Relay server URL (configurable via settings).
    pub relay_url: String,

    /// Local WebSocket server port (for LAN mode).
    pub ws_port: u16,

    /// mDNS discovery running flag.
    pub discovery_active: bool,

    /// Connection mode: "local" | "internet" | ""
    pub connection_mode: String,
}

impl AppState {
    pub fn new() -> Self {
        Self {
            device_id: String::new(),
            device_name: String::new(),
            platform: detect_platform(),
            current_room: None,
            clip_history: Vec::new(),
            history_limit: 50,
            sync_enabled: false,
            is_writing_clipboard: false,
            last_clip_hash: String::new(),
            allowed_content_types: vec![
                ContentType::Text,
                ContentType::Image,
                ContentType::Document,
            ],
            peers: HashMap::new(),
            relay_tx: None,
            relay_url: "ws://localhost:3001".to_string(),
            ws_port: 49152,
            discovery_active: false,
            connection_mode: String::new(),
        }
    }

    /// Prepend a clip item, respecting history_limit.
    pub fn add_clip_item(&mut self, item: ClipItem) {
        self.clip_history.insert(0, item);
        if self.clip_history.len() > self.history_limit {
            self.clip_history.truncate(self.history_limit);
        }
    }

    /// Build a Device struct representing this device.
    pub fn self_device(&self) -> Device {
        use crate::models::{Platform, ConnectionType, DeviceStatus};
        Device {
            id: self.device_id.clone(),
            name: self.device_name.clone(),
            platform: match self.platform.as_str() {
                "windows" => Platform::Windows,
                "macos"   => Platform::Macos,
                _         => Platform::Linux,
            },
            connection_type: if self.connection_mode == "internet" {
                ConnectionType::Internet
            } else {
                ConnectionType::Lan
            },
            sync_enabled: self.sync_enabled,
            status: DeviceStatus::Connected,
            address: None,
        }
    }
}

/// Tauri managed state wrapper.
pub struct ManagedState(pub Arc<Mutex<AppState>>);

impl ManagedState {
    pub fn new(state: AppState) -> Self {
        Self(Arc::new(Mutex::new(state)))
    }
}

fn detect_platform() -> String {
    #[cfg(target_os = "windows")]
    return "windows".to_string();
    #[cfg(target_os = "macos")]
    return "macos".to_string();
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    return "linux".to_string();
}
