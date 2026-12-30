import { useState } from 'react';
import { ShieldAlert, Check, X } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { tauriCommands } from '../../lib/tauri';
import { DeviceIcon } from './DeviceIcon';
import { Badge } from './Controls';

export default function PairRequestModal() {
  const { pairRequests, removePairRequest, setPage } = useAppStore();
  const [responding, setResponding] = useState(false);

  const current = pairRequests[0];
  if (!current) return null;

  const respond = async (accept: boolean) => {
    setResponding(true);
    try {
      await tauriCommands.respondPairRequest(current.requestId, accept);
      if (accept) {
        setPage('history');
      }
    } catch {
      // Request may have already timed out
    } finally {
      removePairRequest(current.requestId);
      setResponding(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 backdrop-blur-[2px] p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pair-modal-title"
    >
      <div className="bg-white rounded-2xl border border-mesh-border shadow-xl w-full max-w-[390px] p-6 animate-slide-in">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-primary-50 flex items-center justify-center text-mesh-blue">
              <ShieldAlert size={20} />
            </div>
            <div>
              <h2 id="pair-modal-title" className="text-[15px] font-bold text-gray-900">
                Connection Request
              </h2>
              <p className="text-[12px] text-mesh-muted">
                A device wants to sync clipboards
              </p>
            </div>
          </div>
          {pairRequests.length > 1 && (
            <Badge variant="blue">+{pairRequests.length - 1} more</Badge>
          )}
        </div>

        <div className="flex items-center gap-3 bg-surface rounded-xl border border-primary-100 p-3.5 mb-5">
          <div className="w-10 h-10 rounded-xl bg-white border border-mesh-border flex items-center justify-center text-mesh-blue flex-shrink-0">
            <DeviceIcon platform={current.device.platform} size={20} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <p className="text-[13.5px] font-semibold text-gray-900 truncate">
                {current.device.name}
              </p>
              <Badge variant={current.isKnown ? 'green' : 'amber'}>
                {current.isKnown ? 'Known' : 'New'}
              </Badge>
            </div>
            <p className="text-[11.5px] text-mesh-muted font-mono truncate">
              {current.address} · {current.device.platform}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            id="btn-pair-decline"
            type="button"
            disabled={responding}
            onClick={() => respond(false)}
            className="btn-secondary flex-1 py-2.5"
          >
            <X size={15} />
            Decline
          </button>
          <button
            id="btn-pair-allow"
            type="button"
            disabled={responding}
            onClick={() => respond(true)}
            className="btn-primary flex-1 py-2.5"
          >
            <Check size={15} />
            {responding ? 'Connecting…' : 'Allow'}
          </button>
        </div>
      </div>
    </div>
  );
}
