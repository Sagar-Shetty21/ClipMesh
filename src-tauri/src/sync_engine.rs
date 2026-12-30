use std::sync::OnceLock;
use std::sync::mpsc as std_mpsc;
use std::time::Duration;
use arboard::Clipboard;
use tauri::{AppHandle, Manager, Emitter};

use crate::models::{ClipItem, ContentType, MeshMessage};
use crate::state::ManagedState;

/// Dedicated persistent clipboard writer thread.
/// Keeping the `arboard::Clipboard` instance alive matters on Linux (X11/Wayland),
/// where dropping the handle immediately releases clipboard ownership.
fn get_clipboard_writer() -> &'static std_mpsc::Sender<String> {
    static WRITER_TX: OnceLock<std_mpsc::Sender<String>> = OnceLock::new();
    WRITER_TX.get_or_init(|| {
        let (tx, rx) = std_mpsc::channel::<String>();
        std::thread::spawn(move || {
            let mut clipboard = match Clipboard::new() {
                Ok(c) => Some(c),
                Err(e) => {
                    eprintln!("[clipboard] Failed to open OS clipboard writer: {e}");
                    None
                }
            };
            while let Ok(text) = rx.recv() {
                if clipboard.is_none() {
                    clipboard = Clipboard::new().ok();
                }
                if let Some(cb) = clipboard.as_mut() {
                    if let Err(e) = cb.set_text(text.clone()) {
                        eprintln!("[clipboard] set_text failed: {e}");
                        // Retry once with a fresh handle in case display session refreshed
                        if let Ok(mut fresh) = Clipboard::new() {
                            if let Err(e2) = fresh.set_text(text) {
                                eprintln!("[clipboard] fresh handle set_text failed: {e2}");
                            }
                            clipboard = Some(fresh);
                        }
                    }
                }
            }
        });
        tx
    })
}

/// Write a clip item into the OS clipboard (with loop-prevention).
pub async fn write_to_clipboard(app: &AppHandle, item: &ClipItem) {
    // Update hash + loop-prevention flag immediately before writing
    {
        use sha2::{Sha256, Digest};
        let mut hasher = Sha256::new();
        hasher.update(item.payload.as_bytes());
        let hash = hex::encode(hasher.finalize());

        let state = app.state::<ManagedState>();
        let mut guard = state.0.lock().unwrap();
        guard.is_writing_clipboard = true;
        guard.last_clip_hash = hash;
    }

    if item.content_type == ContentType::Text {
        let _ = get_clipboard_writer().send(item.payload.clone());
    }

    // Release loop-prevention flag after the watcher's next poll cycle
    let app_clone = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(800)).await;
        let state = app_clone.state::<ManagedState>();
        let mut guard = state.0.lock().unwrap();
        guard.is_writing_clipboard = false;
    });
}

/// Broadcast a MeshMessage to LAN peers only (used for Wi-Fi-only file offers).
pub fn broadcast_to_lan_peers(app: &AppHandle, msg: MeshMessage) {
    let state = app.state::<ManagedState>();
    let guard = state.0.lock().unwrap();
    for (_, tx) in &guard.peers {
        let _ = tx.send(msg.clone());
    }
}

/// Broadcast a MeshMessage to all connected peers (LAN + relay).
pub fn broadcast_to_peers(app: &AppHandle, msg: MeshMessage) {
    let state = app.state::<ManagedState>();
    let guard = state.0.lock().unwrap();

    let lan_count = guard.peers.len();
    let has_relay = guard.relay_tx.is_some();

    // LAN peers
    for (_, tx) in &guard.peers {
        let _ = tx.send(msg.clone());
    }

    // Internet relay
    if let Some(relay_tx) = &guard.relay_tx {
        if let Err(e) = relay_tx.send(msg.clone()) {
            eprintln!("[sync_engine] Failed to queue message for relay: {e}");
        }
    }

    if matches!(msg, MeshMessage::ClipSync { .. }) {
        println!("[sync_engine] Broadcast CLIP_SYNC (lan_peers={lan_count}, relay={has_relay})");
    }
}

