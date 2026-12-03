import { describe, expect, it } from 'vitest';
import {
  addAssetVersion, assetFingerprint, auditDocAssets, collectDocAssetRefs, currentDataUrl, EMPTY_ASSET_LIBRARY,
  purgeUnreferencedTrash, registerAsset, setAssetStatus, setCurrentVersion,
} from '../assets/projectAssetLibrary';
import { motionDocSchema, type MotionDoc } from '../types/motionDoc';

const png = (tag: string) => `data:image/png;base64,${Buffer.from(`png-${tag}`).toString('base64')}`;
const glb = (tag: string) => `data:model/gltf-binary;base64,${Buffer.from(`glb-${tag}`).toString('base64')}`;
const at = '2026-12-01T00:00:00.000Z';

const doc = (over: Record<string, unknown> = {}, layerExtra: Record<string, unknown> = {}): MotionDoc => motionDocSchema.parse({
  id: 'a', title: 'A', renderMode: '2dMinimal', format: { aspectRatio: '16:9', fps: 30, posterizeFps: 0 },
  typography: { archetype: 'precisionGrotesk' }, brandKit: { ...over }, audio: {}, background: {},
  beats: [{ id: 'b1', displayName: 'b1', role: 'premise', durationSec: 2, layers: [{ id: 'm', kind: 'model3d', name: 'M', x: 50, y: 50, widthPct: 30, assembly3d: 'CustomGlb', ...layerExtra }] }],
});

describe('project asset library (R7 model)', () => {
  it('fingerprints are stable and differ for different content', () => {
    expect(assetFingerprint(png('a'))).toBe(assetFingerprint(png('a')));
    expect(assetFingerprint(png('a'))).not.toBe(assetFingerprint(png('b')));
  });

  it('registers once, and the same content reuses the record without a new version', () => {
    const first = registerAsset(EMPTY_ASSET_LIBRARY, { kind: 'image', name: 'Logo', dataUrl: png('logo'), at });
    expect(first.created).toBe(true);
    expect(first.asset.versions).toHaveLength(1);
    const again = registerAsset(first.library, { kind: 'image', name: 'Logo copy', dataUrl: png('logo'), at });
    expect(again.created).toBe(false);
    expect(again.library.assets).toHaveLength(1);
    expect(again.library.assets[0].versions).toHaveLength(1);
  });

  it('the same bytes under a different kind are separate records', () => {
    const data = png('shared');
    const lib = registerAsset(registerAsset(EMPTY_ASSET_LIBRARY, { kind: 'image', name: 'I', dataUrl: data, at }).library, { kind: 'glb', name: 'G', dataUrl: data, at });
    expect(lib.library.assets).toHaveLength(2);
  });

  it('versions keep history, and recovery switches the current version back without deleting', () => {
    const v1 = registerAsset(EMPTY_ASSET_LIBRARY, { kind: 'glb', name: 'Hero', dataUrl: glb('one'), at, id: 'hero' }).library;
    const v2 = addAssetVersion(v1, 'hero', glb('two'), at, 'Replaced');
    const hero2 = v2.assets[0];
    expect(hero2.currentVersion).toBe(2);
    expect(hero2.versions.map((v) => v.version)).toEqual([1, 2]);
    expect(currentDataUrl(hero2)).toBe(glb('two'));

    const recovered = setCurrentVersion(v2, 'hero', 1, at);
    expect(recovered.assets[0].versions).toHaveLength(2);
    expect(currentDataUrl(recovered.assets[0])).toBe(glb('one'));
    expect(() => setCurrentVersion(v2, 'hero', 9, at)).toThrow(/no version 9/);
  });

  it('re-adding an earlier content restores its version rather than adding one', () => {
    const v1 = registerAsset(EMPTY_ASSET_LIBRARY, { kind: 'glb', name: 'Hero', dataUrl: glb('one'), at, id: 'hero' }).library;
    const v2 = addAssetVersion(v1, 'hero', glb('two'), at);
    const back = addAssetVersion(v2, 'hero', glb('one'), at);
    expect(back.assets[0].versions).toHaveLength(2);
    expect(back.assets[0].currentVersion).toBe(1);
  });

  it('collects references from layer GLB/logo slots and brand-kit uploads, with their kinds', () => {
    const d = doc({ customLogoDataUrl: png('brand'), customFontDataUrl: 'data:font/woff2;base64,AAAA' }, { glbDataUrl: glb('hero') });
    const refs = collectDocAssetRefs(d);
    expect(refs.map((r) => `${r.kind}:${r.field}`).sort()).toEqual(['font:brandKit.customFontDataUrl', 'glb:glbDataUrl', 'image:brandKit.customLogoDataUrl']);
  });

  it('audit reports unknown references, unused active assets, and trashed assets still in use', () => {
    const d = doc({ customLogoDataUrl: png('brand') }, { glbDataUrl: glb('hero') });
    let lib = registerAsset(EMPTY_ASSET_LIBRARY, { kind: 'glb', name: 'Hero', dataUrl: glb('hero'), at, id: 'hero' }).library;
    lib = registerAsset(lib, { kind: 'image', name: 'Old', dataUrl: png('old'), at, id: 'old' }).library;
    let audit = auditDocAssets(d, lib);
    expect(audit.unknownReferences.map((r) => r.field)).toEqual(['brandKit.customLogoDataUrl']);
    expect(audit.unusedAssetIds).toEqual(['old']);
    expect(audit.trashedReferencedAssetIds).toEqual([]);

    lib = setAssetStatus(lib, 'hero', 'trashed', at);
    audit = auditDocAssets(d, lib);
    expect(audit.trashedReferencedAssetIds).toEqual(['hero']);
  });

  it('purge removes only trashed assets the document does not reference', () => {
    const d = doc({}, { glbDataUrl: glb('keep') });
    let lib = registerAsset(EMPTY_ASSET_LIBRARY, { kind: 'glb', name: 'Keep', dataUrl: glb('keep'), at, id: 'keep' }).library;
    lib = registerAsset(lib, { kind: 'image', name: 'Gone', dataUrl: png('gone'), at, id: 'gone' }).library;
    lib = setAssetStatus(setAssetStatus(lib, 'keep', 'trashed', at), 'gone', 'trashed', at);
    const purged = purgeUnreferencedTrash(d, lib);
    expect(purged.assets.map((a) => a.id)).toEqual(['keep']);
  });

  it('restoring a trashed record through registration makes it active again', () => {
    let lib = registerAsset(EMPTY_ASSET_LIBRARY, { kind: 'image', name: 'Logo', dataUrl: png('x'), at, id: 'logo' }).library;
    lib = setAssetStatus(lib, 'logo', 'trashed', at);
    const back = registerAsset(lib, { kind: 'image', name: 'Logo', dataUrl: png('x'), at });
    expect(back.created).toBe(false);
    expect(back.asset.status).toBe('active');
  });
});
