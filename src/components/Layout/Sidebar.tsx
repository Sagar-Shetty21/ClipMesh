import clsx from 'clsx';
import {
  RefreshCw, History, Settings, Play, Pause,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { tauriCommands } from '../../lib/tauri';
import type { AppPage } from '../../types';

const NAV_ITEMS: { id: AppPage; label: string; icon: React.ReactNode }[] = [
  { id: 'connection', label: 'Connection', icon: <RefreshCw size={15} /> },
  { id: 'history',    label: 'History',    icon: <History size={15} /> },
  { id: 'settings',  label: 'Settings',   icon: <Settings size={15} /> },
];

export default function Sidebar() {
  const { currentPage, setPage, syncEnabled, setSyncEnabled, room, selfDeviceId, updateRoomDevices } =
    useAppStore();

  const toggleSync = async () => {
    const next = !syncEnabled;
    setSyncEnabled(next);
    if (room && selfDeviceId) {
      updateRoomDevices(
        room.devices.map((d) =>
          d.id === selfDeviceId ? { ...d, syncEnabled: next } : d,
        ),
      );
    }
    try {
      await tauriCommands.setSyncEnabled(next);
    } catch (e) {
      console.error('[Sidebar] Failed to toggle sync:', e);
      // Revert optimistic update on failure
      setSyncEnabled(!next);
    }
  };

  return (
    <aside className="sidebar">
      {/* Logo */}
      <div className="sidebar-logo">
        <img
          src="/clipmesh-icon.png"
          alt="ClipMesh"
          className="w-7 h-7 rounded-lg object-cover flex-shrink-0"
        />
        <span className="sidebar-logo-text">ClipMesh</span>
      </div>
      <p className="sidebar-version">v0.1.0</p>

      {/* Sync badge */}
      {syncEnabled && (
        <div className="mx-4 mb-3 flex items-center gap-1.5 text-[11px] text-emerald-600 font-medium">
          <span className="status-dot syncing" />
          Active Syncing
        </div>
      )}

      {/* Nav */}
      <nav className="sidebar-nav">
        {NAV_ITEMS.map(({ id, label, icon }) => (
          <button
            key={id}
            id={`nav-${id}`}
            onClick={() => setPage(id)}
            className={clsx('nav-item', currentPage === id && 'active')}
          >
            {icon}
            {label}
          </button>
        ))}
      </nav>

      {/* Footer */}
      <div className="sidebar-footer">
        {room ? (
          <button
            id="btn-toggle-sync"
            onClick={toggleSync}
            className={clsx(
              'w-full flex items-center justify-center gap-2 rounded-xl py-2.5 text-[13px] font-semibold transition-all duration-150',
              syncEnabled
                ? 'bg-emerald-500 text-white hover:bg-emerald-600'
                : 'bg-mesh-blue text-white hover:bg-mesh-blue-dark',
            )}
          >
            {syncEnabled ? <Pause size={14} /> : <Play size={14} />}
            {syncEnabled ? 'Pause Sync' : 'Start Sync'}
          </button>
        ) : (
          <button
            id="btn-start-sync"
            disabled
            className="w-full flex items-center justify-center gap-2 bg-gray-200 text-gray-400 rounded-xl py-2.5 text-[13px] font-semibold cursor-not-allowed"
          >
            <Play size={14} />
            Start Sync
          </button>
        )}
      </div>
    </aside>
  );
}
