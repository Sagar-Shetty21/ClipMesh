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
    tokio::spawn(async move {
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
            let (changed, sync_enabled, allowed, device_id) = {
                let state = app.state::<ManagedState>();
                let guard = state.0.lock().unwrap();
                let changed = guard.last_clip_hash != hash;
                (
                    changed,
                    guard.sync_enabled,
                    guard.allowed_content_types.clone(),
                    guard.device_id.clone(),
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
            }
        }
    });
}
