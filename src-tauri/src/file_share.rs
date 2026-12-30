use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use chrono::Utc;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager};
use tokio::fs::{self, File};
use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use uuid::Uuid;

use crate::lan;
use crate::models::{
    ClipItem, ContentType, FileCategory, FileMeta, FileShareSettings, FileTransferStatus,
    MeshMessage,
};
use crate::state::{ManagedState, SharedFileEntry};
use crate::sync_engine;

const STREAM_CHUNK_SIZE: usize = 64 * 1024; // 64 KB chunks → flat RAM even on multi-GB files
const MAX_HEADER_BYTES: usize = 16 * 1024;

// ── Path, Filename & Category Helpers ──────────────────────────────────────

pub fn default_save_dir() -> String {
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .unwrap_or_else(|_| ".".to_string());
    Path::new(&home)
        .join("Downloads")
        .join("ClipMesh")
        .to_string_lossy()
        .to_string()
}

/// Strip directory components, control chars, and path traversal sequences.
pub fn sanitize_filename(raw: &str) -> String {
    let base = raw
        .rsplit(|c| c == '/' || c == '\\')
        .next()
        .unwrap_or("file");
    let cleaned: String = base
        .chars()
        .filter(|c| !c.is_control() && !matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*'))
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        return "file".to_string();
    }
    if trimmed.len() > 180 {
        let ext = Path::new(trimmed)
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("");
        if !ext.is_empty() && ext.len() <= 16 {
            let stem_max = 179 - ext.len();
            let stem: String = trimmed.chars().take(stem_max).collect();
            return format!("{stem}.{ext}");
        }
        return trimmed.chars().take(180).collect();
    }
    trimmed.to_string()
}

/// Pick a unique destination path inside `dir`, e.g. `report (1).pdf` if `report.pdf` exists.
fn unique_dest_path(dir: &Path, safe_name: &str) -> PathBuf {
    let candidate = dir.join(safe_name);
    if !candidate.exists() {
        return candidate;
    }
    let path = Path::new(safe_name);
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("file");
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("");
    for i in 1..10_000 {
        let name = if ext.is_empty() {
            format!("{stem} ({i})")
        } else {
            format!("{stem} ({i}).{ext}")
        };
        let next = dir.join(name);
        if !next.exists() {
            return next;
        }
    }
    dir.join(format!("{}-{safe_name}", &Uuid::new_v4().to_string()[..8]))
}

pub fn classify_file(file_name: &str) -> (FileCategory, String, String) {
    let ext = Path::new(file_name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    let category = match ext.as_str() {
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "svg" | "bmp" | "ico" | "heic" | "avif" => {
            FileCategory::Image
        }
        "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "odt" | "ods" | "odp"
        | "txt" | "md" | "rtf" | "csv" => FileCategory::Document,
        "zip" | "tar" | "gz" | "tgz" | "bz2" | "xz" | "7z" | "rar" => FileCategory::Archive,
        "mp3" | "wav" | "flac" | "aac" | "ogg" | "m4a" | "opus" | "mp4" | "mov" | "mkv"
        | "webm" | "avi" | "m4v" => FileCategory::Media,
        "json" | "yaml" | "yml" | "toml" | "xml" | "sql" | "log" | "rs" | "ts" | "tsx"
        | "js" | "jsx" | "py" | "go" | "java" | "c" | "cpp" | "h" | "cs" | "html" | "css"
        | "sh" | "env" | "ini" => FileCategory::Code,
        _ => FileCategory::Other,
    };

    let mime = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "avif" => "image/avif",
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mov" => "video/quicktime",
        "mkv" => "video/x-matroska",
        "avi" => "video/x-msvideo",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "flac" => "audio/flac",
        "ogg" | "opus" => "audio/ogg",
        "m4a" | "aac" => "audio/mp4",
        "pdf" => "application/pdf",
        "json" => "application/json",
        "txt" | "md" | "log" | "csv" | "rs" | "ts" | "tsx" | "js" | "jsx" | "py" => "text/plain",
        "zip" => "application/zip",
        _ => "application/octet-stream",
    }
    .to_string();

    (category, ext, mime)
}

pub fn format_bytes(bytes: u64) -> String {
    const KB: f64 = 1024.0;
    const MB: f64 = KB * 1024.0;
    const GB: f64 = MB * 1024.0;
    let b = bytes as f64;
    if b >= GB {
        format!("{:.2} GB", b / GB)
    } else if b >= MB {
        format!("{:.1} MB", b / MB)
    } else if b >= KB {
        format!("{:.0} KB", b / KB)
    } else {
        format!("{bytes} B")
    }
}

pub fn is_category_allowed(settings: &FileShareSettings, category: &FileCategory) -> bool {
    settings.enabled && settings.categories.allows(category)
}

