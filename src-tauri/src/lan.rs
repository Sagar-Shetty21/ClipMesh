use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use futures_util::{SinkExt, StreamExt};
use mdns_sd::{ServiceDaemon, ServiceEvent, ServiceInfo};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::mpsc;
use tokio_tungstenite::{accept_async, connect_async, tungstenite::Message};
use tauri::{AppHandle, Manager, Emitter};
use serde_json;

use crate::models::{Device, MeshMessage};
use crate::state::ManagedState;
use crate::sync_engine;

const MDNS_SERVICE_TYPE: &str = "_clipmesh._tcp.local.";

// ── mDNS Discovery ─────────────────────────────────────────────────────────

/// Start mDNS advertisement + browsing.  Emits `device_discovered` / `device_lost` events.
pub fn start_discovery(app: AppHandle) {
    tokio::spawn(async move {
        let (device_id, device_name, port) = {
            let state = app.state::<ManagedState>();
            let guard = state.0.lock().unwrap();
            (guard.device_id.clone(), guard.device_name.clone(), guard.ws_port)
        };

        let mdns = match ServiceDaemon::new() {
            Ok(d) => d,
            Err(e) => {
                eprintln!("[lan] mDNS daemon failed: {e}");
                return;
            }
        };

        // Register our own service
        let hostname = format!("{}.local.", gethostname());
        let service = ServiceInfo::new(
            MDNS_SERVICE_TYPE,
            &device_name,
            &hostname,
            "",   // IP resolved automatically
            port,
            None,
        );

        match service {
            Ok(svc) => { let _ = mdns.register(svc); }
            Err(e) => eprintln!("[lan] mDNS register error: {e}"),
        }

        // Browse for peers
        let receiver = match mdns.browse(MDNS_SERVICE_TYPE) {
            Ok(r) => r,
            Err(e) => {
                eprintln!("[lan] mDNS browse failed: {e}");
                return;
            }
        };

        // Mark discovery active
        {
            let state = app.state::<ManagedState>();
            let mut guard = state.0.lock().unwrap();
            guard.discovery_active = true;
        }

        loop {
            // Check if still active
            let active = {
                let state = app.state::<ManagedState>();
                let guard = state.0.lock().unwrap();
                guard.discovery_active
            };
            if !active {
                break;
            }

            while let Ok(event) = receiver.try_recv() {
                match event {
                    ServiceEvent::ServiceResolved(info) => {
                        // Skip ourselves
                        let self_id = {
                            let state = app.state::<ManagedState>();
                            let guard = state.0.lock().unwrap();
                            guard.device_id.clone()
                        };
                        if info.get_fullname().contains(&device_name) {
                            continue;
                        }

                        let addr = info.get_addresses().iter().next()
                            .map(|ip| format!("ws://{}:{}", ip, info.get_port()));

                        let dev = serde_json::json!({
                            "id": info.get_fullname(),
                            "name": info.get_hostname().trim_end_matches(".local."),
                            "address": addr,
                            "platform": "linux",
                            "connectionType": "lan",
                            "syncEnabled": true,
                            "status": "connected"
                        });
                        let _ = app.emit("device_discovered", &dev);
                    }
                    ServiceEvent::ServiceRemoved(_, fullname) => {
                        let _ = app.emit("device_lost", &fullname);
                    }
                    _ => {}
                }
            }

            tokio::time::sleep(Duration::from_millis(500)).await;
        }
    });
}

/// Stop mDNS discovery.
pub fn stop_discovery(app: &AppHandle) {
    let state = app.state::<ManagedState>();
    let mut guard = state.0.lock().unwrap();
    guard.discovery_active = false;
}

// ── WebSocket Server (listen for incoming LAN peers) ───────────────────────

pub fn start_ws_server(app: AppHandle) {
    tokio::spawn(async move {
        let port = {
            let state = app.state::<ManagedState>();
            let guard = state.0.lock().unwrap();
            guard.ws_port
        };

        let addr = format!("0.0.0.0:{port}");
        let listener = match TcpListener::bind(&addr).await {
            Ok(l) => l,
            Err(e) => {
                eprintln!("[lan] WS server bind failed on {addr}: {e}");
                return;
            }
        };
        println!("[lan] WS server listening on {addr}");

        loop {
            match listener.accept().await {
                Ok((stream, peer_addr)) => {
                    let app_clone = app.clone();
                    tokio::spawn(handle_server_connection(app_clone, stream, peer_addr));
                }
                Err(e) => eprintln!("[lan] Accept error: {e}"),
            }
        }
    });
}

