/**
 * Lossless Godot 4 Binary Variant (var_to_bytes / bytes_to_var) Codec.
 * Pure TypeScript using DataView + Uint8Array — zero Node-specific dependencies,
 * ready for both Node.js and future browser-only (WASM) execution.
 */

export const VariantType = {
  NIL: 0,
  BOOL: 1,
  INT: 2,
  FLOAT: 3,
  STRING: 4,
  STRING_NAME: 21,
  OBJECT: 24,
  DICTIONARY: 27,
  ARRAY: 28,
  PACKED_BYTE_ARRAY: 29,
  PACKED_INT32_ARRAY: 30,
  PACKED_INT64_ARRAY: 31,
  PACKED_FLOAT32_ARRAY: 32,
  PACKED_FLOAT64_ARRAY: 33,
  PACKED_STRING_ARRAY: 34,
} as const;

export type GVariant =
  | { type: 'nil' }
  | { type: 'bool'; value: boolean }
  | { type: 'int'; value: number; is64: boolean; bigValue?: bigint }
  | { type: 'float'; value: number; is64: boolean }
  | { type: 'string'; value: string; isStringName?: boolean }
  | {
      type: 'dict';
      flags: number;
      keyType?: number;
      keyClassName?: string;
      valType?: number;
      valClassName?: string;
      sharedFlag: boolean;
      entries: Array<{ key: GVariant; value: GVariant }>;
    }
  | {
      type: 'array';
      flags: number;
      elemType?: number;
      elemClassName?: string;
      sharedFlag: boolean;
      items: GVariant[];
    }
  | { type: 'packed_byte'; value: Uint8Array }
  | { type: 'packed_int32'; value: number[] }
  | { type: 'packed_int64'; value: bigint[] }
  | { type: 'packed_float32'; value: number[] }
  | { type: 'packed_float64'; value: number[] }
  | { type: 'packed_string'; value: string[] };

const textDecoder = new TextDecoder('utf-8');
const textEncoder = new TextEncoder();

function pad4(len: number): number {
  return (4 - (len % 4)) % 4;
}

export function decodeVariant(bytes: Uint8Array): GVariant {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const [val, end] = decodeAt(bytes, view, 0);
  if (end !== bytes.byteLength) {
    throw new Error(`Godot variant decode trailing bytes: read ${end} of ${bytes.byteLength}`);
  }
  return val;
}

function readStringPayload(bytes: Uint8Array, view: DataView, offset: number): [string, number] {
  const len = view.getUint32(offset, true);
  offset += 4;
  const s = textDecoder.decode(bytes.subarray(offset, offset + len));
  return [s, offset + len + pad4(len)];
}

