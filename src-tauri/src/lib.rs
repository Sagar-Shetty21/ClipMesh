mod models;
mod state;
mod clipboard_watcher;
mod sync_engine;
mod lan;
mod internet;

use std::fs;
use tauri::{AppHandle, Manager, State, Emitter};
use uuid::Uuid;
use serde_json;

use models::{ClipItem, ContentType, RoomSettings};
use state::{AppState, ManagedState};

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

// ── Tauri Commands ─────────────────────────────────────────────────────────

#[tauri::command]
fn get_device_info(state: State<ManagedState>) -> serde_json::Value {
    let guard = state.0.lock().unwrap();
    serde_json::json!({
        "id": guard.device_id,
        "name": guard.device_name,
        "platform": guard.platform,
    })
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
fn connect_to_lan_device(
    app: AppHandle,
    address: String,
    peer_device_id: String,
) {
    lan::connect_to_peer(app, address, peer_device_id);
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
fn set_sync_enabled(enabled: bool, state: State<ManagedState>) {
    let mut guard = state.0.lock().unwrap();
    guard.sync_enabled = enabled;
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
        }
    };
    sync_engine::broadcast_to_peers(
        &app,
        models::MeshMessage::SettingsUpdate { settings },
    );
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
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            // Initialise device identity
            let device_id = load_or_create_device_id(&app.handle());
            let device_name = get_device_name();

            let mut app_state = AppState::new();
            app_state.device_id = device_id;
            app_state.device_name = device_name;

            app.manage(ManagedState::new(app_state));

            // Start clipboard watcher
            clipboard_watcher::start_clipboard_watcher(app.handle().clone());

            // Start LAN WebSocket server (always on, for incoming connections)
            lan::start_ws_server(app.handle().clone());

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_device_info,
            discover_local_devices,
            stop_discovery,
            connect_to_lan_device,
            create_room,
            join_room,
            leave_room,
            set_sync_enabled,
            update_room_settings,
            get_clip_history,
            get_room,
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
