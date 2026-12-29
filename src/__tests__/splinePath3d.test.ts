import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { beatNodeSchema, stageLayerSchema } from '../types/motionDoc';
import { buildProceduralForegroundGroup, sampleSplinePath3d, updateProceduralForegroundGroup } from '../stage/three/proceduralForeground3d';

const PATH = [
  { x: -1, y: 0, z: 0 },
  { x: 0, y: 1, z: 0.5 },
  { x: 1, y: 0, z: 0 },
];

function sphereLayer(extra: Record<string, unknown> = {}) {
  return stageLayerSchema.parse({ id: 'orb', kind: 'model3d', assembly3d: 'Primitive3D', primitiveShape: 'sphere', ...extra });
}

describe('SplinePath3D (object rides a Catmull-Rom curve)', () => {
  it('starts and ends exactly on the first and last control points', () => {
    const start = sampleSplinePath3d(PATH, 0);
    const end = sampleSplinePath3d(PATH, 1);
    expect(start.distanceTo(new THREE.Vector3(-1, 0, 0))).toBeLessThan(1e-6);
    expect(end.distanceTo(new THREE.Vector3(1, 0, 0))).toBeLessThan(1e-6);
  });

  it('clamps progress outside [0, 1] instead of extrapolating', () => {
    expect(sampleSplinePath3d(PATH, -5).distanceTo(sampleSplinePath3d(PATH, 0))).toBeLessThan(1e-9);
    expect(sampleSplinePath3d(PATH, 9).distanceTo(sampleSplinePath3d(PATH, 1))).toBeLessThan(1e-9);
  });

  it('is deterministic for the same progress', () => {
    expect(sampleSplinePath3d(PATH, 0.37).toArray()).toEqual(sampleSplinePath3d(PATH, 0.37).toArray());
  });

  it('moves the pivot along the curve over splinePath3dDurationSec and is seek-stable', () => {
    const layer = sphereLayer({ splinePath3dPoints: PATH, splinePath3dDurationSec: 2 });
    const group = buildProceduralForegroundGroup(layer);
    const pivot = group.getObjectByName('procedural-foreground-pivot')!;
    updateProceduralForegroundGroup(group, layer, 0);
    expect(pivot.position.x).toBeCloseTo(-1, 5);
    updateProceduralForegroundGroup(group, layer, 1);
    const mid = pivot.position.clone();
    updateProceduralForegroundGroup(group, layer, 2);
    expect(pivot.position.x).toBeCloseTo(1, 5);
    // Seeking back to the midpoint reproduces the same position: no accumulated state.
    updateProceduralForegroundGroup(group, layer, 0.4);
    updateProceduralForegroundGroup(group, layer, 1);
    expect(pivot.position.distanceTo(mid)).toBeLessThan(1e-9);
  });

  it('resets the pivot to the origin when no path is set', () => {
    const layer = sphereLayer();
    const group = buildProceduralForegroundGroup(layer);
    const pivot = group.getObjectByName('procedural-foreground-pivot')!;
    pivot.position.set(5, 5, 5);
    updateProceduralForegroundGroup(group, layer, 1);
    expect(pivot.position.toArray()).toEqual([0, 0, 0]);
  });

  it('rejects fewer than 2 or more than 32 points, and out-of-range coordinates', () => {
    // Count and range limits live on the layer schema itself.
    // v0.15.02: world-meter bounds (x/z ±500 m, y ±100 m, 32 waypoints).
    expect(stageLayerSchema.safeParse({ id: 'x', kind: 'model3d', assembly3d: 'Primitive3D', splinePath3dPoints: [PATH[0]] }).success).toBe(false);
    expect(stageLayerSchema.safeParse({ id: 'x', kind: 'model3d', assembly3d: 'Primitive3D', splinePath3dPoints: Array.from({ length: 9 }, (_, i) => ({ x: i * 0.1, y: 0, z: 0 })) }).success).toBe(true);
    expect(stageLayerSchema.safeParse({ id: 'x', kind: 'model3d', assembly3d: 'Primitive3D', splinePath3dPoints: Array.from({ length: 33 }, (_, i) => ({ x: i * 0.1, y: 0, z: 0 })) }).success).toBe(false);
    expect(stageLayerSchema.safeParse({ id: 'x', kind: 'model3d', assembly3d: 'Primitive3D', splinePath3dPoints: [{ x: 14, y: 0, z: -12 }, PATH[2]] }).success).toBe(true);
    expect(stageLayerSchema.safeParse({ id: 'x', kind: 'model3d', assembly3d: 'Primitive3D', splinePath3dPoints: [{ x: 501, y: 0, z: 0 }, PATH[2]] }).success).toBe(false);
    expect(stageLayerSchema.safeParse({ id: 'x', kind: 'model3d', assembly3d: 'Primitive3D', splinePath3dPoints: [{ x: 0, y: 101, z: 0 }, PATH[2]] }).success).toBe(false);
  });

  it('rejects a path on a non-procedural layer rather than silently ignoring it', () => {
    const beat = (layer: Record<string, unknown>) => beatNodeSchema.safeParse({
      id: 'b1', displayName: 'b1', role: 'premise', durationSec: 3,
      layers: [{ id: 'l', kind: 'text', name: 'Plain', text: 'hi', x: 50, y: 50, widthPct: 30, ...layer }],
    });
    expect(beat({ splinePath3dPoints: PATH }).success).toBe(false);
    const ok = beatNodeSchema.safeParse({
      id: 'b1', displayName: 'b1', role: 'premise', durationSec: 3,
      layers: [{ id: 'orb', kind: 'model3d', assembly3d: 'Primitive3D', name: 'Orb', x: 50, y: 50, widthPct: 30, splinePath3dPoints: PATH }],
    });
    expect(ok.success).toBe(true);
  });
});
