import type { StageLayer, VectorPaint } from '../types/motionDoc';
import { createVectorGeometry, parseVectorViewBox } from './pathEditing';
import { applyVectorModifiers, liveBlendGhostFills, liveBlendGhosts } from './vectorModifiers';
import {
  resolveVectorColor,
  vectorGradientPoints,
  vectorGradientStops,
  vectorPath,
  vectorRenderPath,
} from './vectorScene';

export const escapeSvg = (value: unknown): string =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!
  );

/**
 * Phase 6 (C1a): per-ghost geometry + OKLab fills for an enabled `liveBlend`
 * modifier. Runs the other modifiers first, then replays the SAME shared
 * `liveBlendGhosts` geometry for Stage SVG and canvas/MP4 export, so both
 * render identical ghost ribbons. Null when no `liveBlend` is enabled —
 * single-path rendering then behaves exactly as before.
 */
export function vectorBlendOverlay(
  layer: StageLayer,
  fallbackColor = '#FFFFFF',
  timeSec = 0
): { paths: string[]; fills: string[] } | null {
  const blend = (layer.vectorModifiers ?? []).find(
    (mod) => mod.kind === 'liveBlend' && mod.enabled !== false
  );
  if (!blend || blend.kind !== 'liveBlend') return null;
  const others = (layer.vectorModifiers ?? []).filter((mod) => mod !== blend);
  const basePrime = applyVectorModifiers(
    vectorPath(layer),
    { vectorModifiers: others },
    layer.vectorViewBox,
    timeSec
  );
  if (!basePrime.trim()) return null;
  const { ghosts } = liveBlendGhosts(
    basePrime,
    blend.targetPathData?.trim() ? blend.targetPathData : undefined,
    blend.steps ?? 12,
    layer.vectorViewBox
  );
  if (ghosts.length === 0) return null;
  const fills = liveBlendGhostFills(
    resolveVectorColor(layer.vectorFill.color, fallbackColor),
    blend.targetFill ? resolveVectorColor(blend.targetFill, fallbackColor) : undefined,
    ghosts.length
  );
  return { paths: ghosts, fills };
}
const lengthCache = new Map<string, number>();

export function vectorPathLength(data: string): number {
  const cached = lengthCache.get(data);
  if (cached !== undefined) return cached;
  let length = 0;
  try {
    length = (createVectorGeometry(data).children as paper.Path[]).reduce(
      (sum, path) => sum + path.length,
      0
    );
  } catch {
    /* Invalid live drafts are not rendered. */
  }
  if (lengthCache.size >= 256) lengthCache.delete(lengthCache.keys().next().value!);
  lengthCache.set(data, length);
  return length;
}

export function vectorDash(
  layer: StageLayer,
  progress: number
): { array: number[]; offset: number } {
  const length = vectorPathLength(vectorPath(layer));
  const start = layer.vectorTrimStart;
  const end =
    start +
    (Math.max(start, layer.vectorTrimEnd) - start) *
      (layer.vectorTrimAnimated ? Math.max(0, Math.min(1, progress)) : 1);
  return {
    array: layer.vectorDashArray.trim()
      ? layer.vectorDashArray
          .split(/[ ,]+/)
          .map(Number)
          .filter((n) => Number.isFinite(n) && n >= 0)
      : start > 0 || end < 1 || layer.vectorTrimAnimated
        ? [Math.max(0.00001, (end - start) * length), Math.max(0.00001, (1 - end + start) * length)]
        : [],
    offset: -start * length + layer.vectorDashOffset,
  };
}