pub fn check_size_allowed(settings: &FileShareSettings, size_bytes: u64) -> Result<(), String> {
    if settings.max_file_size_mb == 0 {
        return Ok(());
    }
    let max_bytes = settings.max_file_size_mb.saturating_mul(1024 * 1024);
    if size_bytes > max_bytes {
        return Err(format!(
            "File size ({}) exceeds your {} MB limit.",
            format_bytes(size_bytes),
            settings.max_file_size_mb
        ));
    }
    Ok(())
}

async fn compute_sha256_streaming(path: &Path) -> Result<String, String> {
    let mut file = File::open(path)
        .await
        .map_err(|e| format!("Could not open file: {e}"))?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; STREAM_CHUNK_SIZE];
    loop {
        let n = file
            .read(&mut buf)
            .await
            .map_err(|e| format!("Failed reading file: {e}"))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

// ── Settings Persistence ───────────────────────────────────────────────────

pub fn load_settings(app: &AppHandle) -> FileShareSettings {
    let config_dir = app
        .path()
        .app_config_dir()
        .unwrap_or_else(|_| PathBuf::from("."));
    let path = config_dir.join("file_share_settings.json");
    let mut settings: FileShareSettings = std::fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default();
    if settings.save_dir.trim().is_empty() {
        settings.save_dir = default_save_dir();
    }
    settings
}

pub fn save_settings(app: &AppHandle, settings: &FileShareSettings) {
    let config_dir = app
        .path()
        .app_config_dir()
        .unwrap_or_else(|_| PathBuf::from("."));
    let _ = std::fs::create_dir_all(&config_dir);
    if let Ok(json) = serde_json::to_string_pretty(settings) {
        let _ = std::fs::write(config_dir.join("file_share_settings.json"), json);
    }
}

// ── Local LAN HTTP File Server (Tokenized + Loopback Previews + Range) ─────

pub fn start_file_server(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let preferred_port = {
            let state = app.state::<ManagedState>();
            let guard = state.0.lock().unwrap();
            guard.file_http_port
        };

        let listener = match TcpListener::bind(format!("0.0.0.0:{preferred_port}")).await {
            Ok(l) => l,
            Err(e) => {
                eprintln!("[file_share] Port {preferred_port} busy ({e}), picking free port…");
                match TcpListener::bind("0.0.0.0:0").await {
                    Ok(l) => l,
                    Err(e2) => {
                        eprintln!("[file_share] HTTP file server bind failed: {e2}");
                        return;
                    }
                }
            }
        };

        if let Ok(addr) = listener.local_addr() {
            let actual_port = addr.port();
            {
                let state = app.state::<ManagedState>();
                state.0.lock().unwrap().file_http_port = actual_port;
            }
            println!("[file_share] HTTP file server listening on 0.0.0.0:{actual_port}");
        }

        loop {
            match listener.accept().await {
                Ok((stream, peer_addr)) => {
                    let app_clone = app.clone();
                    tauri::async_runtime::spawn(handle_http_client(app_clone, stream, peer_addr));
                }
                Err(e) => eprintln!("[file_share] Accept error: {e}"),
            }
        }
    });
}

