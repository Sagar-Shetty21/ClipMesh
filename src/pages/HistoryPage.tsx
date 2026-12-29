import { useState, useCallback } from 'react';
import clsx from 'clsx';
import {
  FileText, Image, Link, Code, Share2, Copy, Check,
  Monitor, Clock, RefreshCw,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { Badge } from '../components/ui/Controls';

import type { ClipItem } from '../types';

function formatTime(iso: string) {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch { return ''; }
}

function formatRelative(iso: string) {
  try {
    const diff = Date.now() - new Date(iso).getTime();
    if (diff < 5000)  return 'just now';
    if (diff < 60000) return `${Math.floor(diff / 1000)}s ago`;
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
    return formatTime(iso);
  } catch { return ''; }
}



function isUrl(text: string) {
  return /^https?:\/\//.test(text.trim());
}

function isCode(text: string) {
  return /[{}\[\]();=>]/.test(text) && text.includes('\n');
}

function getTextVariant(payload: string): 'url' | 'code' | 'text' {
  if (isUrl(payload)) return 'url';
  if (isCode(payload)) return 'code';
  return 'text';
}

interface ClipCardProps {
  item: ClipItem;
  isActive?: boolean;
  deviceName?: string;
}

function ClipCard({ item, isActive, deviceName }: ClipCardProps) {
  const [copied, setCopied] = useState(false);
  const variant = item.contentType === 'text' ? getTextVariant(item.payload) : item.contentType;

  const copy = useCallback(() => {
    navigator.clipboard.writeText(item.payload);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [item.payload]);

  return (
    <div className={clsx('clip-card', isActive && 'active')}>
      {/* Header */}
      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="flex items-center gap-2 min-w-0">
          {variant === 'url'  && <Link size={15} className="text-mesh-blue flex-shrink-0" />}
          {variant === 'code' && <Code size={15} className="text-gray-500 flex-shrink-0" />}
          {variant === 'text' && <FileText size={15} className="text-mesh-blue flex-shrink-0" />}
          {item.contentType === 'image' && <Image size={15} className="text-purple-500 flex-shrink-0" />}
          <span className="text-[13.5px] font-semibold text-gray-900 truncate">
            {item.contentType === 'image'
              ? 'Image'
              : item.payload.split('\n')[0].slice(0, 60) || 'Clipboard item'}
          </span>
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          <button
            id={`btn-share-${item.id}`}
            className="btn-icon"
            title="Share"
            onClick={() => navigator.clipboard.writeText(item.payload)}
          >
            <Share2 size={13} />
          </button>
          <button
            id={`btn-copy-${item.id}`}
            className={clsx(
              'btn-icon transition-colors',
              copied && 'text-emerald-500',
            )}
            title="Copy"
            onClick={copy}
          >
            {copied ? <Check size={13} /> : <Copy size={13} />}
          </button>
        </div>
      </div>

      {/* Content preview */}
      {variant === 'code' ? (
        <pre className="bg-gray-900 text-gray-100 rounded-xl p-3 text-[11.5px] font-mono overflow-x-auto max-h-36 mb-3">
          {item.payload.slice(0, 500)}
        </pre>
      ) : variant === 'url' ? (
        <p className="text-[13px] text-mesh-blue mb-3 truncate">{item.payload}</p>
      ) : item.contentType === 'text' ? (
        <p className="text-[12.5px] text-gray-600 mb-3 line-clamp-3 leading-relaxed bg-gray-50 rounded-xl p-3">
          "{item.payload.slice(0, 300)}{item.payload.length > 300 ? '…"' : '"'}"
        </p>
      ) : null}

      {/* Footer */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-[11.5px] text-mesh-muted">
          <Monitor size={11} />
          <span>
            {deviceName ? `Copied from ${deviceName}` : `Device ${item.sourceDeviceId.slice(0, 8)}`}
          </span>
          <span>·</span>
          <span>{formatTime(item.timestamp)}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <Badge variant={item.contentType === 'image' ? 'amber' : 'blue'}>
            {item.contentType}
          </Badge>
          {item.contentType === 'text' && (
            <Badge variant="gray">{item.payload.length} chars</Badge>
          )}
        </div>
      </div>
    </div>
  );
}

export default function HistoryPage() {
  const { clipHistory, room, syncEnabled, syncToast, selfDeviceId } = useAppStore();

  const [activeItem, ...olderItems] = clipHistory;

  // Group older items by date label
  const today = new Date().toDateString();
  const todayItems = olderItems.filter((i) => {
    try { return new Date(i.timestamp).toDateString() === today; } catch { return true; }
  });
  const earlierItems = olderItems.filter((i) => {
    try { return new Date(i.timestamp).toDateString() !== today; } catch { return false; }
  });

  function getDeviceName(deviceId: string) {
    if (deviceId === selfDeviceId) return 'This Device';
    return room?.devices.find((d) => d.id === deviceId)?.name ?? undefined;
  }

  return (
    <div className="flex-1 flex flex-col overflow-hidden relative">
      {/* Sync status bar */}
      {room && (
        <div className="flex items-center gap-2 px-6 py-2 bg-white border-b border-mesh-border text-[12px] text-mesh-muted">
          <div className="flex items-center gap-1.5">
            {[...Array(3)].map((_, i) => (
              <div
                key={i}
                className="w-5 h-3 bg-primary-200 rounded-sm"
                style={{ opacity: 0.4 + i * 0.3 }}
              />
            ))}
          </div>
          <span>Syncing between {room.devices.length} device{room.devices.length !== 1 ? 's' : ''}</span>
          <span className="status-dot syncing ml-1" />
        </div>
      )}

      {/* Scrollable content */}
      <div className="flex-1 overflow-y-auto p-6 animate-fade-in">
        {clipHistory.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-4 text-mesh-muted">
            <div className="w-16 h-16 rounded-2xl bg-gray-100 flex items-center justify-center">
              <FileText size={28} className="text-gray-300" />
            </div>
            <div className="text-center">
              <p className="text-[14px] font-semibold text-gray-700 mb-1">No clipboard history yet</p>
              <p className="text-[13px] text-mesh-muted">
                {syncEnabled
                  ? 'Copy something on any connected device to see it here.'
                  : 'Enable sync to start sharing clipboard items across devices.'}
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Active clipboard */}
            {activeItem && (
              <section className="mb-5">
                <div className="flex items-center justify-between mb-2">
                  <span className="section-label">Active Clipboard</span>
                  <span className="text-[11px] text-mesh-muted flex items-center gap-1">
                    <Clock size={10} /> Updated {formatRelative(activeItem.timestamp)}
                  </span>
                </div>
                <ClipCard
                  item={activeItem}
                  isActive
                  deviceName={getDeviceName(activeItem.sourceDeviceId)}
                />
              </section>
            )}

            {/* Earlier today */}
            {todayItems.length > 0 && (
              <section className="mb-5">
                <span className="section-label">Earlier Today</span>
                {todayItems.map((item) => (
                  <ClipCard
                    key={item.id}
                    item={item}
                    deviceName={getDeviceName(item.sourceDeviceId)}
                  />
                ))}
              </section>
            )}

            {/* Older */}
            {earlierItems.length > 0 && (
              <section>
                <span className="section-label">Older</span>
                {earlierItems.map((item) => (
                  <ClipCard
                    key={item.id}
                    item={item}
                    deviceName={getDeviceName(item.sourceDeviceId)}
                  />
                ))}
              </section>
            )}
          </>
        )}
      </div>

      {/* Live sync toast */}
      {syncToast && (
        <div className="absolute bottom-5 right-5 flex items-center gap-2 bg-gray-900/90 text-white text-[12px] px-4 py-2.5 rounded-xl shadow-lg animate-slide-in backdrop-blur-sm">
          <RefreshCw size={12} className="animate-spin" />
          {syncToast}
          <div className="w-20 h-1 bg-white/20 rounded-full ml-2">
            <div className="h-1 bg-white/60 rounded-full w-1/2" />
          </div>
        </div>
      )}
    </div>
  );
}
