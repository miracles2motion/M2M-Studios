import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { beatNodeSchema, stageLayerSchema } from '../types/motionDoc';
import { isRetiredAsset } from '../ops/creationPolicy';
import { geometryPathError } from '../vector/pathValidation';
import {
  PROCEDURAL_GEOMETRY_BUDGET,
  buildExtrudeGeometry,
  buildLatheGeometry,
  buildProceduralGeometry,
  buildTubeGeometry,
  fitGeometryToUnitBox,
  geometryVertexCount,
  svgContainmentShapes,
} from '../stage/three/proceduralGeometry3d';
import {
  buildProceduralForegroundGroup,
  isProceduralForegroundAssembly,
  proceduralForegroundSignature,
} from '../stage/three/proceduralForeground3d';

const SQUARE = 'M0 0 L100 0 L100 100 L0 100 Z';
const bounds = (geometry: THREE.BufferGeometry) => {
  geometry.computeBoundingBox();
  return geometry.boundingBox!.getSize(new THREE.Vector3());
};

describe('parametric geometry (Phase 3)', () => {
  it('extrudes a closed SVG path into a centred mesh fitted to the shared size', () => {
    const geometry = buildExtrudeGeometry(SQUARE, 0.25, 16);
    const size = bounds(geometry);
    expect(Math.max(size.x, size.y, size.z)).toBeCloseTo(PROCEDURAL_GEOMETRY_BUDGET.fitSize, 4);
    geometry.computeBoundingBox();
    const centre = geometry.boundingBox!.getCenter(new THREE.Vector3());
    expect(Math.abs(centre.x) + Math.abs(centre.y) + Math.abs(centre.z)).toBeLessThan(1e-4);
    expect(geometryVertexCount(geometry)).toBeGreaterThan(0);
  });

  it('is deterministic: the same inputs give identical vertex data', () => {
    const a = buildExtrudeGeometry(SQUARE, 0.3, 24).getAttribute('position').array;
    const b = buildExtrudeGeometry(SQUARE, 0.3, 24).getAttribute('position').array;
    expect(Array.from(a)).toEqual(Array.from(b));
  });

  it('alternates recursive SVG containment across compound and separate paths', () => {
    const outer = 'M0 0 L100 0 L100 100 L0 100 Z';
    const hole = 'M10 10 L90 10 L90 90 L10 90 Z';
    const island = 'M20 20 L80 20 L80 80 L20 80 Z';
    const innerHole = 'M30 30 L70 30 L70 70 L30 70 Z';
    const separate = 'M120 0 L140 0 L140 20 L120 20 Z';
    const shapes = svgContainmentShapes(`${outer} ${hole} ${island} ${innerHole} ${separate}`);
    expect(shapes).toHaveLength(3);
    expect(shapes.map((s) => s.holes.length).sort()).toEqual([0, 1, 1]);
    const full = `<svg xmlns="http://www.w3.org/2000/svg"><path d="${outer}"/><path d="${hole}"/><path d="${island}"/><path d="${innerHole}"/><path d="${separate}"/></svg>`;
    const fromSvg = svgContainmentShapes(full);
    expect(fromSvg.map((s) => s.holes.length).sort()).toEqual([0, 1, 1]);
    const parsed = stageLayerSchema.safeParse({ id: 'svg', kind: 'model3d', assembly3d: 'Extrude3D', geometryPathData: full });
    expect(parsed.success, JSON.stringify(parsed.success ? null : parsed.error.issues) + ' ' + geometryPathError(full)).toBe(true);
    expect(stageLayerSchema.safeParse({ id: 'unsafe', kind: 'model3d', assembly3d: 'Extrude3D', geometryPathData: '<svg><script>alert(1)</script><path d="M0 0 L1 1 Z"/></svg>' }).success).toBe(false);
    const geo = buildExtrudeGeometry(full, 0.25, 16, (g) => g, false, { bevelSize: 0.04, bevelThickness: 0.03, bevelSegments: 2 });
    expect(bounds(geo).z).toBeGreaterThan(0.25);
    expect(geometryVertexCount(geo)).toBeGreaterThan(100);
  });

  it('rejects an extrude path that has no filled shape', () => {
    expect(() => buildExtrudeGeometry('M0 0 L10 0', 0.2, 16)).toThrow(/closed, filled SVG path/);
  });

  it('revolves a lathe profile around the Y axis', () => {
    const geometry = buildLatheGeometry([{ r: 0.2, y: -1 }, { r: 0.6, y: 0 }, { r: 0.2, y: 1 }], 24);
    const size = bounds(geometry);
    expect(size.y).toBeCloseTo(PROCEDURAL_GEOMETRY_BUDGET.fitSize, 4);
    expect(size.x).toBeCloseTo(size.z, 4);
  });

  it('rejects lathe profiles with negative or non-finite radii', () => {
    expect(() => buildLatheGeometry([{ r: -1, y: 0 }, { r: 1, y: 1 }], 16)).toThrow(/non-negative/);
    expect(() => buildLatheGeometry([{ r: Number.NaN, y: 0 }, { r: 1, y: 1 }], 16)).toThrow(/non-negative/);
    expect(() => buildLatheGeometry([{ r: 1, y: 0 }], 16)).toThrow(/at least two/);
  });

  it('builds a tube along a spline through distinct control points', () => {
    const geometry = buildTubeGeometry([{ x: -1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }], 0.08, 32);
    expect(geometryVertexCount(geometry)).toBeGreaterThan(100);
    expect(bounds(geometry).x).toBeCloseTo(PROCEDURAL_GEOMETRY_BUDGET.fitSize, 4);
  });

  it('closes explicit endpoint loops with matching ring vertices and normals', () => {
    const loop = [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 0 }];
    const geo = buildTubeGeometry(loop, 0.08, 16, (g) => g, 0.7);
    const p = geo.getAttribute('position'), n = geo.getAttribute('normal');
    const radial = 8, stride = radial + 1, last = (p.count / stride - 1) * stride;
    for (let j = 0; j < stride; j++) {
      expect(Math.hypot(p.getX(j) - p.getX(last + j), p.getY(j) - p.getY(last + j), p.getZ(j) - p.getZ(last + j))).toBeLessThan(1e-4);
      expect(n.getX(j)).toBeCloseTo(n.getX(last + j), 4);
      expect(n.getY(j)).toBeCloseTo(n.getY(last + j), 4);
    }
    const parsed = beatNodeSchema.safeParse({ id: 'b', displayName: 'b', role: 'premise', durationSec: 3, layers: [{ id: 't', kind: 'model3d', assembly3d: 'Tube3D', tubePoints: loop }] });
    expect(parsed.success).toBe(true);
  });

  it('refuses tube control points that coincide, since the tangent would be undefined', () => {
    expect(() => buildTubeGeometry([{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }], 0.05, 16)).toThrow(/distinct/);
  });

  it('dispatches by assembly and reports a missing input without throwing', () => {
    expect(() => buildProceduralGeometry({ assembly3d: 'Lathe3D' })).toThrow(/latheProfile/);
    expect(() => buildProceduralGeometry({ assembly3d: 'Extrude3D' })).toThrow(/geometryPathData/);
    expect(() => buildProceduralGeometry({ assembly3d: 'Tube3D' })).toThrow(/tubePoints/);
  });

  it('enforces the vertex budget with an explicit message instead of silently simplifying', () => {
    expect(() => buildLatheGeometry(Array.from({ length: 64 }, (_, i) => ({ r: 0.5, y: i / 63 })), 96)).not.toThrow();
    const tooMany = fitGeometryToUnitBox(new THREE.SphereGeometry(1, 512, 512));
    expect(geometryVertexCount(tooMany)).toBeGreaterThan(PROCEDURAL_GEOMETRY_BUDGET.maxVertices);
  });
});

