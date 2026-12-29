import { useState, useCallback } from 'react';
import clsx from 'clsx';
import {
  Wifi, Globe, RefreshCw, Copy, ArrowRight, Link2Off, Play,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { tauriCommands } from '../lib/tauri';
import { DeviceIcon } from '../components/ui/DeviceIcon';
import { Badge } from '../components/ui/Controls';
import type { Device, Room } from '../types';

type Tab = 'wifi' | 'internet';

export default function ConnectionPage() {
  const [tab, setTab] = useState<Tab>('wifi');

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <div className="flex-1 overflow-y-auto p-6 animate-fade-in">
        {/* Header */}
        <div className="text-center mb-6">
          <h1 className="text-[22px] font-bold text-gray-900 mb-1">Connect Devices</h1>
          <p className="text-[13.5px] text-mesh-muted">
            Sync your clipboard across all your screens instantly.
          </p>
        </div>

        {/* Tab switcher */}
        <div className="flex justify-center mb-6">
          <div className="flex items-center bg-gray-100 rounded-full p-1 gap-1">
            <button
              id="tab-wifi"
              onClick={() => setTab('wifi')}
              className={clsx('tab-pill', tab === 'wifi' && 'active')}
            >
              <Wifi size={13} /> Wi-Fi
            </button>
            <button
              id="tab-internet"
              onClick={() => setTab('internet')}
              className={clsx('tab-pill', tab === 'internet' && 'active')}
            >
              <Globe size={13} /> Internet
            </button>
          </div>
        </div>

        {tab === 'wifi'     && <WifiTab />}
        {tab === 'internet' && <InternetTab />}
      </div>
    </div>
  );
}

// ── Wi-Fi Tab ───────────────────────────────────────────────────────────────

