// v0.17 PR1 — Pillar 1 (persistent stage entities + beat deltas) and
// Pillar 6 (spatial anchors + near_miss pre-flight) gates.
//
// Spec §6.1 PR1 mandatory cases:
//  (1) 12-beat persistent stage with cumulative addParts/removeParts/
//      setMaterial deltas: Stage & Export resolve identical layer graphs
//      (both route through resolveDualBeatComposition → the pure compiler)
//      with zero authored mutation and entity identity preserved for the
//      GPU retention pool.
//  (2) Cyclic spatialAnchor (A → B → A): structured diagnostic, no hang,
//      authored positions untouched.
//  (3) Group3D near_miss linter catches a 3 mm gap and a 5 mm overlap
//      in < 2 ms on a mid-size stage.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  motionDocSchema,
  type MotionDoc,
  type StageLayer,
} from '../types/motionDoc';
import {
  docUsesStageComposition,
  lintSpatialPreflight,
  resolveBeatStageIssues,
  resolveBeatStageLayers,
  withResolvedBeatLayers,
} from '../stage/stageEntities';
import { resolveDualBeatComposition } from '../stage/transitions';
import { authoredPartLocalBoxes } from '../stage/three/actorCollision3d';
import { createPackRegistry } from '../packs/hydrateAssetRef';
import { docHasAssetRefs, hydrateDocForRender } from '../packs/hydrateDocument';
import { packManifestSchema } from '../types/packSchema';

const BASE = 1.68; // canonical roundedCube base dims (PRIMITIVE_PART_BASE_DIMS)
const sizeScale = (w: number, h: number, d: number): [number, number, number] => [
  w / BASE,
  h / BASE,
  d / BASE,
];

const asLayer = (p: Record<string, unknown>): StageLayer => p as unknown as StageLayer;
const asDoc = (d: Record<string, unknown>): MotionDoc => d as unknown as MotionDoc;

const cubePart = (id: string, size: [number, number, number], centre: [number, number, number], extra: Record<string, unknown> = {}) => ({
  id,
  kind: 'Primitive3D',
  primitiveShape: 'roundedCube',
  primitiveColor: '#8a94a6',
  position: centre,
  scale: sizeScale(...size),
  ...extra,
});

const primLayer = (id: string, worldPosition: [number, number, number], extra: Record<string, unknown> = {}): StageLayer =>
  asLayer({
    id,
    kind: 'model3d',
    assembly3d: 'Primitive3D',
    primitiveShape: 'roundedCube',
    worldPosition,
    ...extra,
  });

const heroLayer = (): StageLayer =>
  asLayer({
    id: 'hero',
    kind: 'model3d',
    assembly3d: 'Group3D',
    worldPosition: [0, 0.25, 0],
    parts3d: [
      cubePart('core', [0.4, 0.4, 0.4], [0, 0.2, 0]),
      cubePart('shell', [0.6, 0.3, 0.6], [0, 0.55, 0]),
      cubePart('antenna', [0.05, 0.5, 0.05], [0.2, 0.9, 0]),
    ],
  });

const beat = (id: string, layers: StageLayer[], extra: Record<string, unknown> = {}) => ({
  id,
  durationSec: 2,
  layers,
  camera: {},
  ...extra,
});

/** 12-beat cumulative-delta stage (spec §6.1 PR1 case 1). */
function cumulativeDoc(): MotionDoc {
  const beats = Array.from({ length: 12 }, (_, i) =>
    beat(
      `b${i}`,
      i === 0 ? [asLayer({ id: 'title0', kind: 'text', text: 'start' })] : [],
      {
        inheritStage: i === 0 ? 'none' : 'previous',
        stageDeltas:
          i === 1
            ? [{ op: 'addParts', targetId: 'hero', parts: [cubePart('fin', [0.05, 0.3, 0.2], [-0.3, 0.55, 0])] }]
            : i === 2
              ? [{
                  op: 'setMaterial',
                  targetId: 'hero',
                  partId: 'core',
                  colorHex: '#112233',
                  emissiveColorHex: '#FF4500',
                  emissiveIntensity: 2.4,
                  roughness: 0.7,
                }]
              : i === 3
                ? [{ op: 'removeParts', targetId: 'hero', partIds: ['antenna'] }]
                : i === 4
                  ? [{ op: 'setVisible', targetId: 'hero', partId: 'fin', visible: false }]
                  : i === 5
                    ? [
                        { op: 'setVisible', targetId: 'hero', partId: 'fin', visible: true },
                        { op: 'setCutaway', targetId: 'hero', cutaway: { enabled: true, mode: 'plane', normal: [0, 0, 1], offsetStartM: 0.4, offsetEndM: -0.05, capColorHex: '#D97757' } },
                        { op: 'queueActions', targetId: 'hero', actions: [{ kind: 'playClip', startSec: 0, durationSec: 1, clipId: 'idle' }] },
                        { op: 'setAssetOverride', targetId: 'hero', overrides: { pose: 'wave' } },
                      ]
                    : undefined,
      },
    ),
  );
  return asDoc({
    title: 'cumulative stage',
    format: { aspectRatio: '9:16', resolutionTier: '1080p', fps: 30, posterizeFps: 0, seamlessLoop: false },
    stageEntities: [{ id: 'hero', beatRange: [0, 11], layer: heroLayer() }],
    beats,
  });
}

