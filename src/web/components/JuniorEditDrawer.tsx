import React, { useEffect, useState } from 'react';
import { FileSignature, Sparkles, Star } from 'lucide-react';
import type { JuniorDetail } from '../../core/types';
import { POSITIONS, FEET, SIDES, type DisplayCurrency } from '../../core/constants';
import { MoneyInput } from './MoneyInput';
import { NumberInput } from './NumberInput';
import { Drawer } from './Drawer';
import { TraitsEditor } from './TraitsEditor';
import { diffObject, isEmptyDiff } from '../diff';
import { inputClass } from '../ui';

interface Props {
  junior: JuniorDetail | null;
  clubNameById: Record<string, string>;
  currency: DisplayCurrency;
  onDirtyChange?: (dirty: boolean) => void;
  onClose: () => void;
  onSave: (juniorId: string, patch: Partial<JuniorDetail>) => Promise<void>;
}

const POTENTIAL_FIELDS = [
  ['talento', 'Talento', 35, 99],
  ['potencial', 'Potencial', 35, 99],
  ['desenvolvimento', 'Desenvolvimento', 0, 100],
] as const;

const MONEY_FIELDS = [
  ['salario', 'Salário / mês'],
  ['valorEstimado', 'Valor Est.'],
  ['multa_rescisoria', 'Multa'],
] as const;

export function JuniorEditDrawer({ junior, clubNameById, currency, onDirtyChange, onClose, onSave }: Props) {
  const [form, setForm] = useState<JuniorDetail | null>(junior);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm(junior);
  }, [junior]);

  if (!form || !junior) return null;

  const patch = diffObject(junior, form) as Partial<JuniorDetail>;
  const dirty = !isEmptyDiff(patch);

  const setField = <K extends keyof JuniorDetail>(k: K, val: JuniorDetail[K]) => {
    setForm((prev) => (prev ? { ...prev, [k]: val } : prev));
  };

  const handleSave = async () => {
    if (!dirty) {
      onClose();
      return;
    }
    setSaving(true);
    try {
      await onSave(form.id, patch);
      onClose();
    } catch {
      // Error toast already shown by App; keep the drawer open with the typed data.
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      title={form.nome}
      subtitle={`Categoria de Base · ${form.posicao} · ${form.idade} anos`}
      dirty={dirty}
      saving={saving}
      saveLabel="Salvar Júnior"
      onDirtyChange={onDirtyChange}
      onClose={onClose}
      onSave={handleSave}
    >
      {/* Profile */}
      <div className="grid grid-cols-2 gap-3">
        <label className="block col-span-2">
          <span className="block text-xs text-slate-400 mb-1">Nome</span>
          <input type="text" value={form.nome} onChange={(e) => setField('nome', e.target.value)} className={inputClass} />
        </label>
        <label className="block">
          <span className="block text-xs text-slate-400 mb-1">Posição</span>
          <select value={form.posicao} onChange={(e) => setField('posicao', e.target.value)} className={inputClass}>
            {POSITIONS.map((p) => (
              <option key={p.code} value={p.code}>
                {p.code} — {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="block text-xs text-slate-400 mb-1">Idade (14–18)</span>
          <NumberInput
            integer
            min={14}
            max={18}
            value={form.idade}
            onChange={(n) => setField('idade', n)}
            className={`${inputClass} font-mono-num`}
          />
        </label>
        <label className="block">
          <span className="block text-xs text-slate-400 mb-1">Pé Preferido</span>
          <select value={form.pe} onChange={(e) => setField('pe', e.target.value)} className={inputClass}>
            {FEET.map((f) => (
              <option key={f.code} value={f.code}>
                {f.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="block text-xs text-slate-400 mb-1">Lado</span>
          <select value={form.lado} onChange={(e) => setField('lado', e.target.value)} className={inputClass}>
            {SIDES.map((s) => (
              <option key={s.code} value={s.code}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Pre-Contract (GoFoot 0.6.4+) */}
      {form.pre_contrato && (
        <div className="flex items-center justify-between gap-2 text-xs text-sky-200 bg-sky-500/10 border border-sky-500/25 rounded-lg px-3 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <FileSignature className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
            <span className="truncate">
              Pré-contrato com <strong>{clubNameById[form.pre_contrato] ?? form.pre_contrato}</strong>
            </span>
          </div>
          <button
            type="button"
            onClick={() => setField('pre_contrato', '')}
            className="px-2.5 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-100 font-medium cursor-pointer shrink-0"
          >
            Cancelar
          </button>
        </div>
      )}

      {/* Potential & Gem */}
      <div className="space-y-3 pt-4 border-t border-slate-800/80">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">Potencial & Base</span>
          <button
            type="button"
            onClick={() =>
              setForm((prev) =>
                prev ? { ...prev, talento: 95, potencial: 99, desenvolvimento: 90, isGem: true } : prev
              )
            }
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 cursor-pointer"
          >
            <Sparkles className="w-3 h-3" />
            Transformar em Craque 99
          </button>
        </div>

        <label className="flex items-center gap-2.5 p-3 rounded-lg bg-pitch-night border border-slate-800 cursor-pointer">
          <input
            type="checkbox"
            checked={form.isGem}
            onChange={(e) => setField('isGem', e.target.checked)}
            className="w-4 h-4 accent-amber-400"
          />
          <Star className={`w-4 h-4 ${form.isGem ? 'text-amber-400 fill-amber-400' : 'text-slate-600'}`} />
          <span className="text-sm font-medium text-slate-200">Joia da Base (isGem)</span>
        </label>

        {POTENTIAL_FIELDS.map(([key, label, min, max]) => (
          <div key={key} className="flex items-center gap-3">
            <span className="w-36 text-xs text-slate-300 shrink-0">{label}</span>
            <input
              type="range"
              min={min}
              max={max}
              value={form[key]}
              aria-label={label}
              onChange={(e) => setField(key, Number(e.target.value))}
              className="flex-1 accent-emerald-500 cursor-pointer"
            />
            <NumberInput
              integer
              min={min}
              max={max}
              value={form[key]}
              aria-label={label}
              onChange={(n) => setField(key, n)}
              className="w-14 px-2 py-1 rounded bg-pitch-night border border-slate-700/80 text-sm font-mono-num text-center text-emerald-300"
            />
          </div>
        ))}
      </div>

      {/* Financial */}
      <div className="space-y-2 pt-4 border-t border-slate-800/80">
        <div className="grid grid-cols-3 gap-3">
          {MONEY_FIELDS.map(([key, label]) => (
            <label key={key} className="block">
              <span className="block text-xs text-slate-400 mb-1">
                {label} ({currency})
              </span>
              <MoneyInput
                min={0}
                euroValue={form[key]}
                currency={currency}
                onChangeEuro={(euro) => setField(key, euro)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-pitch-night border border-slate-700/80 text-sm font-mono-num"
              />
            </label>
          ))}
        </div>
        <p className="text-[11px] text-slate-500">
          O jogo recalcula salário, valor estimado e multa do júnior automaticamente com base em talento, potencial e reputação do clube.
        </p>
      </div>

      <TraitsEditor
        traits={form.caracteristicas}
        onChange={(traits) => setField('caracteristicas', traits)}
        defaultNewId="Vel"
      />
    </Drawer>
  );
}
