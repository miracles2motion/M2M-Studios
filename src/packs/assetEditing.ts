/**
 * Pack v1 Phase 2 PR 1 (v0.14.24): pure, validated edit operations for the
 * visual Edit Asset Canvas. Every operation deep-clones the asset, applies
 * one focused change, and re-validates against the live discriminated
 * union (`assetDefinitionSchema`) — an edit that would produce an invalid
 * asset (e.g. `geometrySegments < 8`, over-long SVG channel) is rejected
 * with field-level issues instead of corrupting Pack storage. Nothing here
 * mutates its input; the canvas keeps undo/redo stacks of these results.
 *
 * Saving is equally strict: `replaceAssetInPack` swaps the edited asset
 * into a cloned manifest with `revision + 1`; the store then installs via
 * `mergePackUpdate('update')`, which guarantees the revision strictly
 * increases even under racing edits.
 */
import {
  assetDefinitionSchema,
  type AssetDefinition,
  type Group3dAsset,
  type PackManifest,
} from '../types/packSchema';
import type { Group3DPart } from '../types/motionDoc';

export type EditResult =
  | { ok: true; asset: AssetDefinition }
  | { ok: false; issues: string[] };

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function validate(asset: AssetDefinition): EditResult {
  const result = assetDefinitionSchema.safeParse(asset);
  if (result.success) return { ok: true, asset: result.data };
  return {
    ok: false,
    issues: result.error.issues.slice(0, 6).map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`),
  };
}

function asGroup3d(asset: AssetDefinition): Group3dAsset | null {
  return asset.kind === 'group3d' ? (asset as Group3dAsset) : null;
}

export interface PartTransformPatch {
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: [number, number, number];
  primitiveColor?: string;
  opacity?: number;
}

/** Transform/recolour one `group3d` part (validated; unknown part → error). */
export function updateGroup3dPart(asset: AssetDefinition, partId: string, patch: PartTransformPatch): EditResult {
  const group = asGroup3d(asset);
  if (!group) return { ok: false, issues: [`Asset ${asset.kind}/${asset.id} is not a group3d asset.`] };
  const next = clone(group);
  const part = next.parts3d.find((p) => p.id === partId) as (Group3DPart & Record<string, unknown>) | undefined;
  if (!part) return { ok: false, issues: [`Part "${partId}" does not exist on ${asset.id}.`] };
  if (patch.position) part.position = [...patch.position] as [number, number, number];
  if (patch.rotation) part.rotation = [...patch.rotation] as [number, number, number];
  if (patch.scale) part.scale = [...patch.scale] as [number, number, number];
  if (patch.primitiveColor !== undefined) part.primitiveColor = patch.primitiveColor;
  if (patch.opacity !== undefined) part.opacity = patch.opacity;
  return validate(next);
}

/** Retarget a colour slot: pinned hex identity vs adaptive `{{palette.*}}`. */
export function updateColorSlot(
  asset: AssetDefinition,
  slotId: string,
  patch: { mode?: 'pinned' | 'paletteToken'; value?: string },
): EditResult {
  const next = clone(asset);
  const slot = (next.colorSlots ?? []).find((s) => s.slotId === slotId);
  if (!slot) return { ok: false, issues: [`Colour slot "${slotId}" does not exist on ${asset.id}.`] };
  if (patch.mode) slot.mode = patch.mode;
  if (patch.value !== undefined) slot.value = patch.value;
  return validate(next);
}

/** Flip an accessory's default visibility (its whole sub-tree follows). */
export function updateAccessoryDefault(asset: AssetDefinition, accessoryId: string, defaultVisible: boolean): EditResult {
  const group = asGroup3d(asset);
  if (!group) return { ok: false, issues: [`Asset ${asset.kind}/${asset.id} is not a group3d asset.`] };
  const next = clone(group);
  const toggle = (next.accessoryToggles ?? []).find((t) => t.accessoryId === accessoryId);
  if (!toggle) return { ok: false, issues: [`Accessory "${accessoryId}" does not exist on ${asset.id}.`] };
  toggle.defaultVisible = defaultVisible;
  return validate(next);
}

/** Set one pivot rotation inside a named pose preset. */
export function updatePosePivot(
  asset: AssetDefinition,
  poseId: string,
  partId: string,
  rotation: [number, number, number],
): EditResult {
  const group = asGroup3d(asset);
  if (!group) return { ok: false, issues: [`Asset ${asset.kind}/${asset.id} is not a group3d asset.`] };
  const next = clone(group);
  const preset = (next.posePresets ?? []).find((p) => p.poseId === poseId);
  if (!preset) return { ok: false, issues: [`Pose "${poseId}" does not exist on ${asset.id}.`] };
  preset.pivots = { ...preset.pivots, [partId]: { ...(preset.pivots[partId] ?? {}), rotation: [...rotation] as [number, number, number] } };
  return validate(next);
}

export type SurfaceVariantChannel = 'albedoSvg' | 'alphaSvg' | 'roughnessSvg' | 'bumpSvg' | 'emissiveSvg';

/** Replace (or clear, with `null`) one SVG channel of one surface variant. */
export function updateSurfaceVariantSvg(
  asset: AssetDefinition,
  variantGroupId: string,
  variantName: string,
  channel: SurfaceVariantChannel,
  svg: string | null,
): EditResult {
  const group = asGroup3d(asset);
  if (!group) return { ok: false, issues: [`Asset ${asset.kind}/${asset.id} is not a group3d asset.`] };
  const next = clone(group);
  const variantGroup = (next.surfaceVariants ?? []).find((g) => g.variantGroupId === variantGroupId);
  if (!variantGroup) return { ok: false, issues: [`Surface variant group "${variantGroupId}" does not exist on ${asset.id}.`] };
  const variant = variantGroup.variants[variantName];
  if (!variant) return { ok: false, issues: [`Variant "${variantName}" does not exist in group "${variantGroupId}".`] };
  if (svg === null) delete variant[channel];
  else variant[channel] = svg;
  return validate(next);
}

/**
 * Swap an edited asset into a cloned pack manifest and bump the pack
 * revision by one. The store's `mergePackUpdate('update')` then guarantees
 * monotonic revisions against the installed copy.
 */
export function replaceAssetInPack(pack: PackManifest, edited: AssetDefinition): PackManifest {
  const next = clone(pack);
  const index = next.assets.findIndex((a) => a.kind === edited.kind && a.id === edited.id);
  if (index >= 0) next.assets[index] = clone(edited);
  else next.assets.push(clone(edited));
  next.revision = pack.revision + 1;
  return next;
}

// ---------------------------------------------------------------------------
// Phase 2 PR 2 (v0.14.25): Character / Vector / Prop / Environment studios.
// Same contract as PR 1: clone → patch → re-validate; kind guards error.
// ---------------------------------------------------------------------------

export interface Char3dProportionsPatch {
  height?: number; heads?: number; shoulderWidth?: number; chestDepth?: number;
  waistWidth?: number; hipWidth?: number; torsoLen?: number; legLen?: number;
  armLen?: number; headSize?: number;
}

export function updateChar3dProportions(asset: AssetDefinition, patch: Char3dProportionsPatch): EditResult {
  if (asset.kind !== 'char3d') return { ok: false, issues: [`Asset ${asset.kind}/${asset.id} is not a char3d asset.`] };
  const next = clone(asset);
  next.rig.proportions = { ...next.rig.proportions, ...patch };
  return validate(next);
}

export type Char3dHairStyle = 'spikyAnime' | 'brimmedCap' | 'bob' | 'shortCrop' | 'bald';

export function updateChar3dHair(
  asset: AssetDefinition,
  patch: { style?: Char3dHairStyle; colorHex?: string; highlightHex?: string; capColorHex?: string; brimColorHex?: string; spikes?: number },
): EditResult {
  if (asset.kind !== 'char3d') return { ok: false, issues: [`Asset ${asset.kind}/${asset.id} is not a char3d asset.`] };
  const next = clone(asset);
  next.rig.hair = { ...next.rig.hair, ...patch };
  return validate(next);
}

export type Char3dOutfitStyle = 'trenchCoat' | 'apronShirt' | 'jacket' | 'tunic';

export function updateChar3dOutfit(
  asset: AssetDefinition,
  patch: {
    style?: Char3dOutfitStyle; coatColorHex?: string; shirtColorHex?: string; apronColorHex?: string;
    pantsColorHex?: string; bootColorHex?: string; trimColorHex?: string;
    highCollar?: boolean; coatTails?: boolean;
  },
): EditResult {
  if (asset.kind !== 'char3d') return { ok: false, issues: [`Asset ${asset.kind}/${asset.id} is not a char3d asset.`] };
  const next = clone(asset);
  next.rig.outfit = { ...next.rig.outfit, ...patch };
  return validate(next);
}

export interface AssetFacePatch {
  skinColor?: string; skinShadow?: string; eyeColor?: string; browColor?: string; scleraColor?: string;
  defaultExpression?: 'neutral' | 'focused' | 'smirk' | 'glow';
  blush?: boolean; freckles?: boolean; hatching?: boolean;
}

/** Patch (or create with animeSharp defaults) the face block of a char3d/cutout asset. */
export function updateAssetFace(asset: AssetDefinition, patch: AssetFacePatch): EditResult {
  if (asset.kind !== 'char3d' && asset.kind !== 'cutout') {
    return { ok: false, issues: [`Asset ${asset.kind}/${asset.id} has no editable face (char3d/cutout only).`] };
  }
  const next = clone(asset) as AssetDefinition & { face?: Record<string, unknown> };
  next.face = { style: 'animeSharp', ...(next.face ?? {}), ...patch };
  return validate(next);
}

export function updateCutoutRig(
  asset: AssetDefinition,
  patch: {
    height?: number; overheadSwapDeg?: number; tiltStartDeg?: number; svgRasterSizePx?: number;
    shadowColorHex?: string; rimTintHex?: string; proceduralFallback?: boolean;
  },
): EditResult {
  if (asset.kind !== 'cutout') return { ok: false, issues: [`Asset ${asset.kind}/${asset.id} is not a cutout asset.`] };
  const next = clone(asset);
  next.rig = { ...next.rig, ...patch };
  return validate(next);
}

export type VectorAnimatableChannel = 'x' | 'y' | 'scale' | 'rotationDeg' | 'opacity' | 'vectorTrimEnd' | 'fill';

/** Rename a vector animatable part and/or toggle its animatable channels (Vector rail). */
export function updateVectorPart(
  asset: AssetDefinition,
  partId: string,
  patch: { label?: string; animatableChannels?: VectorAnimatableChannel[] },
): EditResult {
  if (asset.kind !== 'vector') return { ok: false, issues: [`Asset ${asset.kind}/${asset.id} is not a vector asset.`] };
  const next = clone(asset);
  const part = next.animatableParts.find((p) => p.partId === partId);
  if (!part) return { ok: false, issues: [`Vector part "${partId}" does not exist on ${asset.id}.`] };
  if (patch.label !== undefined) part.label = patch.label;
  if (patch.animatableChannels) part.animatableChannels = [...patch.animatableChannels];
  return validate(next);
}

/** Set the material preset (group3d `defaultMaterial3d`, prop3d `material3d`). */
export function updatePropMaterial(asset: AssetDefinition, material3d: string): EditResult {
  if (asset.kind !== 'group3d' && asset.kind !== 'prop3d') {
    return { ok: false, issues: [`Asset ${asset.kind}/${asset.id} carries no material preset.`] };
  }
  const next = clone(asset) as AssetDefinition & { defaultMaterial3d?: string; material3d?: string };
  if (next.kind === 'group3d') next.defaultMaterial3d = material3d;
  else next.material3d = material3d;
  return validate(next);
}

export type AtmosphereFxKind = 'rain' | 'motes' | 'lightShafts' | 'portalDisc' | 'puddles';

/** Toggle/tune one seeded atmosphere FX block on an environment asset's inkShortProfile. */
export function updateEnvironmentAtmosphere(
  asset: AssetDefinition,
  fx: AtmosphereFxKind,
  patch: { enabled?: boolean; opacity?: number; count?: number },
): EditResult {
  if (asset.kind !== 'environment') return { ok: false, issues: [`Asset ${asset.kind}/${asset.id} is not an environment asset.`] };
  const next = clone(asset) as AssetDefinition & {
    inkShortProfile?: { atmosphere?: Record<string, Record<string, unknown>> };
  };
  next.inkShortProfile = next.inkShortProfile ?? {};
  next.inkShortProfile.atmosphere = next.inkShortProfile.atmosphere ?? {};
  next.inkShortProfile.atmosphere[fx] = { ...(next.inkShortProfile.atmosphere[fx] ?? {}), ...patch };
  return validate(next);
}

/** Reseed a char3d rig (deterministic procedural build seed, 0..2^31-1). */
export function updateChar3dSeed(asset: AssetDefinition, seed: number): EditResult {
  if (asset.kind !== 'char3d') return { ok: false, issues: [`Asset ${asset.kind}/${asset.id} is not a char3d asset.`] };
  const next = clone(asset);
  next.rig.seed = seed;
  return validate(next);
}

export interface Char3dLocomotionPatch {
  speedMps?: number;
  strideLengthRatio?: number;
  pelvisBobAmp?: number;
  headLagRad?: number;
  coatBillowGain?: number;
  idleBreathHz?: number;
}

/** Patch (or create with schema defaults) a char3d rig's locomotion block. */
export function updateChar3dLocomotion(asset: AssetDefinition, patch: Char3dLocomotionPatch): EditResult {
  if (asset.kind !== 'char3d') return { ok: false, issues: [`Asset ${asset.kind}/${asset.id} is not a char3d asset.`] };
  const next = clone(asset);
  const current = next.rig.locomotion;
  next.rig.locomotion = {
    startPos: current?.startPos ?? [0, 0, 0],
    endPos: current?.endPos ?? [0, 0, 0],
    facing: current?.facing ?? [1, 0, 0],
    speedMps: patch.speedMps ?? current?.speedMps ?? 0.7,
    strideLengthRatio: patch.strideLengthRatio ?? current?.strideLengthRatio ?? 0.58,
    pelvisBobAmp: patch.pelvisBobAmp ?? current?.pelvisBobAmp ?? 0.034,
    headLagRad: patch.headLagRad ?? current?.headLagRad ?? -0.55,
    coatBillowGain: patch.coatBillowGain ?? current?.coatBillowGain ?? 1.0,
    idleBreathHz: patch.idleBreathHz ?? current?.idleBreathHz ?? 0.25,
  };
  return validate(next);
}

/** Set (or create with a default 2.4 m traverse) a cutout rig's walk speed. */
export function updateCutoutWalkSpeed(asset: AssetDefinition, speedMps: number): EditResult {
  if (asset.kind !== 'cutout') return { ok: false, issues: [`Asset ${asset.kind}/${asset.id} is not a cutout asset.`] };
  const next = clone(asset);
  const existing = next.rig.walkRange;
  next.rig.walkRange = {
    startPos: existing?.startPos ?? [-1.2, 0, 0],
    endPos: existing?.endPos ?? [1.2, 0, 0],
    speedMps,
  };
  return validate(next);
}

/** All part ids an asset exposes for canvas editing (group3d parts). */
export function editablePartIds(asset: AssetDefinition): string[] {
  if (asset.kind === 'group3d') return asset.parts3d.map((p) => p.id);
  return [];
}
