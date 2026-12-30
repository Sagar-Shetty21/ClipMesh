import React, { useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import { openUrl } from '@tauri-apps/plugin-opener';
import './index.css';
import App from './App';
import { useAppStore } from './store/useAppStore';
import { tauriCommands, tauriEvents } from './lib/tauri';
import { refreshAppState } from './lib/syncState';

// Guard against duplicate popups for the same clip id
const handledLinkIds = new Set<string>();

function isHttpUrl(text: string): boolean {
  const trimmed = text.trim();
  if (!/^https?:\/\/\S+$/i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function Bootstrap() {
  const {
    prependClipItem, addDiscoveredDevice, removeDiscoveredDevice,
    setError, setPage, setSyncToast, setRoom,
    setConnectionStatus, setSyncEnabled, setTrustedDevices,
    enqueuePairRequest, removePairRequest,
  } = useAppStore();

  useEffect(() => {
    // Load complete authoritative state from Rust on startup
    refreshAppState();

    // Register Tauri event listeners (StrictMode-safe cleanup)
    let cancelled = false;
    const unsubs: Array<() => void> = [];
    const register = (promise: Promise<() => void>) => {
      promise.then((unsub) => {
        if (cancelled) {
          unsub();
        } else {
          unsubs.push(unsub);
        }
      });
    };

    register(tauriEvents.onClipItemReceived((item) => {
      prependClipItem(item);
      const s = useAppStore.getState();
      if (item.sourceDeviceId === s.selfDeviceId) return;
      const dev = s.room?.devices.find((d) => d.id === item.sourceDeviceId);
      const source = dev?.name ?? item.sourceDeviceId.slice(0, 8);
      setSyncToast(`Synced from ${source}`);
      setTimeout(() => setSyncToast(null), 3000);

      // Auto-open incoming HTTP/HTTPS links if enabled (deduped by clip id)
      if (
        s.syncEnabled &&
        s.syncLinks &&
        item.contentType === 'text' &&
        isHttpUrl(item.payload) &&
        !handledLinkIds.has(item.id)
      ) {
        handledLinkIds.add(item.id);
        const url = item.payload.trim();
        if (s.promptBeforeOpenLink) {
          tauriCommands
            .confirmOpenLink(url, source)
            .then((confirmed) => {
              if (confirmed) {
                openUrl(url).catch((e) =>
                  console.error('[ClipMesh] Failed to open link:', e),
                );
                setSyncToast(`Opened link from ${source}`);
                setTimeout(() => setSyncToast(null), 3000);
              }
            })
            .catch(() => {
              // Fallback to in-app modal if native dialog is unavailable
              s.enqueueLinkPrompt({
                id: item.id,
                url,
                sourceDeviceName: source,
              });
              tauriCommands.focusAppWindow().catch(() => {});
            });
        } else {
          openUrl(url).catch((e) =>
            console.error('[ClipMesh] Failed to auto-open link:', e),
          );
          setSyncToast(`Opened link from ${source}`);
          setTimeout(() => setSyncToast(null), 3000);
        }
      }
    }));

    register(tauriEvents.onDeviceDiscovered((device) => {
      addDiscoveredDevice(device);
    }));

    register(tauriEvents.onDeviceLost((id) => {
      removeDiscoveredDevice(id);
    }));

    register(tauriEvents.onRoomUpdated((room) => {
      setRoom(room);
      setConnectionStatus('connected');
      // Derive our own syncEnabled from the authoritative room snapshot instead of forcing true
      const s = useAppStore.getState();
      const me = room.devices.find((d) => d.id === s.selfDeviceId);
      if (me) {
        setSyncEnabled(me.syncEnabled);
      }
    }));

    register(tauriEvents.onDeviceJoined((device) => {
      const s = useAppStore.getState();
      if (s.room) {
        const exists = s.room.devices.some((d) => d.id === device.id);
        if (exists) {
          s.updateRoomDevices(
            s.room.devices.map((d) => (d.id === device.id ? { ...d, ...device } : d)),
          );
        } else {
          s.updateRoomDevices([...s.room.devices, device]);
        }
      } else {
        refreshAppState();
      }
    }));

    register(tauriEvents.onDeviceLeft((deviceId) => {
      const s = useAppStore.getState();
      if (s.room) {
        const remaining = s.room.devices.filter((d) => d.id !== deviceId);
        const onlySelfLeft = remaining.every((d) => d.id === s.selfDeviceId);
        if (s.room.mode === 'local' && onlySelfLeft) {
          s.setRoom(null);
          s.setSyncEnabled(false);
          s.setConnectionStatus('idle');
        } else {
          s.updateRoomDevices(remaining);
        }
      }
    }));

    register(tauriEvents.onPairRequest((req) => {
      enqueuePairRequest(req);
      tauriCommands.focusAppWindow().catch(() => {});
    }));

    register(tauriEvents.onPairRequestExpired((requestId) => {
      removePairRequest(requestId);
    }));

    register(tauriEvents.onTrustedDevicesUpdated((devices) => {
      setTrustedDevices(devices);
    }));

    register(tauriEvents.onRoomDropped((message) => {
      const s = useAppStore.getState();
      s.setRoom(null);
      s.setSyncEnabled(false);
      s.setConnectionStatus('idle');
      s.setSyncToast(message || 'The host closed the room.');
      s.setPage('connection');
      setTimeout(() => s.setSyncToast(null), 4000);
    }));

    register(tauriEvents.onFileItemUpdated((item) => {
      useAppStore.getState().upsertClipItem(item);
    }));

    register(tauriEvents.onFileShareNotice((message) => {
      setSyncToast(message);
      setTimeout(() => setSyncToast(null), 4000);
    }));

    register(tauriEvents.onConnectionLost((info) => {
      setError({
        message: info.message,
        type: info.type as any,
        lastAttempt: new Date().toISOString(),
      });
      setConnectionStatus('error');
      setPage('error');
    }));

    register(tauriEvents.onRoomSettingsUpdated((settings) => {
      const s = useAppStore.getState();
      if (s.room) {
        s.setRoom({
          ...s.room,
          maxDevices: settings.maxDevices,
          allowedContentTypes: settings.allowedContentTypes,
        });
      }
    }));

    return () => {
      cancelled = true;
      unsubs.forEach((u) => u());
    };
  }, []);

  return <App />;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Bootstrap />
  </React.StrictMode>,
);