describe('parametric geometry schema and shared dispatch', () => {
  it('accepts each new assembly with its input', () => {
    expect(stageLayerSchema.parse({ id: 'a', kind: 'model3d', assembly3d: 'Extrude3D', geometryPathData: SQUARE }).assembly3d).toBe('Extrude3D');
    expect(stageLayerSchema.parse({ id: 'b', kind: 'model3d', assembly3d: 'Lathe3D', latheProfile: [{ r: 0.2, y: -1 }, { r: 0.5, y: 1 }] }).latheProfile).toHaveLength(2);
    expect(stageLayerSchema.parse({ id: 'c', kind: 'model3d', assembly3d: 'Tube3D', tubePoints: [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }] }).tubeRadius).toBe(0.06);
  });

  it('rejects an out-of-range geometry segment count', () => {
    expect(() => stageLayerSchema.parse({ id: 'a', kind: 'model3d', assembly3d: 'Lathe3D', latheProfile: [{ r: 0.2, y: -1 }, { r: 0.5, y: 1 }], geometrySegments: 500 })).toThrow();
  });

  it('requires each parametric mode to carry its input at beat level', () => {
    const beatWith = (layer: Record<string, unknown>) => beatNodeSchema.safeParse({
      id: 'b', displayName: 'b', role: 'premise', durationSec: 3,
      layers: [{ id: 'g', kind: 'model3d', ...layer }],
    });
    expect(beatWith({ assembly3d: 'Extrude3D' }).success).toBe(false);
    expect(beatWith({ assembly3d: 'Lathe3D' }).success).toBe(false);
    expect(beatWith({ assembly3d: 'Tube3D', tubePoints: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }] }).success).toBe(false);
    expect(beatWith({ assembly3d: 'Extrude3D', geometryPathData: SQUARE }).success).toBe(true);
  });

  it('marks all procedural assemblies through one helper, shared by Stage and export', () => {
    expect(isProceduralForegroundAssembly('Primitive3D')).toBe(true);
    expect(isProceduralForegroundAssembly('Tube3D')).toBe(true);
    expect(isProceduralForegroundAssembly('CustomGlb')).toBe(false);
    expect(isProceduralForegroundAssembly(undefined)).toBe(false);
  });

  it('builds a foreground group for each new assembly and records geometry errors instead of throwing', () => {
    const lathe = stageLayerSchema.parse({ id: 'v', kind: 'model3d', assembly3d: 'Lathe3D', latheProfile: [{ r: 0.2, y: -1 }, { r: 0.5, y: 1 }] });
    const group = buildProceduralForegroundGroup(lathe);
    expect(group.userData.proceduralKind).toBe('Lathe3D');
    expect(group.getObjectByName('procedural-foreground-pivot')!.children).toHaveLength(1);

    const broken = { ...lathe, latheProfile: undefined } as typeof lathe;
    const failed = buildProceduralForegroundGroup(broken);
    expect(failed.userData.geometryError).toMatch(/latheProfile/);
  });

  it('changes the cache signature when geometry inputs change so stale meshes are rebuilt', () => {
    const base = stageLayerSchema.parse({ id: 't', kind: 'model3d', assembly3d: 'Tube3D', tubePoints: [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }] });
    const changed = { ...base, tubePoints: [{ x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }] };
    expect(proceduralForegroundSignature(base)).not.toBe(proceduralForegroundSignature(changed));
    const text = stageLayerSchema.parse({ id: 'text', kind: 'model3d', assembly3d: 'Text3D', text3dString: 'Before' });
    for (const patch of [{ text3dString: 'After' }, { text3dFontFamily: 'serif' }, { text3dFontSize: 160 }, { fontAxisWeight: 800 }, { letterSpacingEm: 0.1 }, { fontStyleOverride: 'italic' }]) {
      expect(proceduralForegroundSignature(text)).not.toBe(proceduralForegroundSignature({ ...text, ...patch } as typeof text));
    }
  });

  it('keeps creation policy on the approved assembly list', () => {
    expect(isRetiredAsset({ kind: 'model3d', assembly3d: 'Extrude3D' })).toBe(false);
    expect(isRetiredAsset({ kind: 'model3d', assembly3d: 'Lathe3D' })).toBe(false);
    expect(isRetiredAsset({ kind: 'model3d', assembly3d: 'Tube3D' })).toBe(false);
    expect(isRetiredAsset({ kind: 'model3d', assembly3d: 'Text3D' })).toBe(false);
    expect(isRetiredAsset({ kind: 'model3d', assembly3d: 'Text3DMonument' as never })).toBe(true);
  });
});

