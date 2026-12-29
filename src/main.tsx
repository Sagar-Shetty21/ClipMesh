import React, { useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';
import { useAppStore } from './store/useAppStore';
import { tauriCommands, tauriEvents } from './lib/tauri';

function Bootstrap() {
  const {
    setSelfDevice, prependClipItem, addDiscoveredDevice, removeDiscoveredDevice,
    setError, setPage, setSyncToast,
  } = useAppStore();

  useEffect(() => {
    // Load device info
    tauriCommands.getDeviceInfo()
      .then(({ id, name }) => setSelfDevice(id, name))
      .catch(() => setSelfDevice('local-dev', 'My Device'));

    // Load existing history
    tauriCommands.getClipHistory()
      .then((items) => useAppStore.getState().setClipHistory(items))
      .catch(() => {});

    // Register Tauri event listeners
    const unsubs: Array<() => void> = [];

    tauriEvents.onClipItemReceived((item) => {
      prependClipItem(item);
      const source = item.sourceDeviceId;
      setSyncToast(`Syncing content from ${source}…`);
      setTimeout(() => setSyncToast(null), 3000);
    }).then((u) => unsubs.push(u));

    tauriEvents.onDeviceDiscovered((device) => {
      addDiscoveredDevice(device);
    }).then((u) => unsubs.push(u));

    tauriEvents.onDeviceLost((id) => {
      removeDiscoveredDevice(id);
    }).then((u) => unsubs.push(u));

    tauriEvents.onConnectionLost((info) => {
      setError({
        message: info.message,
        type: info.type as any,
        lastAttempt: new Date().toISOString(),
      });
      setPage('error');
    }).then((u) => unsubs.push(u));

    tauriEvents.onRoomSettingsUpdated((settings) => {
      const s = useAppStore.getState();
      if (s.room) {
        s.setRoom({
          ...s.room,
          maxDevices: settings.maxDevices,
          allowedContentTypes: settings.allowedContentTypes,
        });
      }
    }).then((u) => unsubs.push(u));

    return () => unsubs.forEach((u) => u());
  }, []);

  return <App />;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Bootstrap />
  </React.StrictMode>,
);
