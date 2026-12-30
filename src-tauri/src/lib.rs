mod models;
mod state;
mod clipboard_watcher;
mod sync_engine;
mod lan;
mod internet;
mod file_share;

use std::fs;
use tauri::{AppHandle, Manager, State, Emitter};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use uuid::Uuid;
use serde_json;

use models::{ApprovalMode, ClipItem, ContentType, FileShareSettings, RoomSettings, TrustedDevice};
use state::{AppState, ManagedState, DEFAULT_RELAY_URL, normalize_relay_url};

// ── Helpers ────────────────────────────────────────────────────────────────

fn get_device_name() -> String {
    std::env::var("HOSTNAME")
        .or_else(|_| {
            std::process::Command::new("hostname")
                .output()
                .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        })
        .unwrap_or_else(|_| "My Device".to_string())
}

fn load_or_create_device_id(app: &AppHandle) -> String {
    let config_dir = app.path().app_config_dir()
        .unwrap_or_else(|_| std::path::PathBuf::from("."));
    let _ = fs::create_dir_all(&config_dir);
    let id_file = config_dir.join("device_id");

    if let Ok(id) = fs::read_to_string(&id_file) {
        let id = id.trim().to_string();
        if !id.is_empty() { return id; }
    }
    let new_id = Uuid::new_v4().to_string();
    let _ = fs::write(&id_file, &new_id);
    new_id
}

fn load_relay_url(app: &AppHandle) -> (String, bool) {
    let config_dir = app.path().app_config_dir()
        .unwrap_or_else(|_| std::path::PathBuf::from("."));
    let url_file = config_dir.join("relay_url");
    if let Ok(url) = fs::read_to_string(&url_file) {
        if let Ok(normalized) = normalize_relay_url(&url) {
            if normalized != DEFAULT_RELAY_URL {
                return (normalized, true);
            }
        }
    }
    (DEFAULT_RELAY_URL.to_string(), false)
}

fn save_relay_url(app: &AppHandle, url: &str) {
    let config_dir = app.path().app_config_dir()
        .unwrap_or_else(|_| std::path::PathBuf::from("."));
    let _ = fs::create_dir_all(&config_dir);
    let _ = fs::write(config_dir.join("relay_url"), url.trim());
}

fn remove_custom_relay_url(app: &AppHandle) {
    let config_dir = app.path().app_config_dir()
        .unwrap_or_else(|_| std::path::PathBuf::from("."));
    let _ = fs::remove_file(config_dir.join("relay_url"));
}

