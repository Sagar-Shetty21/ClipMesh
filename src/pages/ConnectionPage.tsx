import { useState, useCallback, useEffect } from 'react';
import clsx from 'clsx';
import {
  Wifi, Globe, RefreshCw, Copy, ArrowRight, Link2Off, Play, Upload,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { tauriCommands } from '../lib/tauri';
import { refreshAppState } from '../lib/syncState';
import { DeviceIcon } from '../components/ui/DeviceIcon';
import { Badge } from '../components/ui/Controls';
import type { Device } from '../types';

type Tab = 'wifi' | 'internet';

export default function ConnectionPage() {
  const room = useAppStore((s) => s.room);
  const [tab, setTab] = useState<Tab>(() =>
    room?.mode === 'internet' ? 'internet' : 'wifi',
  );

  // Refresh authoritative backend state on every Wi-Fi / Internet tab switch
  const switchTab = (next: Tab) => {
    setTab(next);
    refreshAppState();
  };

  useEffect(() => {
    refreshAppState();
  }, []);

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
              onClick={() => switchTab('wifi')}
              className={clsx('tab-pill', tab === 'wifi' && 'active')}
            >
              <Wifi size={13} /> Wi-Fi
              {room?.mode === 'local' && (
                <span className="status-dot syncing ml-0.5" />
              )}
            </button>
            <button
              id="tab-internet"
              onClick={() => switchTab('internet')}
              className={clsx('tab-pill', tab === 'internet' && 'active')}
            >
              <Globe size={13} /> Internet
              {room?.mode === 'internet' && (
                <span className="status-dot syncing ml-0.5" />
              )}
            </button>
          </div>
        </div>

        {tab === 'wifi'     && <WifiTab onSwitchTab={switchTab} />}
        {tab === 'internet' && <InternetTab onSwitchTab={switchTab} />}
      </div>
    </div>
  );
}

// ── Wi-Fi Tab ───────────────────────────────────────────────────────────────

function normalizeAddress(addr?: string) {
  if (!addr) return '';
  return addr.trim().replace(/\/+$/, '').toLowerCase();
}

