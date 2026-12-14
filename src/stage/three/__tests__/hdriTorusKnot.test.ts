import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { stageLayerSchema, type EnvPreset } from '../../../types/motionDoc';
import { applyEnvironmentToGroup, envIntensityValue, getProceduralStudioEnvMap, resolveReflectionEnv } from '../materials3d';
import { torusKnotGeometry } from '../proceduralGeometry3d';
import { buildProceduralForegroundGroup, proceduralForegroundSignature } from '../proceduralForeground3d';
import { sampleAnalyticalLattice } from '../pointCloud3d';

describe('deterministic HDRI and torus knot', () => {
  it('keeps legacy reflection environments and gives each new HDRI a deterministic distinct texture', () => {
    const presets: EnvPreset[] = ['studioSoftbox', 'highContrastChrome', 'warmEditorial', 'darkNeon'];
    const textures = presets.map((preset) => getProceduralStudioEnvMap(preset));
    expect(new Set(textures).size).toBe(4);
    for (const [i, preset] of presets.entries()) {
      expect(getProceduralStudioEnvMap(preset)).toBe(textures[i]);
      expect(textures[i].mapping).toBe(THREE.EquirectangularReflectionMapping);
      expect(textures[i].image?.data?.some((v: number) => v > 1)).toBe(true);
    }
    expect(resolveReflectionEnv('warmEditorial', 'none')).toBe('warmEditorial');
    expect(resolveReflectionEnv(undefined, 'city')).toBe('city');
    expect(resolveReflectionEnv()).toBe('studio');
    expect(envIntensityValue()).toBe(1);
    expect(envIntensityValue(3)).toBe(2);
    expect(envIntensityValue(-1)).toBe(0);
  });

  it('applies explicit environment and intensity without accumulating changes', () => {
    const material = new THREE.MeshPhysicalMaterial({ envMapIntensity: 0.65 });
    const group = new THREE.Group(); group.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
    applyEnvironmentToGroup(group, 'darkNeon', 0.5);
    expect(material.envMap).toBe(getProceduralStudioEnvMap('darkNeon'));
    expect(material.envMapIntensity).toBeCloseTo(0.325);
    applyEnvironmentToGroup(group, 'darkNeon', 2);
    expect(material.envMapIntensity).toBeCloseTo(1.3);
    applyEnvironmentToGroup(group, 'none', 0);
    expect(material.envMap).toBeNull();
    expect(material.envMapIntensity).toBe(0);
  });

  it('builds a deterministic bounded knot and responds to knotP, knotQ and tubeRadius', () => {
    const a = torusKnotGeometry(2, 3, 0.1);
    const b = torusKnotGeometry(2, 3, 0.1);
    expect(a.getAttribute('position').array).toEqual(b.getAttribute('position').array);
    const size = a.boundingBox!.getSize(new THREE.Vector3());
    expect(Math.max(size.x, size.y, size.z)).toBeCloseTo(1.68);
    expect(torusKnotGeometry(3, 4, 0.1).getAttribute('position').array).not.toEqual(a.getAttribute('position').array);
    expect(torusKnotGeometry(2, 3, 0.2).getAttribute('position').array).not.toEqual(a.getAttribute('position').array);
    const cloud = sampleAnalyticalLattice('torusKnot', 100, 7, 2, 3, 0.1);
    expect(cloud.positions.length).toBe(300);
    expect(Array.from(cloud.positions).every(Number.isFinite)).toBe(true);
  });

  it('accepts knot fields on layers and Group3D parts and invalidates signatures', () => {
    const layer = stageLayerSchema.parse({ id: 'k', kind: 'model3d', assembly3d: 'Primitive3D', primitiveShape: 'torusKnot', knotP: 3, knotQ: 4, tubeRadius: 0.2, envPreset: 'highContrastChrome', envIntensity: 1.5 });
    const group = buildProceduralForegroundGroup(layer);
    expect(group.userData.proceduralKind).toBe('Primitive3D');
    expect(proceduralForegroundSignature(layer)).not.toBe(proceduralForegroundSignature({ ...layer, knotQ: 5 }));
    expect(stageLayerSchema.safeParse({ id: 'bad', kind: 'model3d', knotP: 0 }).success).toBe(false);
    expect(stageLayerSchema.safeParse({ id: 'bad', kind: 'model3d', envIntensity: 3 }).success).toBe(false);
    const part = stageLayerSchema.parse({ id: 'g', kind: 'model3d', assembly3d: 'Group3D', parts3d: [{ id: 'k', kind: 'Primitive3D', primitiveShape: 'torusKnot', knotP: 3, knotQ: 4, tubeRadius: 0.2 }] });
    expect(part.parts3d?.[0].knotQ).toBe(4);
  });
});
