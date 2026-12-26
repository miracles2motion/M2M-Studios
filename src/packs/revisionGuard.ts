/**
 * Pack v1 Phase 2 PR 2 (v0.14.25): revision pins + non-destructive sync.
 *
 * A project declares `packDependencies[].minRevision` pins. When a newer
 * revision of a pinned pack is installed in the library, hydration keeps
 * working (only missing/too-old installs fall back to Smart Placeholders),
 * so the editor offers an explicit, non-destructive prompt instead of
 * silently upgrading:
 *
 *   "Pack X r5 is installed; this film pins r3. [Update pin to r5]
 *    [Keep r3]"
 *
 * `pinDriftReport` is a pure read; `applyPinnedRevision` returns a cloned
 * doc with the raised pin. Nothing here ever downgrades a pin, and the
 * input doc is never mutated.
 */
import type { MotionDoc } from '../types/motionDoc';
import {
  layersReferencingPack,
  outdatedPackPins,
  type OutdatedPackPin,
  type PackRegistry,
} from './hydrateAssetRef';

export interface PackPinDrift {
  packId: string;
  packName?: string;
  /** The pin currently declared by the project. */
  pinnedRevision: number;
  /** The newer revision installed in the library. */
  installedRevision: number;
  /** Number of layers in the film referencing this pack. */
  referencingLayers: number;
}

export interface PinDriftReport {
  /** Pins lagging the installed library revision (sync candidates). */
  outdated: PackPinDrift[];
}

/** Pure drift report: declared pins vs the installed registry. */
export function pinDriftReport(
  doc: Pick<MotionDoc, 'beats' | 'packDependencies'>,
  registry: PackRegistry,
): PinDriftReport {
  const outdated: PackPinDrift[] = outdatedPackPins(doc, registry).map((pin: OutdatedPackPin) => ({
    packId: pin.packId,
    packName: pin.packName,
    pinnedRevision: pin.minRevision,
    installedRevision: pin.installedRevision,
    referencingLayers: layersReferencingPack(doc, pin.packId).length,
  }));
  return { outdated };
}

/**
 * Return a cloned doc with one pack's pin raised to the installed
 * revision. Monotonic: a pin is never lowered, and unknown packs are a
 * no-op (returns an equal-valued clone). The input is never mutated.
 */
export function applyPinnedRevision<T extends Pick<MotionDoc, 'packDependencies'>>(
  doc: T,
  packId: string,
  installedRevision: number,
): T {
  const next = JSON.parse(JSON.stringify(doc)) as T;
  if (!next.packDependencies) return next;
  next.packDependencies = next.packDependencies.map((dep) =>
    dep.packId === packId && (dep.minRevision === undefined || dep.minRevision < installedRevision)
      ? { ...dep, minRevision: installedRevision }
      : dep,
  );
  return next;
}

/** Raise every outdated pin to its installed revision (one cloned doc). */
export function applyAllPinnedRevisions<T extends Pick<MotionDoc, 'beats' | 'packDependencies'>>(
  doc: T,
  registry: PackRegistry,
): T {
  let next = doc;
  for (const drift of pinDriftReport(doc, registry).outdated) {
    next = applyPinnedRevision(next, drift.packId, drift.installedRevision);
  }
  return next;
}
