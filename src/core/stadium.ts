/**
 * Pure TypeScript port of GoFoot's StadiumCatalog, StadiumSeats, PitchService, and AcademyService rules.
 * Kept node-free so both backend (saveRepository/validation) and frontend (ClubFinancesTab) share identical math.
 */

export interface StadiumSlotDef {
  id: string;
  label: string;
  weight: number;
}

export const STADIUM_SLOTS: readonly StadiumSlotDef[] = [
  { id: 'nw', label: 'Curva noroeste', weight: 5 },
  { id: 'n1', label: 'Lateral norte 1', weight: 15 },
  { id: 'n2', label: 'Lateral norte 2', weight: 15 },
  { id: 'ne', label: 'Curva nordeste', weight: 5 },
  { id: 'e', label: 'Fundo leste', weight: 10 },
  { id: 'se', label: 'Curva sudeste', weight: 5 },
  { id: 's2', label: 'Lateral sul 2', weight: 15 },
  { id: 's1', label: 'Lateral sul 1', weight: 15 },
  { id: 'sw', label: 'Curva sudoeste', weight: 5 },
  { id: 'w', label: 'Fundo oeste', weight: 10 },
] as const;

export const STADIUM_SLOT_IDS: readonly string[] = STADIUM_SLOTS.map((s) => s.id);

export const STADIUM_GROUND = {
  geral: 1600,
  arquibancada: 0,
  cadeira: 0,
  camarote: 0,
} as const;

export const STADIUM_LEVEL_TOTALS: readonly number[] = [1600, 5000, 15000, 30000, 60000, 120000] as const;

export const STADIUM_MAX_LEVEL = 5;
export const STADIUM_MAX_PRICE_EUR = 10_000;

/** Reference reputation used by GoFoot 0.6+ (`StadiumSeats.ReferenceReputation`). */
export const STADIUM_SUGGESTED_REFERENCE_REPUTATION = 65;

/** Reference ticket prices (EUR) at `STADIUM_SUGGESTED_REFERENCE_REPUTATION` (`StadiumSeats.Reference`). */
export const STADIUM_SUGGESTED_PRICES = {
  preco_geral: 2,
  preco_arquibancada: 10,
  preco_cadeira: 15,
  preco_camarote: 30,
} as const;

export interface TicketPrices {
  preco_geral: number;
  preco_arquibancada: number;
  preco_cadeira: number;
  preco_camarote: number;
}

/** Matches C# `Math.Round(double)` (banker's rounding / MidpointRounding.ToEven). */
function roundHalfToEven(value: number): number {
  const floor = Math.floor(value);
  const diff = value - floor;
  if (Math.abs(diff - 0.5) < 1e-12) {
    return floor % 2 === 0 ? floor : floor + 1;
  }
  return Math.round(value);
}

/** Exact port of `StadiumSeats.SuggestedPrice(int category, double reputation)` (GoFoot 0.6.0+). */
export function calculateSuggestedTicketPrice(referencePrice: number, reputation: number): number {
  const rep = Number.isFinite(reputation) ? Math.min(100, Math.max(0, reputation)) : STADIUM_SUGGESTED_REFERENCE_REPUTATION;
  const scaled = referencePrice * Math.pow(rep / STADIUM_SUGGESTED_REFERENCE_REPUTATION, 1.6);
  return Math.max(1, roundHalfToEven(scaled));
}

/** Exact port of `StadiumSeats.Suggested(double reputation)` (GoFoot 0.6.0+). */
export function calculateSuggestedTicketPrices(reputation: number): TicketPrices {
  return {
    preco_geral: calculateSuggestedTicketPrice(STADIUM_SUGGESTED_PRICES.preco_geral, reputation),
    preco_arquibancada: calculateSuggestedTicketPrice(STADIUM_SUGGESTED_PRICES.preco_arquibancada, reputation),
    preco_cadeira: calculateSuggestedTicketPrice(STADIUM_SUGGESTED_PRICES.preco_cadeira, reputation),
    preco_camarote: calculateSuggestedTicketPrice(STADIUM_SUGGESTED_PRICES.preco_camarote, reputation),
  };
}

export interface SeatBreakdown {
  geral: number;
  arquibancada: number;
  cadeira: number;
  camarote: number;
}

export interface InstalledCapacity extends SeatBreakdown {
  capacidade: number;
}

/**
 * Exact port of `StadiumCatalog.Seats(int slot, int level)` using integer truncation.
 */
