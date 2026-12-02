import { describe, expect, it } from 'vitest';
import {
  STADIUM_LEVEL_TOTALS,
  STADIUM_SLOTS,
  academyLevelFromXp,
  calculateEffectivePitchWear,
  calculateInstalledSeats,
  calculateSlotSeats,
  initialPitchLevel,
} from './stadium.js';
import { calculatePlayerOverall } from './constants.js';

describe('stadium catalog math (exact GoFoot parity)', () => {
  it('matches real GoFoot save seats for level 3 across all 10 slots', () => {
    expect(calculateSlotSeats(0, 3)).toEqual({ geral: 0, arquibancada: 1065, cadeira: 284, camarote: 71 });
    expect(calculateSlotSeats(1, 3)).toEqual({ geral: 0, arquibancada: 3195, cadeira: 852, camarote: 213 });
    expect(calculateInstalledSeats(new Array(10).fill(3))).toEqual({
      geral: 1600,
      arquibancada: 21300,
      cadeira: 5680,
      camarote: 1420,
      capacidade: 30000,
    });
  });

  it('reproduces exact uniform capacities for levels 0 through 5', () => {
    for (let lv = 0; lv < STADIUM_LEVEL_TOTALS.length; lv++) {
      const installed = calculateInstalledSeats(new Array(STADIUM_SLOTS.length).fill(lv));
      expect(installed.capacidade).toBe(STADIUM_LEVEL_TOTALS[lv]);
    }
  });
});

describe('pitch and academy helpers', () => {
  it('computes initial pitch level from team reputation', () => {
    expect(initialPitchLevel(30)).toBe(1);
    expect(initialPitchLevel(45)).toBe(2);
    expect(initialPitchLevel(60)).toBe(3);
    expect(initialPitchLevel(70)).toBe(4);
  });

  it('decays pitch wear exponentially between desgaste_data and gameDate', () => {
    expect(calculateEffectivePitchWear(0.5, 4, '2027-04-04', '2027-04-04')).toBeCloseTo(0.5, 6);
    expect(calculateEffectivePitchWear(0.5, 4, '2027-04-04', '2027-04-18')).toBeCloseTo(
      0.5 * Math.exp(-0.03 * 14),
      6
    );
    expect(calculateEffectivePitchWear(0.5, 1, '2027-04-04', '2027-04-14')).toBeCloseTo(
      0.5 * Math.exp(-0.015 * 10),
      6
    );
    expect(calculateEffectivePitchWear(0.5, 4, undefined, '2027-04-18')).toBeCloseTo(0.5, 6);
  });

  it('computes academy level from XP thresholds', () => {
    expect(academyLevelFromXp(0)).toBe(1);
    expect(academyLevelFromXp(99)).toBe(1);
    expect(academyLevelFromXp(100)).toBe(2);
    expect(academyLevelFromXp(280)).toBe(3);
    expect(academyLevelFromXp(560)).toBe(4);
    expect(academyLevelFromXp(950)).toBe(5);
    expect(academyLevelFromXp(5000)).toBe(5);
  });
});

describe('calculatePlayerOverall', () => {
  it('uses GK attributes for goalkeepers and outfield weights otherwise', () => {
    expect(calculatePlayerOverall('G', { REF: 65, POS: 52, AER: 46, SAI: 44, MEN: 58 })).toBe(53);
    expect(calculatePlayerOverall('CA', { TEC: 80, ATA: 90, DEF: 40, FIS: 80, MEN: 80 })).toBe(82);
  });
});