fn load_custom_device_name(app: &AppHandle) -> Option<String> {
    let config_dir = app.path().app_config_dir()
        .unwrap_or_else(|_| std::path::PathBuf::from("."));
    fs::read_to_string(config_dir.join("device_name"))
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn save_custom_device_name(app: &AppHandle, name: &str) {
    let config_dir = app.path().app_config_dir()
        .unwrap_or_else(|_| std::path::PathBuf::from("."));
    let _ = fs::create_dir_all(&config_dir);
    let _ = fs::write(config_dir.join("device_name"), name.trim());
}

fn remove_custom_device_name(app: &AppHandle) {
    let config_dir = app.path().app_config_dir()
        .unwrap_or_else(|_| std::path::PathBuf::from("."));
    let _ = fs::remove_file(config_dir.join("device_name"));
}

fn load_approval_mode(app: &AppHandle) -> ApprovalMode {
    let config_dir = app.path().app_config_dir()
        .unwrap_or_else(|_| std::path::PathBuf::from("."));
    match fs::read_to_string(config_dir.join("approval_mode")) {
        Ok(s) => ApprovalMode::from_str_lossy(&s),
        Err(_) => ApprovalMode::AlwaysPrompt,
    }
}

fn save_approval_mode(app: &AppHandle, mode: &ApprovalMode) {
    let config_dir = app.path().app_config_dir()
        .unwrap_or_else(|_| std::path::PathBuf::from("."));
    let _ = fs::create_dir_all(&config_dir);
    let _ = fs::write(config_dir.join("approval_mode"), mode.as_str());
}

fn load_trusted_devices(app: &AppHandle) -> Vec<TrustedDevice> {
    let config_dir = app.path().app_config_dir()
        .unwrap_or_else(|_| std::path::PathBuf::from("."));
    let path = config_dir.join("trusted_devices.json");
    fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default()
}

pub fn save_trusted_devices(app: &AppHandle, devices: &[TrustedDevice]) {
    let config_dir = app.path().app_config_dir()
        .unwrap_or_else(|_| std::path::PathBuf::from("."));
    let _ = fs::create_dir_all(&config_dir);
    if let Ok(json) = serde_json::to_string_pretty(devices) {
        let _ = fs::write(config_dir.join("trusted_devices.json"), json);
    }
}

// ── Tauri Commands ─────────────────────────────────────────────────────────

#[tauri::command]
fn get_device_info(state: State<ManagedState>) -> serde_json::Value {
    let guard = state.0.lock().unwrap();
    let local_ip = lan::detect_local_ip();
    let is_custom_relay = guard.relay_url != DEFAULT_RELAY_URL;
    serde_json::json!({
        "id": guard.device_id,
        "name": guard.device_name,
        "hostname": guard.hostname,
        "platform": guard.platform,
        "localIp": local_ip,
        "wsPort": guard.ws_port,
        "relayUrl": if is_custom_relay { guard.relay_url.clone() } else { String::new() },
        "isCustomRelay": is_custom_relay,
        "approvalMode": guard.approval_mode.as_str(),
        "syncEnabled": guard.sync_enabled,
        "connectionMode": guard.connection_mode,
    })
}

#[tauri::command]
fn get_app_snapshot(state: State<ManagedState>) -> serde_json::Value {
    let guard = state.0.lock().unwrap();
    let is_custom_relay = guard.relay_url != DEFAULT_RELAY_URL;
    serde_json::json!({
        "deviceId": guard.device_id,
        "deviceName": guard.device_name,
        "room": guard.current_room,
        "syncEnabled": guard.sync_enabled,
        "connectionMode": guard.connection_mode,
        "discoveryActive": guard.discovery_active,
        "discoveredPeers": guard.discovered_peers.values().cloned().collect::<Vec<_>>(),
        "relayUrl": if is_custom_relay { guard.relay_url.clone() } else { String::new() },
        "isCustomRelay": is_custom_relay,
        "approvalMode": guard.approval_mode.as_str(),
        "trustedDevices": guard.trusted_devices,
        "allowedContentTypes": guard.allowed_content_types,
        "clipHistory": guard.clip_history,
        "fileShareSettings": guard.file_share_settings,
    })
}

#[tauri::command]
fn get_system_info(app: AppHandle, state: State<ManagedState>) -> serde_json::Value {
    let guard = state.0.lock().unwrap();
    let local_ip = lan::detect_local_ip();
    let is_custom_relay = guard.relay_url != DEFAULT_RELAY_URL;
    let is_custom_name = guard.device_name != guard.hostname;
    let app_version = app.package_info().version.to_string();
    serde_json::json!({
        "deviceId": guard.device_id,
        "deviceName": guard.device_name,
        "hostname": guard.hostname,
        "isCustomName": is_custom_name,
        "platform": guard.platform,
        "os": std::env::consts::OS,
        "arch": std::env::consts::ARCH,
        "appVersion": app_version,
        "localIp": local_ip,
        "wsPort": guard.ws_port,
        "connectionMode": if guard.connection_mode.is_empty() { "idle".to_string() } else { guard.connection_mode.clone() },
        "trustedCount": guard.trusted_devices.len(),
        "historyCount": guard.clip_history.len(),
        "isCustomRelay": is_custom_relay,
    })
}

#[tauri::command]
fn set_device_name(
    app: AppHandle,
    state: State<ManagedState>,
    name: String,
) -> Result<String, String> {
    let trimmed = name.trim().to_string();
    if trimmed.is_empty() {
        return Err("Device name cannot be empty.".to_string());
    }
    if trimmed.len() > 64 {
        return Err("Device name must be 64 characters or fewer.".to_string());
    }
    save_custom_device_name(&app, &trimmed);
    let (self_dev, room_snapshot) = {
        let mut guard = state.0.lock().unwrap();
        guard.device_name = trimmed.clone();
        let dev = guard.self_device();
        if let Some(room) = &mut guard.current_room {
            if let Some(me) = room.devices.iter_mut().find(|d| d.id == dev.id) {
                me.name = trimmed.clone();
            }
        }
        (dev, guard.current_room.clone())
    };
    if let Some(room) = room_snapshot {
        let _ = app.emit("room_updated", &room);
    }
    sync_engine::broadcast_to_peers(&app, models::MeshMessage::Hello { device: self_dev });
    Ok(trimmed)
}

#[tauri::command]
fn reset_device_name(app: AppHandle, state: State<ManagedState>) -> String {
    remove_custom_device_name(&app);
    let (name, self_dev, room_snapshot) = {
        let mut guard = state.0.lock().unwrap();
        let hostname = guard.hostname.clone();
        guard.device_name = hostname.clone();
        let dev = guard.self_device();
        if let Some(room) = &mut guard.current_room {
            if let Some(me) = room.devices.iter_mut().find(|d| d.id == dev.id) {
                me.name = hostname.clone();
            }
        }
        (hostname, dev, guard.current_room.clone())
    };
    if let Some(room) = room_snapshot {
        let _ = app.emit("room_updated", &room);
    }
    sync_engine::broadcast_to_peers(&app, models::MeshMessage::Hello { device: self_dev });
    name
}

#[tauri::command]
fn get_approval_mode(state: State<ManagedState>) -> String {
    state.0.lock().unwrap().approval_mode.as_str().to_string()
}

#[tauri::command]
fn set_approval_mode(app: AppHandle, state: State<ManagedState>, mode: String) -> String {
    let parsed = ApprovalMode::from_str_lossy(&mode);
    save_approval_mode(&app, &parsed);
    let mut guard = state.0.lock().unwrap();
    guard.approval_mode = parsed.clone();
    parsed.as_str().to_string()
}

#[tauri::command]
fn get_trusted_devices(state: State<ManagedState>) -> Vec<TrustedDevice> {
    state.0.lock().unwrap().trusted_devices.clone()
}

#[tauri::command]
fn clear_trusted_devices(app: AppHandle, state: State<ManagedState>) {
    let mut guard = state.0.lock().unwrap();
    guard.trusted_devices.clear();
    save_trusted_devices(&app, &guard.trusted_devices);
}

#[tauri::command]
fn respond_pair_request(
    state: State<ManagedState>,
    request_id: String,
    accept: bool,
) -> Result<(), String> {
    let sender = {
        let mut guard = state.0.lock().unwrap();
        guard.pending_pair_requests.remove(&request_id)
    };
    if let Some(tx) = sender {
        let _ = tx.send(accept);
        Ok(())
    } else {
        Err("Pairing request expired or no longer active.".to_string())
    }
}

#[tauri::command]
fn disconnect_lan_device(app: AppHandle, state: State<ManagedState>, device_id: String) {
    let bye_msg = {
        let guard = state.0.lock().unwrap();
        models::MeshMessage::Bye { device_id: guard.device_id.clone() }
    };

    let (removed_tx, updated_room) = {
        let mut guard = state.0.lock().unwrap();
        let tx = guard.peers.remove(&device_id);
        let self_id = guard.device_id.clone();
        if let Some(room) = &mut guard.current_room {
            room.devices.retain(|d| d.id != device_id);
            let only_self_left = room.devices.iter().all(|d| d.id == self_id);
            if only_self_left && guard.peers.is_empty() {
                guard.current_room = None;
                guard.sync_enabled = false;
            }
        }
        (tx, guard.current_room.clone())
    };

    if let Some(tx) = removed_tx {
        let _ = tx.send(bye_msg);
    }
    let _ = app.emit("device_left", &device_id);
    if let Some(room) = updated_room {
        let _ = app.emit("room_updated", &room);
    }
}

#[tauri::command]
fn get_local_ip(state: State<ManagedState>) -> serde_json::Value {
    let ws_port = state.0.lock().unwrap().ws_port;
    let ip = lan::detect_local_ip();
    let ws_url = ip.as_ref().map(|addr| format!("ws://{addr}:{ws_port}"));
    serde_json::json!({
        "ip": ip,
        "port": ws_port,
        "wsUrl": ws_url,
    })
}

#[tauri::command]
fn get_relay_url(state: State<ManagedState>) -> serde_json::Value {
    let url = state.0.lock().unwrap().relay_url.clone();
    let is_custom = url != DEFAULT_RELAY_URL;
    serde_json::json!({
        "url": if is_custom { url } else { String::new() },
        "isCustom": is_custom,
    })
}

#[tauri::command]
fn set_relay_url(app: AppHandle, state: State<ManagedState>, url: String) -> Result<serde_json::Value, String> {
    let normalized = normalize_relay_url(&url)?;
    if normalized == DEFAULT_RELAY_URL {
        remove_custom_relay_url(&app);
        let mut guard = state.0.lock().unwrap();
        guard.relay_url = DEFAULT_RELAY_URL.to_string();
        return Ok(serde_json::json!({ "url": "", "isCustom": false }));
    }
    save_relay_url(&app, &normalized);
    let mut guard = state.0.lock().unwrap();
    guard.relay_url = normalized.clone();
    Ok(serde_json::json!({ "url": normalized, "isCustom": true }))
}

#[tauri::command]
fn reset_relay_url(app: AppHandle, state: State<ManagedState>) -> serde_json::Value {
    remove_custom_relay_url(&app);
    let mut guard = state.0.lock().unwrap();
    guard.relay_url = DEFAULT_RELAY_URL.to_string();
    serde_json::json!({ "url": "", "isCustom": false })
}

#[tauri::command]
fn discover_local_devices(app: AppHandle, state: State<ManagedState>) {
    {
        let mut guard = state.0.lock().unwrap();
        guard.connection_mode = "local".to_string();
    }
    lan::start_discovery(app);
}

#[tauri::command]
fn stop_discovery(app: AppHandle) {
    lan::stop_discovery(&app);
}

#[tauri::command]
async fn connect_to_lan_device(
    app: AppHandle,
    address: String,
    peer_device_id: String,
    peer_name: Option<String>,
) -> Result<serde_json::Value, String> {
    let room = lan::connect_to_peer(app, address, peer_device_id, peer_name).await?;
    serde_json::to_value(&room).map_err(|e| e.to_string())
}

#[tauri::command]
async fn create_room(
    app: AppHandle,
    max_devices: Option<u8>,
    allowed_types: Option<Vec<String>>,
) -> Result<serde_json::Value, String> {
    let settings = RoomSettings {
        max_devices: max_devices.unwrap_or(5),
        allowed_content_types: parse_content_types(allowed_types),
        auto_sync_on_join: true,
        history_limit: 50,
        room_closed: None,
    };
    let room = internet::create_room(app, settings).await?;
    serde_json::to_value(&room).map_err(|e| e.to_string())
}

#[tauri::command]
async fn join_room(
    app: AppHandle,
    code: String,
) -> Result<serde_json::Value, String> {
    let room = internet::join_room(app, code.trim().to_uppercase()).await?;
    serde_json::to_value(&room).map_err(|e| e.to_string())
}

#[tauri::command]
fn leave_room(app: AppHandle, state: State<ManagedState>) {
    let bye = {
        let guard = state.0.lock().unwrap();
        models::MeshMessage::Bye { device_id: guard.device_id.clone() }
    };
    sync_engine::broadcast_to_peers(&app, bye);

    let mut guard = state.0.lock().unwrap();
    guard.current_room = None;
    guard.peers.clear();
    guard.relay_tx = None;
    guard.sync_enabled = false;
    guard.connection_mode = String::new();
}

#[tauri::command]
fn drop_room(app: AppHandle, state: State<ManagedState>) {
    let close_msg = {
        let guard = state.0.lock().unwrap();
        models::MeshMessage::SettingsUpdate {
            settings: RoomSettings {
                max_devices: guard.current_room.as_ref().map(|r| r.max_devices).unwrap_or(5),
                allowed_content_types: guard.allowed_content_types.clone(),
                auto_sync_on_join: true,
                history_limit: guard.history_limit,
                room_closed: Some(true),
            },
        }
    };
    sync_engine::broadcast_to_peers(&app, close_msg);

    let mut guard = state.0.lock().unwrap();
    guard.current_room = None;
    guard.peers.clear();
    guard.relay_tx = None;
    guard.sync_enabled = false;
    guard.connection_mode = String::new();
}

#[tauri::command]
fn set_sync_enabled(app: AppHandle, enabled: bool, state: State<ManagedState>) {
    let (self_dev, room_snapshot) = {
        let mut guard = state.0.lock().unwrap();
        guard.sync_enabled = enabled;
        let self_id = guard.device_id.clone();
        if let Some(room) = &mut guard.current_room {
            if let Some(me) = room.devices.iter_mut().find(|d| d.id == self_id) {
                me.sync_enabled = enabled;
            }
        }
        (guard.self_device(), guard.current_room.clone())
    };
    if let Some(room) = room_snapshot {
        let _ = app.emit("room_updated", &room);
    }
    sync_engine::broadcast_to_peers(&app, models::MeshMessage::Hello { device: self_dev });
}

#[tauri::command]
fn update_room_settings(
    app: AppHandle,
    state: State<ManagedState>,
    max_devices: Option<u8>,
    allowed_types: Option<Vec<String>>,
    history_limit: Option<usize>,
    auto_sync: Option<bool>,
) {
    let settings = {
        let mut guard = state.0.lock().unwrap();
        let types = parse_content_types(allowed_types);
        guard.allowed_content_types = types.clone();
        if let Some(limit) = history_limit {
            guard.history_limit = limit;
        }
        if let Some(room) = &mut guard.current_room {
            if let Some(max) = max_devices {
                room.max_devices = max;
            }
            room.allowed_content_types = types.clone();
        }
        RoomSettings {
            max_devices: max_devices.unwrap_or(5),
            allowed_content_types: types,
            auto_sync_on_join: auto_sync.unwrap_or(true),
            history_limit: history_limit.unwrap_or(50),
            room_closed: None,
        }
    };
    sync_engine::broadcast_to_peers(
        &app,
        models::MeshMessage::SettingsUpdate { settings },
    );
}

#[tauri::command]
fn focus_app_window(app: AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.request_user_attention(Some(tauri::UserAttentionType::Informational));
        let _ = window.set_focus();
    }
}

