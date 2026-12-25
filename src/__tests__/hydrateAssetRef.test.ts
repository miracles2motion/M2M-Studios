// Pack v1 (v0.14.22): pure hydration — group3d colorSlots (pinned vs
// paletteToken), surfaceVariants, accessory subtree pruning, pose/pivot
// merging, char3d materialization, missing-pack placeholder decisions,
// non-mutation of Pack storage, and deterministic GPU cache keys.
import { describe, expect, it } from 'vitest';
import { packManifestSchema, type PackManifest } from '../types/packSchema';
import { stageLayerSchema, type StageLayer } from '../types/motionDoc';
import {
  assetInjectionKey,
  createPackRegistry,
  hydrateAssetRef,
  layerNeedsPlaceholder,
  layersReferencingPack,
  missingPackDependencies,
  surfaceVariantHash,
} from '../packs/hydrateAssetRef';

const pack = (): PackManifest =>
  packManifestSchema.parse({
    id: 'sunlit-oasis-adventure',
    name: 'Sunlit Oasis Adventure',
    description: 'World.',
    revision: 3,
    assets: [
      {
        id: 'fox-courier', kind: 'group3d', name: 'Fox Courier', description: 'Fox.', revision: 1,
        defaultMaterial3d: 'mattePaperCraft',
        colorSlots: [
          { slotId: 'cloakColor', label: 'Cloak', mode: 'pinned', value: '#C9463E', targetPartIds: ['torso_core'] },
          { slotId: 'glowAccent', label: 'Glow', mode: 'paletteToken', value: '{{palette.accent}}', targetPartIds: ['gem_core'] },
        ],
        parts3d: [
          { id: 'torso_core', kind: 'Primitive3D', primitiveShape: 'capsule', geometrySegments: 16, primitiveColor: '#888888' },
          { id: 'pivot_head', kind: 'Pivot3D', parentPartId: 'torso_core', position: [0, 0.52, 0] },
          { id: 'head_cylinder', kind: 'Primitive3D', parentPartId: 'pivot_head', primitiveShape: 'cylinder', geometrySegments: 12 },
          { id: 'gem_core', kind: 'Primitive3D', primitiveShape: 'torusKnot', geometrySegments: 8, primitiveColor: '#111111' },
          { id: 'bedroll_mesh', kind: 'Primitive3D', parentPartId: 'torso_core', primitiveShape: 'cylinder', geometrySegments: 10 },
          { id: 'bedroll_strap', kind: 'Primitive3D', parentPartId: 'bedroll_mesh', primitiveShape: 'torus', geometrySegments: 10 },
        ],
        surfaceVariants: [{
          variantGroupId: 'face', label: 'Face', targetPartId: 'head_cylinder', defaultVariant: 'determined',
          variants: {
            determined: { albedoSvg: '<svg>det</svg>' },
            smirk: { albedoSvg: '<svg>smirk</svg>', resolution: 256 },
          },
        }],
        accessoryToggles: [{ accessoryId: 'bedroll', label: 'Bedroll', rootPartIds: ['bedroll_mesh'], defaultVisible: true }],
        posePresets: [{ poseId: 'alert', label: 'Alert', pivots: { pivot_head: { rotation: [0, -20, 0] } } }],
      },
      {
        id: 'lead-hunter', kind: 'char3d', name: 'Lead Hunter', description: 'Hunter.', revision: 1,
        rig: { seed: 77, outfit: { style: 'trenchCoat', coatColorHex: '#141821' }, locomotion: { speedMps: 0.6 } },
        face: { style: 'animeSharp', defaultExpression: 'focused', visemeMode: 'wordTimed' },
      },
    ],
  });

const layer = (patch: Partial<StageLayer> = {}): StageLayer =>
  stageLayerSchema.parse({
    id: 'b1-hero',
    kind: 'model3d',
    x: 50,
    y: 50,
    widthPct: 82,
    assetRef: 'sunlit-oasis-adventure/group3d/fox-courier',
    ...patch,
  }) as StageLayer;

