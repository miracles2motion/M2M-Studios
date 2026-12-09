/**
 * Milestone B (Phase 5 item 10): core non-destructive `vectorModifiers[]` stack.
 *
 * Modifiers evaluate at frame time `t` from the untouched base path and never
 * mutate authored geometry (`vectorPrimitive` / `vectorPathData` stay intact).
 * Results are memoized in a small dirty-hash cache keyed by
 * path + modifier JSON + quantized time, so static frames never re-run CSG.
 * All evaluation is deterministic in `t`; twist-free where applicable (paper.js
 * normalizes winding on boolean/offset output, mirrors preserve subpath
 * order, and boil only displaces along deterministic seeded noise).
 */

import type { StageLayer, VectorModifier } from '../types/motionDoc';
import {
  createVectorGeometry,
  flipVectorPath,
  compoundVectorPaths,
  rotateVectorPath,
  roundVectorCorners,
  transformVectorPath,
  parseVectorViewBox,
} from './pathEditing';
import { booleanVectorPaths, offsetVectorPath } from './booleanGeometry';
import { roughenVectorPath } from './pathEditing';

const modifierCache = new Map<string, string>();
const MODIFIER_CACHE_BUDGET = 128;

export function clearVectorModifierCache(): void {
  modifierCache.clear();
}

export function vectorModifierCacheSize(): number {
  return modifierCache.size;
}

function hashModifier(mod: VectorModifier): string {
  switch (mod.kind) {
    case 'liveBoolean':
      return `bool:${mod.operation}:${mod.operandX},${mod.operandY},${mod.operandScale}:${mod.operandPathData ?? ''}`;
    case 'mirror':
      return `mirror:${mod.axis}`;
    case 'roundCorners':
      return `round:${mod.radius}`;
    case 'offsetPath':
      return `offset:${mod.distance}`;
    case 'sketchBoil':
      return `boil:${mod.boilFps},${mod.amount},${mod.seed}`;
    default:
      return `unknown:${(mod as { kind: string }).kind}`;
  }
}

function activeModifiers(layer: Pick<StageLayer, 'vectorModifiers'>): VectorModifier[] {
  return (layer.vectorModifiers ?? []).filter((mod) => mod.enabled !== false);
}

function quantizedBoilStep(layer: Pick<StageLayer, 'vectorModifiers'>, timeSec: number): number {
  const boil = activeModifiers(layer).find((mod) => mod.kind === 'sketchBoil');
  if (!boil) return 0;
  const fps = Math.min(24, Math.max(1, Math.round(boil.boilFps)));
  return Math.floor(Math.max(0, timeSec) * fps);
}

/** Dirty-hash cache key: base path + modifier hashes + viewBox + boil step. */
export function vectorModifierCacheKey(
  base: string,
  layer: Pick<StageLayer, 'vectorModifiers'>,
  viewBox: string,
  timeSec: number
): string {
  const mods = activeModifiers(layer);
  const step = quantizedBoilStep(layer, timeSec);
  return `${base}|${viewBox}|${step}|${mods.map(hashModifier).join(';')}`;
}

function placeOperand(operand: string, mod: VectorModifier, viewBox: string): string {
  const box = parseVectorViewBox(viewBox);
  const item = createVectorGeometry(operand);
  const bounds = item.bounds;
  if (!bounds || !Number.isFinite(bounds.width) || bounds.width <= 0) return operand;
  const s = Math.min(8, Math.max(0.05, mod.operandScale ?? 1));
  const cx = box.minX + (Math.min(200, Math.max(-100, mod.operandX ?? 50)) / 100) * box.width;
  const cy = box.minY + (Math.min(200, Math.max(-100, mod.operandY ?? 50)) / 100) * box.height;
  return transformVectorPath(operand, [s, 0, 0, s, cx - bounds.center.x * s, cy - bounds.center.y * s]);
}

function applyOne(base: string, mod: VectorModifier, viewBox: string, boilSeed: number): string {
  try {
    switch (mod.kind) {
      case 'liveBoolean': {
        if (!mod.operandPathData?.trim()) return base;
        const operand = placeOperand(mod.operandPathData, mod, viewBox);
        return booleanVectorPaths(base, operand, mod.operation ?? 'union');
      }
      case 'mirror': {
        if ((mod.axis ?? 'x') === 'radial') {
          return compoundVectorPaths([base, rotateVectorPath(base, viewBox, 180)]);
        }
        return flipVectorPath(base, viewBox, (mod.axis ?? 'x') === 'y' ? 'vertical' : 'horizontal');
      }
      case 'roundCorners':
        return roundVectorCorners(base, Math.max(0, mod.radius ?? 0));
      case 'offsetPath':
        return offsetVectorPath(base, mod.distance ?? 0);
      case 'sketchBoil': {
        const box = parseVectorViewBox(viewBox);
        const roughness = Math.min(1, Math.max(0, (mod.amount ?? 0) / 10));
        if (roughness <= 0.001) return base;
        return roughenVectorPath(base, roughness, (Math.round(mod.seed ?? 1) || 1) + boilSeed * 7919, box.width);
      }
      default:
        return base;
    }
  } catch {
    return base;
  }
}

/**
 * Apply the layer's enabled modifier stack to `base` (non-destructive).
 * Time only matters for `sketchBoil`, which steps deterministically at
 * `boilFps`; every other modifier is time-invariant and shares one cache entry.
 */
export function applyVectorModifiers(
  base: string,
  layer: Pick<StageLayer, 'vectorModifiers'>,
  viewBox: string,
  timeSec = 0
): string {
  if (!base.trim()) return base;
  const mods = activeModifiers(layer);
  if (mods.length === 0) return base;
  const key = vectorModifierCacheKey(base, layer, viewBox, timeSec);
  const cached = modifierCache.get(key);
  if (cached !== undefined) return cached;
  const step = quantizedBoilStep(layer, timeSec);
  let out = base;
  for (const mod of mods) out = applyOne(out, mod, viewBox, step);
  if (modifierCache.size >= MODIFIER_CACHE_BUDGET) {
    const oldest = modifierCache.keys().next().value;
    if (oldest !== undefined) modifierCache.delete(oldest);
  }
  modifierCache.set(key, out);
  return out;
}
