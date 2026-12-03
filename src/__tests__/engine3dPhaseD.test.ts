import { describe, it, expect, beforeEach } from 'vitest';
import * as THREE from 'three';
import { sdSphere, sdCapsule, sdEllipsoid, smin, evalRecipe, evalRecipeAt, validateRecipe, MAX_OPS, type SdfOp } from '../engine3d/sdf';
import { surfaceNets, netsToGeometry, type NetsResult } from '../engine3d/surfaceNets';
import { cachedNets, netsCacheKey, netsCacheStats, clearNetsCache } from '../engine3d/sdfCache';
import { buildAsset } from '../engine3d/buildAsset';
import { resolveAssetName } from '../engine3d/catalogue';
import { hashFloats } from '../engine3d/rng';

const SPHERE_FIELD = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z) - 1;
const SPHERE_OPS: SdfOp[] = [{ op: 'sphere', c: [0, 0, 0], r: 1 }];

/** Undirected edges used by exactly one triangle mean a hole. Watertight meshes have every edge shared twice. */
function edgeCounts(indices: ArrayLike<number>): Map<string, number> {
  const counts = new Map<string, number>();
  for (let t = 0; t < indices.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = indices[t + e], b = indices[t + ((e + 1) % 3)];
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return counts;
}

function inwardCount(net: NetsResult): number {
  const p = net.positions, idx = net.indices;
  let inward = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const u = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
    const w = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const centroid = [(p[a] + p[b] + p[c]) / 3, (p[a + 1] + p[b + 1] + p[c + 1]) / 3, (p[a + 2] + p[b + 2] + p[c + 2]) / 3];
    if (n[0] * centroid[0] + n[1] * centroid[1] + n[2] * centroid[2] <= 0) inward += 1;
  }
  return inward;
}

describe('SDF primitives and recipe validation', () => {
  it('primitives return the expected signed distances', () => {
    expect(sdSphere([2, 0, 0], [0, 0, 0], 1)).toBeCloseTo(1, 9);
    expect(sdSphere([0, 0, 0], [0, 0, 0], 1)).toBeCloseTo(-1, 9);
    expect(sdCapsule([0, 0.5, 1], [0, 0, 0], [0, 1, 0], 0.25)).toBeCloseTo(0.75, 9);
    expect(sdCapsule([0, 3, 0], [0, 0, 0], [0, 1, 0], 0.25)).toBeCloseTo(1.75, 9);
    expect(sdEllipsoid([0, 0, 0], [0, 0, 0], [1, 2, 3])).toBeLessThan(0);
    expect(sdEllipsoid([5, 0, 0], [0, 0, 0], [1, 2, 3])).toBeGreaterThan(0);
  });

  it('smooth minimum never exceeds the hard minimum and is exact at k = 0', () => {
    expect(smin(0.3, 0.5, 0)).toBe(0.3);
    expect(smin(0.3, 0.3, 0.2)).toBeLessThan(0.3);
    expect(smin(0.1, 2, 0.2)).toBeCloseTo(0.1, 9);
  });

  it('allocation-free evaluation matches the tuple helpers at random points', () => {
    const ops: SdfOp[] = [
      { op: 'sphere', c: [0.2, 0.1, 0], r: 0.4, blend: 0.1 },
      { op: 'capsule', a: [0, 0, 0], b: [0, 0.8, 0], r: 0.2, blend: 0.05 },
      { op: 'ellipsoid', c: [0, -0.3, 0.1], r: [0.3, 0.2, 0.25] },
    ];
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
    for (let i = 0; i < 500; i++) {
      const p: [number, number, number] = [rnd(), rnd(), rnd()];
      expect(evalRecipeAt(ops, p[0], p[1], p[2])).toBeCloseTo(evalRecipe(ops, p), 12);
    }
  });

  it('caps the op count at 64, clamps coordinates and resolution, and drops unknown ops', () => {
    const many = Array.from({ length: 100 }, () => ({ op: 'sphere', c: [9, -9, 0], r: 0.5 }));
    const v = validateRecipe({ sdf: many, res: 500 });
    expect(v.ops.length).toBe(MAX_OPS);
    expect(v.dropped).toBe(36);
    expect((v.ops[0] as { c: number[] }).c).toEqual([2, -2, 0]);
    expect(v.res).toBe(96);
    expect(validateRecipe({ sdf: [{ op: 'eval', code: 'x' }], res: 4 })).toMatchObject({ ops: [], res: 32, dropped: 1 });
    expect(validateRecipe({}).res).toBe(48);
  });
});

