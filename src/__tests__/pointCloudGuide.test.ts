import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { serializeDocForAi } from '../ai/coDirectorBrain';
import { applyStudioEdits } from '../ai/studioEdits';
import { importProjectJson } from '../export/projectJson';
import { buildProceduralForegroundGroup, disposeProceduralForegroundGroup, updateProceduralForegroundGroup } from '../stage/three/proceduralForeground3d';
import { isEarthLandMask } from '../stage/three/pointCloud3d';
import { group3dPartSchema, motionDocSchema, primitive3dShapeSchema, stageLayerSchema, swarmColorGradientSchema, type StageLayer } from '../types/motionDoc';

const PUBLIC = path.resolve(__dirname, '../../public');
const read = (rel: string) => fs.readFileSync(path.join(PUBLIC, rel), 'utf8');
const fixture = () => read('docs/examples/point-cloud-storyboard.json');
const docs = () => [read('llms.txt'), read('llms-full.txt'), read('docs/m2m-project-json-spec.md'), read('docs/m2m-project-json-spec.txt')];
const exampleBlock = (text: string) => text.match(/<!-- point-cloud-examples:start -->\s*```json\s*([\s\S]*?)\s*```\s*<!-- point-cloud-examples:end -->/)?.[1];
const enumValues = (field: keyof typeof stageLayerSchema.shape) => (stageLayerSchema.shape[field] as any).removeDefault().options as string[];
const clouds = (doc: ReturnType<typeof motionDocSchema.parse>) => doc.beats.flatMap((b) => b.layers.filter((l) => l.kind === 'model3d'));

function points(layer: StageLayer): THREE.Points {
  const group = buildProceduralForegroundGroup(layer);
  updateProceduralForegroundGroup(group, layer, 0.5, { filmTimeSec: 0.5, bpm: 120 });
  const result = group.getObjectByName('point-cloud-dots') as THREE.Points;
  expect(result?.isPoints).toBe(true);
  return result;
}

function disposePoints(result: THREE.Points) {
  if (result.parent?.parent) disposeProceduralForegroundGroup(result.parent.parent as THREE.Group);
}

