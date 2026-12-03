import { describe, expect, it } from 'vitest';
import { auditDocAssets, EMPTY_ASSET_LIBRARY, ingestDocAssets } from '../assets/projectAssetLibrary';
import { createStarterProjectRecord } from '../data/starterProjects';
import { normalizeMotionDoc, type MotionDoc } from '../types/motionDoc';

const LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const at = '2026-12-01T00:00:00Z';

describe('R7 ingest: references from any uploader are recorded once', () => {
  const base = normalizeMotionDoc(createStarterProjectRecord('saas-launch-16x9').doc);
  const withLogo: MotionDoc = { ...base, brandKit: { ...base.brandKit, customLogoDataUrl: LOGO } };

  it('records an unknown logo, so the audit no longer reports it as unknown', () => {
    const before = auditDocAssets(withLogo, EMPTY_ASSET_LIBRARY);
    expect(before.unknownReferences.length).toBe(1);
    const lib = ingestDocAssets(withLogo, EMPTY_ASSET_LIBRARY, at);
    expect(lib.assets).toHaveLength(1);
    expect(auditDocAssets(withLogo, lib).unknownReferences).toEqual([]);
  });

  it('is idempotent: ingesting the same doc twice adds nothing new', () => {
    const once = ingestDocAssets(withLogo, EMPTY_ASSET_LIBRARY, at);
    const twice = ingestDocAssets(withLogo, once, at);
    expect(twice.assets).toHaveLength(1);
    expect(twice.assets[0].versions).toHaveLength(1);
  });

  it('never removes an existing asset, even when the doc no longer references it', () => {
    const lib = ingestDocAssets(withLogo, EMPTY_ASSET_LIBRARY, at);
    const cleared = ingestDocAssets(base, lib, at);
    expect(cleared.assets).toHaveLength(1);
  });
});