#[tauri::command]
async fn confirm_open_link(
    app: AppHandle,
    url: String,
    source_device_name: String,
) -> bool {
    let trimmed = url.trim().to_string();
    if !(trimmed.starts_with("http://") || trimmed.starts_with("https://")) {
        return false;
    }

    let message = format!(
        "Open this link in your browser?\n\nCopied on {source_device_name}:\n{trimmed}"
    );

    // On Linux, rfd/GTK3 renders the dialog title in BOTH the window title bar and body heading.
    // Prefer zenity (with --no-markup) when available so "ClipMesh" appears only once in the title bar.
    #[cfg(target_os = "linux")]
    {
        let msg_clone = message.clone();
        let zenity_res = tauri::async_runtime::spawn_blocking(move || {
            std::process::Command::new("zenity")
                .args([
                    "--question",
                    "--no-markup",
                    "--title=ClipMesh",
                    "--ok-label=Open Link",
                    "--cancel-label=Ignore",
                    &format!("--text={msg_clone}"),
                ])
                .status()
        })
        .await;

        if let Ok(Ok(status)) = zenity_res {
            return status.success();
        }
    }

    let (tx, rx) = tokio::sync::oneshot::channel::<bool>();

    app.dialog()
        .message(message)
        .title("ClipMesh")
        .kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Open Link".to_string(),
            "Ignore".to_string(),
        ))
        .show(move |confirmed| {
            let _ = tx.send(confirmed);
        });

    rx.await.unwrap_or(false)
}

