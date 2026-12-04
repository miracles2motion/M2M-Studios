/**
 * World engine Phase H: deform3d. Schema, pinned edge, film-time-only motion, shader patch, wiring into the
 * procedural group (Stage and Export share it), and the panel triangle budget.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { deform3dSchema, stageLayerSchema } from '../types/motionDoc';
import {
  DEFORM_PANEL_TRIS, DEFORM_TRI_BUDGET, attachDeform, deformDeltaZ, geometryBox, isDeformActive, patchDeformVertex,
} from '../stage/three/deform3d';
import { buildProceduralForegroundGroup, updateProceduralForegroundGroup, proceduralForegroundSignature } from '../stage/three/proceduralForeground3d';

const BOX = { min: [-0.825, -0.825, 0] as [number, number, number], size: [1.65, 1.65, 0] as [number, number, number] };
const FLAG = { bend: 0.6, cup: 0.4, twist: 0.3, windStrength: 0.5, windSpeed: 1.2, anchor: 'left' as const };
const ANCHORS = ['bottom', 'top', 'left', 'right'] as const;

/** Points on the anchored edge for each anchor (h = 0). */
function anchoredEdge(anchor: (typeof ANCHORS)[number]): Array<[number, number]> {
  const { min, size } = BOX;
  const xs = [min[0], min[0] + size[0] / 2, min[0] + size[0]];
  const ys = [min[1], min[1] + size[1] / 2, min[1] + size[1]];
  if (anchor === 'bottom') return xs.map((x) => [x, min[1]]);
  if (anchor === 'top') return xs.map((x) => [x, min[1] + size[1]]);
  if (anchor === 'left') return ys.map((y) => [min[0], y]);
  return ys.map((y) => [min[0] + size[0], y]);
}

describe('deform3d schema', () => {
  it('the core guide names the deform fields and their ranges', () => {
    const guide = fs.readFileSync(path.resolve(__dirname, '../../public/docs/m2m-core-guide.txt'), 'utf8');
    expect(guide).toContain('deform3d (plane and Extrude3D)');
    for (const f of ['bend', 'cup', 'twist', 'windStrength', 'windSpeed', 'anchor']) expect(guide).toContain(f);
    expect(guide).toContain('windSpeed (0.2 to 3)');
    expect(guide).toContain('bottom, top, left, right');
  });

  it('defaults to no motion, so existing layers do not change', () => {
    const d = deform3dSchema.parse({});
    expect(d).toEqual({ bend: 0, cup: 0, twist: 0, windStrength: 0, windSpeed: 1, anchor: 'bottom' });
    expect(isDeformActive(d)).toBe(false);
  });

  it('rejects out-of-range values and unknown anchors', () => {
    expect(deform3dSchema.safeParse({ bend: 1.5 }).success).toBe(false);
    expect(deform3dSchema.safeParse({ windSpeed: 5 }).success).toBe(false);
    expect(deform3dSchema.safeParse({ anchor: 'middle' }).success).toBe(false);
  });

  it('is an optional field on a stage layer', () => {
    const layer = stageLayerSchema.parse({ id: 'flag', kind: 'model3d', assembly3d: 'Primitive3D', primitiveShape: 'plane', deform3d: { bend: 0.5 } });
    expect(layer.deform3d?.bend).toBe(0.5);
    const plain = stageLayerSchema.parse({ id: 'b', kind: 'model3d', assembly3d: 'Primitive3D', primitiveShape: 'plane' });
    expect(plain.deform3d).toBeUndefined();
  });
});

describe('deform reference formula', () => {
  it('keeps the anchored edge still for every anchor and every time', () => {
    for (const anchor of ANCHORS) {
      for (const t of [0, 0.7, 3.1]) {
        for (const [x, y] of anchoredEdge(anchor)) {
          expect(deformDeltaZ(x, y, BOX, { ...FLAG, anchor }, t), `${anchor} t=${t}`).toBeCloseTo(0, 10);
        }
      }
    }
  });

  it('moves the free edge when bend is on', () => {
    const d = { ...FLAG, windStrength: 0, twist: 0, cup: 0, bend: 1, anchor: 'bottom' as const };
    const freeTop = deformDeltaZ(0, BOX.min[1] + BOX.size[1], BOX, d, 0);
    expect(freeTop).toBeGreaterThan(0.3);
  });

  it('is a function of film time only: same time gives the same offset, and wind changes it over time', () => {
    const d = { ...FLAG, bend: 0, cup: 0, twist: 0, windStrength: 0.8, anchor: 'left' as const };
    const a = deformDeltaZ(0.2, 0.1, BOX, d, 1.5);
    const b = deformDeltaZ(0.2, 0.1, BOX, d, 1.5);
    expect(a).toBe(b);
    expect(deformDeltaZ(0.2, 0.1, BOX, d, 0.2)).not.toBeCloseTo(a, 6);
  });

  it('with no wind, time does not matter', () => {
    const d = { ...FLAG, windStrength: 0, anchor: 'left' as const };
    expect(deformDeltaZ(0.4, 0.2, BOX, d, 0)).toBe(deformDeltaZ(0.4, 0.2, BOX, d, 9));
  });
});

