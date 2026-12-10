/**
 * Milestone C Slice C2b — deterministic procedural PBR material presets (WebGL2, zero-download).
 *
 * Seven presets (`brushedMetal`, `marble`, `woodGrain`, `concrete`, `wovenFabric`,
 * `frostedCeramic`, `anodizedNoise`) generate cached albedo / roughness / bump maps for
 * `Primitive3D` / `Extrude3D` / `Lathe3D` / `Sheet3D` parts. Stage and MP4 export share the
 * same `buildProceduralForegroundGroup` path, so both renderers stay in parity.
 *
 * Structure is deliberately split:
 * - `generateProceduralMaterialMaps` — pure pixel-array function (`Uint8ClampedArray`
 *   RGBA, no DOM, no `Math.random`, seeded value-noise/fbm from `engine3d/noise`).
 *   This is what Vitest exercises (jsdom has no canvas 2D context here).
 * - `proceduralMapsToCanvas` — thin canvas adapter used by `stage/three/materials3d.ts`
 *   to build Three `CanvasTexture`s (repeat wrapping) from the cached pixel arrays.
 *
 * Determinism: same `(preset, seed, size)` yields pixel-identical output in every browser.
 */

import { fbm, hash2 } from './noise';

export const PROCEDURAL_PBR_PRESETS = [
  'brushedMetal',
  'marble',
  'woodGrain',
  'concrete',
  'wovenFabric',
  'frostedCeramic',
  'anodizedNoise',
] as const;
export type ProceduralPbrPreset = (typeof PROCEDURAL_PBR_PRESETS)[number];

/** Bounded LRU capacity for cached `(preset, seed, size)` pixel maps. */
export const PROCEDURAL_MATERIAL_CACHE_CAPACITY = 16;

/** Default texture resolution used by the stage (low tier drops to 128). */
export const PROCEDURAL_MATERIAL_DEFAULT_SIZE = 256;

export interface ProceduralMaterialMaps {
  preset: ProceduralPbrPreset;
  seed: number;
  size: number;
  /** sRGB-ready detail albedo (light-biased so `material.color` tint stays true). */
  albedo: Uint8ClampedArray;
  /** Linear grayscale roughness (`R / 255` in `0..1`). */
  roughness: Uint8ClampedArray;
  /** Linear grayscale height for `bumpMap`. */
  bump: Uint8ClampedArray;
}

export function isProceduralPbrPreset(value: unknown): value is ProceduralPbrPreset {
  return (
    typeof value === 'string' && (PROCEDURAL_PBR_PRESETS as readonly string[]).includes(value)
  );
}

function normalizeSeed(seed: unknown): number {
  const n = typeof seed === 'number' && Number.isFinite(seed) ? Math.trunc(seed) : 1;
  return n >>> 0;
}

function normalizeSize(size: unknown): number {
  const n = typeof size === 'number' && Number.isFinite(size) ? Math.floor(size) : PROCEDURAL_MATERIAL_DEFAULT_SIZE;
  return Math.max(32, Math.min(512, n));
}