#[tauri::command]
fn get_file_share_settings(state: State<ManagedState>) -> FileShareSettings {
    state.0.lock().unwrap().file_share_settings.clone()
}

#[tauri::command]
fn set_file_share_settings(
    app: AppHandle,
    state: State<ManagedState>,
    mut settings: FileShareSettings,
) -> FileShareSettings {
    if settings.save_dir.trim().is_empty() {
        settings.save_dir = file_share::default_save_dir();
    }
    file_share::save_settings(&app, &settings);
    state.0.lock().unwrap().file_share_settings = settings.clone();
    settings
}

#[tauri::command]
async fn pick_and_send_files(app: AppHandle) -> Result<Vec<ClipItem>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel::<Option<Vec<String>>>();
    app.dialog()
        .file()
        .set_title("Select files to share (Wi-Fi)")
        .pick_files(move |paths| {
            let list = paths.map(|items| {
                items
                    .into_iter()
                    .filter_map(|p| p.into_path().ok().map(|pb| pb.to_string_lossy().to_string()))
                    .collect::<Vec<_>>()
            });
            let _ = tx.send(list);
        });

    let Some(paths) = rx.await.ok().flatten() else {
        return Ok(Vec::new());
    };
    file_share::offer_files(app, paths).await
}

#[tauri::command]
async fn send_files(app: AppHandle, paths: Vec<String>) -> Result<Vec<ClipItem>, String> {
    file_share::offer_files(app, paths).await
}