function decodeAt(bytes: Uint8Array, view: DataView, offset: number): [GVariant, number] {
  const header = view.getUint32(offset, true);
  offset += 4;
  const type = header & 0xffff;
  const flags = header >>> 16;

  switch (type) {
    case VariantType.NIL:
      return [{ type: 'nil' }, offset];

    case VariantType.BOOL: {
      const v = view.getUint32(offset, true) !== 0;
      return [{ type: 'bool', value: v }, offset + 4];
    }

    case VariantType.INT: {
      if (flags & 1) {
        const bv = view.getBigInt64(offset, true);
        return [{ type: 'int', value: Number(bv), is64: true, bigValue: bv }, offset + 8];
      }
      const v = view.getInt32(offset, true);
      return [{ type: 'int', value: v, is64: false }, offset + 4];
    }

    case VariantType.FLOAT: {
      if (flags & 1) {
        const v = view.getFloat64(offset, true);
        return [{ type: 'float', value: v, is64: true }, offset + 8];
      }
      const v = view.getFloat32(offset, true);
      return [{ type: 'float', value: v, is64: false }, offset + 4];
    }

    case VariantType.STRING:
    case VariantType.STRING_NAME: {
      const [s, next] = readStringPayload(bytes, view, offset);
      return [{ type: 'string', value: s, isStringName: type === VariantType.STRING_NAME }, next];
    }

    case VariantType.DICTIONARY: {
      let keyType: number | undefined;
      let keyClassName: string | undefined;
      let valType: number | undefined;
      let valClassName: string | undefined;
      if (flags & 1) {
        keyType = view.getUint32(offset, true);
        offset += 4;
        if (keyType === VariantType.OBJECT) {
          [keyClassName, offset] = readStringPayload(bytes, view, offset);
        }
      }
      if (flags & 2) {
        valType = view.getUint32(offset, true);
        offset += 4;
        if (valType === VariantType.OBJECT) {
          [valClassName, offset] = readStringPayload(bytes, view, offset);
        }
      }
      const rawCount = view.getUint32(offset, true);
      offset += 4;
      const sharedFlag = (rawCount & 0x80000000) !== 0;
      const count = rawCount & 0x7fffffff;
      const entries: Array<{ key: GVariant; value: GVariant }> = new Array(count);
      for (let i = 0; i < count; i++) {
        const [k, o1] = decodeAt(bytes, view, offset);
        const [v, o2] = decodeAt(bytes, view, o1);
        offset = o2;
        entries[i] = { key: k, value: v };
      }
      return [{ type: 'dict', flags, keyType, keyClassName, valType, valClassName, sharedFlag, entries }, offset];
    }

    case VariantType.ARRAY: {
      let elemType: number | undefined;
      let elemClassName: string | undefined;
      if (flags & 1) {
        elemType = view.getUint32(offset, true);
        offset += 4;
        if (elemType === VariantType.OBJECT) {
          [elemClassName, offset] = readStringPayload(bytes, view, offset);
        }
      }
      const rawCount = view.getUint32(offset, true);
      offset += 4;
      const sharedFlag = (rawCount & 0x80000000) !== 0;
      const count = rawCount & 0x7fffffff;
      const items: GVariant[] = new Array(count);
      for (let i = 0; i < count; i++) {
        const [v, o1] = decodeAt(bytes, view, offset);
        offset = o1;
        items[i] = v;
      }
      return [{ type: 'array', flags, elemType, elemClassName, sharedFlag, items }, offset];
    }

    case VariantType.PACKED_BYTE_ARRAY: {
      const len = view.getUint32(offset, true);
      offset += 4;
      const value = bytes.slice(offset, offset + len);
      return [{ type: 'packed_byte', value }, offset + len + pad4(len)];
    }

    case VariantType.PACKED_INT32_ARRAY: {
      const len = view.getUint32(offset, true);
      offset += 4;
      const value: number[] = new Array(len);
      for (let i = 0; i < len; i++) {
        value[i] = view.getInt32(offset, true);
        offset += 4;
      }
      return [{ type: 'packed_int32', value }, offset];
    }

    case VariantType.PACKED_INT64_ARRAY: {
      const len = view.getUint32(offset, true);
      offset += 4;
      const value: bigint[] = new Array(len);
      for (let i = 0; i < len; i++) {
        value[i] = view.getBigInt64(offset, true);
        offset += 8;
      }
      return [{ type: 'packed_int64', value }, offset];
    }

    case VariantType.PACKED_FLOAT32_ARRAY: {
      const len = view.getUint32(offset, true);
      offset += 4;
      const value: number[] = new Array(len);
      for (let i = 0; i < len; i++) {
        value[i] = view.getFloat32(offset, true);
        offset += 4;
      }
      return [{ type: 'packed_float32', value }, offset];
    }

    case VariantType.PACKED_FLOAT64_ARRAY: {
      const len = view.getUint32(offset, true);
      offset += 4;
      const value: number[] = new Array(len);
      for (let i = 0; i < len; i++) {
        value[i] = view.getFloat64(offset, true);
        offset += 8;
      }
      return [{ type: 'packed_float64', value }, offset];
    }

    case VariantType.PACKED_STRING_ARRAY: {
      const len = view.getUint32(offset, true);
      offset += 4;
      const value: string[] = new Array(len);
      for (let i = 0; i < len; i++) {
        [value[i], offset] = readStringPayload(bytes, view, offset);
      }
      return [{ type: 'packed_string', value }, offset];
    }

    default:
      throw new Error(`Unsupported Godot Variant type ${type} (flags=0x${flags.toString(16)})`);
  }
}

// --- Encoder ---

class ByteWriter {
  private buf: Uint8Array;
  private view: DataView;
  private offset = 0;

  constructor(initialCapacity = 512) {
    this.buf = new Uint8Array(initialCapacity);
    this.view = new DataView(this.buf.buffer);
  }

  private ensure(extra: number) {
    if (this.offset + extra <= this.buf.length) return;
    let nextCap = this.buf.length * 2;
    while (nextCap < this.offset + extra) nextCap *= 2;
    const next = new Uint8Array(nextCap);
    next.set(this.buf.subarray(0, this.offset));
    this.buf = next;
    this.view = new DataView(this.buf.buffer);
  }

