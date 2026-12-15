import type { WidgetData } from '../../types/motionDoc';
import { clamp, easeOutQuint, lerp } from '../physics';

/**
 * Pure data models for the blueprint Pillar 5 widgets. Stage (React/SVG) and export (Canvas2D)
 * both consume these, so the same input produces the same chart on both surfaces. Malformed
 * input is dropped and counted rather than invented: a donut never fabricates shares, and a
 * candle with impossible high/low values is skipped.
 */

/** Bar growth keeps legacy beat-relative stagger unless explicit reveal timing is authored. */
export function barGrowthProgress(index: number, localProgress: number, localTimeSec: number, data?: Pick<WidgetData, 'revealStartSec' | 'revealDurationSec' | 'itemStaggerSec'>): number {
  if (data?.revealStartSec !== undefined || data?.revealDurationSec !== undefined || data?.itemStaggerSec !== undefined) {
    const start = data.revealStartSec ?? 0;
    const duration = Math.max(0.1, data.revealDurationSec ?? 0.8);
    const stagger = data.itemStaggerSec ?? 0;
    return easeOutQuint(clamp((localTimeSec - start - index * stagger) / duration, 0, 1));
  }
  return easeOutQuint(clamp((localProgress - index * 0.08) * 2.2, 0, 1));
}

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

export interface CurvePoint {
  x: number;
  y: number;
}

export interface CubicCurveSegment {
  p0: CurvePoint;
  cp1: CurvePoint;
  cp2: CurvePoint;
  p1: CurvePoint;
}

/** Shared C1-continuous Catmull-Rom cubic segments for smooth SVG & Canvas2D sparklines. */
export function buildCatmullRomSegments(pts: readonly CurvePoint[]): CubicCurveSegment[] {
  if (pts.length < 2) return [];
  const n = pts.length;
  const ptAt = (idx: number): CurvePoint => {
    if (idx < 0) return { x: 2 * pts[0].x - pts[1].x, y: 2 * pts[0].y - pts[1].y };
    if (idx >= n) return { x: 2 * pts[n - 1].x - pts[n - 2].x, y: 2 * pts[n - 1].y - pts[n - 2].y };
    return pts[idx];
  };
  const segs: CubicCurveSegment[] = [];
  for (let i = 0; i < n - 1; i++) {
    const p_1 = ptAt(i - 1);
    const p0 = ptAt(i);
    const p1 = ptAt(i + 1);
    const p2 = ptAt(i + 2);
    segs.push({
      p0,
      cp1: { x: p0.x + (p1.x - p_1.x) / 6, y: p0.y + (p1.y - p_1.y) / 6 },
      cp2: { x: p1.x - (p2.x - p0.x) / 6, y: p1.y - (p2.y - p0.y) / 6 },
      p1,
    });
  }
  return segs;
}

export function cubicSegmentsToSvgPath(segs: readonly CubicCurveSegment[]): string {
  if (segs.length === 0) return '';
  const cmds = [`M ${segs[0].p0.x.toFixed(1)} ${segs[0].p0.y.toFixed(1)}`];
  for (const s of segs) {
    cmds.push(
      `C ${s.cp1.x.toFixed(1)} ${s.cp1.y.toFixed(1)} ${s.cp2.x.toFixed(1)} ${s.cp2.y.toFixed(1)} ${s.p1.x.toFixed(1)} ${s.p1.y.toFixed(1)}`
    );
  }
  return cmds.join(' ');
}

/** Exact point & sub-segment split along Catmull-Rom cubic segments at normalized progress `u` (0..1). */
export function sampleCatmullRomCurve(segs: readonly CubicCurveSegment[], u01: number): {
  point: CurvePoint;
  partialSegs: CubicCurveSegment[];
} {
  if (segs.length === 0) return { point: { x: 0, y: 0 }, partialSegs: [] };
  const f = clamp(u01, 0, 1) * segs.length;
  const idx = Math.min(segs.length - 1, Math.floor(f));
  const t = clamp(f - idx, 0, 1);
  const seg = segs[idx];

  // De Casteljau split at `t` so stroked partial curve terminates strictly on the sampled point.
  const lerpPt = (a: CurvePoint, b: CurvePoint, u: number): CurvePoint => ({
    x: lerp(a.x, b.x, u),
    y: lerp(a.y, b.y, u),
  });
  const q0 = lerpPt(seg.p0, seg.cp1, t);
  const q1 = lerpPt(seg.cp1, seg.cp2, t);
  const q2 = lerpPt(seg.cp2, seg.p1, t);
  const r0 = lerpPt(q0, q1, t);
  const r1 = lerpPt(q1, q2, t);
  const point = lerpPt(r0, r1, t);

  const partialSegs = segs.slice(0, idx);
  if (t > 0.001) {
    partialSegs.push({ p0: seg.p0, cp1: q0, cp2: r0, p1: point });
  }
  return { point, partialSegs };
}
