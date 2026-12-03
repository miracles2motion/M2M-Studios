import * as THREE from 'three';
import { z } from 'zod';
import { hex, num } from '../clamp';
import { cachedNets } from '../sdfCache';
import { netsToGeometry } from '../surfaceNets';
import { materialGraphPulse } from '../../stage/three/materialGraph3d';
import type { SdfOp } from '../sdf';
import type { Generator, Tier } from '../types';

/**
 * Organ SDFs (systems spec section 4.10). The heart is a smooth-union recipe of two ventricles, two atria, an apex
 * and the aorta, meshed by surface nets and cached by hash(recipe, res). Pulse is locked to BPM via materialGraph.
 * Only organ.heart ships in this pass. organ.brain and organ.lungs are not shipped.
 */

export const HEART_RES: Record<Tier, number> = { low: 32, mid: 40, high: 48 };

/** Fixed recipe. Units: about one unit tall. */
export const HEART_OPS: SdfOp[] = [
  { op: 'ellipsoid', c: [0.08, -0.05, 0], r: [0.22, 0.28, 0.2], blend: 0.12 }, // left ventricle
  { op: 'ellipsoid', c: [-0.1, -0.05, 0.02], r: [0.18, 0.24, 0.18], blend: 0.12 }, // right ventricle
  { op: 'sphere', c: [0.05, 0.3, 0], r: 0.14, blend: 0.1 }, // left atrium
  { op: 'sphere', c: [-0.12, 0.28, 0], r: 0.12, blend: 0.1 }, // right atrium
  { op: 'sphere', c: [0.1, -0.25, 0.05], r: 0.12, blend: 0.15 }, // apex
  { op: 'capsule', a: [0.05, 0.25, -0.05], b: [0.1, 0.5, -0.12], r: 0.08, blend: 0.08 }, // aorta
];

export const organSchema = z.object({
  scale: num(0.4, 2, 1),
  colour: hex('#B91C1C'),
  pulse: num(0, 1, 0.6),
});
export type OrganParams = z.infer<typeof organSchema>;

export function buildHeart(p: OrganParams, tier: Tier, material: (hex: string) => THREE.Material): THREE.Group {
  const group = new THREE.Group();
  group.name = 'organ-heart';
  const mesh = new THREE.Mesh(netsToGeometry(cachedNets(HEART_OPS, HEART_RES[tier], 1.4)), material(p.colour));
  mesh.name = 'heart-mesh';
  mesh.userData.sdfNormals = true; // outline keeps field-gradient normals
  group.add(mesh);
  group.userData.material = mesh.material;
  group.scale.setScalar(p.scale);
  return group;
}

/** Beat pulse: the heart swells about 6 percent on each beat. */
export function heartScale(t: number, bpm: number, base: number, amount: number): number {
  return base * (1 + amount * 0.06 * materialGraphPulse(t, 'beat', bpm));
}

const budgetMemo = new Map<Tier, { tris: number; instances: number; drawCalls: number }>();
function heartBudget(tier: Tier) {
  const hit = budgetMemo.get(tier);
  if (hit) return hit;
  const net = cachedNets(HEART_OPS, HEART_RES[tier], 1.4);
  const b = { tris: Math.ceil((net.indices.length / 3) * 1.02), instances: 0, drawCalls: 1 };
  budgetMemo.set(tier, b);
  return b;
}

const gen: Generator<OrganParams> = {
  id: 'organ',
  schema: organSchema,
  budget: (_p, tier) => heartBudget(tier),
  build(p, ctx) {
    const group = buildHeart(p, ctx.tier, ctx.material);
    const base = p.scale;
    const amount = p.pulse;
    group.userData.update = (t: number, bpm: number) => {
      group.scale.setScalar(heartScale(t, bpm, base, amount));
      const mat = group.userData.material as THREE.Material & { emissiveIntensity?: number };
      if (mat && 'emissiveIntensity' in mat) mat.emissiveIntensity = amount * materialGraphPulse(t, 'beat', bpm) * 0.35;
    };
    return group;
  },
};
export default gen;