  u32(v: number) {
    this.ensure(4);
    this.view.setUint32(this.offset, v >>> 0, true);
    this.offset += 4;
  }

  i32(v: number) {
    this.ensure(4);
    this.view.setInt32(this.offset, v | 0, true);
    this.offset += 4;
  }

  i64(v: bigint) {
    this.ensure(8);
    this.view.setBigInt64(this.offset, v, true);
    this.offset += 8;
  }

  f32(v: number) {
    this.ensure(4);
    this.view.setFloat32(this.offset, v, true);
    this.offset += 4;
  }

  f64(v: number) {
    this.ensure(8);
    this.view.setFloat64(this.offset, v, true);
    this.offset += 8;
  }

  stringPayload(s: string) {
    const encoded = textEncoder.encode(s);
    const pad = pad4(encoded.length);
    this.ensure(4 + encoded.length + pad);
    this.view.setUint32(this.offset, encoded.length, true);
    this.offset += 4;
    this.buf.set(encoded, this.offset);
    this.offset += encoded.length;
    for (let i = 0; i < pad; i++) this.buf[this.offset++] = 0;
  }

  bytesPadded(arr: Uint8Array) {
    const pad = pad4(arr.length);
    this.ensure(4 + arr.length + pad);
    this.view.setUint32(this.offset, arr.length, true);
    this.offset += 4;
    this.buf.set(arr, this.offset);
    this.offset += arr.length;
    for (let i = 0; i < pad; i++) this.buf[this.offset++] = 0;
  }

  toUint8Array(): Uint8Array {
    return this.buf.slice(0, this.offset);
  }
}

export function encodeVariant(v: GVariant): Uint8Array {
  const w = new ByteWriter();
  writeVariant(w, v);
  return w.toUint8Array();
}

function writeVariant(w: ByteWriter, v: GVariant): void {
  switch (v.type) {
    case 'nil':
      w.u32(VariantType.NIL);
      return;

    case 'bool':
      w.u32(VariantType.BOOL);
      w.u32(v.value ? 1 : 0);
      return;

    case 'int': {
      const fits32 = v.bigValue === undefined && v.value >= -2147483648 && v.value <= 2147483647;
      const use64 = v.is64 || !fits32;
      w.u32(VariantType.INT | (use64 ? 1 << 16 : 0));
      if (use64) {
        w.i64(v.bigValue ?? BigInt(Math.trunc(v.value)));
      } else {
        w.i32(Math.trunc(v.value));
      }
      return;
    }

    case 'float':
      w.u32(VariantType.FLOAT | (v.is64 ? 1 << 16 : 0));
      if (v.is64) w.f64(v.value);
      else w.f32(v.value);
      return;

    case 'string':
      w.u32(v.isStringName ? VariantType.STRING_NAME : VariantType.STRING);
      w.stringPayload(v.value);
      return;

    case 'dict': {
      w.u32(VariantType.DICTIONARY | (v.flags << 16));
      if (v.flags & 1) {
        w.u32(v.keyType ?? 0);
        if (v.keyType === VariantType.OBJECT) w.stringPayload(v.keyClassName ?? '');
      }
      if (v.flags & 2) {
        w.u32(v.valType ?? 0);
        if (v.valType === VariantType.OBJECT) w.stringPayload(v.valClassName ?? '');
      }
      const rawCount = (v.entries.length & 0x7fffffff) | (v.sharedFlag ? 0x80000000 : 0);
      w.u32(rawCount);
      for (const e of v.entries) {
        writeVariant(w, e.key);
        writeVariant(w, e.value);
      }
      return;
    }

    case 'array': {
      w.u32(VariantType.ARRAY | (v.flags << 16));
      if (v.flags & 1) {
        w.u32(v.elemType ?? 0);
        if (v.elemType === VariantType.OBJECT) w.stringPayload(v.elemClassName ?? '');
      }
      const rawCount = (v.items.length & 0x7fffffff) | (v.sharedFlag ? 0x80000000 : 0);
      w.u32(rawCount);
      for (const item of v.items) writeVariant(w, item);
      return;
    }

    case 'packed_byte':
      w.u32(VariantType.PACKED_BYTE_ARRAY);
      w.bytesPadded(v.value);
      return;

    case 'packed_int32':
      w.u32(VariantType.PACKED_INT32_ARRAY);
      w.u32(v.value.length);
      for (const n of v.value) w.i32(n);
      return;

    case 'packed_int64':
      w.u32(VariantType.PACKED_INT64_ARRAY);
      w.u32(v.value.length);
      for (const n of v.value) w.i64(n);
      return;

    case 'packed_float32':
      w.u32(VariantType.PACKED_FLOAT32_ARRAY);
      w.u32(v.value.length);
      for (const n of v.value) w.f32(n);
      return;

    case 'packed_float64':
      w.u32(VariantType.PACKED_FLOAT64_ARRAY);
      w.u32(v.value.length);
      for (const n of v.value) w.f64(n);
      return;

    case 'packed_string':
      w.u32(VariantType.PACKED_STRING_ARRAY);
      w.u32(v.value.length);
      for (const s of v.value) w.stringPayload(s);
      return;
  }
}

