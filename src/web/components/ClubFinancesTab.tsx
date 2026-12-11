import React, { useEffect, useState } from 'react';
import { Save, Coins, TrendingUp, Building2, RotateCcw, Sprout, GraduationCap, Sparkles } from 'lucide-react';
import type { ClubDetail, ClubPatch } from '../../core/types';
import { diffObject, isEmptyDiff } from '../diff';
import {
  formatMoney,
  toDisplayMoney,
  toEuroMoney,
  INVESTMENT_STRATEGIES,
  type DisplayCurrency,
} from '../../core/constants';
import {
  STADIUM_SLOTS,
  STADIUM_LEVEL_TOTALS,
  STADIUM_MAX_PRICE_EUR,
  PITCH_LEVELS,
  PITCH_PATTERNS,
  ACADEMY_AREAS,
  ACADEMY_LEVEL_XP,
  academyLevelFromXp,
  calculateInstalledSeats,
  calculateSlotSeats,
  calculateSuggestedTicketPrices,
} from '../../core/stadium';
import { MoneyInput } from './MoneyInput';
import { NumberInput } from './NumberInput';

interface Props {
  club: ClubDetail;
  currency: DisplayCurrency;
  onDirtyChange?: (dirty: boolean) => void;
  onSave: (patch: ClubPatch) => Promise<void>;
}

const MONEY_PRESETS = [
  { label: '+1M', delta: 1_000_000 },
  { label: '+10M', delta: 10_000_000 },
  { label: '+50M', delta: 50_000_000 },
  { label: '+100M', delta: 100_000_000 },
  { label: '+500M', delta: 500_000_000 },
];

