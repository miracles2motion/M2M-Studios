// Layer 2 (v0.14.20): seeded ink atmosphere — opt-in gating, closed-form
// deterministic updates, and dispose finality across all five blocks.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { hasInkAtmosphere, createInkAtmosphere3d } from '../stage/three/inkAtmosphere3d';
import type { InkShortProfile } from '../types/motionDoc';

const fullProfile = (): InkShortProfile =>
  ({
    palette: 'DARK_RIFT',
    atmosphere: {
      rain: { enabled: true, count: 120, seed: 101 },
      motes: { enabled: true, count: 40, seed: 202 },
      lightShafts: { enabled: true, count: 3, seed: 303 },
      portalDisc: { enabled: true, shards: 8, seed: 404 },
      puddles: { enabled: true, count: 5, seed: 505 },
    },
  }) as unknown as InkShortProfile;

const findByName = (group: THREE.Group, name: string): THREE.Object3D[] => {
  const out: THREE.Object3D[] = [];
  group.traverse((o) => {
    if (o.name === name) out.push(o);
  });
  return out;
};

describe('hasInkAtmosphere', () => {
  it('is false without a profile or atmosphere block', () => {
    expect(hasInkAtmosphere(null)).toBe(false);
    expect(hasInkAtmosphere(undefined)).toBe(false);
    expect(hasInkAtmosphere({} as InkShortProfile)).toBe(false);
    expect(hasInkAtmosphere({ atmosphere: { rain: { enabled: false } } } as unknown as InkShortProfile)).toBe(false);
  });

  it('is true when any block opts in', () => {
    expect(hasInkAtmosphere(fullProfile())).toBe(true);
    expect(hasInkAtmosphere({ atmosphere: { motes: { count: 10 } } } as unknown as InkShortProfile)).toBe(true);
  });
});

describe('createInkAtmosphere3d', () => {
  it('builds all five seeded blocks, outline-skipped', () => {
    const h = createInkAtmosphere3d(fullProfile());
    expect(findByName(h.group, 'ink-atmosphere-rain').length).toBe(1);
    expect(findByName(h.group, 'ink-atmosphere-motes').length).toBe(1);
    expect(findByName(h.group, 'ink-atmosphere-shaft').length).toBe(3);
    expect(findByName(h.group, 'ink-atmosphere-portal').length).toBe(1);
    expect(findByName(h.group, 'ink-atmosphere-puddle').length).toBe(5);
    expect(findByName(h.group, 'ink-atmosphere-puddle-ripple').length).toBeGreaterThan(0);
    expect(h.loopPeriodSec).toBeGreaterThanOrEqual(0.72);
    expect(h.loopPeriodSec).toBeLessThan(0.81);
    h.dispose();
  });

  it('updates are closed-form: scrubbing reproduces identical positions', () => {
    const h = createInkAtmosphere3d(fullProfile());
    const rain = findByName(h.group, 'ink-atmosphere-rain')[0] as THREE.LineSegments;
    const pos = rain.geometry.getAttribute('position') as THREE.BufferAttribute;
    const snap = () => Array.from(pos.array as Float32Array);

    h.update(1.234);
    const first = snap();
    h.update(4.5);
    h.update(1.234);
    expect(snap()).toEqual(first);

    const motes = findByName(h.group, 'ink-atmosphere-motes')[0] as THREE.Points;
    const mpos = motes.geometry.getAttribute('position') as THREE.BufferAttribute;
    h.update(2.0);
    const m1 = Array.from(mpos.array as Float32Array);
    h.update(0.3);
    h.update(2.0);
    expect(Array.from(mpos.array as Float32Array)).toEqual(m1);
    h.dispose();
  });

  it('is deterministic across handles with the same profile', () => {
    const a = createInkAtmosphere3d(fullProfile());
    const b = createInkAtmosphere3d(fullProfile());
    a.update(0.9);
    b.update(0.9);
    const rainOf = (h: ReturnType<typeof createInkAtmosphere3d>) =>
      Array.from(((findByName(h.group, 'ink-atmosphere-rain')[0] as THREE.LineSegments).geometry.getAttribute('position') as THREE.BufferAttribute).array as Float32Array);
    expect(rainOf(a)).toEqual(rainOf(b));
    a.dispose();
    b.dispose();
  });

  it('dispose is idempotent/final: update after dispose is a no-op', () => {
    const h = createInkAtmosphere3d(fullProfile());
    h.update(1.0);
    const rain = findByName(h.group, 'ink-atmosphere-rain')[0] as THREE.LineSegments;
    const before = Array.from((rain.geometry.getAttribute('position') as THREE.BufferAttribute).array as Float32Array);
    h.dispose();
    expect(() => h.dispose()).not.toThrow();
    h.update(9.9);
    const after = Array.from((rain.geometry.getAttribute('position') as THREE.BufferAttribute).array as Float32Array);
    expect(after).toEqual(before);
  });

  it('empty profile builds an empty (but valid) group', () => {
    const h = createInkAtmosphere3d({ palette: 'CUSTOM' } as unknown as InkShortProfile);
    expect(h.group.children.length).toBe(0);
    h.update(1);
    h.dispose();
  });
});