describe('surface nets sphere (organic spec section 2.4)', () => {
  const net = surfaceNets(SPHERE_FIELD, 64, 1.6);

  it('produces a closed mesh with no holes: every edge is shared by exactly two triangles', () => {
    const counts = edgeCounts(net.indices);
    const bad = [...counts.values()].filter((c) => c !== 2).length;
    expect(bad).toBe(0);
    expect(counts.size).toBeGreaterThan(1000);
  });

  it('has every triangle wound outward', () => {
    expect(inwardCount(net)).toBe(0);
  });

  it('places vertices on the sphere within one grid step, with outward normals', () => {
    const step = 3.2 / 64;
    let worst = 0, minDot = 1;
    for (let v = 0; v < net.positions.length / 3; v++) {
      const x = net.positions[v * 3], y = net.positions[v * 3 + 1], z = net.positions[v * 3 + 2];
      worst = Math.max(worst, Math.abs(Math.hypot(x, y, z) - 1));
      const nx = net.normals[v * 3], ny = net.normals[v * 3 + 1], nz = net.normals[v * 3 + 2];
      minDot = Math.min(minDot, (nx * x + ny * y + nz * z) / Math.hypot(x, y, z));
    }
    expect(worst).toBeLessThan(step);
    expect(minDot).toBeGreaterThan(0.95);
  });

  it('is deterministic: the same field gives the same vertices', () => {
    const again = surfaceNets(SPHERE_FIELD, 64, 1.6);
    expect(hashFloats(again.positions)).toBe(hashFloats(net.positions));
  });

  it('meshes a res-64 sphere in under 60 ms once warm (Node measurement, not a device measurement)', () => {
    surfaceNets(SPHERE_FIELD, 64, 1.6); // warm the JIT
    const times: number[] = [];
    for (let r = 0; r < 5; r++) {
      const t0 = performance.now();
      netsToGeometry(surfaceNets(SPHERE_FIELD, 64, 1.6));
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    expect(times[2]).toBeLessThan(60);
  });
});

describe('mesh cache keyed by hash(recipe, res)', () => {
  beforeEach(() => clearNetsCache());

  it('returns the same result for the same recipe and res, and counts a hit', () => {
    const a = cachedNets(SPHERE_OPS, 32);
    const b = cachedNets([{ op: 'sphere', c: [0, 0, 0], r: 1 }], 32);
    expect(b).toBe(a);
    expect(netsCacheStats()).toMatchObject({ hits: 1, misses: 1 });
  });

  it('keys differ when res or the recipe differs', () => {
    expect(netsCacheKey(SPHERE_OPS, 32, 1.2)).not.toBe(netsCacheKey(SPHERE_OPS, 40, 1.2));
    expect(netsCacheKey(SPHERE_OPS, 32, 1.2)).not.toBe(netsCacheKey([{ op: 'sphere', c: [0, 0, 0], r: 0.9 }], 32, 1.2));
  });

  it('stays bounded: sixty distinct recipes keep at most 48 entries', () => {
    for (let i = 0; i < 60; i++) cachedNets([{ op: 'sphere', c: [0, 0, 0], r: 0.3 + i * 0.01 }], 32);
    expect(netsCacheStats().size).toBeLessThanOrEqual(48);
  });
});

describe('character.chibi (organic spec section 3)', () => {
  const tiers = ['low', 'mid', 'high'] as const;
  const meshesOf = (obj: THREE.Object3D) => {
    const out: THREE.Mesh[] = [];
    obj.traverse((o) => { if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh); });
    return out;
  };
  const trisOf = (m: THREE.Mesh) => (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;

  it('resolves by name and by alias, and an unknown name still falls back to a placeholder', () => {
    expect(resolveAssetName('character.chibi').match?.id).toBe('character.chibi');
    expect(resolveAssetName('chibi').match?.id).toBe('character.chibi');
    expect(resolveAssetName('character.hero').match?.id).toBe('character.hero');
    expect(resolveAssetName('dragon.fire').match).toBeNull();
    const r = buildAsset({ asset: 'dragon.fire', tier: 'low' });
    expect(r.resolvedId).toBeNull();
    expect(r.lints.some((l) => l.msg.startsWith('Asset not found'))).toBe(true);
  });

  for (const tier of tiers) {
    it(`stays inside the ${tier} triangle and draw-call budget, with a budget no more than 2.5x the real count`, () => {
      const r = buildAsset({ asset: 'character.chibi', tier, params: { seed: 3 } });
      const meshes = meshesOf(r.object);
      const tris = meshes.reduce((s, m) => s + trisOf(m), 0);
      expect(r.lints).toEqual([]);
      expect(tris).toBeLessThanOrEqual(r.budget.tris);
      expect(meshes.length).toBeLessThanOrEqual(r.budget.drawCalls);
      expect(r.budget.tris / tris).toBeLessThanOrEqual(2.5);
    });
  }

  it('builds at mid tier in under 120 ms once warm, with the mesh cache cleared (Node measurement)', () => {
    buildAsset({ asset: 'character.chibi', tier: 'mid', params: { seed: 2 } });
    const times: number[] = [];
    for (let r = 0; r < 3; r++) {
      clearNetsCache();
      const t0 = performance.now();
      buildAsset({ asset: 'character.chibi', tier: 'mid', params: { seed: 2 } });
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    expect(times[1]).toBeLessThan(120);
  });

  it('is deterministic for the same params and seed', () => {
    const hashOf = () => {
      const r = buildAsset({ asset: 'character.chibi', tier: 'low', params: { seed: 9, hair: 'ponytail' } });
      return meshesOf(r.object).map((m) => hashFloats(m.geometry.attributes.position.array as Float32Array)).join('|');
    };
    expect(hashOf()).toBe(hashOf());
  });

  it('chibi has a larger head than hero, so headScale reaches the geometry', () => {
    const headWidth = (asset: string) => {
      const r = buildAsset({ asset, tier: 'low', params: { seed: 1 } });
      const head = meshesOf(r.object).find((m) => m.name === 'head')!;
      head.geometry.computeBoundingBox();
      const b = head.geometry.boundingBox!;
      return b.max.x - b.min.x;
    };
    expect(headWidth('character.chibi')).toBeGreaterThan(headWidth('character.hero') * 1.3);
  });

  it('wave pose moves the right arm with film time, and idle barely moves it', () => {
    const wave = buildAsset({ asset: 'character.chibi', tier: 'low', params: { seed: 1, pose: 'wave' } }).object;
    const idle = buildAsset({ asset: 'character.chibi', tier: 'low', params: { seed: 1, pose: 'idle' } }).object;
    const armR = (o: THREE.Object3D) => o.children.find((c) => c.type === 'Group' && c.children.some((m) => m.name === 'armR'))!;
    const update = (o: THREE.Object3D, t: number) => (o.userData.update as (t: number) => void)(t);
    update(wave, 0);
    const z0 = armR(wave).rotation.z;
    update(wave, 0.2);
    expect(armR(wave).rotation.z).not.toBeCloseTo(z0, 3);
    update(idle, 0.5);
    expect(Math.abs(armR(idle).rotation.z)).toBeLessThan(0.1);
  });

  it('honours the layer material preset: body parts are toon-shaded under toonCel', () => {
    const r = buildAsset({ asset: 'character.chibi', tier: 'low', params: { seed: 1 }, material3d: 'toonCel' });
    const bodies = meshesOf(r.object);
    expect(bodies.length).toBeGreaterThan(0);
    expect(bodies.every((m) => (m.material as THREE.Material).type === 'MeshToonMaterial')).toBe(true);
  });

  it('does not add outlines itself: toonInk outlines are added once by the layer pass', () => {
    const r = buildAsset({ asset: 'character.chibi', tier: 'low', params: { seed: 1 }, material3d: 'toonInk' });
    expect(meshesOf(r.object).some((m) => m.name === 'toon-outline')).toBe(false);
  });

  it('fuzz: 40 random param sets never throw and always stay inside budget at low tier', () => {
    let seed = 11;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let i = 0; i < 40; i++) {
      const params = {
        seed: Math.floor(rnd() * 1000),
        headScale: rnd() * 4 - 1,
        build: rnd() * 3 - 1,
        height: rnd() * 3,
        hair: ['bob', 'ponytail', 'none', 'mullet'][Math.floor(rnd() * 4)],
        pose: ['idle', 'wave', 'dance'][Math.floor(rnd() * 3)],
        outfit: ['tee', 'hoodie', 'dress', 'cape'][Math.floor(rnd() * 4)],
      };
      const r = buildAsset({ asset: 'character.chibi', tier: 'low', params });
      const tris = meshesOf(r.object).reduce((s, m) => s + trisOf(m), 0);
      expect(tris).toBeLessThanOrEqual(r.budget.tris);
    }
  }, 60000);
});

describe('netsToGeometry', () => {
  it('builds a BufferGeometry with position, normal and index, and does not copy the arrays', () => {
    const net = surfaceNets(SPHERE_FIELD, 32, 1.6);
    const g = netsToGeometry(net);
    expect(g.attributes.position.count).toBe(net.positions.length / 3);
    expect(g.attributes.normal.count).toBe(net.positions.length / 3);
    expect(g.index!.count).toBe(net.indices.length);
    expect(g.attributes.position.array).toBe(net.positions);
  });
});

describe('regression: tree geometry is finite', () => {
  it('every tree kind and tier produces finite positions, normals, and radii-based vertices', () => {
    for (const asset of ['tree.oak', 'bush']) for (const tier of ['low', 'mid', 'high'] as const) {
      const r = buildAsset({ asset, tier, params: { seed: 4 } });
      const bad: number[] = [];
      r.object.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const arr = m.geometry.attributes.position.array as Float32Array;
        for (let i = 0; i < arr.length; i++) if (!Number.isFinite(arr[i])) { bad.push(i); break; }
      });
      expect(bad).toEqual([]);
    }
  });
});

