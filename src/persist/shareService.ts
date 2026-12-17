import { motionDocSchema, normalizeMotionDoc, type MotionDoc } from '../types/motionDoc';
import { migrateLegacyVectorMacros } from '../export/legacyVectorMacros';

const SHARE_API_STORAGE_KEY = 'm2m_share_api_url';

export function getShareApiUrl(): string {
  const envUrl = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_SHARE_API_URL;
  if (envUrl && /^https?:\/\//i.test(envUrl.trim())) {
    return envUrl.trim().replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined') {
    try {
      const local = window.localStorage.getItem(SHARE_API_STORAGE_KEY);
      if (local && /^https?:\/\//i.test(local.trim())) {
        return local.trim().replace(/\/+$/, '');
      }
    } catch {
      // Ignore storage access errors
    }
  }
  return '';
}

export function setShareApiUrl(url: string): void {
  if (typeof window === 'undefined') return;
  try {
    const clean = url.trim().replace(/\/+$/, '');
    if (clean) window.localStorage.setItem(SHARE_API_STORAGE_KEY, clean);
    else window.localStorage.removeItem(SHARE_API_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

function bytesToBase64Url(bytes: Uint8Array): string {
  const chunks: string[] = [];
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + step)));
  }
  return btoa(chunks.join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(token: string): Uint8Array {
  const padded = token.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((token.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export async function encodeCompressedShareToken(doc: MotionDoc): Promise<string> {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(doc));
  if (typeof CompressionStream === 'undefined' || typeof Blob.prototype.stream !== 'function') {
    return `b:${bytesToBase64Url(jsonBytes)}`;
  }
  const stream = new Blob([jsonBytes as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const buf = await new Response(stream).arrayBuffer();
  return `z:${bytesToBase64Url(new Uint8Array(buf))}`;
}

export async function decodeCompressedShareToken(token: string): Promise<MotionDoc | null> {
  try {
    if (token.startsWith('z:') && typeof DecompressionStream !== 'undefined' && typeof Blob.prototype.stream === 'function') {
      const compressed = base64UrlToBytes(token.slice(2));
      const stream = new Blob([compressed as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      const json = await new Response(stream).text();
      return normalizeMotionDoc(motionDocSchema.parse(migrateLegacyVectorMacros(JSON.parse(json))));
    }
    const raw = token.startsWith('b:') ? token.slice(2) : token;
    const json = new TextDecoder().decode(base64UrlToBytes(raw));
    return normalizeMotionDoc(motionDocSchema.parse(migrateLegacyVectorMacros(JSON.parse(json))));
  } catch {
    return null;
  }
}

export interface ShareLinkResult {
  url: string;
  // Phase C: 'compressed-hash' minting is retired - only template + worker short links exist.
  mode: 'template' | 'cloudflare-short';
  cached?: boolean;
}

/** Thrown when no short link can be minted (worker unconfigured/unreachable). Callers MUST surface this as a toast - never fall back to mega-URLs. */
export class ShareUnavailableError extends Error {
  constructor(message = "Can't generate a share link right now. Try again later.") {
    super(message);
    this.name = 'ShareUnavailableError';
  }
}

const SHARE_CACHE_KEY = 'm2m_share_cache_v1';
const SHARE_CACHE_MAX_AGE_MS = 85 * 24 * 60 * 60 * 1000;

function hashDocQuick(doc: MotionDoc): string {
  const json = JSON.stringify(doc);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < json.length; i++) {
    h ^= json.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return `${h.toString(36)}-${json.length}`;
}

interface CachedShareEntry {
  docHash: string;
  url: string;
  api: string;
  createdAt: number;
}

function readShareCache(): Record<string, CachedShareEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(SHARE_CACHE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, CachedShareEntry>) : {};
  } catch {
    return {};
  }
}

function writeShareCacheEntry(key: string, entry: CachedShareEntry): void {
  if (typeof window === 'undefined') return;
  try {
    const cache = readShareCache();
    cache[key] = entry;
    window.localStorage.setItem(SHARE_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore storage quota errors
  }
}

export async function createShareLink(
  doc: MotionDoc,
  opts: { templateId?: string; projectId?: string; origin?: string } = {},
): Promise<ShareLinkResult> {
  const origin = opts.origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  if (opts.templateId) {
    return { url: `${origin}/watch/${encodeURIComponent(opts.templateId)}`, mode: 'template' };
  }
  const api = getShareApiUrl();
  const docHash = hashDocQuick(doc);
  const cacheKey = opts.projectId ? `proj:${opts.projectId}` : `hash:${docHash}`;
  if (api) {
    const cached = readShareCache()[cacheKey];
    if (
      cached &&
      cached.docHash === docHash &&
      cached.api === api &&
      Date.now() - cached.createdAt < SHARE_CACHE_MAX_AGE_MS
    ) {
      return { url: cached.url, mode: 'cloudflare-short', cached: true };
    }
    try {
      const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ac ? window.setTimeout(() => ac.abort(), 6000) : null;
      const res = await fetch(`${api}/share`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(doc),
        signal: ac?.signal,
      }).finally(() => {
        if (timer !== null) window.clearTimeout(timer);
      });
      if (res.ok) {
        const data = (await res.json()) as { id?: string };
        if (data?.id) {
          const url = `${origin}/watch/s-${encodeURIComponent(data.id)}`;
          writeShareCacheEntry(cacheKey, { docHash, url, api, createdAt: Date.now() });
          return { url, mode: 'cloudflare-short' };
        }
      }
    } catch {
      // Phase C: worker unreachable - fail loudly below, never mint a mega-URL.
    }
    throw new ShareUnavailableError();
  }
  // Phase C: no share worker configured - fail loudly, never mint a mega-URL.
  // (decodeCompressedShareToken stays so already-shared #z= links keep opening.)
  throw new ShareUnavailableError();
}

export async function fetchSharedDocByShortId(shortId: string): Promise<MotionDoc | null> {
  const api = getShareApiUrl();
  if (!api || !shortId) return null;
  try {
    const res = await fetch(`${api}/share/${encodeURIComponent(shortId)}`);
    if (!res.ok) return null;
    const raw = await res.json();
    return normalizeMotionDoc(motionDocSchema.parse(migrateLegacyVectorMacros(raw)));
  } catch {
    return null;
  }
}
