/**
 * Pack v1 installed-library store (v0.14.23) — the persistence twin of the
 * Taste Skill library (`tasteSkillsRegistry`). Installed `PackManifest`s
 * live in localStorage (`m2m_pack_library_v1`); `.zip` binary payloads
 * (GLB/textures referenced by relative path) live in a sidecar map
 * (`m2m_pack_binaries_v1`: packId → relativePath → data URL) so hydration
 * can resolve `customGlb` props without touching the manifest.
 *
 * Every mutation dispatches `m2m:packs-changed` on window: the Stage,
 * Export and Marketplace subscribe and re-hydrate live (one-click
 * "Import Pack to hydrate" in the missing-pack banner).
 *
 * v0.14.29 (§1): a real multi-asset pack is ~100 KB–2 MB; a handful of
 * packs + projects can trip the ~5 MB localStorage quota, and the old
 * writer SWALLOWED `QuotaExceededError` — the pack vanished on reload
 * with no signal. Persistence is now IndexedDB-primary (packs + binaries
 * object stores, loaded async at boot into the sync cache) with the
 * localStorage copies kept as a readable fallback/mirror. When neither
 * store can durably accept a write, `installPack`/`removePack` THROW
 * `PackStorePersistenceError` (callers surface a toast + telemetry) —
 * writes are never dropped silently. Async IndexedDB failures after a
 * successful local write are reported via `onPackStorePersistenceError`.
 * Environments without IndexedDB (tests, some private modes) keep the
 * exact pre-v0.14.29 localStorage behaviour, minus the silence.
 */
import { useEffect, useState } from 'react';
import { packManifestSchema, type PackManifest } from '../types/packSchema';
import { createPackRegistry, type PackRegistry } from './hydrateAssetRef';
import { mergePackUpdate } from './packMarkdownIO';

const PACK_LIBRARY_STORAGE_KEY = 'm2m_pack_library_v1';
const PACK_BINARIES_STORAGE_KEY = 'm2m_pack_binaries_v1';

export const PACKS_CHANGED_EVENT = 'm2m:packs-changed';

/** Thrown when a pack write could not be durably persisted anywhere. */
export class PackStorePersistenceError extends Error {
  override readonly name = 'PackStorePersistenceError';
  constructor(message: string) {
    super(message);
    this.name = 'PackStorePersistenceError';
  }
}

type PackBinaries = Record<string, Record<string, string>>;

// In-memory fallbacks when storage is unavailable (SSR/tests/quota).
let memoryPacksCache: PackManifest[] = [];
let memoryBinariesCache: PackBinaries = {};

// Sync caches. `packsCache === null` means "not seeded yet": reads fall
// back to a fresh (validated) localStorage read until IndexedDB is live.
let packsCache: PackManifest[] | null = null;
let binariesCache: PackBinaries | null = null;
let cacheDirty = false;
let idbLive = false;
let packStoreRevision = 0;

let persistenceErrorListener: ((error: Error) => void) | null = null;

/** Register a handler for ASYNC persistence failures (IndexedDB writes). */
export function onPackStorePersistenceError(listener: ((error: Error) => void) | null): void {
  persistenceErrorListener = listener;
}

function reportAsyncPersistenceFailure(error: unknown): void {
  if (!persistenceErrorListener) return;
  try {
    persistenceErrorListener(error instanceof Error ? error : new Error(String(error)));
  } catch {
    /* listener errors never break the store */
  }
}

/** Monotonic mutation counter — memo key for render-doc hydration. */
export function getPackStoreRevision(): number {
  return packStoreRevision;
}

function readJson<T>(key: string, fallback: () => T): T {
  if (typeof window === 'undefined') return fallback();
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback();
    return JSON.parse(raw) as T;
  } catch {
    return fallback();
  }
}

/** Returns false when the write failed (quota/blocked) — never swallowed. */
function tryWriteJson(key: string, value: unknown): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function validatePacks(parsed: unknown): PackManifest[] {
  if (!Array.isArray(parsed)) return [];
  const valid: PackManifest[] = [];
  for (const entry of parsed) {
    const result = packManifestSchema.safeParse(entry);
    if (result.success) valid.push(result.data);
  }
  return valid;
}

