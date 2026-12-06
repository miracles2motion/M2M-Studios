import { inferMediaKindFromUrl } from './mediaUrlLoader';
import type { MediaKind } from '../types/motionDoc';

export interface LoadedMediaFile {
  url: string;
  kind: Exclude<MediaKind, 'placeholder'>;
  name: string;
  isObjectUrl: boolean;
}

const IMAGE_MAX_BYTES = 1_500_000;
const VIDEO_DATA_URL_MAX_BYTES = 8_000_000;
const MAX_IMAGE_DIM = 1920;

export function inferMediaKindFromFile(file: File): Exclude<MediaKind, 'placeholder'> {
  const mime = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  if (mime.startsWith('video/') || /\.(mp4|webm|mov|m4v|3gp|mkv)$/.test(name)) {
    return 'video';
  }
  if (mime === 'image/gif' || /\.gif$/.test(name)) {
    return 'gif';
  }
  return 'image';
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.length > 0) {
        resolve(reader.result);
      } else {
        reject(new Error('File produced empty data.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read file from device storage.'));
    reader.readAsDataURL(file);
  });
}

async function compressImageIfNeeded(file: File, rawDataUrl: string): Promise<string> {
  if (file.size <= IMAGE_MAX_BYTES || file.type === 'image/gif' || file.type === 'image/svg+xml') {
    return rawDataUrl;
  }
  if (typeof Image === 'undefined' || typeof document === 'undefined') {
    return rawDataUrl;
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (!w || !h) {
        resolve(rawDataUrl);
        return;
      }
      const scale = Math.min(1, MAX_IMAGE_DIM / Math.max(w, h));
      const outW = Math.max(1, Math.round(w * scale));
      const outH = Math.max(1, Math.round(h * scale));
      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(rawDataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, outW, outH);
      const outMime = file.type === 'image/png' || file.type === 'image/webp' ? 'image/png' : 'image/jpeg';
      try {
        const compressed = canvas.toDataURL(outMime, 0.88);
        resolve(compressed.length < rawDataUrl.length ? compressed : rawDataUrl);
      } catch {
        resolve(rawDataUrl);
      }
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
}

/**
 * Loads an uploaded image/GIF/video File safely on both desktop and mobile browsers.
 * Compresses oversized mobile camera photos so they persist cleanly, and falls back to
 * a session `blob:` URL for large videos or when FileReader fails.
 */
export async function loadMediaFileForStudio(file: File): Promise<LoadedMediaFile> {
  const kind = inferMediaKindFromFile(file);
  if (kind === 'video' && file.size > VIDEO_DATA_URL_MAX_BYTES && typeof URL !== 'undefined' && URL.createObjectURL) {
    return {
      url: URL.createObjectURL(file),
      kind: 'video',
      name: file.name || 'Uploaded Video',
      isObjectUrl: true,
    };
  }
  try {
    const rawDataUrl = await readFileAsDataUrl(file);
    const finalUrl = kind === 'image' ? await compressImageIfNeeded(file, rawDataUrl) : rawDataUrl;
    const detected = inferMediaKindFromUrl(finalUrl);
    return {
      url: finalUrl,
      kind: detected === 'image' ? kind : detected,
      name: file.name || 'Uploaded Media',
      isObjectUrl: false,
    };
  } catch (err) {
    if (typeof URL !== 'undefined' && URL.createObjectURL) {
      return {
        url: URL.createObjectURL(file),
        kind,
        name: file.name || 'Uploaded Media',
        isObjectUrl: true,
      };
    }
    throw err instanceof Error ? err : new Error('Failed to load media file.');
  }
}
