import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { stageLayerSchema } from '../types/motionDoc';
import {
  buildProceduralForegroundGroup,
  disposeProceduralForegroundGroup,
  proceduralForegroundSignature,
  updateProceduralForegroundGroup,
} from '../stage/three/proceduralForeground3d';

describe('procedural foreground 3D', () => {
  it('builds deterministic primitive geometry and a validated text face decal', () => {
    const context = {
      fillRect: vi.fn(),
      measureText: vi.fn(() => ({ width: 140 })),
      fillText: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context);
    const layer = stageLayerSchema.parse({
      id: 'hero-cube', kind: 'model3d', assembly3d: 'Primitive3D',
      primitiveShape: 'roundedCube', primitiveColor: '#6C4CF1', bevelRadius: 0.2,
      faceDecals: { front: { kind: 'text', text: 'M2M', color: '#FFFFFF', scale: 0.55 } },
    });
    try {
      const group = buildProceduralForegroundGroup(layer);
      const pivot = group.getObjectByName('procedural-foreground-pivot')!;
      expect(pivot.children).toHaveLength(2);
      expect((pivot.children[0] as THREE.Mesh).geometry).toBeInstanceOf(THREE.BufferGeometry);
      const decal = pivot.children[1] as THREE.Mesh;
      expect((decal.material as THREE.MeshBasicMaterial).map).toBeInstanceOf(THREE.CanvasTexture);
      expect(context.fillText).toHaveBeenCalled();
      expect((context.fillText as unknown as ReturnType<typeof vi.fn>).mock.calls[0][3]).toBeCloseTo(242, 5);
      expect(proceduralForegroundSignature(layer)).toBe(proceduralForegroundSignature({ ...layer }));
      expect(proceduralForegroundSignature(layer)).not.toBe(proceduralForegroundSignature({ ...layer, primitiveColor: '#FFFFFF' }));
      disposeProceduralForegroundGroup(group);
    } finally {
      getContext.mockRestore();
    }
  });

  it('updates an instanced voxel swarm deterministically at random-seek times', () => {
    const layer = stageLayerSchema.parse({
      id: 'swarm', kind: 'model3d', assembly3d: 'VoxelSwarm3D',
      particleCount: 24, particleShape3d: 'cube', particlePalette: ['#84CC16', '#8B5CF6'],
      swarmFormation: 'coalesceToTarget', swarmTargetShape: 'coin', formationProgress: 0.35, spinSpeed: 0.2,
    });
    const group = buildProceduralForegroundGroup(layer);
    const pivot = group.getObjectByName('procedural-foreground-pivot')!;
    expect(pivot.children).toHaveLength(2);
    expect(pivot.children.reduce((sum, child) => sum + (child as THREE.InstancedMesh).count, 0)).toBe(24);

    updateProceduralForegroundGroup(group, layer, 2.25);
    const swarm = pivot.children[0] as THREE.InstancedMesh;
    const first = new THREE.Matrix4();
    swarm.getMatrixAt(0, first);
    updateProceduralForegroundGroup(group, layer, 0.4);
    updateProceduralForegroundGroup(group, layer, 2.25);
    const repeated = new THREE.Matrix4();
    swarm.getMatrixAt(0, repeated);
    expect(repeated.elements).toEqual(first.elements);
    expect(pivot.rotation.y).toBeCloseTo(2.25 * layer.spinSpeed);

    const halfway = { ...layer, formationProgress: 0.5 };
    updateProceduralForegroundGroup(group, halfway, 2.25);
    const halfwayMatrix = new THREE.Matrix4();
    swarm.getMatrixAt(0, halfwayMatrix);
    expect(halfwayMatrix.elements).not.toEqual(first.elements);
    disposeProceduralForegroundGroup(group);
  });
});
