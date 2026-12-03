import { useEffect, useState } from 'react';
import { Download, RefreshCw, X } from 'lucide-react';
import type { UpdateStatus } from '../../shared/ipcTypes';

/**
 * Floating card for app updates. Installer builds download in the background and offer a restart;
 * portable builds only link to the new download. Network errors stay silent.
 */
export function UpdateNotice() {
  const [status, setStatus] = useState<UpdateStatus>({ state: 'idle' });
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const bridge = window.gofootDesktop;
    if (!bridge) return;
    void bridge.getUpdateStatus().then(setStatus);
    return bridge.onUpdateStatus(setStatus);
  }, []);

  if (status.state === 'idle' || status.state === 'error') return null;
  if (dismissedVersion === status.version) return null;
  // Installer builds download right away: wait for "ready" instead of announcing twice.
  if (status.state === 'available' && status.mode === 'installer') return null;

  const apply = async () => {
    setBusy(true);
    try {
      await window.gofootDesktop?.applyUpdate();
    } finally {
      setBusy(false);
    }
  };

  let title: string;
  let detail: string;
  let action: { label: string; icon: typeof Download } | null = null;

  if (status.state === 'downloading') {
    title = `Baixando versão ${status.version}`;
    detail = `${status.percent}% concluído`;
  } else if (status.state === 'ready') {
    title = `Versão ${status.version} pronta`;
    detail = 'Reinicie para instalar, ou ela será instalada ao fechar o editor.';
    action = { label: 'Reiniciar e atualizar', icon: RefreshCw };
  } else {
    title = `Versão ${status.version} disponível`;
    detail = 'A versão portable não se atualiza sozinha. Baixe o novo executável.';
    action = { label: 'Baixar', icon: Download };
  }

  const ActionIcon = action?.icon;

  return (
    <div
      role="status"
      className="fixed bottom-5 left-5 z-50 w-80 rounded-xl border border-sky-500/40 bg-slate-950/95 shadow-2xl p-4 text-sm text-slate-200"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold text-sky-200">{title}</p>
          <p className="mt-1 text-xs text-slate-400">{detail}</p>
        </div>
        {status.state !== 'downloading' && (
          <button
            type="button"
            aria-label="Dispensar"
            onClick={() => setDismissedVersion(status.version)}
            className="p-1 rounded-md text-slate-500 hover:text-slate-200 hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
      {status.state === 'downloading' && (
        <div className="mt-3 h-1.5 rounded-full bg-slate-800 overflow-hidden">
          <div className="h-full bg-sky-400 transition-all" style={{ width: `${status.percent}%` }} />
        </div>
      )}
      {action && ActionIcon && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void apply()}
          className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-500/20 hover:bg-sky-500/30 text-sky-100 border border-sky-400/30 transition cursor-pointer disabled:opacity-60"
        >
          <ActionIcon className="w-3.5 h-3.5" />
          {action.label}
        </button>
      )}
    </div>
  );
}
