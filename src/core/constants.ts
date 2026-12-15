export const POSITIONS: Array<{ code: string; label: string; group: 'GK' | 'DEF' | 'MID' | 'FWD' }> = [
  { code: 'G', label: 'Goleiro', group: 'GK' },
  { code: 'Z', label: 'Zagueiro', group: 'DEF' },
  { code: 'L', label: 'Lateral', group: 'DEF' },
  { code: 'V', label: 'Volante', group: 'MID' },
  { code: 'M', label: 'Meia', group: 'MID' },
  { code: 'P', label: 'Ponta', group: 'FWD' },
  { code: 'CA', label: 'Centroavante', group: 'FWD' },
];

export const POSITION_MAP: Record<string, (typeof POSITIONS)[number]> = Object.fromEntries(
  POSITIONS.map((p) => [p.code, p])
);

const POSITION_CODES = new Set(POSITIONS.map((p) => p.code));

/** Exact port of `PlayerData.NormalizePosition`. Maps sided (`LE`/`LD`/`PE`/`PD`) and legacy codes to base codes. */
export function normalizePosition(pos: string | undefined): string {
  if (!pos || !pos.trim()) return 'M';
  const upper = pos.trim().toUpperCase();
  switch (upper) {
    case 'GOL':
    case 'GOLEIRO':
      return 'G';
    case 'ZAG':
      return 'Z';
    case 'LE':
    case 'LD':
      return 'L';
    case 'VOL':
      return 'V';
    case 'MEI':
    case 'ME':
      return 'M';
    case 'PD':
    case 'PE':
      return 'P';
    case 'ATA':
    case 'A':
      return 'CA';
    default:
      return POSITION_CODES.has(upper) ? upper : 'M';
  }
}

/** Only Laterais (`L`) and Pontas (`P`) carry an explicit field side (`lado`) in GoFoot 0.5+. */
export function isFlankPosition(pos: string | undefined): boolean {
  const base = normalizePosition(pos);
  return base === 'L' || base === 'P';
}

/** Exact port of `PlayerData.GetSide(raw, side, foot)`. Returns `''` for non-flank positions. */
export function resolvePlayerSide(
  rawPos: string | undefined,
  lado: string | undefined,
  pe: string | undefined
): '' | 'D' | 'E' {
  const raw = (rawPos ?? '').trim().toUpperCase();
  const base = normalizePosition(raw);
  if (base !== 'L' && base !== 'P') return '';
  if (raw === 'LE' || raw === 'PE') return 'E';
  if (raw === 'LD' || raw === 'PD') return 'D';
  const s = (lado ?? '').trim().toUpperCase();
  if (s === 'E' || s === 'D') return s;
  const f = (pe ?? '').trim().toUpperCase();
  if (base === 'L') return f === 'E' ? 'E' : 'D';
  return f === 'E' ? 'D' : 'E';
}

/** Exact port of `PlayerData.ToSidedPosition`. Returns `LD`/`LE`/`PD`/`PE` for flanks, else base code. */
export function formatSidedPosition(pos: string | undefined, lado?: string): string {
  const base = normalizePosition(pos);
  const s = (lado ?? '').trim().toUpperCase();
  if ((base === 'L' || base === 'P') && (s === 'D' || s === 'E')) {
    return `${base}${s}`;
  }
  return base;
}

export const FEET: Array<{ code: string; label: string }> = [
  { code: 'D', label: 'Direito' },
  { code: 'E', label: 'Esquerdo' },
  { code: 'A', label: 'Ambidestro' },
];

export const SIDES: Array<{ code: string; label: string }> = [
  { code: 'D', label: 'Direita' },
  { code: 'E', label: 'Esquerda' },
];

export const INVESTMENT_STRATEGIES = ['Conservadora', 'Equilibrada', 'Agressiva'] as const;

export const OUTFIELD_ATTR_KEYS = ['ATA', 'TEC', 'DEF', 'FIS', 'MEN'] as const;
export const GOALKEEPER_ATTR_KEYS = ['REF', 'POS', 'AER', 'SAI', 'MEN'] as const;

/** Exact port of `PlayerData.OutfieldAttrs` / `PlayerData.GoalkeeperAttrs` (index order 0..4 used by `custom:` training plans). */
export const TRAINING_OUTFIELD_ATTR_ORDER = ['TEC', 'ATA', 'DEF', 'FIS', 'MEN'] as const;
export const TRAINING_GK_ATTR_ORDER = ['REF', 'POS', 'AER', 'SAI', 'MEN'] as const;
export const TRAINING_CUSTOM_PREFIX = 'custom:';
export const TRAINING_MAX_CUSTOM_ATTRS = 3;

export interface TrainingPreset {
  id: string;
  label: string;
  /** Primary (weight 2) and optional support (weight 1) attribute indices in `PlayerData` order. */
  indices: readonly number[];
}