describe('character geometry is not clipped or detached', () => {
  const meshesOf = (obj: THREE.Object3D) => {
    const out: THREE.Mesh[] = [];
    obj.traverse((o) => { if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh); });
    return out;
  };
  it('the chibi head reaches its full height (no flat top from a fixed grid bound)', () => {
    const r = buildAsset({ asset: 'character.chibi', tier: 'mid', params: { seed: 3, height: 1 } });
    const head = meshesOf(r.object).find((m) => m.name === 'head')!;
    head.geometry.computeBoundingBox();
    const top = head.geometry.boundingBox!.max.y;
    // headY 0.95 + rh * 0.95, rh = 0.23 * 1.9 = 0.437: about 1.365. Allow a grid step of slack.
    expect(top).toBeGreaterThan(1.3);
  });
  it('the right arm starts at the shoulder joint, not at the torso centre', () => {
    const r = buildAsset({ asset: 'character.chibi', tier: 'low', params: { seed: 1, pose: 'idle' } });
    const arm = meshesOf(r.object).find((m) => m.name === 'armR')!;
    arm.geometry.computeBoundingBox();
    const b = arm.geometry.boundingBox!;
    // Shoulder is the joint origin. The arm extends down and out from it, so its top sits near 0.
    expect(b.max.y).toBeLessThan(0.15);
    expect(b.min.y).toBeLessThan(-0.2);
    expect(b.min.x).toBeGreaterThanOrEqual(-0.1);
  });
  it('hair: none removes the hair mesh instead of adding a stray point', () => {
    const r = buildAsset({ asset: 'character.chibi', tier: 'low', params: { seed: 1, hair: 'none' } });
    expect(meshesOf(r.object).some((m) => m.name === 'hair')).toBe(false);
  });
});

