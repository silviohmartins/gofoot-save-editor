import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { PlayerTrait } from '../../core/types';
import { TRAITS, TRAIT_MAP } from '../../core/constants';

interface Props {
  traits: PlayerTrait[];
  onChange: (traits: PlayerTrait[]) => void;
  defaultNewId: string;
}

/** Add / remove traits and set their level (1–3). */
export function TraitsEditor({ traits, onChange, defaultNewId }: Props) {
  const [newTraitId, setNewTraitId] = useState(defaultNewId);
  const alreadyHas = traits.some((c) => c.id === newTraitId);

  return (
    <div className="space-y-3 pt-4 border-t border-slate-800/80">
      <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">Características</div>
      <div className="flex gap-2">
        <select
          value={newTraitId}
          onChange={(e) => setNewTraitId(e.target.value)}
          aria-label="Característica para adicionar"
          className="flex-1 px-3 py-1.5 rounded-lg bg-pitch-night border border-slate-700/80 text-xs"
        >
          {TRAITS.map((t) => (
            <option key={t.id} value={t.id}>
              {t.id} — {t.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={alreadyHas}
          onClick={() => onChange([...traits, { id: newTraitId, nivel: 1 }])}
          title={alreadyHas ? 'O atleta já possui esta característica' : undefined}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Plus className="w-3.5 h-3.5" />
          Adicionar
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        {traits.map((c) => (
          <div
            key={c.id}
            className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-slate-800/80 border border-slate-700/70 text-xs"
          >
            <span className="font-medium text-slate-200">{TRAIT_MAP[c.id] || c.id}</span>
            <select
              value={c.nivel}
              aria-label={`Nível de ${TRAIT_MAP[c.id] || c.id}`}
              onChange={(e) =>
                onChange(traits.map((t) => (t.id === c.id ? { ...t, nivel: Number(e.target.value) } : t)))
              }
              className="bg-pitch-night border border-slate-700 rounded min-h-6 px-1 py-0.5 text-[11px] font-mono-num text-emerald-300"
            >
              <option value={1}>Nv 1</option>
              <option value={2}>Nv 2</option>
              <option value={3}>Nv 3</option>
            </select>
            <button
              type="button"
              aria-label={`Remover ${TRAIT_MAP[c.id] || c.id}`}
              onClick={() => onChange(traits.filter((t) => t.id !== c.id))}
              className="-my-1 -mr-1 p-1.5 rounded text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
        {traits.length === 0 && <span className="text-xs text-slate-400">Nenhuma característica.</span>}
      </div>
    </div>
  );
}