function saltForPreset(preset: ProceduralPbrPreset): number {
  return PROCEDURAL_PBR_PRESETS.indexOf(preset) * 101 + 7;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

/** FNV-1a over raw bytes. Stable across browsers; used for determinism tests. */
export function hashPixelArray(pixels: Uint8ClampedArray): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < pixels.length; i++) {
    h ^= pixels[i];
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

interface ShadeSample {
  r: number;
  g: number;
  b: number;
  rough: number;
  bump: number;
}

type ShadeFn = (u: number, v: number, x: number, y: number, s: number) => ShadeSample;

const TWO_PI = Math.PI * 2;

function shadeBrushedMetal(u: number, v: number, x: number, y: number, s: number): ShadeSample {
  // Horizontal brushing: variation runs fast across v, slow along u.
  const streak = fbm(u * 3, v * 140, s);
  const sheen = fbm(u * 24 + 40, v * 24, s + 11);
  const fine = hash2(x, y, s ^ 0x9e37);
  const tone = 208 + (streak - 0.5) * 72 + (sheen - 0.5) * 20 + (fine - 0.5) * 18;
  return {
    r: tone, g: tone, b: tone + 4,
    rough: clamp01(0.3 + (streak - 0.5) * 0.42 + (fine - 0.5) * 0.08),
    bump: clamp01(streak * 0.75 + sheen * 0.25),
  };
}

function shadeMarble(u: number, v: number, x: number, y: number, s: number): ShadeSample {
  const warp = fbm(u * 3, v * 3, s);
  const warp2 = fbm(u * 7 + 13, v * 7 + 29, s + 7);
  const t = u * 2.4 + v * 1.5 + warp * 3.4 + warp2 * 0.7;
  const veinCore = Math.pow(1 - Math.abs(Math.sin(t * Math.PI)), 7);
  const veinSoft = Math.pow(1 - Math.abs(Math.sin(t * Math.PI * 0.5 + 1.3)), 3) * 0.35;
  const cloud = fbm(u * 5 + 61, v * 5 + 61, s + 19);
  const vein = clamp01(veinCore + veinSoft);
  const shade = 236 - vein * 138 - (cloud - 0.5) * 26;
  void x; void y;
  return {
    r: shade, g: shade - vein * 6, b: shade - vein * 2,
    rough: clamp01(0.2 + vein * 0.3 + cloud * 0.12),
    bump: clamp01(vein * 0.75 + cloud * 0.25),
  };
}

function shadeWoodGrain(u: number, v: number, x: number, y: number, s: number): ShadeSample {
  const warp = fbm(u * 2.5, v * 2.5, s);
  const warpFine = fbm(u * 9 + 5, v * 9 + 5, s + 23);
  const g = u * 13 + warp * 7.5 + warpFine * 1.2;
  const ring = Math.pow(0.5 + 0.5 * Math.sin(g * TWO_PI), 1.6);
  const pore = hash2(x, y, s ^ 0x51f3);
  const light: [number, number, number] = [208, 168, 124];
  const dark: [number, number, number] = [118, 74, 42];
  const poreDarken = pore > 0.965 ? 34 : 0;
  return {
    r: light[0] + (dark[0] - light[0]) * ring - poreDarken,
    g: light[1] + (dark[1] - light[1]) * ring - poreDarken,
    b: light[2] + (dark[2] - light[2]) * ring - poreDarken * 0.8,
    rough: clamp01(0.46 + ring * 0.26 + (pore - 0.5) * 0.06),
    bump: clamp01(ring * 0.8 + warpFine * 0.2),
  };
}

function shadeConcrete(u: number, v: number, x: number, y: number, s: number): ShadeSample {
  const base = fbm(u * 8, v * 8, s);
  const fine = fbm(u * 48, v * 48, s + 31);
  const speck = hash2(x, y, s + 77);
  const pit = speck > 0.986 ? 58 : speck > 0.972 ? 26 : 0;
  const tone = 182 + (base - 0.5) * 46 + (fine - 0.5) * 28 - pit;
  return {
    r: tone, g: tone + 1, b: tone - 2,
    rough: clamp01(0.8 + (fine - 0.5) * 0.24 + (base - 0.5) * 0.1),
    bump: clamp01(base * 0.55 + fine * 0.45 - (pit / 255) * 0.8),
  };
}

function shadeWovenFabric(u: number, v: number, x: number, y: number, s: number): ShadeSample {
  const threads = 22;
  const slub = fbm(u * 6, v * 6, s);
  const over = (Math.floor(u * threads) + Math.floor(v * threads)) % 2 === 0;
  const phase = (over ? u : v) * threads * TWO_PI + slub * 2.2;
  const crown = 0.5 + 0.5 * Math.sin(phase);
  const gapShadow = over
    ? 0.5 + 0.5 * Math.sin(v * threads * TWO_PI)
    : 0.5 + 0.5 * Math.sin(u * threads * TWO_PI);
  const lit = 0.72 + 0.28 * crown * (0.55 + 0.45 * gapShadow);
  const tone = 218 * lit + (slub - 0.5) * 14;
  void x; void y;
  return {
    r: tone, g: tone - 2, b: tone - 5,
    rough: clamp01(0.86 + (1 - crown) * 0.1 + (slub - 0.5) * 0.06),
    bump: clamp01(crown * 0.8 + gapShadow * 0.2),
  };
}

function shadeFrostedCeramic(u: number, v: number, x: number, y: number, s: number): ShadeSample {
  const mottle = fbm(u * 4, v * 4, s);
  const glaze = fbm(u * 26, v * 26, s + 13);
  const pin = hash2(x, y, s ^ 0x2b11);
  const tone = 234 + (mottle - 0.5) * 13 + (glaze - 0.5) * 8 - (pin > 0.992 ? 22 : 0);
  return {
    r: tone, g: tone, b: tone + 2,
    rough: clamp01(0.3 + (glaze - 0.5) * 0.16 + (mottle - 0.5) * 0.06),
    bump: clamp01(glaze * 0.55 + mottle * 0.3 + pin * 0.15),
  };
}

function shadeAnodizedNoise(u: number, v: number, x: number, y: number, s: number): ShadeSample {
  const n = fbm(u * 5, v * 5, s);
  const n2 = fbm(u * 11 + 4, v * 11 + 4, s + 5);
  const grain = hash2(x, y, s ^ 0x77c9);
  return {
    r: 148 + n * 72 + (grain - 0.5) * 16,
    g: 152 + n2 * 62 + (grain - 0.5) * 16,
    b: 196 + (1 - n) * 44 + (grain - 0.5) * 16,
    rough: clamp01(0.28 + n * 0.26 + (grain - 0.5) * 0.06),
    bump: clamp01(n2 * 0.7 + grain * 0.3),
  };
}

const SHADERS: Record<ProceduralPbrPreset, ShadeFn> = {
  brushedMetal: shadeBrushedMetal,
  marble: shadeMarble,
  woodGrain: shadeWoodGrain,
  concrete: shadeConcrete,
  wovenFabric: shadeWovenFabric,
  frostedCeramic: shadeFrostedCeramic,
  anodizedNoise: shadeAnodizedNoise,
};

/**
 * Pure pixel-array generator. No DOM, no `Math.random` — safe to run in Vitest/jsdom.
 * Output arrays are `size * size * 4` RGBA (`A` always 255).
 */
export function generateProceduralMaterialMaps(
  preset: ProceduralPbrPreset,
  seed: number = 1,
  size: number = PROCEDURAL_MATERIAL_DEFAULT_SIZE,
): ProceduralMaterialMaps {
  if (!isProceduralPbrPreset(preset)) throw new Error(`Unknown procedural PBR preset: ${String(preset)}`);
  const s = normalizeSeed(seed);
  const n = normalizeSize(size);
  const salt = (saltForPreset(preset) + s) >>> 0;
  const shade = SHADERS[preset];
  const albedo = new Uint8ClampedArray(n * n * 4);
  const roughness = new Uint8ClampedArray(n * n * 4);
  const bump = new Uint8ClampedArray(n * n * 4);
  for (let y = 0; y < n; y++) {
    const v = y / n;
    for (let x = 0; x < n; x++) {
      const u = x / n;
      const sample = shade(u, v, x, y, salt);
      const i = (y * n + x) * 4;
      albedo[i] = clampByte(sample.r);
      albedo[i + 1] = clampByte(sample.g);
      albedo[i + 2] = clampByte(sample.b);
      albedo[i + 3] = 255;
      const roughByte = clampByte(sample.rough * 255);
      roughness[i] = roughByte;
      roughness[i + 1] = roughByte;
      roughness[i + 2] = roughByte;
      roughness[i + 3] = 255;
      const bumpByte = clampByte(sample.bump * 255);
      bump[i] = bumpByte;
      bump[i + 1] = bumpByte;
      bump[i + 2] = bumpByte;
      bump[i + 3] = 255;
    }
  }
  return { preset, seed: s, size: n, albedo, roughness, bump };
}

const proceduralCache = new Map<string, ProceduralMaterialMaps>();

function cacheKey(preset: ProceduralPbrPreset, seed: number, size: number): string {
  return `${preset}|${normalizeSeed(seed)}|${normalizeSize(size)}`;
}

/**
 * Cached generator. Cache hits return the *same* `ProceduralMaterialMaps` reference;
 * the cache is a bounded LRU capped at `PROCEDURAL_MATERIAL_CACHE_CAPACITY` entries.
 */
export function getProceduralMaterialMaps(
  preset: ProceduralPbrPreset,
  seed: number = 1,
  size: number = PROCEDURAL_MATERIAL_DEFAULT_SIZE,
): ProceduralMaterialMaps {
  const key = cacheKey(preset, seed, size);
  const hit = proceduralCache.get(key);
  if (hit) {
    // Refresh recency for LRU order.
    proceduralCache.delete(key);
    proceduralCache.set(key, hit);
    return hit;
  }
  const maps = generateProceduralMaterialMaps(preset, seed, size);
  proceduralCache.set(key, maps);
  while (proceduralCache.size > PROCEDURAL_MATERIAL_CACHE_CAPACITY) {
    const oldest = proceduralCache.keys().next();
    if (oldest.done) break;
    proceduralCache.delete(oldest.value);
  }
  return maps;
}

/** Test helper: empties the module-level LRU cache. */
export function clearProceduralMaterialCache(): void {
  proceduralCache.clear();
}

/** Current number of cached `(preset, seed, size)` entries. */
export function proceduralMaterialCacheSize(): number {
  return proceduralCache.size;
}

/**
 * Thin canvas adapter: paints one RGBA pixel array into a `<canvas>`.
 * Returns `null` outside a DOM runtime (jsdom without canvas, SSR) — callers
 * in `stage/three/materials3d.ts` skip map attachment in that case.
 */
export function proceduralMapsToCanvas(
  pixels: Uint8ClampedArray,
  size: number,
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels), size, size), 0, 0);
  return canvas;
}