describe('v0.17 PR1 schema (additive zod/v3)', () => {
  const parseDoc = () =>
    motionDocSchema.parse({
      title: 'schema',
      stageEntities: [
        {
          id: 'hero_assembly',
          beatRange: [0, 3],
          layer: {
            id: 'hero_assembly',
            kind: 'model3d',
            assembly3d: 'Group3D',
            worldPosition: [0, 0, 0],
            parts3d: [{ id: 'core_coil', kind: 'Primitive3D', primitiveShape: 'cylinder', position: [0, 0.1, 0] }],
            spatialAnchor: { targetId: 'pedestal', align: 'onTopOf' },
          },
        },
      ],
      beats: [
        {
          id: 'b1',
          durationSec: 4,
          inheritStage: 'previous',
          stageDeltas: [
            { op: 'setCutaway', targetId: 'hero_assembly', cutaway: { enabled: true, mode: 'plane', normal: [0, 0, 1], offsetStartM: 0.4, offsetEndM: -0.05, capColorHex: '#D97757' } },
            { op: 'setMaterial', targetId: 'hero_assembly', partId: 'core_coil', emissiveColorHex: '#FF4500', emissiveIntensity: 2.4 },
            { op: 'queueActions', targetId: 'hero_assembly', actions: [{ kind: 'playClip', startSec: 0, durationSec: 1, clipId: 'spinup' }] },
            { op: 'snapTo', targetId: 'hero_assembly', anchor: { targetId: 'pedestal', align: 'perchOn', offsetM: [0, 0.01, 0] } },
          ],
          layers: [],
        },
      ],
    });

  it('parses entities, deltas, anchors and cutaway with safe defaults', () => {
    const doc = parseDoc();
    expect(doc.stageEntities).toHaveLength(1);
    expect(doc.stageEntities![0].layer.spatialAnchor?.align).toBe('onTopOf');
    expect(doc.stageEntities![0].layer.spatialAnchor?.offsetM).toEqual([0, 0, 0]);
    expect(doc.beats[0].inheritStage).toBe('previous');
    expect(doc.beats[0].stageDeltas).toHaveLength(4);
    expect(doc.beats[0].stageDeltas![1]).toMatchObject({ op: 'setMaterial', emissiveIntensity: 2.4 });
  });

  it('rejects an inverted beatRange and unknown delta ops', () => {
    const badRange = motionDocSchema.safeParse({
      title: 'x',
      stageEntities: [{ id: 'e', beatRange: [3, 1], layer: { id: 'e', kind: 'shape', shapeKind: 'rect' } }],
      beats: [{ id: 'b', layers: [] }],
    });
    expect(badRange.success).toBe(false);
    const badOp = motionDocSchema.safeParse({
      title: 'x',
      beats: [{ id: 'b', layers: [], stageDeltas: [{ op: 'explode', targetId: 'e' }] }],
    });
    expect(badOp.success).toBe(false);
  });

  it('legacy docs without stage fields parse byte-identically (identity fast path)', () => {
    const doc = asDoc({ title: 'legacy', beats: [beat('b0', [primLayer('a', [0, 0, 0])])] });
    expect(docUsesStageComposition(doc)).toBe(false);
    const authored = doc.beats[0].layers;
    expect(resolveBeatStageLayers(doc, 0)).toBe(authored);
    expect(withResolvedBeatLayers(doc, doc.beats[0], 0)).toBe(doc.beats[0]);
    expect(resolveBeatStageIssues(doc, 0)).toEqual([]);
  });
});