function WifiTab({ onSwitchTab }: { onSwitchTab: (t: Tab) => void }) {
  const {
    discoveredDevices, connectionStatus, setConnectionStatus,
    room, selfDeviceId, syncEnabled, setRoom, setPage, setSyncEnabled,
  } = useAppStore();
  const [connecting, setConnecting] = useState<string | null>(null);
  const [disconnecting, setDisconnecting] = useState<string | null>(null);
  const [manualAddr, setManualAddr] = useState('');
  const [manualConnecting, setManualConnecting] = useState(false);
  const [wifiError, setWifiError] = useState('');

  const localPeers = room?.mode === 'local'
    ? room.devices.filter((d) => d.id !== selfDeviceId)
    : [];
  const internetPeers = room?.mode === 'internet'
    ? room.devices.filter((d) => d.id !== selfDeviceId)
    : [];

  const findConnectedPeer = useCallback((device: Device) => {
    if (!room) return undefined;
    const targetAddr = normalizeAddress(device.address);
    return room.devices.find((d) => {
      if (d.id === selfDeviceId) return false;
      if (d.id === device.id) return true;
      if (targetAddr && normalizeAddress(d.address) === targetAddr) return true;
      return false;
    });
  }, [room, selfDeviceId]);

  const disconnectDevice = useCallback(async (deviceId: string) => {
    setWifiError('');
    setDisconnecting(deviceId);
    try {
      await tauriCommands.disconnectLanDevice(deviceId);
    } catch (e: any) {
      setWifiError(String(e));
    } finally {
      setDisconnecting(null);
    }
  }, []);

  const startDiscovery = useCallback(async () => {
    setWifiError('');
    setConnectionStatus('discovering');
    try {
      await tauriCommands.discoverLocalDevices();
    } catch (e: any) {
      setWifiError(String(e));
      setConnectionStatus('idle');
    }
  }, [setConnectionStatus]);

  // Refresh discovery on mount only if no peers are cached yet
  useEffect(() => {
    if (useAppStore.getState().discoveredDevices.length === 0) {
      tauriCommands.discoverLocalDevices().catch(() => {});
    }
  }, []);

  const connectDevice = useCallback(async (device: Device) => {
    if (!device.address) return;
    setWifiError('');
    setConnecting(device.id);
    setConnectionStatus('connecting');
    try {
      const room = await tauriCommands.connectToLanDevice(device.address, device.id, device.name);
      setRoom(room);
      setSyncEnabled(true);
      setConnectionStatus('connected');
      setPage('history');
    } catch (e: any) {
      setWifiError(String(e));
      setConnectionStatus('error');
    } finally {
      setConnecting(null);
    }
  }, [setConnectionStatus, setPage, setRoom, setSyncEnabled]);

  const connectManual = useCallback(async () => {
    const trimmed = manualAddr.trim();
    if (!trimmed) {
      setWifiError('Enter the other device IP (e.g. 192.168.1.42 or 192.168.1.42:49152).');
      return;
    }
    setWifiError('');
    setManualConnecting(true);
    setConnectionStatus('connecting');
    try {
      const room = await tauriCommands.connectToLanDevice(trimmed, trimmed);
      setRoom(room);
      setSyncEnabled(true);
      setConnectionStatus('connected');
      setPage('history');
    } catch (e: any) {
      setWifiError(String(e));
      setConnectionStatus('idle');
    } finally {
      setManualConnecting(false);
    }
  }, [manualAddr, setConnectionStatus, setPage, setRoom, setSyncEnabled]);

  return (
    <div className="max-w-[600px] mx-auto space-y-4">
      {/* Banner if currently connected via Internet room */}
      {room?.mode === 'internet' && (
        <div className="card border-primary-200 bg-primary-50/70 flex items-center justify-between gap-3 py-3.5 px-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <Globe size={16} className="text-mesh-blue flex-shrink-0" />
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-gray-900 truncate">
                Connected via Internet room <span className="font-mono text-mesh-blue">{room.code}</span>
              </p>
              <p className="text-[11.5px] text-mesh-muted truncate">
                {internetPeers.length > 0
                  ? `Syncing with ${internetPeers.map((p) => p.name).join(', ')}`
                  : 'Waiting for another device to join'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onSwitchTab('internet')}
            className="btn-secondary btn-sm flex-shrink-0"
          >
            View
          </button>
        </div>
      )}

      {/* Always show currently paired Local Wi-Fi devices even if discovery list is empty */}
      {localPeers.length > 0 && (
        <div className="card border-emerald-200">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <h3 className="text-[13.5px] font-semibold text-gray-900">Connected Devices</h3>
              <Badge variant="green">
                {localPeers.length} Connected
              </Badge>
            </div>
            <button
              id="btn-send-file-wifi"
              type="button"
              onClick={() => {
                setWifiError('');
                tauriCommands.pickAndSendFiles()
                  .then((items) => { if (items.length > 0) setPage('history'); })
                  .catch((e) => setWifiError(String(e)));
              }}
              className="btn-secondary btn-sm"
            >
              <Upload size={12} /> Send File
            </button>
          </div>
          {localPeers.map((peer) => {
            const isLive = syncEnabled && peer.syncEnabled;
            return (
              <div key={peer.id} className="device-row">
                <div className="device-icon-wrap bg-emerald-50 text-emerald-600">
                  <DeviceIcon platform={peer.platform} size={18} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-[13.5px] font-semibold text-gray-900 truncate">
                      {peer.name}
                    </p>
                    <Badge variant={isLive ? 'green' : 'gray'}>
                      {isLive ? 'Syncing Live' : 'Paused'}
                    </Badge>
                  </div>
                  <p className="text-[12px] text-mesh-muted font-mono truncate">
                    {peer.address ? peer.address.replace(/^wss?:\/\//, '') : 'Local Network'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => disconnectDevice(peer.id)}
                  disabled={disconnecting === peer.id}
                  className="btn-secondary btn-sm text-red-500 hover:bg-red-50 hover:border-red-200"
                >
                  {disconnecting === peer.id ? 'Disconnecting…' : 'Disconnect'}
                </button>
              </div>
            );
          })}
        </div>
      )}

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
          discoveredDevices.map((device) => {
            const connectedPeer = findConnectedPeer(device);
            const isConnected = Boolean(connectedPeer);
            const isBusy = connecting === device.id;

            return (
              <div key={device.id} className="device-row">
                <div className="device-icon-wrap">
                  <DeviceIcon platform={device.platform} size={18} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-[13.5px] font-semibold text-gray-900 truncate">
                      {device.name}
                    </p>
                    {isConnected && <Badge variant="green">Connected</Badge>}
                  </div>
                  <p className="text-[12px] text-mesh-muted truncate">
                    {isConnected
                      ? 'Already paired · Syncing live'
                      : device.status === 'connected'
                        ? (device.address ?? 'Local Network')
                        : 'Offline'}
                  </p>
                </div>
                {isConnected && connectedPeer ? (
                  <button
                    id={`btn-disconnect-${device.id}`}
                    onClick={() => disconnectDevice(connectedPeer.id)}
                    disabled={disconnecting === connectedPeer.id}
                    className="btn-secondary btn-sm text-red-500 hover:bg-red-50 hover:border-red-200"
                  >
                    {disconnecting === connectedPeer.id ? 'Disconnecting…' : 'Disconnect'}
                  </button>
                ) : device.status === 'connected' ? (
                  <button
                    id={`btn-connect-${device.id}`}
                    onClick={() => connectDevice(device)}
                    disabled={isBusy}
                    className="btn-secondary btn-sm"
                  >
                    {isBusy ? 'Waiting for approval…' : 'Connect'}
                  </button>
                ) : (
                  <button disabled className="btn-secondary btn-sm opacity-40">
                    Offline
                  </button>
                )}
              </div>
            );
          })
        )}

        {wifiError && (
          <p className="mt-3 text-[12px] text-red-500 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
            {wifiError}
          </p>
        )}
      </div>

      {/* Direct IP fallback */}
      <div className="card">
        <p className="text-[13px] font-semibold text-gray-900 mb-1">Connect by IP Address</p>
        <p className="text-[12px] text-mesh-muted mb-3">
          If your Wi-Fi blocks automatic discovery, enter the IP shown in the other device&apos;s Settings → Network.
        </p>
        <div className="flex items-center gap-2">
          <input
            id="input-manual-lan-ip"
            className="input font-mono text-[13px]"
            placeholder="192.168.1.42:49152"
            value={manualAddr}
            onChange={(e) => {
              setManualAddr(e.target.value);
              setWifiError('');
            }}
            onKeyDown={(e) => e.key === 'Enter' && connectManual()}
          />
          <button
            id="btn-connect-manual-ip"
            onClick={connectManual}
            disabled={manualConnecting}
            className="btn-primary flex-shrink-0"
          >
            {manualConnecting ? 'Waiting…' : 'Connect'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Internet Tab ────────────────────────────────────────────────────────────

function InternetTab({ onSwitchTab }: { onSwitchTab: (t: Tab) => void }) {
  const { room, selfDeviceId, syncEnabled, setRoom, setPage, setConnectionStatus, setSyncEnabled } = useAppStore();
  const localPeers = room?.mode === 'local'
    ? room.devices.filter((d) => d.id !== selfDeviceId)
    : [];
  const [joinCode, setJoinCode]     = useState('');
  const [creating, setCreating]     = useState(false);
  const [joining, setJoining]       = useState(false);
  const [joinError, setJoinError]   = useState('');
  const [copied, setCopied]         = useState(false);

  const handleCreateRoom = async () => {
    setCreating(true);
    setJoinError('');
    try {
      const newRoom = await tauriCommands.createRoom({ maxDevices: 5 });
      setRoom(newRoom);
      setSyncEnabled(true);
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
      setSyncEnabled(true);
      setConnectionStatus('connected');
      setPage('history');
    } catch (e: any) {
      setJoinError(String(e));
    } finally {
      setJoining(false);
    }
  };

  const isInternetRoom = Boolean(room && room.mode === 'internet' && room.code);
  const isHost = Boolean(
    isInternetRoom && room?.hostDeviceId && room.hostDeviceId === selfDeviceId,
  );
  const isJoinedGuest = isInternetRoom && !isHost;

  const handleLeaveRoom = async () => {
    try {
      await tauriCommands.leaveRoom();
    } catch {}
    setRoom(null);
    setSyncEnabled(false);
    setConnectionStatus('idle');
  };

  const handleDropRoom = async () => {
    try {
      await tauriCommands.dropRoom();
    } catch {}
    setRoom(null);
    setSyncEnabled(false);
    setConnectionStatus('idle');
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
      {/* Banner if currently connected via Local Wi-Fi */}
      {localPeers.length > 0 && (
        <div className="card border-emerald-200 bg-emerald-50/60 flex items-center justify-between gap-3 py-3.5 px-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <Wifi size={16} className="text-emerald-600 flex-shrink-0" />
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-gray-900 truncate">
                Connected on Local Wi-Fi
              </p>
              <p className="text-[11.5px] text-mesh-muted truncate">
                Paired with {localPeers.map((p) => p.name).join(', ')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onSwitchTab('wifi')}
            className="btn-secondary btn-sm flex-shrink-0"
          >
            View Wi-Fi
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4">
        {/* Host card */}
        <div className={clsx('card flex flex-col', isJoinedGuest && 'opacity-65')}>
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-3">
              <div className={clsx(
                'w-9 h-9 rounded-xl flex items-center justify-center',
                isJoinedGuest ? 'bg-gray-100' : 'bg-mesh-blue',
              )}>
                <Wifi size={16} className={isJoinedGuest ? 'text-gray-400' : 'text-white'} />
              </div>
              <h2 className="text-[14px] font-semibold text-gray-900">Host a Room</h2>
            </div>
            {isHost && <Badge variant="green">Hosting</Badge>}
          </div>

          {isHost && room ? (
            <>
              <p className="text-[12.5px] text-mesh-muted mb-4 leading-relaxed">
                Share this room code with your other devices. Dropping the room will disconnect all joined peers.
              </p>
              <p className="section-label">Active Room Code</p>
              <div className="flex items-center gap-1.5 mb-4 flex-wrap">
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
              <div className="flex items-center justify-between mt-auto">
                <div className="flex items-center gap-2 text-[12px] text-emerald-600">
                  <span className="status-dot online" /> Hosting live
                </div>
                <button
                  id="btn-drop-room"
                  onClick={handleDropRoom}
                  className="btn-secondary btn-sm text-red-600 border-red-200 hover:bg-red-50"
                >
                  Drop Room
                </button>
              </div>
            </>
          ) : isJoinedGuest ? (
            <>
              <p className="text-[12.5px] text-mesh-muted mb-4 leading-relaxed">
                You are currently connected as a guest in another device&apos;s room.
              </p>
              <div className="mt-auto rounded-xl bg-gray-50 border border-mesh-border px-3.5 py-3 text-[12px] text-mesh-muted">
                Leave the current room before hosting a new one.
              </div>
            </>
          ) : (
            <>
              <p className="text-[12.5px] text-mesh-muted mb-4 leading-relaxed">
                Create a secure bridge to share your clipboard across the public internet.
                Share the room code with your other devices to connect.
              </p>
              <button
                id="btn-create-room"
                onClick={handleCreateRoom}
                disabled={creating}
                className="btn-primary w-full mt-auto"
              >
                {creating ? 'Creating…' : 'Create Room'}
              </button>
            </>
          )}
        </div>

        {/* Join card */}
        <div className={clsx('card flex flex-col', isHost && 'opacity-65')}>
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-3">
              <div className={clsx(
                'w-9 h-9 rounded-xl flex items-center justify-center',
                isJoinedGuest ? 'bg-mesh-blue' : 'bg-primary-100',
              )}>
                <ArrowRight size={16} className={isJoinedGuest ? 'text-white' : 'text-mesh-blue'} />
              </div>
              <h2 className="text-[14px] font-semibold text-gray-900">
                {isJoinedGuest ? 'Joined Room' : 'Join a Room'}
              </h2>
            </div>
            {isJoinedGuest && <Badge variant="blue">Joined</Badge>}
          </div>

          {isJoinedGuest && room ? (
            <>
              <p className="text-[12.5px] text-mesh-muted mb-4 leading-relaxed">
                You are connected to a shared room. Leaving will only disconnect this device.
              </p>
              <p className="section-label">Connected Room Code</p>
              <div className="flex items-center gap-1.5 mb-4 flex-wrap">
                {room.code.split('').map((ch, i) => (
                  <div key={i} className="code-digit">{ch}</div>
                ))}
                <button
                  id="btn-copy-joined-code"
                  onClick={copyCode}
                  className="ml-2 flex flex-col items-center gap-0.5 text-[11px] text-mesh-muted hover:text-mesh-blue transition-colors"
                >
                  <Copy size={16} />
                  {copied ? 'Copied!' : 'Copy'}
                </button>
              </div>
              <div className="flex items-center justify-between mt-auto">
                <div className="flex items-center gap-2 text-[12px] text-emerald-600">
                  <span className="status-dot online" /> Connected as guest
                </div>
                <button
                  id="btn-leave-room"
                  onClick={handleLeaveRoom}
                  className="btn-secondary btn-sm text-red-600 border-red-200 hover:bg-red-50"
                >
                  Leave Room
                </button>
              </div>
            </>
          ) : isHost ? (
            <>
              <p className="text-[12.5px] text-mesh-muted mb-4 leading-relaxed">
                Enter a 6-digit code from another device to establish a bi-directional sync tunnel.
              </p>
              <div className="mt-auto rounded-xl bg-gray-50 border border-mesh-border px-3.5 py-3 text-[12px] text-mesh-muted">
                Drop your active room to join someone else&apos;s room.
              </div>
            </>
          ) : (
            <>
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
                className="btn-primary w-full btn-lg mt-auto"
              >
                {joining ? 'Connecting…' : <>Connect to Room <ArrowRight size={14} /></>}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Show create-room errors cleanly when not in a room */}
      {!isInternetRoom && joinError && (
        <p className="text-[12px] text-red-500 bg-red-50 border border-red-100 rounded-xl px-3.5 py-2.5">
          {joinError}
        </p>
      )}

      {/* Active connections (Internet room only) */}
      {room && room.mode === 'internet' && (
        <div className="card animate-slide-in">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-[14px] font-semibold text-gray-900">Active Connections</h3>
            <Badge variant="blue">
              {room.devices.length} Device{room.devices.length !== 1 ? 's' : ''} Connected
            </Badge>
          </div>
          <div className="grid grid-cols-3 gap-3">
            {room.devices.map((device) => {
              const isSelf = device.id === selfDeviceId;
              const isLive = isSelf ? syncEnabled : device.syncEnabled;
              const isDeviceHost = Boolean(room.hostDeviceId && device.id === room.hostDeviceId);
              return (
                <div key={device.id} className="flex items-start gap-2 p-3 rounded-xl bg-gray-50">
                  <DeviceIcon platform={device.platform} size={18} className="text-mesh-blue mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-[12.5px] font-semibold text-gray-800 truncate">
                        {device.name}{isSelf ? ' (You)' : ''}
                      </p>
                      {isDeviceHost && <Badge variant="green">Host</Badge>}
                    </div>
                    <div className="flex items-center gap-1 mt-0.5">
                      <span className={clsx('status-dot', isLive ? 'syncing' : 'offline')} />
                      <span className="text-[11px] text-mesh-muted">
                        {isLive ? 'Syncing Live' : 'Paused'}
                      </span>
                    </div>
                  </div>
                  {isLive
                    ? <Link2Off size={13} className="text-gray-400 ml-auto flex-shrink-0" />
                    : <Play size={13} className="text-mesh-blue ml-auto flex-shrink-0" />
                  }
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
