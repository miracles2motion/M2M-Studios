import { clamp, easeOutQuint, lerp } from '../physics';

/**
 * Pure data models for the blueprint Pillar 5 widgets. Stage (React/SVG) and export (Canvas2D)
 * both consume these, so the same input produces the same chart on both surfaces. Malformed
 * input is dropped and counted rather than invented: a donut never fabricates shares, and a
 * candle with impossible high/low values is skipped.
 */

export interface DonutSegment {
  label: string;
  value: number;
  fraction: number;
}

/** Non-negative finite values, normalized to fractions of their total. Empty when nothing is positive. */
export function donutSegments(values: readonly number[], labels: readonly string[] = []): DonutSegment[] {
  const valid = values.slice(0, 6).map((value) => (Number.isFinite(value) && value > 0 ? value : 0));
  const total = valid.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return [];
  return valid
    .map((value, index) => ({ label: labels[index] ?? '', value, fraction: value / total }))
    .filter((segment) => segment.value > 0);
}

export interface Candle {
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface CandlestickModel {
  candles: Candle[];
  dropped: number;
}

/** Flat OHLC array (`[o,h,l,c, o,h,l,c, ...]`), up to 16 candles. Invalid candles are dropped and counted. */
export function candlestickModel(values: readonly number[]): CandlestickModel {
  const candles: Candle[] = [];
  let dropped = 0;
  const groups = Math.floor(values.length / 4);
  for (let i = 0; i < groups && candles.length < 16; i++) {
    const [open, high, low, close] = values.slice(i * 4, i * 4 + 4);
    const finite = [open, high, low, close].every((v) => Number.isFinite(v));
    const coherent = finite && high >= Math.max(open, close) && low <= Math.min(open, close) && high >= low;
    if (coherent) candles.push({ open, high, low, close });
    else dropped++;
  }
  return { candles, dropped };
}

/** Candles draw left-to-right with a short stagger; each candle's body grows from its open. */
export function candleRevealProgress(index: number, count: number, progress: number): number {
  const span = Math.max(1, count);
  const start = (index / span) * 0.6;
  return easeOutQuint(clamp((progress - start) / 0.4, 0, 1));
}

export interface TabIndicatorState {
  activeIndex: number;
  /** Pill position as a fractional tab index (interpolates between tabs while sliding). */
  pillIndex: number;
}

/**
 * Tab state from `values` (start second per tab, non-decreasing). Without matching timings the
 * active tab follows beat progress so the widget still reads as a stepper.
 */
export function tabIndicatorState(
  tabCount: number,
  values: readonly number[],
  localTimeSec: number,
  localProgress: number
): TabIndicatorState {
  const count = Math.max(1, tabCount);
  const timed = values.length >= count && values.slice(0, count).every((v) => Number.isFinite(v));
  if (!timed) {
    const index = clamp(Math.floor(clamp(localProgress, 0, 0.999) * count), 0, count - 1);
    return { activeIndex: index, pillIndex: index };
  }
  let activeIndex = 0;
  for (let i = 0; i < count; i++) {
    if (localTimeSec >= values[i]) activeIndex = i;
  }
  const switchSec = values[activeIndex];
  const previous = Math.max(0, activeIndex - 1);
  const slide = activeIndex === 0 ? 1 : easeOutQuint(clamp((localTimeSec - switchSec) / 0.45, 0, 1));
  return { activeIndex, pillIndex: lerp(previous, activeIndex, slide) };
}
