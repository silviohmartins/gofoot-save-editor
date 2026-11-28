import React, { useEffect, useRef, useState } from 'react';

interface Props {
  value: number;
  onChange: (value: number) => void;
  /** Decimal places shown when not editing (omit for integers shown as-is). */
  decimals?: number;
  /** Only integers are committed when true. */
  integer?: boolean;
  min?: number;
  max?: number;
  step?: number | string;
  className?: string;
  title?: string;
  'aria-label'?: string;
}

function format(value: number, decimals?: number): string {
  return decimals === undefined ? String(value) : String(Number(value.toFixed(decimals)));
}

/**
 * Numeric input that keeps the typed text while editing: an empty field or a partial
 * value ("55.", "-") is never committed as 0. The last valid value is restored on blur.
 */
export function NumberInput({ value, onChange, decimals, integer, min, max, step, className, title, ...rest }: Props) {
  const focused = useRef(false);
  const [text, setText] = useState(() => format(value, decimals));

  useEffect(() => {
    if (!focused.current) setText(format(value, decimals));
  }, [value, decimals]);

  const parse = (raw: string): number | null => {
    if (raw.trim() === '' || raw === '-') return null;
    const n = Number(raw);
    if (!Number.isFinite(n)) return null;
    if (integer && !Number.isInteger(n)) return null;
    return n;
  };

  return (
    <input
      type="number"
      inputMode={integer ? 'numeric' : 'decimal'}
      min={min}
      max={max}
      step={step ?? (integer ? 1 : 'any')}
      value={text}
      title={title}
      aria-label={rest['aria-label']}
      onFocus={() => {
        focused.current = true;
      }}
      onChange={(e) => {
        setText(e.target.value);
        const n = parse(e.target.value);
        if (n !== null) onChange(n);
      }}
      onBlur={() => {
        focused.current = false;
        setText(format(value, decimals));
      }}
      className={className}
    />
  );
}