#[tauri::command]
async fn pick_save_folder(app: AppHandle) -> Option<String> {
    let (tx, rx) = tokio::sync::oneshot::channel::<Option<String>>();
    app.dialog()
        .file()
        .set_title("Choose ClipMesh download folder")
        .pick_folder(move |folder| {
            let path = folder.and_then(|f| f.into_path().ok()).map(|pb| pb.to_string_lossy().to_string());
            let _ = tx.send(path);
        });

    if let Ok(Some(chosen)) = rx.await {
        let state = app.state::<ManagedState>();
        let mut settings = state.0.lock().unwrap().file_share_settings.clone();
        settings.save_dir = chosen.clone();
        file_share::save_settings(&app, &settings);
        state.0.lock().unwrap().file_share_settings = settings;
        return Some(chosen);
    }
    None
}

#[tauri::command]
async fn download_shared_file(app: AppHandle, transfer_id: String) -> Result<ClipItem, String> {
    file_share::download_file(app, transfer_id).await
}

#[tauri::command]
fn open_local_file(app: AppHandle, state: State<ManagedState>, path: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let is_known = {
        let guard = state.0.lock().unwrap();
        guard.clip_history.iter().any(|i| {
            i.file_meta
                .as_ref()
                .and_then(|m| m.local_path.as_deref())
                == Some(path.as_str())
        })
    };
    if !is_known {
        return Err("File is not tracked in ClipMesh history.".to_string());
    }
    if !std::path::Path::new(&path).exists() {
        return Err("File no longer exists on disk.".to_string());
    }
    app.opener()
        .open_path(path, None::<&str>)
        .map_err(|e| format!("Failed to open file: {e}"))
}