describe('hydrateAssetRef · group3d', () => {
  it('materializes native Group3D parts with slots, variants, pose, and pruning', () => {
    const registry = createPackRegistry([pack()]);
    const hydrated = hydrateAssetRef(
      layer({
        assetOverrides: {
          colorMode: 'auto',
          colorSlots: { cloakColor: '#22418A' },
          surfaceVariants: { face: 'smirk' },
          accessories: { bedroll: false },
          pose: 'alert',
          pivots: { pivot_head: [2, -8, 0] },
        },
      }),
      registry,
      { paletteTokens: { accent: '#22D3EE' } },
    );
    expect(hydrated).not.toBeNull();
    const out = hydrated!.layer;
    expect(out.kind).toBe('model3d');
    expect(out.assembly3d).toBe('Group3D');
    expect(out.assetRef).toBeUndefined();
    const parts = out.parts3d ?? [];
    const byId = new Map(parts.map((p) => [p.id, p]));
    // Explicit colorSlots override wins over the pinned default.
    expect(byId.get('torso_core')?.primitiveColor).toBe('#22418A');
    // paletteToken slot resolved from the beat token map.
    expect(byId.get('gem_core')?.primitiveColor).toBe('#22D3EE');
    // Surface variant swapped onto the target part.
    expect(byId.get('head_cylinder')?.surfaceMap?.albedoSvg).toContain('smirk');
    expect(byId.get('head_cylinder')?.surfaceMap?.resolution).toBe(256);
    // Explicit pivots beat the pose preset (preset said [0,-20,0]).
    expect(byId.get('pivot_head')?.rotation).toEqual([2, -8, 0]);
    // Disabled accessory prunes its whole sub-tree.
    expect(byId.has('bedroll_mesh')).toBe(false);
    expect(byId.has('bedroll_strap')).toBe(false);
    expect(hydrated!.extraLayers).toEqual([]);
  });

  it('keeps pinned colors locked against palette tokens and applies defaults without overrides', () => {
    const registry = createPackRegistry([pack()]);
    const hydrated = hydrateAssetRef(layer(), registry, { paletteTokens: { accent: '#FF0000' } });
    const parts = hydrated!.layer.parts3d ?? [];
    const byId = new Map(parts.map((p) => [p.id, p]));
    expect(byId.get('torso_core')?.primitiveColor).toBe('#C9463E'); // pinned default
    expect(byId.get('gem_core')?.primitiveColor).toBe('#FF0000'); // token resolved
    expect(byId.get('head_cylinder')?.surfaceMap?.albedoSvg).toContain('det'); // default variant
    expect(byId.has('bedroll_mesh')).toBe(true); // defaultVisible
  });

  it('never mutates Pack storage (deep clone)', () => {
    const manifest = pack();
    const registry = createPackRegistry([manifest]);
    hydrateAssetRef(layer({ assetOverrides: { colorMode: 'auto', accessories: { bedroll: false } } }), registry);
    const asset = manifest.assets.find((a) => a.kind === 'group3d');
    if (asset?.kind === 'group3d') {
      expect(asset.parts3d).toHaveLength(6);
      expect(asset.parts3d.find((p) => p.id === 'torso_core')?.primitiveColor).toBe('#888888');
    }
  });
});

describe('hydrateAssetRef · char3d + placeholders', () => {
  it('materializes char3d into a rig_anchor with locomotion/expression overrides', () => {
    const registry = createPackRegistry([pack()]);
    const hydrated = hydrateAssetRef(
      layer({
        kind: 'rig_anchor',
        assetRef: 'sunlit-oasis-adventure/char3d/lead-hunter',
        assetOverrides: {
          colorMode: 'auto',
          expression: 'glow',
          locomotion: { startPos: [0, 0, 0], endPos: [2, 0, 0], speedMps: 1.1 } as never,
          wordTimings: [{ word: 'Run', start: 0, end: 0.4 }],
        },
      }),
      registry,
    );
    expect(hydrated).not.toBeNull();
    expect(hydrated!.layer.kind).toBe('rig_anchor');
    expect(hydrated!.layer.char3dRig?.seed).toBe(77);
    expect(hydrated!.layer.char3dRig?.locomotion?.speedMps).toBe(1.1);
    expect(hydrated!.layer.faceRig?.defaultExpression).toBe('glow');
    expect(hydrated!.layer.faceRig?.wordTimings).toHaveLength(1);
  });

  it('returns null + placeholder decision for missing packs, and reports dependencies', () => {
    const registry = createPackRegistry([]);
    const heroLayer = layer({
      assetOverrides: { colorMode: 'auto' },
    });
    expect(hydrateAssetRef(heroLayer, registry)).toBeNull();
    expect(layerNeedsPlaceholder(heroLayer, registry)).toBe(true);
    const doc = {
      packDependencies: [{ packId: 'sunlit-oasis-adventure', minRevision: 2, packName: 'Sunlit Oasis Adventure' }],
      beats: [{ layers: [heroLayer] }],
    };
    const missing = missingPackDependencies(doc, registry);
    expect(missing).toEqual([{ packId: 'sunlit-oasis-adventure', minRevision: 2, packName: 'Sunlit Oasis Adventure' }]);
    // Installed but too-old revision also counts as missing.
    const oldRegistry = createPackRegistry([{ ...pack(), revision: 1 }]);
    expect(missingPackDependencies(doc, oldRegistry)).toHaveLength(1);
    const okRegistry = createPackRegistry([pack()]);
    expect(missingPackDependencies(doc, okRegistry)).toEqual([]);
    expect(layerNeedsPlaceholder(heroLayer, okRegistry)).toBe(false);
    expect(layersReferencingPack(doc, 'sunlit-oasis-adventure').map((l) => l.id)).toEqual(['b1-hero']);
  });
});

describe('GPU pooling keys', () => {
  it('are deterministic and variant-sensitive', () => {
    const ref = 'sunlit-oasis-adventure/group3d/fox-courier';
    const h1 = surfaceVariantHash(ref, 3, { colorMode: 'auto', surfaceVariants: { face: 'smirk' } });
    const h2 = surfaceVariantHash(ref, 3, { colorMode: 'auto', surfaceVariants: { face: 'smirk' } });
    const h3 = surfaceVariantHash(ref, 3, { colorMode: 'auto', surfaceVariants: { face: 'determined' } });
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(assetInjectionKey(ref, 3, { colorMode: 'auto' })).toBe(`${ref}@r3#${surfaceVariantHash(ref, 3, { colorMode: 'auto' })}`);
  });
});
