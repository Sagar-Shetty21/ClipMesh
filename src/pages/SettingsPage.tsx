import { useEffect, useState, useCallback } from 'react';
import {
  Wifi, Shield, Info, Monitor, ExternalLink, RefreshCw, Copy, Check, RotateCcw,
  FolderOpen,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { Toggle, Badge } from '../components/ui/Controls';
import { Select } from '../components/ui/Select';
import { tauriCommands } from '../lib/tauri';
import type { ApprovalMode, ContentType, FileCategoryPrefs, FileShareSettings } from '../types';

const FILE_CATEGORY_GROUPS: { key: keyof FileCategoryPrefs; label: string; exts: string }[] = [
  { key: 'image',    label: 'Images',        exts: 'png, jpg, webp, gif, svg, heic' },
  { key: 'document', label: 'Documents',     exts: 'pdf, doc, docx, xls, ppt, txt, md, csv' },
  { key: 'archive',  label: 'Archives',      exts: 'zip, tar, gz, 7z, rar' },
  { key: 'media',    label: 'Audio & Video', exts: 'mp3, wav, flac, mp4, mov, mkv, webm' },
  { key: 'code',     label: 'Code & Data',   exts: 'json, yaml, xml, sql, log, rs, ts, js, py' },
  { key: 'other',    label: 'Other files',   exts: 'Executables, installers & unknown types' },
];

const MAX_SIZE_OPTIONS = [
  { value: 25,   label: '25 MB' },
  { value: 100,  label: '100 MB (default)' },
  { value: 500,  label: '500 MB' },
  { value: 1024, label: '1 GB' },
  { value: 0,    label: 'No limit' },
];

const APPROVAL_OPTIONS: { value: ApprovalMode; label: string; hint: string }[] = [
  {
    value: 'always_prompt',
    label: 'Always prompt',
    hint: 'Ask before allowing any device to connect.',
  },
  {
    value: 'known_only',
    label: 'Known devices only',
    hint: 'Auto-allow previously connected devices; prompt for new ones.',
  },
  {
    value: 'auto_accept',
    label: 'No prompt',
    hint: 'Allow all incoming connection requests automatically.',
  },
];

export default function SettingsPage() {
  const {
    syncText, setSyncText,
    syncImages, setSyncImages,
    syncLinks, setSyncLinks,
    promptBeforeOpenLink, setPromptBeforeOpenLink,
    clearHistoryOnExit, setClearHistoryOnExit,
    relayUrl, setRelayUrl,
    isCustomRelay, setIsCustomRelay,
    approvalMode, setApprovalMode,
    trustedDevices, setTrustedDevices,
    fileShareSettings, setFileShareSettings,
    allowedContentTypes: _allowedContentTypes, setAllowedContentTypes,
    room: _room,
  } = useAppStore();

  const [localIp, setLocalIp] = useState<string | null>(null);
  const [wsPort, setWsPort] = useState<number | null>(null);
  const [ipLoading, setIpLoading] = useState(true);
  const [ipCopied, setIpCopied] = useState(false);

  const [relayInput, setRelayInput] = useState(relayUrl);
  const [relaySaved, setRelaySaved] = useState(false);
  const [relayError, setRelayError] = useState('');

  const fetchLocalIp = useCallback(async () => {
    setIpLoading(true);
    try {
      const info = await tauriCommands.getLocalIp();
      setLocalIp(info.ip);
      setWsPort(info.port);
    } catch {
      setLocalIp(null);
      setWsPort(null);
    } finally {
      setIpLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchLocalIp();
    tauriCommands.getRelayUrl()
      .then((info) => {
        setRelayUrl(info.url);
        setIsCustomRelay(info.isCustom);
        setRelayInput(info.isCustom ? info.url : '');
      })
      .catch(() => {});
    tauriCommands.getApprovalMode()
      .then((mode) => setApprovalMode(mode))
      .catch(() => {});
    tauriCommands.getTrustedDevices()
      .then((devices) => setTrustedDevices(devices))
      .catch(() => {});
    tauriCommands.getFileShareSettings()
      .then((fs) => setFileShareSettings(fs))
      .catch(() => {});
  }, [fetchLocalIp, setRelayUrl, setIsCustomRelay, setApprovalMode, setTrustedDevices, setFileShareSettings]);

  const updateFileSettings = async (patch: Partial<FileShareSettings>) => {
    const next: FileShareSettings = {
      ...fileShareSettings,
      ...patch,
      categories: patch.categories
        ? { ...fileShareSettings.categories, ...patch.categories }
        : fileShareSettings.categories,
    };
    setFileShareSettings(next);
    try {
      const saved = await tauriCommands.setFileShareSettings(next);
      setFileShareSettings(saved);
    } catch {}
  };

  const updateFileCategory = (key: keyof FileCategoryPrefs, value: boolean) => {
    updateFileSettings({
      categories: { ...fileShareSettings.categories, [key]: value },
    });
  };

  const handleChooseSaveFolder = async () => {
    try {
      const chosen = await tauriCommands.pickSaveFolder();
      if (chosen) {
        setFileShareSettings({ ...fileShareSettings, saveDir: chosen });
      }
    } catch {}
  };

  const handleApprovalChange = async (mode: ApprovalMode) => {
    setApprovalMode(mode);
    try {
      const saved = await tauriCommands.setApprovalMode(mode);
      setApprovalMode(saved);
    } catch {}
  };

  const handleClearTrusted = async () => {
    try {
      await tauriCommands.clearTrustedDevices();
      setTrustedDevices([]);
    } catch {}
  };

  const handleCopyIp = () => {
    if (!localIp) return;
    const value = wsPort ? `${localIp}:${wsPort}` : localIp;
    navigator.clipboard.writeText(value);
    setIpCopied(true);
    setTimeout(() => setIpCopied(false), 1600);
  };

  const handleSaveRelay = async () => {
    setRelayError('');
    setRelaySaved(false);
    try {
      const saved = await tauriCommands.setRelayUrl(relayInput);
      setRelayUrl(saved.url);
      setIsCustomRelay(saved.isCustom);
      setRelayInput(saved.isCustom ? saved.url : '');
      setRelaySaved(true);
      setTimeout(() => setRelaySaved(false), 2000);
    } catch (e: any) {
      setRelayError(String(e));
    }
  };

  const handleResetRelay = async () => {
    setRelayError('');
    setRelaySaved(false);
    try {
      const info = await tauriCommands.resetRelayUrl();
      setRelayUrl(info.url);
      setIsCustomRelay(info.isCustom);
      setRelayInput('');
      setRelaySaved(true);
      setTimeout(() => setRelaySaved(false), 2000);
    } catch (e: any) {
      setRelayError(String(e));
    }
  };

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
      'document',
    ];
    updateAllowedTypes(types);
  };

  const handleSyncImages = (v: boolean) => {
    setSyncImages(v);
    const types: ContentType[] = [
      ...(syncText ? ['text' as ContentType] : []),
      ...(v ? ['image' as ContentType] : []),
      'document',
    ];
    updateAllowedTypes(types);
  };

  const handleSyncLinks = (v: boolean) => {
    setSyncLinks(v);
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
            label="Auto-open links"
            description="Open incoming HTTP/HTTPS links in your default browser"
            id="toggle-sync-links"
            last={!syncLinks}
          >
            <Toggle id="toggle-sync-links" checked={syncLinks} onChange={handleSyncLinks} />
          </SettingRow>

          {syncLinks && (
            <div className="flex items-center justify-between py-3 pl-5 border-l-2 border-primary-200 ml-2 mt-1 animate-fade-in">
              <div className="min-w-0 mr-4">
                <p className="text-[12.5px] font-medium text-gray-800">Prompt before opening</p>
                <p className="text-[11px] text-mesh-muted">
                  Ask for confirmation before opening a link in your browser
                </p>
              </div>
              <Toggle
                id="toggle-prompt-open-link"
                checked={promptBeforeOpenLink}
                onChange={setPromptBeforeOpenLink}
              />
            </div>
          )}

          {/* ── Share Files (Wi-Fi only) ── */}
          <div className="border-t border-mesh-border mt-1 pt-1">
            <div className="flex items-center justify-between py-3">
              <div className="min-w-0 mr-4">
                <div className="flex items-center gap-2">
                  <p className="text-[13px] font-medium text-gray-800">Share files</p>
                  <Badge variant="blue">Wi-Fi only</Badge>
                </div>
                <p className="text-[11.5px] text-mesh-muted">
                  Transfer files directly over local Wi-Fi (button, drag &amp; drop, or clipboard)
                </p>
              </div>
              <Toggle
                id="toggle-share-files"
                checked={fileShareSettings.enabled}
                onChange={(v) => updateFileSettings({ enabled: v })}
              />
            </div>

            {fileShareSettings.enabled && (
              <div className="pl-5 border-l-2 border-primary-200 ml-2 space-y-3 pb-2 animate-fade-in">
                <div className="flex items-center justify-between py-1">
                  <div className="min-w-0 mr-4">
                    <p className="text-[12.5px] font-medium text-gray-800">
                      Detect copied files in clipboard
                    </p>
                    <p className="text-[11px] text-mesh-muted">
                      Automatically offer files you copy with Ctrl+C
                    </p>
                  </div>
                  <Toggle
                    id="toggle-watch-file-clipboard"
                    checked={fileShareSettings.watchClipboard}
                    onChange={(v) => updateFileSettings({ watchClipboard: v })}
                  />
                </div>

                <div className="flex items-center justify-between py-1">
                  <div className="min-w-0 mr-4">
                    <p className="text-[12.5px] font-medium text-gray-800">
                      Prompt before saving
                    </p>
                    <p className="text-[11px] text-mesh-muted">
                      Ask Accept / Decline before downloading incoming files
                    </p>
                  </div>
                  <Toggle
                    id="toggle-prompt-save-file"
                    checked={fileShareSettings.promptBeforeSave}
                    onChange={(v) => updateFileSettings({ promptBeforeSave: v })}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <label htmlFor="select-max-file-size" className="block text-[11.5px] font-medium text-gray-700 mb-1">
                      Max file size
                    </label>
                    <Select<number>
                      id="select-max-file-size"
                      value={fileShareSettings.maxFileSizeMb}
                      options={MAX_SIZE_OPTIONS}
                      onChange={(val) => updateFileSettings({ maxFileSizeMb: val })}
                      buttonClassName="py-1.5 px-2.5 text-[12px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11.5px] font-medium text-gray-700 mb-1">
                      Save folder
                    </label>
                    <div className="flex items-center gap-1.5">
                      <span
                        className="flex-1 truncate text-[11.5px] font-mono text-gray-700 bg-gray-50 border border-mesh-border rounded-xl px-2.5 py-1.5"
                        title={fileShareSettings.saveDir}
                      >
                        {fileShareSettings.saveDir || '~/Downloads/ClipMesh'}
                      </span>
                      <button
                        id="btn-change-save-folder"
                        type="button"
                        onClick={handleChooseSaveFolder}
                        className="btn-secondary btn-sm px-2.5 flex-shrink-0"
                        title="Choose save folder"
                      >
                        <FolderOpen size={13} />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="pt-2">
                  <p className="text-[11px] font-semibold tracking-wider text-mesh-muted uppercase mb-2">
                    Allowed file types
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {FILE_CATEGORY_GROUPS.map((grp) => (
                      <div
                        key={grp.key}
                        className="flex items-center justify-between gap-2 bg-gray-50 rounded-xl px-3 py-2 border border-mesh-border/70"
                      >
                        <div className="min-w-0">
                          <p className="text-[12px] font-medium text-gray-800 truncate">
                            {grp.label}
                          </p>
                          <p className="text-[10.5px] text-mesh-muted truncate">
                            {grp.exts}
                          </p>
                        </div>
                        <Toggle
                          id={`toggle-file-cat-${grp.key}`}
                          checked={fileShareSettings.categories[grp.key]}
                          onChange={(v) => updateFileCategory(grp.key, v)}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ── Network + Privacy ── */}
        <div className="grid grid-cols-2 gap-4">
          {/* Network */}
          <div className="card">
            <div className="flex items-center gap-2 mb-4">
              <Wifi size={16} className="text-mesh-blue" />
              <h2 className="text-[14px] font-semibold text-gray-900">Network</h2>
            </div>

            <div className="mb-3">
              <label htmlFor="select-approval-mode" className="block text-[12.5px] font-medium text-gray-800 mb-1">
                Incoming connections
              </label>
              <Select<ApprovalMode>
                id="select-approval-mode"
                value={approvalMode}
                options={APPROVAL_OPTIONS}
                onChange={handleApprovalChange}
                buttonClassName="py-2 px-2.5 text-[12.5px]"
              />
              <p className="text-[11px] text-mesh-muted mt-1 leading-snug">
                {APPROVAL_OPTIONS.find((o) => o.value === approvalMode)?.hint}
              </p>
              {trustedDevices.length > 0 && (
                <div className="flex items-center justify-between mt-2 text-[11px] text-mesh-muted">
                  <span>
                    {trustedDevices.length} previously connected device{trustedDevices.length !== 1 ? 's' : ''}
                  </span>
                  <button
                    id="btn-clear-trusted"
                    type="button"
                    onClick={handleClearTrusted}
                    className="text-red-500 hover:text-red-600 font-medium"
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>

            <div className="mt-3 flex items-center justify-between gap-2 bg-gray-50 rounded-xl px-3 py-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <Monitor size={14} className="text-mesh-muted flex-shrink-0" />
                <span className="text-[12px] text-gray-700 font-mono truncate">
                  {ipLoading
                    ? 'IP: detecting…'
                    : localIp
                      ? `IP: ${localIp}${wsPort ? `:${wsPort}` : ''}`
                      : 'IP: unavailable'}
                </span>
              </div>
              <div className="flex items-center gap-1 flex-shrink-0">
                {localIp && !ipLoading && (
                  <button
                    id="btn-copy-ip"
                    type="button"
                    onClick={handleCopyIp}
                    className="p-1 text-mesh-muted hover:text-mesh-blue transition-colors"
                    title="Copy IP and port"
                  >
                    {ipCopied ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}
                  </button>
                )}
                <button
                  id="btn-refresh-ip"
                  type="button"
                  onClick={fetchLocalIp}
                  className="p-1 text-mesh-muted hover:text-mesh-blue transition-colors"
                  title="Refresh local IP"
                >
                  <RefreshCw size={13} className={ipLoading ? 'animate-spin' : ''} />
                </button>
              </div>
            </div>

            <div className="mt-3 pt-3 border-t border-mesh-border">
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="input-relay-url" className="text-[12px] font-medium text-gray-700">
                  Relay URL <span className="text-mesh-muted font-normal">(Internet mode)</span>
                </label>
                <Badge variant={isCustomRelay ? 'amber' : 'green'}>
                  {isCustomRelay ? 'Custom' : 'Default'}
                </Badge>
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="input-relay-url"
                  type="text"
                  className="input py-1.5 px-2.5 text-[12px] font-mono"
                  placeholder={isCustomRelay ? 'wss://your-relay.example.com' : '••••••••••••••••••••••••••••'}
                  value={relayInput}
                  onChange={(e) => {
                    setRelayInput(e.target.value);
                    setRelayError('');
                    setRelaySaved(false);
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && handleSaveRelay()}
                />
                <button
                  id="btn-save-relay"
                  type="button"
                  onClick={handleSaveRelay}
                  disabled={!relayInput.trim()}
                  className="btn-secondary btn-sm flex-shrink-0"
                >
                  {relaySaved ? 'Saved' : 'Save'}
                </button>
              </div>
              <div className="flex items-center justify-between gap-2 mt-1.5">
                <p className="text-[11px] text-mesh-muted">
                  {isCustomRelay
                    ? 'Using your self-hosted relay server.'
                    : 'Using the built-in ClipMesh relay (hidden). Enter a URL to override.'}
                </p>
                {isCustomRelay && (
                  <button
                    id="btn-reset-relay"
                    type="button"
                    onClick={handleResetRelay}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-mesh-blue hover:text-mesh-blue-dark flex-shrink-0"
                  >
                    <RotateCcw size={11} />
                    Reset
                  </button>
                )}
              </div>
              {relayError && (
                <p className="text-[11px] text-red-500 mt-1">{relayError}</p>
              )}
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