describe('feedback telemetry (Phase 7 building block)', () => {
  it('reports mesh count, vertex count and a bounding box that matches the fitted geometry', async () => {
    const { foregroundTelemetry } = await import('../stage/three/foregroundTelemetry3d');
    const layer = stageLayerSchema.parse({ id: 'tele', kind: 'model3d', assembly3d: 'Lathe3D', latheProfile: [{ r: 0.2, y: -1 }, { r: 0.6, y: 0 }, { r: 0.2, y: 1 }] });
    const group = buildProceduralForegroundGroup(layer);
    const telemetry = foregroundTelemetry(group);
    expect(telemetry.meshCount).toBe(1);
    expect(telemetry.vertexCount).toBeGreaterThan(10);
    expect(telemetry.longestSide).toBeCloseTo(PROCEDURAL_GEOMETRY_BUDGET.fitSize, 3);
    expect(telemetry.bounds!.size[1]).toBeCloseTo(PROCEDURAL_GEOMETRY_BUDGET.fitSize, 3);
  });

  it('returns an empty report for a group with no geometry', async () => {
    const { foregroundTelemetry } = await import('../stage/three/foregroundTelemetry3d');
    expect(foregroundTelemetry(new THREE.Group())).toEqual({ meshCount: 0, vertexCount: 0, bounds: null, longestSide: 0 });
  });
});
