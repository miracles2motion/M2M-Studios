// Pack v1 Phase 2 PR 1 (v0.14.24): pure Edit Asset Canvas operations —
// part transforms/colours, colour-slot retargeting (pinned vs token),
// accessory defaults, pose pivots, surface-variant SVG channels, schema
// rejection of invalid edits, input immutability, and revision-bumping
// pack replacement.
import { describe, expect, it } from 'vitest';
import { packManifestSchema, type AssetDefinition, type PackManifest } from '../types/packSchema';
import {
  replaceAssetInPack,
  updateAccessoryDefault,
  updateColorSlot,
  updateGroup3dPart,
  updatePosePivot,
  updateSurfaceVariantSvg,
} from '../packs/assetEditing';

const asset = (): AssetDefinition =>
  packManifestSchema.parse({
    id: 'deskbot-studio', name: 'Deskbot Studio', description: 'Robot universe.', revision: 2,
    assets: [{
      id: 'deskbot_mk1', kind: 'group3d', name: 'Deskbot Mk1', description: 'Robot.', revision: 1,
      colorSlots: [
        { slotId: 'shell', label: 'Shell', mode: 'pinned', value: '#FF8A3D', targetPartIds: ['torso'] },
      ],
      parts3d: [
        { id: 'torso', kind: 'Primitive3D', primitiveShape: 'sphere', geometrySegments: 16, primitiveColor: '#888888' },
        { id: 'pivot_arm', kind: 'Pivot3D', parentPartId: 'torso', position: [0.6, 0.2, 0] },
        { id: 'hat_mesh', kind: 'Primitive3D', parentPartId: 'pivot_arm', primitiveShape: 'cylinder', geometrySegments: 12 },
      ],
      accessoryToggles: [{ accessoryId: 'hat', label: 'Hat', rootPartIds: ['hat_mesh'], defaultVisible: true }],
      posePresets: [{ poseId: 'wave', label: 'Wave', pivots: { pivot_arm: { rotation: [0, 0, -40] } } }],
      surfaceVariants: [{
        variantGroupId: 'face', label: 'Face', targetPartId: 'torso', defaultVariant: 'calm',
        variants: { calm: { albedoSvg: '<svg>calm</svg>' }, grin: { albedoSvg: '<svg>grin</svg>' } },
      }],
      supportsExplode: true,
    }],
  }).assets[0];

const pack = (): PackManifest =>
  packManifestSchema.parse({
    id: 'deskbot-studio', name: 'Deskbot Studio', description: 'Robot universe.', revision: 2,
    assets: [asset()],
  });

