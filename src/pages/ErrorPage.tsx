import { WifiOff, RefreshCw, Wifi, AlertTriangle, Network } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { tauriCommands } from '../lib/tauri';
import { useState } from 'react';

const ERROR_LABELS: Record<string, { title: string; subtitle: string }> = {
  relay_closed:     { title: 'Connection Lost', subtitle: 'ClipMesh is unable to reach the sync server. Please check your internet connection or switch to Wi-Fi mode.' },
  peer_disconnected:{ title: 'Peer Disconnected', subtitle: 'A device left the room. The session is still active — other devices remain connected.' },
  peer_unreachable: { title: 'Device Unreachable', subtitle: 'Could not establish a connection to the device. It may be offline or on a different network.' },
  network_lost:     { title: 'Network Lost', subtitle: 'Your network connection was interrupted. Please reconnect and try again.' },
  unknown:          { title: 'Something Went Wrong', subtitle: 'An unexpected error occurred. Please retry or return to connection setup.' },
};

export default function ErrorPage() {
  const { errorInfo, setError, setPage, setConnectionStatus } = useAppStore();
  const [retrying, setRetrying] = useState(false);

  const label = ERROR_LABELS[errorInfo?.type ?? 'unknown'] ?? ERROR_LABELS.unknown;

  const handleRetry = async () => {
    setRetrying(true);
    try {
      // Try to reconnect based on what was previously active
      const room = useAppStore.getState().room;
      if (room?.mode === 'internet' && room.code) {
        await tauriCommands.joinRoom(room.code);
        setError(null);
        setConnectionStatus('connected');
        setPage('history');
      } else {
        await tauriCommands.discoverLocalDevices();
        setError(null);
        setConnectionStatus('discovering');
        setPage('connection');
      }
    } catch {
      // Still failed — stay on error page
    } finally {
      setRetrying(false);
    }
  };

  const handleSwitchToWifi = () => {
    setError(null);
    setConnectionStatus('idle');
    setPage('connection');
  };

  return (
    <div className="flex-1 flex flex-col items-center justify-center p-8 animate-fade-in">
      {/* Icon */}
      <div className="relative mb-6">
        {/* Outer glow ring */}
        <div className="absolute inset-0 rounded-full bg-red-100 scale-150 opacity-40" />
        <div className="w-24 h-24 rounded-full bg-red-100 flex items-center justify-center relative">
          <WifiOff size={36} className="text-red-500" />
        </div>
      </div>

      {/* Step indicator */}
      <div className="flex items-center gap-2 mb-8">
        <div className="w-8 h-1.5 rounded-full bg-red-400" />
        <div className="w-6 h-1.5 rounded-full bg-gray-300 flex items-center justify-center">
          <div className="w-3 h-3 bg-gray-400 rounded-sm" />
        </div>
        <div className="w-8 h-1.5 rounded-full bg-gray-200" />
      </div>

      {/* Text */}
      <h1 className="text-[22px] font-bold text-gray-900 mb-3">{label.title}</h1>
      <p className="text-[13.5px] text-mesh-muted text-center max-w-[380px] leading-relaxed mb-8">
        {label.subtitle}
      </p>

      {/* CTAs */}
      <div className="flex items-center gap-3 mb-8">
        <button
          id="btn-retry-connection"
          onClick={handleRetry}
          disabled={retrying}
          className="btn-primary btn-lg"
        >
          <RefreshCw size={14} className={retrying ? 'animate-spin' : ''} />
          {retrying ? 'Retrying…' : 'Retry Connection'}
        </button>
        <button
          id="btn-switch-wifi"
          onClick={handleSwitchToWifi}
          className="btn-secondary btn-lg"
        >
          <Wifi size={14} />
          Switch to Wi-Fi Mode
        </button>
      </div>

      {/* Diagnostic cards */}
      <div className="grid grid-cols-2 gap-4 w-full max-w-[520px]">
        {/* Diagnostics */}
        <div className="bg-primary-50 rounded-xl p-4">
          <div className="flex items-center gap-1.5 mb-2">
            <AlertTriangle size={12} className="text-mesh-blue" />
            <span className="text-[10.5px] font-semibold tracking-widest text-mesh-blue uppercase">
              Diagnostics
            </span>
          </div>
          <p className="text-[11.5px] text-gray-600 leading-relaxed">
            {errorInfo?.lastAttempt
              ? `Last attempt: ${new Date(errorInfo.lastAttempt).toLocaleTimeString()}`
              : 'No recent attempt.'
            }
            {errorInfo?.errorCode && (
              <><br />Error code: {errorInfo.errorCode}</>
            )}
            <br />Type: <code className="text-[10px] bg-white px-1 py-0.5 rounded">{errorInfo?.type ?? 'unknown'}</code>
          </p>
        </div>

        {/* Local network */}
        <div className="bg-primary-50 rounded-xl p-4">
          <div className="flex items-center gap-1.5 mb-2">
            <Network size={12} className="text-mesh-blue" />
            <span className="text-[10.5px] font-semibold tracking-widest text-mesh-blue uppercase">
              Local Network
            </span>
          </div>
          <p className="text-[11.5px] text-gray-600 leading-relaxed">
            Local IP detected. Outgoing traffic status unknown.
            <br />Check firewall settings or VPN status if retry fails.
          </p>
        </div>
      </div>
    </div>
  );
}