export function calculateSlotSeats(slotIndex: number, level: number): SeatBreakdown {
  if (slotIndex < 0 || slotIndex >= STADIUM_SLOTS.length) {
    return { geral: 0, arquibancada: 0, cadeira: 0, camarote: 0 };
  }
  const clamped = Math.min(STADIUM_MAX_LEVEL, Math.max(0, Math.trunc(level)));
  const num = STADIUM_LEVEL_TOTALS[clamped] - STADIUM_GROUND.geral;
  let before = 0;
  for (let i = 0; i < slotIndex; i++) {
    before += STADIUM_SLOTS[i].weight;
  }
  const weight = STADIUM_SLOTS[slotIndex].weight;
  const total = Math.trunc((num * weight) / 100);
  const share = (t: number) => Math.trunc((t * (before + weight)) / 100) - Math.trunc((t * before) / 100);
  const cadeira = share(Math.trunc((num * 20) / 100));
  const camarote = share(Math.trunc((num * 5) / 100));
  return {
    geral: 0,
    arquibancada: total - cadeira - camarote,
    cadeira,
    camarote,
  };
}

/**
 * Exact port of `StadiumService.Installed` for `layout_version == 2`.
 */
export function calculateInstalledSeats(slotLevels: readonly number[]): InstalledCapacity {
  let geral: number = STADIUM_GROUND.geral;
  let arquibancada: number = STADIUM_GROUND.arquibancada;
  let cadeira: number = STADIUM_GROUND.cadeira;
  let camarote: number = STADIUM_GROUND.camarote;

  for (let i = 0; i < STADIUM_SLOTS.length; i++) {
    const seats = calculateSlotSeats(i, slotLevels[i] ?? 0);
    geral += seats.geral;
    arquibancada += seats.arquibancada;
    cadeira += seats.cadeira;
    camarote += seats.camarote;
  }

  return {
    geral,
    arquibancada,
    cadeira,
    camarote,
    capacidade: geral + arquibancada + cadeira + camarote,
  };
}

export const PITCH_LEVELS: ReadonlyArray<{ level: number; label: string }> = [
  { level: 1, label: 'Ruim' },
  { level: 2, label: 'OK' },
  { level: 3, label: 'Bom' },
  { level: 4, label: 'Excelente' },
];

export const PITCH_PATTERNS: ReadonlyArray<{ id: number; label: string }> = [
  { id: 0, label: 'Liso' },
  { id: 1, label: 'Listras verticais' },
  { id: 2, label: 'Faixas horizontais' },
  { id: 3, label: 'Xadrez' },
  { id: 4, label: 'Círculos' },
  { id: 5, label: 'Diagonal' },
];

/** Exact port of `PitchService.InitialLevel`. */
export function initialPitchLevel(reputation: number): number {
  const rounded = Math.round(reputation);
  if (rounded >= 70) return 4;
  if (rounded >= 60) return 3;
  if (rounded >= 45) return 2;
  return 1;
}

/** Exact port of `PitchService.Recovery` daily exponential decay rates by pitch level (1–4). */
export const PITCH_RECOVERY_RATES: readonly number[] = [0, 0.015, 0.02, 0.025, 0.03] as const;

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseIsoDateUtcMs(dateStr: string | undefined): number | null {
  if (!dateStr) return null;
  const m = ISO_DATE_RE.exec(dateStr.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const ms = Date.UTC(year, month - 1, day);
  const d = new Date(ms);
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return null;
  }
  return ms;
}

/**
 * Exact port of `PitchService.Wear`: decays stored `desgaste` from `desgaste_data` to `gameDate`.
 */
export function calculateEffectivePitchWear(
  rawWear: number,
  level: number,
  desgasteDate?: string,
  gameDate?: string
): number {
  if (!Number.isFinite(rawWear) || rawWear <= 0) return 0;
  const clampedLevel = Math.min(4, Math.max(1, Math.trunc(level)));
  const fromMs = parseIsoDateUtcMs(desgasteDate);
  const toMs = parseIsoDateUtcMs(gameDate);
  const days = fromMs !== null && toMs !== null ? Math.max(0, Math.round((toMs - fromMs) / 86_400_000)) : 0;
  const decayed = rawWear * Math.exp(-PITCH_RECOVERY_RATES[clampedLevel] * days);
  return Math.min(1, Math.max(0, decayed));
}

export const ACADEMY_LEVEL_XP: readonly number[] = [0, 100, 280, 560, 950] as const;

export const ACADEMY_AREAS: ReadonlyArray<{
  key: 'xp_estrutura' | 'xp_olheiros' | 'xp_peneiras';
  label: string;
  hint: string;
}> = [
  { key: 'xp_estrutura', label: 'Estrutura', hint: 'Velocidade de evolução na base (até +35%)' },
  { key: 'xp_olheiros', label: 'Olheiros', hint: 'Qualidade, alcance dos relatórios e limite de pré-contratos' },
  { key: 'xp_peneiras', label: 'Peneiras', hint: 'Chance de rolagem extra de talento (até 100%)' },
];

/** Exact port of `AcademyService.LevelFromXp`. */
export function academyLevelFromXp(xp: number): number {
  let level = 1;
  while (level < ACADEMY_LEVEL_XP.length && xp >= ACADEMY_LEVEL_XP[level]) {
    level++;
  }
  return level;
}
