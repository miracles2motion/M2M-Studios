/**
 * v0.14.0 (Gate G2 / spec §1.2): content-addressed asset blob split.
 *
 * Save-side: every heavy `data:` string (≥ 1024 chars) in a project record is
 * replaced by an `asset://<sha256-of-the-full-data-url>` ref, and the bytes go
 * into a dedicated `assets` IndexedDB store keyed by that hash — so identical
 * uploads across projects are stored once.
 *
 * Load-side: refs are swapped back for their blobs before a record reaches the
 * store/UI. Pure walk/replace helpers live here; store I/O lives in
 * persist/db.ts (single DB ownership).
 */

export const ASSET_REF_PREFIX = 'asset://';
/** Refs only for payloads that actually cost something (spec §1.2: "all base64
 *  blobs"); small data URLs (icons, badges) stay inline so the record remains
 *  readable and cheap to hash. */
export const ASSET_REF_MIN_CHARS = 1024;

export function isAssetRef(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(ASSET_REF_PREFIX);
}

function isExtractableDataUrl(value: unknown): value is string {
  return typeof value === 'string' && value.length >= ASSET_REF_MIN_CHARS && value.startsWith('data:');
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Collect every string in a JSON-ish tree matching `pred` (iterative, depth-safe). */
export function collectMatchingStrings(value: unknown, pred: (s: string) => boolean): Set<string> {
  const out = new Set<string>();
  const stack: unknown[] = [value];
  let guard = 0;
  while (stack.length > 0) {
    if (++guard > 500_000) break; // records are JSON trees; hard stop against cycles
    const cur = stack.pop();
    if (typeof cur === 'string') {
      if (pred(cur)) out.add(cur);
    } else if (Array.isArray(cur)) {
      for (const item of cur) stack.push(item);
    } else if (isPlainObject(cur)) {
      for (const item of Object.values(cur)) stack.push(item);
    }
  }
  return out;
}

/**
 * Immutable path-copy replace. Returns the SAME reference when nothing
 * changes, so hydration no-ops stay free (spec: zero-cost fast path).
 */
export function replaceMatchingStrings<T>(value: T, repl: (s: string) => string | undefined): T {
  if (typeof value === 'string') {
    const replaced = repl(value);
    return (replaced === undefined ? value : replaced) as unknown as T;
  }
  if (Array.isArray(value)) {
    let changed = false;
    const next = value.map((item) => {
      const replaced = replaceMatchingStrings(item, repl);
      if (replaced !== item) changed = true;
      return replaced;
    });
    return (changed ? next : value) as T;
  }
  if (isPlainObject(value)) {
    let changed = false;
    const next: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      const replaced = replaceMatchingStrings(item, repl);
      if (replaced !== item) changed = true;
      next[key] = replaced;
    }
    return (changed ? next : value) as T;
  }
  return value;
}

const hashCache = new Map<string, string>();
const HASH_CACHE_MAX = 32;

/** SHA-256 (hex) of the exact stored string, memoised for the hot save path. */
export async function sha256HexCached(text: string): Promise<string> {
  const hit = hashCache.get(text);
  if (hit !== undefined) return hit;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  if (hashCache.size >= HASH_CACHE_MAX) hashCache.clear();
  hashCache.set(text, hex);
  return hex;
}

/** Save-side extraction: heavy data URLs → `asset://<hash>` refs + blob map. */
export async function extractAssetRefs<T>(
  value: T
): Promise<{ value: T; blobs: Map<string, string> }> {
  const found = collectMatchingStrings(value, isExtractableDataUrl);
  if (found.size === 0) return { value, blobs: new Map() };
  const refByData = new Map<string, string>();
  const blobs = new Map<string, string>();
  for (const data of found) {
    const hash = await sha256HexCached(data);
    refByData.set(data, ASSET_REF_PREFIX + hash);
    blobs.set(hash, data);
  }
  return { value: replaceMatchingStrings(value, (s) => refByData.get(s)), blobs };
}

/**
 * Load-side sync replace given a `hash → dataUrl` map (read performed by the
 * caller against the LIVE record so concurrent edits survive the async read).
 * Unknown/missing refs are left as-is (they re-replace once their blob lands).
 */
export function replaceAssetRefs<T>(value: T, dataByHash: Map<string, string>): T {
  if (dataByHash.size === 0) return value;
  return replaceMatchingStrings(value, (s) =>
    isAssetRef(s) ? dataByHash.get(s.slice(ASSET_REF_PREFIX.length)) : undefined
  );
}