async fn handle_server_connection(app: AppHandle, stream: TcpStream, addr: SocketAddr) {
    let ws = match accept_async(stream).await {
        Ok(ws) => ws,
        Err(e) => { eprintln!("[lan] WS handshake failed from {addr}: {e}"); return; }
    };

    let (mut write, mut read) = ws.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<MeshMessage>();

    // Send Hello
    let hello = {
        let state = app.state::<ManagedState>();
        let guard = state.0.lock().unwrap();
        MeshMessage::Hello { device: guard.self_device() }
    };
    if let Ok(json) = serde_json::to_string(&hello) {
        let _ = write.send(Message::Text(json.into())).await;
    }

    // Writer task
    tokio::spawn(async move {
        while let Some(msg) = rx.recv().await {
            if let Ok(json) = serde_json::to_string(&msg) {
                if write.send(Message::Text(json.into())).await.is_err() {
                    break;
                }
            }
        }
    });

    // Reader loop
    let mut peer_id = String::new();
    while let Some(Ok(msg)) = read.next().await {
        if let Message::Text(text) = msg {
            match serde_json::from_str::<MeshMessage>(&text) {
                Ok(MeshMessage::Hello { device }) => {
                    peer_id = device.id.clone();
                    let state = app.state::<ManagedState>();
                    let mut guard = state.0.lock().unwrap();
                    guard.peers.insert(device.id.clone(), tx.clone());
                    drop(guard);
                    sync_engine::handle_incoming(&app, MeshMessage::Hello { device }).await;
                }
                Ok(other) => {
                    sync_engine::handle_incoming(&app, other).await;
                }
                Err(e) => eprintln!("[lan] Parse error: {e}"),
            }
        }
    }

    // Cleanup on disconnect
    if !peer_id.is_empty() {
        let state = app.state::<ManagedState>();
        let mut guard = state.0.lock().unwrap();
        guard.peers.remove(&peer_id);
        drop(guard);
        sync_engine::handle_incoming(&app, MeshMessage::Bye { device_id: peer_id }).await;
    }
}

// ── WebSocket Client (connect TO a discovered LAN peer) ────────────────────

pub fn connect_to_peer(app: AppHandle, address: String, peer_device_id: String) {
    tokio::spawn(async move {
        let url = address.clone();
        let ws_stream = match connect_async(&url).await {
            Ok((ws, _)) => ws,
            Err(e) => {
                eprintln!("[lan] Connect to {url} failed: {e}");
                let _ = app.emit("connection_lost", serde_json::json!({
                    "message": format!("Could not connect to device: {}", e),
                    "type": "peer_unreachable"
                }));
                return;
            }
        };

        let (mut write, mut read) = ws_stream.split();
        let (tx, mut rx) = mpsc::unbounded_channel::<MeshMessage>();

        // Send Hello
        let hello = {
            let state = app.state::<ManagedState>();
            let guard = state.0.lock().unwrap();
            MeshMessage::Hello { device: guard.self_device() }
        };
        if let Ok(json) = serde_json::to_string(&hello) {
            let _ = write.send(Message::Text(json.into())).await;
        }

        // Store peer tx
        {
            let state = app.state::<ManagedState>();
            let mut guard = state.0.lock().unwrap();
            guard.peers.insert(peer_device_id.clone(), tx);
        }

        // Writer task
        tokio::spawn(async move {
            while let Some(msg) = rx.recv().await {
                if let Ok(json) = serde_json::to_string(&msg) {
                    if write.send(Message::Text(json.into())).await.is_err() {
                        break;
                    }
                }
            }
        });

        // Reader loop
        while let Some(Ok(msg)) = read.next().await {
            if let Message::Text(text) = msg {
                if let Ok(parsed) = serde_json::from_str::<MeshMessage>(&text) {
                    sync_engine::handle_incoming(&app, parsed).await;
                }
            }
        }

        // Disconnected
        {
            let state = app.state::<ManagedState>();
            let mut guard = state.0.lock().unwrap();
            guard.peers.remove(&peer_device_id);
        }
        let _ = app.emit("connection_lost", serde_json::json!({
            "message": "Peer disconnected",
            "type": "peer_disconnected"
        }));
    });
}

fn gethostname() -> String {
    std::env::var("HOSTNAME")
        .or_else(|_| {
            let output = std::process::Command::new("hostname").output();
            output.map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        })
        .unwrap_or_else(|_| "clipmesh-device".to_string())
}
