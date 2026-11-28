/**
 * Pure TypeScript implementation of XXH3 64-bit (seed = 0, Cyan4973/xxHash v0.8 spec).
 * Zero native/Node dependencies — works identically in Node.js, Electron, and browsers,
 * eliminating any native `.node` / Visual C++ Redistributable runtime requirement.
 */

const PRIME32_1 = 0x9e3779b1n;
const PRIME32_2 = 0x85ebca77n;
const PRIME32_3 = 0xc2b2ae3dn;

const PRIME64_1 = 0x9e3779b185ebca87n;
const PRIME64_2 = 0xc2b2ae3d27d4eb4fn;
const PRIME64_3 = 0x165667b19e3779f9n;
const PRIME64_4 = 0x85ebca77c2b2ae63n;
const PRIME64_5 = 0x27d4eb2f165667c5n;

const PRIME_MX1 = 0x165667919e3779f9n;
const PRIME_MX2 = 0x9fb21c651e98df25n;

const MASK32 = 0xffffffffn;

const DEFAULT_SECRET = new Uint8Array([
  0xb8, 0xfe, 0x6c, 0x39, 0x23, 0xa4, 0x4b, 0xbe, 0x7c, 0x01, 0x81, 0x2c, 0xf7, 0x21, 0xad, 0x1c,
  0xde, 0xd4, 0x6d, 0xe9, 0x83, 0x90, 0x97, 0xdb, 0x72, 0x40, 0xa4, 0xa4, 0xb7, 0xb3, 0x67, 0x1f,
  0xcb, 0x79, 0xe6, 0x4e, 0xcc, 0xc0, 0xe5, 0x78, 0x82, 0x5a, 0xd0, 0x7d, 0xcc, 0xff, 0x72, 0x21,
  0xb8, 0x08, 0x46, 0x74, 0xf7, 0x43, 0x24, 0x8e, 0xe0, 0x35, 0x90, 0xe6, 0x81, 0x3a, 0x26, 0x4c,
  0x3c, 0x28, 0x52, 0xbb, 0x91, 0xc3, 0x00, 0xcb, 0x88, 0xd0, 0x65, 0x8b, 0x1b, 0x53, 0x2e, 0xa3,
  0x71, 0x64, 0x48, 0x97, 0xa2, 0x0d, 0xf9, 0x4e, 0x38, 0x19, 0xef, 0x46, 0xa9, 0xde, 0xac, 0xd8,
  0xa8, 0xfa, 0x76, 0x3f, 0xe3, 0x9c, 0x34, 0x3f, 0xf9, 0xdc, 0xbb, 0xc7, 0xc7, 0x0b, 0x4f, 0x1d,
  0x8a, 0x51, 0xe0, 0x4b, 0xcd, 0xb4, 0x59, 0x31, 0xc8, 0x9f, 0x7e, 0xc9, 0xd9, 0x78, 0x73, 0x64,
  0xea, 0xc5, 0xac, 0x83, 0x34, 0xd3, 0xeb, 0xc3, 0xc5, 0x81, 0xa0, 0xff, 0xfa, 0x13, 0x63, 0xeb,
  0x17, 0x0d, 0xdd, 0x51, 0xb7, 0xf0, 0xda, 0x49, 0xd3, 0x16, 0x55, 0x26, 0x29, 0xd4, 0x68, 0x9e,
  0x2b, 0x16, 0xbe, 0x58, 0x7d, 0x47, 0xa1, 0xfc, 0x8f, 0xf8, 0xb8, 0xd1, 0x7a, 0xd0, 0x31, 0xce,
  0x45, 0xcb, 0x3a, 0x8f, 0x95, 0x16, 0x04, 0x28, 0xaf, 0xd7, 0xfb, 0xca, 0xbb, 0x4b, 0x40, 0x7e,
]);

const SECRET_VIEW = new DataView(DEFAULT_SECRET.buffer);

const STRIPE_LEN = 64;
const SECRET_CONSUME_RATE = 8;
const STRIPES_PER_BLOCK = (DEFAULT_SECRET.length - STRIPE_LEN) / SECRET_CONSUME_RATE; // 16
const BLOCK_LEN = STRIPE_LEN * STRIPES_PER_BLOCK; // 1024
const SECRET_LASTACC_START = 7;
const SECRET_MERGEACCS_START = 11;
const MIDSIZE_MAX = 240;
const MIDSIZE_STARTOFFSET = 3;
const MIDSIZE_LASTOFFSET = 17;
const SECRET_SIZE_MIN = 136;