describe('v0.17 PR1 compiler — 12-beat cumulative deltas (spec §6.1 case 1)', () => {
  it('folds addParts/setMaterial/removeParts/setVisible cumulatively without mutating authored state', () => {
    const doc = cumulativeDoc();
    const hero = doc.stageEntities![0].layer;

    // b0: untouched entity keeps identity (GPU retention pool reuse).
    const b0 = resolveBeatStageLayers(doc, 0);
    expect(b0.find((l) => l.id === 'hero')).toBe(hero);

    // b1: addParts appended fin.
    const b1hero = resolveBeatStageLayers(doc, 1).find((l) => l.id === 'hero')!;
    expect(b1hero.parts3d?.map((p) => p.id)).toContain('fin');

    // b2: setMaterial on core (part-level, incl. pbr merge).
    const b2hero = resolveBeatStageLayers(doc, 2).find((l) => l.id === 'hero')!;
    const core = b2hero.parts3d!.find((p) => p.id === 'core')!;
    expect(core.primitiveColor).toBe('#112233');
    expect(core.emissiveColor).toBe('#FF4500');
    expect(core.emissiveIntensity).toBeCloseTo(2.4, 6);
    expect(core.pbr?.roughness).toBeCloseTo(0.7, 6);

    // b3: removeParts dropped antenna, kept fin + material.
    const b3hero = resolveBeatStageLayers(doc, 3).find((l) => l.id === 'hero')!;
    expect(b3hero.parts3d?.some((p) => p.id === 'antenna')).toBe(false);
    expect(b3hero.parts3d?.some((p) => p.id === 'fin')).toBe(true);

    // b4: fin hidden — present in resolved data with visible:false, but
    // absent from the canonical AABB table (builder hides it identically).
    const b4hero = resolveBeatStageLayers(doc, 4).find((l) => l.id === 'hero')!;
    expect(b4hero.parts3d?.find((p) => p.id === 'fin')?.visible).toBe(false);
    expect(authoredPartLocalBoxes(b4hero).has('fin')).toBe(false);

    // b5: cumulative everything + setCutaway/queueActions/setAssetOverride.
    const b5hero = resolveBeatStageLayers(doc, 5).find((l) => l.id === 'hero')!;
    expect(b5hero.parts3d?.map((p) => p.id).sort()).toEqual(['core', 'fin', 'shell']);
    expect(b5hero.parts3d?.find((p) => p.id === 'fin')?.visible).toBe(true);
    expect(b5hero.parts3d?.find((p) => p.id === 'core')?.emissiveColor).toBe('#FF4500');
    expect(b5hero.cutaway3d?.mode).toBe('plane');
    expect(b5hero.cutaway3d?.capColorHex).toBe('#D97757');
    expect(b5hero.actionSequence?.[0]).toMatchObject({ kind: 'playClip', clipId: 'idle' });
    expect((b5hero.assetOverrides as Record<string, unknown>).pose).toBe('wave');

    // Authored entity never mutated by any resolution.
    expect(hero.parts3d).toHaveLength(3);
    expect(hero.parts3d!.find((p) => p.id === 'core')?.primitiveColor).not.toBe('#112233');

    // Memoization: repeated resolves return the identical array + wrapper.
    expect(resolveBeatStageLayers(doc, 5)).toBe(resolveBeatStageLayers(doc, 5));
    const wrapped = withResolvedBeatLayers(doc, doc.beats[5], 5);
    expect(withResolvedBeatLayers(doc, doc.beats[5], 5)).toBe(wrapped);
    expect(wrapped.layers).toBe(resolveBeatStageLayers(doc, 5));
  });

  it('is deterministic across independently-built identical docs', () => {
    const a = resolveBeatStageLayers(cumulativeDoc(), 5).map((l) => JSON.stringify(l));
    const b = resolveBeatStageLayers(cumulativeDoc(), 5).map((l) => JSON.stringify(l));
    expect(a).toEqual(b);
  });

  it('Stage ≡ Export: the dual-beat resolver (shared choke point) returns the compiler output', () => {
    const doc = cumulativeDoc();
    const dual = resolveDualBeatComposition(doc, 5 * 2 + 0.5); // mid beat b5
    expect(dual.activeBeatIndex).toBe(5);
    expect(dual.activeBeat.layers).toEqual(resolveBeatStageLayers(doc, 5));
    expect(dual.activeBeat.layers.find((l) => l.id === 'hero')?.cutaway3d?.mode).toBe('plane');
  });

  it('expires entities at beatRange end through an inheritance chain; beat-local layers win by id', () => {
    const doc = asDoc({
      title: 'expiry',
      stageEntities: [
        { id: 'temp', beatRange: [1, 2], layer: asLayer({ id: 'temp', kind: 'shape', shapeKind: 'rect' }) },
        { id: 'perm', layer: primLayer('perm', [0, 0, 0]) },
      ],
      beats: [
        beat('b0', []),
        beat('b1', [], { inheritStage: 'previous' }),
        beat('b2', [], { inheritStage: 'previous' }),
        beat('b3', [asLayer({ id: 'perm', kind: 'text', text: 'local wins' })], { inheritStage: 'previous' }),
      ],
    });
    expect(resolveBeatStageLayers(doc, 0).map((l) => l.id)).toEqual(['perm']);
    expect(resolveBeatStageLayers(doc, 1).map((l) => l.id)).toContain('temp');
    expect(resolveBeatStageLayers(doc, 2).map((l) => l.id)).toContain('temp');
    const b3 = resolveBeatStageLayers(doc, 3);
    expect(b3.map((l) => l.id)).not.toContain('temp');
    expect(b3.find((l) => l.id === 'perm')?.kind).toBe('text');
  });

  it('layer-level setVisible hides then unhides through the cumulative carry; unknown targets are no-ops', () => {
    const doc = asDoc({
      title: 'visibility',
      stageEntities: [{ id: 'hero', layer: primLayer('hero', [0, 0, 0]) }],
      beats: [
        beat('b0', [], { stageDeltas: [{ op: 'setVisible', targetId: 'ghost', visible: false }] }),
        beat('b1', [], { inheritStage: 'previous', stageDeltas: [{ op: 'setVisible', targetId: 'hero', visible: false }] }),
        beat('b2', [], { inheritStage: 'previous', stageDeltas: [{ op: 'setVisible', targetId: 'hero', visible: true }] }),
      ],
    });
    expect(resolveBeatStageLayers(doc, 0).map((l) => l.id)).toContain('hero'); // ghost delta no-op, no throw
    expect(resolveBeatStageLayers(doc, 1).map((l) => l.id)).not.toContain('hero');
    expect(resolveBeatStageLayers(doc, 2).map((l) => l.id)).toContain('hero');
  });
});

