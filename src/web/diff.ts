function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Returns only the fields of `next` that differ from `base`.
 * Nested plain objects are diffed recursively (only changed sub-fields are kept);
 * arrays are compared by value and sent whole when changed.
 */
export function diffObject<T extends object>(base: T, next: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const b = base as Record<string, unknown>;
  for (const [key, value] of Object.entries(next as Record<string, unknown>)) {
    const prev = b[key];
    if (isPlainObject(value) && isPlainObject(prev)) {
      const nested = diffObject(prev, value);
      if (Object.keys(nested).length > 0) out[key] = nested;
    } else if (JSON.stringify(value) !== JSON.stringify(prev)) {
      out[key] = value;
    }
  }
  return out;
}

export function isEmptyDiff(diff: Record<string, unknown>): boolean {
  return Object.keys(diff).length === 0;
}
