import { Cloud, Bell, User, CloudOff } from 'lucide-react';
import clsx from 'clsx';
import { useAppStore } from '../../store/useAppStore';

const PAGE_TITLES: Record<string, string> = {
  connection: 'Connection',
  history:    'Clipboard History',
  settings:   'Settings',
  profile:    'Profile & System',
  error:      'Sync Status',
};

export default function TopBar() {
  const { currentPage, setPage, syncEnabled, room, selfDeviceId } = useAppStore();

  const peerCount = room
    ? room.devices.filter((d) => d.id !== selfDeviceId).length
    : 0;
  const isInSync = Boolean(syncEnabled && room && peerCount > 0);
  const isWaiting = Boolean(syncEnabled && room && peerCount === 0);
  const isPaused = Boolean(!syncEnabled && room);

  const pillLabel = isInSync
    ? `In Sync (${peerCount})`
    : isWaiting
      ? 'Waiting for peer'
      : isPaused
        ? 'Paused'
        : 'Offline';

  return (
    <header className="topbar">
      <span className="topbar-title">{PAGE_TITLES[currentPage] ?? 'ClipMesh'}</span>

      <div className="flex items-center gap-2">
        {/* Sync status pill */}
        <button
          type="button"
          onClick={() => setPage('connection')}
          title="View active connections"
          className={clsx(
            'flex items-center gap-1.5 px-3 py-1 rounded-full text-[12px] font-medium transition-colors',
            isInSync
              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
              : isWaiting
                ? 'bg-primary-50 text-primary-700 border border-primary-200 hover:bg-primary-100'
                : isPaused
                  ? 'bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100'
                  : 'bg-gray-100 text-gray-500 border border-gray-200 hover:bg-gray-200',
          )}
        >
          {isInSync || isWaiting ? <Cloud size={12} /> : <CloudOff size={12} />}
          {pillLabel}
        </button>

        {/* Notification bell */}
        <button id="btn-notifications" className="btn-icon relative" title="Notifications">
          <Bell size={16} />
        </button>

        {/* Profile */}
        <button
          id="btn-profile"
          className={clsx('btn-icon', currentPage === 'profile' && 'bg-primary-50')}
          title="Device Profile & System Info"
          onClick={() => setPage('profile')}
        >
          <div
            className={clsx(
              'w-6 h-6 rounded-full flex items-center justify-center transition-colors',
              currentPage === 'profile' ? 'bg-mesh-blue' : 'bg-primary-200',
            )}
          >
            <User
              size={13}
              className={currentPage === 'profile' ? 'text-white' : 'text-primary-700'}
            />
          </div>
        </button>
      </div>
    </header>
  );
}