describe('deform shader patch', () => {
  const chunks = '#include <common>\n#include <beginnormal_vertex>\n#include <begin_vertex>\n';

  it('adds the normal and vertex offset, and declares the uniforms', () => {
    const out = patchDeformVertex(chunks);
    expect(out).toContain('transformed.z += dfDz(position);');
    expect(out).toContain('objectNormal = dfNormal(position, objectNormal);');
    for (const u of ['uDfBend', 'uDfCup', 'uDfTwist', 'uDfWind', 'uDfSpeed', 'uDfAnchor', 'uDfTime', 'uDfMin', 'uDfSize']) {
      expect(out).toContain(`uniform`);
      expect(out).toContain(u);
    }
  });

  it('fails loudly when a chunk is missing, so a three.js upgrade cannot silently drop the deform', () => {
    expect(() => patchDeformVertex('#include <common>\n#include <begin_vertex>')).toThrow(/beginnormal_vertex/);
  });

  it('attaches to a real material, chains an existing onBeforeCompile, and drives the time uniform', () => {
    const material = new THREE.MeshPhysicalMaterial();
    let chained = false;
    material.onBeforeCompile = () => { chained = true; };
    const handle = attachDeform(material, BOX, FLAG);
    const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: chunks };
    material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    expect(chained).toBe(true);
    expect(shader.vertexShader).toContain('dfDz(position)');
    expect(shader.uniforms.uDfTime).toBe(handle.uniforms.uDfTime);
    handle.update(2.5);
    expect(handle.uniforms.uDfTime.value).toBe(2.5);
    expect(material.customProgramCacheKey()).toBe(`deform3d-${material.type}`);
  });
});

describe('deform wiring and budget', () => {
  const planeLayer = (extra: Record<string, unknown> = {}) => stageLayerSchema.parse({
    id: 'flag', kind: 'model3d', assembly3d: 'Primitive3D', primitiveShape: 'plane', material3d: 'mattePaperCraft', ...extra,
  });

  it('a deform plane stays within the triangle budget and matches the panel constant', () => {
    const group = buildProceduralForegroundGroup(planeLayer({ deform3d: { bend: 0.5 } }));
    let tris = 0;
    group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const geo = m.geometry;
      tris += (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
    });
    expect(tris).toBe(DEFORM_PANEL_TRIS);
    expect(tris).toBeLessThanOrEqual(DEFORM_TRI_BUDGET);
  });

  it('builds a deform plane quickly (cold, Node); the bound is generous so CI does not flake', () => {
    const t0 = performance.now();
    buildProceduralForegroundGroup(planeLayer({ deform3d: { bend: 0.5, windStrength: 0.4 } }));
    const ms = performance.now() - t0;
    console.log(`deform3d plane build (cold): ${ms.toFixed(2)} ms`);
    expect(ms).toBeLessThan(50);
  });

  it('film time, not local time, drives the deform uniform (Stage and Export agree)', () => {
    const layer = planeLayer({ deform3d: { windStrength: 0.5, anchor: 'left' } });
    const group = buildProceduralForegroundGroup(layer);
    updateProceduralForegroundGroup(group, layer, 0.4, { filmTimeSec: 7.25, bpm: 120 });
    const mesh = group.getObjectByProperty('isMesh', true) as THREE.Mesh;
    const mat = mesh.material as THREE.MeshPhysicalMaterial;
    expect(mat.customProgramCacheKey?.()).toBe(`deform3d-${mat.type}`);
    // The handle's time uniform is reached through userData.update; the uniform object is shared with the shader.
    const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '#include <common>\n#include <beginnormal_vertex>\n#include <begin_vertex>' };
    mat.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    expect(shader.uniforms.uDfTime.value).toBe(7.25);
  });

  it('a layer with no deform has no update hook and an unchanged material', () => {
    const group = buildProceduralForegroundGroup(planeLayer());
    expect(group.userData.update).toBeUndefined();
    const mesh = group.getObjectByProperty('isMesh', true) as THREE.Mesh;
    // Materials have a default cache key; the deform key must not be present on a plain layer.
    expect((mesh.material as THREE.Material).customProgramCacheKey()).not.toContain('deform3d');
  });

  it('the signature changes when deform changes, so the cache rebuilds', () => {
    const a = proceduralForegroundSignature(planeLayer());
    const b = proceduralForegroundSignature(planeLayer({ deform3d: { bend: 0.3 } }));
    expect(a).not.toBe(b);
  });

  it('deform on a non-plane shape is ignored by the renderer (no hook, no patch)', () => {
    const sphere = stageLayerSchema.parse({ id: 's', kind: 'model3d', assembly3d: 'Primitive3D', primitiveShape: 'sphere', deform3d: { bend: 0.9 } });
    const group = buildProceduralForegroundGroup(sphere);
    expect(group.userData.update).toBeUndefined();
  });

  it('geometryBox reports the plane extent in local space', () => {
    const box = geometryBox(new THREE.PlaneGeometry(2, 3, 2, 2));
    expect(box.size[0]).toBeCloseTo(2, 6);
    expect(box.size[1]).toBeCloseTo(3, 6);
  });
});