export function ClubFinancesTab({ club, currency, onDirtyChange, onSave }: Props) {
  const [form, setForm] = useState<ClubDetail>(club);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm(club);
  }, [club]);

  const isDirty = JSON.stringify(form) !== JSON.stringify(club);

  useEffect(() => {
    onDirtyChange?.(isDirty);
    return () => onDirtyChange?.(false);
  }, [isDirty, onDirtyChange]);

  const handleSave = async () => {
    const patch = diffObject(club, form) as ClubPatch;
    if (isEmptyDiff(patch)) return;
    setSaving(true);
    try {
      await onSave(patch);
    } catch {
      // Error toast already shown by App; keep the edited form intact.
    } finally {
      setSaving(false);
    }
  };

  const setFin = <K extends keyof ClubDetail['financeiro']>(k: K, val: ClubDetail['financeiro'][K]) => {
    setForm((prev) => ({ ...prev, financeiro: { ...prev.financeiro, [k]: val } }));
  };

  const setEst = <K extends keyof ClubDetail['estadio']>(k: K, val: ClubDetail['estadio'][K]) => {
    setForm((prev) => ({ ...prev, estadio: { ...prev.estadio, [k]: val } }));
  };

  const setPitch = <K extends keyof ClubDetail['estadio']['gramado']>(
    k: K,
    val: ClubDetail['estadio']['gramado'][K]
  ) => {
    setForm((prev) => ({
      ...prev,
      estadio: {
        ...prev.estadio,
        gramado: { ...prev.estadio.gramado, [k]: val },
      },
    }));
  };

  const setAcademy = <K extends keyof ClubDetail['academia']>(k: K, val: ClubDetail['academia'][K]) => {
    setForm((prev) => ({ ...prev, academia: { ...prev.academia, [k]: val } }));
  };

  const setSlotLevel = (index: number, level: number) => {
    setForm((prev) => ({
      ...prev,
      estadio: {
        ...prev.estadio,
        slots: prev.estadio.slots.map((s, i) => (i === index ? { ...s, level } : s)),
      },
    }));
  };

  const setAllSlotLevels = (level: number) => {
    setForm((prev) => ({
      ...prev,
      estadio: {
        ...prev.estadio,
        slots: prev.estadio.slots.map((s) => ({ ...s, level })),
      },
    }));
  };

  const handleTicketPriceChange = (
    key: 'preco_geral' | 'preco_arquibancada' | 'preco_cadeira' | 'preco_camarote',
    euro: number
  ) => {
    const clamped = Math.min(STADIUM_MAX_PRICE_EUR, Math.max(0, euro));
    setForm((prev) => ({
      ...prev,
      estadio: {
        ...prev.estadio,
        [key]: clamped,
        usar_sugeridos: false,
      },
    }));
  };

  const handleToggleSuggestedPrices = (enabled: boolean) => {
    setForm((prev) => ({
      ...prev,
      estadio: {
        ...prev.estadio,
        usar_sugeridos: enabled,
        ...(enabled ? calculateSuggestedTicketPrices(prev.reputacao) : {}),
      },
    }));
  };

  const handleReputationChange = (reputation: number) => {
    setForm((prev) => ({
      ...prev,
      reputacao: reputation,
      estadio: prev.estadio.usar_sugeridos
        ? { ...prev.estadio, ...calculateSuggestedTicketPrices(reputation) }
        : prev.estadio,
    }));
  };

  const hasSlotLayout = form.estadio.layout_version === 2 && form.estadio.slots.length === STADIUM_SLOTS.length;
  const computedCapacity = hasSlotLayout
    ? calculateInstalledSeats(form.estadio.slots.map((s) => s.level))
    : {
        geral: form.estadio.geral,
        arquibancada: form.estadio.arquibancada,
        cadeira: form.estadio.cadeira,
        camarote: form.estadio.camarote,
        capacidade: form.estadio.capacidade,
      };
  const workSlotSet = new Set(form.estadio.activeWorkSlots);
  const maxTicketDisplay = toDisplayMoney(STADIUM_MAX_PRICE_EUR, currency);
  const wearPercent = Math.round(form.estadio.gramado.desgaste * 100);

  return (
    <div className="space-y-6 pb-12">
      {/* Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-panel-slate border border-slate-800/90 rounded-xl p-4">
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-lg border border-white/15 flex items-center justify-center font-bold text-sm shrink-0"
            style={{ backgroundColor: form.corPrimaria, color: form.corSecundaria }}
          >
            {form.nome.slice(0, 3).toUpperCase()}
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-100">{form.nome}</h2>
            <p className="text-xs text-slate-400">
              {form.estado ? `${form.estado} · ` : ''}
              {form.country_id.toUpperCase()} · Saldo atual:{' '}
              <span className="font-mono-num text-emerald-400 font-medium">
                {formatMoney(form.dinheiro, currency)}
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isDirty && (
            <button
              onClick={() => setForm(club)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Descartar
            </button>
          )}
          <button
            onClick={handleSave}
            disabled={!isDirty || saving}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-800 disabled:text-slate-500 text-white transition cursor-pointer disabled:cursor-not-allowed"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Salvando...' : 'Salvar Clube'}
          </button>
        </div>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Caixa & Atalhos */}
        <section className="rounded-xl bg-panel-slate border border-slate-800/90 p-5 space-y-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
            <Coins className="w-4 h-4 text-emerald-400" />
            Caixa do Clube
          </div>

          <div>
            <label className="block">
              <span className="block text-xs text-slate-400 mb-1.5">
                Dinheiro em caixa ({currency === 'BRL' ? 'R$ — taxa 6x sobre € interno' : '€ — moeda interna do save'})
              </span>
              <MoneyInput
                euroValue={form.dinheiro}
                currency={currency}
                step={currency === 'BRL' ? 60000 : 10000}
                onChangeEuro={(euro) => setForm((prev) => ({ ...prev, dinheiro: euro }))}
                className="w-full px-3.5 py-2.5 rounded-lg bg-pitch-night border border-slate-700/80 text-lg font-mono-num text-emerald-300"
              />
            </label>
            <div className="flex flex-wrap gap-2 mt-3">
              {MONEY_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      dinheiro: prev.dinheiro + toEuroMoney(p.delta, currency),
                    }))
                  }
                  className="px-2.5 py-1 rounded-md text-xs font-mono-num font-medium bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/25 transition cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
              {form.financeiro.emprestimo_valor > 0 && (
                <button
                  type="button"
                  onClick={() => setFin('emprestimo_valor', 0)}
                  className="px-2.5 py-1 rounded-md text-xs font-medium bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/25 transition cursor-pointer"
                >
                  Zerar Empréstimo
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-800/80">
            <label className="block">
              <span className="block text-xs text-slate-400 mb-1">Reputação (0–100)</span>
              <NumberInput
                step="0.1"
                min={0}
                max={100}
                decimals={2}
                value={form.reputacao}
                onChange={handleReputationChange}
                className="w-full px-3 py-2 rounded-lg bg-pitch-night border border-slate-700/80 text-sm font-mono-num"
              />
            </label>
            <label className="block">
              <span className="block text-xs text-slate-400 mb-1">Elo do Clube (0–1000)</span>
              <NumberInput
                step="1"
                min={0}
                max={1000}
                decimals={0}
                value={form.elo}
                onChange={(n) => setForm((prev) => ({ ...prev, elo: n }))}
                className="w-full px-3 py-2 rounded-lg bg-pitch-night border border-slate-700/80 text-sm font-mono-num"
              />
            </label>
            <label className="block">
              <span className="block text-xs text-slate-400 mb-1">Confiança Técnico (%)</span>
              <NumberInput
                step="1"
                min={0}
                max={100}
                decimals={0}
                value={form.coach_confidence}
                onChange={(n) => setForm((prev) => ({ ...prev, coach_confidence: n }))}
                className="w-full px-3 py-2 rounded-lg bg-pitch-night border border-slate-700/80 text-sm font-mono-num"
              />
            </label>
          </div>

          <label className="block">
            <span className="block text-xs text-slate-400 mb-1">Estratégia de Investimento</span>
            <select
              value={form.financeiro.investimento_estrategia}
              onChange={(e) => setFin('investimento_estrategia', e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-pitch-night border border-slate-700/80 text-sm"
            >
              {INVESTMENT_STRATEGIES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </label>
        </section>

        {/* Academia / Base */}
        <section className="rounded-xl bg-panel-slate border border-slate-800/90 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
              <GraduationCap className="w-4 h-4 text-amber-400" />
              Academia / Base (Níveis 1–5)
            </div>
            <button
              type="button"
              onClick={() =>
                setForm((prev) => ({
                  ...prev,
                  academia: {
                    xp_estrutura: ACADEMY_LEVEL_XP[4],
                    xp_olheiros: ACADEMY_LEVEL_XP[4],
                    xp_peneiras: ACADEMY_LEVEL_XP[4],
                  },
                }))
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 transition cursor-pointer"
            >
              <Sparkles className="w-3 h-3" />
              Máx (Nv. 5)
            </button>
          </div>

          <div className="space-y-3">
            {ACADEMY_AREAS.map((area) => {
              const xp = form.academia[area.key];
              const level = academyLevelFromXp(xp);
              return (
                <div
                  key={area.key}
                  className="p-3 rounded-lg bg-pitch-night/70 border border-slate-800/90 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-200">{area.label}</span>
                        <span className="px-1.5 py-0.5 rounded text-[11px] font-mono-num font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/25">
                          Nv. {level}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500">{area.hint}</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-slate-400">XP</span>
                      <NumberInput
                        integer
                        min={0}
                        max={100000}
                        value={xp}
                        aria-label={`XP de ${area.label}`}
                        onChange={(n) => setAcademy(area.key, n)}
                        className="w-20 px-2 py-1 rounded bg-pitch-night border border-slate-700/80 text-xs font-mono-num text-right"
                      />
                    </div>
                  </div>
                  <div className="flex gap-1">
                    {ACADEMY_LEVEL_XP.map((reqXp, idx) => {
                      const lv = idx + 1;
                      const active = level === lv;
                      return (
                        <button
                          key={lv}
                          type="button"
                          onClick={() => setAcademy(area.key, reqXp)}
                          className={`flex-1 py-1 rounded text-[11px] font-mono-num transition cursor-pointer ${
                            active
                              ? 'bg-emerald-700 text-white font-semibold'
                              : 'bg-slate-800/80 hover:bg-slate-700/80 text-slate-400 hover:text-slate-200'
                          }`}
                          title={`Definir ${area.label} para Nível ${lv} (${reqXp} XP)`}
                        >
                          Nv.{lv}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Estádio: Nome, Setores (v2), Ingressos & Gramado */}
        <section className="lg:col-span-2 rounded-xl bg-panel-slate border border-slate-800/90 p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
              <Building2 className="w-4 h-4 text-sky-400" />
              Estádio & Gramado
            </div>
            <div className="text-xs text-slate-400 font-mono-num">
              Capacidade:{' '}
              <span className="text-sky-300 font-semibold">
                {computedCapacity.capacidade.toLocaleString('pt-BR')}
              </span>
              <span className="text-slate-500 ml-2">
                (Geral {computedCapacity.geral.toLocaleString('pt-BR')} · Arq.{' '}
                {computedCapacity.arquibancada.toLocaleString('pt-BR')} · Cad.{' '}
                {computedCapacity.cadeira.toLocaleString('pt-BR')} · Cam.{' '}
                {computedCapacity.camarote.toLocaleString('pt-BR')})
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="block text-xs text-slate-400 mb-1">Nome do Estádio</span>
              <input
                type="text"
                value={form.estadio.nome}
                onChange={(e) => setEst('nome', e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-pitch-night border border-slate-700/80 text-sm"
              />
            </label>
            {hasSlotLayout ? (
              <div className="block">
                <span className="block text-xs text-slate-400 mb-1">
                  Capacidade Total (calculada pelos 10 setores)
                </span>
                <div className="w-full px-3 py-2 rounded-lg bg-pitch-night/50 border border-slate-800 text-sm font-mono-num text-sky-300">
                  {computedCapacity.capacidade.toLocaleString('pt-BR')} lugares
                </div>
              </div>
            ) : (
              <label className="block">
                <span className="block text-xs text-slate-400 mb-1">Capacidade Total</span>
                <NumberInput
                  integer
                  min={0}
                  max={500000}
                  value={form.estadio.capacidade}
                  onChange={(n) => setEst('capacidade', n)}
                  className="w-full px-3 py-2 rounded-lg bg-pitch-night border border-slate-700/80 text-sm font-mono-num"
                />
              </label>
            )}
          </div>

          {/* Setores do Estádio (layout_version 2) */}
          {hasSlotLayout && (
            <div className="pt-3 border-t border-slate-800/80 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-300">Setores do Estádio (Nível 0–5)</span>
                <div className="flex flex-wrap gap-1.5">
                  {STADIUM_LEVEL_TOTALS.map((totalCap, lv) => (
                    <button
                      key={lv}
                      type="button"
                      onClick={() => setAllSlotLevels(lv)}
                      className="px-2 py-1 rounded text-[11px] font-mono-num bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 border border-sky-500/25 transition cursor-pointer"
                      title={`Definir todos os 10 setores para Nível ${lv} (${totalCap.toLocaleString('pt-BR')} lugares)`}
                    >
                      Todos Nv.{lv} ({totalCap >= 1000 ? `${totalCap / 1000}k` : totalCap})
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                {form.estadio.slots.map((slot, idx) => {
                  const def = STADIUM_SLOTS[idx];
                  const seats = calculateSlotSeats(idx, slot.level);
                  const sectorTotal = seats.geral + seats.arquibancada + seats.cadeira + seats.camarote;
                  const underWork = workSlotSet.has(idx);
                  return (
                    <label
                      key={slot.id}
                      className="block p-2.5 rounded-lg bg-pitch-night/70 border border-slate-800/90 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-medium text-slate-300 truncate" title={def?.label ?? slot.id}>
                          {def?.label ?? slot.id}
                        </span>
                        {underWork && (
                          <span className="px-1 py-0.5 rounded text-[10px] bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0">
                            Obra
                          </span>
                        )}
                      </div>
                      <select
                        value={slot.level}
                        aria-label={`Nível do setor ${def?.label ?? slot.id}`}
                        onChange={(e) => setSlotLevel(idx, Number(e.target.value))}
                        className="w-full px-2 py-1 rounded bg-pitch-night border border-slate-700/80 text-xs font-mono-num text-slate-100"
                      >
                        {[0, 1, 2, 3, 4, 5].map((lv) => {
                          const s = calculateSlotSeats(idx, lv);
                          const t = s.geral + s.arquibancada + s.cadeira + s.camarote;
                          return (
                            <option key={lv} value={lv}>
                              Nv. {lv} ({t.toLocaleString('pt-BR')})
                            </option>
                          );
                        })}
                      </select>
                      <div className="text-[10px] font-mono-num text-slate-500">
                        +{sectorTotal.toLocaleString('pt-BR')} lugares
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* Ingressos + Gramado lado a lado */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-3 border-t border-slate-800/80">
            {/* Preços de Ingressos */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-300">
                  Preços de Ingressos ({currency} · máx. {formatMoney(STADIUM_MAX_PRICE_EUR, currency)})
                </span>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.estadio.usar_sugeridos}
                    onChange={(e) => handleToggleSuggestedPrices(e.target.checked)}
                    className="w-3.5 h-3.5 accent-emerald-500"
                  />
                  Usar sugeridos
                </label>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {(
                  [
                    ['preco_geral', 'Geral'],
                    ['preco_arquibancada', 'Arquibancada'],
                    ['preco_cadeira', 'Cadeira'],
                    ['preco_camarote', 'Camarote'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="block">
                    <span className="block text-[11px] text-slate-400 mb-1">{label}</span>
                    <MoneyInput
                      min={0}
                      max={maxTicketDisplay}
                      euroValue={form.estadio[key]}
                      currency={currency}
                      onChangeEuro={(euro) => handleTicketPriceChange(key, euro)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-pitch-night border border-slate-700/80 text-sm font-mono-num"
                    />
                  </label>
                ))}
              </div>
            </div>

            {/* Gramado */}
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
                <Sprout className="w-3.5 h-3.5 text-emerald-400" />
                Gramado
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block">
                  <span className="block text-[11px] text-slate-400 mb-1">Nível (1–4)</span>
                  <select
                    value={form.estadio.gramado.nivel}
                    onChange={(e) => setPitch('nivel', Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-pitch-night border border-slate-700/80 text-sm"
                  >
                    {PITCH_LEVELS.map((p) => (
                      <option key={p.level} value={p.level}>
                        {p.level} — {p.label}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="block">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[11px] text-slate-400">Desgaste ({wearPercent}%)</span>
                    {wearPercent > 0 && (
                      <button
                        type="button"
                        onClick={() => setPitch('desgaste', 0)}
                        className="text-[10px] text-emerald-400 hover:text-emerald-300 cursor-pointer"
                      >
                        Zerar
                      </button>
                    )}
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={wearPercent}
                    aria-label="Desgaste do gramado"
                    onChange={(e) => setPitch('desgaste', Number(e.target.value) / 100)}
                    className="w-full accent-emerald-500 cursor-pointer mt-1.5"
                  />
                </div>

                <label className="block">
                  <span className="block text-[11px] text-slate-400 mb-1">
                    Padrão {form.estadio.gramado.nivel < 4 ? '(só Nv. 4)' : ''}
                  </span>
                  <select
                    disabled={form.estadio.gramado.nivel < 4}
                    value={form.estadio.gramado.padrao ?? ''}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw !== '') setPitch('padrao', Number(raw));
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-pitch-night border border-slate-700/80 text-sm disabled:opacity-50"
                  >
                    <option value="">Padrão do clube</option>
                    {PITCH_PATTERNS.map((pat) => (
                      <option key={pat.id} value={pat.id}>
                        {pat.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
          </div>
        </section>

        {/* Balanço Financeiro da Temporada */}
        <section className="lg:col-span-2 rounded-xl bg-panel-slate border border-slate-800/90 p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
            <TrendingUp className="w-4 h-4 text-amber-400" />
            Balanço Financeiro da Temporada
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {(
              [
                ['ingressos', 'Ingressos', 'text-emerald-300'],
                ['patrocinio', 'Patrocínio', 'text-emerald-300'],
                ['cotas_tv', 'Cotas de TV', 'text-emerald-300'],
                ['premios', 'Prêmios', 'text-emerald-300'],
                ['vendas_jogadores', 'Vendas Jogadores', 'text-emerald-300'],
                ['salarios_pagos', 'Salários Pagos', 'text-rose-300'],
                ['compras_jogadores', 'Compras Jogadores', 'text-rose-300'],
                ['estadio_custos', 'Custos Estádio', 'text-rose-300'],
                ['emprestimo_valor', 'Empréstimo Ativo', 'text-amber-300'],
                ['juros_pagos', 'Juros Pagos', 'text-rose-300'],
              ] as const
            ).map(([key, label, colorClass]) => (
              <label key={key} className="block">
                <span className="block text-xs text-slate-400 mb-1">{label}</span>
                <MoneyInput
                  euroValue={form.financeiro[key]}
                  currency={currency}
                  onChangeEuro={(euro) => setFin(key, euro)}
                  className={`w-full px-3 py-2 rounded-lg bg-pitch-night border border-slate-700/80 text-sm font-mono-num ${colorClass}`}
                />
              </label>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
