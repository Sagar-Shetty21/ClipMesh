# ClipMesh

**ClipMesh** is a cross-platform desktop app (Tauri 2 + React) that gives multiple devices a **shared, live clipboard history**.

Copy on Device A → instantly paste with Ctrl+V on Device B. No website to visit, no manual selection.

## Features

- 🔗 **Local Wi-Fi sync** — zero-config mDNS discovery, peer-to-peer WebSocket transport
- 🌐 **Internet sync** — room codes, relay server, works anywhere
- 📋 **Full clipboard history** — text, images, code snippets, URLs grouped by time
- ⚡ **Live sync** — 400ms polling, Rust clipboard watcher with loop prevention
- 🔒 **Content-type filtering** — toggle text / image / document sync independently
- 🎛 **Per-device sync toggle** — pause receiving without leaving the room

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Shell | Tauri 2 (Rust + WebView) |
| Frontend | React 19 + TypeScript + Tailwind CSS v3 |
| State | Zustand |
| Clipboard | `arboard` (cross-platform) |
| Discovery | `mdns-sd` (mDNS/DNS-SD) |
| Transport | `tokio-tungstenite` (WebSocket) |
| Relay | Node.js + `ws` (see `relay-server/`) |

## Prerequisites

```bash
# Rust (via rustup)
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh

# Linux system dependencies
sudo apt install libwebkit2gtk-4.1-dev librsvg2-dev libgtk-3-dev libayatana-appindicator3-dev

# Node.js 18+
```

## Development

```bash
# Install frontend deps
npm install

# Start the Tauri dev server (Rust + frontend hot-reload)
npm run tauri dev
```

## Relay Server (Internet mode)

```bash
cd relay-server
npm install
npm start    # ws://localhost:3001
```

See [relay-server/README.md](./relay-server/README.md) for deploy instructions.

## Build

```bash
npm run tauri build
```

## Project Structure

```
ClipMesh/
├── src/                        # React frontend
│   ├── components/
│   │   ├── Layout/             # Sidebar, TopBar
│   │   └── ui/                 # Button, Toggle, Badge, DeviceIcon
│   ├── pages/                  # ConnectionPage, HistoryPage, SettingsPage, ErrorPage
│   ├── store/useAppStore.ts    # Zustand state
│   ├── lib/tauri.ts            # Typed Tauri command/event wrappers
│   └── types/index.ts          # Shared TypeScript types
├── src-tauri/src/              # Rust backend
│   ├── models.rs               # Data models (ClipItem, Device, Room…)
│   ├── state.rs                # AppState + ManagedState
│   ├── clipboard_watcher.rs    # OS clipboard polling + change detection
│   ├── sync_engine.rs          # Broadcast, receive, write-to-clipboard
│   ├── lan.rs                  # mDNS discovery + WS server/client
│   ├── internet.rs             # Relay client (create/join room)
│   └── lib.rs                  # Tauri commands + app setup
└── relay-server/               # Node.js WebSocket relay
    ├── server.js
    └── README.md
```