function u64(v: bigint): bigint {
  return BigInt.asUintN(64, v);
}

function rotl64(v: bigint, r: bigint): bigint {
  return u64((v << r) | (v >> (64n - r)));
}

function bswap32(v: number): number {
  return (
    (((v & 0xff) << 24) |
      ((v & 0xff00) << 8) |
      ((v >>> 8) & 0xff00) |
      ((v >>> 24) & 0xff)) >>>
    0
  );
}

function bswap64(v: bigint): bigint {
  const lo = Number(v & MASK32);
  const hi = Number((v >> 32n) & MASK32);
  return (BigInt(bswap32(lo)) << 32n) | BigInt(bswap32(hi));
}

function xxh64Avalanche(h: bigint): bigint {
  h ^= h >> 33n;
  h = u64(h * PRIME64_2);
  h ^= h >> 29n;
  h = u64(h * PRIME64_3);
  return h ^ (h >> 32n);
}

function avalanche(h: bigint): bigint {
  h ^= h >> 37n;
  h = u64(h * PRIME_MX1);
  return h ^ (h >> 32n);
}

function rrmxmx(h: bigint, len: number): bigint {
  h ^= rotl64(h, 49n) ^ rotl64(h, 24n);
  h = u64(h * PRIME_MX2);
  h ^= u64((h >> 35n) + BigInt(len));
  h = u64(h * PRIME_MX2);
  return h ^ (h >> 28n);
}

function mul128Fold64(lhs: bigint, rhs: bigint): bigint {
  const prod = lhs * rhs;
  return u64(prod) ^ u64(prod >> 64n);
}

function mix16B(view: DataView, inputOff: number, secretOff: number, seed: bigint): bigint {
  const lo = view.getBigUint64(inputOff, true) ^ u64(SECRET_VIEW.getBigUint64(secretOff, true) + seed);
  const hi = view.getBigUint64(inputOff + 8, true) ^ u64(SECRET_VIEW.getBigUint64(secretOff + 8, true) - seed);
  return mul128Fold64(lo, hi);
}

function accumulate512(acc: bigint[], view: DataView, inputOff: number, secretOff: number): void {
  for (let i = 0; i < 8; i++) {
    const dataVal = view.getBigUint64(inputOff + i * 8, true);
    const dataKey = dataVal ^ SECRET_VIEW.getBigUint64(secretOff + i * 8, true);
    acc[i ^ 1] = u64(acc[i ^ 1] + dataVal);
    acc[i] = u64(acc[i] + (dataKey & MASK32) * (dataKey >> 32n));
  }
}

function scrambleAcc(acc: bigint[], secretOff: number): void {
  for (let i = 0; i < 8; i++) {
    const x = acc[i] ^ (acc[i] >> 47n) ^ SECRET_VIEW.getBigUint64(secretOff + i * 8, true);
    acc[i] = u64(x * PRIME32_1);
  }
}

function mergeAccs(acc: bigint[], start: bigint): bigint {
  let result = start;
  for (let i = 0; i < 4; i++) {
    const a = acc[2 * i] ^ SECRET_VIEW.getBigUint64(SECRET_MERGEACCS_START + 16 * i, true);
    const b = acc[2 * i + 1] ^ SECRET_VIEW.getBigUint64(SECRET_MERGEACCS_START + 16 * i + 8, true);
    result = u64(result + mul128Fold64(a, b));
  }
  return avalanche(result);
}

/**
 * Computes unsigned 64-bit XXH3 hash (default seed = 0n).
 */
