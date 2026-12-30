import type {
  MeshRig2d,
  Rig2dParamDef,
  Rig2dRotationDeformer,
  Rig2dRotationKeyform,
  Rig2dVisibilityRange,
  Rig2dWarpDeformer,
} from '../types/motionDoc';

/**
 * v0.16.1 (Living 2.5D Phase 2): Cartesian blendshape deformer math.
 * Warp deformers interpolate a displaced control grid over 1-3 coupled
 * params (multilinear over the keyform corner set when complete, inverse-
 * distance blending otherwise) and evaluate a Catmull-Rom tensor surface.
 * Rotation deformers interpolate angle/offset/scale keyforms around a
 * pivot. Chains walk bottom-up: part vertex -> own deformer -> parents.
 * Everything is a pure function of the resolved param map (scrub-exact).
 */

export interface EvaluatedWarp {
  kind: 'warp';
  cols: number;
  rows: number;
  /** Displaced control points, flat [x, y] pairs, length cols*rows*2. */
  grid: Float32Array;
  opacityMul: number;
  drawOrderOffset: number;
}

export interface EvaluatedRotation {
  kind: 'rotation';
  angleRad: number;
  dx: number;
  dy: number;
  scaleX: number;
  scaleY: number;
  opacityMul: number;
  drawOrderOffset: number;
}

export type EvaluatedDeformer = EvaluatedWarp | EvaluatedRotation;

type ParamReader = (id: string) => number;

function paramRange(defs: Map<string, Rig2dParamDef>, id: string): number {
  const def = defs.get(id);
  if (!def) return 1;
  const span = Math.abs(def.max - def.min);
  return span > 1e-9 ? span : 1;
}

/**
 * Blend weights over keyforms for the current param values. When the
 * keyforms contain the complete multilinear corner set for the current
 * cell, returns exact multilinear weights; otherwise inverse-distance
 * weights (power 2) over all keyforms — deterministic and total.
 */
function blendWeights<T extends { paramValues: Record<string, number> }>(
  keyforms: readonly T[],
  paramIds: readonly string[],
  read: ParamReader,
  defs: Map<string, Rig2dParamDef>,
): Array<{ keyform: T; weight: number }> {
  const knots: Array<number[]> = paramIds.map((pid) => {
    const set = new Set<number>();
    for (const k of keyforms) {
      const v = k.paramValues[pid];
      if (v !== undefined) set.add(v);
    }
    return [...set].sort((a, b) => a - b);
  });
  const complete =
    knots.every((ks) => ks.length >= 1) &&
    keyforms.length >= Math.max(2, 2 ** paramIds.length) &&
    keyforms.length === knots.reduce((acc, ks) => acc * Math.max(1, ks.length), 1) &&
    paramIds.length <= 3;
  if (complete) {
    const cells = paramIds.map((pid, dim) => { void pid;
      const ks = knots[dim];
      const v = read(pid);
      let idx = 0;
      while (idx < ks.length - 2 && v > ks[idx + 1]) idx++;
      const lo = ks[idx];
      const hi = ks[Math.min(idx + 1, ks.length - 1)];
      const span = Math.abs(hi - lo);
      const f = span > 1e-12 ? Math.min(1, Math.max(0, (v - lo) / (hi - lo))) : 0;
      return { idx, f, lo, hi };
    });
    const weights: Array<{ keyform: T; weight: number }> = [];
    const corners = 2 ** paramIds.length;
    for (let mask = 0; mask < corners; mask++) {
      const want = paramIds.map((_pid, dim) => ((mask >> dim) & 1) === 1 ? cells[dim].hi : cells[dim].lo);
      const keyform = keyforms.find((k) => paramIds.every((pid, dim) => {
        const kv = k.paramValues[pid];
        return kv === undefined || Math.abs(kv - want[dim]) < 1e-9;
      }));
      if (!keyform) { weights.length = 0; break; }
      let w = 1;
      for (let dim = 0; dim < paramIds.length; dim++) w *= ((mask >> dim) & 1) === 1 ? cells[dim].f : 1 - cells[dim].f;
      weights.push({ keyform, weight: w });
    }
    if (weights.length === corners && weights.reduce((a, w) => a + w.weight, 0) > 1e-12) return weights;
  }
  // Inverse-distance fallback (also the path when knots are degenerate).
  const scored = keyforms.map((keyform) => {
    let d2 = 0;
    for (const pid of paramIds) {
      const kv = keyform.paramValues[pid];
      if (kv === undefined) continue;
      const dn = (read(pid) - kv) / paramRange(defs, pid);
      d2 += dn * dn;
    }
    return { keyform, d2 };
  });
  const exact = scored.find((s) => s.d2 < 1e-18);
  if (exact) return [{ keyform: exact.keyform, weight: 1 }];
  const raw = scored.map((s) => ({ keyform: s.keyform, weight: 1 / (s.d2 + 1e-9) }));
  const total = raw.reduce((a, w) => a + w.weight, 0) || 1;
  return raw.map((w) => ({ keyform: w.keyform, weight: w.weight / total }));
}

