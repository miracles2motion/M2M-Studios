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

/** All part ids an asset exposes for canvas editing (group3d parts). */
export function editablePartIds(asset: AssetDefinition): string[] {
  if (asset.kind === 'group3d') return asset.parts3d.map((p) => p.id);
  return [];
}
