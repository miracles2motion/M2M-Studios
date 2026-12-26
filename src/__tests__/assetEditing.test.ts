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
  updateAssetFace,
  updateChar3dHair,
  updateChar3dLocomotion,
  updateChar3dOutfit,
  updateChar3dProportions,
  updateChar3dSeed,
  updateColorSlot,
  updateCutoutRig,
  updateCutoutWalkSpeed,
  updateEnvironmentAtmosphere,
  updateGroup3dPart,
  updatePosePivot,
  updatePropMaterial,
  updateSurfaceVariantSvg,
  updateVectorPart,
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

// ── Phase 2 PR 2 (v0.14.25): Character/Cutout/Vector/Prop/Env studios ──────

const char3dAsset = (): AssetDefinition =>
  packManifestSchema.parse({
    id: 'hero-pack', name: 'Hero Pack', description: 'Heroes.', revision: 1,
    assets: [{ id: 'hero', kind: 'char3d', name: 'Hero', description: 'Hero.', revision: 1, rig: {} }],
  }).assets[0];

const cutoutAsset = (): AssetDefinition =>
  packManifestSchema.parse({
    id: 'hero-pack', name: 'Hero Pack', description: 'Heroes.', revision: 1,
    assets: [{ id: 'paper_hero', kind: 'cutout', name: 'Paper Hero', description: 'Cutout.', revision: 1, rig: {} }],
  }).assets[0];

