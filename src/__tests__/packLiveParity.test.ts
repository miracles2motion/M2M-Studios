// v0.14.29 §§2/3/5.2 — live-test regression: Zod-default overwrite +
// Stage↔Export Smart Placeholder parity through the ONE render entrypoint.
//
// Reproduces the v0.14.28 mobile failure deterministically: a pure
// `assetRef` MotionDoc imported through `importProjectJson` carries the
// schema-stamped defaults (`assembly3d` unset → Primitive3D render,
// `primitiveColor: #6C4CF1`, `material3d: pixarSoftClay`). Before the pack
// installs, every placeholder must be FNV-1a hash-coloured with a visible
// `[missing pack]` label (incl. 2D component frames) and ZERO `#6C4CF1`
// may survive; after install, hydration must unconditionally overwrite the
// stamped defaults (Group3D + parts + pack material + variants + pose).
// Fixtures are generated programmatically — no brand/character names.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importProjectJson } from '../export/projectJson';
import { hydrateDocForRender, hydrateDocumentPacks, placeholderColorForRef } from '../packs/hydrateDocument';
import { packManifestSchema, type PackManifest } from '../types/packSchema';
import type { MotionDoc } from '../types/motionDoc';

const part = (i: number, extra: Record<string, unknown> = {}) => ({
  id: `part-${i}`,
  kind: 'Primitive3D',
  primitiveShape: 'sphere',
  primitiveColor: '#888888',
  geometrySegments: 12,
  position: [i * 0.01, 0, 0],
  ...extra,
});

function syntheticPack(): PackManifest {
  return packManifestSchema.parse({
    id: 'synthetic-pack',
    name: 'Synthetic Pack',
    description: 'Programmatic parity fixture (v0.14.29).',
    revision: 1,
    assets: [
      {
        id: 'courier',
        kind: 'group3d',
        name: 'Synthetic Courier',
        description: '52-part generated character.',
        revision: 1,
        defaultMaterial3d: 'brushedMetal',
        parts3d: [
          ...Array.from({ length: 52 }, (_, i) =>
            i === 51 ? part(i, { parentPartId: 'part-50' }) : part(i),
          ),
        ],
        surfaceVariants: [
          {
            variantGroupId: 'finish',
            label: 'Finish',
            targetPartId: 'part-1',
            defaultVariant: 'matte',
            variants: {
              matte: { resolution: 256, albedoSvg: '<svg><rect fill="matte"/></svg>' },
              gloss: { resolution: 256, albedoSvg: '<svg><rect fill="gloss-marker"/></svg>' },
            },
          },
        ],
        accessoryToggles: [
          { accessoryId: 'side_prop', label: 'Side prop', rootPartIds: ['part-50'], defaultVisible: true },
        ],
        posePresets: [
          { poseId: 'wave', label: 'Wave', pivots: { 'part-2': { rotation: [0, 0, -40] } } },
        ],
      },
      {
        id: 'relic',
        kind: 'prop3d',
        name: 'Synthetic Relic',
        description: 'group3d-sourced prop.',
        revision: 1,
        sourceKind: 'group3d',
        material3d: 'glossyVinylToy',
        group3dPayload: { parts3d: Array.from({ length: 8 }, (_, i) => part(i)) },
      },
      {
        id: 'courtyard',
        kind: 'environment',
        name: 'Synthetic Courtyard',
        description: '26-part set.',
        revision: 1,
        setGroup3dParts: Array.from({ length: 26 }, (_, i) => part(i)),
      },
      {
        id: 'badge',
        kind: 'component',
        name: 'Synthetic Badge',
        description: '2-layer badge with a location slot.',
        revision: 1,
        category: 'card',
        slots: ['location'],
        layers: [
          { id: 'badge_frame', kind: 'vector', vectorPrimitive: 'roundedRectangle', x: 62, y: 24, widthPct: 24 },
          { id: 'location_text', kind: 'text', text: '{{location}}', x: 62, y: 24, widthPct: 20 },
        ],
      },
    ],
  });
}

const filmJson = (minRevision = 1) =>
  JSON.stringify({
    title: 'Parity Probe',
    packDependencies: [{ packId: 'synthetic-pack', minRevision }],
    beats: [
      {
        id: 'beat-1',
        role: 'hook',
        durationSec: 4,
        layers: [
          {
            id: 'courier', kind: 'model3d', assetRef: 'synthetic-pack/group3d/courier', x: 50, y: 55, widthPct: 50,
            assetOverrides: {
              pose: 'wave',
              accessories: { side_prop: false },
              pivots: { 'part-3': [0, 0, 25] },
              surfaceVariants: { finish: 'gloss' },
            },
          },
          { id: 'relic', kind: 'model3d', assetRef: 'synthetic-pack/prop3d/relic', x: 25, y: 60, widthPct: 30 },
          { id: 'set', kind: 'model3d', assetRef: 'synthetic-pack/environment/courtyard', x: 50, y: 50, widthPct: 80 },
          {
            id: 'badge', kind: 'shape', assetRef: 'synthetic-pack/component/badge', x: 62, y: 24, widthPct: 24,
            assetOverrides: { slots: { location_text: 'Dock 7' } },
          },
        ],
      },
    ],
  });

const REFS = [
  'synthetic-pack/group3d/courier',
  'synthetic-pack/prop3d/relic',
  'synthetic-pack/environment/courtyard',
  'synthetic-pack/component/badge',
];