async fn write_http_error(stream: &mut TcpStream, code: u16, reason: &str, body: &str) {
    let resp = format!(
        "HTTP/1.1 {code} {reason}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(resp.as_bytes()).await;
}

fn parse_range_header(range_val: &str, total_len: u64) -> Option<(u64, u64)> {
    let spec = range_val.trim().strip_prefix("bytes=")?;
    let (start_s, end_s) = spec.split_once('-')?;
    if total_len == 0 {
        return None;
    }
    if start_s.is_empty() {
        let suffix: u64 = end_s.parse().ok()?;
        let start = total_len.saturating_sub(suffix);
        return Some((start, total_len - 1));
    }
    let start: u64 = start_s.parse().ok()?;
    let end: u64 = if end_s.is_empty() {
        total_len - 1
    } else {
        end_s.parse::<u64>().ok()?.min(total_len - 1)
    };
    if start > end || start >= total_len {
        return None;
    }
    Some((start, end))
}

async fn stream_file_response(
    stream: &mut TcpStream,
    path: &Path,
    mime_type: &str,
    range_header: Option<&str>,
    head_only: bool,
    download_name: Option<&str>,
) {
    let meta = match fs::metadata(path).await {
        Ok(m) if m.is_file() => m,
        _ => {
            write_http_error(stream, 404, "Not Found", "Source file not found or moved.").await;
            return;
        }
    };
    let total_len = meta.len();

    let (status_line, start, end) = match range_header.and_then(|r| parse_range_header(r, total_len)) {
        Some((s, e)) => ("HTTP/1.1 206 Partial Content", s, e),
        None => ("HTTP/1.1 200 OK", 0, total_len.saturating_sub(1)),
    };
    let content_len = if total_len == 0 { 0 } else { end - start + 1 };

    let mut headers = format!(
        "{status_line}\r\nContent-Type: {mime_type}\r\nContent-Length: {content_len}\r\nAccept-Ranges: bytes\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store\r\n"
    );
    if status_line.contains("206") {
        headers.push_str(&format!("Content-Range: bytes {start}-{end}/{total_len}\r\n"));
    }
    if let Some(name) = download_name {
        let safe = sanitize_filename(name).replace('"', "'");
        headers.push_str(&format!("Content-Disposition: inline; filename=\"{safe}\"\r\n"));
    }
    headers.push_str("Connection: close\r\n\r\n");

    if stream.write_all(headers.as_bytes()).await.is_err() || head_only || content_len == 0 {
        return;
    }

    let mut file = match File::open(path).await {
        Ok(f) => f,
        Err(_) => return,
    };
    if start > 0 && file.seek(std::io::SeekFrom::Start(start)).await.is_err() {
        return;
    }

    let mut remaining = content_len;
    let mut buf = vec![0u8; STREAM_CHUNK_SIZE];
    while remaining > 0 {
        let to_read = (remaining as usize).min(buf.len());
        match file.read(&mut buf[..to_read]).await {
            Ok(0) => break,
            Ok(n) => {
                if stream.write_all(&buf[..n]).await.is_err() {
                    break;
                }
                remaining -= n as u64;
            }
            Err(_) => break,
        }
    }
}

async fn handle_http_client(app: AppHandle, mut stream: TcpStream, peer_addr: SocketAddr) {
    // Read HTTP request headers up to \r\n\r\n
    let mut req_buf = Vec::<u8>::with_capacity(1024);
    let mut tmp = [0u8; 1024];
    let header_end = loop {
        match tokio::time::timeout(Duration::from_secs(10), stream.read(&mut tmp)).await {
            Ok(Ok(0)) | Err(_) => return,
            Ok(Ok(n)) => {
                req_buf.extend_from_slice(&tmp[..n]);
                if let Some(pos) = req_buf.windows(4).position(|w| w == b"\r\n\r\n") {
                    break pos;
                }
                if req_buf.len() > MAX_HEADER_BYTES {
                    write_http_error(&mut stream, 431, "Request Header Fields Too Large", "").await;
                    return;
                }
            }
            Ok(Err(_)) => return,
        }
    };

    let header_str = String::from_utf8_lossy(&req_buf[..header_end]);
    let mut lines = header_str.lines();
    let request_line = match lines.next() {
        Some(l) => l,
        None => return,
    };
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("");
    if method != "GET" && method != "HEAD" {
        write_http_error(&mut stream, 405, "Method Not Allowed", "").await;
        return;
    }

    let mut range_header: Option<String> = None;
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            if k.trim().eq_ignore_ascii_case("range") {
                range_header = Some(v.trim().to_string());
            }
        }
    }

    let path_only = target.split('?').next().unwrap_or(target);

    if let Some(token) = path_only.strip_prefix("/files/") {
        let lookup = {
            let state = app.state::<ManagedState>();
            let guard = state.0.lock().unwrap();
            let entry = guard.shared_files.get(token).cloned();
            let allowed = entry
                .as_ref()
                .map(|e| is_category_allowed(&guard.file_share_settings, &e.category))
                .unwrap_or(false);
            (entry, allowed)
        };

        let Some(entry) = lookup.0 else {
            write_http_error(&mut stream, 404, "Not Found", "File offer not found or expired.").await;
            return;
        };
        if !lookup.1 {
            write_http_error(
                &mut stream,
                403,
                "Forbidden",
                "Sender disabled sharing for this file type.",
            )
            .await;
            return;
        }

        // Verify file size hasn't changed dramatically
        if let Ok(m) = fs::metadata(&entry.path).await {
            if m.len() != entry.size_bytes {
                write_http_error(&mut stream, 404, "Not Found", "Source file was modified.").await;
                return;
            }
        }

        stream_file_response(
            &mut stream,
            Path::new(&entry.path),
            &entry.mime_type,
            range_header.as_deref(),
            method == "HEAD",
            Some(&entry.file_name),
        )
        .await;
    } else if let Some(preview_id) = path_only.strip_prefix("/local/") {
        // Strictly loopback-only for WebView local image/video previews
        if !peer_addr.ip().is_loopback() {
            write_http_error(&mut stream, 403, "Forbidden", "Loopback only.").await;
            return;
        }
        let preview = {
            let state = app.state::<ManagedState>();
            let guard = state.0.lock().unwrap();
            guard.local_previews.get(preview_id).cloned()
        };
        let Some((path, mime)) = preview else {
            write_http_error(&mut stream, 404, "Not Found", "Preview not found.").await;
            return;
        };
        stream_file_response(
            &mut stream,
            Path::new(&path),
            &mime,
            range_header.as_deref(),
            method == "HEAD",
            None,
        )
        .await;
    } else {
        write_http_error(&mut stream, 404, "Not Found", "").await;
    }
}

