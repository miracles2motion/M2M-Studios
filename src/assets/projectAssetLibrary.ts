import type { MotionDoc } from '../types/motionDoc';

/**
 * Blueprint Phase R7: project-scoped asset library model for uploaded GLBs, images and fonts.
 *
 * Pure: no storage, no network. The library is a plain JSON value. Records deduplicate by content
 * fingerprint, keep version history, and support archive, trash and restore. `auditDocAssets` reports
 * references the library does not know, unused assets, and references to trashed assets.
 *
 * Not built here: IndexedDB persistence of the library, any UI, and cloud sync. Those need their own approval.
 */
export type ProjectAssetKind = 'glb' | 'image' | 'font';
export type ProjectAssetStatus = 'active' | 'archived' | 'trashed';

export interface ProjectAssetVersion {
  version: number;
  fingerprint: string;
  bytes: number;
  createdAt: string;
  note: string;
}

export interface ProjectAssetRecord {
  id: string;
  kind: ProjectAssetKind;
  name: string;
  status: ProjectAssetStatus;
  currentVersion: number;
  versions: ProjectAssetVersion[];
  dataUrls: Record<string, string>;
  updatedAt: string;
}

export interface ProjectAssetLibrary {
  schemaVersion: 1;
  assets: ProjectAssetRecord[];
}

export const EMPTY_ASSET_LIBRARY: ProjectAssetLibrary = { schemaVersion: 1, assets: [] };

