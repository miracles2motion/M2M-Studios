import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { beatNodeSchema, stageLayerSchema } from '../types/motionDoc';
import { PROCEDURAL_GEOMETRY_BUDGET, buildCsgGeometry, buildProceduralGeometry, geometryVertexCount } from '../stage/three/proceduralGeometry3d';
import { buildProceduralForegroundGroup, updateProceduralForegroundGroup } from '../stage/three/proceduralForeground3d';
import { SETTLE_LIMITS, bakeSettle, clearSettleBakes, isSettleSwarmLayer, prepareSettleBake, sampleSettlePosition, getSettleBake } from '../stage/three/physicsSettle3d';
import { filmProgressAt, resolveCameraPose } from '../stage/three/sceneRig3d';

const bounds = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox!.getSize(new THREE.Vector3()); };

describe('CSG3D (alien-3D roadmap)', () => {
  it('subtracts a sphere from a box into a fitted, non-empty mesh', () => {
    const geometry = buildCsgGeometry({ operation: 'subtract', baseShape: 'box', toolShape: 'sphere', toolOffset: [0, 0, 0], toolScale: 1.1 });
    expect(geometryVertexCount(geometry)).toBeGreaterThan(50);
    expect(Math.max(bounds(geometry).x, bounds(geometry).y, bounds(geometry).z)).toBeCloseTo(PROCEDURAL_GEOMETRY_BUDGET.fitSize, 3);
  });

  it('is deterministic for the same spec', () => {
    const spec = { operation: 'union' as const, baseShape: 'cylinder' as const, toolShape: 'torus' as const, toolOffset: [0.2, 0.1, 0] as [number, number, number], toolScale: 0.7 };
    const a = buildCsgGeometry(spec).getAttribute('position').array;
    const b = buildCsgGeometry(spec).getAttribute('position').array;
    expect(Array.from(a)).toEqual(Array.from(b));
  });

  it('refuses an empty intersection with an actionable message', () => {
    expect(() => buildCsgGeometry({ operation: 'intersect', baseShape: 'box', toolShape: 'sphere', toolOffset: [0.6, 0.6, 0.6], toolScale: 0.2 })).toThrow(/empty result/);
  });

  it('dispatches through buildProceduralGeometry and requires operands', () => {
    expect(() => buildProceduralGeometry({ assembly3d: 'CSG3D' })).toThrow(/csg operands/);
    const g = buildProceduralGeometry({ assembly3d: 'CSG3D', csg: { operation: 'subtract', baseShape: 'box', toolShape: 'sphere', toolOffset: [0, 0, 0], toolScale: 1 } });
    expect(geometryVertexCount(g)).toBeGreaterThan(0);
  });

  it('builds a foreground group for CSG3D with a validated operation at beat level', () => {
    const layer = stageLayerSchema.parse({ id: 'c', kind: 'model3d', assembly3d: 'CSG3D', csgOperation: 'subtract', csgBaseShape: 'box', csgToolShape: 'sphere' });
    const group = buildProceduralForegroundGroup(layer);
    expect(group.userData.proceduralKind).toBe('CSG3D');
    const beat = beatNodeSchema.safeParse({ id: 'b', displayName: 'b', role: 'premise', durationSec: 3, layers: [{ id: 'c', kind: 'model3d', assembly3d: 'CSG3D' }] });
    expect(beat.success).toBe(false);
  });
});