/** Exact port of `PlayerTrainingService.PresetsByPosition` (GoFoot 0.6.4+). */
export const TRAINING_PRESETS_BY_POSITION: Record<string, readonly TrainingPreset[]> = {
  G: [
    { id: 'g_wall', label: 'Paredão', indices: [0] },
    { id: 'g_area', label: 'Dono da área', indices: [2, 3] },
    { id: 'g_sweeper', label: 'Goleiro-líbero', indices: [3, 4] },
  ],
  Z: [
    { id: 'z_sheriff', label: 'Xerife', indices: [2] },
    { id: 'z_technical', label: 'Zagueiro técnico', indices: [0, 2] },
    { id: 'z_leader', label: 'Líder da defesa', indices: [4, 2] },
  ],
  L: [
    { id: 'l_attacking', label: 'Lateral ofensivo', indices: [0, 1] },
    { id: 'l_marker', label: 'Lateral marcador', indices: [2, 3] },
    { id: 'l_engine', label: 'Motorzinho', indices: [3] },
  ],
  V: [
    { id: 'v_guard', label: 'Cão de guarda', indices: [2] },
    { id: 'v_builder', label: 'Volante construtor', indices: [0, 4] },
    { id: 'v_runner', label: 'Volante de chegada', indices: [3, 1] },
  ],
  M: [
    { id: 'm_maestro', label: 'Maestro', indices: [0] },
    { id: 'm_attacking', label: 'Meia-atacante', indices: [1, 0] },
    { id: 'm_worker', label: 'Carregador de piano', indices: [3, 0] },
  ],
  P: [
    { id: 'p_dribbler', label: 'Driblador', indices: [0] },
    { id: 'p_scorer', label: 'Ponta artilheiro', indices: [1, 3] },
    { id: 'p_sprinter', label: 'Velocista', indices: [3, 1] },
  ],
  CA: [
    { id: 'ca_killer', label: 'Matador', indices: [1] },
    { id: 'ca_technical', label: 'Atacante técnico', indices: [0, 1] },
    { id: 'ca_pivot', label: 'Pivô', indices: [3, 0] },
  ],
};

export const ALL_TRAINING_PRESET_IDS = new Set<string>(
  Object.values(TRAINING_PRESETS_BY_POSITION).flatMap((list) => list.map((p) => p.id))
);

export function getTrainingAttrOrder(pos: string | undefined): readonly string[] {
  return normalizePosition(pos) === 'G' ? TRAINING_GK_ATTR_ORDER : TRAINING_OUTFIELD_ATTR_ORDER;
}

export function getTrainingPresets(pos: string | undefined): readonly TrainingPreset[] {
  return TRAINING_PRESETS_BY_POSITION[normalizePosition(pos)] ?? [];
}

export function isCustomTrainingPlan(plan: string | undefined): boolean {
  return typeof plan === 'string' && plan.startsWith(TRAINING_CUSTOM_PREFIX);
}

/** Exact port of `PlayerTrainingService.Focus` custom parser. Returns sorted unique indices (1..3 values in 0..4) or null. */
export function parseCustomTrainingIndices(plan: string | undefined): number[] | null {
  if (!plan || !isCustomTrainingPlan(plan)) return null;
  const body = plan.slice(TRAINING_CUSTOM_PREFIX.length);
  const parts = body.split(',').filter((part) => part.length > 0);
  if (parts.length < 1 || parts.length > TRAINING_MAX_CUSTOM_ATTRS) return null;
  const seen = new Set<number>();
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const idx = Number(part);
    if (!Number.isInteger(idx) || idx < 0 || idx >= 5 || seen.has(idx)) return null;
    seen.add(idx);
  }
  return Array.from(seen).sort((a, b) => a - b);
}

/** Exact port of `PlayerTrainingService.Custom`. */
export function formatCustomTrainingPlan(indices: readonly number[]): string {
  const unique = Array.from(new Set(indices.filter((i) => Number.isInteger(i) && i >= 0 && i < 5)))
    .sort((a, b) => a - b)
    .slice(0, TRAINING_MAX_CUSTOM_ATTRS);
  return unique.length > 0 ? `${TRAINING_CUSTOM_PREFIX}${unique.join(',')}` : '';
}

/** Exact port of `PlayerTrainingService.Focus(position, plan) != null` (with `""` meaning automatic). */
export function isValidTrainingPlan(pos: string | undefined, plan: string): boolean {
  if (plan === '') return true;
  if (isCustomTrainingPlan(plan)) {
    return parseCustomTrainingIndices(plan) !== null;
  }
  return getTrainingPresets(pos).some((p) => p.id === plan);
}

export function formatTrainingPresetLabel(pos: string | undefined, preset: TrainingPreset): string {
  const attrs = getTrainingAttrOrder(pos);
  const focus = preset.indices.map((i) => attrs[i]).join(' + ');
  return `${preset.label} (${focus})`;
}

