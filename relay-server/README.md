# ClipMesh Relay Server

A minimal WebSocket relay that forwards clipboard messages between devices in the same room.
**Does not inspect or store clipboard content** — pure relay only.

## Quick Start

```bash
npm install
npm start
# Listens on ws://0.0.0.0:3001
```

Set a custom port:
```bash
PORT=8080 npm start
```

## Deploy (Free options)

### Railway
1. Push the `relay-server/` folder to a GitHub repo (or the whole ClipMesh repo).
2. On [railway.app](https://railway.app), create a new project → "Deploy from GitHub repo" → set **root directory** to `relay-server`.
3. Railway auto-detects Node.js and runs `npm start`. Copy the generated `wss://` URL.

### Render
1. Create a new "Web Service" on [render.com](https://render.com).
2. Root directory: `relay-server`, Build: `npm install`, Start: `node server.js`.
3. Copy the `wss://` URL.

### Self-hosted
```bash
# On your server
git clone <repo>
cd relay-server
npm install
PORT=3001 node server.js

# Optional: run as a service with pm2
npm install -g pm2
pm2 start server.js --name clipmesh-relay
pm2 save
```

## Configure in ClipMesh

Once deployed, set the relay URL in ClipMesh Settings → Network → Relay URL field.
Default: `ws://localhost:3001` (for local dev / LAN testing).

## Message Protocol

| Message type      | Direction        | Purpose                         |
|-------------------|------------------|---------------------------------|
| `CREATE_ROOM`     | client → relay   | Create a new room with a code   |
| `JOIN_ROOM`       | client → relay   | Join an existing room by code   |
| `ACK`             | relay → client   | Confirm room creation/join      |
| `ROOM_ERROR`      | relay → client   | Room not found / full           |
| `CLIP_SYNC`       | client ↔ relay   | Clipboard item broadcast        |
| `HELLO`           | client ↔ relay   | Device presence announcement    |
| `BYE`             | client ↔ relay   | Device leaving notification     |
| `SETTINGS_UPDATE` | client ↔ relay   | Room settings change broadcast  |
