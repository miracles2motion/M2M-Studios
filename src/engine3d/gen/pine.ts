import * as THREE from 'three';
import { z } from 'zod';
import { hex, num, oneOf } from '../clamp';
import type { Generator } from '../types';

/** Tiered lathe profile from the Nature spec (section 2). Seven intervals, so 14 triangles per segment. */
export const PINE_PROFILE: [number, number][] = [[0.1, -1], [0.1, -0.55], [1, -0.55], [0.15, -0.1], [0.8, -0.1], [0.1, 0.35], [0.55, 0.35], [0, 1]];
export const PINE_TRIS_PER_SEGMENT = (PINE_PROFILE.length - 1) * 2;

/** One merged lathe geometry for a pine. Shared by the single asset and the forest scatter. */
export function buildPineGeometry(segments: number): THREE.BufferGeometry {
  const pts = PINE_PROFILE.map(([r, y]) => new THREE.Vector2(r, y));
  return new THREE.LatheGeometry(pts, Math.max(3, Math.round(segments)));
}

export const pineSchema = z.object({
  height: num(0.2, 1.5, 1),
  color: hex('#2F6B3A'),
  segments: num(6, 16, 16),
  season: oneOf(['spring', 'summer', 'autumn', 'winter'] as const, 'summer'),
});
export type PineParams = z.infer<typeof pineSchema>;

const gen: Generator<PineParams> = {
  id: 'pine',
  schema: pineSchema,
  budget: (p) => ({ tris: p.segments * PINE_TRIS_PER_SEGMENT, instances: 0, drawCalls: 1 }),
  lod: (p, tier) => ({ ...p, segments: Math.min(p.segments, tier === 'low' ? 8 : 16) }),
  build(p, ctx) {
    const mesh = new THREE.Mesh(buildPineGeometry(p.segments), ctx.material(p.color));
    mesh.scale.setScalar(p.height);
    const group = new THREE.Group();
    group.add(mesh);
    return group;
  },
};
export default gen;
