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
 */
import { useEffect, useState } from 'react';
import { packManifestSchema, type PackManifest } from '../types/packSchema';
import { createPackRegistry, type PackRegistry } from './hydrateAssetRef';
import { mergePackUpdate } from './packMarkdownIO';

const PACK_LIBRARY_STORAGE_KEY = 'm2m_pack_library_v1';
const PACK_BINARIES_STORAGE_KEY = 'm2m_pack_binaries_v1';

export const PACKS_CHANGED_EVENT = 'm2m:packs-changed';

// In-memory fallbacks when localStorage is unavailable (SSR/tests/quota).
let memoryPacksCache: PackManifest[] = [];
let memoryBinariesCache: Record<string, Record<string, string>> = {};

type PackBinaries = Record<string, Record<string, string>>;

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

function writeJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors in restricted environments (memory cache holds).
  }
}

function readPacks(): PackManifest[] {
  if (typeof window === 'undefined') return [...memoryPacksCache];
  const parsed = readJson<unknown>(PACK_LIBRARY_STORAGE_KEY, () => memoryPacksCache);
  if (!Array.isArray(parsed)) return [...memoryPacksCache];
  // Validate on load: a corrupt/foreign entry never poisons hydration.
  const valid: PackManifest[] = [];
  for (const entry of parsed) {
    const result = packManifestSchema.safeParse(entry);
    if (result.success) valid.push(result.data);
  }
  return valid;
}

function readBinaries(): PackBinaries {
  if (typeof window === 'undefined') return { ...memoryBinariesCache };
  const parsed = readJson<unknown>(PACK_BINARIES_STORAGE_KEY, () => memoryBinariesCache);
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as PackBinaries) : { ...memoryBinariesCache };
}

function persistPacks(packs: PackManifest[]): void {
  memoryPacksCache = packs;
  writeJson(PACK_LIBRARY_STORAGE_KEY, packs);
}

function persistBinaries(binaries: PackBinaries): void {
  memoryBinariesCache = binaries;
  writeJson(PACK_BINARIES_STORAGE_KEY, binaries);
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
 */
export function installPack(
  manifest: PackManifest,
  options: { mode?: 'update' | 'copy'; binaries?: Record<string, string> } = {},
): InstallPackOutcome {
  const packs = readPacks();
  const existing = packs.find((pack) => pack.id === manifest.id);
  const binaries = readBinaries();

  if (!existing) {
    persistPacks([...packs, manifest]);
    if (options.binaries && Object.keys(options.binaries).length > 0) {
      binaries[manifest.id] = { ...(binaries[manifest.id] ?? {}), ...options.binaries };
      persistBinaries(binaries);
    }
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
    if (options.binaries && Object.keys(options.binaries).length > 0) {
      binaries[candidate.id] = { ...options.binaries };
      persistBinaries(binaries);
    }
    notifyPacksChanged();
    return { saved: candidate, mode: 'copied' };
  }

  const updated = mergePackUpdate(existing, manifest, 'update');
  persistPacks(packs.map((pack) => (pack.id === existing.id ? updated : pack)));
  if (options.binaries && Object.keys(options.binaries).length > 0) {
    binaries[existing.id] = { ...(binaries[existing.id] ?? {}), ...options.binaries };
    persistBinaries(binaries);
  }
  notifyPacksChanged();
  return { saved: updated, mode: 'updated' };
}

export function removePack(packId: string): void {
  persistPacks(readPacks().filter((pack) => pack.id !== packId));
  const binaries = readBinaries();
  if (binaries[packId]) {
    delete binaries[packId];
    persistBinaries(binaries);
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
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(PACK_LIBRARY_STORAGE_KEY);
      window.localStorage.removeItem(PACK_BINARIES_STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }
  notifyPacksChanged();
}
