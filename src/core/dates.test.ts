import { describe, expect, it } from 'vitest';
import { replaceYear, yearOf } from './dates';

describe('replaceYear', () => {
  it('keeps month and day', () => {
    expect(replaceYear('2030-01-05', 2031)).toBe('2031-01-05');
    expect(replaceYear('2027-12-31', 2029)).toBe('2029-12-31');
  });

  it('turns Feb 29 into Feb 28 on non-leap years', () => {
    expect(replaceYear('2028-02-29', 2029)).toBe('2029-02-28');
    expect(replaceYear('2028-02-29', 2032)).toBe('2032-02-29');
  });

  it('falls back to Dec 31 for missing or non-ISO dates', () => {
    expect(replaceYear('', 2030)).toBe('2030-12-31');
    expect(replaceYear(undefined, 2030)).toBe('2030-12-31');
    expect(replaceYear('31/12/2029', 2030)).toBe('2030-12-31');
  });
});

describe('yearOf', () => {
  it('extracts the year of ISO dates only', () => {
    expect(yearOf('2027-06-30')).toBe(2027);
    expect(yearOf('30/06/2027')).toBeNull();
    expect(yearOf(undefined)).toBeNull();
  });
});
