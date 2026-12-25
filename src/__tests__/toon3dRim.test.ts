/**
 * Layer 2 (v0.14.19) — styled Fresnel rim for toon materials (`toon3d.ts`).
 *
 * Contract: `createStyledToonMaterial` builds the cel ramp from
 * `inkProfile.toonSteps`, patches a tight Fresnel grazing band with the
 * spec's collision-free cache key, scales rim strength down for very dark
 * colours (luminance clamp), preserves flat colour when asked, and
 * `addToonOutlines` honours `userData.skipOutline`.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { addToonOutlines, createStyledToonMaterial, createToonMaterial } from '../stage/three/toon3d';
import type { InkShortProfile } from '../types/motionDoc';

const profile = (patch: Partial<InkShortProfile> = {}): InkShortProfile =>
  ({
    palette: 'DARK_RIFT',
    outlineInkHex: '#05070D',
    outlineThickness: 0.005,
    preserveFlatColor: false,
    rimStrength: 0.35,
    rimPower: 3.8,
    edgeLow: 0.68,
    edgeHigh: 0.84,
    darkScale: 0.68,
    toonSteps: 3,
    targetLufs: -16,
    ...patch,
  }) as InkShortProfile;

const cacheKeyOf = (m: THREE.MeshToonMaterial): string => (m.customProgramCacheKey as () => string)();

describe('createStyledToonMaterial — rim programme + cache key', () => {
  it('emits the spec cache key for a bright colour at profile defaults', () => {
    const mat = createStyledToonMaterial('#F5E6D3', profile());
    expect(cacheKeyOf(mat)).toBe('toon-rim-0.350-3.80-0.68-0.84');
  });

  it('scales strength by darkScale for near-black colours (luminance < 0.06)', () => {
    const mat = createStyledToonMaterial('#0A0A0C', profile());
    expect(cacheKeyOf(mat)).toBe('toon-rim-0.238-3.80-0.68-0.84');
  });

  it('scales strength by 0.84 in the 0.06–0.15 luminance band', () => {
    // #2A2A2E → luma ≈ 0.175? use #1E1E24 ≈ 0.135 → band factor 0.84
    const mat = createStyledToonMaterial('#1E1E24', profile());
    expect(cacheKeyOf(mat)).toBe('toon-rim-0.294-3.80-0.68-0.84');
  });

  it('honours authored rim tuning in the key', () => {
    const mat = createStyledToonMaterial('#FFFFFF', profile({ rimStrength: 0.85, rimPower: 5, edgeLow: 0.5, edgeHigh: 0.9 }));
    expect(cacheKeyOf(mat)).toBe('toon-rim-0.850-5.00-0.50-0.90');
  });

  it('uses the profile cel steps for the gradient ramp', () => {
    const mat3 = createStyledToonMaterial('#FF0000', profile({ toonSteps: 3 }));
    const mat5 = createStyledToonMaterial('#FF0000', profile({ toonSteps: 5 }));
    expect((mat3.gradientMap!.image as { width: number }).width).toBe(3);
    expect((mat5.gradientMap!.image as { width: number }).width).toBe(5);
  });

  it('disables tone mapping only when the profile preserves flat colour', () => {
    expect(createStyledToonMaterial('#FF0000', profile({ preserveFlatColor: true })).toneMapped).toBe(false);
    expect(createStyledToonMaterial('#FF0000', profile({ preserveFlatColor: false })).toneMapped).toBe(true);
    expect(createStyledToonMaterial('#FF0000', null).toneMapped).toBe(true);
  });

  it('opts.rim === false (or zero strength) leaves a plain toon programme', () => {
    const plain = createStyledToonMaterial('#FF0000', profile(), { rim: false });
    expect(plain.customProgramCacheKey()).not.toContain('toon-rim-');
    const legacy = createToonMaterial('#FF0000', { rim: true, rimStrength: 0.6 });
    expect(cacheKeyOf(legacy)).toBe('toon-rim-0.6'); // legacy key untouched
  });
});

describe('addToonOutlines — skipOutline guard', () => {
  it('skips meshes flagged userData.skipOutline, outlines the rest', () => {
    const root = new THREE.Group();
    const normal = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), createToonMaterial('#FF0000'));
    const flagged = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), createToonMaterial('#00FF00'));
    flagged.userData.skipOutline = true;
    root.add(normal, flagged);
    expect(addToonOutlines(root)).toBe(1);
    expect(normal.children.some((c) => c.name === 'toon-outline')).toBe(true);
    expect(flagged.children.length).toBe(0);
  });
});
