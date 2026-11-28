import { describe, expect, it } from 'vitest';
import { xxh3_64, xxh3_64Signed } from './xxhash3.js';

function makeDeterministicBuffer(len: number): Uint8Array {
  const buf = new Uint8Array(len);
  let x = 2654435761;
  for (let i = 0; i < len; i++) {
    x = Math.imul(x ^ (x >>> 15), 2246822519);
    buf[i] = (x >>> 24) & 0xff;
  }
  return buf;
}

const REFERENCE_VECTORS: ReadonlyArray<readonly [number, bigint]> = [
  [0, 0x2d06800538d394c2n],
  [1, 0xdea50e3c9e6bbb39n],
  [3, 0x9e40015399e62d82n],
  [4, 0xaf424737b9718367n],
  [8, 0x739fd8987df1190an],
  [9, 0x8077c1871e211cd0n],
  [16, 0x4b5c12b15f6f8451n],
  [17, 0xa236ecbd9e04e3e2n],
  [64, 0x2f367588d54b532an],
  [128, 0x79f3d42547be199an],
  [129, 0x1ea4d1de045907cen],
  [240, 0xc1c44913d4789193n],
  [241, 0x2d780a67bb50f74dn],
  [1024, 0xb9051de7e7e807c5n],
  [1025, 0xfce9bf27967875an],
  [4096, 0xef3e5a9b5b04a88cn],
];

describe('xxh3_64 pure TypeScript implementation', () => {
  it.each(REFERENCE_VECTORS)('matches reference XXH3_64bits digest for length %i', (len, expected) => {
    expect(xxh3_64(makeDeterministicBuffer(len))).toBe(expected);
  });

  it('respects non-zero byteOffset on Uint8Array slices', () => {
    const payload = makeDeterministicBuffer(300);
    const padded = new Uint8Array(320);
    padded.set(payload, 13);
    const slice = padded.subarray(13, 313);
    expect(xxh3_64(slice)).toBe(xxh3_64(payload));
  });

  it('converts high-bit unsigned 64-bit hashes to signed Int64', () => {
    const unsigned = xxh3_64(makeDeterministicBuffer(1));
    expect(unsigned).toBe(0xdea50e3c9e6bbb39n);
    expect(xxh3_64Signed(makeDeterministicBuffer(1))).toBe(BigInt.asIntN(64, unsigned));
    expect(xxh3_64Signed(makeDeterministicBuffer(1)) < 0n).toBe(true);
  });
});