export function evaluateWarpDeformer(
  def: Rig2dWarpDeformer,
  read: ParamReader,
  defs: Map<string, Rig2dParamDef>,
): EvaluatedWarp {
  const blended = blendWeights(def.keyforms, def.paramIds, read, defs);
  const len = def.cols * def.rows * 2;
  const grid = new Float32Array(len);
  let opacityMul = 0;
  let drawOrderRaw = 0;
  for (const { keyform, weight } of blended) {
    const cp = keyform.controlPoints;
    for (let i = 0; i < len; i++) grid[i] += (cp[i] ?? 0) * weight;
    opacityMul += (keyform.opacityMul ?? 1) * weight;
    drawOrderRaw += (keyform.drawOrderOffset ?? 0) * weight;
  }
  return { kind: 'warp', cols: def.cols, rows: def.rows, grid, opacityMul, drawOrderOffset: Math.round(drawOrderRaw) };
}

export function evaluateRotationDeformer(
  def: Rig2dRotationDeformer,
  read: ParamReader,
  defs: Map<string, Rig2dParamDef>,
): EvaluatedRotation {
  const blended = blendWeights(def.keyforms, def.paramIds, read, defs);
  const mix = (pick: (k: Rig2dRotationKeyform) => number) =>
    blended.reduce((acc, { keyform, weight }) => acc + pick(keyform) * weight, 0);
  return {
    kind: 'rotation',
    angleRad: (mix((k) => k.angleDeg) * Math.PI) / 180,
    dx: mix((k) => k.dx),
    dy: mix((k) => k.dy),
    scaleX: mix((k) => k.scaleX),
    scaleY: mix((k) => k.scaleY),
    opacityMul: 1,
    drawOrderOffset: 0,
  };
}

/** Bottom-up deformer chain for a part: [own, parent, ..., root]. */
export function deformerChainFor(
  rig: MeshRig2d,
  deformerId: string | undefined,
): Array<{ type: 'warp'; def: Rig2dWarpDeformer } | { type: 'rotation'; def: Rig2dRotationDeformer }> {
  if (!deformerId) return [];
  const warps = rig.warpDeformers ?? [];
  const rotations = rig.rotationDeformers ?? [];
  const find = (id: string) => {
    const w = warps.find((d) => d.id === id);
    if (w) return { type: 'warp' as const, def: w };
    const r = rotations.find((d) => d.id === id);
    if (r) return { type: 'rotation' as const, def: r };
    return null;
  };
  const chain: Array<{ type: 'warp'; def: Rig2dWarpDeformer } | { type: 'rotation'; def: Rig2dRotationDeformer }> = [];
  const seen = new Set<string>();
  let cursor: string | undefined = deformerId;
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor);
    const entry = find(cursor);
    if (!entry) break;
    chain.push(entry);
    cursor = entry.def.parentDeformerId;
  }
  return chain;
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

