use std::time::Duration;
use arboard::Clipboard;
use tauri::{AppHandle, Manager, Emitter};
use tokio::sync::mpsc::UnboundedSender;

use crate::models::{ClipItem, ContentType, MeshMessage};
use crate::state::ManagedState;

/// Write a clip item into the OS clipboard (with loop-prevention).
pub async fn write_to_clipboard(app: &AppHandle, item: &ClipItem) {
    // Set loop-prevention flag
    {
        let state = app.state::<ManagedState>();
        let mut guard = state.0.lock().unwrap();
        guard.is_writing_clipboard = true;
    }

    if item.content_type == ContentType::Text {
        if let Ok(mut clipboard) = Clipboard::new() {
            let _ = clipboard.set_text(item.payload.clone());
        }
    }

    // Keep flag set long enough for the watcher's next poll cycle to skip it
    tokio::time::sleep(Duration::from_millis(800)).await;

    {
        let state = app.state::<ManagedState>();
        let mut guard = state.0.lock().unwrap();
        guard.is_writing_clipboard = false;

        // Update the hash so watcher doesn't re-trigger on the value we just wrote
        use sha2::{Sha256, Digest};
        let mut hasher = Sha256::new();
        hasher.update(item.payload.as_bytes());
        guard.last_clip_hash = hex::encode(hasher.finalize());
    }
}

/// Broadcast a MeshMessage to all connected peers (LAN + relay).
pub fn broadcast_to_peers(app: &AppHandle, msg: MeshMessage) {
    let state = app.state::<ManagedState>();
    let guard = state.0.lock().unwrap();

    // LAN peers
    for (_, tx) in &guard.peers {
        let _ = tx.send(msg.clone());
    }

    // Internet relay
    if let Some(relay_tx) = &guard.relay_tx {
        let _ = relay_tx.send(msg.clone());
    }
}

/// Handle an incoming MeshMessage from any peer/relay.
pub async fn handle_incoming(app: &AppHandle, msg: MeshMessage) {
    match msg {
        MeshMessage::ClipSync { item } => {
            // Loop prevention: ignore items we sourced ourselves
            let self_id = {
                let state = app.state::<ManagedState>();
                let guard = state.0.lock().unwrap();
                guard.device_id.clone()
            };
            if item.source_device_id == self_id {
                return;
            }

            // Content-type filter
            let allowed = {
                let state = app.state::<ManagedState>();
                let guard = state.0.lock().unwrap();
                guard.allowed_content_types.clone()
            };
            if !allowed.contains(&item.content_type) {
                return;
            }

            // Write to OS clipboard
            write_to_clipboard(app, &item).await;

            // Store in history
            {
                let state = app.state::<ManagedState>();
                let mut guard = state.0.lock().unwrap();
                guard.add_clip_item(item.clone());
            }

            // Notify frontend
            let _ = app.emit("clip_item_received", &item);
        }

        MeshMessage::Hello { device } => {
            let _ = app.emit("device_joined", &device);
            // Update room devices list
            let state = app.state::<ManagedState>();
            let mut guard = state.0.lock().unwrap();
            if let Some(room) = &mut guard.current_room {
                if !room.devices.iter().any(|d| d.id == device.id) {
                    room.devices.push(device);
                }
            }
        }

        MeshMessage::Bye { device_id } => {
            let _ = app.emit("device_left", &device_id);
            let state = app.state::<ManagedState>();
            let mut guard = state.0.lock().unwrap();
            guard.peers.remove(&device_id);
            if let Some(room) = &mut guard.current_room {
                room.devices.retain(|d| d.id != device_id);
            }
        }

        MeshMessage::SettingsUpdate { settings } => {
            let state = app.state::<ManagedState>();
            let mut guard = state.0.lock().unwrap();
            guard.allowed_content_types = settings.allowed_content_types.clone();
            guard.history_limit = settings.history_limit;
            if let Some(room) = &mut guard.current_room {
                room.max_devices = settings.max_devices;
                room.allowed_content_types = settings.allowed_content_types;
            }
            drop(guard);
            let _ = app.emit("room_settings_updated", &settings);
        }

        _ => {}
    }
}
