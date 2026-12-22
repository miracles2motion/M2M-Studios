/**
 * v0.14.5 — Projects → Import JSON regression: ParametricScript3D + physicalSky.
 *
 * Live report: importing m2m-v01404-wave2-showcase-9x16.json failed with
 * `Import failed: This file uses unsupported retired presets: b1-hero-gears
 * (ParametricScript3D)` because the retired-preset guard in creationPolicy
 * hardcoded an approved-assembly list that omitted "ParametricScript3D" while
 * assembly3dSchema (Appendix A) accepts it — the Zod parse and normalizer were
 * never reached. The guard now derives from assembly3dSchema.options, and the
 * documented [x, y, z] camera-stop shorthand is healed before the parse.
 *
 * Calls the exact Projects → Import JSON entrypoint (importProjectJson:
 * retired-preset check → Zod parse → normalizer) end to end.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importProjectJson } from '../export/projectJson';
import { APPROVED_MODEL3D_ASSEMBLIES, isRetiredAsset } from '../ops/creationPolicy';
import { assembly3dSchema, type StageLayer } from '../types/motionDoc';

const FIXTURE = join(__dirname, 'fixtures', 'm2m-v01404-wave2-showcase-9x16.json');

const PARAMETRIC_SCRIPT = [
  '# v0.14.5 import regression: meshing involute gear train',
  'smooth(35)',
  'plate = box(4.2, 2.4, 0.36, z0=0) | bevel("top_rim", 0.04, segs=2) | mat("brushed_steel", roughness=0.28)',
  'drive1 = gear(24, m=0.1, h=0.28, bore=0.32, z0=0.40) | mat("brass")',
  'group("caliber", ["drive1"], pivot=(0, 0, 0.40))',
].join('\n');

/** Bare MotionDoc exactly as the live showcase file was structured. */
const showcaseDoc = () => ({
  title: 'v0.14.5 ParametricScript3D import regression',
  format: { aspectRatio: '9:16' },
  background: { envPreset: 'physicalSky' },
  beats: [
    {
      id: 'beat-1',
      role: 'hook',
      durationSec: 4,
      camera: {
        preset: 'heroTiltReveal',
        splineStops: [
          { atPct: 0, position: [0, 1.35, 2.35], lookAt: [0, 0.05, 0], focalLengthMm: 45, easing: 'expoOut' },
          { atPct: 0.52, position: [1.25, 1.15, 1.65], lookAt: [0.05, 0.12, 0], focalLengthMm: 62, easing: 'easeInOut' },
          { atPct: 1, position: [-1.15, 1.45, 2.15], lookAt: [0, 0.05, 0], focalLengthMm: 48, easing: 'easeInOut' },
        ],
      },
      layers: [
        {
          id: 'b1-hero-gears',
          kind: 'model3d',
          name: 'Parametric gear train assembly',
          layerRole: 'content',
          assembly3d: 'ParametricScript3D',
          parametricScript3d: PARAMETRIC_SCRIPT,
          x: 50,
          y: 52,
          z: 10,
          widthPct: 90,
          renderPlane: 'behind2d',
          envPreset: 'physicalSky',
          pbr: { preset: 'brushed_steel', brush: 'straight', wear: 0.18, roughVar: 0.2 },
          glbNodeOverrides: [
            { nodeName: 'plate', pbr: { preset: 'brass', brush: 'spun' } },
            { nodeName: 'drive1', pbr: { preset: 'copper', brush: 'sunburst' } },
          ],
        },
      ],
    },
  ],
});

