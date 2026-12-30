export type ContentType = 'text' | 'image' | 'document' | 'file';
export type FileCategory = 'image' | 'document' | 'archive' | 'media' | 'code' | 'other';
export type FileTransferStatus = 'available' | 'downloading' | 'saved' | 'declined' | 'unavailable';

export interface FileMeta {
  transferId: string;
  fileName: string;
  sizeBytes: number;
  mimeType: string;
  extension: string;
  category: FileCategory;
  sha256: string;
  status: FileTransferStatus;
  progress: number;
  bytesTransferred: number;
  localPath?: string;
  previewUrl?: string;
  senderIp?: string;
  senderPort?: number;
  token?: string;
  error?: string;
}

export interface FileCategoryPrefs {
  image: boolean;
  document: boolean;
  archive: boolean;
  media: boolean;
  code: boolean;
  other: boolean;
}

export interface FileShareSettings {
  enabled: boolean;
  watchClipboard: boolean;
  promptBeforeSave: boolean;
  maxFileSizeMb: number;
  saveDir: string;
  categories: FileCategoryPrefs;
}
export type Platform = 'windows' | 'macos' | 'linux';
export type ConnectionType = 'lan' | 'internet';
export type DeviceStatus = 'connected' | 'disconnected' | 'pending';
export type ConnectionMode = 'local' | 'internet';
export type AppPage = 'connection' | 'history' | 'settings' | 'profile' | 'error';

export interface ClipItem {
  id: string;
  contentType: ContentType;
  payload: string;
  sourceDeviceId: string;
  timestamp: string; // ISO 8601
  fileMeta?: FileMeta;
}

export interface Device {
  id: string;
  name: string;
  platform: Platform;
  connectionType: ConnectionType;
  syncEnabled: boolean;
  status: DeviceStatus;
  address?: string;
}

export interface Room {
  id: string;
  code: string;
  mode: ConnectionMode;
  hostDeviceId: string;
  maxDevices: number;
  allowedContentTypes: ContentType[];
  devices: Device[];
}

export interface RoomSettings {
  maxDevices: number;
  allowedContentTypes: ContentType[];
  autoSyncOnJoin: boolean;
  historyLimit: number;
}

export interface ErrorInfo {
  message: string;
  type: 'relay_closed' | 'peer_disconnected' | 'peer_unreachable' | 'network_lost' | 'unknown';
  errorCode?: string;
  lastAttempt?: string;
}

export type ConnectionStatus =
  | 'idle'
  | 'discovering'
  | 'connecting'
  | 'connected'
  | 'syncing'
  | 'error';

export type ApprovalMode = 'always_prompt' | 'known_only' | 'auto_accept';

export interface TrustedDevice {
  id: string;
  name: string;
  platform: Platform;
  lastConnected: string;
}

export interface PairRequest {
  requestId: string;
  device: Device;
  address: string;
  isKnown: boolean;
}

export interface LinkOpenPrompt {
  id: string;
  url: string;
  sourceDeviceName: string;
}

export interface RelayInfo {
  url: string;
  isCustom: boolean;
}

export interface SystemInfo {
  deviceId: string;
  deviceName: string;
  hostname: string;
  isCustomName: boolean;
  platform: Platform;
  os: string;
  arch: string;
  appVersion: string;
  localIp: string | null;
  wsPort: number;
  connectionMode: string;
  trustedCount: number;
  historyCount: number;
  isCustomRelay: boolean;
}

export interface AppSnapshot {
  deviceId: string;
  deviceName: string;
  room: Room | null;
  syncEnabled: boolean;
  connectionMode: string;
  discoveryActive: boolean;
  discoveredPeers: Device[];
  relayUrl: string;
  isCustomRelay: boolean;
  approvalMode: ApprovalMode;
  trustedDevices: TrustedDevice[];
  allowedContentTypes: ContentType[];
  clipHistory: ClipItem[];
  fileShareSettings: FileShareSettings;
}