function WifiTab() {
  const { discoveredDevices, connectionStatus, setConnectionStatus, setRoom, setPage } =
    useAppStore();
  const [connecting, setConnecting] = useState<string | null>(null);

  const startDiscovery = useCallback(async () => {
    useAppStore.getState().clearDiscoveredDevices();
    setConnectionStatus('discovering');
    try {
      await tauriCommands.discoverLocalDevices();
    } catch {
      setConnectionStatus('idle');
    }
  }, []);

  const connectDevice = useCallback(async (device: Device) => {
    if (!device.address) return;
    setConnecting(device.id);
    setConnectionStatus('connecting');
    try {
      await tauriCommands.connectToLanDevice(device.address, device.id);
      const room: Room = {
        id: device.id,
        code: '',
        mode: 'local',
        hostDeviceId: device.id,
        maxDevices: 5,
        allowedContentTypes: ['text', 'image', 'document'],
        devices: [device],
      };
      setRoom(room);
      setConnectionStatus('connected');
      setPage('history');
    } catch {
      setConnectionStatus('error');
    } finally {
      setConnecting(null);
    }
  }, []);

  return (
    <div className="max-w-[600px] mx-auto">
      <div className="card">
        {/* Status bar */}
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2 text-[13px] text-mesh-muted">
            <span
              className={clsx(
                'status-dot',
                connectionStatus === 'discovering' ? 'syncing' : 'offline',
              )}
            />
            {connectionStatus === 'discovering' ? 'Searching for devices…' : 'Not scanning'}
          </div>
          <button
            id="btn-refresh-wifi"
            onClick={startDiscovery}
            className="btn-ghost flex items-center gap-1"
          >
            <RefreshCw size={12} /> Refresh
          </button>
        </div>

        {/* Device list */}
        {discoveredDevices.length === 0 ? (
          <div className="py-10 flex flex-col items-center gap-3 text-mesh-muted">
            <Wifi size={32} className="text-gray-300" />
            <p className="text-[13px]">
              {connectionStatus === 'discovering'
                ? 'Looking for ClipMesh devices on your network…'
                : 'Click Refresh to scan for nearby devices.'}
            </p>
            {connectionStatus !== 'discovering' && (
              <button
                id="btn-start-discovery"
                onClick={startDiscovery}
                className="btn-primary btn-sm"
              >
                Start Scanning
              </button>
            )}
          </div>
        ) : (
          discoveredDevices.map((device) => (
            <div key={device.id} className="device-row">
              <div className="device-icon-wrap">
                <DeviceIcon platform={device.platform} size={18} />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[13.5px] font-semibold text-gray-900 truncate">
                  {device.name}
                </p>
                <p className="text-[12px] text-mesh-muted">
                  {device.status === 'connected' ? 'Local Network' : 'Offline'}
                </p>
              </div>
              {device.status === 'connected' ? (
                <button
                  id={`btn-connect-${device.id}`}
                  onClick={() => connectDevice(device)}
                  disabled={connecting === device.id}
                  className="btn-secondary btn-sm"
                >
                  {connecting === device.id ? 'Connecting…' : 'Connect'}
                </button>
              ) : (
                <button disabled className="btn-secondary btn-sm opacity-40">
                  Offline
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

// ── Internet Tab ────────────────────────────────────────────────────────────

function InternetTab() {
  const { room, setRoom, setPage, setConnectionStatus } = useAppStore();
  const [joinCode, setJoinCode]     = useState('');
  const [creating, setCreating]     = useState(false);
  const [joining, setJoining]       = useState(false);
  const [joinError, setJoinError]   = useState('');
  const [copied, setCopied]         = useState(false);

  const handleCreateRoom = async () => {
    setCreating(true);
    try {
      const newRoom = await tauriCommands.createRoom({ maxDevices: 5 });
      setRoom(newRoom);
      setConnectionStatus('connected');
    } catch (e: any) {
      setJoinError(String(e));
    } finally {
      setCreating(false);
    }
  };

  const handleJoinRoom = async () => {
    const code = joinCode.trim().toUpperCase();
    if (code.length < 6) { setJoinError('Please enter a valid 6-character code.'); return; }
    setJoining(true);
    setJoinError('');
    try {
      const joined = await tauriCommands.joinRoom(code);
      setRoom(joined);
      setConnectionStatus('connected');
      setPage('history');
    } catch (e: any) {
      setJoinError(String(e));
    } finally {
      setJoining(false);
    }
  };

  const copyCode = () => {
    if (room?.code) {
      navigator.clipboard.writeText(room.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="max-w-[860px] mx-auto space-y-4 animate-slide-in">
      <div className="grid grid-cols-2 gap-4">
        {/* Host card */}
        <div className="card">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-9 h-9 bg-mesh-blue rounded-xl flex items-center justify-center">
              <Wifi size={16} className="text-white" />
            </div>
            <div>
              <h2 className="text-[14px] font-semibold text-gray-900">Host a Room</h2>
            </div>
          </div>
          <p className="text-[12.5px] text-mesh-muted mb-4 leading-relaxed">
            Create a secure bridge to share your clipboard across the public internet.
            Share the room code with your other devices to connect.
          </p>

          {room ? (
            <>
              <p className="section-label">Active Room Code</p>
              <div className="flex items-center gap-1.5 mb-3 flex-wrap">
                {room.code.split('').map((ch, i) => (
                  <div key={i} className="code-digit">{ch}</div>
                ))}
                <button
                  id="btn-copy-code"
                  onClick={copyCode}
                  className="ml-2 flex flex-col items-center gap-0.5 text-[11px] text-mesh-muted hover:text-mesh-blue transition-colors"
                >
                  <Copy size={16} />
                  {copied ? 'Copied!' : 'Copy'}
                </button>
              </div>
              <div className="flex items-center gap-2 text-[12px] text-emerald-600">
                <span className="status-dot online" /> Room active
              </div>
            </>
          ) : (
            <button
              id="btn-create-room"
              onClick={handleCreateRoom}
              disabled={creating}
              className="btn-primary w-full"
            >
              {creating ? 'Creating…' : 'Create Room'}
            </button>
          )}
        </div>

        {/* Join card */}
        <div className="card flex flex-col">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-9 h-9 bg-primary-100 rounded-xl flex items-center justify-center">
              <ArrowRight size={16} className="text-mesh-blue" />
            </div>
            <div>
              <h2 className="text-[14px] font-semibold text-gray-900">Join a Room</h2>
            </div>
          </div>
          <p className="text-[12.5px] text-mesh-muted mb-4 leading-relaxed">
            Enter a 6-digit code from another device to establish a bi-directional sync tunnel.
          </p>

          <input
            id="input-join-code"
            className="input mb-3 font-mono tracking-widest text-center text-lg"
            placeholder="EX: 8J2K5L"
            maxLength={6}
            value={joinCode}
            onChange={(e) => {
              setJoinCode(e.target.value.toUpperCase());
              setJoinError('');
            }}
            onKeyDown={(e) => e.key === 'Enter' && handleJoinRoom()}
          />

          {joinError && (
            <p className="text-[12px] text-red-500 mb-2">{joinError}</p>
          )}

          <button
            id="btn-join-room"
            onClick={handleJoinRoom}
            disabled={joining || joinCode.length < 6}
            className="btn-primary w-full btn-lg"
          >
            {joining ? 'Connecting…' : <>Connect to Room <ArrowRight size={14} /></>}
          </button>
        </div>
      </div>

      {/* Active connections */}
      {room && (
        <div className="card animate-slide-in">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-[14px] font-semibold text-gray-900">Active Connections</h3>
            <Badge variant="blue">{room.devices.length} Device{room.devices.length !== 1 ? 's' : ''} Syncing</Badge>
          </div>
          <div className="grid grid-cols-3 gap-3">
            {room.devices.map((device) => (
              <div key={device.id} className="flex items-start gap-2 p-3 rounded-xl bg-gray-50">
                <DeviceIcon platform={device.platform} size={18} className="text-mesh-blue mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[12.5px] font-semibold text-gray-800 truncate">{device.name}</p>
                  <div className="flex items-center gap-1 mt-0.5">
                    <span className={clsx('status-dot', device.syncEnabled ? 'syncing' : 'offline')} />
                    <span className="text-[11px] text-mesh-muted">
                      {device.syncEnabled ? 'Syncing Live' : 'Paused'}
                    </span>
                  </div>
                </div>
                {device.syncEnabled
                  ? <Link2Off size={13} className="text-gray-400 ml-auto" />
                  : <Play size={13} className="text-mesh-blue ml-auto" />
                }
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
