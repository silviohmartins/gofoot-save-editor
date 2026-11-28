import { describe, expect, it } from 'vitest';
import { formatMoney, toDisplayMoney, toEuroMoney } from './constants';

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
