import React, { useState } from 'react';
import { FolderOpen, RefreshCw, Shield, Calendar, Coins, HardDrive, ExternalLink, Lock } from 'lucide-react';
import type { LocalSaveEntry } from '../../core/types';
import { formatMoney, type DisplayCurrency } from '../../core/constants';
import { DomainError, ONLINE_SAVE_BLOCKED_MESSAGE } from '../../shared/errors';

interface Props {
  appVersion?: string;
  savesDir: string;
  saves: LocalSaveEntry[];
  currency: DisplayCurrency;
  loading: boolean;
  onRefresh: () => void;
  onSelect: (save: LocalSaveEntry) => void;
  onDropFile: (file: File) => Promise<void>;
  onOpenExternalDialog: () => Promise<void>;
  onOpenSavesDir: () => void;
}

export function SavePicker({
  appVersion,
  savesDir,
  saves,
  currency,
  loading,
  onRefresh,
  onSelect,
  onDropFile,
  onOpenExternalDialog,
  onOpenSavesDir,
}: Props) {
  const [dragging, setDragging] = useState(false);
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<{ message: string; isOnlineBlocked: boolean } | null>(null);

  const captureOpenError = (e: unknown) => {
    const isOnlineBlocked = e instanceof DomainError && e.code === 'ONLINE_SAVE_BLOCKED';
    setOpenError({
      message: e instanceof Error ? e.message : String(e),
      isOnlineBlocked,
    });
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    setOpenError(null);
    setOpening(true);
    try {
      await onDropFile(file);
    } catch (e) {
      captureOpenError(e);
    } finally {
      setOpening(false);
    }
  };

  const handleDesktopDialog = async () => {
    if (opening) return;
    setOpenError(null);
    setOpening(true);
    try {
      await onOpenExternalDialog();
    } catch (e) {
      captureOpenError(e);
    } finally {
      setOpening(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-3xl space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                <Shield className="w-5 h-5" />
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-50">GoFoot Save Editor</h1>
              {appVersion && (
                <span className="px-2 py-0.5 rounded-md text-xs font-mono-num font-medium bg-slate-800/90 text-slate-400 border border-slate-700/80">
                  v{appVersion}
                </span>
              )}
            </div>
            <p className="text-sm text-slate-400 mt-1">
              Selecione um save local detectado automaticamente ou abra um arquivo{' '}
              <code className="text-emerald-400">.gfsqlite</code>.
            </p>
          </div>
          <button
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium bg-slate-800/80 hover:bg-slate-800 border border-slate-700/80 text-slate-200 transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
        </div>

        {/* Local Saves */}
        <div className="rounded-xl bg-panel-slate border border-slate-800/90 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between gap-3 bg-stand-shadow">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-300 uppercase tracking-wider shrink-0">
              <FolderOpen className="w-4 h-4 text-emerald-400" />
              Saves Detectados
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs text-slate-400 font-mono truncate max-w-md" title={savesDir}>
                {savesDir}
              </span>
              <button
                type="button"
                onClick={onOpenSavesDir}
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-emerald-300 border border-slate-700/80 transition cursor-pointer shrink-0"
                title="Abrir pasta de saves no Windows Explorer"
              >
                <ExternalLink className="w-3 h-3" />
                Abrir pasta
              </button>
            </div>
          </div>

          {loading ? (
            <div className="p-8 text-center text-sm text-slate-400">Carregando saves...</div>
          ) : saves.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-400">
              Nenhum arquivo <code className="text-slate-300">.gfsqlite</code> encontrado na pasta padrão do Godot.
            </div>
          ) : (
            <div className="divide-y divide-slate-800/70">
              {saves.map((s) => {
                const isBlocked = s.blockedReason === 'online';
                return (
                  <button
                    key={s.id}
                    type="button"
                    disabled={isBlocked}
                    title={isBlocked ? ONLINE_SAVE_BLOCKED_MESSAGE : undefined}
                    onClick={() => {
                      if (!isBlocked) onSelect(s);
                    }}
                    className={`w-full text-left px-5 py-4 transition flex items-center justify-between gap-4 ${
                      isBlocked
                        ? 'opacity-65 cursor-not-allowed bg-slate-900/40'
                        : 'hover:bg-emerald-500/[0.06] cursor-pointer group'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`font-semibold transition truncate ${
                            isBlocked ? 'text-slate-300' : 'text-slate-100 group-hover:text-emerald-300'
                          }`}
                        >
                          {s.info.saveName}
                        </span>
                        <span className="text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700/70">
                          {s.info.teamName || 'Sem clube'}
                        </span>
                        {s.source === 'external' && (
                          <span className="text-[11px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            Externo
                          </span>
                        )}
                        {isBlocked && (
                          <span className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0">
                            <Lock className="w-3 h-3" aria-hidden="true" />
                            Online — bloqueado
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                        <span>Técnico: <strong className="text-slate-300 font-medium">{s.info.coachName}</strong></span>
                        {s.info.teamId ? (
                          <>
                            {s.info.divisionName && (
                              <span>
                                {s.info.divisionName}
                                {s.info.totalTeams > 0 ? ` (${s.info.teamPosition}º / ${s.info.totalTeams})` : ''}
                              </span>
                            )}
                            <span className="inline-flex items-center gap-1 font-mono-num text-emerald-400">
                              <Coins className="w-3.5 h-3.5" />
                              {formatMoney(s.info.money, currency)}
                            </span>
                          </>
                        ) : (
                          <span>Técnico livre no mercado</span>
                        )}
                      </div>
                      {isBlocked && (
                        <p className="text-[11px] text-amber-300/90 pt-0.5">
                          {ONLINE_SAVE_BLOCKED_MESSAGE}
                        </p>
                      )}
                    </div>
                    <div className="text-right shrink-0 space-y-1">
                      <div className="inline-flex items-center gap-1.5 text-xs text-slate-300 font-mono-num">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        {s.info.gameDate}
                      </div>
                      <div className="flex items-center justify-end gap-1 text-[11px] text-slate-400 font-mono-num">
                        <HardDrive className="w-3 h-3" />
                        {(s.sizeBytes / (1024 * 1024)).toFixed(1)} MB
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Open / Dropzone */}
        <button
          type="button"
          disabled={opening}
          onClick={() => {
            void handleDesktopDialog();
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void handleFiles(e.dataTransfer.files);
          }}
          className={`w-full block rounded-xl border-2 border-dashed p-6 text-center transition cursor-pointer disabled:opacity-60 ${
            dragging
              ? 'border-emerald-400 bg-emerald-500/10'
              : 'border-slate-800 hover:border-slate-700 bg-stand-shadow/70'
          }`}
        >
          <FolderOpen aria-hidden="true" className="w-6 h-6 mx-auto text-slate-400 mb-2" />
          <span className="block text-sm font-medium text-slate-200" aria-live="polite">
            {opening
              ? 'Abrindo e validando save...'
              : 'Arraste um arquivo .gfsqlite aqui ou clique para abrir do computador'}
          </span>
          <span className="block text-xs text-slate-400 mt-1">
            Edição direta no arquivo original, com backup automático em _editor_backups antes da primeira alteração.
          </span>
          {openError &&
            (openError.isOnlineBlocked ? (
              <span
                role="alert"
                className="mt-3 inline-flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200 text-left"
              >
                <Lock className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                <span>{openError.message}</span>
              </span>
            ) : (
              <span role="alert" className="block text-xs text-rose-400 mt-2">
                {openError.message}
              </span>
            ))}
        </button>
      </div>
    </div>
  );
}