// ── Sending Files (Button / Drag & Drop / Clipboard) ───────────────────────

pub async fn offer_files(app: AppHandle, paths: Vec<String>) -> Result<Vec<ClipItem>, String> {
    if paths.is_empty() {
        return Ok(Vec::new());
    }

    let (settings, lan_peer_count, self_id, file_port, conn_mode) = {
        let state = app.state::<ManagedState>();
        let guard = state.0.lock().unwrap();
        (
            guard.file_share_settings.clone(),
            guard.peers.len(),
            guard.device_id.clone(),
            guard.file_http_port,
            guard.connection_mode.clone(),
        )
    };

    if conn_mode == "internet" && lan_peer_count == 0 {
        return Err("File sharing currently works over local Wi-Fi only.".to_string());
    }
    if lan_peer_count == 0 {
        return Err("Connect to a device on Wi-Fi before sending files.".to_string());
    }
    if !settings.enabled {
        return Err("File sharing is disabled in Settings.".to_string());
    }

    let sender_ip = lan::detect_local_ip()
        .ok_or_else(|| "Could not determine local LAN IP address for file transfer.".to_string())?;

    let mut offered = Vec::new();
    let mut errors = Vec::new();

    for raw_path in paths {
        let path = PathBuf::from(&raw_path);
        let meta = match fs::metadata(&path).await {
            Ok(m) if m.is_file() => m,
            Ok(_) => {
                errors.push(format!(
                    "{}: folders are not supported yet.",
                    path.file_name().and_then(|s| s.to_str()).unwrap_or(&raw_path)
                ));
                continue;
            }
            Err(e) => {
                errors.push(format!("Cannot access file: {e}"));
                continue;
            }
        };

        let file_name = sanitize_filename(
            path.file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("file"),
        );
        let (category, extension, mime_type) = classify_file(&file_name);

        if !settings.categories.allows(&category) {
            errors.push(format!(
                "{file_name}: {:?} files are disabled in Settings.",
                category
            ));
            continue;
        }

        let size_bytes = meta.len();
        if let Err(msg) = check_size_allowed(&settings, size_bytes) {
            errors.push(format!("{file_name}: {msg}"));
            continue;
        }

        let sha256 = match compute_sha256_streaming(&path).await {
            Ok(h) => h,
            Err(e) => {
                errors.push(format!("{file_name}: {e}"));
                continue;
            }
        };

        let transfer_id = Uuid::new_v4().to_string();
        let token = Uuid::new_v4().simple().to_string();
        let preview_id = format!("prev-{}", Uuid::new_v4().simple());
        let local_preview_url = format!("http://127.0.0.1:{file_port}/local/{preview_id}");

        // Register shared offer & local sender preview
        {
            let state = app.state::<ManagedState>();
            let mut guard = state.0.lock().unwrap();
            guard.shared_files.insert(
                token.clone(),
                SharedFileEntry {
                    transfer_id: transfer_id.clone(),
                    path: raw_path.clone(),
                    file_name: file_name.clone(),
                    size_bytes,
                    mime_type: mime_type.clone(),
                    category: category.clone(),
                    sha256: sha256.clone(),
                },
            );
            guard
                .local_previews
                .insert(preview_id, (raw_path.clone(), mime_type.clone()));
        }

        let remote_item = ClipItem {
            id: transfer_id.clone(),
            content_type: ContentType::File,
            payload: file_name.clone(),
            source_device_id: self_id.clone(),
            timestamp: Utc::now(),
            file_meta: Some(FileMeta {
                transfer_id: transfer_id.clone(),
                file_name: file_name.clone(),
                size_bytes,
                mime_type: mime_type.clone(),
                extension: extension.clone(),
                category: category.clone(),
                sha256: sha256.clone(),
                status: FileTransferStatus::Available,
                progress: 0,
                bytes_transferred: 0,
                local_path: None,
                preview_url: if category == FileCategory::Image {
                    Some(format!("http://{sender_ip}:{file_port}/files/{token}"))
                } else {
                    None
                },
                sender_ip: Some(sender_ip.clone()),
                sender_port: Some(file_port),
                token: Some(token.clone()),
                error: None,
            }),
        };

        // Sender's local history card points directly to its original file path (no duplication!)
        let local_item = ClipItem {
            file_meta: Some(FileMeta {
                status: FileTransferStatus::Saved,
                progress: 100,
                bytes_transferred: size_bytes,
                local_path: Some(raw_path.clone()),
                preview_url: Some(local_preview_url),
                ..remote_item.file_meta.clone().unwrap()
            }),
            ..remote_item.clone()
        };

        {
            let state = app.state::<ManagedState>();
            state.0.lock().unwrap().add_clip_item(local_item.clone());
        }

        // Send strictly to LAN peers (never over the internet relay!)
        sync_engine::broadcast_to_lan_peers(&app, MeshMessage::FileOffer { item: remote_item });
        let _ = app.emit("clip_item_received", &local_item);
        offered.push(local_item);
    }

    if offered.is_empty() && !errors.is_empty() {
        return Err(errors.join(" "));
    }
    Ok(offered)
}