#[tauri::command]
fn cancel_file_download(app: AppHandle, transfer_id: String) {
    file_share::cancel_download(&app, &transfer_id);
}

#[tauri::command]
fn get_clip_history(state: State<ManagedState>) -> Vec<ClipItem> {
    state.0.lock().unwrap().clip_history.clone()
}

#[tauri::command]
fn get_room(state: State<ManagedState>) -> Option<models::Room> {
    state.0.lock().unwrap().current_room.clone()
}

// ── Entry point ────────────────────────────────────────────────────────────

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Ensure rustls 0.23 has a default CryptoProvider installed before any wss:// connections.
    let _ = rustls::crypto::ring::default_provider().install_default();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            // Initialise device identity
            let device_id = load_or_create_device_id(&app.handle());
            let hostname = get_device_name();
            let device_name = load_custom_device_name(&app.handle())
                .unwrap_or_else(|| hostname.clone());
            let (relay_url, _) = load_relay_url(&app.handle());

            let mut app_state = AppState::new();
            app_state.device_id = device_id;
            app_state.hostname = hostname;
            app_state.device_name = device_name;
            app_state.relay_url = relay_url;
            app_state.approval_mode = load_approval_mode(&app.handle());
            app_state.trusted_devices = load_trusted_devices(&app.handle());
            app_state.file_share_settings = file_share::load_settings(&app.handle());

            app.manage(ManagedState::new(app_state));

            // Start clipboard watcher
            clipboard_watcher::start_clipboard_watcher(app.handle().clone());

            // Start LAN WebSocket server (always on, for incoming connections)
            lan::start_ws_server(app.handle().clone());

            // Start tokenized LAN HTTP file server + optional OS clipboard file watcher
            file_share::start_file_server(app.handle().clone());
            file_share::start_file_clipboard_watcher(app.handle().clone());

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_device_info,
            get_app_snapshot,
            get_system_info,
            set_device_name,
            reset_device_name,
            get_local_ip,
            get_relay_url,
            set_relay_url,
            reset_relay_url,
            get_approval_mode,
            set_approval_mode,
            get_trusted_devices,
            clear_trusted_devices,
            respond_pair_request,
            disconnect_lan_device,
            discover_local_devices,
            stop_discovery,
            connect_to_lan_device,
            create_room,
            join_room,
            leave_room,
            drop_room,
            set_sync_enabled,
            update_room_settings,
            get_clip_history,
            get_room,
            focus_app_window,
            confirm_open_link,
            get_file_share_settings,
            set_file_share_settings,
            pick_and_send_files,
            send_files,
            pick_save_folder,
            download_shared_file,
            cancel_file_download,
            open_local_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

// ── Helpers ────────────────────────────────────────────────────────────────

fn parse_content_types(types: Option<Vec<String>>) -> Vec<ContentType> {
    match types {
        None => vec![ContentType::Text, ContentType::Image, ContentType::Document],
        Some(list) => list.into_iter().filter_map(|t| match t.as_str() {
            "text"     => Some(ContentType::Text),
            "image"    => Some(ContentType::Image),
            "document" => Some(ContentType::Document),
            _ => None,
        }).collect(),
    }
}