describe('v0.14.29 pack live parity', () => {
  it('import stamps Zod defaults onto assetRef carriers (the overwrite precondition)', () => {
    const doc = importProjectJson(filmJson()).doc;
    const courier = doc.beats[0].layers.find((l) => l.id === 'courier')!;
    expect(courier.assetRef).toBe(REFS[0]);
    expect(courier.material3d).toBe('pixarSoftClay');
    expect(courier.primitiveColor).toBe('#6C4CF1');
    expect(courier.primitiveShape).toBe('roundedCube');
  });

  it('before install: zero #6C4CF1, FNV hash colours, labels + 2D frames for every ref', () => {
    const doc = importProjectJson(filmJson()).doc;
    const { doc: rendered, hydratedRefs, missingRefs } = hydrateDocForRender(doc, new Map());
    expect(hydratedRefs).toEqual([]);
    expect([...missingRefs].sort()).toEqual([...REFS].sort());

    const layers = rendered.beats[0].layers;
    expect(JSON.stringify(layers)).not.toContain('#6C4CF1');

    for (const ref of REFS) {
      expect(layers.some((l) => l.kind === 'text' && l.text === `[missing pack] ${ref}`), ref).toBe(true);
    }
    // 3D placeholders carry their own FNV colour.
    for (const ref of [REFS[0], REFS[1], REFS[2]]) {
      const box = layers.find((l) => l.kind === 'model3d' && l.parts3d?.[0]?.primitiveColor === placeholderColorForRef(ref));
      expect(box, ref).toBeTruthy();
    }
    // 2D component placeholder materializes as a visible vector frame.
    const frame = layers.find((l) => l.kind === 'vector' && l.vectorPrimitive === 'roundedRectangle');
    expect(frame, 'component placeholder frame').toBeTruthy();
    expect((frame as unknown as { customColor?: string }).customColor).toBe(placeholderColorForRef(REFS[3]));
  });

  it('after install: defaults overwritten unconditionally (Group3D/parts/material/variants/pose/prune)', () => {
    const doc = importProjectJson(filmJson()).doc;
    const pack = syntheticPack();
    const { doc: rendered, hydratedRefs, missingRefs } = hydrateDocForRender(doc, new Map([[pack.id, pack]]));
    expect(missingRefs).toEqual([]);
    expect([...hydratedRefs].sort()).toEqual([...REFS].sort());

    const byId = new Map(rendered.beats[0].layers.map((l) => [l.id, l]));
    const courier = byId.get('courier')!;
    expect(courier.assembly3d).toBe('Group3D');
    expect(courier.material3d).toBe('brushedMetal'); // pack material beat the Zod stamp
    // 52 authored − side_prop subtree (part-50 root + part-51 child) pruned.
    expect(courier.parts3d).toHaveLength(50);
    expect(courier.parts3d?.some((p) => p.id === 'part-50')).toBe(false);
    expect(courier.parts3d?.some((p) => p.id === 'part-51')).toBe(false);
    const part1 = courier.parts3d!.find((p) => p.id === 'part-1')!;
    expect((part1.surfaceMap as { albedoSvg?: string } | undefined)?.albedoSvg).toContain('gloss-marker');
    expect(courier.parts3d!.find((p) => p.id === 'part-2')?.rotation).toEqual([0, 0, -40]); // pose preset
    expect(courier.parts3d!.find((p) => p.id === 'part-3')?.rotation).toEqual([0, 0, 25]); // explicit pivots win

    const relic = byId.get('relic')!;
    expect(relic.assembly3d).toBe('Group3D');
    expect(relic.parts3d).toHaveLength(8);
    expect(relic.material3d).toBe('glossyVinylToy');

    const set = byId.get('set')!;
    expect(set.assembly3d).toBe('Group3D');
    expect(set.parts3d).toHaveLength(26);

    // Component expands; slot text resolves.
    expect(rendered.beats[0].layers.some((l) => l.kind === 'text' && l.text === 'Dock 7')).toBe(true);
    // No placeholder colour survives a successful hydration.
    expect(JSON.stringify(rendered.beats[0].layers)).not.toContain(placeholderColorForRef(REFS[0]));
  });

  it('Stage render-doc === Export render-doc (one entrypoint, input untouched)', () => {
    const doc = importProjectJson(filmJson()).doc;
    const registry = new Map([[syntheticPack().id, syntheticPack()]]);
    const viaEntrypoint = hydrateDocForRender(doc, registry).doc;
    const viaLegacy = hydrateDocumentPacks(doc, registry);
    expect(viaLegacy).toEqual(viaEntrypoint);
    // The stored doc still carries its refs (exported .project.json intact).
    expect(doc.beats[0].layers.find((l) => l.id === 'courier')?.assetRef).toBe(REFS[0]);
    // Drift guard: Storyboard PNG must route through the same entrypoint.
    const storyboardSrc = readFileSync(join(process.cwd(), 'src', 'export', 'storyboardExport.ts'), 'utf8');
    expect(storyboardSrc).toContain('hydrateDocForRender');
    const engineSrc = readFileSync(join(process.cwd(), 'src', 'export', 'videoExportEngine.ts'), 'utf8');
    expect(engineSrc).toContain('hydrateDocForRender');
  });

  it('below-pin installs count as missing (placeholder + missingRefs)', () => {
    const doc: MotionDoc = importProjectJson(filmJson(2)).doc; // pin r2, pack is r1
    const pack = syntheticPack();
    const { missingRefs, hydratedRefs } = hydrateDocForRender(doc, new Map([[pack.id, pack]]));
    expect(hydratedRefs).toEqual([]);
    expect([...missingRefs].sort()).toEqual([...REFS].sort());
  });
});