/** FNV-1a 32-bit over the full data URL, plus its length. Stable, fast, and enough for dedupe (not security). */
export function assetFingerprint(dataUrl: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < dataUrl.length; i++) {
    h ^= dataUrl.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${h.toString(16).padStart(8, '0')}-${dataUrl.length.toString(36)}`;
}

function dataUrlBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return dataUrl.length;
  const body = dataUrl.slice(comma + 1);
  const padding = body.endsWith('==') ? 2 : body.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((body.length * 3) / 4) - padding);
}

export interface RegisterAssetInput { kind: ProjectAssetKind; name: string; dataUrl: string; at: string; note?: string; id?: string }

/** Registers an asset. The same kind and content reuse the existing record and add no version. */
export function registerAsset(library: ProjectAssetLibrary, input: RegisterAssetInput): { library: ProjectAssetLibrary; asset: ProjectAssetRecord; created: boolean } {
  const fingerprint = assetFingerprint(input.dataUrl);
  const existing = library.assets.find((a) => a.kind === input.kind && a.versions.some((v) => v.fingerprint === fingerprint));
  if (existing) {
    const restored = existing.status === 'trashed' ? { ...existing, status: 'active' as const, updatedAt: input.at } : existing;
    const assets = library.assets.map((a) => (a.id === existing.id ? restored : a));
    return { library: { ...library, assets }, asset: restored, created: false };
  }
  const id = input.id ?? `${input.kind}-${fingerprint}`;
  if (library.assets.some((a) => a.id === id)) throw new Error(`Asset id ${id} already exists.`);
  const record: ProjectAssetRecord = {
    id,
    kind: input.kind,
    name: input.name.slice(0, 120),
    status: 'active',
    currentVersion: 1,
    versions: [{ version: 1, fingerprint, bytes: dataUrlBytes(input.dataUrl), createdAt: input.at, note: input.note ?? 'Uploaded' }],
    dataUrls: { [fingerprint]: input.dataUrl },
    updatedAt: input.at,
  };
  return { library: { ...library, assets: [...library.assets, record] }, asset: record, created: true };
}

/** Adds a new version when the content differs. Previous versions are kept. */
export function addAssetVersion(library: ProjectAssetLibrary, assetId: string, dataUrl: string, at: string, note = 'Replaced'): ProjectAssetLibrary {
  const target = library.assets.find((a) => a.id === assetId);
  if (!target) throw new Error(`Asset ${assetId} does not exist.`);
  const fingerprint = assetFingerprint(dataUrl);
  if (target.versions.some((v) => v.fingerprint === fingerprint)) {
    const version = target.versions.find((v) => v.fingerprint === fingerprint)!.version;
    return setCurrentVersion(library, assetId, version, at);
  }
  const version = Math.max(...target.versions.map((v) => v.version)) + 1;
  const next: ProjectAssetRecord = {
    ...target,
    currentVersion: version,
    versions: [...target.versions, { version, fingerprint, bytes: dataUrlBytes(dataUrl), createdAt: at, note }],
    dataUrls: { ...target.dataUrls, [fingerprint]: dataUrl },
    updatedAt: at,
  };
  return { ...library, assets: library.assets.map((a) => (a.id === assetId ? next : a)) };
}

/** Recovery: switch the current version to an earlier one. Nothing is deleted. */
export function setCurrentVersion(library: ProjectAssetLibrary, assetId: string, version: number, at: string): ProjectAssetLibrary {
  const target = library.assets.find((a) => a.id === assetId);
  if (!target) throw new Error(`Asset ${assetId} does not exist.`);
  if (!target.versions.some((v) => v.version === version)) throw new Error(`Asset ${assetId} has no version ${version}.`);
  return { ...library, assets: library.assets.map((a) => (a.id === assetId ? { ...a, currentVersion: version, updatedAt: at } : a)) };
}

export function setAssetStatus(library: ProjectAssetLibrary, assetId: string, status: ProjectAssetStatus, at: string): ProjectAssetLibrary {
  if (!library.assets.some((a) => a.id === assetId)) throw new Error(`Asset ${assetId} does not exist.`);
  return { ...library, assets: library.assets.map((a) => (a.id === assetId ? { ...a, status, updatedAt: at } : a)) };
}

/** Permanently removes an unwanted or broken asset record from the project asset library. */
export function removeAsset(library: ProjectAssetLibrary, assetId: string): ProjectAssetLibrary {
  return { ...library, assets: library.assets.filter((a) => a.id !== assetId) };
}

/**
 * Resolves an asset reference (`assetId`, `"asset:<id>"`, exact case-sensitive filename, or case-insensitive filename)
 * to its active record and primary `dataUrl`. Exact case-sensitive name wins before case-insensitive fallback
 * so e.g. `"USDC.png"` and `"usdc"` never collide.
 */
export function resolveProjectAsset(
  library: ProjectAssetLibrary,
  ref: string,
): { asset: ProjectAssetRecord; dataUrl: string } | null {
  const clean = ref.trim().replace(/^asset:/i, '').trim();
  if (!clean) return null;
  const active = library.assets.filter((a) => a.status === 'active');
  const pool = active.length > 0 ? active : library.assets;
  const byId = pool.find((a) => a.id === clean);
  const byExactName = byId ?? pool.find((a) => a.name === clean);
  const byCiName =
    byExactName ??
    pool.find(
      (a) =>
        a.name.toLowerCase() === clean.toLowerCase() ||
        a.name.replace(/\.[^.]+$/, '') === clean ||
        a.name.replace(/\.[^.]+$/, '').toLowerCase() === clean.toLowerCase(),
    );
  const match = byCiName;
  if (!match) return null;
  const url = currentDataUrl(match) ?? Object.values(match.dataUrls)[0] ?? '';
  return url ? { asset: match, dataUrl: url } : null;
}

/** The data URL of the current version, or undefined if the record has none stored. */
export function currentDataUrl(asset: ProjectAssetRecord): string | undefined {
  const version = asset.versions.find((v) => v.version === asset.currentVersion);
  return version ? asset.dataUrls[version.fingerprint] : undefined;
}

export interface DocAssetRef { scope: 'project' | 'layer'; beatId?: string; layerId?: string; field: string; kind: ProjectAssetKind; dataUrl: string }

/** Every uploaded-media reference in a document, with its kind. */
export function collectDocAssetRefs(doc: MotionDoc): DocAssetRef[] {
  const refs: DocAssetRef[] = [];
  const push = (value: unknown, ref: Omit<DocAssetRef, 'dataUrl'>) => {
    if (typeof value === 'string' && value.startsWith('data:')) refs.push({ ...ref, dataUrl: value });
  };
  push(doc.brandKit.customLogoDataUrl, { scope: 'project', field: 'brandKit.customLogoDataUrl', kind: 'image' });
  push(doc.brandKit.customBgPhotoDataUrl, { scope: 'project', field: 'brandKit.customBgPhotoDataUrl', kind: 'image' });
  push(doc.brandKit.customFontDataUrl, { scope: 'project', field: 'brandKit.customFontDataUrl', kind: 'font' });
  for (const beat of doc.beats) {
    for (const layer of beat.layers) {
      push(layer.glbDataUrl, { scope: 'layer', beatId: beat.id, layerId: layer.id, field: 'glbDataUrl', kind: 'glb' });
      push(layer.logoDataUrl, { scope: 'layer', beatId: beat.id, layerId: layer.id, field: 'logoDataUrl', kind: 'image' });
    }
  }
  return refs;
}

export interface DocAssetAudit {
  unknownReferences: DocAssetRef[];
  unusedAssetIds: string[];
  trashedReferencedAssetIds: string[];
}

/** Compares a document with the library: references the library lacks, unused active assets, and trashed assets still in use. */
export function auditDocAssets(doc: MotionDoc, library: ProjectAssetLibrary): DocAssetAudit {
  const refs = collectDocAssetRefs(doc);
  const usedFingerprints = new Set(refs.map((r) => assetFingerprint(r.dataUrl)));
  const unknownReferences = refs.filter((r) => !library.assets.some((a) => a.kind === r.kind && a.versions.some((v) => v.fingerprint === assetFingerprint(r.dataUrl))));
  const unusedAssetIds = library.assets
    .filter((a) => a.status === 'active' && !a.versions.some((v) => usedFingerprints.has(v.fingerprint)))
    .map((a) => a.id);
  const trashedReferencedAssetIds = library.assets
    .filter((a) => a.status === 'trashed' && a.versions.some((v) => usedFingerprints.has(v.fingerprint)))
    .map((a) => a.id);
  return { unknownReferences, unusedAssetIds, trashedReferencedAssetIds };
}

/** Removes trashed assets that the document does not reference. Versions of referenced trash are kept for recovery. */
export function purgeUnreferencedTrash(doc: MotionDoc, library: ProjectAssetLibrary): ProjectAssetLibrary {
  const used = new Set(collectDocAssetRefs(doc).map((r) => assetFingerprint(r.dataUrl)));
  return { ...library, assets: library.assets.filter((a) => a.status !== 'trashed' || a.versions.some((v) => used.has(v.fingerprint))) };
}

/**
 * Shape check for a stored library (ProjectRecord.assetLibrary is unknown on purpose, to avoid a schema cycle).
 * Returns the empty library for anything that is not a version-1 library, so a damaged key never breaks a project.
 */
export function parseAssetLibrary(raw: unknown): ProjectAssetLibrary {
  if (!raw || typeof raw !== 'object') return EMPTY_ASSET_LIBRARY;
  const candidate = raw as Partial<ProjectAssetLibrary>;
  if (candidate.schemaVersion !== 1 || !Array.isArray(candidate.assets)) return EMPTY_ASSET_LIBRARY;
  const assets = candidate.assets.filter(
    (a): a is ProjectAssetRecord =>
      !!a && typeof a === 'object' && typeof (a as ProjectAssetRecord).id === 'string' &&
      ['glb', 'image', 'font'].includes((a as ProjectAssetRecord).kind) &&
      Array.isArray((a as ProjectAssetRecord).versions) && typeof (a as ProjectAssetRecord).dataUrls === 'object'
  );
  return { schemaVersion: 1, assets };
}

/**
 * Records every document reference the library does not know yet (uploads made through any existing uploader).
 * Idempotent: an already-known fingerprint is not re-added. Existing assets are never changed or removed.
 */
export function ingestDocAssets(doc: MotionDoc, library: ProjectAssetLibrary, at: string): ProjectAssetLibrary {
  let next = library;
  for (const ref of collectDocAssetRefs(doc)) {
    const fp = assetFingerprint(ref.dataUrl);
    const known = next.assets.some((a) => a.kind === ref.kind && a.versions.some((v) => v.fingerprint === fp));
    if (known) continue;
    const name = `${ref.kind} · ${ref.scope === 'layer' ? ref.layerId ?? 'layer' : 'brand'} · ${ref.field}`;
    next = registerAsset(next, { kind: ref.kind, name, dataUrl: ref.dataUrl, at, note: 'Recorded from document' }).library;
  }
  return next;
}
