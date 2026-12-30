use std::time::Duration;
use futures_util::{SinkExt, StreamExt};
use tokio::sync::mpsc;
use tokio_tungstenite::{connect_async, tungstenite::Message};
use tauri::{AppHandle, Manager, Emitter};
use serde_json;
use rand::Rng;

use crate::models::{MeshMessage, Room, ConnectionMode, RoomSettings};
use crate::state::ManagedState;
use crate::sync_engine;

const RELAY_CONNECT_TIMEOUT: Duration = Duration::from_secs(30);
const RELAY_ACK_TIMEOUT: Duration = Duration::from_secs(15);
const RELAY_PING_INTERVAL: Duration = Duration::from_secs(25);

/// Generate a 6-character alphanumeric room code.
pub fn generate_room_code() -> String {
    const CHARSET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let mut rng = rand::thread_rng();
    (0..6)
        .map(|_| CHARSET[rng.gen_range(0..CHARSET.len())] as char)
        .collect()
}

/// Create a room on the relay server and return the Room.
pub async fn create_room(app: AppHandle, settings: RoomSettings) -> Result<Room, String> {
    let (relay_url, device_id) = {
        let state = app.state::<ManagedState>();
        let guard = state.0.lock().unwrap();
        (guard.relay_url.clone(), guard.device_id.clone())
    };

    let room_code = generate_room_code();
    let self_device = {
        let state = app.state::<ManagedState>();
        let guard = state.0.lock().unwrap();
        guard.self_device()
    };

    // Connect to relay with timeout (Render free tier can take ~20-30s on cold start)
    let ws = tokio::time::timeout(RELAY_CONNECT_TIMEOUT, connect_async(&relay_url))
        .await
        .map_err(|_| "Relay server took too long to respond. It may be waking up — please try again.".to_string())?
        .map_err(|e| {
            eprintln!("[internet] Relay connect error ({relay_url}): {e}");
            format!("Cannot reach relay server: {e}")
        })?;
    let (mut write, mut read) = ws.0.split();

    // Send CREATE_ROOM
    let msg = MeshMessage::CreateRoom {
        room_code: room_code.clone(),
        settings: settings.clone(),
    };
    let json = serde_json::to_string(&msg).map_err(|e| e.to_string())?;
    write.send(Message::Text(json.into())).await
        .map_err(|e| format!("Failed to send CREATE_ROOM: {e}"))?;

    // Wait for Ack with timeout
    match tokio::time::timeout(RELAY_ACK_TIMEOUT, read.next()).await {
        Ok(Some(Ok(Message::Text(text)))) => {
            match serde_json::from_str::<MeshMessage>(&text) {
                Ok(MeshMessage::Ack { .. }) => {}
                Ok(MeshMessage::RoomError { message }) => return Err(message),
                other => return Err(format!("Unexpected response from relay: {other:?}")),
            }
        }
        Err(_) => return Err("Timed out waiting for relay server confirmation.".to_string()),
        _ => return Err("No response from relay server".to_string()),
    }

    // Send Hello after ACK so the relay registers our device info in the room
    let hello = serde_json::to_string(&MeshMessage::Hello {
        device: crate::models::Device { sync_enabled: true, ..self_device.clone() },
    })
    .map_err(|e| e.to_string())?;
    write.send(Message::Text(hello.into())).await.ok();

    let room = Room {
        id: room_code.clone(),
        code: room_code.clone(),
        mode: ConnectionMode::Internet,
        host_device_id: device_id.clone(),
        max_devices: settings.max_devices,
        allowed_content_types: settings.allowed_content_types.clone(),
        devices: vec![crate::models::Device { sync_enabled: true, ..self_device }],
    };

    // Store room + start relay listener task
    {
        let state = app.state::<ManagedState>();
        let mut guard = state.0.lock().unwrap();
        guard.current_room = Some(room.clone());
        guard.connection_mode = "internet".to_string();
        guard.sync_enabled = true;
        guard.allowed_content_types = settings.allowed_content_types;
    }

    let (tx, rx) = mpsc::unbounded_channel::<MeshMessage>();
    let tx_id = tx.clone();
    {
        let state = app.state::<ManagedState>();
        let mut guard = state.0.lock().unwrap();
        guard.relay_tx = Some(tx);
    }

    // Spawn reader + writer tasks for this relay connection
    spawn_relay_tasks(app.clone(), write, read, rx, tx_id);

    Ok(room)
}

