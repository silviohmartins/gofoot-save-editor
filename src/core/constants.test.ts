import { describe, expect, it } from 'vitest';
import {
  calculatePlayerOverall,
  formatCustomTrainingPlan,
  formatMoney,
  formatSidedPosition,
  formatTrainingPlanLabel,
  getTrainingPresets,
  isFlankPosition,
  isValidTrainingPlan,
  normalizePosition,
  parseCustomTrainingIndices,
  resolvePlayerSide,
  toDisplayMoney,
  toEuroMoney,
} from './constants';

describe('currency conversion (1 EUR = 6 BRL)', () => {
  it('converts EUR to display currency', () => {
    expect(toDisplayMoney(1000, 'BRL')).toBe(6000);
    expect(toDisplayMoney(1000, 'EUR')).toBe(1000);
  });

  it('converts display currency back to EUR (rounded)', () => {
    expect(toEuroMoney(6000, 'BRL')).toBe(1000);
    expect(toEuroMoney(1_000_000, 'BRL')).toBe(166_667);
    expect(toEuroMoney(1234.6, 'EUR')).toBe(1235);
  });

  it('round-trips EUR values exactly through BRL', () => {
    for (const eur of [0, 1, 999, 166_667, 25_000_000]) {
      expect(toEuroMoney(toDisplayMoney(eur, 'BRL'), 'BRL')).toBe(eur);
    }
  });

  it('formats with symbol and sign', () => {
    expect(formatMoney(1000, 'BRL')).toBe('R$ 6.000');
    expect(formatMoney(-1000, 'EUR')).toBe('-€ 1.000');
  });
});

describe('GoFoot 0.5.0 position and side helpers (PlayerData parity)', () => {
  it('normalizes sided and legacy position codes', () => {
    expect(normalizePosition('LE')).toBe('L');
    expect(normalizePosition('LD')).toBe('L');
    expect(normalizePosition('PE')).toBe('P');
    expect(normalizePosition('PD')).toBe('P');
    expect(normalizePosition('GOL')).toBe('G');
    expect(normalizePosition('ATA')).toBe('CA');
    expect(normalizePosition('unknown')).toBe('M');
  });

  it('resolves side only for flanks (L/P) and formats sided badges', () => {
    expect(isFlankPosition('LE')).toBe(true);
    expect(isFlankPosition('P')).toBe(true);
    expect(isFlankPosition('Z')).toBe(false);

    expect(resolvePlayerSide('LE', undefined, 'D')).toBe('E');
    expect(resolvePlayerSide('PD', undefined, 'E')).toBe('D');
    expect(resolvePlayerSide('L', undefined, 'E')).toBe('E');
    expect(resolvePlayerSide('P', undefined, 'E')).toBe('D');
    expect(resolvePlayerSide('Z', 'D', 'D')).toBe('');

    expect(formatSidedPosition('L', 'E')).toBe('LE');
    expect(formatSidedPosition('P', 'D')).toBe('PD');
    expect(formatSidedPosition('CA', 'D')).toBe('CA');
  });

  it('computes overall using normalized weights for sided positions', () => {
    const attrs = { TEC: 70, ATA: 60, DEF: 80, FIS: 75, MEN: 70 };
    expect(calculatePlayerOverall('LE', attrs)).toBe(calculatePlayerOverall('L', attrs));
    expect(calculatePlayerOverall('PD', attrs)).toBe(calculatePlayerOverall('P', attrs));
  });
});

describe('GoFoot 0.6.4 training plan helpers (PlayerTrainingService parity)', () => {
  it('exposes 3 presets per position and validates position compatibility', () => {
    for (const pos of ['G', 'Z', 'L', 'V', 'M', 'P', 'CA']) {
      expect(getTrainingPresets(pos)).toHaveLength(3);
    }
    expect(isValidTrainingPlan('M', '')).toBe(true);
    expect(isValidTrainingPlan('M', 'm_maestro')).toBe(true);
    expect(isValidTrainingPlan('CA', 'm_maestro')).toBe(false);
    expect(isValidTrainingPlan('LE', 'l_attacking')).toBe(true);
    expect(isValidTrainingPlan('G', 'g_wall')).toBe(true);
    expect(isValidTrainingPlan('G', 'ca_killer')).toBe(false);
  });

  it('parses, formats and validates custom training plans (1..3 unique indices 0..4)', () => {
    expect(parseCustomTrainingIndices('custom:4,0,2')).toEqual([0, 2, 4]);
    expect(parseCustomTrainingIndices('custom:1')).toEqual([1]);
    expect(parseCustomTrainingIndices('custom:')).toBeNull();
    expect(parseCustomTrainingIndices('custom:0,0')).toBeNull();
    expect(parseCustomTrainingIndices('custom:0,1,2,3')).toBeNull();
    expect(parseCustomTrainingIndices('custom:5')).toBeNull();
    expect(parseCustomTrainingIndices('custom:-1')).toBeNull();

    expect(formatCustomTrainingPlan([3, 1, 3])).toBe('custom:1,3');
    expect(formatCustomTrainingPlan([])).toBe('');

    expect(formatTrainingPlanLabel('M', '')).toBe('Automático');
    expect(formatTrainingPlanLabel('M', 'm_attacking')).toBe('Meia-atacante (ATA + TEC)');
    expect(formatTrainingPlanLabel('G', 'custom:0,3')).toBe('Personalizado (REF + SAI)');
    expect(formatTrainingPlanLabel('CA', 'custom:0,1')).toBe('Personalizado (TEC + ATA)');
  });
});
