import * as THREE from 'three';
import { z } from 'zod';
import { num, oneOf } from '../clamp';
import type { Generator } from '../types';

/**
 * L-system turtle tree (Nature spec section 2). Wood is one merged geometry with bark colour per vertex.
 * Leaves are one InstancedMesh. Two draw calls per tree. Every count is capped, so the output is bounded.
 */

interface Seg { a: THREE.Vector3; b: THREE.Vector3; r0: number; r1: number }

export interface TurtleOpts {
  rng: () => number; iterations: number; angle: number; length: number;
  taper: number; trunkR: number; droop: number; maxSegs: number;
}

export function growTree(opts: TurtleOpts): { segs: Seg[]; tips: THREE.Vector3[] } {
  const { rng } = opts;
  const segs: Seg[] = [];
  const tips: THREE.Vector3[] = [];
  type Turtle = { pos: THREE.Vector3; dir: THREE.Vector3; r: number; len: number; depth: number };
  const stack: Turtle[] = [{ pos: new THREE.Vector3(), dir: new THREE.Vector3(0, 1, 0), r: opts.trunkR, len: opts.length, depth: 0 }];
  while (stack.length && segs.length < opts.maxSegs) {
    const t = stack.pop()!;
    const jitter = (rng() - 0.5) * 0.3;
    const dir = t.dir.clone().add(new THREE.Vector3(jitter, -opts.droop * t.depth * 0.05, (rng() - 0.5) * 0.3)).normalize();
    const end = t.pos.clone().addScaledVector(dir, t.len);
    const r1 = t.r * opts.taper;
    segs.push({ a: t.pos.clone(), b: end, r0: t.r, r1 });
    if (t.depth >= opts.iterations) { tips.push(end); continue; }
    const branches = t.depth === 0 ? 1 : 2 + (rng() < 0.3 ? 1 : 0);
    for (let i = 0; i < branches; i++) {
      const yaw = (i / branches) * Math.PI * 2 + rng() * 1.2;
      const tilt = opts.angle * (0.7 + rng() * 0.6);
      const axis = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw)).cross(dir);
      const nd = dir.clone().applyAxisAngle(axis.lengthSq() > 1e-9 ? axis.normalize() : new THREE.Vector3(1, 0, 0), tilt);
      stack.push({ pos: end, dir: nd, r: r1, len: t.len * (0.72 + rng() * 0.1), depth: t.depth + 1 });
    }
  }
  // Segments that were cut off by the cap still end in a tip, so leaves do not float in the middle of the tree.
  for (const t of stack) tips.push(t.pos.clone());
  return { segs, tips };
}

const SIDES = 6;
/** Triangles per segment: SIDES quads, two triangles each. */
export const WOOD_TRIS_PER_SEGMENT = SIDES * 2;

