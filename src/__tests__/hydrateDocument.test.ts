// Pack v1 Phase 1 PR 2 (v0.14.23): document-level hydration — identity
// fast-path for ref-free docs, deterministic Smart Placeholders for
// unresolved refs, live hydration once the pack is installed, palette
// tokens from the brand kit, environment backgrounds, `.zip` GLB payloads,
// and a 5-beat cut-cost sanity bound.
import { describe, expect, it } from 'vitest';
import { packManifestSchema, type PackManifest } from '../types/packSchema';
import { brandKitSchema, stageLayerSchema, type MotionDoc, type StageLayer } from '../types/motionDoc';
import { createPackRegistry } from '../packs/hydrateAssetRef';
import {
  brandKitPaletteTokens,
  docHasAssetRefs,
  hydrateDocumentPacks,
  makeSmartPlaceholderLayers,
  placeholderColorForRef,
} from '../packs/hydrateDocument';

const pack = (): PackManifest =>
  packManifestSchema.parse({
    id: 'deskbot-studio',
    name: 'Deskbot Studio',
    description: 'Robot universe.',
    revision: 2,
    assets: [
      {
        id: 'deskbot_mk1', kind: 'group3d', name: 'Deskbot Mk1', description: 'Robot.', revision: 1,
        colorSlots: [
          { slotId: 'shell', label: 'Shell', mode: 'pinned', value: '#FF8A3D', targetPartIds: ['torso'] },
          { slotId: 'glow', label: 'Glow', mode: 'paletteToken', value: '{{palette.accent}}', targetPartIds: ['eye'] },
        ],
        parts3d: [
          { id: 'torso', kind: 'Primitive3D', primitiveShape: 'sphere', geometrySegments: 16, primitiveColor: '#888888' },
          { id: 'eye', kind: 'Primitive3D', primitiveShape: 'sphere', geometrySegments: 12, primitiveColor: '#111111' },
          { id: 'pivot_arm', kind: 'Pivot3D', parentPartId: 'torso', position: [0.6, 0.2, 0] },
        ],
        posePresets: [{ poseId: 'wave', label: 'Wave', pivots: { pivot_arm: { rotation: [0, 0, -40] } } }],
      },
      {
        id: 'courtyard', kind: 'environment', name: 'Courtyard', description: 'Set.', revision: 1,
        background: { family: 'threeWorld', envPreset: 'physicalSky' },
      },
    ],
  });

const heroLayer = (patch: Partial<StageLayer> = {}): StageLayer =>
  stageLayerSchema.parse({
    id: 'hero', kind: 'model3d', name: 'Hero', x: 50, y: 55, widthPct: 55,
    assetRef: 'deskbot-studio/group3d/deskbot_mk1',
    ...patch,
  });

const makeDoc = (layers: StageLayer[], beatPatch: Record<string, unknown> = {}): MotionDoc =>
  ({
    title: 'Test Film',
    brandKit: brandKitSchema.parse({ accent: '#1234AB' }),
    packDependencies: [{ packId: 'deskbot-studio', minRevision: 2, packName: 'Deskbot Studio' }],
    beats: [{ id: 'beat-1', durationSec: 4, layers, ...beatPatch }],
  }) as unknown as MotionDoc;