describe('point-cloud guide and deterministic storyboard', () => {
  it('synchronizes field ranges, defaults and identical valid layer examples across all public guide surfaces', () => {
    const surfaces = docs();
    const examples = surfaces.map(exampleBlock);
    expect(examples.every(Boolean)).toBe(true);
    expect(new Set(examples).size).toBe(1);
    expect(read('guide.html')).toContain('/docs/examples/point-cloud-storyboard.json');
    expect(read('sitemap.xml')).toContain('/docs/examples/point-cloud-storyboard.json');
    const parsed = JSON.parse(examples[0]!);
    expect(parsed.map((l: StageLayer) => l.swarmSource)).toEqual(['primitive', 'Extrude3D', 'Group3D', 'earthContinents']);
    expect(parsed.map((l: StageLayer) => l.pointSamplingMode)).toEqual(['auto', 'poisson', 'lattice', 'random']);
    const doc = motionDocSchema.parse({ title: 'Guide point cloud examples', beats: [{ id: 'examples', durationSec: 1, layers: parsed }] });
    expect(clouds(doc)).toHaveLength(4);
    const story = motionDocSchema.parse(JSON.parse(fixture()));
    for (const [i, layer] of clouds(story).entries()) {
      const example = parsed[i];
      for (const key of ['id', 'swarmSource', 'swarmTargetShape', 'pointSamplingMode', 'vectorSeed', 'geometryPathData', 'extrudeDepth', 'parts3d', 'edgeEmphasis', 'earthSilhouetteDots']) {
        if (example[key] !== undefined) expect(layer[key as keyof StageLayer], `${layer.id}.${key}`).toEqual(example[key]);
      }
    }
    for (const text of surfaces) {
      for (const token of ['pointSamplingMode', 'pointOpacity', 'pointFresnelBoost', 'edgeEmphasis', 'earthSilhouetteDots', 'depthFade', 'backfaceOpacity', 'swarmTargetShape', 'formationProgress', 'vectorSeed', 'pointWeight', 'colorGradient', 'point-cloud-storyboard.json']) expect(text, token).toContain(token);
      expect(text).toContain('0.35'); expect(text).toContain('0.22'); expect(text).toMatch(/100,?000/);
    }
  });

  it('matches the generated enum index to Zod and preserves explicit point-cloud bounds/defaults', () => {
    const fields = ['particleTier', 'particleShape3d', 'swarmFormation', 'swarmSource', 'pointSamplingMode'] as const;
    const values = Object.fromEntries(fields.map((field) => [field, enumValues(field)]));
    values.swarmTargetShape = primitive3dShapeSchema.options;
    values.colorGradientAxis = swarmColorGradientSchema.shape.axis.removeDefault().options;
    for (const text of [read('docs/m2m-project-json-spec.txt'), read('llms-full.txt')]) {
      for (const [field, options] of Object.entries(values)) {
        expect(text).toContain(`- ${field} (${options.length}): ${options.map((v) => '`' + v + '`').join(' ')}`);
      }
    }
    const layer = stageLayerSchema.parse({ id: 'defaults', kind: 'model3d', assembly3d: 'VoxelSwarm3D' });
    expect(layer).toMatchObject({ particleCount: 96, particleTier: 'standard', particleShape3d: 'cube', particleSize: 0.025, swarmFormation: 'wave', swarmSource: 'primitive', swarmTargetShape: 'roundedCube', formationProgress: 0, pointSamplingMode: 'auto', pointOpacity: 1, pointFresnelBoost: 0.35, edgeEmphasis: 0, earthSilhouetteDots: false, depthFade: 0, backfaceOpacity: 1, vectorSeed: 1 });
    for (const [key, min, max] of [['pointOpacity', 0, 1], ['pointFresnelBoost', 0, 2], ['edgeEmphasis', 0, 1], ['depthFade', 0, 1], ['backfaceOpacity', 0, 1], ['particleSize', 0.004, 0.15], ['formationProgress', 0, 1], ['vectorSeed', 0, 999999]] as const) {
      expect(stageLayerSchema.safeParse({ id: 'min', kind: 'model3d', [key]: min }).success, `${key}:min`).toBe(true);
      expect(stageLayerSchema.safeParse({ id: 'max', kind: 'model3d', [key]: max }).success, `${key}:max`).toBe(true);
      expect(stageLayerSchema.safeParse({ id: 'low', kind: 'model3d', [key]: min - 0.001 }).success, `${key}:low`).toBe(false);
      expect(stageLayerSchema.safeParse({ id: 'high', kind: 'model3d', [key]: max + 0.001 }).success, `${key}:high`).toBe(false);
    }
    expect(group3dPartSchema.parse({ id: 'knot', kind: 'Primitive3D', primitiveShape: 'torusKnot', tubeRadius: 0.5 }).tubeRadius).toBe(0.5);
  });

  it('imports the four-beat storyboard without changing the authored seeds or sources', () => {
    const raw = JSON.parse(fixture());
    const parsed = motionDocSchema.parse(raw);
    const imported = importProjectJson(fixture()).doc;
    expect(imported.beats).toHaveLength(4);
    expect(imported.beats.reduce((n, b) => n + b.durationSec, 0)).toBe(4);
    expect(imported.format).toMatchObject({ aspectRatio: '16:9', resolutionTier: '480p', fps: 24 });
    expect(imported.audio.musicEnabled).toBe(false); expect(imported.watermark.enabled).toBe(false);
    expect(clouds(imported).map((l) => [l.swarmSource, l.pointSamplingMode, l.vectorSeed, l.formationProgress])).toEqual(clouds(parsed).map((l) => [l.swarmSource, l.pointSamplingMode, l.vectorSeed, l.formationProgress]));
    expect(clouds(imported).map((l) => l.particleCount)).toEqual([600, 600, 600, 600]);
  });

  it('builds deterministic dot targets for every source and protects a slender Group3D part', () => {
    const doc = motionDocSchema.parse(JSON.parse(fixture()));
    for (const layer of clouds(doc)) {
      const a = points(layer), b = points(layer);
      expect(a.geometry.getAttribute('position').count).toBe(600);
      expect(Array.from(a.geometry.getAttribute('position').array)).toEqual(Array.from(b.geometry.getAttribute('position').array));
      expect(Array.from(a.geometry.getAttribute('position').array).every(Number.isFinite)).toBe(true);
      if (layer.swarmSource === 'primitive') {
        const pos = a.geometry.getAttribute('position');
        for (let i = 0; i < pos.count; i++) expect(Math.hypot(pos.getX(i), pos.getY(i), pos.getZ(i))).toBeCloseTo(0.86, 4);
      }
      if (layer.swarmSource === 'Group3D') {
        const pos = a.geometry.getAttribute('position');
        let slender = 0; for (let i = 0; i < pos.count; i++) if (pos.getX(i) > 0.4) slender++;
        expect(slender).toBeGreaterThanOrEqual(180);
        const unweighted = points({ ...layer, parts3d: layer.parts3d!.map((p) => ({ ...p, pointWeight: 0 })) });
        const plain = unweighted.geometry.getAttribute('position');
        let plainSlender = 0; for (let i = 0; i < plain.count; i++) if (plain.getX(i) > 0.4) plainSlender++;
        expect(slender).toBeGreaterThan(plainSlender);
        disposePoints(unweighted);
      }
      if (layer.swarmSource === 'earthContinents') {
        const pos = a.geometry.getAttribute('position'), alpha = a.geometry.getAttribute('aAlphaScale');
        expect(Array.from(alpha.array).filter((n) => Math.abs(n - 0.22) < 1e-6)).toHaveLength(90);
        for (let i = 0; i < 510; i++) {
          const r = Math.hypot(pos.getX(i), pos.getY(i), pos.getZ(i));
          expect(r).toBeCloseTo(0.88, 4);
          const lat = THREE.MathUtils.radToDeg(Math.asin(pos.getY(i) / r));
          const lon = THREE.MathUtils.radToDeg(Math.atan2(pos.getZ(i), pos.getX(i)));
          expect(isEarthLandMask(lat, lon)).toBe(true);
        }
      }
      disposePoints(a); disposePoints(b);
    }
  });

  it('keeps point-cloud fields visible to the AI and clamps only out-of-range dialect inputs', () => {
    const doc = motionDocSchema.parse(JSON.parse(fixture()));
    const layer = clouds(doc)[1];
    const serialized = serializeDocForAi(doc) as { beats: Array<{ layers: Array<Record<string, unknown>> }> };
    expect(serialized.beats[1].layers.find((l) => l.id === layer.id)).toMatchObject({ edgeEmphasis: 0.35, vectorSeed: 11, pointSamplingMode: 'poisson' });
    const next = applyStudioEdits(doc, [{ operation: 'patchLayer', targetIds: [layer.id], options: { patch: { pointOpacity: 2, pointFresnelBoost: 3, edgeEmphasis: -1, tubeRadius: 0.9 } } }]);
    expect(clouds(next)[1]).toMatchObject({ pointOpacity: 1, pointFresnelBoost: 2, edgeEmphasis: 0, tubeRadius: 0.5 });
    const knot = applyStudioEdits(doc, [{ operation: 'patchLayer', targetIds: ['primitive-dots'], options: { patch: { swarmTargetShape: 'torusKnot', tubeRadius: 0.5 } } }]);
    expect(clouds(knot)[0]).toMatchObject({ swarmTargetShape: 'torusKnot', tubeRadius: 0.5 });
    const group = applyStudioEdits(doc, [{ operation: 'patchLayer', targetIds: ['group-dots'], options: { patch: { parts3d: [{ id: 'knot', kind: 'Primitive3D', primitiveShape: 'torusKnot', tubeRadius: 0.5 }, { id: 'tube', kind: 'Tube3D', tubeRadius: 0.9, tubePoints: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }] }] } } }]);
    expect(clouds(group)[2].parts3d?.map((part) => part.tubeRadius)).toEqual([0.5, 0.3]);
    const tube = applyStudioEdits(doc, [{ operation: 'patchLayer', targetIds: ['extrude-dots'], options: { patch: { assembly3d: 'Tube3D', tubePoints: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }], tubeRadius: 0.9 } } }]);
    expect(clouds(tube)[1].tubeRadius).toBe(0.3);
    const repatchedTube = applyStudioEdits(tube, [{ operation: 'patchLayer', targetIds: ['extrude-dots'], options: { patch: { tubeRadius: 0.4 } } }]);
    expect(clouds(repatchedTube)[1].tubeRadius).toBe(0.3);
    const wrappedTube = applyStudioEdits(doc, [{ operation: 'patchLayer', targetIds: ['extrude-dots'], options: { patch: { assembly3d: { kind: 'Tube3D' }, tubePoints: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }], tubeRadius: 0.9 } } }]);
    expect(clouds(wrappedTube)[1]).toMatchObject({ assembly3d: 'Tube3D', tubeRadius: 0.3 });
  });
});