// ── Downloading an Offered File (Immediate or Deferred from History) ───────

fn update_history_file_meta(
    app: &AppHandle,
    transfer_id: &str,
    mutate: impl FnOnce(&mut FileMeta),
) -> Option<ClipItem> {
    let updated = {
        let state = app.state::<ManagedState>();
        let mut guard = state.0.lock().unwrap();
        if let Some(item) = guard.clip_history.iter_mut().find(|i| {
            i.id == transfer_id
                || i.file_meta
                    .as_ref()
                    .map(|m| m.transfer_id == transfer_id)
                    .unwrap_or(false)
        }) {
            if let Some(meta) = item.file_meta.as_mut() {
                mutate(meta);
            }
            Some(item.clone())
        } else {
            None
        }
    };
    if let Some(item) = &updated {
        let _ = app.emit("file_item_updated", item);
    }
    updated
}

pub fn mark_file_status(
    app: &AppHandle,
    transfer_id: &str,
    status: FileTransferStatus,
    error: Option<String>,
) {
    update_history_file_meta(app, transfer_id, |m| {
        m.status = status;
        m.error = error;
    });
}

pub fn mark_peer_files_unavailable(app: &AppHandle, device_id: &str) {
    let updated_items: Vec<ClipItem> = {
        let state = app.state::<ManagedState>();
        let mut guard = state.0.lock().unwrap();
        let mut changed = Vec::new();
        for item in &mut guard.clip_history {
            if item.source_device_id == device_id && item.content_type == ContentType::File {
                if let Some(meta) = item.file_meta.as_mut() {
                    if matches!(
                        meta.status,
                        FileTransferStatus::Available | FileTransferStatus::Declined
                    ) {
                        meta.status = FileTransferStatus::Unavailable;
                        meta.error = Some("Sender disconnected.".to_string());
                        changed.push(item.clone());
                    }
                }
            }
        }
        changed
    };
    for item in updated_items {
        let _ = app.emit("file_item_updated", &item);
    }
}

pub fn cancel_download(app: &AppHandle, transfer_id: &str) {
    let flag = {
        let state = app.state::<ManagedState>();
        let f = state.0.lock().unwrap().active_downloads.get(transfer_id).cloned();
        f
    };
    if let Some(flag) = flag {
        flag.store(true, Ordering::SeqCst);
    }
}

