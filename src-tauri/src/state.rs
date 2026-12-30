use std::sync::{Arc, Mutex};
use std::sync::atomic::AtomicBool;
use std::collections::HashMap;
use tokio::sync::{mpsc, oneshot};
use crate::models::{
    ApprovalMode, ClipItem, Device, Room, ContentType, FileCategory,
    FileShareSettings, MeshMessage, TrustedDevice,
};

/// Metadata for a file currently shared by this device via the LAN HTTP server.
#[derive(Debug, Clone)]
pub struct SharedFileEntry {
    pub transfer_id: String,
    pub path: String,
    pub file_name: String,
    pub size_bytes: u64,
    pub mime_type: String,
    pub category: FileCategory,
    pub sha256: String,
}

/// Sender half of the channel from the sync engine → WebSocket tasks.
pub type BroadcastTx = mpsc::UnboundedSender<MeshMessage>;
/// Receiver half consumed by each peer's write task.
pub type BroadcastRx = mpsc::UnboundedReceiver<MeshMessage>;

/// Per-peer send handle (the write half of a WebSocket connection).
pub type PeerTx = mpsc::UnboundedSender<MeshMessage>;

pub const DEFAULT_RELAY_URL: &str = "wss://clipmesh-signaling-server.onrender.com";

/// Normalize a relay URL: converts http(s):// to ws(s):// and defaults bare hosts to ws://.
pub fn normalize_relay_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("Relay URL cannot be empty.".to_string());
    }
    if let Some(rest) = trimmed.strip_prefix("https://") {
        Ok(format!("wss://{rest}"))
    } else if let Some(rest) = trimmed.strip_prefix("http://") {
        Ok(format!("ws://{rest}"))
    } else if trimmed.starts_with("wss://") || trimmed.starts_with("ws://") {
        Ok(trimmed.to_string())
    } else {
        Ok(format!("ws://{trimmed}"))
    }
}

/// The central shared state, held behind Arc<Mutex<>> and injected into Tauri's manage().
#[derive(Debug, Default)]
pub struct AppState {
    /// Stable identity for this device (generated once, stored in app config dir).
    pub device_id: String,
    pub device_name: String,
    pub hostname: String,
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

    /// Monotonic generation counter to restart mDNS discovery cleanly on Refresh.
    pub discovery_generation: u64,

    /// Cached LAN peers discovered by mDNS (device_id → Device JSON).
    pub discovered_peers: HashMap<String, Device>,

    /// Connection mode: "local" | "internet" | ""
    pub connection_mode: String,

    /// Incoming LAN connection approval mode.
    pub approval_mode: ApprovalMode,

    /// Previously approved / connected devices (for "known_only" approval mode).
    pub trusted_devices: Vec<TrustedDevice>,

    /// Pending incoming LAN pair requests awaiting user decision: request_id → decision sender
    pub pending_pair_requests: HashMap<String, oneshot::Sender<bool>>,

    /// Local HTTP file server port (for tokenized LAN file streaming & local previews).
    pub file_http_port: u16,

    /// File sharing settings (persisted in app_config_dir/file_share_settings.json).
    pub file_share_settings: FileShareSettings,

    /// Files currently offered by this device to LAN peers: token → SharedFileEntry
    pub shared_files: HashMap<String, SharedFileEntry>,

    /// Files available for loopback-only WebView preview: preview_id → (path, mime_type)
    pub local_previews: HashMap<String, (String, String)>,

    /// Active download cancellation flags: transfer_id → cancel bool
    pub active_downloads: HashMap<String, Arc<AtomicBool>>,

    /// Last OS clipboard file signature hash (prevents re-offering every poll tick).
    pub last_file_clip_hash: String,
}

impl AppState {
    pub fn new() -> Self {
        Self {
            device_id: String::new(),
            device_name: String::new(),
            hostname: String::new(),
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
            relay_url: DEFAULT_RELAY_URL.to_string(),
            ws_port: 49152,
            discovery_active: false,
            discovery_generation: 0,
            discovered_peers: HashMap::new(),
            connection_mode: String::new(),
            approval_mode: ApprovalMode::AlwaysPrompt,
            trusted_devices: Vec::new(),
            pending_pair_requests: HashMap::new(),
            file_http_port: 49153,
            file_share_settings: FileShareSettings::default(),
            shared_files: HashMap::new(),
            local_previews: HashMap::new(),
            active_downloads: HashMap::new(),
            last_file_clip_hash: String::new(),
        }
    }

    pub fn is_trusted(&self, device_id: &str) -> bool {
        self.trusted_devices.iter().any(|d| d.id == device_id)
    }

    pub fn record_trusted_device(&mut self, device: &Device) {
        let now = chrono::Utc::now();
        if let Some(existing) = self.trusted_devices.iter_mut().find(|d| d.id == device.id) {
            existing.name = device.name.clone();
            existing.platform = device.platform.clone();
            existing.last_connected = now;
        } else {
            self.trusted_devices.push(TrustedDevice {
                id: device.id.clone(),
                name: device.name.clone(),
                platform: device.platform.clone(),
                last_connected: now,
            });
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