describe('Character Studio ops (PR 2)', () => {
  it('patches proportions, hair, outfit and seed; rejects out-of-range values', () => {
    const props = updateChar3dProportions(char3dAsset(), { height: 2.4, heads: 5 });
    expect(props.ok).toBe(true);
    if (!props.ok) return;
    const rig = (props.asset as { rig: { proportions: Record<string, number> } }).rig;
    expect(rig.proportions.height).toBe(2.4);
    expect(rig.proportions.heads).toBe(5);
    // Schema defaults survive untouched fields.
    expect(rig.proportions.shoulderWidth).toBeGreaterThan(0);
    expect(updateChar3dProportions(char3dAsset(), { height: 99 }).ok).toBe(false);

    const hair = updateChar3dHair(char3dAsset(), { style: 'bob', colorHex: '#7A2E2E', spikes: 8 });
    expect(hair.ok).toBe(true);
    if (hair.ok) expect((hair.asset as { rig: { hair: Record<string, unknown> } }).rig.hair).toMatchObject({ style: 'bob', colorHex: '#7A2E2E' });

    const outfit = updateChar3dOutfit(char3dAsset(), { style: 'jacket', coatColorHex: '#112233', coatTails: true });
    expect(outfit.ok).toBe(true);
    if (outfit.ok) expect((outfit.asset as { rig: { outfit: Record<string, unknown> } }).rig.outfit).toMatchObject({ style: 'jacket', coatTails: true });

    const seed = updateChar3dSeed(char3dAsset(), 777);
    expect(seed.ok).toBe(true);
    if (seed.ok) expect((seed.asset as { rig: { seed: number } }).rig.seed).toBe(777);
    expect(updateChar3dSeed(char3dAsset(), -1).ok).toBe(false);
  });

  it('creates locomotion with defaults on first patch and guards other kinds', () => {
    const result = updateChar3dLocomotion(char3dAsset(), { speedMps: 1.4 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const loco = (result.asset as { rig: { locomotion?: Record<string, unknown> } }).rig.locomotion;
    expect(loco?.speedMps).toBe(1.4);
    expect(loco?.strideLengthRatio).toBe(0.58);
    expect(updateChar3dProportions(cutoutAsset(), { height: 2 }).ok).toBe(false);
    expect(updateChar3dLocomotion(cutoutAsset(), { speedMps: 1 }).ok).toBe(false);
  });

  it('patches face paint/toggles on char3d and cutout, rejects group3d', () => {
    const faced = updateAssetFace(char3dAsset(), { skinColor: '#8A5A3B', blush: true, defaultExpression: 'smirk' });
    expect(faced.ok).toBe(true);
    if (!faced.ok) return;
    expect((faced.asset as { face?: Record<string, unknown> }).face).toMatchObject({ skinColor: '#8A5A3B', blush: true, defaultExpression: 'smirk' });
    expect(updateAssetFace(cutoutAsset(), { freckles: true }).ok).toBe(true);
    expect(updateAssetFace(asset(), { blush: true }).ok).toBe(false);
  });
});

describe('Cutout Studio ops (PR 2)', () => {
  it('patches height/tints and creates a walkRange on first speed edit', () => {
    const rig = updateCutoutRig(cutoutAsset(), { height: 2.6, shadowColorHex: '#101820', rimTintHex: '#FFD9A0' });
    expect(rig.ok).toBe(true);
    if (!rig.ok) return;
    expect((rig.asset as { rig: Record<string, unknown> }).rig).toMatchObject({ height: 2.6, shadowColorHex: '#101820' });

    const walk = updateCutoutWalkSpeed(cutoutAsset(), 1.25);
    expect(walk.ok).toBe(true);
    if (!walk.ok) return;
    expect((walk.asset as { rig: { walkRange?: { speedMps: number } } }).rig.walkRange?.speedMps).toBe(1.25);
    expect(updateCutoutRig(char3dAsset(), { height: 2 }).ok).toBe(false);
  });
});

describe('Vector / Prop / Environment ops (PR 2)', () => {
  const vectorAsset = (): AssetDefinition =>
    packManifestSchema.parse({
      id: 'v-pack', name: 'V', description: 'V.', revision: 1,
      assets: [{
        id: 'logo', kind: 'vector', name: 'Logo', description: 'Logo.', revision: 1,
        layers: [{ id: 'l1', kind: 'shape' }],
        animatableParts: [{ partId: 'mark', label: 'Mark', animatableChannels: ['opacity'] }],
      }],
    }).assets[0];

  it('renames vector parts and toggles channels; unknown parts rejected', () => {
    const renamed = updateVectorPart(vectorAsset(), 'mark', { label: 'Brand mark' });
    expect(renamed.ok).toBe(true);
    if (!renamed.ok) return;
    const parts = (renamed.asset as { animatableParts: Array<{ label: string; animatableChannels: string[] }> }).animatableParts;
    expect(parts[0].label).toBe('Brand mark');
    const toggled = updateVectorPart(renamed.asset, 'mark', { animatableChannels: ['opacity', 'x'] });
    expect(toggled.ok).toBe(true);
    if (toggled.ok) expect((toggled.asset as { animatableParts: Array<{ animatableChannels: string[] }> }).animatableParts[0].animatableChannels).toEqual(['opacity', 'x']);
    expect(updateVectorPart(vectorAsset(), 'ghost', { label: 'x' }).ok).toBe(false);
  });

  it('sets material presets on group3d and prop3d; guards other kinds', () => {
    const group = updatePropMaterial(asset(), 'brushedMetal');
    expect(group.ok).toBe(true);
    if (group.ok) expect((group.asset as { defaultMaterial3d?: string }).defaultMaterial3d).toBe('brushedMetal');

    const prop = packManifestSchema.parse({
      id: 'p-pack', name: 'P', description: 'P.', revision: 1,
      assets: [{ id: 'lamp', kind: 'prop3d', name: 'Lamp', description: 'Lamp.', revision: 1, sourceKind: 'parametricScript', parametricScript: 'return {};' }],
    }).assets[0];
    const propResult = updatePropMaterial(prop, 'frostedGlass');
    expect(propResult.ok).toBe(true);
    if (propResult.ok) expect((propResult.asset as { material3d?: string }).material3d).toBe('frostedGlass');
    expect(updatePropMaterial(vectorAsset(), 'marble').ok).toBe(false);
  });

  it('toggles seeded atmosphere FX on environment assets; guards other kinds', () => {
    const env = packManifestSchema.parse({
      id: 'e-pack', name: 'E', description: 'E.', revision: 1,
      assets: [{ id: 'courtyard', kind: 'environment', name: 'Courtyard', description: 'Env.', revision: 1 }],
    }).assets[0];
    const on = updateEnvironmentAtmosphere(env, 'rain', { enabled: true, opacity: 0.5 });
    expect(on.ok).toBe(true);
    if (!on.ok) return;
    const atmosphere = (on.asset as { inkShortProfile?: { atmosphere?: Record<string, Record<string, unknown>> } }).inkShortProfile?.atmosphere;
    expect(atmosphere?.rain).toMatchObject({ enabled: true, opacity: 0.5 });
    expect(updateEnvironmentAtmosphere(asset(), 'rain', { enabled: true }).ok).toBe(false);
  });
});