describe('hydrateDocumentPacks · fast path + placeholders', () => {
  it('returns the identical doc reference when nothing references a pack', () => {
    const plain = stageLayerSchema.parse({ id: 't1', kind: 'text', text: 'Hello' });
    const doc = makeDoc([plain]);
    expect(docHasAssetRefs(doc)).toBe(false);
    expect(hydrateDocumentPacks(doc, new Map())).toBe(doc);
  });

  it('renders deterministic Smart Placeholders for a missing pack and never mutates the source doc', () => {
    const doc = makeDoc([heroLayer()]);
    const hydrated = hydrateDocumentPacks(doc, new Map());
    expect(hydrated).not.toBe(doc);
    const layers = hydrated.beats[0].layers;
    expect(layers).toHaveLength(2);
    const box = layers.find((l) => l.kind === 'model3d')!;
    const label = layers.find((l) => l.kind === 'text')!;
    expect(box.assembly3d).toBe('Group3D');
    expect(box.parts3d?.[0]?.primitiveColor).toBe(placeholderColorForRef('deskbot-studio/group3d/deskbot_mk1'));
    expect(label.text).toBe('[missing pack] deskbot-studio/group3d/deskbot_mk1');
    expect(box.assetRef).toBeUndefined();
    // Source untouched: the authored carrier still carries its ref.
    expect(doc.beats[0].layers[0].assetRef).toBe('deskbot-studio/group3d/deskbot_mk1');
    // Deterministic across runs (Stage↔Export parity).
    const again = hydrateDocumentPacks(doc, new Map());
    expect(again.beats[0].layers).toEqual(layers);
  });

  it('placeholder colour is stable and ref-sensitive', () => {
    expect(placeholderColorForRef('a/group3d/x')).toBe(placeholderColorForRef('a/group3d/x'));
    expect(placeholderColorForRef('a/group3d/x')).not.toBe(placeholderColorForRef('a/group3d/y'));
    expect(placeholderColorForRef('a/group3d/x')).toMatch(/^#[0-9A-F]{6}$/);
  });

  it('makeSmartPlaceholderLayers strips rig payloads from char3d carriers', () => {
    const carrier = stageLayerSchema.parse({
      id: 'actor', kind: 'rig_anchor', name: 'Actor',
      assetRef: 'deskbot-studio/char3d/hero',
    });
    const layers = makeSmartPlaceholderLayers(carrier);
    expect(layers.length).toBeGreaterThan(0);
    for (const layer of layers) {
      expect(layer.char3dRig).toBeUndefined();
      expect(layer.assetRef).toBeUndefined();
    }
    expect(layers.some((l) => l.text?.includes('deskbot-studio/char3d/hero'))).toBe(true);
  });
});

describe('hydrateDocumentPacks · installed packs', () => {
  it('hydrates native parts, applies pose + pinned/token colour slots, strips the ref', () => {
    const doc = makeDoc([heroLayer({ assetOverrides: { colorMode: 'auto', pose: 'wave' } })]);
    const hydrated = hydrateDocumentPacks(doc, createPackRegistry([pack()]));
    const layer = hydrated.beats[0].layers[0];
    expect(layer.assetRef).toBeUndefined();
    expect(layer.kind).toBe('model3d');
    const torso = layer.parts3d?.find((p) => p.id === 'torso');
    const eye = layer.parts3d?.find((p) => p.id === 'eye');
    const arm = layer.parts3d?.find((p) => p.id === 'pivot_arm');
    expect(torso?.primitiveColor).toBe('#FF8A3D'); // pinned identity colour
    expect(eye?.primitiveColor).toBe('#1234AB'); // {{palette.accent}} ← brand kit
    expect(arm?.rotation).toEqual([0, 0, -40]);
  });

  it('applies an environment background only when the beat has no enabled override', () => {
    const envLayer = stageLayerSchema.parse({ id: 'set', kind: 'model3d', assetRef: 'deskbot-studio/environment/courtyard' });
    const registry = createPackRegistry([pack()]);
    const open = hydrateDocumentPacks(makeDoc([envLayer]), registry);
    expect(open.beats[0].backgroundOverride?.enabled).toBe(true);
    expect((open.beats[0].backgroundOverride as { envPreset?: string }).envPreset).toBe('physicalSky');

    const authored: Record<string, unknown> = { backgroundOverride: { enabled: true, family: 'solid' } };
    const guarded = hydrateDocumentPacks(makeDoc([envLayer], authored), registry);
    expect((guarded.beats[0].backgroundOverride as { family?: string }).family).toBe('solid');
  });

  it('resolves customGlb payloads from zip binaries', () => {
    const glbPack = packManifestSchema.parse({
      id: 'props', name: 'Props', description: 'Props.', revision: 1,
      assets: [{
        id: 'mug', kind: 'prop3d', name: 'Mug', description: 'Mug.', revision: 1,
        sourceKind: 'customGlb', glbRelativePath: 'assets/mug.glb',
      }],
    });
    const layer = stageLayerSchema.parse({ id: 'mug1', kind: 'model3d', assetRef: 'props/prop3d/mug' });
    const doc = makeDoc([layer]);
    const registry = createPackRegistry([glbPack]);
    const without = hydrateDocumentPacks(doc, registry);
    expect(without.beats[0].layers[0].glbDataUrl).toBeUndefined();
    const withBinaries = hydrateDocumentPacks(doc, registry, {
      binariesForPack: (id): Record<string, string> | undefined => (id === 'props' ? { 'assets/mug.glb': 'data:model/gltf-binary;base64,ZZZ' } : {}),
    });
    expect(withBinaries.beats[0].layers[0].glbDataUrl).toBe('data:model/gltf-binary;base64,ZZZ');
    expect(withBinaries.beats[0].layers[0].assembly3d).toBe('CustomGlb');
  });

  it('brandKitPaletteTokens maps the documented token names', () => {
    const doc = makeDoc([]);
    const tokens = brandKitPaletteTokens(doc);
    expect(tokens.accent).toBe('#1234AB');
    expect(tokens.inkDark).toBe(doc.brandKit.inkDark);
    expect(tokens.surface).toBe(doc.brandKit.paperWarm);
  });
});

describe('hydrateDocumentPacks · cut cost', () => {
  it('hydrates a 5-beat assetRef film well inside the 12ms cut budget', () => {
    const beats = Array.from({ length: 5 }, (_, i) => ({
      id: `beat-${i + 1}`, durationSec: 4, layers: [heroLayer({ id: `hero-${i + 1}`, assetOverrides: { colorMode: 'auto', pose: 'wave' } })],
    }));
    const doc = { title: 'Five', brandKit: brandKitSchema.parse({}), beats } as unknown as MotionDoc;
    const registry = createPackRegistry([pack()]);
    // Best-of-3 to avoid scheduler noise; the pass is pure JSON cloning.
    let best = Number.POSITIVE_INFINITY;
    for (let run = 0; run < 3; run++) {
      const started = performance.now();
      const hydrated = hydrateDocumentPacks(doc, registry);
      best = Math.min(best, performance.now() - started);
      expect(hydrated.beats).toHaveLength(5);
      expect(hydrated.beats.every((b) => b.layers[0].assetRef === undefined)).toBe(true);
    }
    expect(best).toBeLessThan(12);
  });
});
