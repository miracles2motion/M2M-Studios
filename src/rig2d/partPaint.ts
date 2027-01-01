import type { Rig2dPart, Rig2dVectorPartLayer } from '../types/motionDoc';
import { expandStrokeProfilePath } from '../vector/strokeProfileExpand';
import { applyBrushToPixels } from '../vector/vectorBrushPass';

/**
 * v0.16.1 (Living 2.5D Phase 2): rig2d part texture painters. Each part is
 * baked to a premultiplied-alpha canvas covering its bounds rect in rig
 * viewBox space (path data is authored in viewBox coordinates). Canvas2D
 * is the reference path used by Stage, export and CLI alike — identical
 * pixels everywhere by construction. SVG marker defs are not embedded in
 * the canvas bake; tapered/profile strokes reuse the Phase-1 shared
 * expansion so profiles render identically in both surfaces.
 */

let sharedCtx: CanvasRenderingContext2D | null = null;
function probeCtx(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!sharedCtx) {
    try {
      sharedCtx = document.createElement('canvas').getContext('2d');
    } catch {
      return null;
    }
  }
  return sharedCtx;
}

function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

// v0.16.07: identity cache. The hash stringifies the part's full vector
// layers — called per part per frame on Stage (texture fetch + WebGL
// upload key), that dominated paint spans on mobile. Doc edits replace
// part objects immutably, so object identity is a sound cache key; a
// fresh object always recomputes from content.
const partHashCache = new WeakMap<Rig2dPart, string>();

export function rig2dPartContentHash(part: Rig2dPart): string {
  const hit = partHashCache.get(part);
  if (hit) return hit;
  const hash = fnv1a(JSON.stringify({
    v: part.vectorLayers ?? null,
    img: part.imageUrl ?? null,
    b: part.bounds,
    ts: part.textureSizePx,
  }));
  partHashCache.set(part, hash);
  return hash;
}

const textureCache = new Map<string, HTMLCanvasElement>();
const MAX_TEXTURES = 64;

function cacheGet(key: string): HTMLCanvasElement | null {
  const hit = textureCache.get(key);
  if (hit) {
    textureCache.delete(key);
    textureCache.set(key, hit);
  }
  return hit ?? null;
}
function cacheSet(key: string, canvas: HTMLCanvasElement): void {
  textureCache.set(key, canvas);
  while (textureCache.size > MAX_TEXTURES) {
    const oldest = textureCache.keys().next().value as string | undefined;
    if (!oldest) break;
    textureCache.delete(oldest);
  }
}

function paintVectorLayer(
  ctx: CanvasRenderingContext2D,
  layer: Rig2dVectorPartLayer,
  bounds: readonly [number, number, number, number],
  canvasW: number,
  canvasH: number,
): void {
  const [bx, by, bw, bh] = bounds;
  const sx = canvasW / Math.max(1e-9, bw);
  const sy = canvasH / Math.max(1e-9, bh);
  ctx.save();
  ctx.scale(sx, sy);
  ctx.translate(-bx, -by);
  try {
    const path = new Path2D(layer.pathData);
    const fill = layer.fill;
    if (fill.kind !== 'none' && fill.color !== 'none') {
      ctx.fillStyle = fill.kind === 'solid' ? fill.color : '#FFFFFF';
      ctx.globalAlpha = layer.opacity;
      ctx.fill(path, layer.fillRule);
    }
    if (layer.stroke && layer.strokeWidth > 0 && layer.stroke.kind !== 'none' && layer.stroke.color !== 'none') {
      let strokePath: Path2D = path;
      if (layer.strokeProfile && layer.strokeProfile.kind !== 'uniform') {
        const expanded = expandStrokeProfilePath(
          layer.pathData,
          layer.strokeWidth,
          layer.strokeProfile,
          0,
          1,
        );
        if (expanded) strokePath = new Path2D(expanded);
      }
      ctx.strokeStyle = layer.stroke.color;
      ctx.lineWidth = layer.strokeWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalAlpha = layer.opacity;
      ctx.stroke(strokePath);
    }
  } finally {
    ctx.restore();
  }
}

/**
 * Bake (or fetch from the LRU cache) the part's premultiplied texture.
 * Returns null in headless environments without a Canvas2D implementation.
 */
export type Rig2dImageResolver = (url: string) => HTMLCanvasElement | HTMLImageElement | null;

export function getRig2dPartTexture(part: Rig2dPart, resolveImage?: Rig2dImageResolver): HTMLCanvasElement | null {
  const ctx0 = probeCtx();
  if (!ctx0) return null;
  const key = `${part.id}@${rig2dPartContentHash(part)}`;
  const hit = cacheGet(key);
  if (hit) return hit;

  const [, , bw, bh] = part.bounds;
  const size = Math.max(64, Math.min(2048, part.textureSizePx || 512));
  const scale = Math.min(size / Math.max(1e-9, bw), size / Math.max(1e-9, bh));
  const canvasW = Math.max(1, Math.round(bw * scale));
  const canvasH = Math.max(1, Math.round(bh * scale));
  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const layers = part.vectorLayers ?? [];
  for (const layer of layers) paintVectorLayer(ctx, layer, part.bounds, canvasW, canvasH);
  if (part.sourceKind === 'imageUrl' && part.imageUrl && resolveImage) {
    const img = resolveImage(part.imageUrl);
    if (img) {
      ctx.save();
      ctx.drawImage(img, 0, 0, canvasW, canvasH);
      ctx.restore();
    }
  }

  const needsBrush = layers.some((l) => l.brush && l.brush.kind !== 'cleanInk');
  const needsBlur = layers.some((l) => l.blurPx > 0);
  if (needsBrush || needsBlur) {
    let img;
    try {
      img = ctx.getImageData(0, 0, canvasW, canvasH);
    } catch {
      img = null;
    }
    if (img) {
      for (const layer of layers) {
        if (layer.brush && layer.brush.kind !== 'cleanInk') {
          const seedHash = Array.from(`${part.id}:${layer.pathData.length}`).reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) | 0, 7);
          applyBrushToPixels(img.data, canvasW, canvasH, layer.brush, seedHash);
        }
        if (layer.blurPx > 0) {
          ctx.putImageData(img, 0, 0);
          img = ctx.getImageData(0, 0, canvasW, canvasH);
        }
      }
      ctx.putImageData(img, 0, 0);
    }
  }
  cacheSet(key, canvas);
  return canvas;
}

/** Test/maintenance helpers. */
export function clearRig2dPartTextureCache(): void {
  textureCache.clear();
}
export function rig2dPartTextureCacheSize(): number {
  return textureCache.size;
}
