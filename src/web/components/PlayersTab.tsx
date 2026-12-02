import React, { useMemo, useState } from 'react';
import { Search, ArrowUp, ArrowDown, ArrowUpDown, Zap, HeartPulse, CalendarPlus, Pencil, Bandage } from 'lucide-react';
import type { BatchAction, PlayerDetail, SalarySystem } from '../../core/types';
import { POSITIONS, formatMoney, formatSidedPosition, type DisplayCurrency } from '../../core/constants';
import { PlayerEditDrawer } from './PlayerEditDrawer';
import { ConfirmDialog } from './ConfirmDialog';
import { posBadgeClass, ratingBadgeClass } from '../ui';

interface Props {
  players: PlayerDetail[];
  currency: DisplayCurrency;
  salarySystem: SalarySystem;
  onDrawerDirtyChange?: (dirty: boolean) => void;
  onUpdatePlayer: (playerId: string, patch: Partial<PlayerDetail>) => Promise<void>;
  onBatchAction: (action: BatchAction, amount: number) => Promise<void>;
}

type SortKey = 'OVER' | 'TAL' | 'idade' | 'salario' | 'valor' | 'fimContrato' | 'fase' | 'nome';

interface SortHeaderProps {
  k: SortKey;
  label: string;
  align?: 'left' | 'center' | 'right';
  cur: SortKey;
  asc: boolean;
  onSort: (key: SortKey) => void;
}

/** Sortable column head: a real button inside the <th>, with aria-sort on the active column. */
function SortHeader({ k, label, align = 'center', cur, asc, onSort }: SortHeaderProps) {
  const active = cur === k;
  const Icon = active ? (asc ? ArrowUp : ArrowDown) : ArrowUpDown;
  const justify = align === 'left' ? 'justify-start' : align === 'right' ? 'justify-end' : 'justify-center';
  return (
    <th
      aria-sort={active ? (asc ? 'ascending' : 'descending') : undefined}
      className={`py-1.5 ${align === 'center' ? 'px-1' : 'px-1.5'} text-${align}`}
    >
      <button
        type="button"
        onClick={() => onSort(k)}
        className={`inline-flex w-full ${justify} items-center gap-1 px-1.5 py-1.5 rounded uppercase tracking-wider transition cursor-pointer ${
          active ? 'text-emerald-300' : 'hover:text-slate-200'
        }`}
      >
        {label}
        <Icon aria-hidden="true" className={`w-3 h-3 shrink-0 ${active ? '' : 'opacity-40'}`} />
      </button>
    </th>
  );
}

