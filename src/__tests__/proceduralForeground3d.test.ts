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
      getContext.mockImplementation(() => null);
    }
  });

  it('fades Group3D parts with layer opacity without rebuilding or losing authored part opacity', () => {
    const layer = stageLayerSchema.parse({
      id: 'fade-group', kind: 'model3d', assembly3d: 'Group3D', opacity: 0,
      parts3d: [
        { id: 'solid', kind: 'Primitive3D', primitiveShape: 'sphere', material3d: 'brushedMetal' },
        { id: 'glass', kind: 'Primitive3D', primitiveShape: 'sphere', material3d: 'frostedGlass', opacity: 0.6 },
      ],
    });
    const group = buildProceduralForegroundGroup(layer);
    const materials = new Map<string, THREE.Material>();
    group.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh && mesh.userData.groupPartId) materials.set(mesh.userData.groupPartId, mesh.material as THREE.Material);
    });
    const solid = materials.get('solid')!;
    const glass = materials.get('glass')!;
    expect(solid.opacity).toBe(0);
    expect(glass.opacity).toBe(0);
    updateProceduralForegroundGroup(group, { ...layer, opacity: 0.4 }, 0.4);
    const solidBase = solid.opacity / 0.4;
    const glassBase = glass.opacity / 0.4;
    expect(solid.opacity).toBeCloseTo(0.4);
    expect(glass.opacity).toBeCloseTo(0.24);
    expect(solid.transparent).toBe(true);
    expect(solid.depthWrite).toBe(false);
    expect(glass.transparent).toBe(true);
    expect(proceduralForegroundSignature(layer)).toBe(proceduralForegroundSignature({ ...layer, opacity: 1 }));
    expect(proceduralForegroundSignature(layer)).not.toBe(proceduralForegroundSignature({ ...layer, parts3d: [] }));
    updateProceduralForegroundGroup(group, { ...layer, opacity: 1 }, 2.25);
    expect(solid.opacity).toBeCloseTo(solidBase);
    expect(glass.opacity).toBeCloseTo(glassBase);
    expect(solid.transparent).toBe(false);
    expect(solid.depthWrite).toBe(true);
    updateProceduralForegroundGroup(group, { ...layer, opacity: 0.25 }, 0.4);
    expect(solid.opacity).toBeCloseTo(solidBase * 0.25);
    expect(glass.opacity).toBeCloseTo(glassBase * 0.25);
    disposeProceduralForegroundGroup(group);
  });

  it('fades Group3D toon outlines with their parent parts', () => {
    const layer = stageLayerSchema.parse({
      id: 'toon-group', kind: 'model3d', assembly3d: 'Group3D', material3d: 'toonInk', opacity: 0.5,
      parts3d: [{ id: 'toon', kind: 'Primitive3D', primitiveShape: 'sphere' }],
    });
    const group = buildProceduralForegroundGroup(layer);
    const outline = group.getObjectByName('toon-outline') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    expect(outline).toBeTruthy();
    expect(outline.material.opacity).toBeCloseTo(0.5);
    expect(outline.material.uniforms.uOpacity.value).toBeCloseTo(0.5);
    expect(outline.material.transparent).toBe(true);
    updateProceduralForegroundGroup(group, { ...layer, opacity: 1 }, 1);
    expect(outline.material.opacity).toBe(1);
    expect(outline.material.uniforms.uOpacity.value).toBe(1);
    expect(outline.material.transparent).toBe(false);
    disposeProceduralForegroundGroup(group);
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
