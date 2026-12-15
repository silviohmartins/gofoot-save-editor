import React, { useEffect, useState } from 'react';
import { Sparkles, Calculator, Bandage, Dumbbell } from 'lucide-react';
import type { PlayerDetail, SalarySystem } from '../../core/types';
import {
  POSITIONS,
  FEET,
  SIDES,
  TRAINING_MAX_CUSTOM_ATTRS,
  calculatePlayerOverall,
  formatCustomTrainingPlan,
  formatSidedPosition,
  formatTrainingPresetLabel,
  getTrainingAttrOrder,
  getTrainingPresets,
  isCustomTrainingPlan,
  isFlankPosition,
  isValidTrainingPlan,
  parseCustomTrainingIndices,
  resolvePlayerSide,
  type DisplayCurrency,
} from '../../core/constants';
import { replaceYear, yearOf } from '../../core/dates';
import { MoneyInput } from './MoneyInput';
import { NumberInput } from './NumberInput';
import { Drawer } from './Drawer';
import { TraitsEditor } from './TraitsEditor';
import { diffObject, isEmptyDiff } from '../diff';
import { inputClass, ratingColor } from '../ui';

interface Props {
  player: PlayerDetail | null;
  currency: DisplayCurrency;
  salarySystem: SalarySystem;
  onDirtyChange?: (dirty: boolean) => void;
  onClose: () => void;
  onSave: (playerId: string, patch: Partial<PlayerDetail>) => Promise<void>;
}

type AttrKey =
  | 'OVER'
  | 'TAL'
  | 'ATA'
  | 'TEC'
  | 'DEF'
  | 'FIS'
  | 'MEN'
  | 'REF'
  | 'POS'
  | 'AER'
  | 'SAI'
  | 'fase'
  | 'energia';

const OUTFIELD_ATTRS: Array<{ key: AttrKey; label: string }> = [
  { key: 'OVER', label: 'Overall (OVER)' },
  { key: 'TAL', label: 'Talento / Potencial (TAL)' },
  { key: 'ATA', label: 'Ataque (ATA)' },
  { key: 'TEC', label: 'Técnica (TEC)' },
  { key: 'DEF', label: 'Defesa (DEF)' },
  { key: 'FIS', label: 'Físico (FIS)' },
  { key: 'MEN', label: 'Mentalidade (MEN)' },
  { key: 'fase', label: 'Fase / Moral (0-100)' },
  { key: 'energia', label: 'Energia (0-100)' },
];

const GOALKEEPER_ATTRS: Array<{ key: AttrKey; label: string }> = [
  { key: 'OVER', label: 'Overall (OVER)' },
  { key: 'TAL', label: 'Talento / Potencial (TAL)' },
  { key: 'REF', label: 'Reflexos (REF)' },
  { key: 'POS', label: 'Posicionamento (POS)' },
  { key: 'AER', label: 'Jogo Aéreo (AER)' },
  { key: 'SAI', label: 'Saída de Bola (SAI)' },
  { key: 'MEN', label: 'Mentalidade (MEN)' },
  { key: 'fase', label: 'Fase / Moral (0-100)' },
  { key: 'energia', label: 'Energia (0-100)' },
];

