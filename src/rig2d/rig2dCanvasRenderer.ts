import type { Rig2dPart } from '../types/motionDoc';
import type { StageLayer } from '../types/motionDoc';
import { evaluateRig2dState, type Rig2dEvalOptions, type Rig2dPartFrame } from './rig2dEval';
import { getRig2dPartTexture } from './partPaint';

/**
 * v0.16.1 (Living 2.5D Phase 2): reference Canvas2D rig2d renderer.
 * Each part is painted onto its own destination-resolution offscreen
 * (deformed triangle mesh clipped from the part texture), clip masks are
 * intersection-composited onto that offscreen (inverted when
 * invertClipMask), then the offscreen composites onto the stage image at
 * the part opacity with its blend mode. Canvas2D IS the export path, so
 * Stage/export/CLI agree by construction; the WebGL renderer mirrors this
 * algorithm for interactive playback when a pooled context is available.
 */

const BLEND_OPS: Record<string, GlobalCompositeOperation> = {
  normal: 'source-over',
  multiply: 'multiply',
  screen: 'screen',
  overlay: 'overlay',
  add: 'lighter',
};

type ViewTransform = { sx: number; sy: number };

/** Paint one deformed part mesh (texture clipped by its triangles). */
function paintDeformedPart(
  ctx: CanvasRenderingContext2D,
  frame: Rig2dPartFrame,
  texture: HTMLCanvasElement,
  view: ViewTransform,
): void {
  const { deformed, mesh, part } = frame;
  const { indices } = mesh;
  ctx.save();
  ctx.beginPath();
  const triCount = indices.length / 3;
  for (let t = 0; t < triCount; t++) {
    const i0 = indices[t * 3];
    const i1 = indices[t * 3 + 1];
    const i2 = indices[t * 3 + 2];
    ctx.moveTo(deformed[i0 * 2] * view.sx, deformed[i0 * 2 + 1] * view.sy);
    ctx.lineTo(deformed[i1 * 2] * view.sx, deformed[i1 * 2 + 1] * view.sy);
    ctx.lineTo(deformed[i2 * 2] * view.sx, deformed[i2 * 2 + 1] * view.sy);
    ctx.closePath();
  }
  ctx.clip();
  const [bx, by, bw, bh] = part.bounds;
  ctx.drawImage(texture, bx * view.sx, by * view.sy, bw * view.sx, bh * view.sy);
  ctx.restore();
}

