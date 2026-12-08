export interface VisionNormalizeOptions {
  maxEdgePx?: number;
  quality?: number;
}

export interface VisionNormalizeResult {
  dataUrl: string;
  width?: number;
  height?: number;
  wasResized: boolean;
  estimatedBytes: number;
}

const DEFAULT_MAX_EDGE_PX = 1568;
const DEFAULT_QUALITY = 0.82;
const LARGE_PNG_BYTES_THRESHOLD = 600 * 1024;
const IMAGE_LOAD_TIMEOUT_MS = 4000;

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return dataUrl.length;
  const payload = dataUrl.slice(commaIdx + 1);
  if (/;base64$/i.test(dataUrl.slice(0, commaIdx))) {
    const padding = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0;
    return Math.max(0, Math.floor((payload.length * 3) / 4) - padding);
  }
  return payload.length;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    let settled = false;
    const finish = (img: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(img);
    };
    const timer = setTimeout(() => finish(null), IMAGE_LOAD_TIMEOUT_MS);
    const img = new Image();
    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    img.src = src;
  });
}

/**
 * Downscales oversized images or large PNGs (>600 KB) to WebP/JPEG in browser
 * environments to prevent HTTP 413 failures and save Vision token budgets.
 * Safely returns the original `dataUrl` without throwing in headless/jsdom
 * environments or for non-image URLs.
 */
export async function normalizeVisionImageDataUrl(
  dataUrl: string,
  opts?: VisionNormalizeOptions
): Promise<VisionNormalizeResult> {
  const estimatedBytes = estimateDataUrlBytes(dataUrl);
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,/i.exec(dataUrl);
  if (!match) {
    return { dataUrl, wasResized: false, estimatedBytes };
  }

  const mimeType = match[1].toLowerCase();
  const maxEdgePx = Math.max(64, opts?.maxEdgePx ?? DEFAULT_MAX_EDGE_PX);
  const quality = Math.min(1, Math.max(0.1, opts?.quality ?? DEFAULT_QUALITY));

  // Verify canvas + 2D context are available before attempting Image decoding
  if (
    typeof document === 'undefined' ||
    typeof document.createElement !== 'function' ||
    typeof Image === 'undefined'
  ) {
    return { dataUrl, wasResized: false, estimatedBytes };
  }

  let canvas: HTMLCanvasElement;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    canvas = document.createElement('canvas');
    ctx = canvas.getContext?.('2d') ?? null;
  } catch {
    return { dataUrl, wasResized: false, estimatedBytes };
  }

  if (!ctx) {
    return { dataUrl, wasResized: false, estimatedBytes };
  }

  const img = await loadImage(dataUrl);
  if (!img || !img.naturalWidth || !img.naturalHeight) {
    return { dataUrl, wasResized: false, estimatedBytes };
  }

  const width = img.naturalWidth;
  const height = img.naturalHeight;
  const longestEdge = Math.max(width, height);
  const isLargePng = mimeType === 'image/png' && estimatedBytes > LARGE_PNG_BYTES_THRESHOLD;

  if (longestEdge <= maxEdgePx && !isLargePng) {
    return { dataUrl, width, height, wasResized: false, estimatedBytes };
  }

  const scale = longestEdge > maxEdgePx ? maxEdgePx / longestEdge : 1;
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));

  try {
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    let encoded = canvas.toDataURL('image/webp', quality);
    if (!encoded.startsWith('data:image/webp')) {
      encoded = canvas.toDataURL('image/jpeg', quality);
    }

    const encodedBytes = estimateDataUrlBytes(encoded);
    // If re-encoding without resizing somehow inflated the payload, keep original
    if (scale === 1 && encodedBytes >= estimatedBytes) {
      return { dataUrl, width, height, wasResized: false, estimatedBytes };
    }

    return {
      dataUrl: encoded,
      width: targetWidth,
      height: targetHeight,
      wasResized: true,
      estimatedBytes: encodedBytes,
    };
  } catch {
    return { dataUrl, width, height, wasResized: false, estimatedBytes };
  }
}
