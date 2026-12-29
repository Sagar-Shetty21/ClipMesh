use futures_util::{SinkExt, StreamExt};
use tokio::sync::mpsc;
use tokio_tungstenite::{connect_async, tungstenite::Message};
use tauri::{AppHandle, Manager, Emitter};
use serde_json;
use rand::Rng;

use crate::models::{MeshMessage, Room, ConnectionMode, RoomSettings};
use crate::state::ManagedState;
use crate::sync_engine;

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

    // Connect to relay
    let ws = connect_async(&relay_url).await
        .map_err(|e| format!("Cannot reach relay server: {e}"))?;
    let (mut write, mut read) = ws.0.split();

    // Send CREATE_ROOM
    let msg = MeshMessage::CreateRoom {
        room_code: room_code.clone(),
        settings: settings.clone(),
    };
    let json = serde_json::to_string(&msg).map_err(|e| e.to_string())?;
    write.send(Message::Text(json.into())).await
        .map_err(|e| format!("Failed to send CREATE_ROOM: {e}"))?;

    // Also send Hello so relay knows who we are
    let hello = serde_json::to_string(&MeshMessage::Hello { device: self_device.clone() })
        .map_err(|e| e.to_string())?;
    write.send(Message::Text(hello.into())).await.ok();

    // Wait for Ack
    match read.next().await {
        Some(Ok(Message::Text(text))) => {
            match serde_json::from_str::<MeshMessage>(&text) {
                Ok(MeshMessage::Ack { .. }) => {}
                Ok(MeshMessage::RoomError { message }) => return Err(message),
                _ => {}
            }
        }
        _ => return Err("No response from relay".to_string()),
    }

    let room = Room {
        id: room_code.clone(),
        code: room_code.clone(),
        mode: ConnectionMode::Internet,
        host_device_id: device_id.clone(),
        max_devices: settings.max_devices,
        allowed_content_types: settings.allowed_content_types.clone(),
        devices: vec![self_device],
    };

    // Store room + start relay listener task
    {
        let state = app.state::<ManagedState>();
        let mut guard = state.0.lock().unwrap();
        guard.current_room = Some(room.clone());
        guard.connection_mode = "internet".to_string();
        guard.allowed_content_types = settings.allowed_content_types;
    }

    let (tx, rx) = mpsc::unbounded_channel::<MeshMessage>();
    {
        let state = app.state::<ManagedState>();
        let mut guard = state.0.lock().unwrap();
        guard.relay_tx = Some(tx);
    }

    // Spawn reader + writer tasks for this relay connection
    spawn_relay_tasks(app.clone(), write, read, rx);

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

    let ws = connect_async(&relay_url).await
        .map_err(|e| format!("Cannot reach relay server: {e}"))?;
    let (mut write, mut read) = ws.0.split();

    // Send JOIN_ROOM
    let msg = MeshMessage::JoinRoom {
        room_code: code.clone(),
        device: self_device.clone(),
    };
    let json = serde_json::to_string(&msg).map_err(|e| e.to_string())?;
    write.send(Message::Text(json.into())).await
        .map_err(|e| format!("Failed to send JOIN_ROOM: {e}"))?;

    // Wait for Ack or error
    match read.next().await {
        Some(Ok(Message::Text(text))) => {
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
        devices: vec![self_device],
    };

    {
        let state = app.state::<ManagedState>();
        let mut guard = state.0.lock().unwrap();
        guard.current_room = Some(room.clone());
        guard.connection_mode = "internet".to_string();
    }

    let (tx, rx) = mpsc::unbounded_channel::<MeshMessage>();
    {
        let state = app.state::<ManagedState>();
        let mut guard = state.0.lock().unwrap();
        guard.relay_tx = Some(tx);
    }

    spawn_relay_tasks(app.clone(), write, read, rx);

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

fn spawn_relay_tasks(
    app: AppHandle,
    mut write: WsSink,
    mut read: WsStream,
    mut rx: mpsc::UnboundedReceiver<MeshMessage>,
) {
    // Writer task: relay_tx → relay WebSocket
    tokio::spawn(async move {
        while let Some(msg) = rx.recv().await {
            if let Ok(json) = serde_json::to_string(&msg) {
                if write.send(Message::Text(json.into())).await.is_err() {
                    break;
                }
            }
        }
    });

    // Reader task: relay WebSocket → sync_engine
    tokio::spawn(async move {
        while let Some(result) = read.next().await {
            match result {
                Ok(Message::Text(text)) => {
                    match serde_json::from_str::<MeshMessage>(&text) {
                        Ok(msg) => {
                            sync_engine::handle_incoming(&app, msg).await;
                        }
                        Err(e) => eprintln!("[internet] Parse error: {e}"),
                    }
                }
                Ok(Message::Close(_)) | Err(_) => {
                    let _ = app.emit("connection_lost", serde_json::json!({
                        "message": "Relay connection closed",
                        "type": "relay_closed"
                    }));
                    // Clear relay tx
                    let state = app.state::<ManagedState>();
                    let mut guard = state.0.lock().unwrap();
                    guard.relay_tx = None;
                    break;
                }
                _ => {}
            }
        }
    });
}
