// Pack v1 (v0.14.22): schema contracts — every asset kind validates through
// the discriminated union, the geometrySegments >= 8 floor is enforced by
// the reused Group3DPart schema, Skill v3 blocks validate, and assetRef
// parse/format round-trips.
import { describe, expect, it } from 'vitest';
import {
  assetDefinitionSchema,
  packAssetRef,
  packManifestSchema,
  parsePackAssetRef,
  skillV3PayloadSchema,
} from '../types/packSchema';

const meta = { id: 'fox-courier', name: 'Fox Courier', description: 'A courier fox.' };

const group3dAsset = {
  ...meta,
  kind: 'group3d',
  parts3d: [
    { id: 'torso_core', kind: 'Primitive3D', primitiveShape: 'capsule', geometrySegments: 16, primitiveColor: '#C9463E' },
    { id: 'pivot_head', kind: 'Pivot3D', parentPartId: 'torso_core', position: [0, 0.52, 0] },
    { id: 'head_cylinder', kind: 'Primitive3D', parentPartId: 'pivot_head', primitiveShape: 'cylinder', geometrySegments: 12 },
  ],
  surfaceVariants: [{
    variantGroupId: 'face', label: 'Face', targetPartId: 'head_cylinder', defaultVariant: 'determined',
    variants: { determined: { albedoSvg: '<svg/>' }, smirk: { albedoSvg: '<svg>smirk</svg>' } },
  }],
  accessoryToggles: [{ accessoryId: 'bedroll', label: 'Bedroll', rootPartIds: ['bedroll_mesh'], defaultVisible: true }],
  colorSlots: [{ slotId: 'cloakColor', label: 'Cloak', mode: 'pinned', value: '#C9463E', targetPartIds: ['torso_core'] }],
};

describe('assetDefinitionSchema', () => {
  it('validates a group3d asset with variants/toggles/slots', () => {
    const result = assetDefinitionSchema.safeParse(group3dAsset);
    expect(result.success).toBe(true);
    if (result.success && result.data.kind === 'group3d') {
      expect(result.data.parts3d).toHaveLength(3);
      expect(result.data.surfaceVariants[0].defaultVariant).toBe('determined');
    }
  });

  it('enforces the geometrySegments >= 8 floor on parts', () => {
    const bad = { ...group3dAsset, parts3d: [{ id: 'x', kind: 'Primitive3D', primitiveShape: 'sphere', geometrySegments: 4 }] };
    expect(assetDefinitionSchema.safeParse(bad).success).toBe(false);
  });

  it('validates char3d, prop3d, vector, component, cutout, environment kinds', () => {
    expect(assetDefinitionSchema.safeParse({ ...meta, id: 'lead', kind: 'char3d', rig: {} }).success).toBe(true);
    expect(assetDefinitionSchema.safeParse({ ...meta, id: 'compass', kind: 'prop3d', sourceKind: 'parametricScript', parametricScript: 'gear(1)' }).success).toBe(true);
    expect(assetDefinitionSchema.safeParse({ ...meta, id: 'emblem', kind: 'vector', layers: [{ id: 'p1', kind: 'vector' }] }).success).toBe(true);
    expect(assetDefinitionSchema.safeParse({ ...meta, id: 'card-1', kind: 'component', category: 'card', layers: [{ id: 't1', kind: 'text' }] }).success).toBe(true);
    expect(assetDefinitionSchema.safeParse({ ...meta, id: 'hero-cut', kind: 'cutout', rig: {} }).success).toBe(true);
    expect(assetDefinitionSchema.safeParse({ ...meta, id: 'courtyard', kind: 'environment', background: { customBgColor: '#F5F2EB' } }).success).toBe(true);
  });

  it('rejects unknown kinds and malformed ids', () => {
    expect(assetDefinitionSchema.safeParse({ ...meta, kind: 'spaceship' }).success).toBe(false);
    expect(assetDefinitionSchema.safeParse({ ...meta, id: 'Bad Id!' }).success).toBe(false);
  });
});

describe('packManifestSchema + Skill v3', () => {
  it('parses a universe pack manifest with a Skill v3 payload', () => {
    const manifest = packManifestSchema.safeParse({
      id: 'sunlit-oasis-adventure',
      name: 'Sunlit Oasis Adventure',
      description: 'A world.',
      skill: {
        skillVersion: '3.0',
        lookDev3d: { toneMapping: 'neutral', exposure: 1.1, lightingRig: 'macroKeyLight', envPreset: 'warmEditorial', floorMode: 'shadowCatcher', postFxDefaults: { ssao: 0 } },
        cameraGrammar: { allowedMovePresets: ['ORBIT'], focalLengthRangeMm: [32, 54], preferredSplineTiming: 'arcLength' },
        audioIdentity: { targetLufs: -16 },
      },
      assets: [group3dAsset],
    });
    expect(manifest.success).toBe(true);
  });

  it('validates Skill v3 blocks and rejects out-of-range look-dev values', () => {
    expect(skillV3PayloadSchema.safeParse({ skillVersion: '3.0', lookDev3d: { toneMapping: 'neutral' } }).success).toBe(true);
    expect(skillV3PayloadSchema.safeParse({ skillVersion: '3.0', lookDev3d: { exposure: 99 } }).success).toBe(false);
    expect(skillV3PayloadSchema.safeParse({ skillVersion: '9.9' }).success).toBe(false);
    // v2.1 payloads pass untouched (passthrough).
    expect(skillV3PayloadSchema.safeParse({ skillVersion: '2.1', palette: { surface: '#FFFFFF' } }).success).toBe(true);
  });
});

describe('assetRef format', () => {
  it('formats and parses <packId>/<kind>/<assetId>', () => {
    const ref = packAssetRef('sunlit-oasis-adventure', { kind: 'group3d', id: 'fox-courier' });
    expect(ref).toBe('sunlit-oasis-adventure/group3d/fox-courier');
    expect(parsePackAssetRef(ref)).toEqual({ packId: 'sunlit-oasis-adventure', kind: 'group3d', assetId: 'fox-courier' });
    expect(parsePackAssetRef('no-kind-here')).toBeNull();
    expect(parsePackAssetRef('pack/unknownkind/x')).toBeNull();
    expect(parsePackAssetRef('pack/group3d/Bad Id')).toBeNull();
  });
});
