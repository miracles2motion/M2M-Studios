import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { stageLayerSchema, materialGraphSchema } from '../types/motionDoc';
import {
  applyMaterialGraphToGroup,
  evaluateMaterialGraph,
  materialGraphPulse,
  materialGraphRateHz,
} from '../stage/three/materialGraph3d';
import { buildProceduralForegroundGroup, proceduralForegroundSignature, updateProceduralForegroundGroup } from '../stage/three/proceduralForeground3d';

const emissiveGraph = { emissive: { color: '#FF8A3D', peak: 1.5, rate: 'beat' as const } };

describe('material graph (Phase 1, allow-listed)', () => {
  it('accepts only the named nodes and rejects arbitrary keys', () => {
    expect(materialGraphSchema.safeParse(emissiveGraph).success).toBe(true);
    expect(materialGraphSchema.safeParse({ shader: 'custom glsl' }).success).toBe(false);
    expect(materialGraphSchema.safeParse({ emissive: { color: '#FFFFFF', peak: 1, script: 'x' } }).success).toBe(false);
    expect(materialGraphSchema.safeParse({ emissive: { color: 'red', peak: 1 } }).success).toBe(false);
    expect(materialGraphSchema.safeParse({ roughness: { base: 2 } }).success).toBe(false);
  });

  it('is optional on a stage layer and defaults nothing when absent', () => {
    const plain = stageLayerSchema.parse({ id: 'p', kind: 'model3d', assembly3d: 'Primitive3D' });
    expect(plain.materialGraph).toBeUndefined();
    const graphed = stageLayerSchema.parse({ id: 'g', kind: 'model3d', assembly3d: 'Primitive3D', materialGraph: emissiveGraph });
    expect(graphed.materialGraph?.emissive?.rate).toBe('beat');
  });

  it('maps musical rates to the bpm grid (one beat = 60 / bpm seconds)', () => {
    expect(materialGraphRateHz('beat', 120)).toBeCloseTo(2, 6);
    expect(materialGraphRateHz('half', 120)).toBeCloseTo(1, 6);
    expect(materialGraphRateHz('bar', 120)).toBeCloseTo(0.5, 6);
    expect(materialGraphRateHz('beat', Number.NaN)).toBeCloseTo(2, 6);
  });

  it('pulses peak on the downbeat and trough on the off-beat, deterministically', () => {
    expect(materialGraphPulse(0, 'beat', 120)).toBeCloseTo(1, 6);
    expect(materialGraphPulse(0.25, 'beat', 120)).toBeCloseTo(0, 6);
    expect(materialGraphPulse(3.7, 'beat', 96)).toBe(materialGraphPulse(3.7, 'beat', 96));
  });

  it('evaluates emissive peak and roughness swing within their bounds', () => {
    const graph = { emissive: { color: '#FF8A3D', peak: 1.5, rate: 'beat' as const }, roughness: { base: 0.5, depth: 0.3, rate: 'beat' as const } };
    const downbeat = evaluateMaterialGraph(graph, 0, 120);
    expect(downbeat.emissiveHex).toBe('#FF8A3D');
    expect(downbeat.emissiveIntensity).toBeCloseTo(1.5, 6);
    expect(downbeat.roughness).toBeCloseTo(0.8, 6);
    const offbeat = evaluateMaterialGraph(graph, 0.25, 120);
    expect(offbeat.emissiveIntensity).toBeCloseTo(0, 6);
    expect(offbeat.roughness).toBeCloseTo(0.2, 6);
    expect(evaluateMaterialGraph(undefined, 1, 120)).toEqual({});
  });

  it('writes emissive and roughness onto standard materials in a foreground group', () => {
    const layer = stageLayerSchema.parse({
      id: 'g', kind: 'model3d', assembly3d: 'Primitive3D', primitiveShape: 'sphere',
      materialGraph: { emissive: { color: '#00FFAA', peak: 2, rate: 'beat' }, roughness: { base: 0.4, depth: 0.2, rate: 'beat' } },
    });
    const group = buildProceduralForegroundGroup(layer);
    applyMaterialGraphToGroup(group, layer.materialGraph, 0, 120);
    const mesh = group.getObjectByName('procedural-foreground-pivot')!.children[0] as THREE.Mesh;
    const material = mesh.material as THREE.MeshStandardMaterial;
    expect(material.emissiveIntensity).toBeCloseTo(2, 6);
    expect(material.roughness).toBeCloseTo(0.6, 6);
  });

  it('drives the pulse through the per-frame update using film time and bpm', () => {
    const layer = stageLayerSchema.parse({
      id: 'g', kind: 'model3d', assembly3d: 'Primitive3D', primitiveShape: 'sphere',
      materialGraph: { emissive: { color: '#00FFAA', peak: 2, rate: 'beat' } },
    });
    const group = buildProceduralForegroundGroup(layer);
    const mesh = group.getObjectByName('procedural-foreground-pivot')!.children[0] as THREE.Mesh;
    const material = mesh.material as THREE.MeshStandardMaterial;
    updateProceduralForegroundGroup(group, layer, 0, { filmTimeSec: 0.25, bpm: 120 });
    expect(material.emissiveIntensity).toBeCloseTo(0, 6);
    updateProceduralForegroundGroup(group, layer, 0, { filmTimeSec: 0, bpm: 120 });
    expect(material.emissiveIntensity).toBeCloseTo(2, 6);
  });

  it('is absent from presets that do not opt in, so existing presets are unchanged', () => {
    const layer = stageLayerSchema.parse({ id: 'q', kind: 'model3d', assembly3d: 'Primitive3D', primitiveShape: 'sphere', material3d: 'brushedMetal' });
    expect(proceduralForegroundSignature(layer)).not.toContain('"emissive"');
  });

  it('changes the cache signature when the graph changes so the material is rebuilt', () => {
    const a = stageLayerSchema.parse({ id: 's', kind: 'model3d', assembly3d: 'Primitive3D', materialGraph: emissiveGraph });
    const b = { ...a, materialGraph: { emissive: { color: '#00FFAA', peak: 2, rate: 'beat' as const } } };
    expect(proceduralForegroundSignature(a)).not.toBe(proceduralForegroundSignature(b));
  });
});