/// Join an existing room by code.
pub async fn join_room(app: AppHandle, code: String) -> Result<Room, String> {
    let relay_url = {
        let state = app.state::<ManagedState>();
        let guard = state.0.lock().unwrap();
        guard.relay_url.clone()
    };

    let self_device = {
        let state = app.state::<ManagedState>();
        let guard = state.0.lock().unwrap();
        guard.self_device()
    };

    let ws = tokio::time::timeout(RELAY_CONNECT_TIMEOUT, connect_async(&relay_url))
        .await
        .map_err(|_| "Relay server took too long to respond. It may be waking up — please try again.".to_string())?
        .map_err(|e| {
            eprintln!("[internet] Relay connect error ({relay_url}): {e}");
            format!("Cannot reach relay server: {e}")
        })?;
    let (mut write, mut read) = ws.0.split();

    // Send JOIN_ROOM
    let msg = MeshMessage::JoinRoom {
        room_code: code.clone(),
        device: crate::models::Device { sync_enabled: true, ..self_device.clone() },
    };
    let json = serde_json::to_string(&msg).map_err(|e| e.to_string())?;
    write.send(Message::Text(json.into())).await
        .map_err(|e| format!("Failed to send JOIN_ROOM: {e}"))?;

    // Wait for Ack or error with timeout
    match tokio::time::timeout(RELAY_ACK_TIMEOUT, read.next()).await {
        Ok(Some(Ok(Message::Text(text)))) => {
            match serde_json::from_str::<MeshMessage>(&text) {
                Ok(MeshMessage::Ack { room_code }) => {
                    if room_code != code {
                        return Err("Room code mismatch".to_string());
                    }
                }
                Ok(MeshMessage::RoomError { message }) => return Err(message),
                _ => return Err("Unexpected response from relay".to_string()),
            }
        }
        Err(_) => return Err("Timed out waiting for relay server confirmation.".to_string()),
        _ => return Err("No response from relay server".to_string()),
    }

    let room = Room {
        id: code.clone(),
        code: code.clone(),
        mode: ConnectionMode::Internet,
        host_device_id: String::new(), // host unknown to joiner initially
        max_devices: 5,
        allowed_content_types: vec![
            crate::models::ContentType::Text,
            crate::models::ContentType::Image,
            crate::models::ContentType::Document,
        ],
        devices: vec![crate::models::Device { sync_enabled: true, ..self_device }],
    };

    {
        let state = app.state::<ManagedState>();
        let mut guard = state.0.lock().unwrap();
        guard.current_room = Some(room.clone());
        guard.connection_mode = "internet".to_string();
        guard.sync_enabled = true;
    }

    let (tx, rx) = mpsc::unbounded_channel::<MeshMessage>();
    let tx_id = tx.clone();
    {
        let state = app.state::<ManagedState>();
        let mut guard = state.0.lock().unwrap();
        guard.relay_tx = Some(tx);
    }

    spawn_relay_tasks(app.clone(), write, read, rx, tx_id);

    Ok(room)
}

type WsSink = futures_util::stream::SplitSink<
    tokio_tungstenite::WebSocketStream<
        tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>
    >,
    Message,
>;
type WsStream = futures_util::stream::SplitStream<
    tokio_tungstenite::WebSocketStream<
        tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>
    >,
>;

fn clear_relay_if_current(app: &AppHandle, conn_tx: &mpsc::UnboundedSender<MeshMessage>) -> bool {
    let state = app.state::<ManagedState>();
    let mut guard = state.0.lock().unwrap();
    let is_current = guard
        .relay_tx
        .as_ref()
        .map(|current| current.same_channel(conn_tx))
        .unwrap_or(false);
    if is_current {
        guard.relay_tx = None;
    }
    is_current
}

fn spawn_relay_tasks(
    app: AppHandle,
    mut write: WsSink,
    mut read: WsStream,
    mut rx: mpsc::UnboundedReceiver<MeshMessage>,
    conn_tx: mpsc::UnboundedSender<MeshMessage>,
) {
    let writer_app = app.clone();
    let writer_tx = conn_tx.clone();

    // Writer task: relay_tx → relay WebSocket + periodic Ping keepalive
    tauri::async_runtime::spawn(async move {
        let mut ping_interval = tokio::time::interval(RELAY_PING_INTERVAL);
        ping_interval.tick().await; // consume immediate first tick

        loop {
            tokio::select! {
                maybe_msg = rx.recv() => {
                    match maybe_msg {
                        Some(msg) => {
                            if let Ok(json) = serde_json::to_string(&msg) {
                                if matches!(msg, MeshMessage::ClipSync { .. }) {
                                    println!("[internet] Sending CLIP_SYNC over relay");
                                }
                                if let Err(e) = write.send(Message::Text(json.into())).await {
                                    eprintln!("[internet] Relay write failed: {e}");
                                    clear_relay_if_current(&writer_app, &writer_tx);
                                    break;
                                }
                            }
                        }
                        None => {
                            // Channel dropped (room left/dropped) — close cleanly
                            let _ = write.close().await;
                            break;
                        }
                    }
                }
                _ = ping_interval.tick() => {
                    if let Err(e) = write.send(Message::Ping(Vec::new().into())).await {
                        eprintln!("[internet] Relay keepalive ping failed: {e}");
                        clear_relay_if_current(&writer_app, &writer_tx);
                        break;
                    }
                }
            }
        }
    });

    // Reader task: relay WebSocket → sync_engine
    tauri::async_runtime::spawn(async move {
        while let Some(result) = read.next().await {
            match result {
                Ok(Message::Text(text)) => {
                    match serde_json::from_str::<MeshMessage>(&text) {
                        Ok(msg) => {
                            if matches!(msg, MeshMessage::ClipSync { .. }) {
                                println!("[internet] Received CLIP_SYNC from relay");
                            }
                            sync_engine::handle_incoming(&app, msg).await;
                        }
                        Err(e) => eprintln!("[internet] Parse error: {e} (raw: {text})"),
                    }
                }
                Ok(Message::Close(frame)) => {
                    eprintln!("[internet] Relay closed connection: {frame:?}");
                    if clear_relay_if_current(&app, &conn_tx) {
                        let _ = app.emit("connection_lost", serde_json::json!({
                            "message": "Relay connection closed",
                            "type": "relay_closed"
                        }));
                    }
                    break;
                }
                Err(e) => {
                    eprintln!("[internet] Relay read error: {e}");
                    if clear_relay_if_current(&app, &conn_tx) {
                        let _ = app.emit("connection_lost", serde_json::json!({
                            "message": format!("Relay connection error: {e}"),
                            "type": "relay_closed"
                        }));
                    }
                    break;
                }
                _ => {}
            }
        }
    });
}