export function vectorSvgMarkup(
  layer: StageLayer,
  progress = 1,
  id = 'vector',
  fallbackColor = '#FFFFFF',
  timeSec = 0
): string {
  const overlay = vectorBlendOverlay(layer, fallbackColor, timeSec);
  const path = overlay ? overlay.paths.join(' ') : vectorRenderPath(layer, timeSec);
  if (!path) return '';
  const b = parseVectorViewBox(layer.vectorViewBox);
  const gradient = (paint: VectorPaint, name: string, forcedColor?: string) => {
    if (!paint.kind.endsWith('Gradient')) return '';
    const p = vectorGradientPoints(paint, layer.vectorViewBox);
    const stops = vectorGradientStops(paint)
      .map(
        (stop) =>
          `<stop offset="${stop.offset}" stop-color="${escapeSvg(forcedColor ?? resolveVectorColor(stop.color, fallbackColor))}" stop-opacity="${stop.opacity}"/>`
      )
      .join('');
    return paint.kind === 'radialGradient'
      ? `<radialGradient id="${id}-${name}" gradientUnits="userSpaceOnUse" cx="${p.x1}" cy="${p.y1}" r="${p.radius}">${stops}</radialGradient>`
      : `<linearGradient id="${id}-${name}" gradientUnits="userSpaceOnUse" x1="${p.x1}" y1="${p.y1}" x2="${p.x2}" y2="${p.y2}">${stops}</linearGradient>`;
  };
  const paintValue = (paint: VectorPaint, name: string, forcedColor?: string) =>
    paint.kind === 'none' || paint.color === 'none'
      ? 'none'
      : paint.kind.endsWith('Gradient')
        ? `url(#${id}-${name})`
        : escapeSvg(forcedColor ?? resolveVectorColor(paint.color, fallbackColor));
  const masked = Boolean(layer.vectorClipPathData && layer.vectorMaskMode !== 'none');
  const maskColor =
    layer.vectorMaskMode === 'luminance'
      ? undefined
      : layer.vectorMaskMode === 'inverted'
        ? '#000000'
        : '#FFFFFF';
  const padding = Math.max(b.width, b.height) * 8;
  const region = `x="${b.minX - padding}" y="${b.minY - padding}" width="${b.width + padding * 2}" height="${b.height + padding * 2}"`;
  const mask = !masked
    ? ''
    : layer.vectorMaskMode === 'clip'
      ? `<clipPath id="${id}-clip" clipPathUnits="userSpaceOnUse"><path d="${escapeSvg(layer.vectorClipPathData)}" clip-rule="${layer.vectorFillRule}"/></clipPath>`
      : `<mask id="${id}-mask" maskUnits="userSpaceOnUse" ${region} style="mask-type:${layer.vectorMaskMode === 'alpha' ? 'alpha' : 'luminance'}">${layer.vectorMaskMode === 'inverted' ? `<rect ${region} fill="white"/>` : ''}<path d="${escapeSvg(layer.vectorClipPathData)}" fill="${paintValue(layer.vectorMaskPaint, 'mask-paint', maskColor)}" fill-rule="${layer.vectorFillRule}" opacity="${layer.vectorMaskOpacity * layer.vectorMaskPaint.opacity}"/></mask>`;
  const dash = vectorDash(layer, progress);
  const nonScalingStroke = Math.abs((layer.heightScale ?? 1) - 1) > 1e-4 ? ' vector-effect="non-scaling-stroke"' : '';
  const copies = Array.from({ length: layer.vectorRepeaterCopies }, (_, i) => {
    const opacity =
      1 +
      (layer.vectorRepeaterOpacityEnd - 1) *
        (layer.vectorRepeaterCopies > 1 ? i / (layer.vectorRepeaterCopies - 1) : 0);
    const effect = masked
      ? layer.vectorMaskMode === 'clip'
        ? ` clip-path="url(#${id}-clip)"`
        : ` mask="url(#${id}-mask)"`
      : '';
    const ghostFor = (ghost: string, ghostFill?: string) =>
      `<path d="${escapeSvg(ghost)}"${effect}${nonScalingStroke} fill="${paintValue(layer.vectorFill, 'fill', ghostFill)}" fill-opacity="${layer.vectorFill.opacity * opacity}" fill-rule="${layer.vectorFillRule}" stroke="${paintValue(layer.vectorStroke, 'stroke')}" stroke-opacity="${layer.vectorStroke.opacity * opacity}" stroke-width="${layer.vectorStrokeWidth}" stroke-linecap="${layer.vectorStrokeLinecap}" stroke-linejoin="${layer.vectorStrokeLinejoin}" stroke-miterlimit="${layer.vectorMiterLimit}"${dash.array.length ? ` stroke-dasharray="${dash.array.join(' ')}"` : ''} stroke-dashoffset="${dash.offset}" transform="translate(${b.minX + b.width / 2} ${b.minY + b.height / 2}) rotate(${layer.vectorRepeaterRotation * i}) scale(${Math.pow(layer.vectorRepeaterScale, i)}) translate(${-b.minX - b.width / 2} ${-b.minY - b.height / 2})"/>`;
    /* Phase 6 (C1a): liveBlend ghosts render one path per step with its OKLab
       fill; without liveBlend this is exactly the legacy single path. */
    if (!overlay) return ghostFor(path);
    return overlay.paths.map((ghost, g) => ghostFor(ghost, overlay.fills[g])).join('');
  }).join('');
  return `<defs>${gradient(layer.vectorFill, 'fill')}${gradient(layer.vectorStroke, 'stroke')}${gradient(layer.vectorMaskPaint, 'mask-paint', maskColor)}${mask}</defs>${copies}`;
}

