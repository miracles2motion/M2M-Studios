import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  PROCEDURAL_GEOMETRY_BUDGET,
  applySharedFrame,
  buildProceduralGeometry,
  computeSharedFrame,
  sharedFrameFor,
  type ProceduralGeometrySpec,
} from '../stage/three/proceduralGeometry3d';

// Two tentacle-like tubes placed at different points of a ring around a bell.
const tentacleAt = (x: number): ProceduralGeometrySpec => ({
  assembly3d: 'Tube3D',
  tubePoints: [
    { x, y: -0.8, z: 0 },
    { x: x * 1.1, y: -0.2, z: 0.1 },
    { x: x * 1.2, y: 0.4, z: 0.2 },
  ],
  tubeRadius: 0.05,
  geometrySegments: 24,
});

const bellSpec: ProceduralGeometrySpec = {
  assembly3d: 'Lathe3D',
  latheProfile: [{ r: 0.2, y: -0.2 }, { r: 0.7, y: 0.4 }, { r: 0.3, y: 0.9 }],
  geometrySegments: 32,
};

function boxOf(g: THREE.BufferGeometry): THREE.Box3 {
  g.computeBoundingBox();
  return g.boundingBox!.clone();
}

describe('World engine Phase H: shared frame', () => {
  it('a one-member frame matches the per-layer fit', () => {
    const spec = bellSpec;
    const own = boxOf(buildProceduralGeometry(spec));
    const frame = computeSharedFrame([spec]);
    const shared = boxOf(buildProceduralGeometry(spec, { finish: applySharedFrame(frame) }));
    expect(shared.min.distanceTo(own.min)).toBeLessThan(1e-4);
    expect(shared.max.distanceTo(own.max)).toBeLessThan(1e-4);
  });

  it('the union box of the members fits to the shared fit size', () => {
    const members = [bellSpec, tentacleAt(0.6), tentacleAt(-0.6)];
    const frame = computeSharedFrame(members);
    const boxes = members.map((m) => boxOf(buildProceduralGeometry(m, { finish: applySharedFrame(frame) })));
    const union = boxes[0].clone().union(boxes[1]).union(boxes[2]);
    const longest = Math.max(union.getSize(new THREE.Vector3()).x, union.getSize(new THREE.Vector3()).y, union.getSize(new THREE.Vector3()).z);
    expect(longest).toBeCloseTo(PROCEDURAL_GEOMETRY_BUDGET.fitSize, 3);
  });

  it('keeps relative placement: a tentacle on the right stays on the right of one on the left', () => {
    const left = tentacleAt(-0.6);
    const right = tentacleAt(0.6);
    const frame = computeSharedFrame([left, right]);
    const cl = boxOf(buildProceduralGeometry(left, { finish: applySharedFrame(frame) })).getCenter(new THREE.Vector3());
    const cr = boxOf(buildProceduralGeometry(right, { finish: applySharedFrame(frame) })).getCenter(new THREE.Vector3());
    expect(cr.x).toBeGreaterThan(cl.x + 0.5);
    // Per-layer fit would centre both at 0; the shared frame must not.
    const ownL = boxOf(buildProceduralGeometry(left)).getCenter(new THREE.Vector3());
    expect(Math.abs(ownL.x)).toBeLessThan(1e-3);
  });

  it('a member that fails to build is skipped, not fatal', () => {
    const broken: ProceduralGeometrySpec = { assembly3d: 'Lathe3D', latheProfile: [] };
    expect(() => computeSharedFrame([bellSpec, broken])).not.toThrow();
  });

  it('memoises the frame for identical member specs', () => {
    const a = sharedFrameFor([bellSpec, tentacleAt(0.3)]);
    const b = sharedFrameFor([bellSpec, tentacleAt(0.3)]);
    expect(b).toBe(a);
  });
});
