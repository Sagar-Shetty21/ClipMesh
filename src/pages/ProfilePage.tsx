import { useEffect, useState, useCallback } from 'react';
import {
  User, Monitor, Cpu, Copy, Check, RotateCcw, Wifi, Shield, History,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { tauriCommands } from '../lib/tauri';
import { Badge } from '../components/ui/Controls';
import type { SystemInfo } from '../types';

export default function ProfilePage() {
  const { setSelfDevice, selfDeviceId, room, syncEnabled, clipHistory } = useAppStore();
  const [info, setInfo] = useState<SystemInfo | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState('');
  const [saveErr, setSaveErr] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadInfo = useCallback(async () => {
    try {
      const data = await tauriCommands.getSystemInfo();
      setInfo(data);
      setNameInput(data.deviceName);
      setSelfDevice(data.deviceId, data.deviceName);
    } catch {}
  }, [setSelfDevice]);

  useEffect(() => {
    loadInfo();
  }, [loadInfo]);

  const handleCopy = (key: string, value: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const handleSaveName = async () => {
    setSaveErr('');
    setSaveMsg('');
    const trimmed = nameInput.trim();
    if (!trimmed) {
      setSaveErr('Device name cannot be empty.');
      return;
    }
    setSaving(true);
    try {
      const saved = await tauriCommands.setDeviceName(trimmed);
      setSelfDevice(info?.deviceId ?? selfDeviceId, saved);
      setInfo((prev) =>
        prev ? { ...prev, deviceName: saved, isCustomName: saved !== prev.hostname } : prev,
      );
      setNameInput(saved);
      setSaveMsg('Saved & updated across connected devices');
      setTimeout(() => setSaveMsg(''), 2500);
    } catch (e: any) {
      setSaveErr(String(e));
    } finally {
      setSaving(false);
    }
  };

  const handleResetName = async () => {
    setSaveErr('');
    setSaveMsg('');
    setSaving(true);
    try {
      const restored = await tauriCommands.resetDeviceName();
      setSelfDevice(info?.deviceId ?? selfDeviceId, restored);
      setInfo((prev) =>
        prev ? { ...prev, deviceName: restored, isCustomName: false } : prev,
      );
      setNameInput(restored);
      setSaveMsg('Reset to system hostname');
      setTimeout(() => setSaveMsg(''), 2500);
    } catch (e: any) {
      setSaveErr(String(e));
    } finally {
      setSaving(false);
    }
  };

  const ipDisplay = info?.localIp
    ? `${info.localIp}:${info.wsPort}`
    : 'Unavailable';

  return (
    <div className="flex-1 overflow-y-auto p-6 animate-fade-in">
      <div className="max-w-[680px] mx-auto space-y-5">
        <div>
          <h1 className="text-[20px] font-bold text-gray-900 mb-1">Device Profile</h1>
          <p className="text-[13px] text-mesh-muted">
            Manage how this machine appears to other ClipMesh devices and view system details.
          </p>
        </div>

        {/* ── Device Name Override ── */}
        <div className="card">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-11 h-11 rounded-2xl bg-primary-100 flex items-center justify-center text-primary-700">
              <User size={22} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-[15px] font-bold text-gray-900 truncate">
                  {info?.deviceName ?? 'Loading…'}
                </h2>
                {info?.isCustomName && <Badge variant="blue">Custom Name</Badge>}
              </div>
              <p className="text-[12px] text-mesh-muted font-mono truncate">
                System hostname: {info?.hostname ?? '…'}
              </p>
            </div>
          </div>

          <label htmlFor="input-device-name" className="block text-[12.5px] font-medium text-gray-700 mb-1.5">
            Display name
          </label>
          <div className="flex items-center gap-2">
            <input
              id="input-device-name"
              className="input text-[13.5px]"
              placeholder="e.g. Work Laptop"
              maxLength={64}
              value={nameInput}
              onChange={(e) => {
                setNameInput(e.target.value);
                setSaveErr('');
                setSaveMsg('');
              }}
              onKeyDown={(e) => e.key === 'Enter' && handleSaveName()}
            />
            <button
              id="btn-save-device-name"
              type="button"
              disabled={saving}
              onClick={handleSaveName}
              className="btn-primary flex-shrink-0"
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
            {info?.isCustomName && (
              <button
                id="btn-reset-device-name"
                type="button"
                disabled={saving}
                onClick={handleResetName}
                className="btn-secondary flex-shrink-0"
                title="Reset to system hostname"
              >
                <RotateCcw size={14} />
                Reset
              </button>
            )}
          </div>
          {saveErr && <p className="text-[12px] text-red-500 mt-2">{saveErr}</p>}
          {saveMsg && <p className="text-[12px] text-emerald-600 mt-2">{saveMsg}</p>}
        </div>

        {/* ── System & Network Details ── */}
        <div className="card">
          <div className="flex items-center gap-2 mb-3">
            <Monitor size={16} className="text-mesh-blue" />
            <h2 className="text-[14px] font-semibold text-gray-900">System Information</h2>
          </div>

          <InfoRow label="Platform / OS">
            <span className="font-mono text-[12.5px] text-gray-800">
              {info ? `${info.platform} (${info.os})` : '…'}
            </span>
          </InfoRow>
          <InfoRow label="Architecture">
            <span className="flex items-center gap-1.5 font-mono text-[12.5px] text-gray-800">
              <Cpu size={13} className="text-mesh-muted" />
              {info?.arch ?? '…'}
            </span>
          </InfoRow>
          <InfoRow label="System Hostname">
            <span className="font-mono text-[12.5px] text-gray-800">{info?.hostname ?? '…'}</span>
          </InfoRow>
          <InfoRow label="Local IP & Port">
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[12.5px] text-gray-800">{ipDisplay}</span>
              {info?.localIp && (
                <button
                  type="button"
                  onClick={() => handleCopy('ip', ipDisplay)}
                  className="p-1 text-mesh-muted hover:text-mesh-blue transition-colors"
                  title="Copy IP and port"
                >
                  {copiedKey === 'ip' ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}
                </button>
              )}
            </div>
          </InfoRow>
          <InfoRow label="Device ID">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-mono text-[11.5px] text-gray-700 truncate max-w-[260px]">
                {info?.deviceId ?? '…'}
              </span>
              {info?.deviceId && (
                <button
                  type="button"
                  onClick={() => handleCopy('id', info.deviceId)}
                  className="p-1 text-mesh-muted hover:text-mesh-blue transition-colors flex-shrink-0"
                  title="Copy Device ID"
                >
                  {copiedKey === 'id' ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}
                </button>
              )}
            </div>
          </InfoRow>
          <InfoRow label="App Version" last>
            <Badge variant="blue">v{info?.appVersion ?? '0.1.0'}</Badge>
          </InfoRow>
        </div>

        {/* ── Live Session Summary ── */}
        <div className="grid grid-cols-3 gap-4">
          <div className="card p-4">
            <div className="flex items-center gap-1.5 text-[11.5px] text-mesh-muted mb-1">
              <Wifi size={13} className="text-mesh-blue" />
              Status
            </div>
            <p className="text-[14px] font-bold text-gray-900">
              {room && syncEnabled ? 'Syncing Live' : room ? 'Paused' : 'Offline'}
            </p>
            <p className="text-[11px] text-mesh-muted mt-0.5">
              {room ? `${room.mode === 'internet' ? 'Internet room' : 'Local Wi-Fi'}` : 'No active room'}
            </p>
          </div>
          <div className="card p-4">
            <div className="flex items-center gap-1.5 text-[11.5px] text-mesh-muted mb-1">
              <Shield size={13} className="text-mesh-blue" />
              Known Devices
            </div>
            <p className="text-[14px] font-bold text-gray-900">
              {info?.trustedCount ?? 0}
            </p>
            <p className="text-[11px] text-mesh-muted mt-0.5">Saved for quick approval</p>
          </div>
          <div className="card p-4">
            <div className="flex items-center gap-1.5 text-[11.5px] text-mesh-muted mb-1">
              <History size={13} className="text-mesh-blue" />
              Clips in History
            </div>
            <p className="text-[14px] font-bold text-gray-900">
              {clipHistory.length}
            </p>
            <p className="text-[11px] text-mesh-muted mt-0.5">
              {info?.isCustomRelay ? 'Custom relay active' : 'Default relay active'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function InfoRow({ label, last, children }: { label: string; last?: boolean; children: React.ReactNode }) {
  return (
    <div className={`flex items-center justify-between gap-4 py-2.5 ${!last ? 'border-b border-mesh-border' : ''}`}>
      <span className="text-[12.5px] text-mesh-muted">{label}</span>
      {children}
    </div>
  );
}