export function segsToGeometry(segs: Seg[], sides = SIDES): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [], col: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const dark = new THREE.Color('#4a2f1d'), light = new THREE.Color('#8a5a36');
  for (const s of segs) {
    const dir = s.b.clone().sub(s.a).normalize();
    const side = new THREE.Vector3().crossVectors(dir, Math.abs(dir.y) > 0.99 ? new THREE.Vector3(1, 0, 0) : up).normalize();
    const fwd = new THREE.Vector3().crossVectors(side, dir).normalize();
    const base = pos.length / 3;
    for (let ring = 0; ring < 2; ring++) {
      const c = ring ? s.b : s.a, r = ring ? s.r1 : s.r0;
      const colr = dark.clone().lerp(light, ring ? 0.7 : 0.3);
      for (let k = 0; k < sides; k++) {
        const ang = (k / sides) * Math.PI * 2;
        const p = c.clone().addScaledVector(side, Math.cos(ang) * r).addScaledVector(fwd, Math.sin(ang) * r);
        pos.push(p.x, p.y, p.z);
        col.push(colr.r, colr.g, colr.b);
      }
    }
    for (let k = 0; k < sides; k++) {
      const a = base + k, b = base + ((k + 1) % sides), c = a + sides, d = b + sides;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Season palettes from the Nature spec. Season changes colour and leaf count only, never structure. */
export const SEASON_PALETTE: Record<'spring' | 'summer' | 'autumn' | 'winter', string[]> = {
  spring: ['#86EFAC', '#4ADE80', '#F9A8D4'],
  summer: ['#16A34A', '#22C55E', '#15803D'],
  autumn: ['#F59E0B', '#EA580C', '#B45309'],
  winter: ['#E2E8F0', '#CBD5E1'],
};

/** Per-tier caps from the Nature spec section 8 (leaf instances, and segments as a proxy for detail). */
export const TREE_TIER = {
  low: { maxSegs: 120, leaves: 200 },
  mid: { maxSegs: 250, leaves: 500 },
  high: { maxSegs: 400, leaves: 1500 },
} as const;

export const treeSchema = z.object({
  kind: oneOf(['oak', 'bush'] as const, 'oak'),
  height: num(0.2, 1.5, 1),
  spread: num(0.3, 1.5, 1),
  density: num(0, 1, 0.6),
  season: oneOf(['spring', 'summer', 'autumn', 'winter'] as const, 'summer'),
  wind: num(0, 1, 0.4),
});
export type TreeParams = z.infer<typeof treeSchema>;

/** Internal knobs derived from the public params. The model never sees these. */
export function treeKnobs(p: TreeParams) {
  const bush = p.kind === 'bush';
  return {
    iterations: bush ? 3 : 5,
    angle: (bush ? 0.8 : 0.55) * p.spread,
    length: (bush ? 0.32 : 0.42) * p.height,
    droop: bush ? 0.1 : 0.3,
    trunkR: (bush ? 0.035 : 0.06) * p.height,
    // Spec 02 takes taper as an input but gives no value. 0.7 per level is a typical branch taper.
    // Without it r1 became NaN, so every segment radius was NaN. Covered by a finite-geometry test.
    taper: 0.7,
  };
}

const gen: Generator<TreeParams> = {
  id: 'tree',
  schema: treeSchema,
  budget: (p, tier) => {
    const cap = TREE_TIER[tier];
    const leafTris = 20; // icosahedron detail 0
    const leaves = Math.round(cap.leaves * p.density);
    return {
      tris: cap.maxSegs * WOOD_TRIS_PER_SEGMENT + leaves * leafTris,
      instances: leaves,
      drawCalls: 2,
    };
  },
  lod: (p, tier) => (tier === 'low' ? { ...p, density: Math.min(p.density, 0.5) } : p),
  build(p, ctx) {
    const cap = TREE_TIER[ctx.tier];
    const k = treeKnobs(p);
    const { segs, tips } = growTree({ rng: ctx.rng, ...k, maxSegs: cap.maxSegs });
    const wood = new THREE.Mesh(segsToGeometry(segs), ctx.material('#ffffff'));
    (wood.material as THREE.Material & { vertexColors?: boolean }).vertexColors = true;

    const group = new THREE.Group();
    group.add(wood);

    const leafCount = Math.round(cap.leaves * p.density);
    const palette = SEASON_PALETTE[p.season];
    if (leafCount > 0 && tips.length > 0) {
      // Curved botanical leaf blade (6 triangles, DoubleSide) replacing raw icosahedron polygons.
      const sLeaf = 0.16 * p.height;
      const leafGeo = new THREE.BufferGeometry();
      const verts = new Float32Array([
        0, 0, 0,
        -sLeaf * 0.45, sLeaf * 0.42, sLeaf * 0.08,
        0, sLeaf * 0.52, -sLeaf * 0.04,
        sLeaf * 0.45, sLeaf * 0.42, sLeaf * 0.08,
        -sLeaf * 0.32, sLeaf * 0.88, sLeaf * 0.14,
        sLeaf * 0.32, sLeaf * 0.88, sLeaf * 0.14,
        0, sLeaf * 1.25, sLeaf * 0.24,
      ]);
      const indices = [0, 1, 2, 0, 2, 3, 1, 4, 2, 2, 5, 3, 4, 6, 2, 2, 6, 5];
      leafGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
      leafGeo.setIndex(indices);
      leafGeo.computeVertexNormals();
      const leafMat = ctx.material('#ffffff');
      leafMat.side = THREE.DoubleSide;
      const leaves = new THREE.InstancedMesh(leafGeo, leafMat, leafCount);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), pos = new THREE.Vector3();
      const colour = new THREE.Color();
      for (let i = 0; i < leafCount; i++) {
        const tip = tips[i % tips.length];
        pos.set(tip.x + (ctx.rng() - 0.5) * 0.12, tip.y + (ctx.rng() - 0.5) * 0.08, tip.z + (ctx.rng() - 0.5) * 0.12);
        q.setFromEuler(new THREE.Euler(ctx.rng() * 3, ctx.rng() * 3, ctx.rng() * 3));
        const sc = 0.7 + ctx.rng() * 0.6;
        s.set(sc, sc, sc);
        m.compose(pos, q, s);
        leaves.setMatrixAt(i, m);
        colour.set(palette[Math.floor(ctx.rng() * palette.length)]);
        leaves.setColorAt(i, colour);
      }
      leaves.instanceMatrix.needsUpdate = true;
      if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
      group.add(leaves);
    }
    return group;
  },
};
export default gen;
