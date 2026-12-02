'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Saisie décimale libre (texte) pour les montants unitaires / quantités.
 *
 * Contrairement à `<input type="number">` + `value={n || ''}`, on peut taper
 * « 0 », « 0, », « 0,0045 », etc. sans que le zéro soit mangé (0 est falsy).
 * Accepte virgule ou point, jusqu'à `maxDecimals` chiffres après la virgule.
 */
export function formatDecimal(n: number, maxDecimals = 10): string {
  if (!Number.isFinite(n)) return '';
  if (n === 0) return '0';
  const fixed = n.toFixed(maxDecimals);
  // Affichage FR : virgule comme séparateur décimal
  return fixed.replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '').replace('.', ',');
}

function normalize(raw: string): string {
  return raw.replace(/\s/g, '').replace(',', '.');
}

function isAllowedTyping(normalized: string, maxDecimals: number): boolean {
  if (normalized === '' || normalized === '-' || normalized === '.' || normalized === '-.') return true;
  return new RegExp(`^-?\\d*(\\.\\d{0,${maxDecimals}})?$`).test(normalized);
}

function parseDecimal(raw: string): number | null {
  const n = normalize(raw);
  if (n === '' || n === '-' || n === '.' || n === '-.') return null;
  const v = Number(n);
  return Number.isFinite(v) ? v : null;
}

export default function DecimalInput({
  value,
  onChange,
  className,
  placeholder,
  min,
  maxDecimals = 10,
  clearZeroOnFocus = false,
}: {
  value: number;
  onChange: (n: number) => void;
  className?: string;
  placeholder?: string;
  min?: number;
  maxDecimals?: number;
  /** Vide le champ au focus si la valeur est 0 (saisie plus rapide). */
  clearZeroOnFocus?: boolean;
}) {
  const [text, setText] = useState(() => formatDecimal(value, maxDecimals));
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setText(formatDecimal(value, maxDecimals));
  }, [value, maxDecimals]);

  function commit(raw: string) {
    let n = parseDecimal(raw) ?? 0;
    if (min !== undefined && n < min) n = min;
    // Tronque à maxDecimals sans passer par des artefacts float trop longs
    const factor = 10 ** maxDecimals;
    n = Math.round(n * factor) / factor;
    onChange(n);
    setText(formatDecimal(n, maxDecimals));
  }

  return (
    <input
      type="text"
      inputMode="decimal"
      value={text}
      placeholder={placeholder}
      className={className}
      onFocus={(e) => {
        focused.current = true;
        if (clearZeroOnFocus && (value === 0 || text === '0')) {
          setText('');
        } else {
          requestAnimationFrame(() => e.target.select());
        }
      }}
      onChange={(e) => {
        const raw = e.target.value;
        const nrm = normalize(raw);
        if (!isAllowedTyping(nrm, maxDecimals)) return;
        setText(raw);
        const parsed = parseDecimal(raw);
        if (parsed === null) {
          onChange(0);
          return;
        }
        if (min !== undefined && parsed < min) return;
        onChange(parsed);
      }}
      onBlur={() => {
        focused.current = false;
        commit(text);
      }}
    />
  );
}