describe('Rapier pre-bake (alien-3D roadmap, physics)', () => {
  it('limits particle counts and rejects out-of-range requests', async () => {
    await expect(bakeSettle(1, 3)).rejects.toThrow(/between/);
    await expect(bakeSettle(SETTLE_LIMITS.maxParticles + 1, 3)).rejects.toThrow(/between/);
  });

  it('is deterministic: the same count and seed give identical trajectories', async () => {
    const a = await bakeSettle(16, 9);
    const b = await bakeSettle(16, 9);
    expect(a.frameCount).toBe(Math.round(SETTLE_LIMITS.durationSec * SETTLE_LIMITS.sampleHz) + 1);
    expect(Array.from(a.positions.slice(0, 300))).toEqual(Array.from(b.positions.slice(0, 300)));
  }, 20000);

  it('keeps particles above the ground and settles them by the end of the bake', async () => {
    const bake = await bakeSettle(16, 9);
    const last = bake.frameCount - 1;
    let minY = Infinity;
    for (let i = 0; i < bake.particleCount; i++) minY = Math.min(minY, bake.positions[(last * bake.particleCount + i) * 3 + 1]);
    expect(minY).toBeGreaterThan(SETTLE_LIMITS.groundY - 0.05);
    let maxMove = 0;
    const prev = (last - 3) * bake.particleCount * 3;
    const cur = last * bake.particleCount * 3;
    for (let k = 0; k < bake.particleCount * 3; k++) maxMove = Math.max(maxMove, Math.abs(bake.positions[cur + k] - bake.positions[prev + k]));
    expect(maxMove).toBeLessThan(0.05);
  }, 20000);

  it('keeps a full 300-particle pile above the floor for the whole bake', async () => {
    const bake = await bakeSettle(SETTLE_LIMITS.maxParticles, 42);
    let minY = Infinity;
    for (let f = 0; f < bake.frameCount; f++) for (let i = 0; i < bake.particleCount; i++) minY = Math.min(minY, bake.positions[(f * bake.particleCount + i) * 3 + 1]);
    expect(minY).toBeGreaterThan(SETTLE_LIMITS.groundY - 0.02);
  }, 60000);

  it('interpolates between samples and clamps time to the baked range', async () => {
    clearSettleBakes();
    const bake = await prepareSettleBake(8, 5);
    expect(bake).not.toBeNull();
    if (!bake) throw new Error('expected the Rapier bake to succeed in node');
    expect(getSettleBake(8, 5)).toBe(bake);
    const p0 = sampleSettlePosition(bake, 0, 0);
    const p1 = sampleSettlePosition(bake, 0, 1 / SETTLE_LIMITS.sampleHz);
    const mid = sampleSettlePosition(bake, 0, 0.5 / SETTLE_LIMITS.sampleHz);
    expect(mid[0]).toBeCloseTo((p0[0] + p1[0]) / 2, 6);
    expect(sampleSettlePosition(bake, 0, 999)).toEqual(sampleSettlePosition(bake, 0, SETTLE_LIMITS.durationSec));
  }, 20000);

  it('falls back to the wave formation before a bake exists and never throws during playback', () => {
    clearSettleBakes();
    const layer = stageLayerSchema.parse({ id: 's', kind: 'model3d', assembly3d: 'VoxelSwarm3D', swarmFormation: 'physicsSettle', particleCount: 12, vectorSeed: 31 });
    const group = buildProceduralForegroundGroup(layer);
    expect(() => updateProceduralForegroundGroup(group, layer, 0.5)).not.toThrow();
  });

  it('recognises physicsSettle voxel swarms for preload', () => {
    expect(isSettleSwarmLayer({ assembly3d: 'VoxelSwarm3D', swarmFormation: 'physicsSettle' })).toBe(true);
    expect(isSettleSwarmLayer({ assembly3d: 'VoxelSwarm3D', swarmFormation: 'wave' })).toBe(false);
    expect(isSettleSwarmLayer({ assembly3d: 'Primitive3D', swarmFormation: 'physicsSettle' })).toBe(false);
  });
});

describe('continuous film camera (alien-3D Phase 5)', () => {
  it('computes film progress on the nominal beat timeline', () => {
    expect(filmProgressAt([2, 3, 5], 0)).toBe(0);
    expect(filmProgressAt([2, 3, 5], 5)).toBeCloseTo(0.5, 6);
    expect(filmProgressAt([2, 3, 5], 99)).toBe(1);
    expect(filmProgressAt([], 4)).toBe(0);
  });

  it('film path overrides the beat spline and orbit, and ends on its last point', () => {
    const film = [{ x: -4, y: 0, z: 6 }, { x: 4, y: 0, z: 6 }];
    const beat = [{ x: 0, y: 5, z: 6 }, { x: 0, y: 6, z: 6 }];
    const start = resolveCameraPose({ camPitchDeg: 30, camYawDeg: 40, camRollDeg: 0, splinePoints: beat, localProgress: 0.5, filmSplinePoints: film, filmProgress: 0 });
    const end = resolveCameraPose({ camPitchDeg: 30, camYawDeg: 40, camRollDeg: 0, splinePoints: beat, localProgress: 0.5, filmSplinePoints: film, filmProgress: 1 });
    expect(start.position[0]).toBeCloseTo(-4, 4);
    expect(end.position[0]).toBeCloseTo(4, 4);
    expect(end.position[1]).toBeCloseTo(0, 4);
  });

  it('keeps the camera continuous across a beat cut: the same film progress gives the same pose in two beats', () => {
    const film = [{ x: -4, y: 0, z: 6 }, { x: 0, y: 1, z: 6 }, { x: 4, y: 0, z: 6 }];
    const a = resolveCameraPose({ camPitchDeg: 0, camYawDeg: 0, camRollDeg: 0, localProgress: 0.1, filmSplinePoints: film, filmProgress: 0.4 });
    const b = resolveCameraPose({ camPitchDeg: 0, camYawDeg: 0, camRollDeg: 0, localProgress: 0.9, filmSplinePoints: film, filmProgress: 0.4 });
    expect(a).toEqual(b);
  });
});
