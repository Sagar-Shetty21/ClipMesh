import { Wifi, Shield, Info, Monitor, ExternalLink } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { Toggle, Badge } from '../components/ui/Controls';
import { tauriCommands } from '../lib/tauri';
import type { ContentType } from '../types';

export default function SettingsPage() {
  const {
    syncText, setSyncText,
    syncImages, setSyncImages,
    syncLinks, setSyncLinks,
    autoConnect, setAutoConnect,
    clearHistoryOnExit, setClearHistoryOnExit,
    allowedContentTypes: _allowedContentTypes, setAllowedContentTypes,
    room: _room,
  } = useAppStore();

  const updateAllowedTypes = async (types: ContentType[]) => {
    setAllowedContentTypes(types);
    try {
      await tauriCommands.updateRoomSettings({ allowedContentTypes: types });
    } catch {}
  };

  const handleSyncText = (v: boolean) => {
    setSyncText(v);
    const types: ContentType[] = [
      ...(v ? ['text' as ContentType] : []),
      ...(syncImages ? ['image' as ContentType] : []),
      ...(syncLinks ? ['document' as ContentType] : []),
    ];
    updateAllowedTypes(types);
  };

  const handleSyncImages = (v: boolean) => {
    setSyncImages(v);
    const types: ContentType[] = [
      ...(syncText ? ['text' as ContentType] : []),
      ...(v ? ['image' as ContentType] : []),
      ...(syncLinks ? ['document' as ContentType] : []),
    ];
    updateAllowedTypes(types);
  };

  const handleSyncLinks = (v: boolean) => {
    setSyncLinks(v);
    const types: ContentType[] = [
      ...(syncText ? ['text' as ContentType] : []),
      ...(syncImages ? ['image' as ContentType] : []),
      ...(v ? ['document' as ContentType] : []),
    ];
    updateAllowedTypes(types);
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 animate-fade-in">
      <div className="max-w-[680px] mx-auto space-y-5">
        <div>
          <h1 className="text-[20px] font-bold text-gray-900 mb-1">Preferences</h1>
          <p className="text-[13px] text-mesh-muted">
            Configure how ClipMesh manages your data across devices.
          </p>
        </div>

        {/* ── Sync Preferences ── */}
        <div className="card">
          <div className="flex items-center gap-2 mb-4">
            <div className="w-8 h-8 bg-primary-50 rounded-lg flex items-center justify-center">
              <span className="text-mesh-blue text-base">⟳</span>
            </div>
            <h2 className="text-[14px] font-semibold text-gray-900">Sync Preferences</h2>
          </div>

          <SettingRow
            label="Sync Text"
            description="Automatically share copied text snippets"
            id="toggle-sync-text"
          >
            <Toggle id="toggle-sync-text" checked={syncText} onChange={handleSyncText} />
          </SettingRow>

          <SettingRow
            label="Sync Images"
            description="Support for PNG, JPG and WebP up to 10MB"
            id="toggle-sync-images"
          >
            <Toggle id="toggle-sync-images" checked={syncImages} onChange={handleSyncImages} />
          </SettingRow>

          <SettingRow
            label="Sync Links"
            description="Open shared URLs instantly in default browser"
            id="toggle-sync-links"
            last
          >
            <Toggle id="toggle-sync-links" checked={syncLinks} onChange={handleSyncLinks} />
          </SettingRow>
        </div>

        {/* ── Network + Privacy ── */}
        <div className="grid grid-cols-2 gap-4">
          {/* Network */}
          <div className="card">
            <div className="flex items-center gap-2 mb-4">
              <Wifi size={16} className="text-mesh-blue" />
              <h2 className="text-[14px] font-semibold text-gray-900">Network</h2>
            </div>

            <SettingRow label="Auto-connect" description="Known devices only" id="toggle-autoconnect" last>
              <Toggle id="toggle-autoconnect" checked={autoConnect} onChange={setAutoConnect} />
            </SettingRow>

            <div className="mt-3 flex items-center gap-2 bg-gray-50 rounded-xl px-3 py-2.5">
              <Monitor size={14} className="text-mesh-muted" />
              <span className="text-[12px] text-mesh-muted font-mono">IP: detecting…</span>
            </div>
          </div>

          {/* Privacy */}
          <div className="card">
            <div className="flex items-center gap-2 mb-4">
              <Shield size={16} className="text-mesh-blue" />
              <h2 className="text-[14px] font-semibold text-gray-900">Privacy</h2>
            </div>

            <SettingRow
              label="Clear history on exit"
              description="Wipe local cache when closed"
              id="toggle-clear-history"
              last
            >
              <Toggle
                id="toggle-clear-history"
                checked={clearHistoryOnExit}
                onChange={setClearHistoryOnExit}
              />
            </SettingRow>

            <div className="mt-3 flex items-center justify-between">
              <span className="text-[12.5px] text-gray-700">Encryption Status</span>
              <Badge variant="green">ACTIVE</Badge>
            </div>
          </div>
        </div>

        {/* ── About ── */}
        <div className="card border-dashed">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 bg-mesh-blue rounded-xl flex items-center justify-center">
                <Info size={16} className="text-white" />
              </div>
              <div>
                <p className="text-[13.5px] font-semibold text-gray-900">About ClipMesh</p>
                <p className="text-[12px] text-mesh-muted">Version 0.1.0 (MVP Build)</p>
              </div>
            </div>
            <button className="btn-ghost flex items-center gap-1">
              Check for updates <ExternalLink size={11} />
            </button>
          </div>
        </div>

        {/* ── Promo banner ── */}
        <div className="rounded-2xl overflow-hidden bg-gradient-to-br from-primary-700 to-primary-900 p-5 text-white">
          <h3 className="text-[15px] font-bold mb-1">Secure by Design</h3>
          <p className="text-[12.5px] text-primary-200 leading-relaxed">
            Your clipboard history is never stored on our servers. All transfers are
            relayed directly between devices — end-to-end, across your local network
            or the internet.
          </p>
        </div>
      </div>
    </div>
  );
}

interface SettingRowProps {
  label: string;
  description: string;
  id: string;
  last?: boolean;
  children: React.ReactNode;
}

function SettingRow({ label, description, last, children }: SettingRowProps) {
  return (
    <div className={`flex items-center justify-between py-3 ${!last ? 'border-b border-mesh-border' : ''}`}>
      <div className="min-w-0 mr-4">
        <p className="text-[13px] font-medium text-gray-800">{label}</p>
        <p className="text-[11.5px] text-mesh-muted">{description}</p>
      </div>
      {children}
    </div>
  );
}