function colorWithAlpha(
  ctx: CanvasRenderingContext2D,
  color: string,
  opacity: number,
  fallback: string
): string {
  const previous = ctx.fillStyle;
  ctx.fillStyle = resolveVectorColor(color, fallback);
  const normalized = String(ctx.fillStyle);
  ctx.fillStyle = previous;
  if (normalized.startsWith('#')) {
    const hex = normalized.slice(1);
    const full =
      hex.length === 3
        ? hex
            .split('')
            .map((c) => c + c)
            .join('')
        : hex;
    return `rgba(${parseInt(full.slice(0, 2), 16)},${parseInt(full.slice(2, 4), 16)},${parseInt(full.slice(4, 6), 16)},${opacity * (full.length === 8 ? parseInt(full.slice(6, 8), 16) / 255 : 1)})`;
  }
  const match = normalized.match(/^rgba?\(([^)]+)\)$/);
  if (match) {
    const n = match[1].split(',').map(Number);
    return `rgba(${n[0]},${n[1]},${n[2]},${(n[3] ?? 1) * opacity})`;
  }
  return opacity === 0 ? 'transparent' : normalized;
}

function canvasPaint(
  ctx: CanvasRenderingContext2D,
  paint: VectorPaint,
  viewBox: string,
  fallback: string,
  mask = false
): string | CanvasGradient {
  if (paint.kind === 'none' || paint.color === 'none') return 'transparent';
  const color = (value: string, opacity = 1) =>
    colorWithAlpha(ctx, mask ? '#FFFFFF' : value, opacity, fallback);
  if (paint.kind === 'solid') return color(paint.color);
  const p = vectorGradientPoints(paint, viewBox);
  const gradient =
    paint.kind === 'radialGradient'
      ? ctx.createRadialGradient(p.x1, p.y1, 0, p.x1, p.y1, p.radius)
      : ctx.createLinearGradient(p.x1, p.y1, p.x2, p.y2);
  for (const stop of vectorGradientStops(paint))
    gradient.addColorStop(stop.offset, color(stop.color, stop.opacity));
  return gradient;
}

