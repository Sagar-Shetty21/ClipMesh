import { Cloud, Bell, User, CloudOff } from 'lucide-react';
import clsx from 'clsx';
import { useAppStore } from '../../store/useAppStore';

const PAGE_TITLES: Record<string, string> = {
  connection: 'Connection',
  history:    'Clipboard History',
  settings:   'Settings',
  error:      'Sync Status',
};

export default function TopBar() {
  const { currentPage, syncEnabled, room } = useAppStore();

  const isOnline = syncEnabled && room;

  return (
    <header className="topbar">
      <span className="topbar-title">{PAGE_TITLES[currentPage] ?? 'ClipMesh'}</span>

      <div className="flex items-center gap-2">
        {/* Sync status pill */}
        <div
          className={clsx(
            'flex items-center gap-1.5 px-3 py-1 rounded-full text-[12px] font-medium',
            isOnline
              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
              : 'bg-gray-100 text-gray-500 border border-gray-200',
          )}
        >
          {isOnline ? <Cloud size={12} /> : <CloudOff size={12} />}
          {isOnline ? 'In Sync' : 'Offline'}
        </div>

        {/* Notification bell */}
        <button id="btn-notifications" className="btn-icon relative" title="Notifications">
          <Bell size={16} />
        </button>

        {/* Profile */}
        <button id="btn-profile" className="btn-icon" title="Profile">
          <div className="w-6 h-6 rounded-full bg-primary-200 flex items-center justify-center">
            <User size={13} className="text-primary-700" />
          </div>
        </button>
      </div>
    </header>
  );
}
