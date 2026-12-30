import { useState } from 'react';
import { ExternalLink, X, Link2 } from 'lucide-react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { useAppStore } from '../../store/useAppStore';
import { Badge } from './Controls';

export default function OpenLinkModal() {
  const { linkPrompts, removeLinkPrompt } = useAppStore();
  const [opening, setOpening] = useState(false);

  const current = linkPrompts[0];
  if (!current) return null;

  const handleOpen = async () => {
    setOpening(true);
    try {
      await openUrl(current.url);
    } catch (e) {
      console.error('[OpenLinkModal] Failed to open URL:', e);
    } finally {
      removeLinkPrompt(current.id);
      setOpening(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 backdrop-blur-[2px] p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="open-link-title"
    >
      <div className="bg-white rounded-2xl border border-mesh-border shadow-xl w-full max-w-[420px] p-6 animate-slide-in">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-primary-50 flex items-center justify-center text-mesh-blue">
              <Link2 size={20} />
            </div>
            <div>
              <h2 id="open-link-title" className="text-[15px] font-bold text-gray-900">
                Open Link in Browser?
              </h2>
              <p className="text-[12px] text-mesh-muted">
                Copied on {current.sourceDeviceName}
              </p>
            </div>
          </div>
          {linkPrompts.length > 1 && (
            <Badge variant="blue">+{linkPrompts.length - 1} more</Badge>
          )}
        </div>

        <div className="bg-surface rounded-xl border border-primary-100 px-3.5 py-3 mb-5">
          <p className="text-[12px] font-mono text-primary-800 break-all leading-relaxed select-all">
            {current.url}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            id="btn-link-ignore"
            type="button"
            disabled={opening}
            onClick={() => removeLinkPrompt(current.id)}
            className="btn-secondary flex-1 py-2.5"
          >
            <X size={15} />
            Ignore
          </button>
          <button
            id="btn-link-open"
            type="button"
            disabled={opening}
            onClick={handleOpen}
            className="btn-primary flex-1 py-2.5"
          >
            <ExternalLink size={15} />
            {opening ? 'Opening…' : 'Open Link'}
          </button>
        </div>
      </div>
    </div>
  );
}
