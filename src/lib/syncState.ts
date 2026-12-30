import { tauriCommands } from './tauri';
import { useAppStore } from '../store/useAppStore';

/**
 * Pull the authoritative application state directly from the Rust backend
 * and reconcile the Zustand store so all pages, pills, and lists stay in sync.
 */
export async function refreshAppState(): Promise<void> {
  try {
    const snap = await tauriCommands.getAppSnapshot();
    const s = useAppStore.getState();

    s.setSelfDevice(snap.deviceId, snap.deviceName);
    s.setRoom(snap.room);
    s.setSyncEnabled(snap.syncEnabled);
    s.setRelayUrl(snap.relayUrl);
    s.setIsCustomRelay(snap.isCustomRelay);
    s.setApprovalMode(snap.approvalMode);
    s.setTrustedDevices(snap.trustedDevices);
    s.setAllowedContentTypes(snap.allowedContentTypes);
    s.setClipHistory(snap.clipHistory);
    if (snap.fileShareSettings) {
      s.setFileShareSettings(snap.fileShareSettings);
    }

    // Hydrate any LAN peers discovered in the background before the UI mounted
    if (Array.isArray(snap.discoveredPeers)) {
      snap.discoveredPeers.forEach((peer) => s.addDiscoveredDevice(peer));
    }

    if (snap.room) {
      s.setConnectionMode(snap.room.mode === 'internet' ? 'internet' : 'wifi');
      s.setConnectionStatus('connected');
    } else if (snap.discoveryActive) {
      s.setConnectionMode('wifi');
      s.setConnectionStatus('discovering');
    } else {
      s.setConnectionMode(null);
      if (s.connectionStatus !== 'connecting' && s.connectionStatus !== 'error') {
        s.setConnectionStatus('idle');
      }
    }
  } catch (e) {
    console.error('[ClipMesh] Failed to refresh app state:', e);
  }
}
