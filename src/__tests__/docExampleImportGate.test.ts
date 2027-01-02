// v0.14.27 hotfix §§1/3/4 — import parity + anti-drift gate.
//
// §1: a `model3d` layer carrying a valid Pack `assetRef` (and no explicit
//     `assembly3d`) must import — the retired-preset guard used to reject
//     exactly this shape before Pack hydration could run.
// §3: four harmless near-misses heal in `healImportCandidate` with visible,
//     non-blocking warnings (schema stays strict otherwise).
// §4: every complete MotionDoc JSON snippet shipped in the pack guide, the
//     flagship packs, the project spec and llms-full.txt must import through
//     the real `importProjectJson` — docs can no longer drift from the
//     validator silently.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { drainImportHealWarnings, importProjectJson } from '../export/projectJson';
import { parsePackMarkdown } from '../packs/packMarkdownIO';
import { hydrateDocumentWithPacks } from '../packs/hydrateDocument';
import { clearPackStoreForTests, installPack, listInstalledPacks } from '../packs/packStore';
import { FLAGSHIP_PACKS } from '../packs/flagshipPacks';
import { resolveBeatStageLayers } from '../stage/stageEntities';
import type { PackManifest } from '../types/packSchema';

const readText = (...parts: string[]): string => readFileSync(join(process.cwd(), ...parts), 'utf8');

const filmWith = (layers: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    title: 'Doc Gate Test',
    beats: [{ id: 'beat-1', role: 'hook', durationSec: 4, layers }],
    ...extra,
  });

/** Extract every fenced ```json block that parses as JSON (fragments included). */
function extractJsonFences(text: string): unknown[] {
  const out: unknown[] = [];
  const re = /```json\s*\n([\s\S]*?)```/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    try {
      out.push(JSON.parse(m[1]));
    } catch {
      // Prose or partial fence — not a copy-pasteable example.
    }
  }
  return out;
}

/** A complete importable document: raw MotionDoc (`beats`) or a project export (`doc.beats`). */
function isFullDoc(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  if (Array.isArray(record.beats)) return true;
  const doc = record.doc;
  return !!doc && typeof doc === 'object' && Array.isArray((doc as Record<string, unknown>).beats);
}

function fullDocsIn(text: string): Array<Record<string, unknown>> {
  return extractJsonFences(text).filter(isFullDoc);
}

beforeEach(() => {
  clearPackStoreForTests();
  drainImportHealWarnings();
});

describe('hotfix §1 — assetRef model3d layers import (retired-preset guard)', () => {
  it('imports a valid assetRef model3d layer with NO assembly3d when the pack is missing (Smart Placeholder at render)', () => {
    const doc = importProjectJson(
      filmWith([{ id: 'arm', kind: 'model3d', assetRef: 'deskbot-studio/prop3d/deskbot-arm', x: 50, y: 55, widthPct: 40 }]),
    ).doc;
    const layer = doc.beats[0].layers[0];
    expect(layer.kind).toBe('model3d');
    expect(layer.assetRef).toBe('deskbot-studio/prop3d/deskbot-arm');
    expect(layer.assembly3d).toBeUndefined();
  });

  it('hydrates fully when the pack is installed', () => {
    const manifest = parsePackMarkdown(readText('public', 'packs', 'deskbot-studio.pack.md')).manifest!;
    const prop = manifest.assets.find((a) => a.kind === 'prop3d')!;
    installPack(manifest);
    const ref = `${manifest.id}/prop3d/${prop.id}`;
    const doc = importProjectJson(
      filmWith([{ id: 'prop', kind: 'model3d', assetRef: ref, x: 50, y: 55, widthPct: 40 }]),
    ).doc;
    const hydrated = hydrateDocumentWithPacks(doc, listInstalledPacks());
    expect(hydrated.beats[0].layers.length).toBeGreaterThan(0);
    expect(hydrated.beats[0].layers[0].assetRef).toBeUndefined();
  });

  it('still rejects an explicit retired assembly3d even when a valid assetRef rides along', () => {
    expect(() =>
      importProjectJson(
        filmWith([{ id: 'bad', kind: 'model3d', assembly3d: 'CoinStack3D', assetRef: 'deskbot-studio/prop3d/deskbot-arm' }]),
      ),
    ).toThrow(/unsupported retired presets/);
  });
});

