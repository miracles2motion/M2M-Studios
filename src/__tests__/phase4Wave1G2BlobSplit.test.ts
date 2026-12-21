import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { openDB } from 'idb';
import { getProject, getProjectManifest, recoverProjectRecord, saveProject } from '../persist/db';
import { ASSET_REF_PREFIX } from '../persist/assetRefs';
import { createStarterProjectRecord } from '../data/starterProjects';
import { serializeProjectJson } from '../export/projectJson';

/**
 * v0.14.0 Gate G2 (spec §1.2): content-addressed manifest/blob split.
 *
 * - saveProject stores heavy `data:` URLs as `asset://<sha256>` refs in the
 *   project row and puts the bytes in the dedicated `assets` store;
 * - identical uploads across projects dedupe to ONE blob;
 * - getProject hydrates back byte-identical (full canonical data),
 *   getProjectManifest keeps refs (lightweight mount path);
 * - the validation-stamp fast path still applies to ref rows;
 * - exported .m2m JSON is 100% canonical (zero asset:// refs).
 */

const HEAVY =
  'data:image/png;base64,' +
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==+/'.repeat(12);
const SMALL = 'data:image/png;base64,AAAA';

function withLogo(id: string, logo: string) {
  const record = createStarterProjectRecord('saas-launch-16x9');
  return {
    ...record,
    id,
    doc: { ...record.doc, brandKit: { ...record.doc.brandKit, customLogoDataUrl: logo } },
  };
}

async function rawRow(id: string) {
  const db = await openDB('m2m-studio-db');
  return db.get('projects', id) as Promise<{
    doc: { brandKit: { customLogoDataUrl?: string } };
    validationVersion?: number;
    validatedAt?: number;
  }>;
}

describe('G2 manifest/blob split', () => {
  it('heavy data URLs leave the project row as asset:// refs and hydrate back byte-identical', async () => {
    await saveProject(withLogo('g2-split', HEAVY));

    const row = await rawRow('g2-split');
    const storedLogo = row.doc.brandKit.customLogoDataUrl ?? '';
    expect(storedLogo.startsWith(ASSET_REF_PREFIX)).toBe(true);
    // sha256 hex (64) + prefix (8) — the row no longer carries the payload.
    expect(storedLogo).toMatch(/^asset:\/\/[0-9a-f]{64}$/);

    const hash = storedLogo.slice(ASSET_REF_PREFIX.length);
    const db = await openDB('m2m-studio-db');
    expect(await db.get('assets', hash)).toBe(HEAVY);

    // Manifest path keeps refs (lightweight mount), full path hydrates.
    const manifest = await getProjectManifest('g2-split');
    expect(manifest?.doc.brandKit.customLogoDataUrl).toBe(storedLogo);
    const full = await getProject('g2-split');
    expect(full?.doc.brandKit.customLogoDataUrl).toBe(HEAVY);
  });

  it('identical uploads across projects dedupe to one blob', async () => {
    await saveProject(withLogo('g2-dedupe-a', HEAVY));
    await saveProject(withLogo('g2-dedupe-b', HEAVY));

    const rowA = await rawRow('g2-dedupe-a');
    const rowB = await rawRow('g2-dedupe-b');
    const refA = rowA.doc.brandKit.customLogoDataUrl ?? '';
    expect(refA.startsWith(ASSET_REF_PREFIX)).toBe(true);
    // Both rows point at the SAME content hash → one blob serves both.
    expect(rowB.doc.brandKit.customLogoDataUrl).toBe(refA);

    const db = await openDB('m2m-studio-db');
    const keys = await db.getAllKeys('assets');
    expect(keys.filter((k) => k === refA.slice(ASSET_REF_PREFIX.length))).toHaveLength(1);
    expect((await getProject('g2-dedupe-b'))?.doc.brandKit.customLogoDataUrl).toBe(HEAVY);
  });

  it('small data URLs stay inline and the stamp fast path survives ref rows', async () => {
    await saveProject(withLogo('g2-inline', SMALL));
    const row = await rawRow('g2-inline');
    expect(row.doc.brandKit.customLogoDataUrl).toBe(SMALL);

    // Ref rows keep a valid validation stamp → recoverProjectRecord takes the
    // O(1) fast path (no schema re-parse) with refs untouched.
    const heavyRow = await rawRow('g2-split');
    expect(heavyRow.validationVersion).toBeTypeOf('number');
    expect(heavyRow.validatedAt).toBeTypeOf('number');
    const recovered = recoverProjectRecord(heavyRow);
    expect(recovered).not.toBeNull();
    expect(recovered?.doc.brandKit.customLogoDataUrl).toBe(heavyRow.doc.brandKit.customLogoDataUrl);
    expect(recovered?.doc.brandKit.customLogoDataUrl?.startsWith(ASSET_REF_PREFIX)).toBe(true);
  });

  it('exported .m2m JSON is 100% canonical — zero asset:// refs', async () => {
    const full = await getProject('g2-split');
    expect(full).not.toBeNull();
    const json = serializeProjectJson({
      project: full!,
      includeDiagnostics: false,
      uiInteractionLog: [],
      renderDiagnostics: [],
    });
    expect(json).not.toContain('asset://');
    expect(JSON.parse(json)).toBeTruthy();
  });
});