pub async fn download_file(app: AppHandle, transfer_id: String) -> Result<ClipItem, String> {
    let (meta, settings, local_port) = {
        let state = app.state::<ManagedState>();
        let guard = state.0.lock().unwrap();
        let item = guard
            .clip_history
            .iter()
            .find(|i| {
                i.id == transfer_id
                    || i.file_meta
                        .as_ref()
                        .map(|m| m.transfer_id == transfer_id)
                        .unwrap_or(false)
            })
            .cloned()
            .ok_or_else(|| "File entry not found in history.".to_string())?;
        let fm = item
            .file_meta
            .ok_or_else(|| "Item is not a file.".to_string())?;
        (fm, guard.file_share_settings.clone(), guard.file_http_port)
    };

    // Already saved locally?
    if meta.status == FileTransferStatus::Saved {
        if let Some(p) = &meta.local_path {
            if Path::new(p).exists() {
                return Err("File is already saved on this device.".to_string());
            }
        }
    }

    // Re-check size & category settings before downloading
    if !is_category_allowed(&settings, &meta.category) {
        return Err(format!(
            "{:?} files are currently disabled in Settings.",
            meta.category
        ));
    }
    check_size_allowed(&settings, meta.size_bytes)?;

    let sender_ip = meta
        .sender_ip
        .clone()
        .ok_or_else(|| "Sender address unavailable.".to_string())?;
    let sender_port = meta
        .sender_port
        .ok_or_else(|| "Sender file port unavailable.".to_string())?;
    let token = meta
        .token
        .clone()
        .ok_or_else(|| "Download token unavailable.".to_string())?;

    let save_dir = if settings.save_dir.trim().is_empty() {
        PathBuf::from(default_save_dir())
    } else {
        PathBuf::from(settings.save_dir.trim())
    };
    fs::create_dir_all(&save_dir)
        .await
        .map_err(|e| format!("Could not create save folder: {e}"))?;

    let safe_name = sanitize_filename(&meta.file_name);
    let short_id = &transfer_id[..transfer_id.len().min(8)];
    let part_path = save_dir.join(format!(".{safe_name}.{short_id}.clipmesh.part"));

    let cancel_flag = Arc::new(AtomicBool::new(false));
    {
        let state = app.state::<ManagedState>();
        state
            .0
            .lock()
            .unwrap()
            .active_downloads
            .insert(transfer_id.clone(), cancel_flag.clone());
    }

    update_history_file_meta(&app, &transfer_id, |m| {
        m.status = FileTransferStatus::Downloading;
        m.progress = 0;
        m.bytes_transferred = 0;
        m.error = None;
    });

    let res = stream_download_inner(
        &app,
        &transfer_id,
        &sender_ip,
        sender_port,
        &token,
        &part_path,
        &save_dir,
        &safe_name,
        meta.size_bytes,
        &meta.sha256,
        &meta.mime_type,
        local_port,
        &cancel_flag,
    )
    .await;

    // Always remove active download flag
    {
        let state = app.state::<ManagedState>();
        state.0.lock().unwrap().active_downloads.remove(&transfer_id);
    }

    match res {
        Ok(item) => Ok(item),
        Err(err) => {
            // Delete incomplete .part file on any failure or cancellation
            let _ = fs::remove_file(&part_path).await;
            if cancel_flag.load(Ordering::SeqCst) {
                mark_file_status(&app, &transfer_id, FileTransferStatus::Available, None);
            } else if err.contains("no longer available") || err.contains("moved") || err.contains("disabled") {
                mark_file_status(&app, &transfer_id, FileTransferStatus::Unavailable, Some(err.clone()));
            } else {
                mark_file_status(&app, &transfer_id, FileTransferStatus::Available, Some(err.clone()));
            }
            Err(err)
        }
    }
}

