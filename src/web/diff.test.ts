import { describe, expect, it } from 'vitest';
import { diffObject, isEmptyDiff } from './diff';

describe('diffObject', () => {
  it('returns only changed top-level fields', () => {
    expect(diffObject({ a: 1, b: 'x', c: true }, { a: 1, b: 'y', c: true })).toEqual({ b: 'y' });
  });

  it('diffs nested objects recursively', () => {
    const base = { nome: 'A', financeiro: { x: 1, y: 2 }, estadio: { nome: 'E' } };
    const next = { nome: 'A', financeiro: { x: 1, y: 3 }, estadio: { nome: 'E' } };
    expect(diffObject(base, next)).toEqual({ financeiro: { y: 3 } });
  });

  it('sends arrays whole when any element changes', () => {
    const base = { t: [{ id: 'Fin', nivel: 1 }] };
    const next = { t: [{ id: 'Fin', nivel: 2 }] };
    expect(diffObject(base, next)).toEqual({ t: [{ id: 'Fin', nivel: 2 }] });
  });

  it('reports empty diffs', () => {
    expect(isEmptyDiff(diffObject({ a: [1], b: { c: 1 } }, { a: [1], b: { c: 1 } }))).toBe(true);
  });
});