// --- Helpers to read/mutate GVariant dictionaries losslessly ---

export function toPlainJS(v: GVariant): unknown {
  switch (v.type) {
    case 'nil': return null;
    case 'bool': return v.value;
    case 'int': return v.value;
    case 'float': return v.value;
    case 'string': return v.value;
    case 'dict': {
      const out: Record<string, unknown> = {};
      for (const e of v.entries) {
        const k = e.key.type === 'string' ? e.key.value : String(toPlainJS(e.key));
        out[k] = toPlainJS(e.value);
      }
      return out;
    }
    case 'array':
      return v.items.map(toPlainJS);
    case 'packed_byte':
      return Array.from(v.value);
    case 'packed_int32':
    case 'packed_float32':
    case 'packed_float64':
    case 'packed_string':
      return [...v.value];
    case 'packed_int64':
      return v.value.map((n) => Number(n));
  }
}

export function dictGet(dict: GVariant, key: string): GVariant | undefined {
  if (dict.type !== 'dict') return undefined;
  return dict.entries.find((e) => e.key.type === 'string' && e.key.value === key)?.value;
}

export function dictHas(dict: GVariant, key: string): boolean {
  return dictGet(dict, key) !== undefined;
}

export function dictDelete(dict: GVariant, key: string): boolean {
  if (dict.type !== 'dict') return false;
  const idx = dict.entries.findIndex((e) => e.key.type === 'string' && e.key.value === key);
  if (idx === -1) return false;
  dict.entries.splice(idx, 1);
  return true;
}

export interface DictSetOptions {
  /**
   * When false, keys absent from the dictionary (including nested dictionaries)
   * are NOT created. Defaults to true.
   */
  createMissing?: boolean;
}

/**
 * Sets `key` in a dictionary variant, preserving the original Godot type info.
 * Returns true when the value was applied, false when the key was missing and
 * `createMissing` is false.
 */
export function dictSet(dict: GVariant, key: string, newValue: unknown, opts: DictSetOptions = {}): boolean {
  if (dict.type !== 'dict') throw new Error('Expected dict GVariant');
  const createMissing = opts.createMissing ?? true;
  const existing = dict.entries.find((e) => e.key.type === 'string' && e.key.value === key);
  if (existing) {
    existing.value = updateVariantValue(existing.value, newValue, createMissing);
    return true;
  }
  if (!createMissing) return false;
  dict.entries.push({
    key: { type: 'string', value: key },
    value: fromPlainJS(newValue),
  });
  return true;
}

/**
 * Returns a new variant holding `next`, reusing `prev`'s Godot type information
 * (int width, float precision, StringName, typed containers). When the value is
 * unchanged, `prev` itself is returned so the original bytes are preserved.
 */
