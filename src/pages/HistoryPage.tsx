import { useState, useCallback, useEffect } from 'react';
import clsx from 'clsx';
import {
  FileText, Image, Link, Code, Share2, Copy, Check, Monitor, Clock, RefreshCw,
  Upload, Download, X, FolderOpen, ExternalLink, Film, FileArchive, File as FileIcon,
} from 'lucide-react';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { useAppStore } from '../store/useAppStore';
import { tauriCommands } from '../lib/tauri';
import { Badge } from '../components/ui/Controls';
import type { ClipItem, FileCategory } from '../types';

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

function formatBytes(bytes: number) {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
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

function FileCategoryIcon({ category, mimeType }: { category: FileCategory; mimeType: string }) {
  if (category === 'image') return <Image size={15} className="text-purple-500 flex-shrink-0" />;
  if (category === 'media' && mimeType.startsWith('video/')) {
    return <Film size={15} className="text-indigo-500 flex-shrink-0" />;
  }
  if (category === 'archive') return <FileArchive size={15} className="text-amber-500 flex-shrink-0" />;
  if (category === 'code') return <Code size={15} className="text-gray-600 flex-shrink-0" />;
  if (category === 'document') return <FileText size={15} className="text-mesh-blue flex-shrink-0" />;
  return <FileIcon size={15} className="text-gray-500 flex-shrink-0" />;
}

interface ClipCardProps {
  item: ClipItem;
  isActive?: boolean;
  deviceName?: string;
  isSelf?: boolean;
}

function FileClipCard({ item, isActive, deviceName, isSelf }: ClipCardProps) {
  const meta = item.fileMeta;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  if (!meta) return null;

  const isImage = meta.category === 'image';
  const isVideo = meta.mimeType.startsWith('video/');
  const canDownload = meta.status === 'available' || meta.status === 'declined';
  const isSaved = meta.status === 'saved' && Boolean(meta.localPath);
  const isDownloading = meta.status === 'downloading';

  const handleDownload = async () => {
    setErr('');
    setBusy(true);
    try {
      await tauriCommands.downloadSharedFile(meta.transferId);
    } catch (e: any) {
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = () => {
    tauriCommands.cancelFileDownload(meta.transferId).catch(() => {});
  };

  const handleOpen = () => {
    if (!meta.localPath) return;
    tauriCommands.openLocalFile(meta.localPath).catch((e) => setErr(String(e)));
  };

  const handleReveal = () => {
    if (!meta.localPath) return;
    revealItemInDir(meta.localPath).catch((e) => setErr(String(e)));
  };

  const statusVariant =
    meta.status === 'saved'
      ? 'green'
      : meta.status === 'downloading'
        ? 'blue'
        : meta.status === 'declined'
          ? 'amber'
          : meta.status === 'unavailable'
            ? 'red'
            : 'blue';

  const statusLabel =
    meta.status === 'saved'
      ? (isSelf ? 'Shared' : 'Saved')
      : meta.status === 'downloading'
        ? `${meta.progress}%`
        : meta.status === 'declined'
          ? 'Declined'
          : meta.status === 'unavailable'
            ? 'Unavailable'
            : 'Available';

  return (
    <div className={clsx('clip-card', isActive && 'active')}>
      {/* Header */}
      <div className="flex items-start justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <FileCategoryIcon category={meta.category} mimeType={meta.mimeType} />
          <span className="text-[13.5px] font-semibold text-gray-900 truncate">
            {meta.fileName}
          </span>
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <Badge variant={statusVariant}>{statusLabel}</Badge>
          {meta.extension && <Badge variant="gray">.{meta.extension}</Badge>}
        </div>
      </div>

      {/* Image preview */}
      {isImage && meta.previewUrl && meta.status !== 'unavailable' && (
        <div
          className={clsx(
            'mb-3 rounded-xl overflow-hidden bg-gray-50 border border-mesh-border max-h-56 flex items-center justify-center',
            isSaved && 'cursor-pointer',
          )}
          onClick={isSaved ? handleOpen : undefined}
        >
          <img
            src={meta.previewUrl}
            alt={meta.fileName}
            loading="lazy"
            className="max-h-56 w-auto object-contain"
          />
        </div>
      )}

      {/* Video preview (inline when saved / on sender; placeholder before download) */}
      {isVideo && (
        isSaved && meta.previewUrl ? (
          <div className="mb-3 rounded-xl overflow-hidden bg-black border border-mesh-border">
            <video
              controls
              preload="metadata"
              src={meta.previewUrl}
              className="w-full max-h-60 object-contain"
            />
          </div>
        ) : (
          <div className="mb-3 rounded-xl bg-gray-50 border border-dashed border-mesh-border px-4 py-5 flex items-center justify-center gap-2 text-[12px] text-mesh-muted">
            <Film size={16} className="text-indigo-400" />
            <span>
              {meta.status === 'unavailable'
                ? 'Video no longer available'
                : 'Download video to preview inline'}
            </span>
          </div>
        )
      )}

      {/* Download progress bar */}
      {isDownloading && (
        <div className="mb-3">
          <div className="w-full h-2 bg-primary-100 rounded-full overflow-hidden mb-1">
            <div
              className="h-2 bg-mesh-blue transition-all duration-150"
              style={{ width: `${meta.progress}%` }}
            />
          </div>
          <p className="text-[11px] text-mesh-muted font-mono">
            {formatBytes(meta.bytesTransferred)} / {formatBytes(meta.sizeBytes)}
          </p>
        </div>
      )}

      {(err || meta.error) && (
        <p className="text-[11.5px] text-red-500 bg-red-50 border border-red-100 rounded-lg px-2.5 py-1.5 mb-2.5">
          {err || meta.error}
        </p>
      )}

      {/* Footer */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 text-[11.5px] text-mesh-muted">
          <Monitor size={11} />
          <span>
            {deviceName ? `From ${deviceName}` : `Device ${item.sourceDeviceId.slice(0, 8)}`}
          </span>
          <span>·</span>
          <span>{formatBytes(meta.sizeBytes)}</span>
          <span>·</span>
          <span>{formatTime(item.timestamp)}</span>
        </div>

        <div className="flex items-center gap-1.5">
          {isDownloading && (
            <button
              type="button"
              onClick={handleCancel}
              className="btn-secondary btn-sm text-red-500 hover:bg-red-50"
            >
              <X size={12} /> Cancel
            </button>
          )}
          {canDownload && (
            <button
              type="button"
              onClick={handleDownload}
              disabled={busy}
              className="btn-primary btn-sm"
            >
              <Download size={12} /> {busy ? 'Starting…' : 'Download'}
            </button>
          )}
          {isSaved && (
            <>
              <button
                type="button"
                onClick={handleReveal}
                className="btn-secondary btn-sm"
                title="Show in folder"
              >
                <FolderOpen size={12} /> Folder
              </button>
              <button
                type="button"
                onClick={handleOpen}
                className="btn-primary btn-sm"
              >
                <ExternalLink size={12} /> Open
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function ClipCard({ item, isActive, deviceName, isSelf }: ClipCardProps) {
  const [copied, setCopied] = useState(false);

  const copy = useCallback(() => {
    navigator.clipboard.writeText(item.payload);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [item.payload]);

  if (item.contentType === 'file') {
    return (
      <FileClipCard
        item={item}
        isActive={isActive}
        deviceName={deviceName}
        isSelf={isSelf}
      />
    );
  }

  const variant = item.contentType === 'text' ? getTextVariant(item.payload) : item.contentType;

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
  const {
    clipHistory, room, syncEnabled, syncToast, setSyncToast, selfDeviceId,
    fileShareSettings,
  } = useAppStore();
  const [dragging, setDragging] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');

  const canSendFiles = Boolean(
    fileShareSettings.enabled &&
      room &&
      room.mode === 'local' &&
      room.devices.some((d) => d.id !== selfDeviceId),
  );

  const handleSendFiles = async () => {
    setSendError('');
    setSending(true);
    try {
      await tauriCommands.pickAndSendFiles();
    } catch (e: any) {
      setSendError(String(e));
    } finally {
      setSending(false);
    }
  };

  // Native Tauri drag-and-drop gives us real OS file paths
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;

    getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === 'enter' || event.payload.type === 'over') {
          setDragging(true);
        } else if (event.payload.type === 'leave') {
          setDragging(false);
        } else if (event.payload.type === 'drop') {
          setDragging(false);
          const paths = event.payload.paths;
          if (!paths || paths.length === 0) return;
          setSendError('');
          tauriCommands.sendFiles(paths).catch((e) => {
            setSendError(String(e));
            setSyncToast(String(e));
            setTimeout(() => setSyncToast(null), 4000);
          });
        }
      })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, [setSyncToast]);

  const [activeItem, ...olderItems] = clipHistory;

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
      {/* Top sync + Send File bar */}
      <div className="flex items-center justify-between gap-2 px-6 py-2 bg-white border-b border-mesh-border text-[12px] text-mesh-muted">
        <div className="flex items-center gap-2 min-w-0">
          {room ? (
            <>
              <div className="flex items-center gap-1.5">
                {[...Array(3)].map((_, i) => (
                  <div
                    key={i}
                    className="w-5 h-3 bg-primary-200 rounded-sm"
                    style={{ opacity: 0.4 + i * 0.3 }}
                  />
                ))}
              </div>
              <span className="truncate">
                {room.mode === 'local' ? 'Wi-Fi' : 'Internet'} · {room.devices.length} device{room.devices.length !== 1 ? 's' : ''}
              </span>
              <span className={clsx('status-dot ml-1', syncEnabled ? 'syncing' : 'offline')} />
            </>
          ) : (
            <span>Not connected to any device</span>
          )}
        </div>

        <button
          id="btn-send-file-history"
          type="button"
          onClick={handleSendFiles}
          disabled={!canSendFiles || sending}
          title={
            !fileShareSettings.enabled
              ? 'Enable file sharing in Settings'
              : room?.mode !== 'local'
                ? 'File sharing currently works over local Wi-Fi only'
                : 'Send files over Wi-Fi'
          }
          className="btn-secondary btn-sm flex-shrink-0"
        >
          <Upload size={12} />
          {sending ? 'Sending…' : 'Send File'}
        </button>
      </div>

      {sendError && (
        <div className="mx-6 mt-3 flex items-center justify-between gap-2 text-[12px] text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
          <span>{sendError}</span>
          <button type="button" onClick={() => setSendError('')} className="text-red-400 hover:text-red-600">
            <X size={13} />
          </button>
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
                  ? 'Copy text, or drop files here to share over Wi-Fi.'
                  : 'Enable sync to start sharing clipboard items across devices.'}
              </p>
            </div>
          </div>
        ) : (
          <>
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
                  isSelf={activeItem.sourceDeviceId === selfDeviceId}
                />
              </section>
            )}

            {todayItems.length > 0 && (
              <section className="mb-5">
                <span className="section-label">Earlier Today</span>
                {todayItems.map((item) => (
                  <ClipCard
                    key={item.id}
                    item={item}
                    deviceName={getDeviceName(item.sourceDeviceId)}
                    isSelf={item.sourceDeviceId === selfDeviceId}
                  />
                ))}
              </section>
            )}

            {earlierItems.length > 0 && (
              <section>
                <span className="section-label">Older</span>
                {earlierItems.map((item) => (
                  <ClipCard
                    key={item.id}
                    item={item}
                    deviceName={getDeviceName(item.sourceDeviceId)}
                    isSelf={item.sourceDeviceId === selfDeviceId}
                  />
                ))}
              </section>
            )}
          </>
        )}
      </div>

      {/* Drag & drop overlay */}
      {dragging && (
        <div className="absolute inset-3 z-40 rounded-2xl border-2 border-dashed border-mesh-blue bg-primary-50/90 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2 pointer-events-none animate-fade-in">
          <div className="w-12 h-12 rounded-2xl bg-mesh-blue text-white flex items-center justify-center">
            <Upload size={22} />
          </div>
          <p className="text-[15px] font-bold text-gray-900">Drop files to share</p>
          <p className="text-[12.5px] text-mesh-muted">
            {canSendFiles
              ? 'Streams directly over local Wi-Fi'
              : 'Connect over Wi-Fi first to share files'}
          </p>
        </div>
      )}

      {/* Live sync toast */}
      {syncToast && (
        <div className="absolute bottom-5 right-5 flex items-center gap-2 bg-gray-900/90 text-white text-[12px] px-4 py-2.5 rounded-xl shadow-lg animate-slide-in backdrop-blur-sm">
          <RefreshCw size={12} className="animate-spin" />
          {syncToast}
        </div>
      )}
    </div>
  );
}
