import { create } from 'zustand';
import type {
  ClipItem, Device, Room, ErrorInfo,
  ConnectionStatus, AppPage, ContentType,
} from '../types';

interface AppStore {
  // ── Navigation ──────────────────────────────────────────────────────────
  currentPage: AppPage;
  setPage: (page: AppPage) => void;

  // ── Device identity ─────────────────────────────────────────────────────
  selfDeviceId: string;
  selfDeviceName: string;
  setSelfDevice: (id: string, name: string) => void;

  // ── Connection ──────────────────────────────────────────────────────────
  connectionStatus: ConnectionStatus;
  setConnectionStatus: (s: ConnectionStatus) => void;
  connectionMode: 'wifi' | 'internet' | null;
  setConnectionMode: (m: 'wifi' | 'internet' | null) => void;

  // ── Discovered LAN devices ───────────────────────────────────────────────
  discoveredDevices: Device[];
  addDiscoveredDevice: (d: Device) => void;
  removeDiscoveredDevice: (id: string) => void;
  clearDiscoveredDevices: () => void;

  // ── Room ─────────────────────────────────────────────────────────────────
  room: Room | null;
  setRoom: (r: Room | null) => void;
  updateRoomDevices: (devices: Device[]) => void;

  // ── Sync ─────────────────────────────────────────────────────────────────
  syncEnabled: boolean;
  setSyncEnabled: (v: boolean) => void;

  // ── Clipboard history ────────────────────────────────────────────────────
  clipHistory: ClipItem[];
  prependClipItem: (item: ClipItem) => void;
  setClipHistory: (items: ClipItem[]) => void;
  clearHistory: () => void;

  // ── Settings ──────────────────────────────────────────────────────────────
  allowedContentTypes: ContentType[];
  setAllowedContentTypes: (types: ContentType[]) => void;
  syncText: boolean;
  setSyncText: (v: boolean) => void;
  syncImages: boolean;
  setSyncImages: (v: boolean) => void;
  syncLinks: boolean;
  setSyncLinks: (v: boolean) => void;
  autoConnect: boolean;
  setAutoConnect: (v: boolean) => void;
  clearHistoryOnExit: boolean;
  setClearHistoryOnExit: (v: boolean) => void;
  relayUrl: string;
  setRelayUrl: (url: string) => void;

  // ── Error ─────────────────────────────────────────────────────────────────
  errorInfo: ErrorInfo | null;
  setError: (e: ErrorInfo | null) => void;

  // ── Live sync toast ───────────────────────────────────────────────────────
  syncToast: string | null;
  setSyncToast: (msg: string | null) => void;
}

export const useAppStore = create<AppStore>((set) => ({
  // Navigation
  currentPage: 'connection',
  setPage: (page) => set({ currentPage: page }),

  // Device identity
  selfDeviceId: '',
  selfDeviceName: '',
  setSelfDevice: (id, name) => set({ selfDeviceId: id, selfDeviceName: name }),

  // Connection
  connectionStatus: 'idle',
  setConnectionStatus: (connectionStatus) => set({ connectionStatus }),
  connectionMode: null,
  setConnectionMode: (connectionMode) => set({ connectionMode }),

  // Discovered LAN devices
  discoveredDevices: [],
  addDiscoveredDevice: (d) =>
    set((s) => ({
      discoveredDevices: s.discoveredDevices.some((x) => x.id === d.id)
        ? s.discoveredDevices
        : [...s.discoveredDevices, d],
    })),
  removeDiscoveredDevice: (id) =>
    set((s) => ({ discoveredDevices: s.discoveredDevices.filter((d) => d.id !== id) })),
  clearDiscoveredDevices: () => set({ discoveredDevices: [] }),

  // Room
  room: null,
  setRoom: (room) => set({ room }),
  updateRoomDevices: (devices) =>
    set((s) => (s.room ? { room: { ...s.room, devices } } : {})),

  // Sync
  syncEnabled: false,
  setSyncEnabled: (syncEnabled) => set({ syncEnabled }),

  // Clipboard history
  clipHistory: [],
  prependClipItem: (item) =>
    set((s) => ({ clipHistory: [item, ...s.clipHistory].slice(0, 50) })),
  setClipHistory: (clipHistory) => set({ clipHistory }),
  clearHistory: () => set({ clipHistory: [] }),

  // Settings
  allowedContentTypes: ['text', 'image', 'document'],
  setAllowedContentTypes: (allowedContentTypes) => set({ allowedContentTypes }),
  syncText: true,
  setSyncText: (syncText) => set({ syncText }),
  syncImages: true,
  setSyncImages: (syncImages) => set({ syncImages }),
  syncLinks: false,
  setSyncLinks: (syncLinks) => set({ syncLinks }),
  autoConnect: true,
  setAutoConnect: (autoConnect) => set({ autoConnect }),
  clearHistoryOnExit: false,
  setClearHistoryOnExit: (clearHistoryOnExit) => set({ clearHistoryOnExit }),
  relayUrl: 'ws://localhost:3001',
  setRelayUrl: (relayUrl) => set({ relayUrl }),

  // Error
  errorInfo: null,
  setError: (errorInfo) => set({ errorInfo }),

  // Sync toast
  syncToast: null,
  setSyncToast: (syncToast) => set({ syncToast }),
}));