/// Handle an incoming MeshMessage from any peer/relay.
pub async fn handle_incoming(app: &AppHandle, msg: MeshMessage) {
    match msg {
        MeshMessage::ClipSync { item } => {
            // Respect Pause Sync toggle on the receiving device too
            let (self_id, sync_enabled, allowed) = {
                let state = app.state::<ManagedState>();
                let guard = state.0.lock().unwrap();
                (
                    guard.device_id.clone(),
                    guard.sync_enabled,
                    guard.allowed_content_types.clone(),
                )
            };
            if item.source_device_id == self_id {
                return;
            }
            if !sync_enabled {
                println!("[sync_engine] Ignored incoming clip (sync is paused)");
                return;
            }
            if !allowed.contains(&item.content_type) {
                println!("[sync_engine] Ignored incoming {:?} clip (filtered by settings)", item.content_type);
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
            println!("[sync_engine] Applied incoming clip from {}", item.source_device_id);
        }

        MeshMessage::Hello { device } => {
            // Ignore our own echoed Hello
            let self_check = {
                let state = app.state::<ManagedState>();
                let guard = state.0.lock().unwrap();
                (guard.device_id.clone(), guard.self_device(), guard.connection_mode.clone())
            };
            if device.id == self_check.0 {
                return;
            }

            let _ = app.emit("device_joined", &device);
            // Update room devices list (add if new, or refresh status/name if already present)
            let (is_new_device, room_snapshot) = {
                let state = app.state::<ManagedState>();
                let mut guard = state.0.lock().unwrap();
                if let Some(room) = &mut guard.current_room {
                    if let Some(existing) = room.devices.iter_mut().find(|d| d.id == device.id) {
                        existing.name = device.name.clone();
                        existing.platform = device.platform.clone();
                        existing.sync_enabled = device.sync_enabled;
                        existing.status = device.status.clone();
                        (false, Some(room.clone()))
                    } else {
                        room.devices.push(device);
                        (true, Some(room.clone()))
                    }
                } else {
                    (false, None)
                }
            };
            if let Some(room) = room_snapshot {
                let _ = app.emit("room_updated", &room);
            }

            // In Internet relay mode, older relays don't replay existing members to new joiners.
            // When a genuinely new peer says Hello, announce ourselves back once so both sides
            // see each other immediately without looping.
            if is_new_device && self_check.2 == "internet" {
                let mut self_dev = self_check.1;
                let sync_on = {
                    let state = app.state::<ManagedState>();
                    let guard = state.0.lock().unwrap();
                    guard.sync_enabled
                };
                self_dev.sync_enabled = sync_on;
                broadcast_to_peers(app, MeshMessage::Hello { device: self_dev });
            }
        }

        MeshMessage::FileOffer { item } => {
            let (self_id, sync_enabled, settings, sender_name) = {
                let state = app.state::<ManagedState>();
                let guard = state.0.lock().unwrap();
                let sname = guard
                    .current_room
                    .as_ref()
                    .and_then(|r| r.devices.iter().find(|d| d.id == item.source_device_id))
                    .map(|d| d.name.clone())
                    .unwrap_or_else(|| "Connected device".to_string());
                (
                    guard.device_id.clone(),
                    guard.sync_enabled,
                    guard.file_share_settings.clone(),
                    sname,
                )
            };

            if item.source_device_id == self_id || !sync_enabled {
                return;
            }
            let Some(meta) = item.file_meta.clone() else {
                return;
            };

            // Enforce receiver's enabled toggle, category allowlist, and max size limit.
            // Filtered-out files are rejected silently and NEVER added to History.
            if !crate::file_share::is_category_allowed(&settings, &meta.category) {
                let reason = format!("{:?} files are disabled on receiver.", meta.category);
                broadcast_to_lan_peers(
                    app,
                    MeshMessage::FileDecline {
                        transfer_id: meta.transfer_id,
                        reason,
                    },
                );
                return;
            }
            if let Err(reason) = crate::file_share::check_size_allowed(&settings, meta.size_bytes) {
                broadcast_to_lan_peers(
                    app,
                    MeshMessage::FileDecline {
                        transfer_id: meta.transfer_id,
                        reason,
                    },
                );
                return;
            }

            // Always add the offer metadata to History immediately (even if user declines!)
            {
                let state = app.state::<ManagedState>();
                state.0.lock().unwrap().add_clip_item(item.clone());
            }
            let _ = app.emit("clip_item_received", &item);

            // Prompt or auto-download
            let app_clone = app.clone();
            let tid = meta.transfer_id.clone();
            let fname = meta.file_name.clone();
            let fsize = meta.size_bytes;
            let should_prompt = settings.prompt_before_save;

            tauri::async_runtime::spawn(async move {
                if should_prompt {
                    let accepted = crate::file_share::confirm_save_file(
                        &app_clone,
                        &fname,
                        fsize,
                        &sender_name,
                    )
                    .await;
                    if accepted {
                        if let Err(e) = crate::file_share::download_file(app_clone.clone(), tid).await {
                            let _ = app_clone.emit("file_share_notice", e);
                        }
                    } else {
                        // Keep declined file in History as "Declined · Download"
                        crate::file_share::mark_file_status(
                            &app_clone,
                            &tid,
                            crate::models::FileTransferStatus::Declined,
                            None,
                        );
                        broadcast_to_lan_peers(
                            &app_clone,
                            MeshMessage::FileDecline {
                                transfer_id: tid,
                                reason: "Declined by receiver.".to_string(),
                            },
                        );
                    }
                } else if let Err(e) = crate::file_share::download_file(app_clone.clone(), tid).await {
                    let _ = app_clone.emit("file_share_notice", e);
                }
            });
        }

        MeshMessage::FileDecline { transfer_id, reason } => {
            println!("[file_share] Peer declined {transfer_id}: {reason}");
            let _ = app.emit("file_share_notice", format!("File declined: {reason}"));
        }

        MeshMessage::Bye { device_id } => {
            let _ = app.emit("device_left", &device_id);
            crate::file_share::mark_peer_files_unavailable(app, &device_id);
            let room_snapshot = {
                let state = app.state::<ManagedState>();
                let mut guard = state.0.lock().unwrap();
                guard.peers.remove(&device_id);
                if let Some(room) = &mut guard.current_room {
                    room.devices.retain(|d| d.id != device_id);
                    Some(room.clone())
                } else {
                    None
                }
            };
            if let Some(room) = room_snapshot {
                let _ = app.emit("room_updated", &room);
            }
        }

        MeshMessage::SettingsUpdate { settings } => {
            // Host dropped the room (sent via SETTINGS_UPDATE so existing relays forward it cleanly)
            if settings.room_closed == Some(true) {
                {
                    let state = app.state::<ManagedState>();
                    let mut guard = state.0.lock().unwrap();
                    guard.current_room = None;
                    guard.peers.clear();
                    guard.relay_tx = None;
                    guard.sync_enabled = false;
                    guard.connection_mode = String::new();
                }
                let _ = app.emit("room_dropped", "The host closed the room.");
                return;
            }

            let state = app.state::<ManagedState>();
            let mut guard = state.0.lock().unwrap();
            guard.allowed_content_types = settings.allowed_content_types.clone();
            guard.history_limit = settings.history_limit;
            if let Some(room) = &mut guard.current_room {
                room.max_devices = settings.max_devices;
                room.allowed_content_types = settings.allowed_content_types.clone();
            }
            drop(guard);
            let _ = app.emit("room_settings_updated", &settings);
        }

        _ => {}
    }
}