export function PlayersTab({ players, currency, salarySystem, onDrawerDirtyChange, onUpdatePlayer, onBatchAction }: Props) {
  const [search, setSearch] = useState('');
  const [posFilter, setPosFilter] = useState<string>('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('OVER');
  const [sortAsc, setSortAsc] = useState(false);
  const [editing, setEditing] = useState<PlayerDetail | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [pendingBatch, setPendingBatch] = useState<{
    action: BatchAction;
    amount: number;
    description: string;
  } | null>(null);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((v) => !v);
    else {
      setSortKey(key);
      setSortAsc(key === 'nome' || key === 'idade');
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return players
      .filter((p) => {
        if (posFilter !== 'ALL' && p.posicao !== posFilter) return false;
        if (q && !p.nome.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        const va = a[sortKey];
        const vb = b[sortKey];
        const cmp =
          typeof va === 'string' && typeof vb === 'string'
            ? va.localeCompare(vb, 'pt-BR')
            : Number(va) - Number(vb);
        return sortAsc ? cmp : -cmp;
      });
  }, [players, search, posFilter, sortKey, sortAsc]);

  const requestBatch = (action: BatchAction, amount: number) => {
    const descriptions: Record<BatchAction, string> = {
      heal_form: `definir a Fase de todos os ${players.length} jogadores para ${amount}`,
      heal_squad: `curar todas as lesões e restaurar a Energia de todos os ${players.length} jogadores para ${amount}%`,
      boost_overall: `somar ${amount} ao OVER e aos atributos de todos os ${players.length} jogadores`,
      extend_contracts: `estender em ${amount} ano(s) o contrato de todos os ${players.length} jogadores`,
    };
    setPendingBatch({
      action,
      amount,
      description: `Isto vai ${descriptions[action]} e será gravado imediatamente no save.\n\nPara desfazer, só restaurando um backup. Continuar?`,
    });
  };

  const executePendingBatch = async () => {
    if (!pendingBatch) return;
    const { action, amount } = pendingBatch;
    setPendingBatch(null);
    setBatchBusy(true);
    try {
      await onBatchAction(action, amount);
    } catch {
      // Error toast already shown by App.
    } finally {
      setBatchBusy(false);
    }
  };

  return (
    <div className="space-y-4 pb-12">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-panel-slate border border-slate-800/90 rounded-xl p-3.5">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-xs">
            <Search aria-hidden="true" className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Buscar jogador"
              placeholder="Buscar jogador..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-pitch-night border border-slate-700/80 text-sm"
            />
          </div>
          <div role="group" aria-label="Filtrar por posição" className="flex items-center gap-1 overflow-x-auto">
            <button
              type="button"
              aria-pressed={posFilter === 'ALL'}
              onClick={() => setPosFilter('ALL')}
              className={`min-h-7 px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
                posFilter === 'ALL'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-800/80 text-slate-400 hover:text-slate-200'
              }`}
            >
              Todos ({players.length})
            </button>
            {POSITIONS.map((p) => (
              <button
                key={p.code}
                type="button"
                aria-pressed={posFilter === p.code}
                onClick={() => setPosFilter(p.code)}
                className={`min-h-7 px-2 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
                  posFilter === p.code
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-800/80 text-slate-400 hover:text-slate-200'
                }`}
              >
                {p.code}
              </button>
            ))}
          </div>
        </div>

        {/* Batch Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            disabled={batchBusy}
            onClick={() => requestBatch('heal_form', 100)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 border border-sky-500/25 transition cursor-pointer disabled:opacity-50"
            title="Define Fase/Moral de todo o elenco para 100"
          >
            <HeartPulse className="w-3.5 h-3.5" />
            Fase 100%
          </button>
          <button
            disabled={batchBusy}
            onClick={() => requestBatch('heal_squad', 100)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/25 transition cursor-pointer disabled:opacity-50"
            title="Cura lesões e restaura Energia para 100% em todo o elenco"
          >
            <Bandage className="w-3.5 h-3.5" />
            Curar &amp; Energia
          </button>
          <button
            disabled={batchBusy}
            onClick={() => requestBatch('boost_overall', 3)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/25 transition cursor-pointer disabled:opacity-50"
            title="Aumenta +3 em OVER e atributos de todo o elenco"
          >
            <Zap className="w-3.5 h-3.5" />
            +3 Elenco
          </button>
          <button
            disabled={batchBusy}
            onClick={() => requestBatch('extend_contracts', 2)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/25 transition cursor-pointer disabled:opacity-50"
            title="Estende todos os contratos do elenco em +2 anos"
          >
            <CalendarPlus className="w-3.5 h-3.5" />
            +2 Anos Contrato
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="rounded-xl bg-panel-slate border border-slate-800/90 overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-800 bg-stand-shadow text-[11px] uppercase tracking-wider text-slate-400">
              <th className="py-3 px-3 w-12">Pos</th>
              <SortHeader cur={sortKey} asc={sortAsc} onSort={toggleSort} k="nome" label="Jogador" align="left" />
              <SortHeader cur={sortKey} asc={sortAsc} onSort={toggleSort} k="idade" label="Idade" />
              <SortHeader cur={sortKey} asc={sortAsc} onSort={toggleSort} k="OVER" label="OVER" />
              <SortHeader cur={sortKey} asc={sortAsc} onSort={toggleSort} k="TAL" label="TAL" />
              {posFilter === 'G' ? (
                <>
                  <th className="py-3 px-2 text-center" title="Reflexos">REF</th>
                  <th className="py-3 px-2 text-center" title="Posicionamento">POS</th>
                  <th className="py-3 px-2 text-center" title="Jogo Aéreo">AER</th>
                  <th className="py-3 px-2 text-center" title="Saída de Bola">SAI</th>
                </>
              ) : (
                <>
                  <th className="py-3 px-2 text-center" title="Ataque (Goleiros: Reflexos)">ATA/REF</th>
                  <th className="py-3 px-2 text-center" title="Técnica (Goleiros: Posicionamento)">TEC/POS</th>
                  <th className="py-3 px-2 text-center" title="Defesa (Goleiros: Jogo Aéreo)">DEF/AER</th>
                  <th className="py-3 px-2 text-center" title="Físico (Goleiros: Saída de Bola)">FIS/SAI</th>
                </>
              )}
              <th className="py-3 px-2 text-center">MEN</th>
              <SortHeader cur={sortKey} asc={sortAsc} onSort={toggleSort} k="fase" label="Fase" />
              <SortHeader
                cur={sortKey}
                asc={sortAsc}
                onSort={toggleSort}
                k="salario"
                label={salarySystem === 'monthly' ? 'Sal./Mês' : 'Sal./Sem'}
                align="right"
              />
              <SortHeader cur={sortKey} asc={sortAsc} onSort={toggleSort} k="valor" label="Valor" align="right" />
              <SortHeader cur={sortKey} asc={sortAsc} onSort={toggleSort} k="fimContrato" label="Contr." />
              <th className="py-3 px-3 w-10">
                <span className="sr-only">Editar</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {filtered.map((p) => (
              <tr
                key={p.id}
                onClick={() => setEditing(p)}
                className="hover:bg-emerald-500/[0.06] transition cursor-pointer group"
              >
                <td className="py-2.5 px-3">
                  <span
                    className={`inline-block w-8 text-center py-0.5 rounded text-[11px] font-semibold border ${posBadgeClass(
                      p.posicao
                    )}`}
                  >
                    {formatSidedPosition(p.posicao, p.lado)}
                  </span>
                </td>
                <td className="py-2.5 px-3">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditing(p);
                      }}
                      aria-label={`Editar ${p.nome}`}
                      className="block text-left font-medium text-slate-100 group-hover:text-emerald-300 transition cursor-pointer rounded-sm"
                    >
                      {p.nome}
                    </button>
                    {p.lesionado && (
                      <span
                        title={p.injury_name ? `${p.injury_name} (${p.injury_days_remaining}d)` : 'Lesionado'}
                        className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-rose-500/15 text-rose-300 border border-rose-500/30"
                      >
                        DM {p.injury_days_remaining > 0 ? `${p.injury_days_remaining}d` : ''}
                      </span>
                    )}
                    {p.contract_unavailable && (
                      <span
                        title="Contrato expirado (indisponível até renovar)"
                        className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30"
                      >
                        Expirado
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {p.numero > 0 ? `#${p.numero}` : '#—'} · Pé {p.pe} · En. {p.energia}% · {p.nacionalidade.toUpperCase()}
                  </div>
                </td>
                <td className="py-2.5 px-2 text-center font-mono-num text-slate-300">{p.idade}</td>
                <td className={`py-2.5 px-2 text-center font-mono-num ${ratingBadgeClass(p.OVER)}`}>{p.OVER}</td>
                <td className={`py-2.5 px-2 text-center font-mono-num ${ratingBadgeClass(p.TAL)}`}>{p.TAL}</td>
                {p.posicao === 'G' ? (
                  <>
                    <td className="py-2.5 px-2 text-center font-mono-num text-amber-300/80" title="Reflexos (REF)">{p.REF}</td>
                    <td className="py-2.5 px-2 text-center font-mono-num text-amber-300/80" title="Posicionamento (POS)">{p.POS}</td>
                    <td className="py-2.5 px-2 text-center font-mono-num text-amber-300/80" title="Jogo Aéreo (AER)">{p.AER}</td>
                    <td className="py-2.5 px-2 text-center font-mono-num text-amber-300/80" title="Saída de Bola (SAI)">{p.SAI}</td>
                  </>
                ) : (
                  <>
                    <td className="py-2.5 px-2 text-center font-mono-num text-slate-400">{p.ATA}</td>
                    <td className="py-2.5 px-2 text-center font-mono-num text-slate-400">{p.TEC}</td>
                    <td className="py-2.5 px-2 text-center font-mono-num text-slate-400">{p.DEF}</td>
                    <td className="py-2.5 px-2 text-center font-mono-num text-slate-400">{p.FIS}</td>
                  </>
                )}
                <td className="py-2.5 px-2 text-center font-mono-num text-slate-400">{p.MEN}</td>
                <td className="py-2.5 px-2 text-center font-mono-num text-slate-300">{p.fase}</td>
                <td className="py-2.5 px-3 text-right font-mono-num text-slate-300 whitespace-nowrap">
                  {formatMoney(p.salario, currency)}
                </td>
                <td className="py-2.5 px-3 text-right font-mono-num text-slate-400 whitespace-nowrap">
                  {formatMoney(p.valor, currency)}
                </td>
                <td className="py-2.5 px-2 text-center font-mono-num text-slate-300">{p.fimContrato}</td>
                <td className="py-2.5 px-3 text-right">
                  <Pencil aria-hidden="true" className="w-3.5 h-3.5 text-slate-600 group-hover:text-emerald-400 transition inline" />
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={15} className="py-8 text-center text-sm text-slate-400">
                  Nenhum jogador encontrado com os filtros atuais.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <PlayerEditDrawer
        player={editing}
        currency={currency}
        salarySystem={salarySystem}
        onDirtyChange={onDrawerDirtyChange}
        onClose={() => setEditing(null)}
        onSave={onUpdatePlayer}
      />

      <ConfirmDialog
        open={pendingBatch !== null}
        title="Confirmar ação em massa"
        description={pendingBatch?.description ?? ''}
        confirmLabel="Aplicar ao elenco"
        cancelLabel="Cancelar"
        variant="warning"
        onCancel={() => setPendingBatch(null)}
        onConfirm={() => {
          void executePendingBatch();
        }}
      />
    </div>
  );
}