#[allow(clippy::too_many_arguments)]
async fn stream_download_inner(
    app: &AppHandle,
    transfer_id: &str,
    sender_ip: &str,
    sender_port: u16,
    token: &str,
    part_path: &Path,
    save_dir: &Path,
    safe_name: &str,
    expected_size: u64,
    expected_sha256: &str,
    mime_type: &str,
    local_port: u16,
    cancel_flag: &AtomicBool,
) -> Result<ClipItem, String> {
    let connect_target = if sender_ip.contains(':') && !sender_ip.starts_with('[') {
        format!("[{sender_ip}]:{sender_port}")
    } else {
        format!("{sender_ip}:{sender_port}")
    };

    let mut stream = tokio::time::timeout(Duration::from_secs(8), TcpStream::connect(&connect_target))
        .await
        .map_err(|_| "Timed out connecting to sender.".to_string())?
        .map_err(|e| format!("Could not reach sender: {e}"))?;

    let req = format!(
        "GET /files/{token} HTTP/1.1\r\nHost: {connect_target}\r\nConnection: close\r\n\r\n"
    );
    stream
        .write_all(req.as_bytes())
        .await
        .map_err(|e| format!("Failed sending download request: {e}"))?;

    // Read HTTP response headers
    let mut header_buf = Vec::<u8>::with_capacity(1024);
    let mut tmp = [0u8; 4096];
    let (header_end, leftover_start) = loop {
        if cancel_flag.load(Ordering::SeqCst) {
            return Err("Download cancelled.".to_string());
        }
        let n = tokio::time::timeout(Duration::from_secs(15), stream.read(&mut tmp))
            .await
            .map_err(|_| "Timed out waiting for sender response.".to_string())?
            .map_err(|e| format!("Network error: {e}"))?;
        if n == 0 {
            return Err("Sender closed the connection unexpectedly.".to_string());
        }
        header_buf.extend_from_slice(&tmp[..n]);
        if let Some(pos) = header_buf.windows(4).position(|w| w == b"\r\n\r\n") {
            break (pos, pos + 4);
        }
        if header_buf.len() > MAX_HEADER_BYTES {
            return Err("Invalid response headers from sender.".to_string());
        }
    };

    let header_str = String::from_utf8_lossy(&header_buf[..header_end]);
    let status_line = header_str.lines().next().unwrap_or("");
    if status_line.contains(" 404 ") {
        return Err("Source file is no longer available (moved, deleted, or expired).".to_string());
    }
    if status_line.contains(" 403 ") {
        return Err("Sender disabled sharing for this file type.".to_string());
    }
    if !status_line.contains(" 200 ") && !status_line.contains(" 206 ") {
        return Err(format!("Unexpected sender response: {status_line}"));
    }

    let mut content_length = expected_size;
    for line in header_str.lines().skip(1) {
        if let Some((k, v)) = line.split_once(':') {
            if k.trim().eq_ignore_ascii_case("content-length") {
                if let Ok(len) = v.trim().parse::<u64>() {
                    content_length = len;
                }
            }
        }
    }

    let mut file = File::create(part_path)
        .await
        .map_err(|e| format!("Could not create temp file: {e}"))?;
    let mut hasher = Sha256::new();
    let mut received: u64 = 0;
    let mut last_emit = Instant::now();

    // Write any body bytes that arrived in the same packet as the headers
    if leftover_start < header_buf.len() {
        let slice = &header_buf[leftover_start..];
        file.write_all(slice)
            .await
            .map_err(|e| format!("Disk write error: {e}"))?;
        hasher.update(slice);
        received += slice.len() as u64;
    }

    let mut buf = vec![0u8; STREAM_CHUNK_SIZE];
    loop {
        if cancel_flag.load(Ordering::SeqCst) {
            return Err("Download cancelled.".to_string());
        }
        let n = tokio::time::timeout(Duration::from_secs(20), stream.read(&mut buf))
            .await
            .map_err(|_| "Download stalled (timed out).".to_string())?
            .map_err(|e| format!("Network error during download: {e}"))?;
        if n == 0 {
            break;
        }
        file.write_all(&buf[..n])
            .await
            .map_err(|e| format!("Disk write error: {e}"))?;
        hasher.update(&buf[..n]);
        received += n as u64;

        if last_emit.elapsed() >= Duration::from_millis(120) {
            last_emit = Instant::now();
            let pct = if content_length > 0 {
                ((received as f64 / content_length as f64) * 100.0).min(99.0) as u8
            } else {
                0
            };
            update_history_file_meta(app, transfer_id, |m| {
                m.progress = pct;
                m.bytes_transferred = received;
            });
        }
    }

    file.flush()
        .await
        .map_err(|e| format!("Failed flushing file to disk: {e}"))?;
    drop(file);

    // Verify integrity
    if content_length > 0 && received != content_length {
        return Err("Download incomplete (size mismatch).".to_string());
    }
    let actual_sha = hex::encode(hasher.finalize());
    if !expected_sha256.is_empty() && actual_sha != expected_sha256 {
        return Err("File integrity check failed (SHA-256 mismatch).".to_string());
    }

    let final_path = unique_dest_path(save_dir, safe_name);
    fs::rename(part_path, &final_path)
        .await
        .map_err(|e| format!("Failed finalizing saved file: {e}"))?;
    let final_str = final_path.to_string_lossy().to_string();

    // Register local loopback preview so images/videos continue previewing permanently
    let preview_id = format!("prev-{}", Uuid::new_v4().simple());
    let local_preview_url = format!("http://127.0.0.1:{local_port}/local/{preview_id}");
    {
        let state = app.state::<ManagedState>();
        state
            .0
            .lock()
            .unwrap()
            .local_previews
            .insert(preview_id, (final_str.clone(), mime_type.to_string()));
    }

    let updated = update_history_file_meta(app, transfer_id, |m| {
        m.status = FileTransferStatus::Saved;
        m.progress = 100;
        m.bytes_transferred = received;
        m.local_path = Some(final_str.clone());
        m.preview_url = Some(local_preview_url);
        m.error = None;
    })
    .ok_or_else(|| "File entry disappeared from history.".to_string())?;

    Ok(updated)
}

// ── Incoming File Prompt (Native Dialog — zenity on Linux, dialog plugin elsewhere) ──

pub async fn confirm_save_file(
    app: &AppHandle,
    file_name: &str,
    size_bytes: u64,
    sender_name: &str,
) -> bool {
    let size_label = format_bytes(size_bytes);
    let message = format!(
        "Accept incoming file?\n\nFrom: {sender_name}\nFile: {file_name}\nSize: {size_label}\n\nDeclined files stay available in History to download later."
    );

    #[cfg(target_os = "linux")]
    {
        let msg_clone = message.clone();
        let res = tauri::async_runtime::spawn_blocking(move || {
            std::process::Command::new("zenity")
                .args([
                    "--question",
                    "--no-markup",
                    "--title=ClipMesh",
                    "--ok-label=Accept & Save",
                    "--cancel-label=Decline",
                    &format!("--text={msg_clone}"),
                ])
                .status()
        })
        .await;
        if let Ok(Ok(status)) = res {
            return status.success();
        }
    }

    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
    let (tx, rx) = tokio::sync::oneshot::channel::<bool>();
    app.dialog()
        .message(message)
        .title("ClipMesh")
        .kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Accept & Save".to_string(),
            "Decline".to_string(),
        ))
        .show(move |ok| {
            let _ = tx.send(ok);
        });
    rx.await.unwrap_or(false)
}

