// Pack v1 Phase 2 PR 2 (v0.14.25): revision pins + non-destructive sync —
// drift detection against the installed registry, pin raising without
// downgrades, and input immutability.
import { describe, expect, it } from 'vitest';
import { packManifestSchema } from '../types/packSchema';
import { createPackRegistry } from '../packs/hydrateAssetRef';
import { applyAllPinnedRevisions, applyPinnedRevision, pinDriftReport } from '../packs/revisionGuard';
import type { MotionDoc } from '../types/motionDoc';

const installedPack = (revision: number) =>
  packManifestSchema.parse({
    id: 'hero-pack', name: 'Hero Pack', description: 'Heroes.', revision,
    assets: [{ id: 'hero', kind: 'char3d', name: 'Hero', description: 'Hero.', revision: 1, rig: {} }],
  });

const docWithPin = (minRevision: number | undefined, refs: string[] = ['hero-pack/char3d/hero']): MotionDoc =>
  ({
    packDependencies: [{ packId: 'hero-pack', packName: 'Hero Pack', ...(minRevision === undefined ? {} : { minRevision }) }],
    beats: [{ id: 'b1', durationSec: 4, layers: refs.map((assetRef, i) => ({ id: `l${i}`, kind: 'rig_anchor', assetRef })) }],
  }) as unknown as MotionDoc;

describe('pinDriftReport', () => {
  it('reports pins lagging the installed revision, with referencing layer counts', () => {
    const registry = createPackRegistry([installedPack(5)]);
    const report = pinDriftReport(docWithPin(3, ['hero-pack/char3d/hero', 'hero-pack/char3d/hero', 'other/x']), registry);
    expect(report.outdated).toHaveLength(1);
    expect(report.outdated[0]).toMatchObject({
      packId: 'hero-pack', pinnedRevision: 3, installedRevision: 5, referencingLayers: 2,
    });
  });

  it('reports nothing when the pin matches, is absent, or the pack is not installed', () => {
    const registry = createPackRegistry([installedPack(5)]);
    expect(pinDriftReport(docWithPin(5), registry).outdated).toEqual([]);
    expect(pinDriftReport(docWithPin(undefined), registry).outdated).toEqual([]);
    expect(pinDriftReport(docWithPin(3), createPackRegistry([])).outdated).toEqual([]);
  });
});

describe('applyPinnedRevision / applyAllPinnedRevisions', () => {
  it('raises the pin on a clone without mutating the input doc', () => {
    const doc = docWithPin(3);
    const next = applyPinnedRevision(doc, 'hero-pack', 5);
    expect(next.packDependencies?.[0].minRevision).toBe(5);
    expect(doc.packDependencies?.[0].minRevision).toBe(3);
    expect(next).not.toBe(doc);
  });

  it('never downgrades a pin and ignores unknown packs', () => {
    const doc = docWithPin(7);
    expect(applyPinnedRevision(doc, 'hero-pack', 5).packDependencies?.[0].minRevision).toBe(7);
    const unknown = applyPinnedRevision(doc, 'nope-pack', 9);
    expect(unknown.packDependencies?.[0].minRevision).toBe(7);
  });

  it('raises every outdated pin in one pass', () => {
    const registry = createPackRegistry([installedPack(5)]);
    const next = applyAllPinnedRevisions(docWithPin(2), registry);
    expect(next.packDependencies?.[0].minRevision).toBe(5);
  });
});