/** White silhouette of a part texture (alpha preserved) — used for masks. */
function silhouetteOf(texture: HTMLCanvasElement): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = texture.width;
  canvas.height = texture.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return texture;
  ctx.drawImage(texture, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

function applyClipMasksToPart(
  partCanvas: HTMLCanvasElement,
  part: Rig2dPart,
  framesById: Map<string, Rig2dPartFrame>,
  view: ViewTransform,
  vw: number,
  vh: number,
): void {
  const maskIds = part.clipMaskPartIds ?? [];
  if (maskIds.length === 0) return;
  const destW = partCanvas.width;
  const destH = partCanvas.height;
  void vw;
  void vh;
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = destW;
  maskCanvas.height = destH;
  const maskCtx = maskCanvas.getContext('2d');
  const partCtx = partCanvas.getContext('2d');
  if (!maskCtx || !partCtx) return;
  // Intersection of mask silhouettes: first mask painted, rest with source-in
  // would need separate canvases; destination-in chaining achieves AND.
  let first = true;
  for (const maskId of maskIds) {
    const maskFrame = framesById.get(maskId);
    if (!maskFrame) continue;
    const maskTexture = getRig2dPartTexture(maskFrame.part);
    if (!maskTexture) continue;
    const silhouette = silhouetteOf(maskTexture);
    if (first) {
      paintDeformedPart(maskCtx, maskFrame, silhouette, view);
      first = false;
    } else {
      const step = document.createElement('canvas');
      step.width = destW;
      step.height = destH;
      const stepCtx = step.getContext('2d');
      if (!stepCtx) continue;
      paintDeformedPart(stepCtx, maskFrame, silhouette, view);
      maskCtx.save();
      maskCtx.globalCompositeOperation = 'destination-in';
      maskCtx.drawImage(step, 0, 0);
      maskCtx.restore();
    }
  }
  if (first) return; // no resolvable masks — treat as unclipped
  if (part.invertClipMask) {
    // Invert the mask alpha: keep everywhere the masks are absent.
    const inverted = document.createElement('canvas');
    inverted.width = destW;
    inverted.height = destH;
    const invCtx = inverted.getContext('2d');
    if (!invCtx) return;
    invCtx.fillStyle = 'rgba(0,0,0,1)';
    invCtx.fillRect(0, 0, destW, destH);
    invCtx.globalCompositeOperation = 'destination-out';
    invCtx.drawImage(maskCanvas, 0, 0);
    partCtx.save();
    partCtx.globalCompositeOperation = 'destination-in';
    partCtx.drawImage(inverted, 0, 0);
    partCtx.restore();
  } else {
    partCtx.save();
    partCtx.globalCompositeOperation = 'destination-in';
    partCtx.drawImage(maskCanvas, 0, 0);
    partCtx.restore();
  }
}

export interface Rig2dPaintResult {
  drawnParts: number;
  skippedInvisible: number;
}

/**
 * Paint a rig2d layer into `ctx` covering the full destination canvas.
 * Rig viewBox [0,0,vw,vh] stretches onto the destination rect (matching
 * the WebGL layer blit and legacy vector framing). Caller owns the outer
 * CTM (placement/anchor/camera); destination is NOT cleared.
 */
export function paintRig2dToCanvas(
  ctx: CanvasRenderingContext2D,
  layer: StageLayer,
  timeSec: number,
  destW: number,
  destH: number,
  opts: Rig2dEvalOptions = {},
): Rig2dPaintResult {
  const result: Rig2dPaintResult = { drawnParts: 0, skippedInvisible: 0 };
  if (!layer.meshRig2d || typeof document === 'undefined') return result;
  const [vw, vh] = layer.meshRig2d.viewBox;
  if (destW <= 0 || destH <= 0 || vw <= 0 || vh <= 0) return result;
  const state = evaluateRig2dState(layer, timeSec, opts);
  const view: ViewTransform = { sx: destW / vw, sy: destH / vh };
  const sorted = [...state.frames].sort((a, b) => a.drawOrder - b.drawOrder);
  const framesById = new Map(sorted.map((f) => [f.part.id, f] as const));

  const stage = document.createElement('canvas');
  stage.width = Math.max(1, destW);
  stage.height = Math.max(1, destH);
  const stageCtx = stage.getContext('2d');
  if (!stageCtx) return result;

  for (const frame of sorted) {
    if (frame.opacity <= 0.001) {
      result.skippedInvisible++;
      continue;
    }
    const texture = getRig2dPartTexture(frame.part, opts.imageResolver);
    if (!texture) continue;
    const partCanvas = document.createElement('canvas');
    partCanvas.width = stage.width;
    partCanvas.height = stage.height;
    const partCtx = partCanvas.getContext('2d');
    if (!partCtx) continue;
    paintDeformedPart(partCtx, frame, texture, view);
    applyClipMasksToPart(partCanvas, frame.part, framesById, view, vw, vh);
    stageCtx.save();
    stageCtx.globalAlpha = Math.min(1, Math.max(0, frame.opacity));
    stageCtx.globalCompositeOperation = BLEND_OPS[frame.part.blendMode] ?? 'source-over';
    stageCtx.drawImage(partCanvas, 0, 0);
    stageCtx.restore();
    result.drawnParts++;
  }

  ctx.drawImage(stage, 0, 0);
  return result;
}
