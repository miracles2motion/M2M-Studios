import { describe, expect, it } from 'vitest';
import { beatNodeSchema, stageLayerSchema } from '../types/motionDoc';
import { buildProceduralForegroundGroup, updateProceduralForegroundGroup } from '../stage/three/proceduralForeground3d';
import * as THREE from 'three';

const swarm = (extra: Record<string, unknown>) => ({ id: 's', kind: 'model3d', assembly3d: 'VoxelSwarm3D', ...extra });

describe('massive swarm tier (100k+ instanced particles)', () => {
  it('standard swarms still reject more than 300 particles; massive accepts up to 100,000', () => {
    expect(stageLayerSchema.parse(swarm({ particleCount: 300 })).particleCount).toBe(300);
    expect(stageLayerSchema.safeParse(swarm({ particleCount: 100000, particleTier: 'massive' })).success).toBe(true);
    expect(stageLayerSchema.safeParse(swarm({ particleCount: 100001, particleTier: 'massive' })).success).toBe(false);
    const beat = (layer: Record<string, unknown>) => beatNodeSchema.safeParse({ id: 'b', displayName: 'b', role: 'premise', durationSec: 3, layers: [layer] });
    expect(beat(swarm({ particleCount: 301 })).success).toBe(false);
    expect(beat(swarm({ particleCount: 301, particleTier: 'massive' })).success).toBe(true);
  });

  it('physicsSettle cannot use the massive tier', () => {
    const beat = beatNodeSchema.safeParse({ id: 'b', displayName: 'b', role: 'premise', durationSec: 3, layers: [swarm({ particleCount: 200, particleTier: 'massive', swarmFormation: 'physicsSettle' })] });
    expect(beat.success).toBe(false);
  });

  it('builds one instance per particle across the palette groups, with finite matrices and no shadow casting', () => {
    const layer = stageLayerSchema.parse(swarm({ particleCount: 20000, particleTier: 'massive', particlePalette: ['#7CFFB2', '#6A8CFF', '#FFB347'], castShadow3d: true }));
    const group = buildProceduralForegroundGroup(layer);
    const meshes = group.children.flatMap((c) => (c as THREE.Group).children).filter((c): c is THREE.InstancedMesh => (c as THREE.InstancedMesh).isInstancedMesh);
    const total = meshes.reduce((s, m) => s + m.count, 0);
    expect(total).toBe(20000);
    expect(meshes.every((m) => !m.castShadow)).toBe(true);
    updateProceduralForegroundGroup(group, layer, 1.25);
    const values = meshes[0].instanceMatrix.array;
    expect(Array.from(values.slice(0, 64)).every((v) => Number.isFinite(v))).toBe(true);
  });

  it('is deterministic: the same time gives the same matrices', () => {
    const layer = stageLayerSchema.parse(swarm({ particleCount: 5000, particleTier: 'massive', swarmFormation: 'wave' }));
    const a = buildProceduralForegroundGroup(layer);
    const b = buildProceduralForegroundGroup(layer);
    updateProceduralForegroundGroup(a, layer, 2.5);
    updateProceduralForegroundGroup(b, layer, 2.5);
    const ma = (a.children[0] as THREE.Group).children[0] as THREE.InstancedMesh;
    const mb = (b.children[0] as THREE.Group).children[0] as THREE.InstancedMesh;
    expect(Array.from(ma.instanceMatrix.array)).toEqual(Array.from(mb.instanceMatrix.array));
  });
});
