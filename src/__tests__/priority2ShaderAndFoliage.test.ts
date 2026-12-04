import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  buildProceduralForegroundGroup,
  isProceduralForegroundAssembly,
  proceduralForegroundSignature,
  updateProceduralForegroundGroup,
} from '../stage/three/proceduralForeground3d';
import { buildAsset } from '../engine3d/buildAsset';
import { stageLayerSchema } from '../types/motionDoc';

describe('Priority 2 — GLSL ShaderStage3D & Organic 3D Foliage', () => {
  it('builds and deterministically updates all 6 ShaderStage3D GLSL presets', () => {
    const presets = [
      'liquidChrome',
      'volumetricAurora',
      'flutedGlass',
      'causticsField',
      'sdfMetaballs',
      'particleRibbon',
    ] as const;

    for (const shaderPreset of presets) {
      const layer = stageLayerSchema.parse({
        id: `sh-${shaderPreset}`,
        kind: 'model3d',
        name: `Shader ${shaderPreset}`,
        assembly3d: 'ShaderStage3D',
        shaderPreset,
        shaderIntensity: 1.2,
        shaderSpeed: 1.5,
        primitiveColor: '#00F5D4',
        emissiveColor: '#FF4D8D',
      });

      expect(isProceduralForegroundAssembly(layer.assembly3d)).toBe(true);
      expect(proceduralForegroundSignature(layer)).toContain(shaderPreset);

      const group = buildProceduralForegroundGroup(layer);
      const mesh = group.getObjectByName('shader-stage-mesh') as THREE.Mesh;
      expect(mesh).toBeTruthy();
      const mat = mesh.material as THREE.ShaderMaterial;
      expect(mat.isShaderMaterial).toBe(true);

      updateProceduralForegroundGroup(group, layer, 1.2, { filmTimeSec: 1.2, bpm: 120 });
      expect(mat.uniforms.uTime.value).toBeCloseTo(1.8, 4);
    }
  });

  it('builds botanical curved leaf blades on tree assets within triangle budget', () => {
    const { object, budget } = buildAsset({
      asset: 'tree.oak',
      tier: 'mid',
      params: { kind: 'oak', density: 0.7, season: 'summer', seed: 42 },
    });

    expect(budget.tris).toBeGreaterThan(0);
    let instanced: THREE.InstancedMesh | null = null;
    object.traverse((obj: THREE.Object3D) => {
      if ((obj as THREE.InstancedMesh).isInstancedMesh) {
        instanced = obj as THREE.InstancedMesh;
      }
    });
    expect(instanced).not.toBeNull();
    // 6-tri curved leaf blade (7 vertices, 18 indices) instead of 20-tri icosahedron
    expect(instanced!.geometry.getIndex()?.count).toBe(18);
  });
});
