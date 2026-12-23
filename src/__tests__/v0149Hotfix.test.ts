import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import * as THREE from 'three';
import { applyGlbNodeOverrides } from '../stage/three/glbNodes';
import {
  PBR_PROGRAM_KEY_GLASS,
  PBR_PROGRAM_KEY_OPAQUE,
  attachProceduralPbr,
  createPhysicalSkyMaterial,
} from '../stage/three/proceduralPbr3d';
import { planBeatCutRetention, beatCutAction } from '../stage/three/layerRetention';
import {
  releaseSurfaceTextureCache,
  rememberSurfaceTexture,
  resetSurfaceTextureStats,
  surfaceTextureCacheSize,
  surfaceTexturesCreatedCount,
} from '../stage/three/surfaceDetail3d';
import { usesTransmissionPass, LOW_TRANSMISSION_MAX, applyLowTransmissionGem } from '../stage/three/proceduralForeground3d';
import { batchStaticGroupParts } from '../stage/three/partBatching';
import { physicalSkyOwnsBackdrop } from '../stage/three/renderPlanes3d';
import { frameBudgetMs, frameBudgetWarnings } from '../stage/frameBudget';

/**
 * v0.14.9 hotfix regression gates — the six findings from live Android Chrome
 * verification of v0.14.08 (`c13ede3`) on the Wave 2 showcase + Caliber 01.
 */