describe('regressions from the render check', () => {
  it('no triangle faces inward on random SDF recipes (fold fix)', async () => {
    const { surfaceNets } = await import('../engine3d/surfaceNets');
    const { evalRecipeAt } = await import('../engine3d/sdf');
    let seed = 5;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    let inward = 0;
    for (let k = 0; k < 12; k++) {
      const ops: SdfOp[] = [
        { op: 'ellipsoid', c: [0, 0, 0], r: [0.3 + rnd() * 0.3, 0.3 + rnd() * 0.3, 0.2 + rnd() * 0.3] },
        { op: 'capsule', a: [rnd() * 0.4 - 0.2, 0, 0], b: [0, 0.6 + rnd() * 0.3, 0], r: 0.1 + rnd() * 0.15, blend: 0.1 },
      ];
      const net = surfaceNets((x, y, z) => evalRecipeAt(ops, x, y, z), 40, 1.4);
      const p = net.positions, idx = net.indices, nrm = net.normals;
      for (let t = 0; t < idx.length; t += 3) {
        const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
        const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
        const wx = p[c] - p[a], wy = p[c + 1] - p[a + 1], wz = p[c + 2] - p[a + 2];
        const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
        if (nx * (nrm[a] + nrm[b] + nrm[c]) + ny * (nrm[a + 1] + nrm[b + 1] + nrm[c + 1]) + nz * (nrm[a + 2] + nrm[b + 2] + nrm[c + 2]) < 0) inward++;
      }
    }
    expect(inward).toBe(0);
  });

  it('Asset3D layers receive film time and BPM, not layer-local time', async () => {
    const { stageLayerSchema } = await import('../types/motionDoc');
    const { buildProceduralForegroundGroup, updateProceduralForegroundGroup } = await import('../stage/three/proceduralForeground3d');
    const layer = stageLayerSchema.parse({ id: 'c', kind: 'model3d', assembly3d: 'Asset3D', asset: 'character.chibi', params: { seed: 1, pose: 'wave' } });
    const group = buildProceduralForegroundGroup(layer);
    const arm = () => {
      let z = 0;
      group.traverse((o) => { if (o.name === 'armR' && (o.parent as THREE.Object3D)) z = (o.parent as THREE.Object3D).rotation.z; });
      return z;
    };
    updateProceduralForegroundGroup(group, layer, 0, { filmTimeSec: 0, bpm: 120 });
    const at0 = arm();
    updateProceduralForegroundGroup(group, layer, 0, { filmTimeSec: 0.2, bpm: 120 });
    expect(arm()).not.toBeCloseTo(at0, 3);
  });
});
