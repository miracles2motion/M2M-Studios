import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createStudio3DMaterial, getProceduralStudioEnvMap } from '../stage/three/materials3d';
import { webglBloomPlan } from '../stage/three/ssao3d';
import { resolveCameraTarget } from '../stage/three/sceneRig3d';
import { poseRigGroup3d, rigLayerSignature, buildRigGroup3d } from '../stage/three/rigStage3d';
import { evaluateUploadedGlbMotion } from '../stage/three/uploadedGlb';
import { buildOceanCalm } from '../engine3d/scenes/presets';
import { BUILTIN_RIGS } from '../ai/rigLibrary';
import { beatNodeSchema, stageLayerSchema } from '../types/motionDoc';

describe('Milestone 3 — 3D Visuals, Lighting, Rigs & GLB Determinism', () => {
  it('generates HDR FloatType studio environment map and tier-gated micro-texture bump maps', () => {
    const env = getProceduralStudioEnvMap();
    expect(env.type).toBe(THREE.FloatType);
    const data = env.image.data as Float32Array;
    let peak = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] > peak) peak = data[i];
    }
    expect(peak).toBeGreaterThan(1.5);

    const balancedClay = createStudio3DMaterial({ preset: 'pixarSoftClay', colorHex: '#FF7B54', tier: 'balanced' }) as THREE.MeshPhysicalMaterial;
    const lowClay = createStudio3DMaterial({ preset: 'pixarSoftClay', colorHex: '#FF7B54', tier: 'low' }) as THREE.MeshPhysicalMaterial;
    expect(balancedClay.bumpMap).not.toBeNull();
    expect(lowClay.bumpMap).toBeNull();
  });

  it('computes bounded WebGL HDR bloom parameters', () => {
    expect(webglBloomPlan(0)).toBeNull();
    expect(webglBloomPlan(-0.2)).toBeNull();
    // Wave 3A §1.3 (W3-G1): threshold reads HDR radiance above 1.0 (default
    // 1.25, range 0.5..3.0) and strength sits in the 0.15..0.35 band.
    const p = webglBloomPlan(0.8)!;
    expect(p.threshold).toBe(1.25);
    expect(p.threshold).toBeGreaterThan(1);
    expect(p.intensity).toBeGreaterThan(0.15);
    expect(p.intensity).toBeLessThanOrEqual(0.35);
    // Authored threshold wins and is clamped into the schema band.
    expect(webglBloomPlan(0.5, 2.4)!.threshold).toBe(2.4);
    expect(webglBloomPlan(0.5, 99)!.threshold).toBe(3);
    expect(webglBloomPlan(0.5, 0.01)!.threshold).toBe(0.5);
    expect(webglBloomPlan(0.5, Number.NaN)!.threshold).toBe(1.25);
    // Strength 1.0 (the schema maximum) is the top of the band.
    expect(webglBloomPlan(1)!.intensity).toBeCloseTo(0.35, 6);
  });

  it('unlocks camera lookAt via explicit coordinates or focusAnchor rack tracking', () => {
    const explicitBeat = beatNodeSchema.parse({
      id: 'b-look',
      role: 'hook',
      camera: { lookAt: { x: 1.5, y: -0.5, z: 0.4 } },
      layers: [],
    });
    expect(resolveCameraTarget(explicitBeat, 38, 16 / 9, 0.5)).toEqual([1.5, -0.5, 0.4]);

    const rackBeat = beatNodeSchema.parse({
      id: 'b-rack',
      role: 'hook',
      durationSec: 4,
      camera: { focusAnchorA: 'a1', focusAnchorB: 'a2', focusRackSec: 2 },
      layers: [
        { id: 'a1', kind: 'model3d', x: 20, y: 50, z: 0 },
        { id: 'a2', kind: 'model3d', x: 80, y: 50, z: 0 },
      ],
    });
    const tStart = resolveCameraTarget(rackBeat, 38, 1, 0);
    const tEnd = resolveCameraTarget(rackBeat, 38, 1, 2.5);
    expect(tStart[0]).toBeLessThan(0);
    expect(tEnd[0]).toBeGreaterThan(0);
  });

  it('poses 3D rig joints across X/Y/Z axes and reflects jointAngles3d in rigLayerSignature', () => {
    const def = BUILTIN_RIGS.find((r) => r.id === 'soft-character')!;
    const group = buildRigGroup3d(def, 'pixarSoftClay');
    const layer = stageLayerSchema.parse({
      id: 'rig-3d',
      kind: 'rig_anchor',
      rig: {
        rigId: def.id,
        dimension: '3d',
        jointAngles: {},
        jointAngles3d: { head: { x: 15, y: -25, z: 10 } },
      },
    });
    poseRigGroup3d(group, def, layer, 0);
    const head = group.getObjectByName('joint:head')!;
    expect(head.rotation.x).toBeCloseTo(THREE.MathUtils.degToRad(15), 4);
    expect(head.rotation.y).toBeCloseTo(THREE.MathUtils.degToRad(-25), 4);

    const sigA = rigLayerSignature(def, layer);
    const sigB = rigLayerSignature(def, {
      ...layer,
      rig: { ...layer.rig!, jointAngles3d: { head: { x: 30, y: -25, z: 10 } } },
    });
    expect(sigA).not.toEqual(sigB);
  });

  it('sets uploaded GLB spinSpeed deterministically rather than accumulating', () => {
    const group = new THREE.Group();
    group.rotation.y = 0.5;
    evaluateUploadedGlbMotion(group, 1.0, 2.0);
    const first = group.rotation.y;
    evaluateUploadedGlbMotion(group, 1.0, 2.0);
    expect(group.rotation.y).toBeCloseTo(first, 6);
    expect(first).toBeCloseTo(2.5, 6);
  });

  it('animates ocean.calm buoys buoyantly over time', () => {
    const ocean = buildOceanCalm({ seed: 1, density: 0.8 }, 'mid');
    const buoyMesh = ocean.object.children.find((c) => (c as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh;
    expect(buoyMesh).toBeDefined();
    const m0 = new THREE.Matrix4();
    const m1 = new THREE.Matrix4();
    buoyMesh.getMatrixAt(0, m0);
    ocean.update(1.7);
    buoyMesh.getMatrixAt(0, m1);
    expect(m0.elements[13]).not.toBeCloseTo(m1.elements[13], 4);
  });
});
