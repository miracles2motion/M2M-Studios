/**
 * v0.14.30 (§3.2): one-click "Use in New Film" / "Add to Current Project"
 * for installed packs. Pure doc transforms (no store/React imports) so
 * the behaviour is unit-testable:
 * - `packDependencies` pinned at the installed revision (never lowered).
 * - The pack's Skill v3 `lookDev3d.envPreset` applied to `doc.background`
 *   when it names a real preset.
 * - A starter `assetRef` layer on Beat 1 (first hero asset: group3d →
 *   prop3d → char3d → cutout → environment → vector → component), unless
 *   the film already references this pack.
 */
import { envPresetSchema, type MotionDoc } from '../types/motionDoc';
import { packAssetRef, skillV3PayloadSchema, type AssetDefinition, type PackManifest } from '../types/packSchema';

const STARTER_KIND_PRIORITY = ['group3d', 'prop3d', 'char3d', 'cutout', 'environment', 'vector', 'component'] as const;

/** The asset a new film opens with (most presentational kind first). */
export function packStarterAsset(pack: PackManifest): AssetDefinition | null {
  for (const kind of STARTER_KIND_PRIORITY) {
    const found = pack.assets.find((asset) => asset.kind === kind);
    if (found) return found;
  }
  return pack.assets[0] ?? null;
}

function starterLayerFor(pack: PackManifest, asset: AssetDefinition): Record<string, unknown> {
  const kind = asset.kind === 'char3d' || asset.kind === 'cutout'
    ? 'rig_anchor'
    : asset.kind === 'component' || asset.kind === 'vector'
      ? 'shape'
      : 'model3d';
  return {
    id: `starter-${asset.id}`,
    kind,
    name: asset.name,
    x: 50,
    y: 55,
    widthPct: 50,
    assetRef: packAssetRef(pack.id, asset),
  };
}

/** True when any beat layer already references this pack. */
export function docReferencesPack(doc: MotionDoc, packId: string): boolean {
  return doc.beats.some((beat) => beat.layers.some((layer) => layer.assetRef?.startsWith(`${packId}/`)));
}

/**
 * Apply a pack to a document (new blank film or the open project):
 * pin the dependency, apply `lookDev3d` background, seed Beat 1.
 * Returns a NEW doc; the input is never mutated.
 */
export function applyPackStarterToDoc(doc: MotionDoc, pack: PackManifest): MotionDoc {
  const next: MotionDoc = JSON.parse(JSON.stringify(doc)) as MotionDoc;

  const existingPin = (next.packDependencies ?? []).find((dep) => dep.packId === pack.id);
  const minRevision = Math.max(existingPin?.minRevision ?? 0, pack.revision);
  next.packDependencies = [
    ...(next.packDependencies ?? []).filter((dep) => dep.packId !== pack.id),
    { packId: pack.id, packName: pack.name, minRevision },
  ];

  const skillPayload = pack.skill ? skillV3PayloadSchema.safeParse(pack.skill) : null;
  const envPreset = skillPayload?.success ? skillPayload.data.lookDev3d?.envPreset : undefined;
  if (envPreset && envPresetSchema.safeParse(envPreset).success) {
    next.background = { ...next.background, envPreset } as MotionDoc['background'];
  }

  const asset = packStarterAsset(pack);
  if (asset && next.beats.length > 0 && !docReferencesPack(next, pack.id)) {
    const beat = next.beats[0];
    beat.layers = [starterLayerFor(pack, asset) as never, ...beat.layers];
  }
  return next;
}
