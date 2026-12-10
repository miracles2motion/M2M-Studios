import { describe, expect, it } from 'vitest';
import {
  PROCEDURAL_MATERIAL_CACHE_CAPACITY,
  PROCEDURAL_PBR_PRESETS,
  clearProceduralMaterialCache,
  generateProceduralMaterialMaps,
  getProceduralMaterialMaps,
  hashPixelArray,
  isProceduralPbrPreset,
  proceduralMapsToCanvas,
  proceduralMaterialCacheSize,
} from '../engine3d/proceduralMaterials';
import { material3dPresetSchema } from '../types/motionDoc';

const SIZE = 32;

function uniqueAlbedoColors(pixels: Uint8ClampedArray): number {
  const seen = new Set<number>();
  for (let i = 0; i < pixels.length; i += 4) {
    seen.add((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2]);
  }
  return seen.size;
}

function uniqueBytes(pixels: Uint8ClampedArray): number {
  const seen = new Set<number>();
  for (let i = 0; i < pixels.length; i += 4) seen.add(pixels[i]);
  return seen.size;
}

function roughStats(pixels: Uint8ClampedArray): { min: number; max: number; mean: number } {
  let min = 1;
  let max = 0;
  let sum = 0;
  const count = pixels.length / 4;
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i] / 255;
    if (r < min) min = r;
    if (r > max) max = r;
    sum += r;
  }
  return { min, max, mean: sum / count };
}

describe('Phase 6 C2b procedural PBR materials', () => {
  it('covers exactly the 7 specified presets including upgraded brushedMetal', () => {
    expect([...PROCEDURAL_PBR_PRESETS].sort()).toEqual(
      ['anodizedNoise', 'brushedMetal', 'concrete', 'frostedCeramic', 'marble', 'wovenFabric', 'woodGrain'].sort(),
    );
    for (const preset of PROCEDURAL_PBR_PRESETS) expect(isProceduralPbrPreset(preset)).toBe(true);
    expect(isProceduralPbrPreset('pixarSoftClay')).toBe(false);
    expect(isProceduralPbrPreset('nope')).toBe(false);
  });

  it('is deterministic: same preset + seed yields pixel-identical maps', () => {
    for (const preset of PROCEDURAL_PBR_PRESETS) {
      const a = generateProceduralMaterialMaps(preset, 7, SIZE);
      const b = generateProceduralMaterialMaps(preset, 7, SIZE);
      expect(hashPixelArray(a.albedo)).toBe(hashPixelArray(b.albedo));
      expect(hashPixelArray(a.roughness)).toBe(hashPixelArray(b.roughness));
      expect(hashPixelArray(a.bump)).toBe(hashPixelArray(b.bump));
      expect(a.size).toBe(SIZE);
      expect(a.seed).toBe(7);
    }
  });

  it('varies with seed and preset', () => {
    for (const preset of PROCEDURAL_PBR_PRESETS) {
      const a = generateProceduralMaterialMaps(preset, 1, SIZE);
      const b = generateProceduralMaterialMaps(preset, 2, SIZE);
      expect(hashPixelArray(a.albedo)).not.toBe(hashPixelArray(b.albedo));
      expect(hashPixelArray(a.roughness)).not.toBe(hashPixelArray(b.roughness));
    }
    const hashes = new Set(
      PROCEDURAL_PBR_PRESETS.map((p) => hashPixelArray(generateProceduralMaterialMaps(p, 1, SIZE).albedo)),
    );
    expect(hashes.size).toBe(PROCEDURAL_PBR_PRESETS.length);
  });

  it('each preset produces non-uniform albedo + roughness in 0..1 range', () => {
    for (const preset of PROCEDURAL_PBR_PRESETS) {
      const maps = generateProceduralMaterialMaps(preset, 3, SIZE);
      expect(maps.albedo.length).toBe(SIZE * SIZE * 4);
      expect(maps.roughness.length).toBe(SIZE * SIZE * 4);
      expect(maps.bump.length).toBe(SIZE * SIZE * 4);
      // Alpha channel stays opaque.
      for (let i = 3; i < maps.albedo.length; i += 4) expect(maps.albedo[i]).toBe(255);
      // Non-uniform detail in every channel (subtle finishes like brushed metal
      // intentionally compress dynamic range — non-uniformity, not contrast, is asserted).
      expect(uniqueAlbedoColors(maps.albedo)).toBeGreaterThan(8);
      expect(uniqueBytes(maps.roughness)).toBeGreaterThan(3);
      expect(uniqueBytes(maps.bump)).toBeGreaterThan(3);
      // Roughness is a true 0..1 grayscale signal (never flat black/white).
      const stats = roughStats(maps.roughness);
      expect(stats.min).toBeGreaterThanOrEqual(0);
      expect(stats.max).toBeLessThanOrEqual(1);
      expect(stats.max).toBeGreaterThan(stats.min);
      expect(stats.mean).toBeGreaterThan(0.05);
      expect(stats.mean).toBeLessThan(0.97);
    }
  });

  it('rejects unknown presets and clamps sizes', () => {
    expect(() => generateProceduralMaterialMaps('glossyVinylToy' as never, 1, SIZE)).toThrow();
    expect(generateProceduralMaterialMaps('marble', 1, 4).size).toBe(32);
    expect(generateProceduralMaterialMaps('marble', 1, 4096).size).toBe(512);
  });

  it('cache hits return the same reference and the LRU stays bounded', () => {
    clearProceduralMaterialCache();
    expect(proceduralMaterialCacheSize()).toBe(0);
    const first = getProceduralMaterialMaps('marble', 1, SIZE);
    expect(getProceduralMaterialMaps('marble', 1, SIZE)).toBe(first);
    expect(proceduralMaterialCacheSize()).toBe(1);
    // Fill past capacity with distinct keys; the original entry must be evicted.
    for (let seed = 2; seed <= PROCEDURAL_MATERIAL_CACHE_CAPACITY + 1; seed++) {
      getProceduralMaterialMaps('marble', seed, SIZE);
    }
    expect(proceduralMaterialCacheSize()).toBe(PROCEDURAL_MATERIAL_CACHE_CAPACITY);
    expect(getProceduralMaterialMaps('marble', 1, SIZE)).not.toBe(first);
    expect(proceduralMaterialCacheSize()).toBe(PROCEDURAL_MATERIAL_CACHE_CAPACITY);
    clearProceduralMaterialCache();
    expect(proceduralMaterialCacheSize()).toBe(0);
  });

  it('canvas adapter degrades to null without a 2d context (jsdom)', () => {
    const maps = generateProceduralMaterialMaps('concrete', 1, SIZE);
    // jsdom ships no canvas 2D context in this repo setup, so the pure
    // pixel arrays remain the testable surface and the adapter yields null.
    expect(proceduralMapsToCanvas(maps.albedo, maps.size)).toBeNull();
  });

  it('material3d enum parses all legacy values plus the 6 new presets', () => {
    const legacy = [
      'pixarSoftClay', 'glossyVinylToy', 'brushedMetal', 'frostedGlass', 'fresnelGlass',
      'mattePaperCraft', 'foliageSSS', 'toonCel', 'toonInk', 'anime',
    ];
    for (const value of legacy) expect(material3dPresetSchema.parse(value)).toBe(value);
    for (const preset of PROCEDURAL_PBR_PRESETS) {
      expect(material3dPresetSchema.parse(preset)).toBe(preset);
    }
    expect(material3dPresetSchema.safeParse('velvetSss').success).toBe(false);
  });
});
