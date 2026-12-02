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

/** Only Laterais (`L`) and Pontas (`P`) carry an explicit field side (`lado`) in GoFoot 0.5.0. */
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