describe('v0.17 PR1 spatial anchors (spec §6.1 case 2 + align math)', () => {
  it('onTopOf places a layer exactly on the target top with centred x/z', () => {
    const doc = asDoc({
      title: 'anchor',
      beats: [
        beat('b0', [
          primLayer('pedestal', [0, 0, 0]),
          primLayer('payload', [3, 3, 3], { spatialAnchor: { targetId: 'pedestal', align: 'onTopOf', offsetM: [0, 0, 0] } }),
        ]),
      ],
    });
    const payload = resolveBeatStageLayers(doc, 0).find((l) => l.id === 'payload')!;
    // roundedCube half height 0.84: payload min.y lands on 0.84 → centre 1.68.
    expect(payload.worldPosition?.[1]).toBeCloseTo(1.68, 6);
    expect(payload.worldPosition?.[0]).toBeCloseTo(0, 6);
    expect(payload.worldPosition?.[2]).toBeCloseTo(0, 6);
    // Authored layer untouched.
    expect(doc.beats[0].layers[1].worldPosition).toEqual([3, 3, 3]);
  });

  it('part-level onTopOf inside a Group3D resolves in layer-local metres', () => {
    const layer = asLayer({
      id: 'stack',
      kind: 'model3d',
      assembly3d: 'Group3D',
      worldPosition: [0, 0, 0],
      parts3d: [
        cubePart('plinth', [1, 0.5, 1], [0, 0.25, 0]),
        cubePart('cap', [0.4, 0.2, 0.4], [2, 2, 2], {
          spatialAnchor: { targetId: 'stack', targetPartId: 'plinth', align: 'onTopOf', offsetM: [0, 0, 0] },
        }),
      ],
    });
    const doc = asDoc({ title: 'parts', beats: [beat('b0', [layer])] });
    // No stage delta/inherit: anchors on authored layers still resolve.
    const resolved = resolveBeatStageLayers(doc, 0).find((l) => l.id === 'stack')!;
    const cap = resolved.parts3d!.find((p) => p.id === 'cap')!;
    expect(cap.position?.[0]).toBeCloseTo(0, 6);
    expect(cap.position?.[1]).toBeCloseTo(0.6, 6); // plinth top 0.5 + cap half 0.1
    expect(cap.position?.[2]).toBeCloseTo(0, 6);
    expect(layer.parts3d!.find((p) => p.id === 'cap')?.position).toEqual([2, 2, 2]);
  });

  it('cyclic anchors (A → B → A) emit a structured diagnostic and keep authored positions', () => {
    const doc = asDoc({
      title: 'cycle',
      stageEntities: [{ id: 'other', layer: primLayer('other', [0, 5, 0]) }],
      beats: [
        beat('b0', [
          primLayer('aaa', [1, 1, 1], { spatialAnchor: { targetId: 'bbb', align: 'onTopOf', offsetM: [0, 0, 0] } }),
          primLayer('bbb', [2, 2, 2], { spatialAnchor: { targetId: 'aaa', align: 'onTopOf', offsetM: [0, 0, 0] } }),
        ], { inheritStage: 'previous' }),
      ],
    });
    const layers = resolveBeatStageLayers(doc, 0);
    const issues = resolveBeatStageIssues(doc, 0);
    expect(issues.some((i) => i.kind === 'anchor_cycle')).toBe(true);
    expect(layers.find((l) => l.id === 'aaa')?.worldPosition).toEqual([1, 1, 1]);
    expect(layers.find((l) => l.id === 'bbb')?.worldPosition).toEqual([2, 2, 2]);
  });

  it('missing anchor targets emit anchor_missing; snapTo deltas apply anchors', () => {
    const doc = asDoc({
      title: 'snap',
      stageEntities: [{ id: 'hero', layer: primLayer('hero', [4, 4, 4]) }],
      beats: [
        beat('b0', [
          primLayer('pedestal', [0, 0, 0]),
          primLayer('lost', [1, 1, 1], { spatialAnchor: { targetId: 'ghost', align: 'onTopOf', offsetM: [0, 0, 0] } }),
        ], {
          stageDeltas: [{ op: 'snapTo', targetId: 'hero', anchor: { targetId: 'pedestal', align: 'onTopOf', offsetM: [0, 0, 0] } }],
        }),
      ],
    });
    const layers = resolveBeatStageLayers(doc, 0);
    expect(layers.find((l) => l.id === 'hero')?.worldPosition?.[1]).toBeCloseTo(1.68, 6);
    const issues = resolveBeatStageIssues(doc, 0);
    expect(issues.some((i) => i.kind === 'anchor_missing' && i.layerId === 'lost')).toBe(true);
    expect(layers.find((l) => l.id === 'lost')?.worldPosition).toEqual([1, 1, 1]);
  });
});

