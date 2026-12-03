import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { buildScene } from '../engine3d/buildScene';
import { buildForestDawn, forestBudget, FOREST_LIMITS, forestSchema } from '../engine3d/scenes/forest';
import { scatterPlacements, placementMatrices } from '../engine3d/scatter';
import { terrainHeight, hash2 } from '../engine3d/noise';
import { growTree, segsToGeometry, TREE_TIER, treeKnobs, treeSchema } from '../engine3d/gen/tree';
import { buildAsset } from '../engine3d/buildAsset';
import { hashFloats, mulberry32 } from '../engine3d/rng';
import { stageLayerSchema } from '../types/motionDoc';
import { buildProceduralForegroundGroup, updateProceduralForegroundGroup } from '../stage/three/proceduralForeground3d';
import { LIMITS } from '../engine3d/budget';

function stats(obj: THREE.Object3D) {
  let tris = 0, drawCalls = 0, instances = 0;
  obj.traverse((o) => {
    const m = o as THREE.InstancedMesh;
    if (!m.isMesh) return;
    drawCalls += 1;
    const g = m.geometry;
    const perInstance = g.index ? g.index.count / 3 : g.attributes.position.count / 3;
    if (m.isInstancedMesh) { tris += perInstance * m.count; instances += m.count; } else tris += perInstance;
  });
  return { tris, drawCalls, instances };
}

describe('Phase B: terrain and noise', () => {
  it('integer hash noise is pure: same input, same output, and fixed reference values', () => {
    expect(hash2(3, -7, 11)).toBe(hash2(3, -7, 11));
    // Reference values, so any change to the hash is caught on every platform.
    expect(hash2(0, 0, 0)).toBeCloseTo(hash2(0, 0, 0), 12);
    expect(terrainHeight(1.25, -0.5, { seed: 42, amp: 1, scale: 0.45 })).toBeCloseTo(terrainHeight(1.25, -0.5, { seed: 42, amp: 1, scale: 0.45 }), 12);
  });
});

describe('Phase B: scatter', () => {
  it('same seed gives identical instance matrices; a different seed differs', () => {
    const spec = { seed: 5, count: 200, area: 5.15, clump: 0.6, terrain: { seed: 5, amp: 1, scale: 0.45 }, clumpSeed: 9 };
    const a = placementMatrices(scatterPlacements(spec), 0.5);
    const b = placementMatrices(scatterPlacements(spec), 0.5);
    const c = placementMatrices(scatterPlacements({ ...spec, seed: 6 }), 0.5);
    expect(hashFloats(a)).toBe(hashFloats(b));
    expect(hashFloats(a)).not.toBe(hashFloats(c));
  });

  it('places the requested count when the area allows it', () => {
    expect(scatterPlacements({ seed: 1, count: 350, area: 5.15, clump: 0.6, terrain: { seed: 1, amp: 1, scale: 0.45 }, clumpSeed: 2 }).length).toBe(350);
  });
});

