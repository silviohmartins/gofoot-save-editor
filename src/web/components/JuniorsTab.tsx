import React, { useMemo, useState } from 'react';
import { Search, Star, Pencil } from 'lucide-react';
import type { JuniorDetail } from '../../core/types';
import { formatMoney, type DisplayCurrency } from '../../core/constants';
import { JuniorEditDrawer } from './JuniorEditDrawer';
import { posBadgeClass } from '../ui';

interface Props {
  juniors: JuniorDetail[];
  clubNameById: Record<string, string>;
  currency: DisplayCurrency;
  onDrawerDirtyChange?: (dirty: boolean) => void;
  onUpdateJunior: (juniorId: string, patch: Partial<JuniorDetail>) => Promise<void>;
}

export function JuniorsTab({ juniors, clubNameById, currency, onDrawerDirtyChange, onUpdateJunior }: Props) {
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<JuniorDetail | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return juniors
      .filter((j) => !q || j.nome.toLowerCase().includes(q))
      .sort((a, b) => b.potencial - a.potencial || b.talento - a.talento);
  }, [juniors, search]);

  return (
    <div className="space-y-4 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-panel-slate border border-slate-800/90 rounded-xl p-3.5">
        <div className="relative flex-1 max-w-xs">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            aria-label="Buscar jogador da base"
            placeholder="Buscar jogador da base..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-pitch-night border border-slate-700/80 text-sm"
          />
        </div>
        <div className="text-xs text-slate-400">
          {juniors.length} atletas na base · {juniors.filter((j) => j.isGem).length} joias
        </div>
      </div>

      <div className="rounded-xl bg-panel-slate border border-slate-800/90 overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-800 bg-stand-shadow text-[11px] uppercase tracking-wider text-slate-400">
              <th className="py-3 px-3 w-12">Pos</th>
              <th className="py-3 px-3">Atleta</th>
              <th className="py-3 px-2 text-center">Idade</th>
              <th className="py-3 px-2 text-center">Joia</th>
              <th className="py-3 px-2 text-center">Talento</th>
              <th className="py-3 px-2 text-center">Potencial</th>
              <th className="py-3 px-2 text-center">Desenv.</th>
              <th className="py-3 px-3 text-right">Salário</th>
              <th className="py-3 px-3 text-right">Valor Est.</th>
              <th className="py-3 px-3 text-right">Multa</th>
              <th className="py-3 px-3 w-10">
                <span className="sr-only">Editar</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {filtered.map((j) => (
              <tr
                key={j.id}
                onClick={() => setEditing(j)}
                className="hover:bg-emerald-500/[0.06] transition cursor-pointer group"
              >
                <td className="py-2.5 px-3">
                  <span
                    className={`inline-block w-8 text-center py-0.5 rounded text-[11px] font-semibold border ${posBadgeClass(
                      j.posicao
                    )}`}
                  >
                    {j.posicao}
                  </span>
                </td>
                <td className="py-2.5 px-3">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditing(j);
                      }}
                      aria-label={`Editar ${j.nome}`}
                      className="block text-left font-medium text-slate-100 group-hover:text-emerald-300 transition cursor-pointer rounded-sm"
                    >
                      {j.nome}
                    </button>
                    {j.pre_contrato && (
                      <span
                        title={`Pré-contrato assinado com ${clubNameById[j.pre_contrato] ?? j.pre_contrato}`}
                        className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-sky-500/15 text-sky-300 border border-sky-500/30"
                      >
                        Pré-contrato
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Pé {j.pe} · Lado {j.lado} · {j.nacionalidade.toUpperCase()}
                  </div>
                </td>
                <td className="py-2.5 px-2 text-center font-mono-num text-slate-300">{j.idade}</td>
                <td className="py-2.5 px-2 text-center">
                  {j.isGem ? (
                    <Star role="img" aria-label="Joia da Base" className="w-4 h-4 text-amber-400 fill-amber-400 inline" />
                  ) : (
                    <span className="text-slate-600">
                      <span aria-hidden="true">—</span>
                      <span className="sr-only">Não</span>
                    </span>
                  )}
                </td>
                <td className="py-2.5 px-2 text-center font-mono-num text-sky-300 font-medium">{j.talento}</td>
                <td className="py-2.5 px-2 text-center font-mono-num text-emerald-400 font-semibold">{j.potencial}</td>
                <td className="py-2.5 px-2 text-center font-mono-num text-slate-300">{j.desenvolvimento}</td>
                <td className="py-2.5 px-3 text-right font-mono-num text-slate-300 whitespace-nowrap">
                  {formatMoney(j.salario, currency)}
                </td>
                <td className="py-2.5 px-3 text-right font-mono-num text-slate-400 whitespace-nowrap">
                  {formatMoney(j.valorEstimado, currency)}
                </td>
                <td className="py-2.5 px-3 text-right font-mono-num text-slate-400 whitespace-nowrap">
                  {formatMoney(j.multa_rescisoria, currency)}
                </td>
                <td className="py-2.5 px-3 text-right">
                  <Pencil aria-hidden="true" className="w-3.5 h-3.5 text-slate-600 group-hover:text-emerald-400 transition inline" />
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={11} className="py-8 text-center text-sm text-slate-400">
                  Nenhum atleta na categoria de base deste clube.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <JuniorEditDrawer
        junior={editing}
        clubNameById={clubNameById}
        currency={currency}
        onDirtyChange={onDrawerDirtyChange}
        onClose={() => setEditing(null)}
        onSave={onUpdateJunior}
      />
    </div>
  );
}
