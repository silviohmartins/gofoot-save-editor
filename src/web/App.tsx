import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Shield,
  ArrowLeft,
  Download,
  Archive,
  Coins,
  Users,
  GraduationCap,
  CheckCircle2,
  AlertCircle,
  FolderOpen,
  Lock,
} from 'lucide-react';
import { api } from './api';
import { DomainError, ONLINE_SAVE_BLOCKED_MESSAGE } from '../shared/errors';
import type { DisplayCurrency } from '../core/constants';
import type {
  LocalSaveEntry,
  SaveInfo,
  SalarySystem,
  EngineMode,
  ClubSummary,
  ClubDetail,
  ClubPatch,
  PlayerDetail,
  JuniorDetail,
  BatchAction,
  UpdateResult,
} from '../core/types';
import { SavePicker } from './components/SavePicker';
import { ClubFinancesTab } from './components/ClubFinancesTab';
import { PlayersTab } from './components/PlayersTab';
import { JuniorsTab } from './components/JuniorsTab';
import { ConfirmDialog } from './components/ConfirmDialog';

type TabId = 'club' | 'players' | 'juniors';
const TAB_IDS: TabId[] = ['club', 'players', 'juniors'];

interface ToastAction {
  label: string;
  onClick: () => void;
}

interface ToastState {
  id: number;
  kind: 'ok' | 'warn' | 'err';
  text: string;
  action?: ToastAction;
}