describe('hotfix §3 — near-miss healing with visible warnings', () => {
  it('heals a disabled watermark opacity of 0 up to the 0.2 floor', () => {
    const doc = importProjectJson(
      filmWith([{ id: 't', kind: 'text', text: 'Hi', textRole: 'hero' }], { watermark: { enabled: false, opacity: 0 } }),
    ).doc;
    expect(doc.watermark.opacity).toBe(0.2);
    expect(drainImportHealWarnings().some((w) => w.includes('watermark.opacity'))).toBe(true);
  });

  it('rewrites legacy rig shape2d "roundedRect" to "roundedRectangle"', () => {
    const doc = importProjectJson(
      filmWith([{ id: 't', kind: 'text', text: 'Hi', textRole: 'hero' }], {
        rigDefinitions: [
          {
            id: 'my-bot',
            name: 'My Bot',
            kind: 'object',
            joints: [{ id: 'root' }],
            parts: [{ id: 'bodyPart', jointId: 'root', shape2d: 'roundedRect', sizePct: 80 }],
          },
        ],
      }),
    ).doc;
    expect(doc.rigDefinitions?.[0].parts[0].shape2d).toBe('roundedRectangle');
    expect(drainImportHealWarnings().some((w) => w.includes('roundedRectangle'))).toBe(true);
  });

  it('heals tiny positive Group3D part scale components up to the 0.01 floor', () => {
    const doc = importProjectJson(
      filmWith([
        {
          id: 'grp',
          kind: 'model3d',
          assembly3d: 'Group3D',
          parts3d: [{ id: 'core', kind: 'Primitive3D', primitiveShape: 'sphere', position: [0, 0, 0], scale: [0.005, 1, 1] }],
        },
      ]),
    ).doc;
    const part = doc.beats[0].layers[0].parts3d![0];
    expect(part.scale?.[0]).toBe(0.01);
    expect(drainImportHealWarnings().some((w) => w.includes('parts3d scale'))).toBe(true);
  });

  it('heals explode.endPct just below the 0.05 floor when startPct still precedes it', () => {
    const doc = importProjectJson(
      filmWith([
        {
          id: 'grp',
          kind: 'model3d',
          assembly3d: 'Group3D',
          parts3d: [
            {
              id: 'core',
              kind: 'Primitive3D',
              primitiveShape: 'sphere',
              position: [0, 0, 0],
              explode: { offset: [1, 0, 0], startPct: 0, endPct: 0.04 },
            },
          ],
        },
      ]),
    ).doc;
    expect(doc.beats[0].layers[0].parts3d![0].explode?.endPct).toBe(0.05);
    expect(drainImportHealWarnings().some((w) => w.includes('explode.endPct'))).toBe(true);
  });

  it('stays loud when explode.endPct cannot heal (startPct >= healed floor)', () => {
    expect(() =>
      importProjectJson(
        filmWith([
          {
            id: 'grp',
            kind: 'model3d',
            assembly3d: 'Group3D',
            parts3d: [
              {
                id: 'core',
                kind: 'Primitive3D',
                primitiveShape: 'sphere',
                position: [0, 0, 0],
                explode: { offset: [1, 0, 0], startPct: 0.5, endPct: 0.04 },
              },
            ],
          },
        ]),
      ),
    ).toThrow(/explode|endPct/i);
  });
});