function seedPacksFromStorage(): PackManifest[] {
  if (typeof window === 'undefined') return [...memoryPacksCache];
  return validatePacks(readJson<unknown>(PACK_LIBRARY_STORAGE_KEY, () => memoryPacksCache));
}

function seedBinariesFromStorage(): PackBinaries {
  if (typeof window === 'undefined') return { ...memoryBinariesCache };
  const parsed = readJson<unknown>(PACK_BINARIES_STORAGE_KEY, () => memoryBinariesCache);
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as PackBinaries) : { ...memoryBinariesCache };
}

function readPacks(): PackManifest[] {
  if (idbLive && packsCache) return [...packsCache];
  // Pre-IDB (or no-IDB) reads stay fresh from localStorage so external
  // edits/corruption are picked up exactly as before v0.14.29.
  const seeded = seedPacksFromStorage();
  packsCache = seeded;
  memoryPacksCache = seeded;
  return [...seeded];
}

function readBinaries(): PackBinaries {
  if (idbLive && binariesCache) return { ...binariesCache };
  const seeded = seedBinariesFromStorage();
  binariesCache = seeded;
  memoryBinariesCache = seeded;
  return { ...seeded };
}

// ---------------------------------------------------------------------------
// IndexedDB layer (packs + binaries object stores). Feature-detected; any
// failure degrades to the localStorage fallback above.
// ---------------------------------------------------------------------------

const IDB_NAME = 'm2m-pack-store';
const IDB_VERSION = 1;
const IDB_PACKS_STORE = 'packs';
const IDB_BINARIES_STORE = 'binaries';

let idbOpenPromise: Promise<IDBDatabase | null> | null = null;

function idbSupported(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openPackDb(): Promise<IDBDatabase | null> {
  if (!idbOpenPromise) {
    idbOpenPromise = new Promise<IDBDatabase | null>((resolve) => {
      if (!idbSupported()) {
        resolve(null);
        return;
      }
      let request: IDBOpenDBRequest;
      try {
        request = indexedDB.open(IDB_NAME, IDB_VERSION);
      } catch {
        resolve(null);
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(IDB_PACKS_STORE)) db.createObjectStore(IDB_PACKS_STORE, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(IDB_BINARIES_STORE)) db.createObjectStore(IDB_BINARIES_STORE, { keyPath: 'packId' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    });
  }
  return idbOpenPromise;
}

function idbRequestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed.'));
  });
}

async function idbLoadAll(): Promise<{ packs: PackManifest[]; binaries: PackBinaries } | null> {
  const db = await openPackDb();
  if (!db) return null;
  const tx = db.transaction([IDB_PACKS_STORE, IDB_BINARIES_STORE], 'readonly');
  const [rawPacks, rawBinaries] = await Promise.all([
    idbRequestToPromise(tx.objectStore(IDB_PACKS_STORE).getAll()),
    idbRequestToPromise(tx.objectStore(IDB_BINARIES_STORE).getAll()),
  ]);
  const binaries: PackBinaries = {};
  for (const row of rawBinaries as Array<{ packId?: string; files?: Record<string, string> }>) {
    if (row && typeof row.packId === 'string' && row.files && typeof row.files === 'object') {
      binaries[row.packId] = row.files;
    }
  }
  return { packs: validatePacks(rawPacks), binaries };
}

async function idbStoreAll(packs: PackManifest[], binaries: PackBinaries): Promise<void> {
  const db = await openPackDb();
  if (!db) throw new Error('IndexedDB is unavailable in this browser.');
  const tx = db.transaction([IDB_PACKS_STORE, IDB_BINARIES_STORE], 'readwrite');
  const packStore = tx.objectStore(IDB_PACKS_STORE);
  const binariesStore = tx.objectStore(IDB_BINARIES_STORE);
  // Rewrite semantics: clear then put, so removals propagate.
  packStore.clear();
  binariesStore.clear();
  for (const pack of packs) packStore.put(pack);
  for (const [packId, files] of Object.entries(binaries)) binariesStore.put({ packId, files });
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed.'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted.'));
  });
}

