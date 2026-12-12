/**
 * Vector motion channels (Phase B / R3.5).
 *
 * Four channels that were previously static or missing:
 *   - dash offset animation (a dashed path marches, flows or draws itself)
 *   - mask reveal (the clip path is uncovered by a moving edge)
 *   - per-node keys (one path node moves while the rest holds)
 *   - gradient stop animation (a stop sweeps or fades)
 *
 * Every channel is a pure function of beat progress, so Stage and export agree
 * and seeking is deterministic. Every channel is opt-in: an absent field means
 * the legacy static value, so existing projects decode and render unchanged.
 */
import svgpath from 'svgpath';
import type { StageLayer, VectorPaint } from '../types/motionDoc';
import { parseVectorViewBox } from './pathEditing';

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** Ease used by every channel: smoothstep, matching the studio's default feel. */
function ease(t: number): number {
  const u = clamp01(t);
  return u * u * (3 - 2 * u);
}

/**
 * Dash offset at this instant. `progress` is beat progress in [0, 1].
 * Returns the authored offset when no animation is set.
 */
export function resolveDashOffset(layer: StageLayer, progress: number): number {
  const from = layer.vectorDashOffset ?? 0;
  const to = layer.vectorDashOffsetTo;
  if (to === undefined || to === from) return from;
  return from + (to - from) * ease(progress);
}

export interface MaskRevealRect {
  /** Fraction of the viewBox revealed, 0..1. */
  fraction: number;
  /** Which edge the reveal grows from. */
  direction: 'left' | 'right' | 'up' | 'down' | 'wipe';
}

/**
 * Mask reveal state at this instant. Returns null when the layer has no reveal,
 * so callers keep the legacy whole-mask path.
 */
export function resolveMaskReveal(layer: StageLayer, progress: number): MaskRevealRect | null {
  const mode = layer.vectorMaskReveal ?? 'none';
  if (mode === 'none') return null;
  const start = clamp01(layer.vectorMaskRevealStart ?? 0);
  const end = clamp01(layer.vectorMaskRevealEnd ?? 1);
  const span = end - start;
  const fraction = span <= 0 ? (progress >= start ? 1 : 0) : clamp01((progress - start) / span);
  return { fraction: ease(fraction), direction: mode };
}

/**
 * Per-node displacement at this instant, keyed by node index.
 * Returns null when the layer has no node keys, so callers skip the work.
 */
export function resolveNodeKeys(
  layer: StageLayer,
  progress: number
): Record<string, { dx: number; dy: number }> | null {
  const keys = layer.vectorNodeKeys;
  if (!keys) return null;
  const indexes = Object.keys(keys);
  if (indexes.length === 0) return null;
  const e = ease(progress);
  const out: Record<string, { dx: number; dy: number }> = {};
  for (const index of indexes) {
    const key = keys[index];
    const dxTo = key.dxTo ?? key.dx;
    const dyTo = key.dyTo ?? key.dy;
    out[index] = {
      dx: key.dx + (dxTo - key.dx) * e,
      dy: key.dy + (dyTo - key.dy) * e,
    };
  }
  return out;
}

/**
 * Gradient stops at this instant. A stop with `offsetTo` sweeps from `offset`
 * to `offsetTo`; one with `opacityTo` fades. Stops without either are returned
 * untouched, so a static gradient is byte-identical to before.
 */
export function resolveAnimatedStops(
  paint: VectorPaint,
  progress: number
): Array<{ offset: number; color: string; opacity: number }> {
  const base =
    paint.stops && paint.stops.length >= 2
      ? [...paint.stops].sort((a, b) => a.offset - b.offset)
      : [
          { offset: 0, color: paint.color, opacity: 1 },
          { offset: 1, color: paint.secondaryColor || paint.color, opacity: 1 },
        ];
  const e = ease(progress);
  return base.map((stop) => {
    const offsetTo = (stop as { offsetTo?: number }).offsetTo;
    const opacityTo = (stop as { opacityTo?: number }).opacityTo;
    return {
      offset: offsetTo === undefined ? stop.offset : stop.offset + (offsetTo - stop.offset) * e,
      color: stop.color,
      opacity: opacityTo === undefined ? stop.opacity : stop.opacity + (opacityTo - stop.opacity) * e,
    };
  });
}

/**
 * Apply per-node keys to a path, returning the displaced path data.
 *
 * Node indexes follow the same numbering as `vectorNodeTypes`: the order the
 * path's own commands appear in. Each node is displaced by its own delta, so a
 * single corner can lift while the rest of the path holds. Returns the input
 * unchanged when there is nothing to apply, so callers can call it blindly.
 */
export function applyNodeKeys(pathData: string, keys: Record<string, { dx: number; dy: number }> | null): string {
  if (!keys || !pathData) return pathData;
  const indexes = Object.keys(keys);
  if (indexes.length === 0) return pathData;
  try {
    // svgpath's `iterate` hands back the segment's *start* point, not its end,
    // so the endpoint is read from the segment itself. Only the endpoint moves;
    // control points keep their authored shape so the curve bends rather than
    // translating. `Z` has no coordinates and is skipped.
    let nodeIndex = 0;
    const moved = svgpath(pathData)
      .abs()
      .iterate((segment) => {
        const key = keys[String(nodeIndex)];
        nodeIndex++;
        if (!key || segment.length < 3) return;
        segment[segment.length - 2] = Number(segment[segment.length - 2]) + key.dx;
        segment[segment.length - 1] = Number(segment[segment.length - 1]) + key.dy;
      })
      .round(4)
      .toString();
    // svgpath silently returns an empty string for input it cannot parse; a
    // render must never lose the path, so fall back to the base in that case.
    return moved || pathData;
  } catch {
    // A malformed path must never break a render; fall back to the base.
    return pathData;
  }
}

/**
 * SVG clip rect for a mask reveal, in viewBox units.
 * Returns null when the layer has no reveal, so callers keep the whole mask.
 */
export function maskRevealRect(
  layer: StageLayer,
  progress: number
): { x: number; y: number; width: number; height: number } | null {
  const reveal = resolveMaskReveal(layer, progress);
  if (!reveal) return null;
  const box = parseVectorViewBox(layer.vectorViewBox);
  const f = reveal.fraction;
  switch (reveal.direction) {
    case 'left':
      return { x: box.minX, y: box.minY, width: box.width * f, height: box.height };
    case 'right':
      return { x: box.minX + box.width * (1 - f), y: box.minY, width: box.width * f, height: box.height };
    case 'up':
      return { x: box.minX, y: box.minY + box.height * (1 - f), width: box.width, height: box.height * f };
    case 'down':
      return { x: box.minX, y: box.minY, width: box.width, height: box.height * f };
    case 'wipe':
      // Diagonal wipe: a tall rotated band sweeping across the box.
      return { x: box.minX - box.width + box.width * 2 * f, y: box.minY, width: box.width, height: box.height };
    default:
      return null;
  }
}

/** True when any channel on this layer is animated, so callers can skip work. */
export function hasAnimatedChannels(layer: StageLayer): boolean {
  if (layer.vectorDashOffsetTo !== undefined) return true;
  if ((layer.vectorMaskReveal ?? 'none') !== 'none') return true;
  if (layer.vectorNodeKeys && Object.keys(layer.vectorNodeKeys).length > 0) return true;
  const paints = [layer.vectorFill, layer.vectorStroke];
  return paints.some((paint) =>
    (paint?.stops ?? []).some(
      (stop) => (stop as { offsetTo?: number }).offsetTo !== undefined || (stop as { opacityTo?: number }).opacityTo !== undefined
    )
  );
}
