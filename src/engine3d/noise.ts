/**
 * Integer hash value noise (world-engine Phase B). Pure integer maths, so terrain heights are identical in
 * every browser for the same seed. No Math.random, no Date, no performance.now.
 */

export function hash2(x: number, y: number, s: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function vnoise(x: number, y: number, s: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

/** Fractal noise, 4 octaves, output roughly 0..1. */
export function fbm(x: number, y: number, s: number): number {
  let a = 1, f = 1, h = 0, norm = 0;
  for (let i = 0; i < 4; i++) {
    h += a * vnoise(x * f, y * f, s + i * 17);
    norm += a;
    a *= 0.5;
    f *= 2;
  }
  return h / norm;
}

export interface TerrainShape { seed: number; amp: number; scale: number }

/** Terrain height at (x, z). Tuned for a forest frame about 6 units wide. */
export function terrainHeight(x: number, z: number, shape: TerrainShape): number {
  return (fbm(x * shape.scale + 40, z * shape.scale + 40, shape.seed) - 0.5) * shape.amp;
}
