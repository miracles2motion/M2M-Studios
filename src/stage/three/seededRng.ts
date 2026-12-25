/**
 * Seeded PRNG seam for the Layer-2 ink engines (v0.14.19).
 *
 * One canonical `mulberry32` lives in `src/engine3d/rng.ts` (integer-only
 * maths, identical sequences in every browser, zero `Math.random`). This
 * module re-exports it with the spec's `(seed = 1)` default so `char3d.ts`
 * and `inkAtmosphere3d.ts` draw all procedural variation from explicit
 * document seeds — the same `(seed, index)` always yields the same stream,
 * which is what keeps renders bit-identical across Stage, export and CLI.
 */
import { mulberry32 as engineMulberry32 } from '../../engine3d/rng';

export function mulberry32(seed = 1): () => number {
  return engineMulberry32(seed);
}
