import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type {
  AppSnapshot, ApprovalMode, ClipItem, Device, FileShareSettings, PairRequest,
  RelayInfo, Room, RoomSettings, SystemInfo, TrustedDevice,
} from '../types';

// ── Commands (frontend → Rust) ──────────────────────────────────────────────

export const tauriCommands = {
  getDeviceInfo: (): Promise<{
    id: string;
    name: string;
    hostname: string;
    platform: string;
    localIp: string | null;
    wsPort: number;
    relayUrl: string;
    isCustomRelay: boolean;
    approvalMode: ApprovalMode;
    syncEnabled: boolean;
    connectionMode: string;
  }> => invoke('get_device_info'),

  getAppSnapshot: (): Promise<AppSnapshot> =>
    invoke('get_app_snapshot'),

  getSystemInfo: (): Promise<SystemInfo> =>
    invoke('get_system_info'),

  setDeviceName: (name: string): Promise<string> =>
    invoke('set_device_name', { name }),

  resetDeviceName: (): Promise<string> =>
    invoke('reset_device_name'),

  getApprovalMode: (): Promise<ApprovalMode> =>
    invoke('get_approval_mode'),

  setApprovalMode: (mode: ApprovalMode): Promise<ApprovalMode> =>
    invoke('set_approval_mode', { mode }),

  getTrustedDevices: (): Promise<TrustedDevice[]> =>
    invoke('get_trusted_devices'),

  clearTrustedDevices: (): Promise<void> =>
    invoke('clear_trusted_devices'),

  respondPairRequest: (requestId: string, accept: boolean): Promise<void> =>
    invoke('respond_pair_request', { requestId, accept }),

  disconnectLanDevice: (deviceId: string): Promise<void> =>
    invoke('disconnect_lan_device', { deviceId }),

  getLocalIp: (): Promise<{
    ip: string | null;
    port: number;
    wsUrl: string | null;
  }> => invoke('get_local_ip'),

  getRelayUrl: (): Promise<RelayInfo> =>
    invoke('get_relay_url'),

  setRelayUrl: (url: string): Promise<RelayInfo> =>
    invoke('set_relay_url', { url }),

  resetRelayUrl: (): Promise<RelayInfo> =>
    invoke('reset_relay_url'),

  discoverLocalDevices: (): Promise<void> =>
    invoke('discover_local_devices'),

  stopDiscovery: (): Promise<void> =>
    invoke('stop_discovery'),

  connectToLanDevice: (
    address: string,
    peerDeviceId: string,
    peerName?: string,
  ): Promise<Room> =>
    invoke('connect_to_lan_device', { address, peerDeviceId, peerName }),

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

  dropRoom: (): Promise<void> =>
    invoke('drop_room'),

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

  focusAppWindow: (): Promise<void> =>
    invoke('focus_app_window'),

  confirmOpenLink: (url: string, sourceDeviceName: string): Promise<boolean> =>
    invoke('confirm_open_link', { url, sourceDeviceName }),

  getFileShareSettings: (): Promise<FileShareSettings> =>
    invoke('get_file_share_settings'),

  setFileShareSettings: (settings: FileShareSettings): Promise<FileShareSettings> =>
    invoke('set_file_share_settings', { settings }),

  pickAndSendFiles: (): Promise<ClipItem[]> =>
    invoke('pick_and_send_files'),

  sendFiles: (paths: string[]): Promise<ClipItem[]> =>
    invoke('send_files', { paths }),

  pickSaveFolder: (): Promise<string | null> =>
    invoke('pick_save_folder'),

  downloadSharedFile: (transferId: string): Promise<ClipItem> =>
    invoke('download_shared_file', { transferId }),

  cancelFileDownload: (transferId: string): Promise<void> =>
    invoke('cancel_file_download', { transferId }),

  openLocalFile: (path: string): Promise<void> =>
    invoke('open_local_file', { path }),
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

  onRoomUpdated: (cb: (room: Room) => void): Promise<UnlistenFn> =>
    listen<Room>('room_updated', (e) => cb(e.payload)),

  onConnectionLost: (cb: (info: { message: string; type: string }) => void): Promise<UnlistenFn> =>
    listen<{ message: string; type: string }>('connection_lost', (e) => cb(e.payload)),

  onRoomSettingsUpdated: (cb: (settings: RoomSettings) => void): Promise<UnlistenFn> =>
    listen<RoomSettings>('room_settings_updated', (e) => cb(e.payload)),

  onPairRequest: (cb: (req: PairRequest) => void): Promise<UnlistenFn> =>
    listen<PairRequest>('pair_request', (e) => cb(e.payload)),

  onPairRequestExpired: (cb: (requestId: string) => void): Promise<UnlistenFn> =>
    listen<string>('pair_request_expired', (e) => cb(e.payload)),

  onTrustedDevicesUpdated: (cb: (devices: TrustedDevice[]) => void): Promise<UnlistenFn> =>
    listen<TrustedDevice[]>('trusted_devices_updated', (e) => cb(e.payload)),

  onRoomDropped: (cb: (message: string) => void): Promise<UnlistenFn> =>
    listen<string>('room_dropped', (e) => cb(e.payload)),

  onFileItemUpdated: (cb: (item: ClipItem) => void): Promise<UnlistenFn> =>
    listen<ClipItem>('file_item_updated', (e) => cb(e.payload)),

  onFileShareNotice: (cb: (message: string) => void): Promise<UnlistenFn> =>
    listen<string>('file_share_notice', (e) => cb(e.payload)),
};