export function xxh3_64(input: Uint8Array, seed = 0n): bigint {
  const len = input.byteLength;
  const s = u64(seed);
  const view = new DataView(input.buffer, input.byteOffset, len);

  if (len <= 16) {
    if (len > 8) {
      const bitflip1 = u64((SECRET_VIEW.getBigUint64(24, true) ^ SECRET_VIEW.getBigUint64(32, true)) + s);
      const bitflip2 = u64((SECRET_VIEW.getBigUint64(40, true) ^ SECRET_VIEW.getBigUint64(48, true)) - s);
      const inputLo = view.getBigUint64(0, true) ^ bitflip1;
      const inputHi = view.getBigUint64(len - 8, true) ^ bitflip2;
      const acc = u64(BigInt(len) + bswap64(inputLo) + inputHi + mul128Fold64(inputLo, inputHi));
      return avalanche(acc);
    }
    if (len >= 4) {
      const s2 = s ^ (BigInt(bswap32(Number(s & MASK32))) << 32n);
      const input1 = view.getUint32(0, true);
      const input2 = view.getUint32(len - 4, true);
      const bitflip = u64((SECRET_VIEW.getBigUint64(8, true) ^ SECRET_VIEW.getBigUint64(16, true)) - s2);
      const input64 = BigInt(input2) + (BigInt(input1) << 32n);
      return rrmxmx(input64 ^ bitflip, len);
    }
    if (len > 0) {
      const c1 = input[0];
      const c2 = input[len >> 1];
      const c3 = input[len - 1];
      const combined = BigInt(((c1 << 16) | (c2 << 24) | c3 | (len << 8)) >>> 0);
      const bitflip = u64(BigInt((SECRET_VIEW.getUint32(0, true) ^ SECRET_VIEW.getUint32(4, true)) >>> 0) + s);
      return xxh64Avalanche(combined ^ bitflip);
    }
    return xxh64Avalanche(s ^ SECRET_VIEW.getBigUint64(56, true) ^ SECRET_VIEW.getBigUint64(64, true));
  }

  if (len <= 128) {
    let acc = u64(BigInt(len) * PRIME64_1);
    if (len > 32) {
      if (len > 64) {
        if (len > 96) {
          acc = u64(acc + mix16B(view, 48, 96, s));
          acc = u64(acc + mix16B(view, len - 64, 112, s));
        }
        acc = u64(acc + mix16B(view, 32, 64, s));
        acc = u64(acc + mix16B(view, len - 48, 80, s));
      }
      acc = u64(acc + mix16B(view, 16, 32, s));
      acc = u64(acc + mix16B(view, len - 32, 48, s));
    }
    acc = u64(acc + mix16B(view, 0, 0, s));
    acc = u64(acc + mix16B(view, len - 16, 16, s));
    return avalanche(acc);
  }

  if (len <= MIDSIZE_MAX) {
    let acc = u64(BigInt(len) * PRIME64_1);
    const nbRounds = len >>> 4;
    for (let i = 0; i < 8; i++) {
      acc = u64(acc + mix16B(view, 16 * i, 16 * i, s));
    }
    acc = avalanche(acc);
    for (let i = 8; i < nbRounds; i++) {
      acc = u64(acc + mix16B(view, 16 * i, 16 * (i - 8) + MIDSIZE_STARTOFFSET, s));
    }
    acc = u64(acc + mix16B(view, len - 16, SECRET_SIZE_MIN - MIDSIZE_LASTOFFSET, s));
    return avalanche(acc);
  }

  // len > 240
  const acc: bigint[] = [
    PRIME32_3,
    PRIME64_1,
    PRIME64_2,
    PRIME64_3,
    PRIME64_4,
    PRIME32_2,
    PRIME64_5,
    PRIME32_1,
  ];
  const nbBlocks = Math.floor((len - 1) / BLOCK_LEN);
  for (let n = 0; n < nbBlocks; n++) {
    const blockStart = n * BLOCK_LEN;
    for (let st = 0; st < STRIPES_PER_BLOCK; st++) {
      accumulate512(acc, view, blockStart + st * STRIPE_LEN, st * SECRET_CONSUME_RATE);
    }
    scrambleAcc(acc, DEFAULT_SECRET.length - STRIPE_LEN);
  }

  const lastBlockStart = nbBlocks * BLOCK_LEN;
  const nbStripes = Math.floor((len - 1 - lastBlockStart) / STRIPE_LEN);
  for (let st = 0; st < nbStripes; st++) {
    accumulate512(acc, view, lastBlockStart + st * STRIPE_LEN, st * SECRET_CONSUME_RATE);
  }
  accumulate512(acc, view, len - STRIPE_LEN, DEFAULT_SECRET.length - STRIPE_LEN - SECRET_LASTACC_START);

  return mergeAccs(acc, u64(BigInt(len) * PRIME64_1));
}

/**
 * Computes signed 64-bit XXH3 hash (Int64) matching GoFoot's `(long)XxHash3.HashToUInt64(bytes, 0L)`.
 */
export function xxh3_64Signed(input: Uint8Array, seed = 0n): bigint {
  return BigInt.asIntN(64, xxh3_64(input, seed));
}