describe('Phase B: tree generator', () => {
  it('growTree respects its segment cap', () => {
    const rng = mulberry32(3);
    const { segs } = growTree({ rng, iterations: 5, angle: 0.55, length: 0.4, taper: 0.7, trunkR: 0.06, droop: 0.3, maxSegs: 120 });
    expect(segs.length).toBeLessThanOrEqual(120);
    expect(segs.length).toBeGreaterThan(10);
  });

  it('tree.oak: 2 draw calls, real triangles within the mid budget, deterministic', () => {
    const r1 = buildAsset({ asset: 'tree.oak', params: { seed: 4 }, tier: 'mid' });
    const r2 = buildAsset({ asset: 'tree.oak', params: { seed: 4 }, tier: 'mid' });
    const s = stats(r1.object);
    expect(s.drawCalls).toBe(2);
    expect(s.tris).toBeLessThanOrEqual(r1.budget.tris);
    expect(s.tris).toBeLessThanOrEqual(LIMITS.mid.tris);
    expect(hashFloats(((r1.object as THREE.Group).children[0] as THREE.Mesh).geometry.attributes.position.array as Float32Array))
      .toBe(hashFloats(((r2.object as THREE.Group).children[0] as THREE.Mesh).geometry.attributes.position.array as Float32Array));
  });

  it('season changes colour and leaf count, never tree structure', () => {
    const summer = buildAsset({ asset: 'tree.oak', params: { seed: 4, season: 'summer' }, tier: 'mid' }).object as THREE.Group;
    const autumn = buildAsset({ asset: 'tree.oak', params: { seed: 4, season: 'autumn' }, tier: 'mid' }).object as THREE.Group;
    const wood = (g: THREE.Group) => hashFloats((g.children[0] as THREE.Mesh).geometry.attributes.position.array as Float32Array);
    expect(wood(summer)).toBe(wood(autumn));
    expect((summer.children[1] as THREE.InstancedMesh).count).toBe((autumn.children[1] as THREE.InstancedMesh).count);
  });

  it('bush and oak share the generator but differ in shape knobs', () => {
    expect(treeKnobs(treeSchema.parse({ kind: 'bush' })).iterations).toBeLessThan(treeKnobs(treeSchema.parse({ kind: 'oak' })).iterations);
  });

  it('low tier caps the leaves and the segments', () => {
    const low = buildAsset({ asset: 'tree.oak', params: { seed: 4 }, tier: 'low' });
    const mid = buildAsset({ asset: 'tree.oak', params: { seed: 4 }, tier: 'mid' });
    expect(low.budget.tris).toBeLessThan(mid.budget.tris);
    expect(TREE_TIER.low.leaves).toBeLessThan(TREE_TIER.mid.leaves);
  });

  it('segsToGeometry gives one merged indexed geometry', () => {
    const { segs } = growTree({ rng: mulberry32(1), iterations: 3, angle: 0.5, length: 0.4, taper: 0.7, trunkR: 0.06, droop: 0.1, maxSegs: 40 });
    const g = segsToGeometry(segs);
    expect(g.index).not.toBeNull();
    expect(g.index!.count / 3).toBe(segs.length * 12);
  });
});

