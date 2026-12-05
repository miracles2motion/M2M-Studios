import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  computePointCloudColors,
  sampleEarthContinents,
  sampleObjectSurface,
} from '../stage/three/pointCloud3d';
import {
  buildProceduralForegroundGroup,
  proceduralForegroundSignature,
  updateProceduralForegroundGroup,
} from '../stage/three/proceduralForeground3d';
import { stageLayerSchema } from '../types/motionDoc';

describe('V3.6 Point-Cloud & Stipple 3D Mode', () => {
  it('deterministically samples Extrude3D, Group3D, and earthContinents surface clouds', () => {
    const box = new THREE.BoxGeometry(1, 1, 1);
    const a = sampleObjectSurface(box, 120, 7);
    const b = sampleObjectSurface(box, 120, 7);
    expect(a.positions.length).toBe(360);
    expect(Array.from(a.positions)).toEqual(Array.from(b.positions));

    const globe = sampleEarthContinents(300, 11);
    expect(globe.positions.length).toBe(900);
    for (let i = 0; i < 300; i++) {
      const r = Math.hypot(globe.positions[i * 3], globe.positions[i * 3 + 1], globe.positions[i * 3 + 2]);
      expect(r).toBeCloseTo(0.88, 3);
    }
  });

  it('computes smooth 3D spatial and normal colorGradient across sampled dots', () => {
    const pos = new Float32Array([0, -1, 0, 0, 0, 0, 0, 1, 0]);
    const norm = new Float32Array([0, -1, 0, 0, 1, 0, 0, 1, 0]);
    const colors = computePointCloudColors(pos, norm, 3, {
      stops: ['#0000FF', '#FF0000'],
      axis: 'y',
    });
    expect(colors[2]).toBeGreaterThan(0.9); // blue at minY
    expect(colors[6]).toBeGreaterThan(0.9); // red at maxY
  });

  it('builds and updates THREE.Points circular-SDF dot clouds from Extrude3D and Group3D sources', () => {
    const layer = stageLayerSchema.parse({
      id: 'stipple-bolt',
      kind: 'model3d',
      assembly3d: 'VoxelSwarm3D',
      swarmFormation: 'coalesceToTarget',
      swarmSource: 'Extrude3D',
      geometryPathData: 'M 0 -1 L 0.5 0 L 0.1 0 L 0.3 1 L -0.5 0 L -0.1 0 Z',
      extrudeDepth: 0.2,
      formationProgress: 1,
      particleTier: 'massive',
      particleCount: 1200,
      particleShape3d: 'dot',
      particleSize: 0.02,
      colorGradient: { stops: ['#6366F1', '#EC4899', '#FB923C'], axis: 'diagonal' },
      depthFade: 0.75,
      backfaceOpacity: 0.35,
    });

    expect(proceduralForegroundSignature(layer)).toContain('Extrude3D');
    const group = buildProceduralForegroundGroup(layer);
    const points = group.getObjectByName('point-cloud-dots') as THREE.Points;
    expect(points).toBeTruthy();
    expect(points.isPoints).toBe(true);
    const mat = points.material as THREE.ShaderMaterial;
    expect(mat.uniforms.uDepthFade.value).toBeCloseTo(0.75, 4);
    expect(mat.uniforms.uBackfaceOpacity.value).toBeCloseTo(0.35, 4);
    expect(() => updateProceduralForegroundGroup(group, layer, 1.2, { filmTimeSec: 1.2, bpm: 120 })).not.toThrow();

    const groupLayer = stageLayerSchema.parse({
      id: 'stipple-group',
      kind: 'model3d',
      assembly3d: 'VoxelSwarm3D',
      swarmFormation: 'coalesceToTarget',
      swarmSource: 'Group3D',
      formationProgress: 0.85,
      particleTier: 'massive',
      particleCount: 800,
      particleShape3d: 'dot',
      parts3d: [
        { id: 'ear-l', kind: 'Primitive3D', primitiveShape: 'sphere', position: [-0.6, 0, 0], scale: [0.4, 0.5, 0.3] },
        { id: 'ear-r', kind: 'Primitive3D', primitiveShape: 'sphere', position: [0.6, 0, 0], scale: [0.4, 0.5, 0.3] },
      ],
    });
    const groupCloud = buildProceduralForegroundGroup(groupLayer);
    expect(groupCloud.getObjectByName('point-cloud-dots')).toBeTruthy();
    expect(() => updateProceduralForegroundGroup(groupCloud, groupLayer, 0.8, { filmTimeSec: 0.8, bpm: 120 })).not.toThrow();
  });
});