describe('updateGroup3dPart', () => {
  it('applies transform + colour without mutating the input asset', () => {
    const original = asset();
    const result = updateGroup3dPart(original, 'torso', { position: [1, 2, 3], rotation: [10, 20, 30], primitiveColor: '#112233' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const torso = (result.asset as { parts3d: Array<Record<string, unknown>> }).parts3d.find((p) => p.id === 'torso')!;
    expect(torso.position).toEqual([1, 2, 3]);
    expect(torso.rotation).toEqual([10, 20, 30]);
    expect(torso.primitiveColor).toBe('#112233');
    const before = (original as { parts3d: Array<Record<string, unknown>> }).parts3d.find((p) => p.id === 'torso')!;
    expect(before.position).toBeUndefined();
    expect(before.primitiveColor).toBe('#888888');
  });

  it('rejects unknown parts and invalid colours with field-level issues', () => {
    expect(updateGroup3dPart(asset(), 'nope', { position: [0, 0, 0] })).toMatchObject({ ok: false });
    const bad = updateGroup3dPart(asset(), 'torso', { primitiveColor: 'not-a-hex' });
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    expect(bad.issues.length).toBeGreaterThan(0);
  });
});

describe('updateColorSlot / updateAccessoryDefault', () => {
  it('retargets a pinned slot to an adaptive palette token and back', () => {
    const toToken = updateColorSlot(asset(), 'shell', { mode: 'paletteToken', value: '{{palette.accent}}' });
    expect(toToken.ok).toBe(true);
    if (!toToken.ok) return;
    expect(toToken.asset.colorSlots?.[0]).toMatchObject({ mode: 'paletteToken', value: '{{palette.accent}}' });
    const back = updateColorSlot(toToken.asset, 'shell', { mode: 'pinned', value: '#00FF00' });
    expect(back.ok).toBe(true);
    expect(updateColorSlot(asset(), 'missing', { value: '#000000' }).ok).toBe(false);
  });

  it('flips accessory defaults', () => {
    const result = updateAccessoryDefault(asset(), 'hat', false);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect((result.asset as { accessoryToggles: Array<{ defaultVisible: boolean }> }).accessoryToggles[0].defaultVisible).toBe(false);
    expect(updateAccessoryDefault(asset(), 'cape', true).ok).toBe(false);
  });
});

describe('updatePosePivot / updateSurfaceVariantSvg', () => {
  it('sets and adds pose pivots', () => {
    const result = updatePosePivot(asset(), 'wave', 'pivot_arm', [5, 6, 7]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const preset = (result.asset as { posePresets: Array<{ pivots: Record<string, { rotation?: number[] }> }> }).posePresets[0];
    expect(preset.pivots.pivot_arm.rotation).toEqual([5, 6, 7]);
    expect(updatePosePivot(asset(), 'missing-pose', 'pivot_arm', [0, 0, 0]).ok).toBe(false);
  });

  it('edits and clears SVG channels, and rejects over-budget SVG', () => {
    const edited = updateSurfaceVariantSvg(asset(), 'face', 'grin', 'bumpSvg', '<svg>bump</svg>');
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    const grin = (edited.asset as { surfaceVariants: Array<{ variants: Record<string, Record<string, unknown>> }> }).surfaceVariants[0].variants.grin;
    expect(grin.bumpSvg).toBe('<svg>bump</svg>');

    const cleared = updateSurfaceVariantSvg(edited.asset, 'face', 'grin', 'bumpSvg', null);
    expect(cleared.ok).toBe(true);
    if (!cleared.ok) return;
    const clearedGrin = (cleared.asset as { surfaceVariants: Array<{ variants: Record<string, Record<string, unknown>> }> }).surfaceVariants[0].variants.grin;
    expect(clearedGrin.bumpSvg).toBeUndefined();

    const tooLong = updateSurfaceVariantSvg(asset(), 'face', 'grin', 'albedoSvg', 'x'.repeat(32001));
    expect(tooLong.ok).toBe(false);
  });
});

describe('kind guards + replaceAssetInPack', () => {
  it('rejects group3d-only edits on other kinds', () => {
    const vector = packManifestSchema.parse({
      id: 'v-pack', name: 'V', description: 'V.', revision: 1,
      assets: [{ id: 'logo', kind: 'vector', name: 'Logo', description: 'Logo.', revision: 1, layers: [{ id: 'l1', kind: 'shape' }] }],
    }).assets[0];
    expect(updateGroup3dPart(vector, 'torso', { position: [0, 0, 0] }).ok).toBe(false);
    expect(updatePosePivot(vector, 'wave', 'x', [0, 0, 0]).ok).toBe(false);
  });

  it('swaps the edited asset into a cloned pack at revision + 1 without mutating the source pack', () => {
    const source = pack();
    const edited = updateGroup3dPart(asset(), 'torso', { primitiveColor: '#ABCDEF' });
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    const next = replaceAssetInPack(source, edited.asset);
    expect(next.revision).toBe(3);
    expect(next.assets[0].id).toBe('deskbot_mk1');
    const torso = (next.assets[0] as { parts3d: Array<{ id: string; primitiveColor?: string }> }).parts3d.find((p) => p.id === 'torso');
    expect(torso?.primitiveColor).toBe('#ABCDEF');
    // Source pack untouched.
    expect(source.revision).toBe(2);
    const sourceTorso = (source.assets[0] as { parts3d: Array<{ id: string; primitiveColor?: string }> }).parts3d.find((p) => p.id === 'torso');
    expect(sourceTorso?.primitiveColor).toBe('#888888');
  });
});
