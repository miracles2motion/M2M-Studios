import type { Material, Object3D } from 'three';
import type { ZodType } from 'zod';

export type Tier = 'low' | 'mid' | 'high';
export interface Budget { tris: number; instances: number; drawCalls: number }
export interface Lint { level: 'info' | 'warn'; path: string; msg: string }

export interface BuildCtx {
  seed: number;
  tier: Tier;
  rng: () => number; // seeded, 0..1
  lint: (l: Lint) => void;
  /** Material from the layer's material3d preset (the same code path Stage and Export use). */
  material: (colorHex: string) => Material;
}

/**
 * A generator turns clamped params into a three.js object. `schema` carries defaults and clamps, so a
 * parse never throws. `build` must be pure and seeded: no Math.random, no Date, no network.
 */
export interface Generator<P = unknown> {
  id: string;
  schema: ZodType<P>;
  budget: (p: P, tier: Tier) => Budget;
  build: (p: P, ctx: BuildCtx) => Object3D;
  lod?: (p: P, tier: Tier) => P;
}