export function App() {
  const [savesDir, setSavesDir] = useState('');
  const [saves, setSaves] = useState<LocalSaveEntry[]>([]);
  const [displayCurrency, setDisplayCurrency] = useState<DisplayCurrency>('BRL');
  const [loadingSaves, setLoadingSaves] = useState(true);
  const [appVersion, setAppVersion] = useState('');

  const [activeSave, setActiveSave] = useState<LocalSaveEntry | null>(null);
  const [info, setInfo] = useState<SaveInfo | null>(null);
  const [salarySystem, setSalarySystem] = useState<SalarySystem>('weekly');
  const [engineMode, setEngineMode] = useState<EngineMode>('realistic');
  const [clubs, setClubs] = useState<ClubSummary[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');
  const [clubSearch, setClubSearch] = useState('');

  const [clubDetail, setClubDetail] = useState<ClubDetail | null>(null);
  const [players, setPlayers] = useState<PlayerDetail[]>([]);
  const [juniors, setJuniors] = useState<JuniorDetail[]>([]);
  const [loadingClub, setLoadingClub] = useState(false);

  const [clubDirty, setClubDirty] = useState(false);
  const [drawerDirty, setDrawerDirty] = useState(false);
  const [pendingLeaveAction, setPendingLeaveAction] = useState<{
    title: string;
    description: string;
    onConfirm: () => void;
  } | null>(null);

  const [tab, setTab] = useState<TabId>('club');
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastSeq = useRef(0);

  useEffect(() => {
    api.setDirtyState(clubDirty || drawerDirty);
  }, [clubDirty, drawerDirty]);

  useEffect(() => {
    let active = true;
    void api
      .getAppVersion()
      .then((version) => {
        if (!active || !version) return;
        setAppVersion(version);
        document.title = `GoFoot Save Editor v${version}`;
      })
      .catch(() => {
        // Ignore version lookup failures outside Electron
      });
    return () => {
      active = false;
    };
  }, []);

  const notify = useCallback((kind: 'ok' | 'warn' | 'err', text: string, action?: ToastAction) => {
    // Each toast has its own id so an older timer never hides a newer toast (even with the same text).
    const id = ++toastSeq.current;
    setToast({ id, kind, text, action });
    const ttl = kind === 'warn' ? 8000 : kind === 'err' ? 6000 : action ? 7000 : 4000;
    window.setTimeout(() => setToast((cur) => (cur?.id === id ? null : cur)), ttl);
  }, []);

  const reportError = useCallback(
    (e: unknown) => {
      if (e instanceof DomainError && e.code === 'ONLINE_SAVE_BLOCKED') {
        notify('warn', e.message);
        return;
      }
      notify('err', e instanceof Error ? e.message : String(e));
    },
    [notify]
  );

  const revealAction = useCallback(
    (filePath: string | null | undefined): ToastAction | undefined => {
      if (!filePath) return undefined;
      return {
        label: 'Mostrar na pasta',
        onClick: () => {
          void api.revealFile(filePath).catch(reportError);
        },
      };
    },
    [reportError]
  );

  /**
   * Wraps a write action: shows an error toast on failure and rethrows so the
   * calling component can keep its form/drawer open with the typed data.
   */
  const guarded = useCallback(
    <A extends unknown[]>(fn: (...args: A) => Promise<void>) =>
      async (...args: A): Promise<void> => {
        try {
          await fn(...args);
        } catch (e) {
          reportError(e);
          throw e;
        }
      },
    [reportError]
  );

  const savedMessage = (base: string, res: UpdateResult) => {
    const parts = [base];
    if (res.backupPath) parts.push('Backup automático criado.');
    if (res.ignoredFields.length > 0) {
      parts.push(`Campos inexistentes no save foram ignorados: ${res.ignoredFields.join(', ')}.`);
    }
    return parts.join(' ');
  };

  const refreshSaves = useCallback(async () => {
    setLoadingSaves(true);
    try {
      const res = await api.listSaves();
      setSavesDir(res.savesDir);
      setSaves(res.saves);
      setDisplayCurrency(res.preferredCurrency);
    } catch (e) {
      notify('err', e instanceof Error ? e.message : String(e));
    } finally {
      setLoadingSaves(false);
    }
  }, [notify]);

  const openSave = useCallback(
    async (entry: LocalSaveEntry) => {
      if (entry.blockedReason === 'online') {
        notify('warn', ONLINE_SAVE_BLOCKED_MESSAGE);
        return;
      }
      try {
        const overview = await api.getOverview(entry.id);
        setActiveSave(entry);
        setInfo(overview.info);
        setSalarySystem(overview.salarySystem);
        setEngineMode(overview.engineMode);
        setClubs(overview.clubs);
        setSelectedTeamId(overview.info.teamId || overview.clubs[0]?.id || '');
        setTab('club');
      } catch (e) {
        reportError(e);
      }
    },
    [notify, reportError]
  );

  useEffect(() => {
    let active = true;
    void (async () => {
      await refreshSaves();
      if (!active) return;
      try {
        const pending = await api.consumePendingOpen();
        if (active && pending) {
          await refreshSaves();
          await openSave(pending);
          notify('ok', `Save "${pending.info.saveName}" aberto.`);
        }
      } catch (e) {
        if (active) reportError(e);
      }
    })();

    const unsubscribe = api.onExternalSaveOpened((entry) => {
      void (async () => {
        await refreshSaves();
        await openSave(entry);
        notify('ok', `Save "${entry.info.saveName}" aberto.`);
      })().catch(reportError);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [refreshSaves, openSave, notify, reportError]);

  /** Reloads the header card (team name, money) and the club list after a club edit. */
  const refreshOverview = useCallback(
    async (saveKey: string) => {
      try {
        const overview = await api.getOverview(saveKey);
        setInfo(overview.info);
        setSalarySystem(overview.salarySystem);
        setEngineMode(overview.engineMode);
        setClubs(overview.clubs);
      } catch (e) {
        reportError(e);
      }
    },
    [reportError]
  );

  // Incremented on every load; responses from older requests are discarded so a slow
  // reply for a previously selected club never overwrites the current one.
  const loadSeq = useRef(0);

  const loadClub = useCallback(
    async (saveKey: string, teamId: string) => {
      if (!teamId) return;
      const seq = ++loadSeq.current;
      setLoadingClub(true);
      try {
        const data = await api.getClub(saveKey, teamId);
        if (seq !== loadSeq.current) return;
        setClubDetail(data.club);
        setPlayers(data.players);
        setJuniors(data.juniors);
      } catch (e) {
        if (seq === loadSeq.current) reportError(e);
      } finally {
        if (seq === loadSeq.current) setLoadingClub(false);
      }
    },
    [reportError]
  );

  useEffect(() => {
    if (activeSave && selectedTeamId) {
      // Switching club: drop the previous club's data so no form can save it into the new club.
      setClubDetail(null);
      setPlayers([]);
      setJuniors([]);
      setClubDirty(false);
      loadClub(activeSave.id, selectedTeamId);
    }
  }, [activeSave, selectedTeamId, loadClub]);

  const filteredClubs = useMemo(() => {
    const q = clubSearch.trim().toLowerCase();
    if (!q) return clubs;
    // Always keep the selected club so the <select> never shows a different club than the active one.
    return clubs.filter(
      (c) =>
        c.id === selectedTeamId ||
        c.nome.toLowerCase().includes(q) ||
        c.countryId.toLowerCase().includes(q)
    );
  }, [clubs, clubSearch, selectedTeamId]);

  const clubNameById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const c of clubs) map[c.id] = c.nome;
    return map;
  }, [clubs]);

  const clubReady = clubDetail !== null && clubDetail.id === selectedTeamId;

  const leaveSave = useCallback(() => {
    setActiveSave(null);
    setInfo(null);
    setClubDetail(null);
    setClubDirty(false);
    setDrawerDirty(false);
    void refreshSaves();
  }, [refreshSaves]);

  const requestLeaveSave = () => {
    if (clubDirty) {
      setPendingLeaveAction({
        title: 'Descartar alterações do clube?',
        description: 'Existem alterações não salvas na aba Clube & Finanças. Voltar para a lista de saves irá descartá-las.',
        onConfirm: leaveSave,
      });
      return;
    }
    leaveSave();
  };

  const requestSelectClub = (nextTeamId: string) => {
    if (nextTeamId === selectedTeamId) return;
    if (clubDirty) {
      setPendingLeaveAction({
        title: 'Descartar alterações do clube?',
        description: 'Existem alterações não salvas no clube atual. Trocar de clube irá descartá-las.',
        onConfirm: () => setSelectedTeamId(nextTeamId),
      });
      return;
    }
    setSelectedTeamId(nextTeamId);
  };

  if (!activeSave || !info) {
    return (
      <>
        <SavePicker
          appVersion={appVersion}
          savesDir={savesDir}
          saves={saves}
          currency={displayCurrency}
          loading={loadingSaves}
          onRefresh={refreshSaves}
          onSelect={openSave}
          onOpenSavesDir={() => {
            void api.openSavesDir().catch(reportError);
          }}
          onOpenExternalDialog={async () => {
            const opened = await api.openExternalDialog();
            if (!opened) return;
            await refreshSaves();
            await openSave(opened);
            notify('ok', `Save "${opened.info.saveName}" carregado com sucesso.`);
          }}
          onDropFile={async (file) => {
            const opened = await api.registerDroppedFile(file);
            await refreshSaves();
            await openSave(opened);
            notify('ok', `Save "${opened.info.saveName}" carregado com sucesso.`);
          }}
        />
        {toast && <Toast toast={toast} />}
      </>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-stand-shadow/95 backdrop-blur border-b border-slate-800/90 px-4 lg:px-6 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={requestLeaveSave}
              className="p-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-slate-300 hover:text-white transition cursor-pointer"
              title="Voltar para lista de saves"
              aria-label="Voltar para lista de saves"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                <Shield className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="font-semibold text-sm text-slate-100">{info.saveName}</h1>
                  <span className="text-[11px] font-mono-num px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                    {info.gameDate}
                  </span>
                  <span
                    className={`text-[11px] px-1.5 py-0.5 rounded border ${
                      engineMode === 'arcade'
                        ? 'bg-amber-500/10 text-amber-300 border-amber-500/25'
                        : 'bg-sky-500/10 text-sky-300 border-sky-500/25'
                    }`}
                    title="Motor de partida do save (GoFoot 0.6.4: Arcade ou Realista)"
                  >
                    {engineMode === 'arcade' ? 'Arcade' : 'Realista'}
                  </span>
                </div>
                <div className="text-xs text-slate-400">
                  {[info.coachName, info.teamName || 'Sem clube', info.divisionName].filter(Boolean).join(' · ')}
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Currency Switcher (BRL 6x / EUR 1x) */}
            <div
              role="group"
              aria-label="Moeda de exibição"
              className="inline-flex rounded-lg bg-pitch-night border border-slate-700/80 p-0.5 text-xs font-medium"
              title="Moeda de exibição/edição (o save armazena internamente em EUR; 1 EUR = 6 BRL)"
            >
              {(['BRL', 'EUR'] as const).map((cur) => (
                <button
                  key={cur}
                  type="button"
                  aria-pressed={displayCurrency === cur}
                  aria-label={cur === 'BRL' ? 'Real (R$)' : 'Euro (€)'}
                  onClick={() => setDisplayCurrency(cur)}
                  className={`min-w-7 px-2 py-1 rounded-md transition cursor-pointer ${
                    displayCurrency === cur
                      ? 'bg-emerald-700 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {cur === 'BRL' ? 'R$' : '€'}
                </button>
              ))}
            </div>

            {/* Club Selector */}
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                aria-label="Filtrar clubes"
                placeholder="Filtrar clube..."
                value={clubSearch}
                onChange={(e) => setClubSearch(e.target.value)}
                className="w-32 sm:w-40 px-2.5 py-1.5 rounded-lg bg-pitch-night border border-slate-700/80 text-xs"
              />
              <select
                aria-label="Clube em edição"
                value={selectedTeamId}
                onChange={(e) => requestSelectClub(e.target.value)}
                className="max-w-[220px] px-2.5 py-1.5 rounded-lg bg-pitch-night border border-slate-700/80 text-xs font-medium text-slate-100"
              >
                {filteredClubs.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.isHumanTeam ? `★ ${c.nome}` : c.nome} ({c.playerCount}J)
                  </option>
                ))}
              </select>
            </div>

            <button
              onClick={async () => {
                try {
                  const res = await api.createBackup(activeSave.id);
                  notify(
                    'ok',
                    `Backup criado em _editor_backups (${res.backupPath.split(/[\\/]/).pop()})`,
                    revealAction(res.backupPath)
                  );
                } catch (e) {
                  notify('err', e instanceof Error ? e.message : String(e));
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700/80 transition cursor-pointer"
              title="Criar cópia de segurança agora"
            >
              <Archive className="w-3.5 h-3.5 text-amber-400" />
              Backup
            </button>

            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await api.exportSaveAs(activeSave.id);
                  if (!res) return;
                  notify(
                    'ok',
                    `Save exportado para ${res.savedPath.split(/[\\/]/).pop()}`,
                    revealAction(res.savedPath)
                  );
                } catch (e) {
                  reportError(e);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 transition cursor-pointer"
              title="Exportar cópia .gfsqlite editada para outra pasta"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 lg:px-6 pt-5 space-y-5">
        {/* Tabs */}
        <div
          role="tablist"
          aria-label="Seções do clube"
          className="flex items-center gap-1 border-b border-slate-800/90 overflow-x-auto"
          onKeyDown={(e) => {
            if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
            e.preventDefault();
            const i = TAB_IDS.indexOf(tab);
            const next =
              e.key === 'Home'
                ? 0
                : e.key === 'End'
                  ? TAB_IDS.length - 1
                  : (i + (e.key === 'ArrowRight' ? 1 : -1) + TAB_IDS.length) % TAB_IDS.length;
            setTab(TAB_IDS[next]);
            document.getElementById(`tab-${TAB_IDS[next]}`)?.focus();
          }}
        >
          {(
            [
              { id: 'club', label: 'Clube & Finanças', icon: Coins },
              { id: 'players', label: `Elenco (${players.length})`, icon: Users },
              { id: 'juniors', label: `Base / Juniores (${juniors.length})`, icon: GraduationCap },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              id={`tab-${id}`}
              type="button"
              role="tab"
              aria-selected={tab === id}
              aria-controls="tab-panel"
              tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}
              className={`inline-flex shrink-0 items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition cursor-pointer -mb-px ${
                tab === id
                  ? 'border-emerald-500 text-emerald-300'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon aria-hidden="true" className="w-4 h-4" />
              {label}
            </button>
          ))}
        </div>

        <div id="tab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {!clubDetail || !clubReady ? (
          <div className="py-16 text-center text-sm text-slate-400">Carregando dados do clube...</div>
        ) : (
          <>
            {/* Reload after a save keeps the tabs mounted (search/filters/sort survive). */}
            {loadingClub && (
              <div
                role="status"
                className="fixed top-20 right-5 z-40 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800/95 border border-slate-700 text-slate-200 shadow-lg"
              >
                Atualizando dados...
              </div>
            )}
            {tab === 'club' && (
              <ClubFinancesTab
                club={clubDetail}
                currency={displayCurrency}
                onDirtyChange={setClubDirty}
                onSave={guarded(async (patch: ClubPatch) => {
                  const res = await api.updateClub(activeSave.id, selectedTeamId, patch);
                  notify(
                    'ok',
                    savedMessage('Dados do clube salvos no .gfsqlite!', res),
                    revealAction(res.backupPath)
                  );
                  await Promise.all([loadClub(activeSave.id, selectedTeamId), refreshOverview(activeSave.id)]);
                })}
              />
            )}

            {tab === 'players' && (
              <PlayersTab
                players={players}
                currency={displayCurrency}
                salarySystem={salarySystem}
                onDrawerDirtyChange={setDrawerDirty}
                onUpdatePlayer={guarded(async (playerId: string, patch: Partial<PlayerDetail>) => {
                  const res = await api.updatePlayer(activeSave.id, playerId, patch);
                  notify('ok', savedMessage('Jogador atualizado!', res), revealAction(res.backupPath));
                  await loadClub(activeSave.id, selectedTeamId);
                })}
                onBatchAction={guarded(async (action: BatchAction, amount: number) => {
                  const res = await api.batchUpdatePlayers(activeSave.id, selectedTeamId, action, amount);
                  notify(
                    'ok',
                    `${res.updatedCount} jogadores atualizados em massa!${res.backupPath ? ' Backup automático criado.' : ''}`,
                    revealAction(res.backupPath)
                  );
                  await loadClub(activeSave.id, selectedTeamId);
                })}
              />
            )}

            {tab === 'juniors' && (
              <JuniorsTab
                juniors={juniors}
                clubNameById={clubNameById}
                currency={displayCurrency}
                onDrawerDirtyChange={setDrawerDirty}
                onUpdateJunior={guarded(async (juniorId: string, patch: Partial<JuniorDetail>) => {
                  const res = await api.updateJunior(activeSave.id, juniorId, patch);
                  notify('ok', savedMessage('Atleta da base atualizado!', res), revealAction(res.backupPath));
                  await loadClub(activeSave.id, selectedTeamId);
                })}
              />
            )}
          </>
        )}
        </div>
      </main>

      {appVersion && (
        <footer className="max-w-7xl w-full mx-auto px-4 lg:px-6 py-3 border-t border-slate-800/70 flex items-center justify-between text-[11px] text-slate-500">
          <span>GoFoot Save Editor</span>
          <span className="font-mono-num">v{appVersion}</span>
        </footer>
      )}

      <ConfirmDialog
        open={pendingLeaveAction !== null}
        title={pendingLeaveAction?.title ?? ''}
        description={pendingLeaveAction?.description ?? ''}
        confirmLabel="Descartar e continuar"
        cancelLabel="Cancelar"
        variant="danger"
        onCancel={() => setPendingLeaveAction(null)}
        onConfirm={() => {
          const action = pendingLeaveAction?.onConfirm;
          setPendingLeaveAction(null);
          action?.();
        }}
      />

      {toast && <Toast toast={toast} />}
    </div>
  );
}

function Toast({ toast }: { toast: ToastState }) {
  const toneClass =
    toast.kind === 'ok'
      ? 'bg-emerald-950/95 border-emerald-500/40 text-emerald-200'
      : toast.kind === 'warn'
        ? 'bg-amber-950/95 border-amber-500/40 text-amber-200'
        : 'bg-rose-950/95 border-rose-500/40 text-rose-200';
  return (
    <div
      role={toast.kind === 'ok' ? 'status' : 'alert'}
      className={`fixed bottom-5 right-5 z-50 flex items-center gap-2.5 max-w-lg px-4 py-3 rounded-xl border shadow-2xl text-sm font-medium ${toneClass}`}
    >
      {toast.kind === 'ok' ? (
        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
      ) : toast.kind === 'warn' ? (
        <Lock className="w-4 h-4 text-amber-400 shrink-0" />
      ) : (
        <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
      )}
      <span>{toast.text}</span>
      {toast.action && (
        <button
          type="button"
          onClick={toast.action.onClick}
          className="ml-1 inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-400/30 transition cursor-pointer shrink-0"
        >
          <FolderOpen className="w-3 h-3" />
          {toast.action.label}
        </button>
      )}
    </div>
  );
}