export function updateVariantValue(prev: GVariant, next: unknown, createMissing = true): GVariant {
  if (next === null || next === undefined) return prev.type === 'nil' ? prev : { type: 'nil' };
  if (typeof next === 'boolean') {
    return prev.type === 'bool' && prev.value === next ? prev : { type: 'bool', value: next };
  }
  if (typeof next === 'number') {
    if (!Number.isFinite(next)) {
      throw new Error(`Valor numérico inválido: ${next}`);
    }
    if (prev.type === 'float') {
      return prev.value === next ? prev : { type: 'float', value: next, is64: prev.is64 };
    }
    if (prev.type === 'int') {
      if (prev.value === next && Number.isSafeInteger(next)) return prev;
      const trunc = Math.trunc(next);
      const fits32 = trunc >= -2147483648 && trunc <= 2147483647;
      return {
        type: 'int',
        value: trunc,
        is64: prev.is64 || !fits32,
        bigValue: prev.is64 || !fits32 ? BigInt(trunc) : undefined,
      };
    }
    return Number.isInteger(next)
      ? { type: 'int', value: next, is64: next < -2147483648 || next > 2147483647 }
      : { type: 'float', value: next, is64: true };
  }
  if (typeof next === 'string') {
    if (prev.type === 'string') {
      return prev.value === next ? prev : { type: 'string', value: next, isStringName: prev.isStringName };
    }
    return { type: 'string', value: next, isStringName: false };
  }
  if (Array.isArray(next)) {
    return updateArrayValue(prev, next, createMissing);
  }
  if (typeof next === 'object') {
    if (prev.type === 'dict') {
      for (const [k, v] of Object.entries(next as Record<string, unknown>)) {
        dictSet(prev, k, v, { createMissing });
      }
      return prev;
    }
    return fromPlainJS(next);
  }
  return prev;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function cloneVariant<T extends GVariant>(v: T): T {
  return structuredClone(v);
}

/** Builds a dict variant from a plain object using `template`'s container flags, key kind and value types. */
function dictFromTemplate(template: Extract<GVariant, { type: 'dict' }>, obj: Record<string, unknown>): GVariant {
  const keyIsStringName = template.entries[0]?.key.type === 'string' && template.entries[0].key.isStringName;
  return {
    type: 'dict',
    flags: template.flags,
    keyType: template.keyType,
    keyClassName: template.keyClassName,
    valType: template.valType,
    valClassName: template.valClassName,
    sharedFlag: template.sharedFlag,
    entries: Object.entries(obj).map(([k, v]) => {
      const sample = dictGet(template, k);
      return {
        key: { type: 'string', value: k, isStringName: keyIsStringName },
        value: sample ? updateVariantValue(cloneVariant(sample), v) : fromPlainJS(v),
      };
    }),
  };
}

/**
 * Updates an array keeping its container metadata and the per-item Godot types.
 * Dictionary items are matched to existing ones by their `id` field (falling back to
 * position), so untouched entries keep their exact bytes; new dictionary items copy the
 * layout (typed flags, StringName keys, int/float widths) of an existing item.
 */
function updateArrayValue(prev: GVariant, next: unknown[], createMissing: boolean): GVariant {
  const prevItems = prev.type === 'array' ? prev.items : [];
  const byId = new Map<string, GVariant>();
  for (const item of prevItems) {
    const id = item.type === 'dict' ? dictGet(item, 'id') : undefined;
    if (id?.type === 'string') byId.set(id.value, item);
  }
  const template = prevItems.find((i): i is Extract<GVariant, { type: 'dict' }> => i.type === 'dict');

  const items = next.map((item, index): GVariant => {
    if (isPlainObject(item)) {
      const match = typeof item.id === 'string' ? byId.get(item.id) : prevItems[index];
      if (match?.type === 'dict') {
        return updateVariantValue(cloneVariant(match), item, createMissing);
      }
      return template ? dictFromTemplate(template, item) : fromPlainJS(item);
    }
    const prevItem = prevItems[index];
    return prevItem ? updateVariantValue(cloneVariant(prevItem), item, createMissing) : fromPlainJS(item);
  });

  return {
    type: 'array',
    flags: prev.type === 'array' ? prev.flags : 0,
    elemType: prev.type === 'array' ? prev.elemType : undefined,
    elemClassName: prev.type === 'array' ? prev.elemClassName : undefined,
    sharedFlag: prev.type === 'array' ? prev.sharedFlag : false,
    items,
  };
}

export function fromPlainJS(val: unknown): GVariant {
  if (val === null || val === undefined) return { type: 'nil' };
  if (typeof val === 'boolean') return { type: 'bool', value: val };
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) {
      throw new Error(`Valor numérico inválido: ${val}`);
    }
    if (Number.isInteger(val)) {
      const is64 = val < -2147483648 || val > 2147483647;
      return { type: 'int', value: val, is64, bigValue: is64 ? BigInt(val) : undefined };
    }
    return { type: 'float', value: val, is64: true };
  }
  if (typeof val === 'string') return { type: 'string', value: val };
  if (Array.isArray(val)) {
    return { type: 'array', flags: 0, sharedFlag: false, items: val.map(fromPlainJS) };
  }
  if (typeof val === 'object') {
    return {
      type: 'dict',
      flags: 0,
      sharedFlag: false,
      entries: Object.entries(val as Record<string, unknown>).map(([k, v]) => ({
        key: { type: 'string', value: k },
        value: fromPlainJS(v),
      })),
    };
  }
  return { type: 'nil' };
}
