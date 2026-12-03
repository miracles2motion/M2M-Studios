import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { getProject, recoverProjectRecord, saveProject } from '../persist/db';
import { redactSecrets } from '../persist/redactSecrets';
import { createStarterProjectRecord } from '../data/starterProjects';
import { EMPTY_ASSET_LIBRARY, parseAssetLibrary, registerAsset } from '../assets/projectAssetLibrary';

// A base64 blob that is deliberately long and contains "+" and "/" (typical of real binary data).
const BLOB = 'data:image/png;base64,' + 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==+/'.repeat(4);

describe('R7 asset library persistence', () => {
  it('a saved library round-trips with its data URL byte-identical', async () => {
    const record = createStarterProjectRecord('saas-launch-16x9');
    const { library } = registerAsset(EMPTY_ASSET_LIBRARY, { kind: 'image', name: 'logo.png', dataUrl: BLOB, at: '2026-12-01T00:00:00Z' });
    const saved = await saveProject({ ...record, id: 'r7-roundtrip', assetLibrary: library });
    const back = await getProject('r7-roundtrip');
    expect(saved.assetLibrary).toBeDefined();
    const asset = parseAssetLibrary(back?.assetLibrary).assets[0];
    expect(asset.name).toBe('logo.png');
    expect(Object.values(asset.dataUrls)[0]).toBe(BLOB);
  });

  it('the library is not rewritten by the secret redactor', () => {
    const tokenLike = 'data:font/woff2;base64,sk-abcdefghijklmnop/AIzaXXXXXXXXXXXXXXXXXX';
    expect(redactSecrets(tokenLike)).not.toBe(tokenLike);
  });

  it('a project without a library reads back with the key absent (backward compatible)', async () => {
    const record = createStarterProjectRecord('saas-launch-16x9');
    await saveProject({ ...record, id: 'r7-none' });
    const back = await getProject('r7-none');
    expect(back?.assetLibrary).toBeUndefined();
  });

  it('a damaged library key falls back to an empty library instead of breaking the project', () => {
    const record = createStarterProjectRecord('saas-launch-16x9');
    const recovered = recoverProjectRecord({ ...record, assetLibrary: { schemaVersion: 9, assets: 'nope' } });
    expect(recovered).not.toBeNull();
    expect(parseAssetLibrary(recovered?.assetLibrary)).toEqual(EMPTY_ASSET_LIBRARY);
  });
});
