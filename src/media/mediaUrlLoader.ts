import { getShareApiUrl } from '../persist/shareService';
import type { MediaKind } from '../types/motionDoc';

export function inferMediaKindFromUrl(url: string): Exclude<MediaKind, 'placeholder'> {
  const clean = url.trim().toLowerCase();
  if (clean.startsWith('data:video/') || /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(clean)) {
    return 'video';
  }
  if (clean.startsWith('data:image/gif') || /\.gif(\?|#|$)/i.test(clean)) {
    return 'gif';
  }
  return 'image';
}

export function isValidMediaUrl(url: string): boolean {
  const clean = url.trim();
  if (!clean) return false;
  return /^(https?:\/\/|data:(image|video)\/|blob:|\/)/i.test(clean);
}

export function resolveProxyMediaUrl(url: string): string | null {
  if (!/^https?:\/\//i.test(url.trim())) return null;
  const api = getShareApiUrl();
  if (!api) return null;
  return `${api}/proxy?url=${encodeURIComponent(url.trim())}`;
}

export interface LoadedImageResult {
  img: HTMLImageElement;
  corsSafe: boolean;
}

function tryLoadImage(src: string, useCrossOrigin: boolean, timeoutMs = 5000): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (res: HTMLImageElement | null) => {
      if (!settled) {
        settled = true;
        resolve(res);
      }
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    const img = new Image();
    if (useCrossOrigin) img.crossOrigin = 'anonymous';
    img.onload = () => {
      clearTimeout(timer);
      finish(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      finish(null);
    };
    img.src = src;
  });
}

/**
 * Loads an image URL with `crossOrigin = 'anonymous'` for Canvas2D export safety,
 * automatically falling back to the configured Cloudflare Worker `/proxy?url=...`
 * if direct CORS fails.
 */
export async function loadExportSafeImage(url: string): Promise<HTMLImageElement | null> {
  const isJsdomEnv = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');
  if (typeof Image === 'undefined' || isJsdomEnv || !url) return null;

  const direct = await tryLoadImage(url, true);
  if (direct) return direct;

  const proxied = resolveProxyMediaUrl(url);
  if (proxied) {
    const viaProxy = await tryLoadImage(proxied, true);
    if (viaProxy) return viaProxy;
  }
  return null;
}

/** Checks whether an external URL loads cleanly with CORS for MP4 export. */
export async function probeMediaUrlCors(url: string): Promise<'ok' | 'cors-blocked' | 'error'> {
  if (typeof Image === 'undefined') return 'ok';
  if (/^(data:|blob:|\/)/i.test(url.trim())) return 'ok';
  const kind = inferMediaKindFromUrl(url);
  if (kind === 'video') return 'ok';
  const corsImg = await loadExportSafeImage(url);
  if (corsImg) return 'ok';
  const plainImg = await tryLoadImage(url, false);
  return plainImg ? 'cors-blocked' : 'error';
}

export async function loadExportSafeVideo(url: string): Promise<HTMLVideoElement | null> {
  const isJsdomEnv = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');
  if (typeof document === 'undefined' || isJsdomEnv || !url) return null;

  const tryLoad = (src: string) =>
    new Promise<HTMLVideoElement | null>((resolve) => {
      let settled = false;
      const finish = (v: HTMLVideoElement | null) => {
        if (!settled) {
          settled = true;
          resolve(v);
        }
      };
      const timer = setTimeout(() => finish(null), 6000);
      const video = document.createElement('video');
      video.crossOrigin = 'anonymous';
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.onloadeddata = () => {
        clearTimeout(timer);
        finish(video);
      };
      video.onerror = () => {
        clearTimeout(timer);
        finish(null);
      };
      video.src = src;
    });

  const direct = await tryLoad(url);
  if (direct) return direct;
  const proxied = resolveProxyMediaUrl(url);
  if (proxied) return tryLoad(proxied);
  return null;
}