export function paintVectorCanvas(
  ctx: CanvasRenderingContext2D,
  layer: StageLayer,
  width: number,
  height: number,
  progress: number,
  fallbackColor = '#FFFFFF',
  timeSec = 0
): void {
  if (typeof Path2D === 'undefined') return;
  const overlay = vectorBlendOverlay(layer, fallbackColor, timeSec);
  const data = overlay ? overlay.paths.join(' ') : vectorRenderPath(layer, timeSec);
  if (!data) return;
  const path = new Path2D(data);
  const ghostPaths = overlay ? overlay.paths.map((ghost) => new Path2D(ghost)) : null;
  const box = parseVectorViewBox(layer.vectorViewBox);
  const scaleX = width / box.width;
  const scaleY = height / box.height;
  const dash = vectorDash(layer, progress);
  const mask =
    layer.vectorClipPathData && layer.vectorMaskMode !== 'none'
      ? new Path2D(layer.vectorClipPathData)
      : null;
  const transform = (target: CanvasRenderingContext2D, copy: number) => {
    target.rotate((layer.vectorRepeaterRotation * copy * Math.PI) / 180);
    target.scale(
      Math.pow(layer.vectorRepeaterScale, copy),
      Math.pow(layer.vectorRepeaterScale, copy)
    );
    target.scale(scaleX, scaleY);
    target.translate(-box.minX - box.width / 2, -box.minY - box.height / 2);
  };
  const paint = (target: CanvasRenderingContext2D, copy: number) => {
    target.save();
    transform(target, copy);
    target.globalAlpha *=
      1 +
      (layer.vectorRepeaterOpacityEnd - 1) *
        (layer.vectorRepeaterCopies > 1 ? copy / (layer.vectorRepeaterCopies - 1) : 0);
    if (mask && layer.vectorMaskMode === 'clip') target.clip(mask, layer.vectorFillRule);
    /* Phase 6 (C1a): liveBlend ghosts share geometry with Stage SVG and fill
       each step with its OKLab color; otherwise the legacy single path. */
    const passes =
      ghostPaths && overlay
        ? ghostPaths.map((ghost, g) => ({
            path: ghost,
            fill: { ...layer.vectorFill, kind: 'solid', color: overlay.fills[g] } as VectorPaint,
          }))
        : [{ path, fill: layer.vectorFill }];
    for (const pass of passes) {
      if (layer.vectorFill.kind !== 'none' && layer.vectorFill.color !== 'none') {
        target.save();
        target.globalAlpha *= layer.vectorFill.opacity;
        target.fillStyle = canvasPaint(target, pass.fill, layer.vectorViewBox, fallbackColor);
        target.fill(pass.path, layer.vectorFillRule);
        target.restore();
      }
      if (
        layer.vectorStroke.kind !== 'none' &&
        layer.vectorStroke.color !== 'none' &&
        layer.vectorStrokeWidth > 0
      ) {
        target.save();
        target.globalAlpha *= layer.vectorStroke.opacity;
        target.strokeStyle = canvasPaint(
          target,
          layer.vectorStroke,
          layer.vectorViewBox,
          fallbackColor
        );
        target.lineWidth = layer.vectorStrokeWidth;
        target.lineCap = layer.vectorStrokeLinecap;
        target.lineJoin = layer.vectorStrokeLinejoin;
        target.miterLimit = layer.vectorMiterLimit;
        target.setLineDash(dash.array);
        target.lineDashOffset = dash.offset;
        target.stroke(pass.path);
        target.restore();
      }
    }
    target.restore();
  };
  if (!mask || layer.vectorMaskMode === 'clip') {
    for (let copy = 0; copy < layer.vectorRepeaterCopies; copy++) paint(ctx, copy);
    return;
  }
  const content = document.createElement('canvas');
  const matte = document.createElement('canvas');
  content.width = matte.width = ctx.canvas.width;
  content.height = matte.height = ctx.canvas.height;
  const colorCtx = content.getContext('2d');
  const maskCtx = matte.getContext('2d', {
    willReadFrequently: layer.vectorMaskMode === 'luminance',
  });
  if (!colorCtx || !maskCtx) throw new Error('This browser cannot composite vector masks.');
  const matrix = ctx.getTransform();
  for (let copy = 0; copy < layer.vectorRepeaterCopies; copy++) {
    colorCtx.setTransform(1, 0, 0, 1, 0, 0);
    colorCtx.clearRect(0, 0, content.width, content.height);
    colorCtx.setTransform(matrix);
    colorCtx.globalAlpha = ctx.globalAlpha;
    paint(colorCtx, copy);
    maskCtx.setTransform(1, 0, 0, 1, 0, 0);
    maskCtx.clearRect(0, 0, matte.width, matte.height);
    maskCtx.setTransform(matrix);
    maskCtx.save();
    transform(maskCtx, copy);
    maskCtx.globalAlpha = layer.vectorMaskOpacity * layer.vectorMaskPaint.opacity;
    maskCtx.fillStyle = canvasPaint(
      maskCtx,
      layer.vectorMaskPaint,
      layer.vectorViewBox,
      fallbackColor,
      layer.vectorMaskMode !== 'luminance'
    );
    maskCtx.fill(mask, layer.vectorFillRule);
    maskCtx.restore();
    if (layer.vectorMaskMode === 'luminance') {
      const image = maskCtx.getImageData(0, 0, matte.width, matte.height);
      for (let i = 0; i < image.data.length; i += 4)
        image.data[i + 3] *=
          (image.data[i] * 0.2126 + image.data[i + 1] * 0.7152 + image.data[i + 2] * 0.0722) / 255;
      maskCtx.putImageData(image, 0, 0);
    }
    colorCtx.setTransform(1, 0, 0, 1, 0, 0);
    colorCtx.globalAlpha = 1;
    colorCtx.globalCompositeOperation =
      layer.vectorMaskMode === 'inverted' ? 'destination-out' : 'destination-in';
    colorCtx.drawImage(matte, 0, 0);
    colorCtx.globalCompositeOperation = 'source-over';
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(content, 0, 0);
    ctx.restore();
  }
}