describe('hotfix §2/§4 — documented vectorModifiers liveBlend snippet imports in both targetFill forms', () => {
  const specText = () => readText('public', 'docs', 'm2m-project-json-spec.md');

  function documentedModifiers(): Array<Record<string, unknown>> {
    const fence = extractJsonFences(specText()).find(
      (v) => !!v && typeof v === 'object' && Array.isArray((v as Record<string, unknown>).vectorModifiers),
    ) as { vectorModifiers: Array<Record<string, unknown>> } | undefined;
    expect(fence, 'spec §3.3 must ship a copy-pasteable vectorModifiers fence').toBeTruthy();
    return fence!.vectorModifiers;
  }

  const blendLayer = (modifiers: unknown) => ({
    id: 'blend',
    kind: 'vector',
    vectorPrimitive: 'path',
    vectorPathData: 'M 10 90 C 30 10 70 10 90 90 Z',
    vectorModifiers: modifiers,
  });

  it('accepts the documented paint-object targetFill inside a minimal valid beat', () => {
    const doc = importProjectJson(filmWith([blendLayer(documentedModifiers())])).doc;
    expect(doc.beats[0].layers[0].vectorModifiers?.length).toBeGreaterThan(0);
  });

  it('also accepts a legacy hex-string targetFill', () => {
    const modifiers = documentedModifiers().map((mod) =>
      mod.kind === 'liveBlend' ? { ...mod, targetFill: '#FF7A18' } : mod,
    );
    expect(modifiers.some((m) => m.kind === 'liveBlend')).toBe(true);
    const doc = importProjectJson(filmWith([blendLayer(modifiers)])).doc;
    expect(doc.beats[0].layers[0].vectorModifiers?.length).toBeGreaterThan(0);
  });
});