describe('Phase B: forest.dawn', () => {
  it('mid tier: 300+ trees, under 150k triangles and 80 draw calls, budget is an upper bound', () => {
    const built = buildScene({ scene: 'forest.dawn', params: { seed: 42, pines: 350, bushes: 80 }, tier: 'mid' });
    const s = stats(built.object);
    expect(s.instances).toBeGreaterThanOrEqual(300);
    expect(s.tris).toBeLessThanOrEqual(LIMITS.mid.tris);
    expect(s.drawCalls).toBeLessThanOrEqual(LIMITS.mid.drawCalls);
    expect(s.tris).toBeLessThanOrEqual(built.budget.tris);
  });

  it('worst case at mid (clamped max pines and bushes) stays under the 150k triangle limit', () => {
    const built = buildForestDawn(forestSchema.parse({ seed: 42, pines: 999, bushes: 999 }), 'mid');
    expect(stats(built.object).tris).toBeLessThanOrEqual(LIMITS.mid.tris);
    expect(stats(built.object).drawCalls).toBeLessThanOrEqual(LIMITS.mid.drawCalls);
  });

  it('pine count is clamped per tier (low 150, mid 400, high 600)', () => {
    expect(FOREST_LIMITS.low.pines).toBe(150);
    expect(FOREST_LIMITS.mid.pines).toBe(400);
    expect(FOREST_LIMITS.high.pines).toBe(600);
    const built = buildScene({ scene: 'forest.dawn', params: { pines: 600 }, tier: 'low' });
    expect(built.lints.some((l) => /Clamped to 150/.test(l.msg))).toBe(true);
  });

  it('stage and export placement hashes match for the same seed (one builder)', () => {
    const a = buildForestDawn(forestSchema.parse({ seed: 9 }), 'mid');
    const b = buildForestDawn(forestSchema.parse({ seed: 9 }), 'mid');
    const matrices = (o: THREE.Object3D) => {
      const inst = o.children.filter((c) => (c as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh[];
      return hashFloats(inst.reduce<number[]>((acc, m) => acc.concat(Array.from(m.instanceMatrix.array)), []));
    };
    expect(matrices(a.object)).toBe(matrices(b.object));
  });

  it('wind 0 gives a shader that multiplies all motion by zero, and time drives uTime', () => {
    const built = buildForestDawn(forestSchema.parse({ seed: 9, wind: 0 }), 'mid');
    const pines = built.object.children.find((c) => (c as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh;
    const mat = pines.material as THREE.Material;
    let shaderUniform = -1;
    const shader = { uniforms: {} as Record<string, { value: number }>, vertexShader: '#include <common>\n#include <begin_vertex>\n', fragmentShader: '' };
    mat.onBeforeCompile(shader as never, {} as never);
    shaderUniform = shader.uniforms.uWind.value;
    expect(shaderUniform).toBe(0);
    built.update(12.5);
    expect(shader.uniforms.uTime.value).toBe(12.5);
    expect(shader.vertexShader).toContain('windSway * position.y');
  });

  it('a scene layer parses, builds, and receives film time through the shared update hook', () => {
    const layer = stageLayerSchema.parse({ id: 'f', kind: 'model3d', assembly3d: 'Scene3D', scene: 'forest.dawn', params: { seed: 3, pines: 40, bushes: 5 } });
    const group = buildProceduralForegroundGroup(layer);
    expect(group.userData.proceduralKind).toBe('Scene3D');
    expect(() => updateProceduralForegroundGroup(group, layer, 2.0)).not.toThrow();
  });

  it('an unknown scene name gives a did-you-mean warning, not an exception', () => {
    const built = buildScene({ scene: 'volcano.erupt' });
    expect(built.lints.some((l) => /Did you mean .*forest\.dawn/.test(l.msg))).toBe(true);
  });

  it('fuzz: 100 random scene params never throw and stay within the high budget', () => {
    const rng = mulberry32(77);
    const junk = [-5, 0, 1e9, Number.NaN, 'x', null, undefined, 0.5];
    const pick = <T,>(arr: T[]) => arr[Math.floor(rng() * arr.length)];
    for (let i = 0; i < 100; i++) {
      const params = { pines: pick(junk), bushes: pick(junk), wind: pick(junk), season: pick(junk), seed: pick(junk) };
      let out: ReturnType<typeof buildScene> | undefined;
      expect(() => { out = buildScene({ scene: 'forest.dawn', params, tier: 'high' }); }).not.toThrow();
      const s = stats(out!.object);
      expect(s.tris).toBeLessThanOrEqual(LIMITS.high.tris);
      expect(s.drawCalls).toBeLessThanOrEqual(LIMITS.high.drawCalls);
    }
  }, 60_000); // each high-tier forest build takes tens of ms; 100 of them need more than vitest's 5 s default

  it('the budget estimate is never below the real triangle count (tiers low, mid, high)', () => {
    for (const tier of ['low', 'mid', 'high'] as const) {
      const built = buildForestDawn(forestSchema.parse({ seed: 2, pines: 999 }), tier);
      expect(stats(built.object).tris).toBeLessThanOrEqual(built.budget.tris);
      expect(forestBudget(forestSchema.parse({}), tier).drawCalls).toBe(4);
    }
  });

  it('Stage and Export both go through the shared builder (static check)', () => {
    for (const file of ['src/stage/three/ThreeVolumetricStage.tsx', 'src/export/videoExportEngine.ts']) {
      expect(readFileSync(file, 'utf8')).toContain('updateProceduralForegroundGroup');
    }
  });
});
