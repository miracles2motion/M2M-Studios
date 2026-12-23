/**
 * Wave 3 gate — W3-B (GPU batching / instancing / compile telemetry).
 *
 * Source-level contracts plus unit checks on the pure batching helpers: the
 * Stage cannot be constructed headlessly, so the wiring assertions read the
 * module sources (the same technique the G3 PMREM gate uses).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import {
  MIN_BATCH_PARTS,
  MICRO_PART_RATIO,
  createParametricBatch,
  createParametricInstances,
  isShareableMaterial,
  materialSignature,
  planPartBatches,
} from '../stage/three/partBatching';
import { parseParametricScript } from '../parametric/parse';
import { evalScript, type EvalResult } from '../parametric/eval';

const src = (path: string): string => readFileSync(path, 'utf8');

async function run(script: string): Promise<EvalResult> {
  const parsed = parseParametricScript(script);
  expect(parsed.errors, `parse errors in:\n${script}`).toEqual([]);
  return evalScript(parsed.stmts);
}

describe('partBatching — pure planning helpers', () => {
  it('materialSignature is stable and discriminates materials', () => {
    const a = new THREE.MeshPhysicalMaterial({ color: 0xff0000, roughness: 0.4 });
    const b = new THREE.MeshPhysicalMaterial({ color: 0xff0000, roughness: 0.4 });
    const c = new THREE.MeshPhysicalMaterial({ color: 0x00ff00, roughness: 0.4 });
    expect(materialSignature(a)).toBe(materialSignature(b));
    expect(materialSignature(a)).not.toBe(materialSignature(c));
    // A clearcoat difference must not share a batch.
    const d = new THREE.MeshPhysicalMaterial({ color: 0xff0000, roughness: 0.4, clearcoat: 0.8 });
    expect(materialSignature(a)).not.toBe(materialSignature(d));
  });

  it('procedural-PBR materials are never shareable (per-geometry bbox uniform)', () => {
    const m = new THREE.MeshPhysicalMaterial();
    expect(isShareableMaterial(m)).toBe(true);
    m.userData.m2mProceduralPbr = { kind: 'wood' };
    expect(isShareableMaterial(m)).toBe(false);
  });

  it('planPartBatches groups indices by signature and enforces MIN_BATCH_PARTS', () => {
    expect(MIN_BATCH_PARTS).toBeGreaterThanOrEqual(3);
    expect(MICRO_PART_RATIO).toBeGreaterThan(0);
    // 'a' has 3 members -> batched; 'b' (2) and 'c' (1) fall back to meshes.
    const plan = planPartBatches(['a', 'a', 'a', 'b', 'b', 'c']);
    expect(plan.length).toBe(1);
    expect(plan[0]).toEqual([0, 1, 2]);
    for (const group of plan) expect(group.length).toBeGreaterThanOrEqual(MIN_BATCH_PARTS);
    // Below the minimum -> no batches at all.
    expect(planPartBatches(['a', 'a'])).toEqual([]);
  });

  it('createParametricInstances conjugates Z-up part matrices into the Y-up bake', () => {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshPhysicalMaterial();
    // A pure Z-up translation of 4 units must land on +Y in stage space.
    const zUp = new THREE.Matrix4().set(
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 4,
      0, 0, 0, 1,
    );
    const inst = createParametricInstances(geo, mat, Float32Array.from(zUp.toArray()));
    expect(inst.isInstancedMesh).toBe(true);
    expect(inst.count).toBe(1);
    const out = new THREE.Matrix4();
    inst.getMatrixAt(0, out);
    const pos = new THREE.Vector3().setFromMatrixPosition(out);
    expect(pos.x).toBeCloseTo(0, 6);
    expect(pos.y).toBeCloseTo(4, 6);
    expect(pos.z).toBeCloseTo(0, 6);
    inst.dispose();
    geo.dispose();
    mat.dispose();
  });

  it('createParametricBatch builds a BatchedMesh that records its members', () => {
    const g1 = new THREE.BoxGeometry(1, 1, 1);
    const g2 = new THREE.BoxGeometry(2, 1, 1);
    const mat = new THREE.MeshPhysicalMaterial();
    const g3 = new THREE.BoxGeometry(1, 2, 1);
    const members = [
      { name: 'a', geo: g1, material: mat, castShadow: true, receiveShadow: true },
      { name: 'b', geo: g2, material: mat, castShadow: true, receiveShadow: true },
      { name: 'c', geo: g3, material: mat, castShadow: true, receiveShadow: true },
    ];
    const batch = createParametricBatch(members);
    expect(batch).not.toBeNull();
    expect(batch!.isBatchedMesh).toBe(true);
    expect(batch!.name).toBe('parametric-script3d-batch');
    expect((batch!.userData.batchedParts as string[]).sort()).toEqual(['a', 'b', 'c']);
    batch!.dispose();
    g1.dispose();
    g2.dispose();
    g3.dispose();
    mat.dispose();
    // Below MIN_BATCH_PARTS the caller falls back to plain meshes.
    expect(createParametricBatch(members.slice(0, 2))).toBeNull();
  });
});

describe('parametric instance sets', () => {
  it('array() and radial() publish instanceBase + instanceMatrices', async () => {
    const array = await run('box(1,1,1) | array(4, step=(2, 0, 0))');
    expect(array.ok).toBe(true);
    expect(array.parts[0].instanceBase).toBeTruthy();
    expect(array.parts[0].instanceMatrices).toBeTruthy();
    expect(array.parts[0].instanceMatrices!.length % 16).toBe(0);
    expect(array.parts[0].instanceMatrices!.length / 16).toBeGreaterThanOrEqual(4);

    const radial = await run('cyl(0.5, 1, segs=24) | radial(6, 3)');
    expect(radial.ok).toBe(true);
    expect(radial.parts[0].instanceBase).toBeTruthy();
    expect(radial.parts[0].instanceMatrices!.length / 16).toBeGreaterThanOrEqual(6);

    // A plain box carries no instance set (solo parts are not instanced).
    const solo = await run('box(1,1,1)');
    expect(solo.ok).toBe(true);
    expect(solo.parts[0].instanceMatrices).toBeUndefined();
    expect(solo.parts[0].instanceBase).toBeUndefined();
  });

  it('re-evaluating an edited primitive yields a fresh instance set', async () => {
    const first = await run('box(1,1,1) | array(4, step=(2, 0, 0))');
    const edited = await run('box(2,1,1) | array(4, step=(2, 0, 0))');
    expect(edited.parts[0].instanceMatrices).toBeDefined();
    // Instance transforms are pure translations (identical for both scripts);
    // the BASE SOLID is what must be rebuilt from source, not inherited:
    // different corner coordinates than box(1,1,1).
    expect(edited.parts[0].instanceBase).toBeTruthy();
    const firstCorner = Array.from(first.parts[0].instanceBase!.positions.slice(0, 3));
    const editedCorner = Array.from(edited.parts[0].instanceBase!.positions.slice(0, 3));
    expect(editedCorner).not.toEqual(firstCorner);
    expect(edited.parts[0].mesh.positions.length).toBeGreaterThan(0);
  });
});

describe('W3-B wiring (source contracts)', () => {
  const bridge = src('src/parametric/sceneBridge.ts');
  const stage = src('src/stage/three/ThreeVolumetricStage.tsx');
  const docSchema = src('src/types/motionDoc.ts');
  const viewport = src('src/stage/StageViewport.tsx');

  it('buildParametricGroup plans batches and instances micro-parts', () => {
    expect(bridge).toContain('planPartBatches');
    expect(bridge).toContain('createParametricInstances');
    expect(bridge).toContain('createParametricBatch');
    // glbNodeOverrides parts stay individually addressable (explode/spin).
    expect(bridge).toContain('glbNodeOverrides');
    // Micro-part rule + material sharing gates.
    expect(bridge).toContain('MICRO_PART_RATIO');
    expect(bridge).toContain('isShareableMaterial');
  });

  it('the Stage pre-compiles with compileAsync and reports frame telemetry', () => {
    expect(stage).toContain('compileAsync(');
    expect(stage).toContain('frameP50Ms');
    expect(stage).toContain('frameP95Ms');
    expect(stage).toContain('frameMaxMs');
    expect(stage).toContain('frame0Ms');
  });

  it('render diagnostics carry geometry/texture counts and frame timing', () => {
    expect(src('src/stage/three/partBatching.ts')).toContain('parametric-script3d-batch');
    expect(docSchema).toContain('geometries');
    expect(docSchema).toContain('textures');
    expect(docSchema).toContain('frame0Ms');
    expect(docSchema).toContain('frameP50Ms');
    expect(docSchema).toContain('frameP95Ms');
    expect(docSchema).toContain('frameMaxMs');
    expect(viewport).toContain('frameP95Ms');
    expect(viewport).toContain('geometries');
  });
});