function scheduleIdbSync(): void {
  if (!idbSupported()) return;
  const packs = packsCache ? [...packsCache] : seedPacksFromStorage();
  const binaries = binariesCache ? { ...binariesCache } : seedBinariesFromStorage();
  void idbStoreAll(packs, binaries).catch((error) => reportAsyncPersistenceFailure(error));
}

/**
 * Boot-time IndexedDB load/migration (fire-and-forget from module scope).
 * If IndexedDB already holds the library it becomes authoritative (and
 * listeners refresh); if it is empty but localStorage/memory hold packs
 * (pre-v0.14.29 install), they migrate up. A dirty sync cache (writes
 * landed during boot) always wins over the stored snapshot.
 */
async function initPackStoreFromIndexedDB(): Promise<void> {
  if (!idbSupported() || typeof window === 'undefined') return;
  try {
    const loaded = await idbLoadAll();
    if (!loaded) return;
    if (cacheDirty || (packsCache && packsCache.length > 0 && loaded.packs.length === 0)) {
      // Local writes raced boot, or this is a legacy localStorage library:
      // keep the sync cache authoritative and migrate it into IndexedDB.
      idbLive = true;
      if (!packsCache) packsCache = seedPacksFromStorage();
      if (!binariesCache) binariesCache = seedBinariesFromStorage();
      scheduleIdbSync();
      return;
    }
    const changed = JSON.stringify(loaded.packs) !== JSON.stringify(packsCache ?? [])
      || JSON.stringify(loaded.binaries) !== JSON.stringify(binariesCache ?? {});
    packsCache = loaded.packs;
    binariesCache = loaded.binaries;
    memoryPacksCache = loaded.packs;
    memoryBinariesCache = loaded.binaries;
    idbLive = true;
    packStoreRevision += 1;
    if (changed) notifyPacksChanged();
  } catch (error) {
    // IndexedDB blocked/unavailable: localStorage fallback stays in charge.
    reportAsyncPersistenceFailure(error);
  }
}

void initPackStoreFromIndexedDB();

function persistPacks(packs: PackManifest[]): void {
  const previous = packsCache;
  const previousRevision = packStoreRevision;
  packsCache = packs;
  memoryPacksCache = packs;
  cacheDirty = true;
  packStoreRevision += 1;
  const localOk = tryWriteJson(PACK_LIBRARY_STORAGE_KEY, packs);
  if (idbSupported()) {
    scheduleIdbSync();
    return;
  }
  if (!localOk) {
    // Roll back the in-memory mutation: a pack that was NOT durably saved
    // must not appear installed (the memory fallback would resurrect it).
    packsCache = previous;
    memoryPacksCache = previous ?? [];
    packStoreRevision = previousRevision;
    throw new PackStorePersistenceError(
      'Could not save the pack library: browser storage is full or unavailable (localStorage quota). Free space or remove an old pack/project, then try again — the install was NOT saved.',
    );
  }
}

function persistBinaries(binaries: PackBinaries): void {
  const previous = binariesCache;
  const previousRevision = packStoreRevision;
  binariesCache = binaries;
  memoryBinariesCache = binaries;
  cacheDirty = true;
  packStoreRevision += 1;
  const localOk = tryWriteJson(PACK_BINARIES_STORAGE_KEY, binaries);
  if (idbSupported()) {
    scheduleIdbSync();
    return;
  }
  if (!localOk) {
    binariesCache = previous;
    memoryBinariesCache = previous ?? {};
    packStoreRevision = previousRevision;
    throw new PackStorePersistenceError(
      'Could not save pack binary payloads: browser storage is full or unavailable (localStorage quota). The install was NOT saved — free space and try again.',
    );
  }
}

function notifyPacksChanged(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(PACKS_CHANGED_EVENT));
  } catch {
    /* non-DOM environments */
  }
}

/** All installed packs (user library; bundled flagship packs land in Phase 3). */
export function listInstalledPacks(): PackManifest[] {
  return readPacks();
}

export function getInstalledPack(packId: string): PackManifest | undefined {
  return readPacks().find((pack) => pack.id === packId);
}

/** Registry view for hydration (packId → manifest). */
export function getInstalledPackRegistry(): PackRegistry {
  return createPackRegistry(readPacks());
}