export function formatTrainingPlanLabel(pos: string | undefined, plan: string): string {
  if (!plan) return 'Automático';
  const attrs = getTrainingAttrOrder(pos);
  if (isCustomTrainingPlan(plan)) {
    const indices = parseCustomTrainingIndices(plan);
    if (!indices) return 'Automático';
    return `Personalizado (${indices.map((i) => attrs[i]).join(' + ')})`;
  }
  const preset = getTrainingPresets(pos).find((p) => p.id === plan);
  return preset ? formatTrainingPresetLabel(pos, preset) : 'Automático';
}

/** Exact port of `PlayerValueService.PositionWeights` (outfield order: TEC, ATA, DEF, FIS, MEN; GK: REF, POS, AER, SAI, MEN). */
const POSITION_OVERALL_WEIGHTS: Record<string, ReadonlyArray<readonly [string, number]>> = {
  G: [['REF', 0.2], ['POS', 0.2], ['AER', 0.2], ['SAI', 0.2], ['MEN', 0.2]],
  Z: [['TEC', 0.15], ['ATA', 0.05], ['DEF', 0.4], ['FIS', 0.25], ['MEN', 0.15]],
  L: [['TEC', 0.25], ['ATA', 0.05], ['DEF', 0.35], ['FIS', 0.2], ['MEN', 0.15]],
  V: [['TEC', 0.25], ['ATA', 0.05], ['DEF', 0.35], ['FIS', 0.2], ['MEN', 0.15]],
  M: [['TEC', 0.35], ['ATA', 0.3], ['DEF', 0.05], ['FIS', 0.1], ['MEN', 0.2]],
  P: [['TEC', 0.25], ['ATA', 0.4], ['DEF', 0.05], ['FIS', 0.15], ['MEN', 0.15]],
  CA: [['TEC', 0.2], ['ATA', 0.4], ['DEF', 0.05], ['FIS', 0.2], ['MEN', 0.15]],
};

export function calculatePlayerOverall(
  posicao: string,
  attrs: Record<string, number>
): number {
  const weights = POSITION_OVERALL_WEIGHTS[normalizePosition(posicao)] ?? POSITION_OVERALL_WEIGHTS.M;
  let sum = 0;
  for (const [k, w] of weights) {
    sum += w * (attrs[k] ?? 50);
  }
  return Math.min(99, Math.max(1, Math.round(sum)));
}

export const TRAITS: Array<{ id: string; label: string }> = [
  { id: 'Ant', label: 'Antecipação' },
  { id: 'Arm', label: 'Armação' },
  { id: 'Cab', label: 'Cabeceio' },
  { id: 'ChL', label: 'Chute de Longe' },
  { id: 'Col', label: 'Colocação' },
  { id: 'Cru', label: 'Cruzamento' },
  { id: 'DPe', label: 'Defesa de Pênalti' },
  { id: 'Des', label: 'Desarme' },
  { id: 'Dri', label: 'Drible' },
  { id: 'Fal', label: 'Faltas' },
  { id: 'Fin', label: 'Finalização' },
  { id: 'JAg', label: 'Jogo Aéreo (Goleiro)' },
  { id: 'Lid', label: 'Liderança' },
  { id: 'Mar', label: 'Marcação' },
  { id: 'Mov', label: 'Movimentação' },
  { id: 'Pas', label: 'Passe' },
  { id: 'Pen', label: 'Pênaltis' },
  { id: 'Piv', label: 'Pivô' },
  { id: 'Pre', label: 'Pressão' },
  { id: 'Ref', label: 'Reflexo' },
  { id: 'Rep', label: 'Reposição' },
  { id: 'Res', label: 'Resistência' },
  { id: 'SGo', label: 'Saída do Gol' },
  { id: 'Vel', label: 'Velocidade' },
];

export const TRAIT_MAP: Record<string, string> = Object.fromEntries(
  TRAITS.map((t) => [t.id, t.label])
);

export type DisplayCurrency = 'BRL' | 'EUR';

export const REAL_EXCHANGE_RATE = 6;

export function toDisplayMoney(euroValue: number, currency: DisplayCurrency): number {
  return currency === 'BRL' ? Math.round(euroValue * REAL_EXCHANGE_RATE) : Math.round(euroValue);
}

export function toEuroMoney(displayValue: number, currency: DisplayCurrency): number {
  return currency === 'BRL' ? Math.round(displayValue / REAL_EXCHANGE_RATE) : Math.round(displayValue);
}

export function formatMoney(euroValue: number, currency: DisplayCurrency = 'BRL'): string {
  const converted = toDisplayMoney(euroValue, currency);
  const symbol = currency === 'BRL' ? 'R$' : '€';
  const sign = converted < 0 ? '-' : '';
  const abs = Math.abs(converted);
  return `${sign}${symbol} ${abs.toLocaleString('pt-BR')}`;
}
