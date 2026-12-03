import * as THREE from 'three';
import { z } from 'zod';
import { num, oneOf, hex } from '../clamp';
import type { Generator } from '../types';

/** Lathe profiles as [radius, height] pairs, from base to stem tip. Point counts drive the budget. */
export const FRUIT_PROFILES: Record<'apple' | 'pear' | 'orange', [number, number][]> = {
  apple: [[0, -0.85], [0.35, -0.9], [0.7, -0.7], [0.92, -0.3], [1, 0.1], [0.9, 0.55], [0.6, 0.8], [0.25, 0.72], [0, 0.55]],
  pear: [[0, -1], [0.4, -0.98], [0.75, -0.8], [0.95, -0.45], [0.85, -0.1], [0.6, 0.2], [0.42, 0.55], [0.3, 0.85], [0.08, 1]],
  orange: [[0, -0.95], [0.45, -0.92], [0.8, -0.7], [0.97, -0.3], [1, 0.05], [0.95, 0.5], [0.7, 0.85], [0.3, 0.97], [0, 0.95]],
};

/** Fixed tessellation of the stem tube (8 tubular x 8 radial). */
const STEM_TRIS = 8 * 8 * 2;

/** The leaf shape is constant, so its real triangle count is measured once instead of guessed. */
const LEAF_TRIS: number = (() => {
  const s = new THREE.Shape();
  s.moveTo(0, 0); s.bezierCurveTo(0.1, 0.12, 0.3, 0.12, 0.4, 0); s.bezierCurveTo(0.3, -0.12, 0.1, -0.12, 0, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: false });
  return g.index ? g.index.count / 3 : g.attributes.position.count / 3;
})();

export const fruitSchema = z.object({
  kind: oneOf(['apple', 'pear', 'orange'] as const, 'apple'),
  color: hex('#E11D48'),
  wobble: num(0, 0.15, 0.04),
  stem: num(0, 1, 1),
  leaf: num(0, 1, 1),
  segments: num(12, 64, 40),
});
export type FruitParams = z.infer<typeof fruitSchema>;

const gen: Generator<FruitParams> = {
  id: 'fruit',
  schema: fruitSchema,
  budget: (p) => ({
    tris: p.segments * (FRUIT_PROFILES[p.kind].length - 1) * 2 + (p.stem > 0 ? STEM_TRIS : 0) + (p.leaf > 0 ? LEAF_TRIS : 0),
    instances: 0,
    drawCalls: 1 + (p.stem > 0 ? 1 : 0) + (p.leaf > 0 ? 1 : 0),
  }),
  lod: (p, tier) => ({ ...p, segments: Math.min(p.segments, tier === 'low' ? 20 : tier === 'mid' ? 32 : 64) }),
  build(p, ctx) {
    const pts = FRUIT_PROFILES[p.kind].map(([r, y]) => new THREE.Vector2(r, y));
    const body = new THREE.LatheGeometry(pts, p.segments);
    // Seeded wobble along the radius, deterministic per vertex. Same seed gives the same vertices.
    const pos = body.attributes.position;
    const phase = ctx.rng() * Math.PI * 2;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const a = Math.atan2(z, x);
      const k = 1 + p.wobble * (Math.sin(a * 3 + phase) * 0.6 + Math.sin(a * 5 + y * 4 + phase * 2) * 0.4);
      pos.setXYZ(i, x * k, y, z * k);
    }
    body.computeVertexNormals();

    const group = new THREE.Group();
    group.add(new THREE.Mesh(body, new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.45 })));

    const top = FRUIT_PROFILES[p.kind][FRUIT_PROFILES[p.kind].length - 1][1];
    if (p.stem > 0) {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, top - 0.05, 0), new THREE.Vector3(0.03, top + 0.15, 0), new THREE.Vector3(0.12, top + 0.32, 0),
      ]);
      group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 8, 0.045 * p.stem, 8),
        new THREE.MeshStandardMaterial({ color: '#78350F', roughness: 0.8 })));
    }
    if (p.leaf > 0) {
      const s = new THREE.Shape();
      s.moveTo(0, 0); s.bezierCurveTo(0.1, 0.12, 0.3, 0.12, 0.4, 0); s.bezierCurveTo(0.3, -0.12, 0.1, -0.12, 0, 0);
      const leafGeo = new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: false });
      const leaf = new THREE.Mesh(leafGeo, new THREE.MeshStandardMaterial({ color: '#22C55E', roughness: 0.6 }));
      leaf.position.set(0.1, top + 0.25, 0);
      leaf.rotation.z = 0.5;
      group.add(leaf);
    }
    return group;
  },
};

export default gen;
