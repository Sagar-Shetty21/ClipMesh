import { create } from 'zustand';
import type {
  ApprovalMode, ClipItem, Device, Room, ErrorInfo, FileShareSettings,
  ConnectionStatus, AppPage, ContentType, LinkOpenPrompt, PairRequest, TrustedDevice,
} from '../types';

function readBoolPref(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
  } catch {}
  return fallback;
}

function writeBoolPref(key: string, value: boolean) {
  try {
    localStorage.setItem(key, String(value));
  } catch {}
}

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
  upsertClipItem: (item: ClipItem) => void;
  setClipHistory: (items: ClipItem[]) => void;
  clearHistory: () => void;

  // ── Settings ──────────────────────────────────────────────────────────────
  fileShareSettings: FileShareSettings;
  setFileShareSettings: (s: FileShareSettings) => void;
  allowedContentTypes: ContentType[];
  setAllowedContentTypes: (types: ContentType[]) => void;
  syncText: boolean;
  setSyncText: (v: boolean) => void;
  syncImages: boolean;
  setSyncImages: (v: boolean) => void;
  syncLinks: boolean;
  setSyncLinks: (v: boolean) => void;
  promptBeforeOpenLink: boolean;
  setPromptBeforeOpenLink: (v: boolean) => void;
  linkPrompts: LinkOpenPrompt[];
  enqueueLinkPrompt: (p: LinkOpenPrompt) => void;
  removeLinkPrompt: (id: string) => void;
  autoConnect: boolean;
  setAutoConnect: (v: boolean) => void;
  clearHistoryOnExit: boolean;
  setClearHistoryOnExit: (v: boolean) => void;
  relayUrl: string;
  setRelayUrl: (url: string) => void;
  isCustomRelay: boolean;
  setIsCustomRelay: (v: boolean) => void;
  approvalMode: ApprovalMode;
  setApprovalMode: (mode: ApprovalMode) => void;
  trustedDevices: TrustedDevice[];
  setTrustedDevices: (devices: TrustedDevice[]) => void;

  // ── Incoming pair requests ────────────────────────────────────────────────
  pairRequests: PairRequest[];
  enqueuePairRequest: (req: PairRequest) => void;
  removePairRequest: (requestId: string) => void;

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
        ? s.discoveredDevices.map((x) => (x.id === d.id ? { ...x, ...d } : x))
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
    set((s) => ({
      clipHistory: s.clipHistory.some((x) => x.id === item.id)
        ? s.clipHistory
        : [item, ...s.clipHistory].slice(0, 50),
    })),
  upsertClipItem: (item) =>
    set((s) => {
      const idx = s.clipHistory.findIndex((x) => x.id === item.id);
      if (idx === -1) {
        return { clipHistory: [item, ...s.clipHistory].slice(0, 50) };
      }
      const next = [...s.clipHistory];
      next[idx] = item;
      return { clipHistory: next };
    }),
  setClipHistory: (clipHistory) => set({ clipHistory }),
  clearHistory: () => set({ clipHistory: [] }),

  // Settings
  fileShareSettings: {
    enabled: true,
    watchClipboard: true,
    promptBeforeSave: true,
    maxFileSizeMb: 100,
    saveDir: '',
    categories: {
      image: true,
      document: true,
      archive: true,
      media: true,
      code: true,
      other: false,
    },
  },
  setFileShareSettings: (fileShareSettings) => set({ fileShareSettings }),
  allowedContentTypes: ['text', 'image', 'document'],
  setAllowedContentTypes: (allowedContentTypes) => set({ allowedContentTypes }),
  syncText: true,
  setSyncText: (syncText) => set({ syncText }),
  syncImages: true,
  setSyncImages: (syncImages) => set({ syncImages }),
  syncLinks: readBoolPref('clipmesh_sync_links', false),
  setSyncLinks: (syncLinks) => {
    writeBoolPref('clipmesh_sync_links', syncLinks);
    set({ syncLinks });
  },
  promptBeforeOpenLink: readBoolPref('clipmesh_prompt_open_link', true),
  setPromptBeforeOpenLink: (promptBeforeOpenLink) => {
    writeBoolPref('clipmesh_prompt_open_link', promptBeforeOpenLink);
    set({ promptBeforeOpenLink });
  },
  linkPrompts: [],
  enqueueLinkPrompt: (p) =>
    set((s) => ({
      linkPrompts: s.linkPrompts.some((x) => x.id === p.id)
        ? s.linkPrompts
        : [...s.linkPrompts, p],
    })),
  removeLinkPrompt: (id) =>
    set((s) => ({
      linkPrompts: s.linkPrompts.filter((x) => x.id !== id),
    })),
  autoConnect: true,
  setAutoConnect: (autoConnect) => set({ autoConnect }),
  clearHistoryOnExit: false,
  setClearHistoryOnExit: (clearHistoryOnExit) => set({ clearHistoryOnExit }),
  relayUrl: '',
  setRelayUrl: (relayUrl) => set({ relayUrl }),
  isCustomRelay: false,
  setIsCustomRelay: (isCustomRelay) => set({ isCustomRelay }),
  approvalMode: 'always_prompt',
  setApprovalMode: (approvalMode) => set({ approvalMode }),
  trustedDevices: [],
  setTrustedDevices: (trustedDevices) => set({ trustedDevices }),

  // Incoming pair requests
  pairRequests: [],
  enqueuePairRequest: (req) =>
    set((s) => ({
      pairRequests: s.pairRequests.some((r) => r.requestId === req.requestId)
        ? s.pairRequests
        : [...s.pairRequests, req],
    })),
  removePairRequest: (requestId) =>
    set((s) => ({
      pairRequests: s.pairRequests.filter((r) => r.requestId !== requestId),
    })),

  // Error
  errorInfo: null,
  setError: (errorInfo) => set({ errorInfo }),

  // Sync toast
  syncToast: null,
  setSyncToast: (syncToast) => set({ syncToast }),
}));