describe('Projects → Import JSON: ParametricScript3D + physicalSky (v0.14.5)', () => {
  it('the approved-assembly guard derives from assembly3dSchema — no hardcoded list', () => {
    expect(assembly3dSchema.options).toContain('ParametricScript3D');
    // Every assembly the validator accepts must import (the live bug: the
    // hardcoded guard list lagged the schema by one entry).
    for (const assembly of assembly3dSchema.options) {
      expect(APPROVED_MODEL3D_ASSEMBLIES.has(assembly), assembly).toBe(true);
      expect(isRetiredAsset({ kind: 'model3d', assembly3d: assembly }), assembly).toBe(false);
    }
    // Legacy catalog presets outside the schema stay rejected (guard not weakened).
    for (const retired of ['ExtrudedText3D', 'CoinStack3D', 'SdfMetaballSculpture']) {
      expect(isRetiredAsset({ kind: 'model3d', assembly3d: retired as StageLayer['assembly3d'] }), retired).toBe(true);
    }
  });

  it('imports a MotionDoc with ParametricScript3D, glbNodeOverrides, pbr and envPreset physicalSky with zero errors', () => {
    // Direct call = the exact entrypoint behind Projects → Import JSON.
    // A throw here fails the test — that is the "zero import errors" assertion.
    const record = importProjectJson(JSON.stringify(showcaseDoc()));
    const doc = record.doc;
    const layer = doc.beats[0].layers[0];

    // Full field preservation through retired-check → Zod parse → normalizer.
    expect(layer.assembly3d).toBe('ParametricScript3D');
    expect(layer.parametricScript3d).toBe(PARAMETRIC_SCRIPT);
    expect(layer.envPreset).toBe('physicalSky');
    expect(doc.background.envPreset).toBe('physicalSky');
    expect(layer.pbr).toEqual({ preset: 'brushed_steel', brush: 'straight', wear: 0.18, roughVar: 0.2 });
    expect(layer.glbNodeOverrides).toEqual([
      { nodeName: 'plate', pbr: { preset: 'brass', brush: 'spun' } },
      { nodeName: 'drive1', pbr: { preset: 'copper', brush: 'sunburst' } },
    ]);

    // Pipeline completed: normalizer ran and the import audit trail exists.
    expect(record.opLog.some((entry) => entry.action === 'import_raw_doc')).toBe(true);
    expect(record.rail.at(-1)?.role).toBe('system');

    // The documented [x, y, z] stop shorthand heals into canonical objects.
    const stops = doc.beats[0].camera?.splineStops;
    expect(stops).toHaveLength(3);
    expect(stops?.[0].position).toEqual({ x: 0, y: 1.35, z: 2.35 });
    expect(stops?.[0].lookAt).toEqual({ x: 0, y: 0.05, z: 0 });
  });

  it('imports the live v0.14.04 showcase fixture that previously hit "unsupported retired presets"', () => {
    const text = readFileSync(FIXTURE, 'utf8');
    const record = importProjectJson(text); // throws if any import error remains
    const parametric = record.doc.beats.flatMap((beat) => beat.layers).filter((l) => l.assembly3d === 'ParametricScript3D');
    expect(parametric).toHaveLength(4);
    for (const layer of parametric) {
      expect(layer.parametricScript3d?.trim().length ?? 0, layer.id).toBeGreaterThan(0);
      expect(layer.glbNodeOverrides?.length ?? 0, layer.id).toBeGreaterThan(0);
      // Every GLB node override carries its own pbr block (pbr also lives on
      // the layer itself for b1-hero-gears — both shapes must survive import).
      expect(layer.glbNodeOverrides?.every((o) => Boolean(o.pbr?.preset)), layer.id).toBe(true);
    }
    const hero = parametric.find((l) => l.id === 'b1-hero-gears');
    expect(hero?.pbr?.preset).toBe('brushed_steel');
    expect(hero?.glbNodeOverrides?.[0]).toEqual({
      nodeName: 'plate',
      pbr: { preset: 'brushed_steel', brush: 'straight', wear: 0.25, dirt: 0.2 },
    });
    expect(record.doc.title).toContain('Wave 1+2');
    expect(record.doc.beats[0].camera?.splineStops?.[0].position).toEqual({ x: 0, y: 1.35, z: 2.35 });
  });
});
