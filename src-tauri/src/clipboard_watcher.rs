use std::sync::{Arc, Mutex};
use std::time::Duration;
use arboard::Clipboard;
use sha2::{Sha256, Digest};
use hex;
use tauri::{AppHandle, Manager, Emitter};
use uuid::Uuid;
use chrono::Utc;

use crate::models::{ClipItem, ContentType, MeshMessage};
use crate::state::ManagedState;

/// Spawns the clipboard polling loop in a dedicated Tokio task.
/// Polls every 400 ms; detects changes by SHA-256 hashing the text content.
pub fn start_clipboard_watcher(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut clipboard = match Clipboard::new() {
            Ok(c) => c,
            Err(e) => {
                eprintln!("[clipboard_watcher] Failed to open clipboard: {e}");
                return;
            }
        };

        loop {
            tokio::time::sleep(Duration::from_millis(400)).await;

            // Check loop-prevention flag
            let is_writing = {
                let state = app.state::<ManagedState>();
                let guard = state.0.lock().unwrap();
                guard.is_writing_clipboard
            };
            if is_writing {
                continue;
            }

            // Read current clipboard text
            let text = match clipboard.get_text() {
                Ok(t) if !t.is_empty() => t,
                _ => continue,
            };

            // Hash to detect change
            let hash = {
                let mut hasher = Sha256::new();
                hasher.update(text.as_bytes());
                hex::encode(hasher.finalize())
            };

            // Check if different from last seen
            let (changed, sync_enabled, allowed, device_id, watch_files, has_lan_peers, last_file_sig) = {
                let state = app.state::<ManagedState>();
                let guard = state.0.lock().unwrap();
                let changed = guard.last_clip_hash != hash;
                (
                    changed,
                    guard.sync_enabled,
                    guard.allowed_content_types.clone(),
                    guard.device_id.clone(),
                    guard.file_share_settings.enabled && guard.file_share_settings.watch_clipboard,
                    !guard.peers.is_empty(),
                    guard.last_file_clip_hash.clone(),
                )
            };

            if !changed {
                continue;
            }

            // Update hash
            {
                let state = app.state::<ManagedState>();
                let mut guard = state.0.lock().unwrap();
                guard.last_clip_hash = hash;
            }

            // Detect Ctrl+C file copies directly from clipboard text (works even without wl-paste/xclip)
            if sync_enabled && watch_files && has_lan_peers {
                let file_paths = crate::file_share::extract_copied_file_paths(&text);
                if !file_paths.is_empty() {
                    let sig = crate::file_share::file_selection_signature(&file_paths);
                    if sig != last_file_sig {
                        {
                            let state = app.state::<ManagedState>();
                            state.0.lock().unwrap().last_file_clip_hash = sig;
                        }
                        if let Err(e) = crate::file_share::offer_files(app.clone(), file_paths).await {
                            let _ = app.emit("file_share_notice", e);
                        }
                    }
                    // Do not broadcast the raw file path as a text snippet
                    continue;
                }
            }

            // Content-type check
            if !allowed.contains(&ContentType::Text) {
                continue;
            }

            let item = ClipItem {
                id: Uuid::new_v4().to_string(),
                content_type: ContentType::Text,
                payload: text.clone(),
                source_device_id: device_id.clone(),
                timestamp: Utc::now(),
                file_meta: None,
            };

            // Add to local history
            {
                let state = app.state::<ManagedState>();
                let mut guard = state.0.lock().unwrap();
                guard.add_clip_item(item.clone());
            }

            // Emit to frontend
            let _ = app.emit("clip_item_received", &item);

            // Broadcast to peers (only if sync enabled)
            if sync_enabled {
                crate::sync_engine::broadcast_to_peers(&app, MeshMessage::ClipSync { item });
            } else {
                println!("[clipboard_watcher] Sync disabled — kept clip local only");
            }
        }
    });
}