// ── OS Clipboard File Watcher (Toggleable, Linux text/uri-list) ────────────

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex_str) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(b) = u8::from_str_radix(hex_str, 16) {
                    out.push(b);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

/// Extract real local file paths when a clipboard text payload is a file copy
/// (e.g. `file:///home/user/a.png`, GNOME's `copy\nfile:///...`, or plain absolute paths).
/// Returns an empty Vec if ANY line is not an existing local file, so normal text is unaffected.
pub fn extract_copied_file_paths(raw: &str) -> Vec<String> {
    let mut lines: Vec<&str> = raw
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .collect();

    if lines.is_empty() {
        return Vec::new();
    }

    // Handle GNOME/GTK `x-special/gnome-copied-files` header (`copy` / `cut`)
    if lines.len() >= 2
        && (lines[0].eq_ignore_ascii_case("copy") || lines[0].eq_ignore_ascii_case("cut"))
    {
        lines.remove(0);
    }

    let mut paths = Vec::with_capacity(lines.len());
    for line in lines {
        let candidate = if let Some(rest) = line.strip_prefix("file://") {
            let without_host = rest.strip_prefix("localhost").unwrap_or(rest);
            percent_decode(without_host)
        } else if line.starts_with('/')
            || (line.len() >= 3
                && line.as_bytes()[0].is_ascii_alphabetic()
                && line.as_bytes()[1] == b':'
                && (line.as_bytes()[2] == b'\\' || line.as_bytes()[2] == b'/'))
        {
            line.to_string()
        } else {
            return Vec::new();
        };

        if Path::new(&candidate).is_file() {
            paths.push(candidate);
        } else {
            return Vec::new();
        }
    }

    paths
}

pub fn file_selection_signature(paths: &[String]) -> String {
    let mut hasher = Sha256::new();
    for p in paths {
        hasher.update(p.as_bytes());
        if let Ok(m) = std::fs::metadata(p) {
            hasher.update(m.len().to_le_bytes());
            if let Ok(mod_t) = m.modified() {
                if let Ok(dur) = mod_t.duration_since(std::time::UNIX_EPOCH) {
                    hasher.update(dur.as_secs().to_le_bytes());
                }
            }
        }
    }
    hex::encode(hasher.finalize())
}

fn parse_file_uri_list(raw: &str) -> Vec<String> {
    extract_copied_file_paths(raw)
}

#[cfg(target_os = "linux")]
async fn read_clipboard_file_uris() -> Vec<String> {
    // Prefer wl-paste on Wayland sessions, fall back to xclip on X11
    let is_wayland = std::env::var("WAYLAND_DISPLAY")
        .map(|v| !v.is_empty())
        .unwrap_or(false);

    let output = if is_wayland {
        tokio::process::Command::new("wl-paste")
            .args(["--no-newline", "--type", "text/uri-list"])
            .output()
            .await
    } else {
        tokio::process::Command::new("xclip")
            .args(["-selection", "clipboard", "-t", "text/uri-list", "-o"])
            .output()
            .await
    };

    if let Ok(out) = output {
        if out.status.success() {
            let text = String::from_utf8_lossy(&out.stdout);
            return parse_file_uri_list(&text);
        }
    }
    Vec::new()
}

#[cfg(not(target_os = "linux"))]
async fn read_clipboard_file_uris() -> Vec<String> {
    Vec::new()
}

pub fn start_file_clipboard_watcher(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_millis(1200)).await;

            let (should_watch, last_sig) = {
                let state = app.state::<ManagedState>();
                let guard = state.0.lock().unwrap();
                let active = guard.sync_enabled
                    && !guard.peers.is_empty()
                    && guard.file_share_settings.enabled
                    && guard.file_share_settings.watch_clipboard;
                (active, guard.last_file_clip_hash.clone())
            };
            if !should_watch {
                continue;
            }

            let paths = read_clipboard_file_uris().await;
            if paths.is_empty() {
                continue;
            }

            // Build signature from (path + size + mtime) so we never re-offer the same copy
            let sig = file_selection_signature(&paths);
            if sig == last_sig {
                continue;
            }

            {
                let state = app.state::<ManagedState>();
                state.0.lock().unwrap().last_file_clip_hash = sig;
            }

            if let Err(e) = offer_files(app.clone(), paths).await {
                let _ = app.emit("file_share_notice", e);
            }
        }
    });
}
