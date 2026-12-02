import { POSITION_MAP, normalizePosition } from '../core/constants';

/** Badge colors by position group (GK / DEF / MID / FWD). */
export function posBadgeClass(code: string): string {
  const grp = POSITION_MAP[normalizePosition(code)]?.group;
  if (grp === 'GK') return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
  if (grp === 'DEF') return 'bg-sky-500/15 text-sky-300 border-sky-500/30';
  if (grp === 'MID') return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
  return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
}

/** Text color for a 1–99 rating. */
export function ratingColor(val: number): string {
  if (val >= 85) return 'text-amber-300';
  if (val >= 75) return 'text-emerald-400';
  if (val >= 65) return 'text-sky-300';
  return 'text-slate-300';
}

/** Text color + weight for a 1–99 rating shown in tables. */
export function ratingBadgeClass(val: number): string {
  if (val >= 85) return 'text-amber-300 font-bold';
  if (val >= 75) return 'text-emerald-400 font-semibold';
  if (val >= 65) return 'text-sky-300 font-medium';
  return 'text-slate-300';
}

export const inputClass =
  'w-full px-3 py-2 rounded-lg bg-pitch-night border border-slate-700/80 text-sm';
