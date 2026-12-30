/**
 * ClipMesh Relay Server
 * ---------------------
 * Minimal WebSocket relay that forwards messages between clients sharing a room code.
 * Does NOT inspect or store clipboard payloads — pure end-to-end relay.
 *
 * Message protocol (JSON):
 *   { type: "CREATE_ROOM",  room_code, settings }      → creates room, responds Ack
 *   { type: "JOIN_ROOM",    room_code, device }         → joins room, responds Ack or RoomError
 *   { type: "CLIP_SYNC",    item }                      → broadcast to room peers
 *   { type: "HELLO",        device }                    → broadcast presence to room peers
 *   { type: "BYE",          device_id }                 → broadcast leave to room peers
 *   { type: "SETTINGS_UPDATE", settings }               → broadcast settings to room peers
 */

const { WebSocketServer, WebSocket } = require('ws');

const PORT = process.env.PORT || 3001;

// rooms: Map<roomCode, { settings, members: Map<ws, device> }>
const rooms = new Map();

const wss = new WebSocketServer({ port: PORT }, () => {
  console.log(`[relay] ClipMesh relay server listening on ws://0.0.0.0:${PORT}`);
});

wss.on('connection', (ws) => {
  let currentRoomCode = null;
  let currentDevice = null;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); }
    catch { return; }

    switch (msg.type) {
      case 'CREATE_ROOM': {
        const room_code = String(msg.room_code || '').trim().toUpperCase();
        const settings = msg.settings || {};
        if (!room_code) {
          send(ws, { type: 'ROOM_ERROR', message: 'Invalid room code' });
          return;
        }
        if (rooms.has(room_code)) {
          send(ws, { type: 'ROOM_ERROR', message: 'Room code already exists' });
          return;
        }
        rooms.set(room_code, { settings, members: new Map() });
        currentRoomCode = room_code;
        rooms.get(room_code).members.set(ws, msg.device || null);
        send(ws, { type: 'ACK', room_code });
        console.log(`[relay] Room created: ${room_code}`);
        break;
      }

      case 'JOIN_ROOM': {
        const room_code = String(msg.room_code || '').trim().toUpperCase();
        const device = msg.device;
        const room = rooms.get(room_code);
        if (!room) {
          send(ws, { type: 'ROOM_ERROR', message: 'Room not found or expired' });
          return;
        }
        const maxDevices = room.settings.maxDevices || room.settings.max_devices || 10;
        if (room.members.size >= maxDevices) {
          send(ws, { type: 'ROOM_ERROR', message: 'Room is full' });
          return;
        }
        // Snapshot existing members before adding the joiner
        const existingDevices = [];
        for (const [memberWs, memberDevice] of room.members) {
          if (memberWs.readyState === WebSocket.OPEN && memberDevice) {
            existingDevices.push(memberDevice);
          }
        }

        currentRoomCode = room_code;
        currentDevice = device;
        room.members.set(ws, device);
        send(ws, { type: 'ACK', room_code });

        // Send existing room members to the new joiner so both sides see each other
        for (const existing of existingDevices) {
          send(ws, { type: 'HELLO', device: existing });
        }

        // Announce new member to existing members
        broadcastToRoom(room_code, { type: 'HELLO', device }, ws);
        console.log(`[relay] Device joined ${room_code}: ${device?.name || 'unknown'}`);
        break;
      }

      case 'HELLO': {
        currentDevice = msg.device;
        if (currentRoomCode) {
          const room = rooms.get(currentRoomCode);
          if (room) room.members.set(ws, msg.device);
          broadcastToRoom(currentRoomCode, msg, ws);
        }
        break;
      }

      case 'CLIP_SYNC':
      case 'BYE':
      case 'SETTINGS_UPDATE': {
        if (currentRoomCode) {
          broadcastToRoom(currentRoomCode, msg, ws);
        }
        break;
      }

      default:
        console.warn(`[relay] Unknown message type: ${msg.type}`);
    }
  });

  ws.on('close', () => {
    if (!currentRoomCode) return;
    const room = rooms.get(currentRoomCode);
    if (!room) return;

    room.members.delete(ws);

    if (currentDevice) {
      broadcastToRoom(currentRoomCode, {
        type: 'BYE',
        device_id: currentDevice.id,
      }, ws);
    }

    // Clean up empty rooms
    if (room.members.size === 0) {
      rooms.delete(currentRoomCode);
      console.log(`[relay] Room closed (empty): ${currentRoomCode}`);
    }
  });

  ws.on('error', (err) => {
    console.error(`[relay] WebSocket error: ${err.message}`);
  });
});

function send(ws, obj) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(obj));
  }
}

function broadcastToRoom(roomCode, msg, excludeWs = null) {
  const room = rooms.get(roomCode);
  if (!room) return;
  const json = JSON.stringify(msg);
  for (const [memberWs] of room.members) {
    if (memberWs !== excludeWs && memberWs.readyState === WebSocket.OPEN) {
      memberWs.send(json);
    }
  }
}

// Graceful shutdown
process.on('SIGTERM', () => { wss.close(() => process.exit(0)); });
process.on('SIGINT',  () => { wss.close(() => process.exit(0)); });
