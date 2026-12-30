use std::net::{IpAddr, SocketAddr, UdpSocket};
use std::time::Duration;
use futures_util::{SinkExt, StreamExt};
use mdns_sd::{ServiceDaemon, ServiceEvent, ServiceInfo};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{mpsc, oneshot};
use tokio_tungstenite::{accept_async, connect_async, tungstenite::Message};
use tauri::{AppHandle, Manager, Emitter};
use serde_json;
use uuid::Uuid;

use crate::models::{ApprovalMode, ConnectionMode, Device, MeshMessage, Room};
use crate::state::ManagedState;
use crate::sync_engine;

const MDNS_SERVICE_TYPE: &str = "_clipmesh._tcp.local.";

// ── Local IP Detection ─────────────────────────────────────────────────────

/// Detect the machine's primary local LAN IPv4 address using a UDP route lookup.
/// No packets are actually sent over the network.
pub fn detect_local_ip() -> Option<String> {
    let targets = ["8.8.8.8:80", "1.1.1.1:80", "192.168.1.1:80", "10.0.0.1:80"];
    for target in targets {
        if let Ok(socket) = UdpSocket::bind("0.0.0.0:0") {
            if socket.connect(target).is_ok() {
                if let Ok(addr) = socket.local_addr() {
                    if let IpAddr::V4(ip) = addr.ip() {
                        if !ip.is_loopback() && !ip.is_unspecified() {
                            return Some(ip.to_string());
                        }
                    }
                }
            }
        }
    }
    None
}

/// Normalize a user-entered LAN address like "192.168.1.5", "192.168.1.5:49152",
/// or "ws://192.168.1.5:49152" into a valid ws:// URL.
pub fn normalize_lan_url(raw: &str, default_port: u16) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("Please enter a device IP address or ws:// URL.".to_string());
    }

    if trimmed.starts_with("ws://") || trimmed.starts_with("wss://") {
        return Ok(trimmed.to_string());
    }

    // Handle bracketed IPv6 or host:port vs plain host/IP
    if trimmed.starts_with('[') {
        if trimmed.contains("]:") {
            Ok(format!("ws://{trimmed}"))
        } else {
            Ok(format!("ws://{trimmed}:{default_port}"))
        }
    } else if trimmed.matches(':').count() == 1 {
        Ok(format!("ws://{trimmed}"))
    } else if trimmed.contains(':') {
        Ok(format!("ws://[{trimmed}]:{default_port}"))
    } else {
        Ok(format!("ws://{trimmed}:{default_port}"))
    }
}

fn sanitize_instance_label(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' { c } else { '-' })
        .collect();
    let trimmed = cleaned.trim_matches('-');
    if trimmed.is_empty() { "device".to_string() } else { trimmed.to_string() }
}

fn build_service_info(
    device_id: &str,
    device_name: &str,
    platform: &str,
    port: u16,
) -> Result<ServiceInfo, mdns_sd::Error> {
    let short_id = &device_id[..device_id.len().min(8)];
    let instance_name = format!("{}-{short_id}", sanitize_instance_label(device_name));
    let host_label = sanitize_instance_label(&gethostname());
    let hostname = format!("{host_label}-{short_id}.local.");
    let ip = detect_local_ip().unwrap_or_default();

    let props = [
        ("device_id", device_id),
        ("name", device_name),
        ("platform", platform),
    ];

    let info = ServiceInfo::new(
        MDNS_SERVICE_TYPE,
        &instance_name,
        &hostname,
        ip.as_str(),
        port,
        &props[..],
    )?;

    Ok(info.enable_addr_auto())
}

// ── mDNS Discovery & Advertisement ─────────────────────────────────────────

