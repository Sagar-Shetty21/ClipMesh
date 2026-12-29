export type ContentType = 'text' | 'image' | 'document';
export type Platform = 'windows' | 'macos' | 'linux';
export type ConnectionType = 'lan' | 'internet';
export type DeviceStatus = 'connected' | 'disconnected' | 'pending';
export type ConnectionMode = 'local' | 'internet';
export type AppPage = 'connection' | 'history' | 'settings' | 'error';

export interface ClipItem {
  id: string;
  contentType: ContentType;
  payload: string;
  sourceDeviceId: string;
  timestamp: string; // ISO 8601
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