/** Evaluate the displaced warp surface S(u, v) for a vertex in rest bounds. */
export function evaluateWarpSurface(warp: EvaluatedWarp, bounds: readonly [number, number, number, number], x: number, y: number): { x: number; y: number } {
  const [bx, by, bw, bh] = bounds;
  const u = bw > 0 ? Math.min(1, Math.max(0, (x - bx) / bw)) : 0;
  const v = bh > 0 ? Math.min(1, Math.max(0, (y - by) / bh)) : 0;
  const fx = u * (warp.cols - 1);
  const fy = v * (warp.rows - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const at = (cx: number, cy: number) => {
    const gx = Math.min(warp.cols - 1, Math.max(0, cx));
    const gy = Math.min(warp.rows - 1, Math.max(0, cy));
    const i = (gy * warp.cols + gx) * 2;
    return { x: warp.grid[i] ?? x, y: warp.grid[i + 1] ?? y };
  };
  const row = (cy: number) => {
    const a = at(x0 - 1, cy);
    const b = at(x0, cy);
    const c = at(x0 + 1, cy);
    const d = at(x0 + 2, cy);
    return { x: catmullRom(a.x, b.x, c.x, d.x, tx), y: catmullRom(a.y, b.y, c.y, d.y, tx) };
  };
  const r0 = row(y0 - 1);
  const r1 = row(y0);
  const r2 = row(y0 + 1);
  const r3 = row(y0 + 2);
  return {
    x: catmullRom(r0.x, r1.x, r2.x, r3.x, ty),
    y: catmullRom(r0.y, r1.y, r2.y, r3.y, ty),
  };
}

export function applyEvaluatedDeformer(
  x: number,
  y: number,
  entry: { type: 'warp'; def: Rig2dWarpDeformer } | { type: 'rotation'; def: Rig2dRotationDeformer },
  evaluated: EvaluatedDeformer,
): { x: number; y: number } {
  if (entry.type === 'warp') {
    return evaluateWarpSurface(evaluated as EvaluatedWarp, entry.def.bounds, x, y);
  }
  const rot = evaluated as EvaluatedRotation;
  const [px, py] = entry.def.pivot;
  const sx = (x - px) * rot.scaleX;
  const sy = (y - py) * rot.scaleY;
  const cos = Math.cos(rot.angleRad);
  const sin = Math.sin(rot.angleRad);
  return { x: px + sx * cos - sy * sin + rot.dx, y: py + sx * sin + sy * cos + rot.dy };
}

/**
 * Cel-swap visibility factor in [0, 1]. Ranges are inclusive at min,
 * exclusive (or inclusive with maxInclusive) at max; feather softens the
 * edges linearly in param units. feather: 0 = razor-sharp 0/1 snap.
 */
export function rig2dVisibilityRangeFactor(value: number, range: Rig2dVisibilityRange): number {
  const feather = Math.max(0, range.feather ?? 0);
  let f = 1;
  if (range.min !== undefined) {
    if (feather <= 0) f = value >= range.min ? f : 0;
    else f = Math.min(f, Math.min(1, Math.max(0, (value - (range.min - feather)) / feather)));
  }
  if (range.max !== undefined) {
    if (feather <= 0) {
      const inside = range.maxInclusive === false ? value < range.max : value <= range.max;
      f = inside ? f : 0;
    } else {
      const edge = range.maxInclusive === false ? range.max : range.max + feather;
      f = Math.min(f, Math.min(1, Math.max(0, (edge - value) / feather)));
    }
  }
  return f;
}

export function rig2dPartVisibilityFactor(
  ranges: readonly Rig2dVisibilityRange[] | undefined,
  read: ParamReader,
): number {
  if (!ranges || ranges.length === 0) return 1;
  let f = 1;
  for (const range of ranges) f = Math.min(f, rig2dVisibilityRangeFactor(read(range.paramId), range));
  return f;
}