describe('v0.17 PR1 near_miss pre-flight (spec §6.1 case 3)', () => {
  const pairDoc = (bY: number, extraB: Record<string, unknown> = {}) =>
    asDoc({
      title: 'pair',
      beats: [
        beat('b0', [
          primLayer('aaa', [0, 0, 0]),
          primLayer('bbb', [0, bY, 0], extraB),
        ]),
      ],
    });

  it('catches a 3 mm gap as near_miss and a 5 mm intersection as overlap', () => {
    // roundedCube half-height 0.84: touching centre distance is 1.68.
    const gap = lintSpatialPreflight(pairDoc(1.68 + 0.003));
    const gapIssue = gap.find((i) => i.kind === 'near_miss');
    expect(gapIssue).toBeTruthy();
    expect(gapIssue!.gapMm).toBeCloseTo(3, 5);
    expect(gapIssue!.beatId).toBe('b0');

    const overlap = lintSpatialPreflight(pairDoc(1.68 - 0.005));
    const overlapIssue = overlap.find((i) => i.kind === 'overlap');
    expect(overlapIssue).toBeTruthy();
    expect(overlapIssue!.overlapMm).toBeCloseTo(5, 5);
  });

  it('anchored touching pairs stay silent', () => {
    const issues = lintSpatialPreflight(
      pairDoc(9, { spatialAnchor: { targetId: 'aaa', align: 'onTopOf', offsetM: [0, 0, 0] } }),
    );
    expect(issues.filter((i) => i.kind === 'near_miss' || i.kind === 'overlap')).toEqual([]);
    expect(issues).toEqual([]);
  });

  it('lints a mid-size stage in under the 2 ms pre-flight budget', () => {
    const parts = Array.from({ length: 24 }, (_, i) =>
      cubePart(`p${i}`, [0.3, 0.3, 0.3], [(i % 6) * 0.5, Math.floor(i / 6) * 0.5, 0]),
    );
    const doc = asDoc({
      title: 'mid-size',
      stageEntities: [
        { id: 'rig', layer: asLayer({ id: 'rig', kind: 'model3d', assembly3d: 'Group3D', worldPosition: [0, 0, 0], parts3d: parts }) },
      ],
      beats: [beat('b0', [primLayer('aaa', [0, 3, 0]), primLayer('bbb', [0, 3 + 1.68 + 0.002, 0])])],
    });
    lintSpatialPreflight(doc); // warm (resolver memo fills)
    let best = Infinity;
    for (let i = 0; i < 10; i++) {
      const t0 = performance.now();
      lintSpatialPreflight(doc);
      best = Math.min(best, performance.now() - t0);
    }
    // Same estimator/budget language as the G6 partStats guard: local 2 ms,
    // shared CI runners 4 ms.
    expect(best, `lintSpatialPreflight ${best.toFixed(3)} ms`).toBeLessThan(process.env.CI ? 4 : 2);
  });
});