export function PlayerEditDrawer({ player, currency, salarySystem, onDirtyChange, onClose, onSave }: Props) {
  const [form, setForm] = useState<PlayerDetail | null>(player);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm(player);
  }, [player]);

  if (!form || !player) return null;

  const isGoalkeeper = form.posicao === 'G';
  const attrList = isGoalkeeper ? GOALKEEPER_ATTRS : OUTFIELD_ATTRS;
  const computedOverall = calculatePlayerOverall(form.posicao, {
    ATA: form.ATA,
    TEC: form.TEC,
    DEF: form.DEF,
    FIS: form.FIS,
    MEN: form.MEN,
    REF: form.REF,
    POS: form.POS,
    AER: form.AER,
    SAI: form.SAI,
  });

  const patch = diffObject(player, form) as Partial<PlayerDetail>;
  const dirty = !isEmptyDiff(patch);

  const setField = <K extends keyof PlayerDetail>(k: K, val: PlayerDetail[K]) => {
    setForm((prev) => (prev ? { ...prev, [k]: val } : prev));
  };

  const handlePositionChange = (nextPos: string) => {
    setForm((prev) => {
      if (!prev) return prev;
      const wasGk = prev.posicao === 'G';
      const nowGk = nextPos === 'G';
      const nextSide = isFlankPosition(nextPos) ? resolvePlayerSide(nextPos, prev.lado, prev.pe) : '';
      const nextTraining =
        wasGk !== nowGk || !isValidTrainingPlan(nextPos, prev.training) ? '' : prev.training;
      if (wasGk === nowGk) return { ...prev, posicao: nextPos, lado: nextSide, training: nextTraining };
      const base = prev.OVER;
      return nowGk
        ? { ...prev, posicao: nextPos, lado: nextSide, training: nextTraining, REF: base, POS: base, AER: base, SAI: base }
        : { ...prev, posicao: nextPos, lado: nextSide, training: nextTraining, ATA: base, TEC: base, DEF: base, FIS: base };
    });
  };

  const applyPreset = (val: number) => {
    setForm((prev) => {
      if (!prev) return prev;
      if (prev.posicao === 'G') {
        return {
          ...prev,
          OVER: val,
          TAL: Math.max(prev.TAL, val),
          REF: val,
          POS: val,
          AER: val,
          SAI: val,
          MEN: val,
          fase: 100,
          energia: 100,
        };
      }
      return {
        ...prev,
        OVER: val,
        TAL: Math.max(prev.TAL, val),
        ATA: val,
        TEC: val,
        DEF: val,
        FIS: val,
        MEN: val,
        fase: 100,
        energia: 100,
      };
    });
  };

  const setContractYear = (year: number) => {
    // Keep the original month/day (not every contract ends on Dec 31).
    setForm((prev) => (prev ? { ...prev, fimContrato: year, contract_end: replaceYear(prev.contract_end, year) } : prev));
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

  const isFlank = isFlankPosition(form.posicao);
  const trainingPresets = getTrainingPresets(form.posicao);
  const trainingAttrOrder = getTrainingAttrOrder(form.posicao);
  const customTraining = isCustomTrainingPlan(form.training);
  const customIndices = parseCustomTrainingIndices(form.training) ?? [];
  const trainingSelectValue = customTraining
    ? '__custom__'
    : trainingPresets.some((p) => p.id === form.training)
      ? form.training
      : '';

  const handleTrainingModeChange = (mode: string) => {
    if (mode === '__custom__') {
      const next = customIndices.length > 0 ? customIndices : [0];
      setField('training', formatCustomTrainingPlan(next));
      return;
    }
    setField('training', mode);
  };

  const toggleCustomTrainingAttr = (idx: number) => {
    const exists = customIndices.includes(idx);
    if (exists) {
      if (customIndices.length <= 1) return; // Keep at least 1 focused attribute while in custom mode
      setField('training', formatCustomTrainingPlan(customIndices.filter((i) => i !== idx)));
      return;
    }
    if (customIndices.length >= TRAINING_MAX_CUSTOM_ATTRS) return;
    setField('training', formatCustomTrainingPlan([...customIndices, idx]));
  };

  return (
    <Drawer
      title={form.nome}
      subtitle={
        <>
          {formatSidedPosition(form.posicao, form.lado)} · {form.idade} anos · ID: <code className="text-slate-400">{form.id}</code>
        </>
      }
      dirty={dirty}
      saving={saving}
      saveLabel="Salvar Jogador"
      onDirtyChange={onDirtyChange}
      onClose={onClose}
      onSave={handleSave}
    >
      {/* Identity */}
      <div className="space-y-3">
        <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">Perfil</div>
        <div className="grid grid-cols-2 gap-3">
          <label className="block col-span-2">
            <span className="block text-xs text-slate-400 mb-1">Nome</span>
            <input type="text" value={form.nome} onChange={(e) => setField('nome', e.target.value)} className={inputClass} />
          </label>
          <label className="block">
            <span className="block text-xs text-slate-400 mb-1">Posição</span>
            <select value={form.posicao} onChange={(e) => handlePositionChange(e.target.value)} className={inputClass}>
              {POSITIONS.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.code} — {p.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="block text-xs text-slate-400 mb-1">Idade</span>
            <NumberInput
              integer
              min={14}
              max={50}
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
            <span className="block text-xs text-slate-400 mb-1">Lado / Camisa</span>
            <div className="flex gap-2">
              <select
                disabled={!isFlank}
                value={isFlank ? form.lado : ''}
                onChange={(e) => setField('lado', e.target.value)}
                title={isFlank ? 'Lado em campo (Lateral / Ponta)' : 'No GoFoot 0.5+ apenas Laterais e Pontas possuem lado'}
                className="flex-1 px-2.5 py-2 rounded-lg bg-pitch-night border border-slate-700/80 text-sm disabled:opacity-50"
              >
                {!isFlank && <option value="">— (N/A)</option>}
                {SIDES.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.label}
                  </option>
                ))}
              </select>
              <NumberInput
                integer
                min={1}
                max={99}
                value={form.numero}
                onChange={(n) => setField('numero', n)}
                title="Número da camisa"
                aria-label="Número da camisa"
                className="w-16 px-2 py-2 rounded-lg bg-pitch-night border border-slate-700/80 text-sm font-mono-num text-center"
              />
            </div>
          </label>
        </div>

        {form.lesionado && (
          <div className="flex items-center justify-between gap-2 text-xs text-rose-200 bg-rose-500/10 border border-rose-500/25 rounded-lg px-3 py-2">
            <div className="flex items-center gap-2 min-w-0">
              <Bandage className="w-4 h-4 text-rose-400 shrink-0" />
              <span className="truncate">
                <strong>{form.injury_name || 'Lesionado'}</strong>
                {form.injury_days_remaining > 0 ? ` · ${form.injury_days_remaining} dia(s) restante(s)` : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                setForm((prev) =>
                  prev ? { ...prev, lesionado: false, injury_days_remaining: 0, energia: 100 } : prev
                )
              }
              className="px-2.5 py-1 rounded bg-rose-500/20 hover:bg-rose-500/30 text-rose-100 font-medium cursor-pointer shrink-0"
            >
              Curar lesão
            </button>
          </div>
        )}
      </div>

      {/* Attributes */}
      <div className="space-y-3 pt-4 border-t border-slate-800/80">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">Atributos</span>
          <div className="flex gap-1.5">
            {[80, 90, 99].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => applyPreset(preset)}
                className="inline-flex items-center gap-1 min-h-7 px-2.5 py-1 rounded text-[11px] font-mono-num bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/25 cursor-pointer"
              >
                <Sparkles className="w-3 h-3" />
                Tudo {preset}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2.5">
          {attrList.map(({ key, label }) => {
            const val = form[key];
            const isPercent = key === 'fase' || key === 'energia';
            const min = isPercent ? 0 : 1;
            const max = isPercent ? 100 : 99;
            return (
              <div key={key} className="flex items-center gap-3">
                <span className="w-44 text-xs text-slate-300 shrink-0">{label}</span>
                <input
                  type="range"
                  min={min}
                  max={max}
                  value={val}
                  aria-label={label}
                  onChange={(e) => setField(key, Number(e.target.value))}
                  className="flex-1 accent-emerald-500 cursor-pointer"
                />
                <NumberInput
                  integer
                  min={min}
                  max={max}
                  value={val}
                  aria-label={label}
                  onChange={(n) => setField(key, n)}
                  className={`w-14 px-2 py-1 rounded bg-pitch-night border border-slate-700/80 text-sm font-mono-num text-center ${ratingColor(val)}`}
                />
              </div>
            );
          })}
          {computedOverall !== form.OVER && (
            <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-lg px-2.5 py-1.5">
              <span>
                OVER calculado pelos atributos: <strong className="font-mono-num">{computedOverall}</strong> (o jogo recalcula na virada do mês)
              </span>
              <button
                type="button"
                onClick={() => setField('OVER', computedOverall)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-medium cursor-pointer shrink-0"
              >
                <Calculator className="w-3 h-3" />
                Sincronizar
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Individual Training (GoFoot 0.6.4+) */}
      <div className="space-y-3 pt-4 border-t border-slate-800/80">
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
          <Dumbbell className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
          Treinamento Individual
        </div>
        <label className="block">
          <span className="block text-xs text-slate-400 mb-1">Plano de foco</span>
          <select
            value={trainingSelectValue}
            onChange={(e) => handleTrainingModeChange(e.target.value)}
            className={inputClass}
          >
            <option value="">Automático (padrão da posição)</option>
            {trainingPresets.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {formatTrainingPresetLabel(form.posicao, preset)}
              </option>
            ))}
            <option value="__custom__">Personalizado (1–3 atributos)</option>
          </select>
        </label>
        {customTraining && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Atributos em foco ({customIndices.length}/{TRAINING_MAX_CUSTOM_ATTRS})</span>
              <span className="text-slate-500">Selecione de 1 a 3</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {trainingAttrOrder.map((attr, idx) => {
                const selected = customIndices.includes(idx);
                const disabled = !selected && customIndices.length >= TRAINING_MAX_CUSTOM_ATTRS;
                return (
                  <button
                    key={attr}
                    type="button"
                    aria-pressed={selected}
                    disabled={disabled}
                    onClick={() => toggleCustomTrainingAttr(idx)}
                    className={`px-2.5 py-1 rounded-md text-xs font-mono-num font-medium border transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      selected
                        ? 'bg-emerald-600/25 text-emerald-200 border-emerald-500/50'
                        : 'bg-pitch-night text-slate-400 border-slate-700/80 hover:text-slate-200'
                    }`}
                  >
                    {attr}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Contract & Value */}
      <div className="space-y-3 pt-4 border-t border-slate-800/80">
        <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">Contrato & Finanças</div>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="block text-xs text-slate-400 mb-1">
              Salário / {salarySystem === 'monthly' ? 'mês' : 'semana'} ({currency})
            </span>
            <MoneyInput
              min={0}
              euroValue={form.salario}
              currency={currency}
              onChangeEuro={(euro) => setField('salario', euro)}
              className={`${inputClass} font-mono-num`}
            />
          </label>
          <label className="block">
            <span className="block text-xs text-slate-400 mb-1">Valor de Mercado ({currency})</span>
            <MoneyInput
              min={0}
              euroValue={form.valor}
              currency={currency}
              onChangeEuro={(euro) => setField('valor', euro)}
              className={`${inputClass} font-mono-num`}
            />
          </label>
          <label className="block">
            <span className="block text-xs text-slate-400 mb-1">Fim de Contrato (Ano)</span>
            <NumberInput
              integer
              min={2000}
              max={2100}
              value={form.fimContrato}
              onChange={(y) => {
                if (y >= 1000 && y <= 9999) setContractYear(y);
              }}
              className={`${inputClass} font-mono-num`}
            />
          </label>
          <label className="block">
            <span className="block text-xs text-slate-400 mb-1">Data Fim (AAAA-MM-DD)</span>
            <input
              type="text"
              value={form.contract_end}
              onChange={(e) => {
                const date = e.target.value;
                const year = yearOf(date);
                // Keep the year field in sync with a complete date
                setForm((prev) =>
                  prev ? { ...prev, contract_end: date, ...(year !== null ? { fimContrato: year } : {}) } : prev
                );
              }}
              className={`${inputClass} font-mono-num`}
            />
          </label>
        </div>
      </div>

      <TraitsEditor
        traits={form.caracteristicas}
        onChange={(traits) => setField('caracteristicas', traits)}
        defaultNewId="Fin"
      />
    </Drawer>
  );
}
