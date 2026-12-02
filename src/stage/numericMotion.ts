/**
 * Shared numeric-motion formatting for preview and export.
 *
 * A hero number is only a motion feature if the number actually moves and
 * keeps its real-world formatting while it moves. The old inline parsers
 * accepted a bare number but dropped currency prefixes and thousands
 * separators, so "$100,000+" could not count convincingly. Every render
 * surface now spends this one formatter.
 */

export interface AnimatedNumberParts {
  prefix: string;
  sign: '' | '+' | '-';
  target: number;
  suffix: string;
  decimals: number;
  grouping: boolean;
}

const ANIMATED_NUMBER_PATTERN =
  /^([^\d+\-]*)([+-]?)(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(.*)$/;

export function parseAnimatedNumber(value: string | undefined): AnimatedNumberParts | null {
  const text = String(value ?? '').trim();
  const match = ANIMATED_NUMBER_PATTERN.exec(text);
  if (!match) return null;
  const [, prefix, sign, numeric, suffix] = match;
  const target = Number(numeric.replace(/,/g, ''));
  if (!Number.isFinite(target)) return null;
  return {
    prefix,
    sign: sign === '+' || sign === '-' ? sign : '',
    target,
    suffix,
    decimals: numeric.includes('.') ? numeric.split('.')[1].length : 0,
    grouping: numeric.includes(',') || Math.abs(target) >= 10000,
  };
}

function formatNumber(value: number, parts: AnimatedNumberParts): string {
  const fixed = value.toFixed(parts.decimals);
  if (!parts.grouping) return fixed;
  const [whole, fraction] = fixed.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fraction ? `${grouped}.${fraction}` : grouped;
}

/** Animate from zero to the authored value at an already-eased progress. */
export function formatAnimatedNumber(value: string | undefined, progress: number): string {
  const original = String(value ?? '').trim();
  const parts = parseAnimatedNumber(original);
  if (!parts) return original;
  const p = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 1;
  const current = parts.target * p;
  // Never render a spoken-style "-0%" at the first frame of a count-up.
  const sign = parts.sign === '-' && current === 0 ? '' : parts.sign;
  return `${parts.prefix}${sign}${formatNumber(current, parts)}${parts.suffix}`;
}

export const COUNTDOWN_UNITS = ['DAYS', 'HRS', 'MIN', 'SEC'] as const;

export interface CountdownParts {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  totalSeconds: number;
}

/**
 * Deterministic beat-local countdown. `values` are the remaining
 * [days, hours, minutes, seconds] when the beat starts; rendering subtracts
 * whole elapsed seconds and borrows across units exactly like a timer.
 */
export function countdownParts(values: readonly number[] | undefined, elapsedSec: number): CountdownParts {
  const source = values && values.length > 0 ? values : [14, 8, 42, 18];
  const [days = 0, hours = 0, minutes = 0, seconds = 0] = source.map((value) =>
    Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0
  );
  const startTotal = days * 86400 + hours * 3600 + minutes * 60 + seconds;
  const elapsed = Number.isFinite(elapsedSec) ? Math.max(0, Math.floor(elapsedSec)) : 0;
  const totalSeconds = Math.max(0, startTotal - elapsed);
  return {
    days: Math.floor(totalSeconds / 86400),
    hours: Math.floor((totalSeconds % 86400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
    totalSeconds,
  };
}

export function formatCountdownParts(parts: CountdownParts): Array<{ value: string; unit: string }> {
  const values = [parts.days, parts.hours, parts.minutes, parts.seconds];
  return values.map((value, index) => ({
    value: String(value).padStart(2, '0'),
    unit: COUNTDOWN_UNITS[index],
  }));
}
