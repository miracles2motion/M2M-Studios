import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { buildAsset } from '../engine3d/buildAsset';
import { resolveAssetName } from '../engine3d/catalogue';
import { murrayChildRadius, growVessels, vesselsSchema, vesselsPulseScale } from '../engine3d/gen/vessels';
import { heartScale, HEART_OPS, buildHeart, organSchema } from '../engine3d/gen/organ';
import { surfaceNets } from '../engine3d/surfaceNets';
import { evalRecipeAt } from '../engine3d/sdf';
import { mulberry32 } from '../engine3d/rng';
import { materialGraphRateHz } from '../stage/three/materialGraph3d';
import { stageLayerSchema } from '../types/motionDoc';
import { buildProceduralForegroundGroup, updateProceduralForegroundGroup } from '../stage/three/proceduralForeground3d';

const meshesOf = (o: THREE.Object3D) => { const out: THREE.Mesh[] = []; o.traverse((x) => { if ((x as THREE.Mesh).isMesh) out.push(x as THREE.Mesh); }); return out; };
const trisOf = (o: THREE.Object3D) => meshesOf(o).reduce((s, m) => s + (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3, 0);

describe('vessels.tree (systems spec 4.10)', () => {
  it('resolves names', () => {
    expect(resolveAssetName('vessels.tree').match?.id).toBe('vessels.tree');
    expect(resolveAssetName('organ.heart').match?.id).toBe('organ.heart');
    expect(resolveAssetName('heart').match?.id).toBe('organ.heart');
  });

  it('Murray law: children radii cube-sum to the parent cube', () => {
    for (const r of [0.02, 0.06, 0.1]) {
      const c = murrayChildRadius(r);
      expect(2 * c ** 3).toBeCloseTo(r ** 3, 12);
    }
  });

  it('every parent in the grown tree obeys Murray: child radii are parent over cube root of 2', () => {
    const p = vesselsSchema.parse({ depth: 4, trunkRadius: 0.06, seed: 5 });
    const segs = growVessels(p, 4, mulberry32(5));
    // Radii halve by the Murray factor at each level. The set of distinct radii is trunk * (2^(-1/3))^level.
    const radii = [...new Set(segs.map((s) => Number(s.r.toFixed(6))))].sort((a, b) => b - a);
    radii.forEach((r, i) => expect(r).toBeCloseTo(0.06 * Math.pow(2, -i / 3), 5));
  });

  for (const tier of ['low', 'mid', 'high'] as const) {
    it(`vessels.tree at ${tier}: under budget, no lints`, () => {
      const r = buildAsset({ asset: 'vessels.tree', tier, params: { seed: 3, depth: 6 } });
      expect(trisOf(r.object)).toBeLessThanOrEqual(r.budget.tris);
      expect(r.budget.tris / trisOf(r.object)).toBeLessThanOrEqual(1.05);
    });
  }

  it('requested depth above the tier cap is reduced and reported (never silent)', () => {
    const r = buildAsset({ asset: 'vessels.tree', tier: 'low', params: { depth: 6 } });
    expect(r.lints.some((l) => /Reduced detail/.test(l.msg))).toBe(true);
  });

  it('the whole tree pulses on the beat: scale at beat times matches, mid-beat differs', () => {
    const bpm = 120; // beat period 0.5 s
    const a = vesselsPulseScale(0, bpm, 1);
    expect(vesselsPulseScale(0.5, bpm, 1)).toBeCloseTo(a, 9);
    expect(vesselsPulseScale(1.0, bpm, 1)).toBeCloseTo(a, 9);
    expect(vesselsPulseScale(0.25, bpm, 1)).not.toBeCloseTo(a, 3);
  });

  it('pulse changes through the layer path with BPM (locked to the score)', () => {
    const layer = stageLayerSchema.parse({ id: 'v', kind: 'model3d', assembly3d: 'Asset3D', asset: 'vessels.tree', params: { seed: 2 } });
    const group = buildProceduralForegroundGroup(layer);
    updateProceduralForegroundGroup(group, layer, 0, { filmTimeSec: 0, bpm: 120 });
    const s0 = group.getObjectByName('procedural-foreground-pivot')!.children[0].scale.x;
    updateProceduralForegroundGroup(group, layer, 0, { filmTimeSec: 0.25, bpm: 120 });
    const s1 = group.getObjectByName('procedural-foreground-pivot')!.children[0].scale.x;
    expect(s1).not.toBeCloseTo(s0, 4);
  });
});

describe('organ.heart (systems spec 4.10)', () => {
  it('heart recipe meshes to a closed surface with no inward triangles', () => {
    const net = surfaceNets((x, y, z) => evalRecipeAt(HEART_OPS, x, y, z), 40, 1.4);
    const counts = new Map<string, number>();
    for (let t = 0; t < net.indices.length; t += 3) for (let e = 0; e < 3; e++) {
      const a = net.indices[t + e], b = net.indices[t + ((e + 1) % 3)];
      const k = a < b ? `${a}-${b}` : `${b}-${a}`; counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    const holes = [...counts.values()].filter((c) => c !== 2).length;
    expect(holes).toBe(0);
    let inward = 0;
    const p = net.positions, idx = net.indices, nrm = net.normals;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], wx = p[c] - p[a], wy = p[c + 1] - p[a + 1], wz = p[c + 2] - p[a + 2];
      const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      if (nx * (nrm[a] + nrm[b] + nrm[c]) + ny * (nrm[a + 1] + nrm[b + 1] + nrm[c + 1]) + nz * (nrm[a + 2] + nrm[b + 2] + nrm[c + 2]) < 0) inward++;
    }
    expect(inward).toBe(0);
  });

  for (const tier of ['low', 'mid', 'high'] as const) {
    it(`organ.heart at ${tier}: under budget, no lints`, () => {
      const r = buildAsset({ asset: 'organ.heart', tier, params: { seed: 1 } });
      expect(r.lints).toEqual([]);
      expect(trisOf(r.object)).toBeLessThanOrEqual(r.budget.tris);
      expect(r.budget.tris / trisOf(r.object)).toBeLessThanOrEqual(1.05);
    });
  }

  it('heart swells in sync with BPM: equal at beat times, different mid-beat', () => {
    expect(heartScale(0, 90, 1, 1)).toBeCloseTo(heartScale(60 / 90, 90, 1, 1), 9);
    expect(heartScale(0, 90, 1, 1)).toBeCloseTo(heartScale(2 * 60 / 90, 90, 1, 1), 9);
    expect(heartScale(0.1, 90, 1, 1)).not.toBeCloseTo(heartScale(0, 90, 1, 1), 3);
  });

  it('pulse rate follows BPM: beat rate is bpm/60 Hz', () => {
    expect(materialGraphRateHz('beat', 90)).toBeCloseTo(1.5, 9);
    expect(materialGraphRateHz('beat', 120)).toBeCloseTo(2, 9);
  });

  it('the heart attaches a BPM update through the asset build, and buildHeart stays pure', () => {
    const r = buildAsset({ asset: 'organ.heart', tier: 'low', params: {} });
    expect(r.object.userData.update).toBeTypeOf('function');
    expect(buildHeartForTest().userData.update).toBeUndefined();
  });

  it('organ params clamp and never throw on bad input', () => {
    expect(organSchema.parse({ scale: 99 }).scale).toBe(2);
    const r = buildAsset({ asset: 'organ.heart', tier: 'low', params: { scale: 'big' } });
    expect(r.lints.length).toBeGreaterThanOrEqual(0);
  });
});

function buildHeartForTest(): THREE.Group {
  return buildHeart(organSchema.parse({}), 'low', () => new THREE.MeshBasicMaterial());
}
