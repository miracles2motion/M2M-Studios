import type { VectorBrush } from '../types/motionDoc';

/**
 * v0.16.0 (Living 2.5D Phase 1): deterministic procedural brush grain.
 *
 * Pure per-pixel evaluator over RGBA rasters (the Canvas2D fallback path;
 * the pooled WebGL2 compositor runs the equivalent fragment math when a GL
 * context is live). All randomness derives from integer lattice hashes of
 * (grainSeed, boilStep) — no Math.random, no wall clock — so any frame is a
 * pure function of (brush, timeSec) and scrubbing is pixel-exact.
 */

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** Mulberry32-style integer hash → [0,1). Tileable flags wrap the lattice. */
function latticeHash(ix: number, iy: number, seed: number, period: number): number {
  let x = ix;
  let y = iy;
  if (period > 0) {
    x = ((ix % period) + period) % period;
    y = ((iy % period) + period) % period;
  }
  let h = (seed | 0) ^ Math.imul(x + 0x9e3779b9, 0x85ebca6b) ^ Math.imul(y + 0xc2b2ae35, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

const smoothstep01 = (v: number): number => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};

/** One octave of tileable value noise over [0,1)² with `period` cells per axis. */
function valueNoise(u: number, v: number, period: number, seed: number): number {
  const fx = u * period;
  const fy = v * period;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = smoothstep01(fx - ix);
  const ty = smoothstep01(fy - iy);
  const a = latticeHash(ix, iy, seed, period);
  const b = latticeHash(ix + 1, iy, seed, period);
  const c = latticeHash(ix, iy + 1, seed, period);
  const d = latticeHash(ix + 1, iy + 1, seed, period);
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
}

/** 2-octave deterministic grain field in [0,1) for a tileable square tile. */
export function brushGrainField(
  grainScale: number,
  seed: number,
  boilStep: number,
  px: number,
): Float32Array {
  const size = Math.max(4, Math.round(px));
  const out = new Float32Array(size * size);
  const basePeriod = Math.max(2, Math.round(4 * Math.max(0.5, grainScale)));
  const combinedSeed = (seed | 0) ^ Math.imul(boilStep + 1, 0x9e3779b9);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n1 = valueNoise(u, v, basePeriod, combinedSeed);
      const n2 = valueNoise(u, v, basePeriod * 2, combinedSeed ^ 0x51ab);
      out[y * size + x] = 0.62 * n1 + 0.38 * n2;
    }
  }
  return out;
}

/** Cel line-boil time bucket: which deterministic grain frame applies at t. */
export function brushBoilStep(brush: VectorBrush, timeSec: number): number {
  if (!(brush.boilFps > 0)) return 0;
  return Math.max(0, Math.floor(Math.max(0, timeSec) * brush.boilFps));
}

const BAYER4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

const TILE_PX = 128;
const grainTileCache = new Map<string, Float32Array>();
const GRAIN_CACHE_MAX = 24;

export function getBrushGrainTile(brush: VectorBrush, boilStep: number): Float32Array {
  const key = `${brush.kind}|${brush.grainScale}|${brush.grainSeed}|${boilStep}`;
  const hit = grainTileCache.get(key);
  if (hit) return hit;
  const field = brushGrainField(brush.grainScale, brush.grainSeed, boilStep, TILE_PX);
  grainTileCache.set(key, field);
  if (grainTileCache.size > GRAIN_CACHE_MAX) {
    const oldest = grainTileCache.keys().next().value;
    if (oldest) grainTileCache.delete(oldest);
  }
  return field;
}

/**
 * Apply the brush grain to an RGBA raster. Returns a NEW Uint8ClampedArray
 * (identity copy for cleanInk). Edge = pixels with 0 < alpha < 250 or next
 * to a different alpha — interior stays solid so ink bodies never dissolve.
 */
export function applyBrushToPixels(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  brush: VectorBrush,
  timeSec: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src);
  if (brush.kind === 'cleanInk' || brush.grainAmount <= 0 || width <= 0 || height <= 0) return out;
  const boilStep = brushBoilStep(brush, timeSec);
  const grain = getBrushGrainTile(brush, boilStep);
  const amount = clamp01(brush.grainAmount);
  const alphaAt = (x: number, y: number): number => out[(y * width + x) * 4 + 3];
  const isEdge = (x: number, y: number): boolean => {
    const a = alphaAt(x, y);
    if (a === 0) return false;
    if (a < 250) return true;
    return (
      (x > 0 && alphaAt(x - 1, y) !== a) ||
      (x + 1 < width && alphaAt(x + 1, y) !== a) ||
      (y > 0 && alphaAt(x, y - 1) !== a) ||
      (y + 1 < height && alphaAt(x, y + 1) !== a)
    );
  };
  const grainAt = (x: number, y: number): number =>
    grain[((y % TILE_PX) * TILE_PX) + (x % TILE_PX)] ?? 0.5;

  if (brush.kind === 'softAirbrush') {
    // Feather alpha edges (separable box blur on A), then fine stipple.
    const radius = Math.max(0, Math.min(12, Math.round(brush.edgeFeatherPx)));
    if (radius > 0) {
      const tmp = new Float32Array(width * height);
      const srcA = new Float32Array(width * height);
      for (let i = 0; i < width * height; i++) srcA[i] = src[i * 4 + 3];
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          let sum = 0; let cnt = 0;
          for (let dx = -radius; dx <= radius; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= width) continue;
            sum += srcA[y * width + xx]; cnt++;
          }
          tmp[y * width + x] = sum / Math.max(1, cnt);
        }
      }
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          let sum = 0; let cnt = 0;
          for (let dy = -radius; dy <= radius; dy++) {
            const yy = y + dy;
            if (yy < 0 || yy >= height) continue;
            sum += tmp[yy * width + x]; cnt++;
          }
          out[(y * width + x) * 4 + 3] = Math.round(sum / Math.max(1, cnt));
        }
      }
    }
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const o = (y * width + x) * 4;
        if (out[o + 3] === 0) continue;
        const stipple = 1 - amount * 0.35 * grainAt(x, y);
        out[o + 3] = Math.round(out[o + 3] * stipple);
      }
    }
    return out;
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!isEdge(x, y)) continue;
      const o = (y * width + x) * 4;
      const g = grainAt(x, y);
      if (brush.kind === 'dryCharcoal') {
        // Tooth erosion: thin outer pixels lose alpha by grain × amount.
        out[o + 3] = Math.round(out[o + 3] * (1 - amount * g));
      } else if (brush.kind === 'risographEdge') {
        // Ordered Bayer quantization of the outer edge + slight ink bleed.
        const bayer = BAYER4[((y & 3) * 4) + (x & 3)] / 16;
        const keep = bayer > amount * 0.55 ? 1 : 0.45;
        out[o + 3] = Math.round(out[o + 3] * keep * (1 - amount * 0.3 * g));
        const bleed = (g - 0.5) * amount * 10;
        out[o] = Math.max(0, Math.min(255, out[o] + bleed));
        out[o + 2] = Math.max(0, Math.min(255, out[o + 2] - bleed));
      }
    }
  }
  return out;
}
