import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { z } from 'zod';
import { hex, num } from '../clamp';
import { mulberry32 } from '../rng';
import { materialGraphPulse } from '../../stage/three/materialGraph3d';
import type { Generator, Tier } from '../types';

/**
 * Branching vessel tree (systems spec section 4.10). Children split from their parent with Murray's law:
 * r_parent^3 = r_child1^3 + r_child2^3. For two equal children, r_child = r_parent / 2^(1/3).
 * The whole tree pulses on BPM (the radius swells from the root), read through materialGraph's beat clock.
 */

/** Maximum branching depth per tier. A requested depth above the cap is reduced and reported by lod(). */
export const DEPTH_CAP: Record<Tier, number> = { low: 3, mid: 5, high: 6 };
const SIDES = 6;

/** Murray's law for two equal children. Exported so tests can check the rule directly. */
export function murrayChildRadius(parent: number): number {
  return parent / Math.cbrt(2);
}

export const vesselsSchema = z.object({
  depth: num(2, 6, 4),
  spread: num(0.2, 0.9, 0.55),
  length: num(0.1, 0.6, 0.3),
  trunkRadius: num(0.02, 0.12, 0.06),
  color: hex('#B91C1C'),
  pulse: num(0, 1, 0.6),
  seed: num(0, 999999, 1),
});
export type VesselsParams = z.infer<typeof vesselsSchema>;

interface Segment { a: THREE.Vector3; b: THREE.Vector3; r: number }

/** Grows the tree. Depth-first, seeded jitter. Each parent makes two children with Murray radii. */
export function growVessels(p: VesselsParams, depth: number, rng: () => number): Segment[] {
  const segs: Segment[] = [];
  type Node = { pos: THREE.Vector3; dir: THREE.Vector3; r: number; len: number; level: number };
  const stack: Node[] = [{ pos: new THREE.Vector3(0, 0, 0), dir: new THREE.Vector3(0, 1, 0), r: p.trunkRadius, len: p.length, level: 0 }];
  while (stack.length) {
    const n = stack.pop()!;
    const end = n.pos.clone().addScaledVector(n.dir, n.len);
    segs.push({ a: n.pos.clone(), b: end, r: n.r });
    if (n.level >= depth - 1) continue;
    const cr = murrayChildRadius(n.r);
    for (const side of [-1, 1]) {
      const yaw = rng() * Math.PI * 2;
      const axis = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw)).cross(n.dir);
      if (axis.lengthSq() < 1e-9) axis.set(1, 0, 0);
      const tilt = p.spread * side * (0.8 + rng() * 0.4);
      const nd = n.dir.clone().applyAxisAngle(axis.normalize(), tilt).normalize();
      stack.push({ pos: end.clone(), dir: nd, r: cr, len: n.len * 0.78, level: n.level + 1 });
    }
  }
  return segs;
}

/** One merged, non-indexed-friendly tube mesh for all segments. Cylinders are open-ended, oriented a to b. */
export function vesselsGeometry(segs: Segment[]): THREE.BufferGeometry {
  const parts = segs.map((s) => {
    const len = s.a.distanceTo(s.b);
    const g = new THREE.CylinderGeometry(s.r * 0.8, s.r, len, SIDES, 1, true);
    g.translate(0, len / 2, 0);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), s.b.clone().sub(s.a).normalize());
    g.applyQuaternion(q);
    g.translate(s.a.x, s.a.y, s.a.z);
    return g;
  });
  const merged = mergeGeometries(parts, false) ?? parts[0];
  for (const g of parts) if (g !== merged) g.dispose();
  return merged;
}

export function buildVessels(p: VesselsParams, tier: Tier, material: (hex: string) => THREE.Material): THREE.Group {
  const rng = mulberry32(p.seed);
  const segs = growVessels(p, Math.min(p.depth, DEPTH_CAP[tier]), rng);
  const group = new THREE.Group();
  group.name = 'vessels';
  const mesh = new THREE.Mesh(vesselsGeometry(segs), material(p.color));
  mesh.name = 'vessels-tube';
  group.add(mesh);
  group.userData.material = mesh.material;
  return group;
}

/** Radial swell from the root, locked to BPM via the materialGraph beat clock. */
export function vesselsPulseScale(t: number, bpm: number, amount: number): number {
  return 1 + amount * 0.08 * materialGraphPulse(t, 'beat', bpm);
}

const gen: Generator<VesselsParams> = {
  id: 'vessels',
  schema: vesselsSchema,
  budget: (p, tier) => {
    // Segments are exactly 2^depth - 1; each open tube is SIDES quads, two triangles each. 2% margin.
    const segs = Math.pow(2, Math.min(p.depth, DEPTH_CAP[tier])) - 1;
    return { tris: Math.ceil(segs * SIDES * 2 * 1.02), instances: 0, drawCalls: 1 };
  },
  lod: (p, tier) => (p.depth > DEPTH_CAP[tier] ? { ...p, depth: DEPTH_CAP[tier] } : p),
  build(p, ctx) {
    const group = buildVessels(p, ctx.tier, ctx.material);
    const amount = p.pulse;
    group.userData.update = (t: number, bpm: number) => {
      group.scale.set(vesselsPulseScale(t, bpm, amount), 1, vesselsPulseScale(t, bpm, amount));
      const mat = group.userData.material as THREE.Material & { emissiveIntensity?: number };
      if (mat && 'emissiveIntensity' in mat) mat.emissiveIntensity = amount * materialGraphPulse(t, 'beat', bpm) * 0.4;
    };
    return group;
  },
};
export default gen;