/// Start mDNS service advertisement so other ClipMesh peers on the LAN can discover us.
/// Keeps a single ServiceDaemon alive inside a dedicated task.
pub fn start_advertisement(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let (device_id, device_name, platform, port) = {
            let state = app.state::<ManagedState>();
            let guard = state.0.lock().unwrap();
            (
                guard.device_id.clone(),
                guard.device_name.clone(),
                guard.platform.clone(),
                guard.ws_port,
            )
        };

        let mdns = match ServiceDaemon::new() {
            Ok(d) => d,
            Err(e) => {
                eprintln!("[lan] mDNS daemon (advertise) failed: {e}");
                return;
            }
        };

        match build_service_info(&device_id, &device_name, &platform, port) {
            Ok(svc) => {
                if let Err(e) = mdns.register(svc) {
                    eprintln!("[lan] mDNS register failed: {e}");
                    return;
                }
                println!("[lan] Advertising {device_name} on port {port} via mDNS");
            }
            Err(e) => {
                eprintln!("[lan] mDNS ServiceInfo error: {e}");
                return;
            }
        }

        // Keep the daemon alive for the lifetime of the app
        loop {
            tokio::time::sleep(Duration::from_secs(60)).await;
        }
    });
}

/// Start (or cleanly restart) mDNS browsing & re-emit cached peers immediately.
/// Emits `device_discovered` / `device_lost` events.
pub fn start_discovery(app: AppHandle) {
    let (gen, cached_peers, self_id, device_name, platform, port) = {
        let state = app.state::<ManagedState>();
        let mut guard = state.0.lock().unwrap();
        guard.discovery_generation = guard.discovery_generation.wrapping_add(1);
        guard.discovery_active = true;
        let cached: Vec<Device> = guard.discovered_peers.values().cloned().collect();
        (
            guard.discovery_generation,
            cached,
            guard.device_id.clone(),
            guard.device_name.clone(),
            guard.platform.clone(),
            guard.ws_port,
        )
    };

    // Immediately re-emit cached peers so clicking Refresh never blanks out the UI
    for peer in cached_peers {
        let _ = app.emit("device_discovered", &peer);
    }

    tauri::async_runtime::spawn(async move {
        let mdns = match ServiceDaemon::new() {
            Ok(d) => d,
            Err(e) => {
                eprintln!("[lan] mDNS daemon failed: {e}");
                let state = app.state::<ManagedState>();
                let mut guard = state.0.lock().unwrap();
                if guard.discovery_generation == gen {
                    guard.discovery_active = false;
                }
                return;
            }
        };

        // Re-register our own service inside this daemon as well (with fresh IP)
        if let Ok(svc) = build_service_info(&self_id, &device_name, &platform, port) {
            let _ = mdns.register(svc);
        }

        // Browse for peers
        let receiver = match mdns.browse(MDNS_SERVICE_TYPE) {
            Ok(r) => r,
            Err(e) => {
                eprintln!("[lan] mDNS browse failed: {e}");
                let state = app.state::<ManagedState>();
                let mut guard = state.0.lock().unwrap();
                if guard.discovery_generation == gen {
                    guard.discovery_active = false;
                }
                return;
            }
        };

        let mut fullname_to_id = std::collections::HashMap::<String, String>::new();

        loop {
            let still_current = {
                let state = app.state::<ManagedState>();
                let guard = state.0.lock().unwrap();
                guard.discovery_active && guard.discovery_generation == gen
            };
            if !still_current {
                let _ = mdns.stop_browse(MDNS_SERVICE_TYPE);
                let _ = mdns.shutdown();
                break;
            }

            while let Ok(event) = receiver.try_recv() {
                match event {
                    ServiceEvent::ServiceResolved(info) => {
                        let peer_id = info
                            .get_property_val_str("device_id")
                            .map(|s| s.to_string())
                            .unwrap_or_else(|| info.get_fullname().to_string());

                        // Skip ourselves accurately by device_id
                        if peer_id == self_id {
                            continue;
                        }

                        // Prefer non-loopback IPv4, fallback to properly bracketed IPv6
                        let chosen_ip = info
                            .get_addresses()
                            .iter()
                            .find(|ip| matches!(ip, IpAddr::V4(v4) if !v4.is_loopback()))
                            .or_else(|| info.get_addresses().iter().find(|ip| ip.is_ipv4()))
                            .or_else(|| info.get_addresses().iter().next());

                        let Some(ip) = chosen_ip else {
                            continue;
                        };

                        let addr = match ip {
                            IpAddr::V4(v4) => format!("ws://{v4}:{}", info.get_port()),
                            IpAddr::V6(v6) => format!("ws://[{v6}]:{}", info.get_port()),
                        };

                        let peer_name = info
                            .get_property_val_str("name")
                            .map(|s| s.to_string())
                            .unwrap_or_else(|| {
                                info.get_hostname()
                                    .trim_end_matches(".local.")
                                    .trim_end_matches('.')
                                    .to_string()
                            });

                        let peer_platform = match info
                            .get_property_val_str("platform")
                            .unwrap_or("linux")
                        {
                            "windows" => crate::models::Platform::Windows,
                            "macos" => crate::models::Platform::Macos,
                            _ => crate::models::Platform::Linux,
                        };

                        let dev = Device {
                            id: peer_id.clone(),
                            name: peer_name,
                            platform: peer_platform,
                            connection_type: crate::models::ConnectionType::Lan,
                            sync_enabled: true,
                            status: crate::models::DeviceStatus::Connected,
                            address: Some(addr),
                        };

                        fullname_to_id.insert(info.get_fullname().to_string(), peer_id.clone());
                        {
                            let state = app.state::<ManagedState>();
                            state.0.lock().unwrap().discovered_peers.insert(peer_id.clone(), dev.clone());
                        }
                        let _ = app.emit("device_discovered", &dev);
                    }
                    ServiceEvent::ServiceRemoved(_, fullname) => {
                        let id = fullname_to_id.remove(&fullname).unwrap_or(fullname);
                        {
                            let state = app.state::<ManagedState>();
                            state.0.lock().unwrap().discovered_peers.remove(&id);
                        }
                        let _ = app.emit("device_lost", &id);
                    }
                    _ => {}
                }
            }

            tokio::time::sleep(Duration::from_millis(350)).await;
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
    tauri::async_runtime::spawn(async move {
        let preferred_port = {
            let state = app.state::<ManagedState>();
            let guard = state.0.lock().unwrap();
            guard.ws_port
        };

        let listener = match TcpListener::bind(format!("0.0.0.0:{preferred_port}")).await {
            Ok(l) => l,
            Err(e) => {
                eprintln!("[lan] Preferred port {preferred_port} unavailable ({e}), picking free port…");
                match TcpListener::bind("0.0.0.0:0").await {
                    Ok(l) => l,
                    Err(e2) => {
                        eprintln!("[lan] WS server bind failed: {e2}");
                        return;
                    }
                }
            }
        };

        if let Ok(local_addr) = listener.local_addr() {
            let actual_port = local_addr.port();
            {
                let state = app.state::<ManagedState>();
                let mut guard = state.0.lock().unwrap();
                guard.ws_port = actual_port;
            }
            println!("[lan] WS server listening on 0.0.0.0:{actual_port}");
        }

        // Start mDNS advertisement AND background discovery right after binding the port
        start_advertisement(app.clone());
        start_discovery(app.clone());

        loop {
            match listener.accept().await {
                Ok((stream, peer_addr)) => {
                    let app_clone = app.clone();
                    tauri::async_runtime::spawn(handle_server_connection(
                        app_clone,
                        stream,
                        peer_addr,
                    ));
                }
                Err(e) => eprintln!("[lan] Accept error: {e}"),
            }
        }
    });
}

async fn handle_server_connection(app: AppHandle, stream: TcpStream, addr: SocketAddr) {
    let ws = match accept_async(stream).await {
        Ok(ws) => ws,
        Err(e) => {
            eprintln!("[lan] WS handshake failed from {addr}: {e}");
            return;
        }
    };

    let (mut write, mut read) = ws.split();

    // 1. Wait for peer's initial Hello
    let peer_device = match tokio::time::timeout(Duration::from_secs(5), read.next()).await {
        Ok(Some(Ok(Message::Text(text)))) => match serde_json::from_str::<MeshMessage>(&text) {
            Ok(MeshMessage::Hello { device }) => device,
            _ => {
                let _ = write.close().await;
                return;
            }
        },
        _ => {
            let _ = write.close().await;
            return;
        }
    };

    // 2. Check approval mode
    let (approval_mode, is_known, already_connected) = {
        let state = app.state::<ManagedState>();
        let guard = state.0.lock().unwrap();
        (
            guard.approval_mode.clone(),
            guard.is_trusted(&peer_device.id),
            guard.peers.contains_key(&peer_device.id),
        )
    };

    let needs_prompt = if already_connected {
        false
    } else {
        match approval_mode {
            ApprovalMode::AutoAccept => false,
            ApprovalMode::KnownOnly => !is_known,
            ApprovalMode::AlwaysPrompt => true,
        }
    };

    if needs_prompt {
        let request_id = Uuid::new_v4().to_string();
        let (decision_tx, decision_rx) = oneshot::channel::<bool>();
        {
            let state = app.state::<ManagedState>();
            let mut guard = state.0.lock().unwrap();
            guard.pending_pair_requests.insert(request_id.clone(), decision_tx);
        }

        let _ = app.emit("pair_request", serde_json::json!({
            "requestId": request_id,
            "device": peer_device,
            "address": addr.ip().to_string(),
            "isKnown": is_known,
        }));

        let decision = tokio::time::timeout(Duration::from_secs(60), decision_rx).await;

        // Ensure cleanup in case of timeout
        {
            let state = app.state::<ManagedState>();
            let mut guard = state.0.lock().unwrap();
            guard.pending_pair_requests.remove(&request_id);
        }

        match decision {
            Ok(Ok(true)) => {
                // Approved!
            }
            Ok(Ok(false)) => {
                let rej = MeshMessage::PairRejected {
                    reason: "Connection request was declined by the other device.".to_string(),
                };
                if let Ok(json) = serde_json::to_string(&rej) {
                    let _ = write.send(Message::Text(json.into())).await;
                }
                let _ = write.close().await;
                return;
            }
            _ => {
                let _ = app.emit("pair_request_expired", &request_id);
                let rej = MeshMessage::PairRejected {
                    reason: "Connection request timed out waiting for approval.".to_string(),
                };
                if let Ok(json) = serde_json::to_string(&rej) {
                    let _ = write.send(Message::Text(json.into())).await;
                }
                let _ = write.close().await;
                return;
            }
        }
    }

    // 3. Accepted! Remember trusted device, register peer, send PairAccepted
    let (tx, mut rx) = mpsc::unbounded_channel::<MeshMessage>();
    let peer_id = peer_device.id.clone();

    let (accepted_self, room_snapshot, trusted_snapshot) = {
        let state = app.state::<ManagedState>();
        let mut guard = state.0.lock().unwrap();
        guard.record_trusted_device(&peer_device);
        guard.peers.insert(peer_id.clone(), tx.clone());
        guard.connection_mode = "local".to_string();
        guard.sync_enabled = true;

        let self_dev = guard.self_device();
        if guard.current_room.is_none() {
            let room = Room {
                id: format!("lan-{}", &guard.device_id[..guard.device_id.len().min(8)]),
                code: String::new(),
                mode: ConnectionMode::Local,
                host_device_id: guard.device_id.clone(),
                max_devices: 5,
                allowed_content_types: guard.allowed_content_types.clone(),
                devices: vec![self_dev.clone()],
            };
            guard.current_room = Some(room);
        }
        if let Some(room) = &mut guard.current_room {
            if let Some(existing_self) = room.devices.iter_mut().find(|d| d.id == self_dev.id) {
                existing_self.sync_enabled = true;
                existing_self.name = self_dev.name.clone();
            }
            if let Some(existing_peer) = room.devices.iter_mut().find(|d| d.id == peer_device.id) {
                existing_peer.sync_enabled = peer_device.sync_enabled;
                existing_peer.name = peer_device.name.clone();
            } else {
                room.devices.push(peer_device.clone());
            }
        }
        (self_dev, guard.current_room.clone(), guard.trusted_devices.clone())
    };
    crate::save_trusted_devices(&app, &trusted_snapshot);

    let accepted = MeshMessage::PairAccepted { device: accepted_self };
    if let Ok(json) = serde_json::to_string(&accepted) {
        if write.send(Message::Text(json.into())).await.is_err() {
            let state = app.state::<ManagedState>();
            state.0.lock().unwrap().peers.remove(&peer_id);
            return;
        }
    }

    if let Some(room) = room_snapshot {
        let _ = app.emit("room_updated", &room);
    }
    let _ = app.emit("device_joined", &peer_device);
    let _ = app.emit("trusted_devices_updated", &trusted_snapshot);

    // Writer task
    tauri::async_runtime::spawn(async move {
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
            match serde_json::from_str::<MeshMessage>(&text) {
                Ok(MeshMessage::Hello { device }) => {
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
    {
        let state = app.state::<ManagedState>();
        let mut guard = state.0.lock().unwrap();
        guard.peers.remove(&peer_id);
    }
    sync_engine::handle_incoming(&app, MeshMessage::Bye { device_id: peer_id }).await;
}

// ── WebSocket Client (connect TO a LAN peer and await approval) ────────────

pub async fn connect_to_peer(
    app: AppHandle,
    address: String,
    fallback_peer_id: String,
    peer_name: Option<String>,
) -> Result<Room, String> {
    let default_port = {
        let state = app.state::<ManagedState>();
        let guard = state.0.lock().unwrap();
        guard.ws_port
    };
    let url = normalize_lan_url(&address, default_port)?;
    let display_name = peer_name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            address
                .trim()
                .trim_start_matches("ws://")
                .trim_start_matches("wss://")
                .to_string()
        });

    // Short-circuit if already connected to this peer (by id or address)
    {
        let state = app.state::<ManagedState>();
        let guard = state.0.lock().unwrap();
        if let Some(room) = &guard.current_room {
            let already = room.devices.iter().any(|d| {
                d.id != guard.device_id
                    && (d.id == fallback_peer_id
                        || d.address.as_deref().map(|a| a.trim_end_matches('/'))
                            == Some(url.trim_end_matches('/')))
            });
            if already && (guard.peers.contains_key(&fallback_peer_id)
                || room.devices.iter().any(|d| {
                    d.address.as_deref().map(|a| a.trim_end_matches('/'))
                        == Some(url.trim_end_matches('/'))
                        && guard.peers.contains_key(&d.id)
                }))
            {
                return Ok(room.clone());
            }
        }
    }

    let connect_res = tokio::time::timeout(
        Duration::from_secs(6),
        connect_async(&url),
    )
    .await
    .map_err(|_| format!("Timed out connecting to {display_name}. Check that it is online and on the same network."))?;

    let (ws_stream, _) = connect_res
        .map_err(|e| {
            eprintln!("[lan] Connect to {display_name} ({url}) failed: {e}");
            format!("Could not connect to {display_name}. Check that it is online and reachable.")
        })?;

    let (mut write, mut read) = ws_stream.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<MeshMessage>();

    // Send our Hello (mark sync_enabled = true so the host immediately shows us as Syncing Live)
    let self_device = {
        let state = app.state::<ManagedState>();
        let mut guard = state.0.lock().unwrap();
        guard.connection_mode = "local".to_string();
        let mut dev = guard.self_device();
        dev.sync_enabled = true;
        dev
    };
    let hello_json = serde_json::to_string(&MeshMessage::Hello {
        device: self_device.clone(),
    })
    .map_err(|e| e.to_string())?;
    write
        .send(Message::Text(hello_json.into()))
        .await
        .map_err(|e| format!("Failed to send handshake: {e}"))?;

    // Wait for PairAccepted / PairRejected (up to 65s while other device prompts user)
    let peer_device = match tokio::time::timeout(Duration::from_secs(65), read.next()).await {
        Ok(Some(Ok(Message::Text(text)))) => match serde_json::from_str::<MeshMessage>(&text) {
            Ok(MeshMessage::PairAccepted { device }) => Device {
                address: Some(url.clone()),
                ..device
            },
            Ok(MeshMessage::PairRejected { reason }) => {
                let _ = write.close().await;
                return Err(reason);
            }
            // Compatibility with older peers that still reply with plain Hello
            Ok(MeshMessage::Hello { device }) => Device {
                address: Some(url.clone()),
                ..device
            },
            _ => {
                let _ = write.close().await;
                return Err("Unexpected response from peer device.".to_string());
            }
        },
        Ok(Some(Ok(Message::Close(_)))) | Ok(None) => {
            return Err(format!("{display_name} closed the connection."));
        }
        Ok(Some(Err(e))) => {
            eprintln!("[lan] Handshake error with {display_name} ({url}): {e}");
            return Err(format!("Connection error with {display_name}."));
        }
        Err(_) => {
            let _ = write.close().await;
            return Err(format!("Timed out waiting for approval from {display_name}."));
        }
        _ => {
            return Err(format!("Unexpected response from {display_name}."));
        }
    };

    let peer_id = peer_device.id.clone();

    // Update app state, remember trusted device, & build/update local room
    let (room, trusted_snapshot) = {
        let state = app.state::<ManagedState>();
        let mut guard = state.0.lock().unwrap();
        guard.record_trusted_device(&peer_device);
        guard.peers.insert(peer_id.clone(), tx);
        guard.connection_mode = "local".to_string();
        guard.sync_enabled = true;

        let room = if let Some(existing) = &mut guard.current_room {
            if let Some(d) = existing.devices.iter_mut().find(|d| d.id == peer_device.id) {
                d.address = peer_device.address.clone();
                d.name = peer_device.name.clone();
                d.sync_enabled = true;
            } else {
                existing.devices.push(peer_device.clone());
            }
            existing.clone()
        } else {
            let new_room = Room {
                id: peer_id.clone(),
                code: String::new(),
                mode: ConnectionMode::Local,
                host_device_id: peer_id.clone(),
                max_devices: 5,
                allowed_content_types: guard.allowed_content_types.clone(),
                devices: vec![
                    Device { sync_enabled: true, ..self_device },
                    peer_device.clone(),
                ],
            };
            guard.current_room = Some(new_room.clone());
            new_room
        };
        (room, guard.trusted_devices.clone())
    };
    crate::save_trusted_devices(&app, &trusted_snapshot);

    let _ = app.emit("room_updated", &room);
    let _ = app.emit("device_joined", &peer_device);
    let _ = app.emit("trusted_devices_updated", &trusted_snapshot);

    // Writer task
    tauri::async_runtime::spawn(async move {
        while let Some(msg) = rx.recv().await {
            if let Ok(json) = serde_json::to_string(&msg) {
                if write.send(Message::Text(json.into())).await.is_err() {
                    break;
                }
            }
        }
    });

    // Reader task
    let app_clone = app.clone();
    tauri::async_runtime::spawn(async move {
        while let Some(result) = read.next().await {
            match result {
                Ok(Message::Text(text)) => {
                    if let Ok(parsed) = serde_json::from_str::<MeshMessage>(&text) {
                        sync_engine::handle_incoming(&app_clone, parsed).await;
                    }
                }
                Ok(Message::Close(_)) | Err(_) => break,
                _ => {}
            }
        }

        // Cleanup on disconnect
        let remaining_peers = {
            let state = app_clone.state::<ManagedState>();
            let mut guard = state.0.lock().unwrap();
            guard.peers.remove(&peer_id);
            guard.peers.len()
        };
        sync_engine::handle_incoming(&app_clone, MeshMessage::Bye { device_id: peer_id }).await;

        if remaining_peers == 0 {
            let _ = app_clone.emit("connection_lost", serde_json::json!({
                "message": "Peer disconnected",
                "type": "peer_disconnected"
            }));
        }
    });

    Ok(room)
}

fn gethostname() -> String {
    std::env::var("HOSTNAME")
        .or_else(|_| {
            let output = std::process::Command::new("hostname").output();
            output.map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        })
        .unwrap_or_else(|_| "clipmesh-device".to_string())
}