describe('v0.14.9 hotfix regression gates', () => {
  // (a) A plain beat cut — including Loop 2 revisiting Beat 1 — must never
  // dispose a compiled group; only detach it for the return trip.
  describe('(a) beat-cut retention', () => {
    const loop1 = new Set(['b1-hero-gears', 'b2-spec-wood']);
    const loop2 = new Set(['b3-physical-sky', 'b4-mug-trap']);

    it('keeps every outgoing group across Loop 2 — zero rebuilds', () => {
      const cache = ['b1-hero-gears', 'b2-spec-wood', 'b3-physical-sky', 'b4-mug-trap'];
      // Beat 1 -> Beat 2 cut.
      const toB2 = planBeatCutRetention(cache, loop1);
      expect(toB2.dispose).toEqual([]);
      expect(toB2.detach.sort()).toEqual(['b3-physical-sky', 'b4-mug-trap']);
      // Loop 2: Beat 1 comes back — its group must still be parked, not gone.
      const toB1 = planBeatCutRetention(cache, loop1);
      expect(toB1.dispose).toEqual([]);
      expect(toB1.keep.sort()).toEqual(['b1-hero-gears', 'b2-spec-wood']);
      // Every cached id survives the whole loop.
      const afterLoop = planBeatCutRetention(cache, loop2);
      expect(afterLoop.dispose).toEqual([]);
      expect([...afterLoop.keep, ...afterLoop.detach].sort()).toEqual(cache.sort());
    });

    it('disposes only on unmount or a content mutation', () => {
      expect(beatCutAction(false)).toBe('detach');
      expect(beatCutAction(false, { unmounting: true })).toBe('dispose');
      expect(beatCutAction(false, { mutated: true })).toBe('dispose');
      expect(beatCutAction(true, { unmounting: true })).toBe('keep');
    });
  });

  // (b) Six opaque procedural-PBR presets must share ≤ 2 WebGLPrograms.
  describe('(b) procedural PBR program sharing', () => {
    it('shares one program key across concrete/gold/brushed_steel/marble/walnut/copper', () => {
      const presets = ['concrete', 'gold', 'brushed_steel', 'marble', 'walnut', 'copper'];
      const keys = presets.map((preset) => {
        const mat = new THREE.MeshPhysicalMaterial();
        attachProceduralPbr(mat, { preset: preset as 'gold' });
        return mat.customProgramCacheKey!();
      });
      expect(new Set(keys).size).toBeLessThanOrEqual(2);
      expect(new Set(keys)).toEqual(new Set([PBR_PROGRAM_KEY_OPAQUE]));
      // Wear/dirt/roughVar/brush knobs are uniforms — they must NOT fork the program.
      const worn = new THREE.MeshPhysicalMaterial();
      attachProceduralPbr(worn, { preset: 'concrete', wear: 0.9, dirt: 0.7, roughVar: 0.5, brush: 'spun' });
      expect(worn.customProgramCacheKey!()).toBe(PBR_PROGRAM_KEY_OPAQUE);
      // Transmissive glass is the second (and last) class.
      const glass = new THREE.MeshPhysicalMaterial();
      glass.transmission = 1;
      attachProceduralPbr(glass, { preset: 'glass' });
      expect(glass.customProgramCacheKey!()).toBe(PBR_PROGRAM_KEY_GLASS);
    });
  });

  // (c) Reopening a project must allocate zero new surface textures.
  describe('(c) surface texture cache', () => {
    const PARTS = 13; // Caliber 01 surfaceMap parts
    const MAPS = ['albedo', 'normal', 'roughness'];
    const keys = () =>
      Array.from({ length: PARTS }, (_, p) => MAPS.map((m) => `surfaceMap:part-${p}:${m}`)).flat();

    beforeEach(() => {
      releaseSurfaceTextureCache();
      resetSurfaceTextureStats();
    });
    afterEach(() => {
      releaseSurfaceTextureCache();
      resetSurfaceTextureStats();
    });

    it('reopening Caliber 01 allocates 0 textures and leaves no residue on close', () => {
      // First open: 13 parts × 3 maps.
      for (const key of keys()) rememberSurfaceTexture(key, new THREE.Texture());
      const firstOpenCreated = surfaceTexturesCreatedCount();
      expect(firstOpenCreated).toBe(PARTS * MAPS.length);
      expect(surfaceTextureCacheSize()).toBe(PARTS * MAPS.length);

      // Reopen (same session): identical content keys hit the cache — nothing
      // new is minted, so the `textures` counter stops climbing.
      for (const key of keys()) rememberSurfaceTexture(key, new THREE.Texture());
      expect(surfaceTexturesCreatedCount()).toBe(firstOpenCreated);
      expect(surfaceTextureCacheSize()).toBe(PARTS * MAPS.length);

      // Project close: every cached texture is released (no leak across projects).
      releaseSurfaceTextureCache();
      expect(surfaceTextureCacheSize()).toBe(0);
    });
  });

  // (d) A baked-vertex (offset) part spins about its OWN bbox centre.
  describe('(d) glbNodeOverrides spinAxis pivot', () => {
    it('preserves the rest-pose bbox centre of a baked-vertex part', () => {
      const model = new THREE.Group();
      const node = new THREE.Group();
      node.name = 'spec_gold';
      const geometry = new THREE.BoxGeometry(1, 1, 1);
      // The kernel bakes `at=(...)` into the vertices; the mesh origin stays 0,0,0.
      geometry.translate(5, 2, -3);
      node.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial()));
      model.add(node);
      model.updateMatrixWorld(true);
      const before = new THREE.Box3().setFromObject(model).getCenter(new THREE.Vector3());

      applyGlbNodeOverrides(model, { glbNodeOverrides: [{ nodeName: 'spec_gold', spinAxis: 'y', spinSpeed: 1 }] }, 2);
      model.updateMatrixWorld(true);
      const after = new THREE.Box3().setFromObject(model).getCenter(new THREE.Vector3());
      expect(after.distanceTo(before)).toBeLessThan(1e-6);

      // A second sample further along the spin must still hold the centre.
      applyGlbNodeOverrides(model, { glbNodeOverrides: [{ nodeName: 'spec_gold', spinAxis: 'y', spinSpeed: 1 }] }, 5.5);
      model.updateMatrixWorld(true);
      const later = new THREE.Box3().setFromObject(model).getCenter(new THREE.Vector3());
      expect(later.distanceTo(before)).toBeLessThan(1e-6);
    });
  });

  // (e) The Rayleigh/Mie dome must own the backdrop whenever the effective
  // envPreset is physicalSky — a solid backgroundOverride cannot paint over it.
  describe('(e) physicalSky dome vs solid backgroundOverride', () => {
    it('lets the sky dome render behind 3D fg for a solid backgroundOverride', () => {
      expect(physicalSkyOwnsBackdrop({ envPreset: 'physicalSky' } as never)).toBe(true);
      expect(physicalSkyOwnsBackdrop({ envPreset: 'luxuryStripStudio' } as never)).toBe(false);
      expect(physicalSkyOwnsBackdrop(undefined)).toBe(false);
    });

    it('darkens only the true lower hemisphere (the d.z forward-hemisphere bug)', () => {
      const sky = createPhysicalSkyMaterial();
      const fragment = (sky as THREE.ShaderMaterial).fragmentShader;
      expect(fragment).toContain('sqrt(max(-d.y, 0.0))');
      expect(fragment).not.toContain('max(-d.z, 0.0)');
    });
  });

  // (f) Budget comes from the doc's own fps; hitches are flagged at 2× budget.
  describe('(f) dynamic frame budget', () => {
    it('derives the budget from 1000 / fps instead of a hardcoded 16ms', () => {
      expect(frameBudgetMs(30)).toBeCloseTo(33.33, 2);
      expect(frameBudgetMs(60)).toBeCloseTo(16.67, 2);
      expect(frameBudgetMs(undefined)).toBeCloseTo(33.33, 2);
      // A healthy 30 fps frame (25ms) must NOT warn — the old 16ms floor did.
      expect(frameBudgetWarnings(30, 25)).toEqual([]);
      expect(frameBudgetWarnings(60, 15)).toEqual([]);
    });

    it('warns on budget overruns and on beat-cut hitches', () => {
      expect(frameBudgetWarnings(30, 40)).toContain('3D frame exceeded 33.33ms budget');
      expect(frameBudgetWarnings(60, 20)).toContain('3D frame exceeded 16.67ms budget');
      // The Android stall (13,482 ms / 3,689 ms) must surface as a hitch.
      expect(frameBudgetWarnings(30, 40, 3689)).toContain('3D beat-cut hitch exceeded budget');
      expect(frameBudgetWarnings(30, 10, 13482)).toContain('3D beat-cut hitch exceeded budget');
      // A single modest overrun is not a hitch.
      expect(frameBudgetWarnings(30, 40, 40)).not.toContain('3D beat-cut hitch exceeded budget');
    });
  });

  // --- Fix 3 guards (not in the six, but they encode the same hotfix) ---

  it('low-transmission gems never opt into the full-scene transmission pass', () => {
    expect(usesTransmissionPass(LOW_TRANSMISSION_MAX)).toBe(false);
    expect(usesTransmissionPass(0.2)).toBe(false); // the 7 ruby jewels
    expect(usesTransmissionPass(0.96)).toBe(true); // sapphire-crystal hero glass
    const ruby = new THREE.MeshPhysicalMaterial({ color: 0x8b0018 });
    applyLowTransmissionGem(ruby, 0.2, 1);
    expect(ruby.transmission).toBe(0);
    expect(ruby.clearcoat).toBe(1);
    expect(ruby.ior).toBeCloseTo(1.77, 5);
    expect(ruby.opacity).toBeLessThan(1);
  });

  it('collapses rigid same-material Group3D parts into one BatchedMesh', () => {
    const material = new THREE.MeshStandardMaterial();
    const entries = ['screw-1', 'screw-2', 'screw-3', 'screw-4', 'screw-5'].map((name) => ({
      name,
      geometry: new THREE.BoxGeometry(0.1, 0.1, 0.1),
      material,
      matrix: new THREE.Matrix4(),
      castShadow: true,
      receiveShadow: true,
      renderOrder: 0,
      source: Object.assign(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), material), {
        userData: { groupPartId: name },
      }),
    }));
    const batch = batchStaticGroupParts(entries);
    expect(batch).not.toBeNull();
    expect(batch!.name).toBe('group3d-static-batch');
    expect(batch!.userData.batchedParts).toEqual(['screw-1', 'screw-2', 'screw-3', 'screw-4', 'screw-5']);
    // Fewer than MIN_BATCH_PARTS keeps the plain meshes.
    expect(batchStaticGroupParts(entries.slice(0, 2))).toBeNull();
    // Mixed materials are never merged.
    const mixed = entries.map((e, i) => (i === 0 ? { ...e, material: new THREE.MeshStandardMaterial() } : e));
    expect(batchStaticGroupParts(mixed)).toBeNull();
  });
});
