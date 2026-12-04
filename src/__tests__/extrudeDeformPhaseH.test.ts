import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { stageLayerSchema } from '../types/motionDoc';
import { buildExtrudeGeometry, fitGeometryToUnitBox } from '../stage/three/proceduralGeometry3d';
import { buildProceduralForegroundGroup } from '../stage/three/proceduralForeground3d';
import { deformDeltaZ, geometryBox, patchDeformVertex } from '../stage/three/deform3d';

// A leaf outline in SVG units (y points down; the builder flips it).
const LEAF = 'M0,0 C 0.5,-0.2 0.6,-0.8 0,-1.2 C -0.6,-0.8 -0.5,-0.2 0,0 Z';
const DEPTH = 0.08;
const EXTRUDE_DEFORM_TRI_BUDGET = 10000;

function capTriangles(g: THREE.BufferGeometry): number {
  const n = g.getAttribute('normal');
  let count = 0;
  for (let t = 0; t + 2 < n.count; t += 3) {
    const flat = [t, t + 1, t + 2].every((i) => Math.abs(Math.abs(n.getZ(i)) - 1) < 1e-4);
    if (flat) count++;
  }
  return count;
}

describe('World engine Phase H: deform on Extrude3D', () => {
  it('cap subdivision adds interior vertices and stays inside the triangle budget', () => {
    const plain = buildExtrudeGeometry(LEAF, DEPTH, 32);
    const split = buildExtrudeGeometry(LEAF, DEPTH, 32, fitGeometryToUnitBox, true);
    const tris = split.getAttribute('position').count / 3;
    expect(split.getAttribute('position').count).toBeGreaterThan(plain.getAttribute('position').count * 4);
    expect(tris).toBeLessThanOrEqual(EXTRUDE_DEFORM_TRI_BUDGET);
    expect(capTriangles(split)).toBeGreaterThan(capTriangles(plain) * 4);
  });

  it('a cap vertex that is not on the outline exists after subdivision', () => {
    const plain = buildExtrudeGeometry(LEAF, DEPTH, 32);
    const split = buildExtrudeGeometry(LEAF, DEPTH, 32, fitGeometryToUnitBox, true);
    const outline = new Set<string>();
    const p0 = plain.getAttribute('position');
    for (let i = 0; i < p0.count; i++) outline.add([p0.getX(i), p0.getY(i)].map((v) => v.toFixed(4)).join(','));
    const p1 = split.getAttribute('position');
    let interior = 0;
    for (let i = 0; i < p1.count; i++) {
      if (!outline.has([p1.getX(i), p1.getY(i)].map((v) => v.toFixed(4)).join(','))) interior++;
    }
    expect(interior).toBeGreaterThan(0);
  });

  it('subdivision keeps the front faces along their normals (winding is not flipped)', () => {
    const g = buildExtrudeGeometry(LEAF, DEPTH, 32, fitGeometryToUnitBox, true);
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), face = new THREE.Vector3();
    let agree = 0, total = 0;
    for (let t = 0; t + 2 < p.count; t += 3) {
      a.fromBufferAttribute(p, t); b.fromBufferAttribute(p, t + 1); c.fromBufferAttribute(p, t + 2);
      face.subVectors(c, b).cross(new THREE.Vector3().subVectors(a, b));
      if (face.lengthSq() < 1e-14) continue;
      const vn = new THREE.Vector3().fromBufferAttribute(n, t);
      total++;
      if (face.dot(vn) > 0) agree++;
    }
    expect(agree / total).toBeGreaterThan(0.95);
  });

  it('a bend moves interior cap vertices, not only the outline', () => {
    const g = buildExtrudeGeometry(LEAF, DEPTH, 32, fitGeometryToUnitBox, true);
    const box = geometryBox(g);
    const d = { bend: 0.6, cup: 0, twist: 0, windStrength: 0, windSpeed: 1, anchor: 'bottom' as const };
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    let moved = 0;
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(Math.abs(n.getZ(i)) - 1) > 1e-4) continue;
      const dz = deformDeltaZ(p.getX(i), p.getY(i), box, d, 0);
      const onEdgeY = Math.abs(p.getY(i) - box.min[1]) < 1e-6;
      if (!onEdgeY && Math.abs(dz) > 0.05 * box.size[1]) moved++;
    }
    expect(moved).toBeGreaterThan(0);
  });

  it('the group carries the deform hook, the patch, and uses the subdivided cap', () => {
    const layer = stageLayerSchema.parse({
      id: 'leaf', kind: 'model3d', assembly3d: 'Extrude3D', geometryPathData: LEAF, extrudeDepth: DEPTH,
      material3d: 'mattePaperCraft', deform3d: { bend: 0.5, windStrength: 0.3 },
    });
    const group = buildProceduralForegroundGroup(layer);
    let mesh: THREE.Mesh | undefined;
    group.traverse((o) => { if ((o as THREE.Mesh).isMesh && !mesh) mesh = o as THREE.Mesh; });
    expect(mesh).toBeDefined();
    expect((mesh!.material as THREE.Material).customProgramCacheKey()).toContain('deform3d');
    expect(typeof group.userData.update).toBe('function');
    expect(mesh!.geometry.getAttribute('position').count).toBeGreaterThan(buildExtrudeGeometry(LEAF, DEPTH, 32).getAttribute('position').count * 4);
  });

  it('toon ink is skipped on a deformed layer, and kept on an undeformed one', () => {
    const base = { id: 'leaf', kind: 'model3d', assembly3d: 'Extrude3D', geometryPathData: LEAF, extrudeDepth: DEPTH, material3d: 'toonInk' };
    const plain = buildProceduralForegroundGroup(stageLayerSchema.parse(base));
    const deformed = buildProceduralForegroundGroup(stageLayerSchema.parse({ ...base, deform3d: { bend: 0.4 } }));
    const hasInk = (g: THREE.Group) => { let found = false; g.traverse((o) => { if (o.name === 'toon-outline') found = true; }); return found; };
    expect(hasInk(plain)).toBe(true);
    expect(hasInk(deformed)).toBe(false);
  });

  it('the patched shader rebuilds the normal from the original normal', () => {
    const src = patchDeformVertex('#include <common>\n#include <beginnormal_vertex>\n#include <begin_vertex>\n');
    expect(src).toContain('vec3 dfNormal(vec3 p, vec3 n)');
    expect(src).toContain('objectNormal = dfNormal(position, objectNormal);');
  });
});
