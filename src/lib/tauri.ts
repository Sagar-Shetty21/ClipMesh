import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { ClipItem, Device, Room, RoomSettings } from '../types';

// ── Commands (frontend → Rust) ──────────────────────────────────────────────

export const tauriCommands = {
  getDeviceInfo: (): Promise<{ id: string; name: string; platform: string }> =>
    invoke('get_device_info'),

  discoverLocalDevices: (): Promise<void> =>
    invoke('discover_local_devices'),

  stopDiscovery: (): Promise<void> =>
    invoke('stop_discovery'),

  connectToLanDevice: (address: string, peerDeviceId: string): Promise<void> =>
    invoke('connect_to_lan_device', { address, peerDeviceId }),

  createRoom: (opts?: {
    maxDevices?: number;
    allowedTypes?: string[];
  }): Promise<Room> =>
    invoke('create_room', {
      maxDevices: opts?.maxDevices,
      allowedTypes: opts?.allowedTypes,
    }),

  joinRoom: (code: string): Promise<Room> =>
    invoke('join_room', { code }),

  leaveRoom: (): Promise<void> =>
    invoke('leave_room'),

  setSyncEnabled: (enabled: boolean): Promise<void> =>
    invoke('set_sync_enabled', { enabled }),

  updateRoomSettings: (settings: Partial<RoomSettings>): Promise<void> =>
    invoke('update_room_settings', {
      maxDevices: settings.maxDevices,
      allowedTypes: settings.allowedContentTypes,
      historyLimit: settings.historyLimit,
      autoSync: settings.autoSyncOnJoin,
    }),

  getClipHistory: (): Promise<ClipItem[]> =>
    invoke('get_clip_history'),

  getRoom: (): Promise<Room | null> =>
    invoke('get_room'),
};

// ── Events (Rust → frontend) ────────────────────────────────────────────────

export const tauriEvents = {
  onClipItemReceived: (cb: (item: ClipItem) => void): Promise<UnlistenFn> =>
    listen<ClipItem>('clip_item_received', (e) => cb(e.payload)),

  onDeviceDiscovered: (cb: (device: Device) => void): Promise<UnlistenFn> =>
    listen<Device>('device_discovered', (e) => cb(e.payload)),

  onDeviceLost: (cb: (id: string) => void): Promise<UnlistenFn> =>
    listen<string>('device_lost', (e) => cb(e.payload)),

  onDeviceJoined: (cb: (device: Device) => void): Promise<UnlistenFn> =>
    listen<Device>('device_joined', (e) => cb(e.payload)),

  onDeviceLeft: (cb: (deviceId: string) => void): Promise<UnlistenFn> =>
    listen<string>('device_left', (e) => cb(e.payload)),

  onConnectionLost: (cb: (info: { message: string; type: string }) => void): Promise<UnlistenFn> =>
    listen<{ message: string; type: string }>('connection_lost', (e) => cb(e.payload)),

  onRoomSettingsUpdated: (cb: (settings: RoomSettings) => void): Promise<UnlistenFn> =>
    listen<RoomSettings>('room_settings_updated', (e) => cb(e.payload)),
};
