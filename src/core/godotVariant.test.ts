import { describe, expect, it } from 'vitest';
import {
  decodeVariant,
  dictGet,
  dictHas,
  dictSet,
  encodeVariant,
  fromPlainJS,
  toPlainJS,
  updateVariantValue,
  type GVariant,
} from './godotVariant';

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');
const fromHex = (h: string) => new Uint8Array(Buffer.from(h.replace(/\s+/g, ''), 'hex'));

/** A variant exercising every supported type, including typed containers and 64-bit numbers. */
function sampleVariant(): GVariant {
  return {
    type: 'dict',
    flags: 0,
    sharedFlag: false,
    entries: [
      { key: { type: 'string', value: 'nil' }, value: { type: 'nil' } },
      { key: { type: 'string', value: 'bool' }, value: { type: 'bool', value: true } },
      { key: { type: 'string', value: 'i32' }, value: { type: 'int', value: -42, is64: false } },
      {
        key: { type: 'string', value: 'i64' },
        value: { type: 'int', value: Number(2n ** 60n), is64: true, bigValue: 2n ** 60n + 7n },
      },
      { key: { type: 'string', value: 'f32' }, value: { type: 'float', value: 1.5, is64: false } },
      { key: { type: 'string', value: 'f64' }, value: { type: 'float', value: Math.PI, is64: true } },
      { key: { type: 'string', value: 'str' }, value: { type: 'string', value: 'São Paulo ⚽' } },
      { key: { type: 'string', value: 'sn', isStringName: true }, value: { type: 'string', value: 'Fin', isStringName: true } },
      {
        key: { type: 'string', value: 'typedArr' },
        value: {
          type: 'array',
          flags: 1,
          elemType: 27,
          sharedFlag: false,
          items: [
            {
              type: 'dict',
              flags: 1,
              keyType: 4,
              sharedFlag: false,
              entries: [
                { key: { type: 'string', value: 'id' }, value: { type: 'string', value: 'Fin' } },
                { key: { type: 'string', value: 'nivel' }, value: { type: 'int', value: 2, is64: false } },
              ],
            },
          ],
        },
      },
      { key: { type: 'string', value: 'bytes' }, value: { type: 'packed_byte', value: new Uint8Array([1, 2, 3]) } },
      { key: { type: 'string', value: 'p32' }, value: { type: 'packed_int32', value: [1, -2, 3] } },
      { key: { type: 'string', value: 'p64' }, value: { type: 'packed_int64', value: [1n, -(2n ** 40n)] } },
      { key: { type: 'string', value: 'pf32' }, value: { type: 'packed_float32', value: [0.5, -1.25] } },
      { key: { type: 'string', value: 'pf64' }, value: { type: 'packed_float64', value: [Math.E] } },
      { key: { type: 'string', value: 'pstr' }, value: { type: 'packed_string', value: ['a', 'bcd', ''] } },
    ],
  };
}

describe('Godot variant codec', () => {
  it('encodes known Godot 4 layouts', () => {
    expect(hex(encodeVariant({ type: 'int', value: 5, is64: false }))).toBe('0200000005000000');
    expect(hex(encodeVariant({ type: 'string', value: 'ab' }))).toBe('040000000200000061620000');
    expect(hex(encodeVariant({ type: 'bool', value: true }))).toBe('0100000001000000');
    // 64-bit int sets the ENCODE_FLAG_64 bit (1 << 16) in the header
    expect(hex(encodeVariant({ type: 'int', value: 0, is64: true, bigValue: 1n }))).toBe('020001000100000000000000');
  });

  it('decodes a hand-written dictionary', () => {
    // { "a": 1 }
    const bytes = fromHex('1b000000 01000000 04000000 01000000 61000000 02000000 01000000');
    expect(toPlainJS(decodeVariant(bytes))).toEqual({ a: 1 });
  });

  it('round-trips every supported type byte for byte', () => {
    const bytes = encodeVariant(sampleVariant());
    const decoded = decodeVariant(bytes);
    expect(hex(encodeVariant(decoded))).toBe(hex(bytes));
  });

  it('preserves int64 values beyond Number precision', () => {
    const decoded = decodeVariant(encodeVariant(sampleVariant()));
    const i64 = dictGet(decoded, 'i64');
    expect(i64).toMatchObject({ type: 'int', is64: true, bigValue: 2n ** 60n + 7n });
  });

  it('rejects trailing bytes', () => {
    const bytes = encodeVariant({ type: 'int', value: 1, is64: false });
    const padded = new Uint8Array([...bytes, 0, 0, 0, 0]);
    expect(() => decodeVariant(padded)).toThrow(/trailing bytes/);
  });

  it('rejects unsupported variant types', () => {
    expect(() => decodeVariant(fromHex('05000000 00000000 00000000'))).toThrow(/Unsupported Godot Variant type 5/);
  });
});

