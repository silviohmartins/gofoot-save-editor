import React, { useEffect, useRef, useState } from 'react';
import {
  toDisplayMoney,
  toEuroMoney,
  REAL_EXCHANGE_RATE,
  type DisplayCurrency,
} from '../../core/constants';

interface Props {
  euroValue: number;
  currency: DisplayCurrency;
  onChangeEuro: (euroValue: number) => void;
  className?: string;
  min?: number;
  max?: number;
  step?: number;
}

/**
 * Controlled monetary input that edits in the user's display currency (BRL or EUR)
 * without snapping/rounding while typing, and converts cleanly to EUR for storage.
 */
export function MoneyInput({ euroValue, currency, onChangeEuro, className, min, max, step }: Props) {
  const isFocused = useRef(false);
  const [text, setText] = useState<string>(() => String(toDisplayMoney(euroValue, currency)));

  useEffect(() => {
    if (!isFocused.current) {
      setText(String(toDisplayMoney(euroValue, currency)));
    }
  }, [euroValue, currency]);

  const effectiveStep = step ?? (currency === 'BRL' ? REAL_EXCHANGE_RATE : 1);

  return (
    <input
      type="number"
      min={min}
      max={max}
      step={effectiveStep}
      value={text}
      onFocus={() => {
        isFocused.current = true;
      }}
      onBlur={() => {
        isFocused.current = false;
        const parsed = Number(text);
        if (text.trim() === '' || Number.isNaN(parsed)) {
          setText(String(toDisplayMoney(euroValue, currency)));
        } else {
          const euro = toEuroMoney(parsed, currency);
          onChangeEuro(euro);
          setText(String(toDisplayMoney(euro, currency)));
        }
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        if (raw.trim() === '' || raw === '-') return;
        const parsed = Number(raw);
        if (!Number.isNaN(parsed)) {
          onChangeEuro(toEuroMoney(parsed, currency));
        }
      }}
      className={className}
    />
  );
}
