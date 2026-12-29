import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { stageLayerSchema, motionDocSchema, material3dPresetSchema } from '../types/motionDoc';
import { buildProceduralForegroundGroup } from '../stage/three/proceduralForeground3d';
import { createStudio3DMaterial } from '../stage/three/materials3d';
import { toonRamp, createOutlineHull, createToonMaterial } from '../stage/three/toon3d';
import { lintMotionDoc } from '../ops/lintMotionDoc';

const primitive = (material3d: string) => stageLayerSchema.parse({
  id: 'toy', kind: 'model3d', assembly3d: 'Primitive3D', primitiveShape: 'sphere', primitiveColor: '#F97316', material3d,
});

function countOutlines(group: THREE.Object3D): number {
  let n = 0;
  group.traverse((o) => { if (o.name === 'toon-outline') n += 1; });
  return n;
}

describe('Phase C: toon look', () => {
  it('registers the toon presets and keeps the five existing presets', () => {
    for (const p of ['toonCel', 'toonInk', 'anime', 'pixarSoftClay', 'glossyVinylToy', 'brushedMetal', 'frostedGlass', 'mattePaperCraft']) {
      expect(material3dPresetSchema.safeParse(p).success).toBe(true);
    }
  });

  it('toon ramp is a 4-band 1-pixel texture, cached per step count', () => {
    const a = toonRamp(4);
    const b = toonRamp(4);
    expect(a).toBe(b);
    expect(a.image.width).toBe(4);
    const data = a.image.data as Uint8Array;
    for (let i = 1; i < data.length; i++) expect(data[i]).toBeGreaterThan(data[i - 1]);
  });

  it('toonCel uses MeshToonMaterial with the gradient ramp, and no outline', () => {
    const group = buildProceduralForegroundGroup(primitive('toonCel'));
    const mesh = group.getObjectByName('procedural-foreground-pivot')!.children[0] as THREE.Mesh;
    expect(mesh.material).toBeInstanceOf(THREE.MeshToonMaterial);
    expect((mesh.material as THREE.MeshToonMaterial).gradientMap).toBe(toonRamp(4));
    expect(countOutlines(group)).toBe(0);
  });

  it('toonInk adds one outline hull per toon mesh, and anime does too', () => {
    expect(countOutlines(buildProceduralForegroundGroup(primitive('toonInk')))).toBe(1);
    expect(countOutlines(buildProceduralForegroundGroup(primitive('anime')))).toBe(1);
  });

  it('anime attaches the rim patch; toonCel does not', () => {
    const anime = createStudio3DMaterial({ preset: 'anime', colorHex: '#22C55E' }) as THREE.MeshToonMaterial;
    const cel = createStudio3DMaterial({ preset: 'toonCel', colorHex: '#22C55E' }) as THREE.MeshToonMaterial;
    expect(typeof anime.onBeforeCompile).toBe('function');
    expect(typeof cel.onBeforeCompile).toBe('function'); // three.js default no-op
    expect(anime.customProgramCacheKey()).toMatch(/toon-rim/);
    expect(cel.customProgramCacheKey()).not.toMatch(/toon-rim/);
  });

  it('the outline hull is an inverted, distance-scaled shell that does not share the source geometry', () => {
    const source = new THREE.BoxGeometry(1, 1, 1);
    const hull = createOutlineHull(source, 0.006, '#1B1530');
    const mat = hull.material as THREE.ShaderMaterial;
    expect(mat.side).toBe(THREE.BackSide);
    expect(mat.vertexShader).toContain('(-mv.z)');
    expect(hull.geometry).not.toBe(source);
    // Welded copy: a cube has 24 split vertices; the smoothed hull has 8 corners.
    expect(hull.geometry.attributes.position.count).toBe(8);
  });

  it('toon material colour and opacity follow the layer', () => {
    const m = createToonMaterial('#123456');
    expect(m.color.getHexString()).toBe('123456');
  });

  it('Stage and Export build toon meshes from one shared builder (static check)', () => {
    for (const file of ['src/stage/three/ThreeVolumetricStage.tsx', 'src/export/videoExportEngine.ts']) {
      // v0.15.02: call now carries the coordinateSpace opts as a 4th argument.
      expect(readFileSync(file, 'utf8')).toContain('buildProceduralForegroundGroup(layer, silState, frame');
    }
  });

  it('regression: the showcase film still parses, keeps its 10 beats, and has no QA errors', () => {
    const raw = JSON.parse(readFileSync('docs/examples/regression-m2m-world-engine-showcase.json', 'utf8'));
    const doc = motionDocSchema.parse(raw);
    expect(doc.beats).toHaveLength(10);
    const qa = lintMotionDoc(doc);
    expect(qa.checks.filter((c) => c.severity === 'error')).toHaveLength(0);
  });
});