/** Binary payloads for one pack (relativePath → data URL), `{}` when none. */
export function getPackBinaries(packId: string): Record<string, string> {
  return readBinaries()[packId] ?? {};
}

export interface InstallPackOutcome {
  saved: PackManifest;
  mode: 'installed' | 'updated' | 'copied';
}

/**
 * Install a pack into the library.
 * - No existing pack with that id → `installed` (revision as authored).
 * - Existing + `mode: 'update'` → `mergePackUpdate` semantics (same id,
 *   revision strictly increases).
 * - Existing + `mode: 'copy'` → installed under a fresh slug id.
 * Zip binaries travel with the save (merged over any previous payloads
 * for update; stored under the new id for copy).
 * Throws `PackStorePersistenceError` when the write cannot be durably
 * saved (v0.14.29 — never a silent drop).
 */
export function installPack(
  manifest: PackManifest,
  options: { mode?: 'update' | 'copy'; binaries?: Record<string, string> } = {},
): InstallPackOutcome {
  const packs = readPacks();
  const existing = packs.find((pack) => pack.id === manifest.id);
  const binaries = readBinaries();

  const withManifestBinaries = (targetId: string, base: PackBinaries): PackBinaries => {
    if (!options.binaries || Object.keys(options.binaries).length === 0) return base;
    return { ...base, [targetId]: { ...(base[targetId] ?? {}), ...options.binaries } };
  };

  if (!existing) {
    persistPacks([...packs, manifest]);
    persistBinaries(withManifestBinaries(manifest.id, binaries));
    notifyPacksChanged();
    return { saved: manifest, mode: 'installed' };
  }

  if (options.mode === 'copy') {
    const copied = mergePackUpdate(existing, manifest, 'copy');
    // Avoid an id collision with a previously copied pack.
    let candidate = copied;
    let suffix = 2;
    while (packs.some((pack) => pack.id === candidate.id)) {
      candidate = mergePackUpdate(existing, manifest, 'copy', `${manifest.id}-copy-${suffix}`);
      suffix += 1;
    }
    persistPacks([...packs, candidate]);
    persistBinaries(options.binaries && Object.keys(options.binaries).length > 0
      ? { ...binaries, [candidate.id]: { ...options.binaries } }
      : binaries);
    notifyPacksChanged();
    return { saved: candidate, mode: 'copied' };
  }

  const updated = mergePackUpdate(existing, manifest, 'update');
  persistPacks(packs.map((pack) => (pack.id === existing.id ? updated : pack)));
  persistBinaries(withManifestBinaries(existing.id, binaries));
  notifyPacksChanged();
  return { saved: updated, mode: 'updated' };
}

export function removePack(packId: string): void {
  persistPacks(readPacks().filter((pack) => pack.id !== packId));
  const binaries = readBinaries();
  if (binaries[packId]) {
    const next = { ...binaries };
    delete next[packId];
    persistBinaries(next);
  }
  notifyPacksChanged();
}

/**
 * React view of the installed-pack registry: re-reads storage whenever the
 * library changes (install/update/remove from Marketplace or the banner).
 */
export function useInstalledPackRegistry(): PackRegistry {
  const [registry, setRegistry] = useState<PackRegistry>(() => getInstalledPackRegistry());
  useEffect(() => {
    const refresh = () => setRegistry(getInstalledPackRegistry());
    refresh();
    if (typeof window === 'undefined') return;
    window.addEventListener(PACKS_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(PACKS_CHANGED_EVENT, refresh);
  }, []);
  return registry;
}

/** Test/SSR helper: clear both stores (memory caches always; storage best-effort). */
export function clearPackStoreForTests(): void {
  memoryPacksCache = [];
  memoryBinariesCache = {};
  packsCache = [];
  binariesCache = {};
  cacheDirty = false;
  packStoreRevision += 1;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(PACK_LIBRARY_STORAGE_KEY);
      window.localStorage.removeItem(PACK_BINARIES_STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }
  if (idbSupported()) {
    void idbStoreAll([], {}).catch(() => undefined);
  }
  notifyPacksChanged();
}
