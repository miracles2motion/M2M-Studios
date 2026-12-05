import { motionDocSchema, normalizeMotionDoc, type MotionDoc } from '../types/motionDoc';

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
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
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
      return normalizeMotionDoc(motionDocSchema.parse(JSON.parse(json)));
    }
    const raw = token.startsWith('b:') ? token.slice(2) : token;
    const json = new TextDecoder().decode(base64UrlToBytes(raw));
    return normalizeMotionDoc(motionDocSchema.parse(JSON.parse(json)));
  } catch {
    return null;
  }
}

export interface ShareLinkResult {
  url: string;
  mode: 'template' | 'cloudflare-short' | 'compressed-hash';
}

export async function createShareLink(
  doc: MotionDoc,
  opts: { templateId?: string; origin?: string } = {},
): Promise<ShareLinkResult> {
  const origin = opts.origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  if (opts.templateId) {
    return { url: `${origin}/watch/${encodeURIComponent(opts.templateId)}`, mode: 'template' };
  }
  const api = getShareApiUrl();
  if (api) {
    try {
      const res = await fetch(`${api}/share`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(doc),
      });
      if (res.ok) {
        const data = (await res.json()) as { id?: string };
        if (data?.id) {
          return { url: `${origin}/watch/s-${encodeURIComponent(data.id)}`, mode: 'cloudflare-short' };
        }
      }
    } catch {
      // Fall back to client-side compressed hash URL
    }
  }
  const token = await encodeCompressedShareToken(doc);
  return { url: `${origin}/watch/shared#z=${encodeURIComponent(token)}`, mode: 'compressed-hash' };
}

export async function fetchSharedDocByShortId(shortId: string): Promise<MotionDoc | null> {
  const api = getShareApiUrl();
  if (!api || !shortId) return null;
  try {
    const res = await fetch(`${api}/share/${encodeURIComponent(shortId)}`);
    if (!res.ok) return null;
    const raw = await res.json();
    return normalizeMotionDoc(motionDocSchema.parse(raw));
  } catch {
    return null;
  }
}
