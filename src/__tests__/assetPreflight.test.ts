import { describe, expect, it } from 'vitest';
import { createStarterProjectRecord } from '../data/starterProjects';
import { EMPTY_ASSET_LIBRARY, registerAsset, setAssetStatus, type ProjectAssetLibrary } from '../assets/projectAssetLibrary';
import { assetPreflightIssues, preflightDoc } from '../ai/components';
import { normalizeMotionDoc, type MotionDoc } from '../types/motionDoc';

const LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const OTHER = 'data:image/png;base64,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

const docWithLogo = (dataUrl: string): MotionDoc => {
  const base = normalizeMotionDoc(createStarterProjectRecord('saas-launch-16x9').doc);
  return { ...base, brandKit: { ...base.brandKit, customLogoDataUrl: dataUrl } };
};

const at = '2026-12-01T00:00:00Z';

describe('R7 asset preflight (reports through the existing preflight, not blocking)', () => {
  it('a logo the library knows produces no asset issue', () => {
    const { library } = registerAsset(EMPTY_ASSET_LIBRARY, { kind: 'image', name: 'logo.png', dataUrl: LOGO, at });
    expect(assetPreflightIssues(docWithLogo(LOGO), library).map((i) => i.code)).toEqual([]);
  });

  it('a logo the library does not know is reported as a repair', () => {
    const issues = assetPreflightIssues(docWithLogo(LOGO), EMPTY_ASSET_LIBRARY);
    expect(issues.map((i) => i.code)).toContain('asset-unknown');
  });

  it('a trashed asset still in use is reported; restoring it clears the issue', () => {
    const { library, asset } = registerAsset(EMPTY_ASSET_LIBRARY, { kind: 'image', name: 'logo.png', dataUrl: LOGO, at });
    const trashed: ProjectAssetLibrary = setAssetStatus(library, asset.id, 'trashed', at);
    expect(assetPreflightIssues(docWithLogo(LOGO), trashed).map((i) => i.code)).toContain('asset-trashed-in-use');
    const restored = setAssetStatus(trashed, asset.id, 'active', at);
    expect(assetPreflightIssues(docWithLogo(LOGO), restored).map((i) => i.code)).not.toContain('asset-trashed-in-use');
  });

  it('an active asset the film does not use is informational only', () => {
    const { library } = registerAsset(EMPTY_ASSET_LIBRARY, { kind: 'image', name: 'spare.png', dataUrl: OTHER, at });
    const issues = assetPreflightIssues(docWithLogo(LOGO), library);
    expect(issues.find((i) => i.code === 'asset-unused')).toBeDefined();
  });

  it('preflightDoc without a library is unchanged (existing callers keep their output)', () => {
    const doc = docWithLogo(LOGO);
    expect(preflightDoc(doc)).toEqual(preflightDoc(doc, undefined));
    expect(preflightDoc(doc).some((i) => i.code.startsWith('asset-'))).toBe(false);
  });
});