describe('v0.17 PR1 hydration of stage entities', () => {
  const pipPack = () =>
    packManifestSchema.parse({
      id: 'anchor-pips',
      name: 'Anchor Pips',
      description: 'fixture pack',
      revision: 1,
      assets: [
        {
          id: 'pip',
          kind: 'group3d',
          name: 'Pip',
          description: 'tiny courier',
          revision: 1,
          parts3d: [
            cubePart('legs', [0.3, 0.5, 0.22], [0, 0.25, 0]),
            cubePart('head', [0.26, 0.26, 0.26], [0, 1.02, 0]),
          ],
        },
      ],
    });

  const entityDoc = () =>
    asDoc({
      title: 'hydration',
      stageEntities: [
        {
          id: 'pip',
          beatRange: [0, 1],
          layer: asLayer({ id: 'pip', kind: 'model3d', assetRef: 'anchor-pips/group3d/pip', worldPosition: [0, 0, 0] }),
        },
      ],
      beats: [beat('b0', [])],
    });

  it('docHasAssetRefs sees entity assetRefs and hydration materializes entity parts', () => {
    const doc = entityDoc();
    expect(docHasAssetRefs(doc)).toBe(true);
    const registry = createPackRegistry([pipPack()]);
    const { doc: hydrated, hydratedRefs, missingRefs } = hydrateDocForRender(doc, registry, { paletteTokens: { accent: '#FF0000' } });
    expect(hydratedRefs).toContain('anchor-pips/group3d/pip');
    expect(missingRefs).toEqual([]);
    expect(hydrated.stageEntities![0].layer.parts3d).toHaveLength(2);
    // Authored doc untouched.
    expect(doc.stageEntities![0].layer.parts3d).toBeUndefined();
  });

  it('missing packs placeholder the entity layer and report the ref', () => {
    const doc = entityDoc();
    const { doc: hydrated, missingRefs } = hydrateDocForRender(doc, createPackRegistry([]), { paletteTokens: { accent: '#FF0000' } });
    expect(missingRefs).toContain('anchor-pips/group3d/pip');
    // Smart placeholders replace the entity (a model3d placeholder may emit
    // companion layers — every resulting entity layer is ref-free).
    expect(hydrated.stageEntities!.length).toBeGreaterThanOrEqual(1);
    expect(hydrated.stageEntities!.every((e) => e.layer.assetRef === undefined)).toBe(true);
  });
});

describe('v0.17 PR1 wiring pins (parity funnels + determinism audit)', () => {
  const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), 'utf8');

  it('both render hosts resolve through the shared dual-beat choke point', () => {
    const transitions = read('src/stage/transitions.ts');
    expect(transitions).toContain("withResolvedBeatLayers(doc, rawActiveBeat");
    expect(transitions).toContain('withResolvedBeatLayers(doc, beats[outgoingBeatIndex], outgoingBeatIndex)');
    const stage = read('src/stage/StageViewport.tsx');
    expect(stage).toContain('withResolvedBeatLayers(doc, currentBeat, beatIndex)');
    const engine = read('src/export/videoExportEngine.ts');
    expect(engine).toContain("...(doc.stageEntities ?? []).map((entity) => entity.layer)");
    const projectJson = read('src/export/projectJson.ts');
    expect(projectJson).toContain('lintSpatialPreflight(normalizedDoc)');
    expect(projectJson).toContain('spatialPreflight,');
  });

  it('the compiler/eval path is free of clocks and randomness (scrub-exact)', () => {
    const compiler = read('src/stage/stageEntities.ts');
    expect(compiler).not.toContain('Math.random');
    expect(compiler).not.toContain('Date.now');
    expect(compiler).not.toContain('performance.now');
  });
});
