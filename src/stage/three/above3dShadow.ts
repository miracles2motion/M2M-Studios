import type { StageLayer } from '../../types/motionDoc';
import { hexToRgba, resolveLayerShadow, type ResolvedLayerShadow } from '../layerEffects';
import { model3dHasRenderableSource, model3dRenderPlane } from './renderPlanes3d';

export interface Above3dShadowGroup { ids: string[]; shadow: ResolvedLayerShadow }
export interface Above3dShadowPlan { aboveCount: number; groups: Above3dShadowGroup[] }

/** Group equal shadow specs so a split pass only re-renders when distinct silhouettes are needed. */
export function above3dShadowPlan(layers: readonly StageLayer[], splitZ: number | undefined, accent: string): Above3dShadowPlan {
  const groups = new Map<string, Above3dShadowGroup>();
  let aboveCount = 0;
  for (const layer of layers) {
    if (layer.kind !== 'model3d' || !model3dHasRenderableSource(layer) || model3dRenderPlane(layer, splitZ) !== 'above2d') continue;
    aboveCount++;
    const shadow = resolveLayerShadow(layer.shadow, accent);
    if (!shadow || shadow.opacity <= 0) continue;
    const key = JSON.stringify([shadow.x, shadow.y, shadow.blur, shadow.color.toUpperCase(), shadow.opacity]);
    const existing = groups.get(key);
    if (existing) existing.ids.push(layer.id);
    else groups.set(key, { ids: [layer.id], shadow });
  }
  return { aboveCount, groups: [...groups.values()] };
}

const masks = new WeakMap<CanvasRenderingContext2D, HTMLCanvasElement>();

function maskCanvas(ctx: CanvasRenderingContext2D): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const width = Math.max(1, ctx.canvas.width);
  const height = Math.max(1, ctx.canvas.height);
  let canvas = masks.get(ctx);
  if (!canvas) { canvas = document.createElement('canvas'); masks.set(ctx, canvas); }
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  return canvas;
}

/** Paint only the alpha-derived shadow, never the source artwork. The shared Stage/Export compositor owns stacking. */
export function paintAbove3dShadow(ctx: CanvasRenderingContext2D, source: HTMLCanvasElement, shadow: ResolvedLayerShadow, scale: number): void {
  const mask = maskCanvas(ctx);
  const maskCtx = mask?.getContext('2d');
  if (!mask || !maskCtx) return;
  const w = mask.width, h = mask.height;
  maskCtx.clearRect(0, 0, w, h);
  maskCtx.globalCompositeOperation = 'source-over';
  maskCtx.drawImage(source, 0, 0, w, h);
  maskCtx.globalCompositeOperation = 'source-in';
  maskCtx.fillStyle = shadow.color;
  maskCtx.fillRect(0, 0, w, h);
  maskCtx.globalCompositeOperation = 'source-over';

  const x = shadow.x * scale, y = shadow.y * scale, blur = shadow.blur * scale;
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  if (typeof ctx.filter === 'string') {
    const outer = ctx.filter && ctx.filter !== 'none' ? `${ctx.filter} ` : '';
    if (blur > 0) ctx.filter = `${outer}blur(${blur.toFixed(2)}px)`;
    ctx.globalAlpha *= shadow.opacity;
    ctx.drawImage(mask, x, y, w, h);
  } else {
    // Canvas shadowBlur fallback: put the mask outside the viewport, then shift only its shadow into place.
    const margin = w + Math.ceil(blur * 3 + Math.abs(x) + Math.abs(y) + 2);
    ctx.shadowColor = hexToRgba(shadow.color, shadow.opacity);
    ctx.shadowBlur = blur * 2;
    ctx.shadowOffsetX = margin + x;
    ctx.shadowOffsetY = y;
    ctx.drawImage(mask, -margin, 0, w, h);
  }
  ctx.restore();
}

/**
 * All shadows are painted below the combined above-2D artwork. A single group covering every model
 * reuses the base render; mixed shadows isolate only their own models. Render callbacks are synchronous.
 */
export function composeAbove3dPass(
  target: CanvasRenderingContext2D,
  renderBase: () => HTMLCanvasElement | null,
  renderGroup: (ids: readonly string[]) => HTMLCanvasElement | null,
  plan: Above3dShadowPlan,
  scale: number,
): void {
  const draw = (source: HTMLCanvasElement | null) => {
    if (source) target.drawImage(source, 0, 0, target.canvas.width, target.canvas.height);
  };
  if (!plan.groups.length) { draw(renderBase()); return; }
  if (plan.groups.length === 1 && plan.groups[0].ids.length === plan.aboveCount) {
    const base = renderBase();
    if (!base) return;
    paintAbove3dShadow(target, base, plan.groups[0].shadow, scale);
    draw(base);
    return;
  }
  for (const group of plan.groups) {
    const source = renderGroup(group.ids);
    if (source) paintAbove3dShadow(target, source, group.shadow, scale);
  }
  draw(renderBase());
}