describe('dictSet / updateVariantValue', () => {
  it('does not create missing keys when createMissing is false', () => {
    const d = fromPlainJS({ a: 1, fin: { x: 2 } });
    expect(dictSet(d, 'b', 5, { createMissing: false })).toBe(false);
    expect(dictHas(d, 'b')).toBe(false);
    expect(dictSet(d, 'fin', { x: 3, y: 9 }, { createMissing: false })).toBe(true);
    expect(toPlainJS(d)).toEqual({ a: 1, fin: { x: 3 } });
  });

  it('creates missing keys by default', () => {
    const d = fromPlainJS({ a: 1 });
    expect(dictSet(d, 'b', 'x')).toBe(true);
    expect(toPlainJS(d)).toEqual({ a: 1, b: 'x' });
  });

  it('keeps the original Godot types when updating', () => {
    const d = decodeVariant(encodeVariant(sampleVariant()));
    dictSet(d, 'f32', 2.5);
    dictSet(d, 'sn', 'Vel');
    dictSet(d, 'i32', 7);
    expect(dictGet(d, 'f32')).toMatchObject({ type: 'float', is64: false, value: 2.5 });
    expect(dictGet(d, 'sn')).toMatchObject({ type: 'string', isStringName: true, value: 'Vel' });
    expect(dictGet(d, 'i32')).toMatchObject({ type: 'int', is64: false, value: 7 });
  });

  it('returns the same variant instance when the value is unchanged', () => {
    const prev: GVariant = { type: 'int', value: 10, is64: false };
    expect(updateVariantValue(prev, 10)).toBe(prev);
    const s: GVariant = { type: 'string', value: 'x', isStringName: true };
    expect(updateVariantValue(s, 'x')).toBe(s);
  });

  it('rejects non-finite numbers', () => {
    const d = fromPlainJS({ a: 1.5 });
    expect(() => dictSet(d, 'a', Number.NaN)).toThrow(/inválido/);
    expect(() => fromPlainJS(Number.POSITIVE_INFINITY)).toThrow(/inválido/);
  });

  it('keeps existing typed array items intact and copies their layout for new ones', () => {
    const d = decodeVariant(encodeVariant(sampleVariant()));
    const before = dictGet(d, 'typedArr');
    if (before?.type !== 'array') throw new Error('setup');
    const originalItemHex = hex(encodeVariant(before.items[0]));

    dictSet(d, 'typedArr', [
      { id: 'Fin', nivel: 2 },
      { id: 'Vel', nivel: 3 },
    ]);

    const after = dictGet(d, 'typedArr');
    if (after?.type !== 'array') throw new Error('expected array');
    expect(after.flags).toBe(1);
    expect(after.elemType).toBe(27);
    expect(hex(encodeVariant(after.items[0]))).toBe(originalItemHex);
    expect(after.items[1]).toMatchObject({ type: 'dict', flags: 1, keyType: 4 });
    expect(toPlainJS(after)).toEqual([
      { id: 'Fin', nivel: 2 },
      { id: 'Vel', nivel: 3 },
    ]);
  });
});
