import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PackedSplats } from '@sparkjsdev/spark';
import { motionDocSchema, type SplatBackground } from '../types/motionDoc';
import { splatBackgroundSpecs, splatHueRgb } from '../stage/three/splatBackground3d';

const cfg: SplatBackground = { count: 1500, seed: 7, spread: 6, opacity: 0.6 };

describe('procedural splat background (Spark)', () => {
  it('the schema bounds the count, spread and opacity', () => {
    const doc = (background: Record<string, unknown>) => motionDocSchema.safeParse({
      id: 's', title: 'S', renderMode: '2dMinimal', format: { aspectRatio: '16:9', fps: 30, posterizeFps: 0 },
      typography: { archetype: 'precisionGrotesk' }, brandKit: {}, audio: {}, background,
      beats: [{ id: 'b1', displayName: 'b1', role: 'premise', durationSec: 2, layers: [{ id: 't', kind: 'text', name: 'T', text: 'Hi', x: 50, y: 50, widthPct: 30 }] }],
    });
    expect(doc({ splatBackground: cfg }).success).toBe(true);
    expect(doc({ splatBackground: { count: 50 } }).success).toBe(false);
    expect(doc({ splatBackground: { count: 20001 } }).success).toBe(false);
    expect(doc({ splatBackground: { spread: 13 } }).success).toBe(false);
    expect(doc({}).success).toBe(true);
  });

  it('specs are deterministic for a seed and differ across seeds', () => {
    const a = splatBackgroundSpecs(cfg);
    expect(splatBackgroundSpecs(cfg)).toEqual(a);
    expect(splatBackgroundSpecs({ ...cfg, seed: 8 })[0]).not.toEqual(a[0]);
  });

  it('specs have the requested count, finite values, bounded radius and opacity', () => {
    const specs = splatBackgroundSpecs(cfg);
    expect(specs).toHaveLength(cfg.count);
    for (const s of specs) {
      const r = Math.hypot(...s.center);
      expect(Number.isFinite(r)).toBe(true);
      expect(r).toBeLessThanOrEqual(cfg.spread + 1e-9);
      expect(s.opacity).toBeGreaterThanOrEqual(0);
      expect(s.opacity).toBeLessThanOrEqual(cfg.opacity + 1e-9);
      expect(s.scale).toBeGreaterThan(0);
    }
  });

  it('colours stay inside the RGB range', () => {
    for (const h of [0, 0.25, 0.5, 0.75, 1]) {
      const [r, g, b] = splatHueRgb(h);
      for (const c of [r, g, b]) expect(c >= 0 && c <= 1).toBe(true);
    }
  });

  it('packs every spec into Spark PackedSplats (no GPU needed)', () => {
    const specs = splatBackgroundSpecs(cfg);
    const packed = new PackedSplats({ maxSplats: specs.length });
    for (const s of specs) {
      packed.pushSplat(new THREE.Vector3(...s.center), new THREE.Vector3(s.scale, s.scale, s.scale), new THREE.Quaternion(), s.opacity, new THREE.Color(...splatHueRgb(s.hue)));
    }
    expect(packed.numSplats).toBe(cfg.count);
  });
});