describe('hotfix §4 — anti-drift gate: shipped doc examples import through importProjectJson', () => {
  it('pack guide: every complete MotionDoc example imports, including assetRef without assembly3d', () => {
    const guide = readText('public', 'docs', 'm2m-create-a-pack-guide.md');
    const docs = fullDocsIn(guide);
    expect(docs.length, 'pack guide must ship complete-doc examples (§§2/3/7/8)').toBeGreaterThanOrEqual(2);
    for (const [i, doc] of docs.entries()) {
      expect(() => importProjectJson(JSON.stringify(doc)), `pack guide example #${i} must import`).not.toThrow();
    }
    const serialized = docs.map((d) => JSON.stringify(d));
    expect(
      serialized.some((s) => s.includes('"assetRef"') && !s.includes('"assembly3d"')),
      'pack guide must keep an assetRef-without-assembly3d example (the §1 regression shape)',
    ).toBe(true);
  });

  it('project spec + llms-full: every complete MotionDoc example imports', () => {
    for (const file of ['public/docs/m2m-project-json-spec.md', 'public/llms-full.txt']) {
      const text = readText(...file.split('/'));
      const docs = fullDocsIn(text);
      for (const [i, doc] of docs.entries()) {
        expect(() => importProjectJson(JSON.stringify(doc)), `${file} example #${i} must import`).not.toThrow();
      }
    }
  });

  for (const meta of FLAGSHIP_PACKS) {
    it(`${meta.id}: §3 Film Usage examples import before AND after install`, () => {
      const text = readText('public', 'packs', meta.file);
      const section = text.split(/^## 3\./m)[1]?.split(/^## 4\./m)[0] ?? '';
      const docs = fullDocsIn(section);
      expect(docs.length, `${meta.file} §3 must ship a complete Film Usage example`).toBeGreaterThanOrEqual(1);

      for (const [i, doc] of docs.entries()) {
        expect(() => importProjectJson(JSON.stringify(doc)), `${meta.id} §3 example #${i} (pack missing)`).not.toThrow();
      }

      const manifest = parsePackMarkdown(text).manifest!;
      installPack(manifest);
      for (const [i, doc] of docs.entries()) {
        const imported = importProjectJson(JSON.stringify(doc)).doc;
        expect(() => hydrateDocumentWithPacks(imported, listInstalledPacks()), `${meta.id} §3 example #${i} (pack installed) must hydrate`).not.toThrow();
      }
    });
  }
});


describe('v0.15.01 hotfix — procedural fields on referenced (assetRef/thingInstance) model3d layers', () => {
  const spline = [
    { x: 0, y: 0, z: -2.5 },
    { x: 0, y: 0, z: 2.5 },
  ];

  it('worldMeters + assetRef without assembly3d carries spline/orient/walk/collision/grounding through import', () => {
    const doc = importProjectJson(
      JSON.stringify({
        title: 'Walker Import Probe',
        beats: [
          {
            id: 'beat-1',
            role: 'hook',
            durationSec: 6,
            coordinateSpace: 'worldMeters',
            worldFloorY: 0,
            layers: [
              {
                id: 'walker',
                kind: 'model3d',
                assetRef: 'deskbot-studio/group3d/deskbot_mk1',
                worldPosition: [0, 0, 0],
                groundSnap: 'surfaceRaycast',
                splinePath3dPoints: spline,
                splinePath3dDurationSec: 6,
                splinePath3dOrient: { mode: 'tangentY' },
                walkDriver3d: { enabled: true },
                actorCollision: { mode: 'warn' },
              },
            ],
          },
        ],
      }),
    ).doc;
    const layer = doc.beats[0].layers[0];
    expect(layer.kind).toBe('model3d');
    expect(layer.assembly3d).toBeUndefined();
    expect(layer.assetRef).toBe('deskbot-studio/group3d/deskbot_mk1');
    expect(layer.splinePath3dPoints).toHaveLength(2);
    expect(layer.splinePath3dOrient?.mode).toBe('tangentY');
    expect(layer.walkDriver3d?.enabled).toBe(true);
    expect(layer.actorCollision?.mode).toBe('warn');
    expect(layer.groundSnap).toBe('surfaceRaycast');
  });

  it('thingInstance model3d without assembly3d also qualifies for spline paths', () => {
    // A well-formed thing document: the definition resolves in-file, which
    // is what the retired-preset guard's thingInstance exemption requires.
    const doc = importProjectJson(
      filmWith([{ id: 'hero', kind: 'model3d', thingInstance: { thingId: 'hero-bot' }, splinePath3dPoints: spline }], {
        thingDefinitions: [
          { id: 'hero-bot', parts: [{ id: 'body', kind: 'Primitive3D', primitiveShape: 'capsule', scale: [0.25, 0.7, 0.25] }] },
        ],
      }),
    ).doc;
    expect(doc.beats[0].layers[0].splinePath3dPoints).toHaveLength(2);
  });

  it('explicit procedural Group3D still imports with splinePath3dPoints', () => {
    const doc = importProjectJson(
      filmWith([
        {
          id: 'grp',
          kind: 'model3d',
          assembly3d: 'Group3D',
          parts3d: [{ id: 'core', kind: 'Primitive3D', primitiveShape: 'sphere', position: [0, 0, 0], scale: [1, 1, 1] }],
          splinePath3dPoints: spline,
        },
      ]),
    ).doc;
    expect(doc.beats[0].layers[0].assembly3d).toBe('Group3D');
  });

  it('still rejects splinePath3dPoints on a 2D text layer', () => {
    expect(() =>
      importProjectJson(filmWith([{ id: 't', kind: 'text', text: 'Hi', splinePath3dPoints: spline }])),
    ).toThrow(/splinePath3dPoints/);
  });

  it('still rejects splinePath3dPoints on CustomGlb — with or without an assetRef', () => {
    expect(() =>
      importProjectJson(filmWith([{ id: 'g', kind: 'model3d', assembly3d: 'CustomGlb', splinePath3dPoints: spline }])),
    ).toThrow(/splinePath3dPoints/);
    expect(() =>
      importProjectJson(
        filmWith([
          {
            id: 'g2',
            kind: 'model3d',
            assembly3d: 'CustomGlb',
            assetRef: 'deskbot-studio/group3d/deskbot_mk1',
            splinePath3dPoints: spline,
          },
        ]),
      ),
    ).toThrow(/splinePath3dPoints/);
  });

  it('the unified gate also rejects the v0.15.00 procedural fields on non-model3d layers', () => {
    expect(() =>
      importProjectJson(filmWith([{ id: 't', kind: 'text', text: 'Hi', walkDriver3d: { enabled: true } }])),
    ).toThrow(/walkDriver3d/);
    expect(() =>
      importProjectJson(filmWith([{ id: 't', kind: 'text', text: 'Hi', actorCollision: { mode: 'stop' } }])),
    ).toThrow(/actorCollision/);
    expect(() =>
      importProjectJson(filmWith([{ id: 't', kind: 'text', text: 'Hi', worldPosition: [0, 0, 0] }])),
    ).toThrow(/worldPosition/);
  });
});

describe('v0.17 PR5 — contrasting proof fixtures (docs/examples, zero single-style lock-in)', () => {
  const DIORAMA_PACK = {
    id: 'diorama-props',
    name: 'Diorama Props',
    description: 'Pack v1.2 proof pack: quadruped actor + socketed crate.',
    revision: 1,
    assets: [
      {
        id: 'field-mule', kind: 'group3d', name: 'Field Mule', description: 'Quadruped carrier mule.', revision: 1,
        gaitProfile: 'quadruped',
        walkJoints: { legL: 'leg_fl', legR: 'leg_fr', strideLengthM: 0.55 },
        actionClips: [
          {
            id: 'walk-cycle', durationSec: 1.2,
            pivotTracks: { leg_fl: [{ atPct: 0, rotDeg: [20, 0, 0] }, { atPct: 0.5, rotDeg: [-15, 0, 0] }, { atPct: 1, rotDeg: [20, 0, 0] }] },
          },
          {
            id: 'graze', durationSec: 2,
            pivotTracks: { neck_pivot: [{ atPct: 0, rotDeg: [0, 0, 0] }, { atPct: 1, rotDeg: [25, 0, 0] }] },
          },
        ],
        parts3d: [
          { id: 'shell', kind: 'Primitive3D', primitiveShape: 'roundedCube', primitiveColor: '#7A8B5A' },
          { id: 'neck_pivot', kind: 'Pivot3D', parentPartId: 'shell', position: [0.4, 0.2, 0] },
          { id: 'head_box', kind: 'Primitive3D', primitiveShape: 'roundedCube', parentPartId: 'neck_pivot', primitiveColor: '#5D6B45' },
          { id: 'leg_fl', kind: 'Primitive3D', primitiveShape: 'capsule', parentPartId: 'shell', position: [0.3, -0.2, 0.15] },
          { id: 'leg_fr', kind: 'Primitive3D', primitiveShape: 'capsule', parentPartId: 'shell', position: [0.3, -0.2, -0.15] },
        ],
      },
      {
        id: 'supply-crate', kind: 'group3d', name: 'Supply Crate', description: 'Crate with a cradle socket.', revision: 1,
        attachSockets: [{ id: 'cradle', parentPartId: 'crate_body', localPosM: [0, 0.45, 0] }],
        cutawayTargets: ['crate_body'],
        parts3d: [
          { id: 'crate_body', kind: 'Primitive3D', primitiveShape: 'roundedCube', primitiveColor: '#9C7B4F' },
          { id: 'crate_lid', kind: 'Primitive3D', primitiveShape: 'roundedCube', parentPartId: 'crate_body', position: [0, 0.3, 0], primitiveColor: '#B08D5F' },
        ],
      },
    ],
  } as unknown as PackManifest;

  it('F1 cel-ink cutaway cumulative build imports and resolves the persistent stage', () => {
    const raw = readText('docs', 'examples', 'v017-cutaway-mechanical-9x16.json');
    expect(raw).toContain('"celQuantized"');
    expect(raw).toContain('"creaseAndHull"');
    const imported = importProjectJson(raw).doc;
    expect(imported.stageEntities?.map((e) => e.id)).toEqual(['hero_assembly', 'spec_plane']);

    const beat1 = resolveBeatStageLayers(imported, 0);
    const hero1 = beat1.find((l) => l.id === 'hero_assembly')!;
    expect(hero1.shadingMode).toBe('celQuantized');
    expect(hero1.edgeStyle?.mode).toBe('creaseAndHull');
    expect(hero1.cutaway3d?.enabled).toBe(true);
    expect(hero1.cutaway3d?.mode).toBe('plane');
    expect(hero1.fxEmitters3d?.[0]).toMatchObject({ id: 'weld_sparks', kind: 'sparkBurst', style: 'cel' });
    const coil = hero1.parts3d?.find((p) => p.id === 'core_coil');
    expect(coil?.materialKeyframes).toHaveLength(3);
    const callout = beat1.find((l) => l.id === 'callout_coil');
    expect(callout?.pinTo3d).toMatchObject({ targetId: 'hero_assembly', partId: 'core_coil' });
    expect(callout?.pinTo3d?.leaderLine?.animatedTrim).toBe(true);
    const note = beat1.find((l) => l.id === 'anchor_note');
    expect(note?.spatialAnchor).toMatchObject({ targetId: 'hero_assembly', align: 'flushRight' });

    const beat2 = resolveBeatStageLayers(imported, 1);
    const hero2 = beat2.find((l) => l.id === 'hero_assembly')!;
    expect(hero2.cutaway3d?.mode).toBe('boxCarve'); // cumulative delta 2 replaced the plane sweep
    expect(hero2.parts3d?.find((p) => p.id === 'casing')?.opacity).toBe(0.92);

    const beat3 = resolveBeatStageLayers(imported, 2);
    expect(beat3.some((l) => l.id === 'spec_plane')).toBe(true); // beatRange [2,2] entity enters
    expect(beat3.find((l) => l.id === 'spec_plane')?.worldPlane3d?.castShadow).toBe(true);
    expect(beat3.find((l) => l.id === 'hero_assembly')?.cutaway3d?.mode).toBe('boxCarve'); // carried by inheritStage
  });

  it('F2 PBR living diorama imports and Pack v1.2 hydration auto-wires gait/clips/sockets', () => {
    const raw = readText('docs', 'examples', 'v017-living-diorama-pbr-16x9.json');
    expect(raw).not.toContain('celQuantized'); // zero cel lock-in: F2 is pure PBR/matteClay
    expect(raw).toContain('"physicalSky"');
    installPack(DIORAMA_PACK);
    const imported = importProjectJson(raw).doc;
    const hydrated = hydrateDocumentWithPacks(imported, listInstalledPacks());

    const mule = hydrated.beats[0].layers.find((l) => l.id === 'mule')!;
    expect(mule.walkDriver3d?.joints?.gait).toBe('quadruped'); // gaitProfile auto-wire
    expect(mule.actionClips?.map((c) => c.id)).toEqual(expect.arrayContaining(['walk-cycle', 'graze']));
    expect(mule.actionSequence?.some((s) => s.kind === 'playClip' && s.clipId === 'walk-cycle')).toBe(true); // assetOverrides.actions append
    expect(mule.actionSequence?.some((s) => s.kind === 'moveTo')).toBe(true); // authored steps kept
    expect(mule.edgeStyle?.mode).toBe('crease'); // edgeStyleOverride applied
    expect(mule.parts3d?.find((p) => p.id === 'shell')?.primitiveColor).toBe('#6E7F52'); // materialOverrides recolor

    const crate = hydrated.beats[0].layers.find((l) => l.id === 'crate')!;
    const socket = crate.parts3d?.find((p) => p.id === 'socket:cradle');
    expect(socket).toBeTruthy();
    expect(socket?.parentPartId).toBe('crate_body');

    expect(hydrated.beats[0].worldLightClock).toHaveLength(3);
    expect(hydrated.background.envPreset).toBe('physicalSky');

    const beat2 = resolveBeatStageLayers(hydrated, 1);
    const mule2 = beat2.find((l) => l.id === 'mule')!;
    expect(mule2.actionSequence?.some((s) => s.kind === 'playClip' && s.clipId === 'graze')).toBe(true); // queueActions delta
  });
});
