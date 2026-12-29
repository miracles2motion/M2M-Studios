import type { StageLayer } from '../types/motionDoc';
import { getPooledCanvas } from './matteAdjustment';
import { model3dHasRenderableSource } from './three/renderPlanes3d';

export interface ProjectedPoint { x: number; y: number; z: number; }

export function layerProjectionActive(layer: Pick<StageLayer, 'rot3dX' | 'rot3dY' | 'rot3dZ' | 'zDepth'>): boolean {
  return Boolean(layer.rot3dX || layer.rot3dY || layer.rot3dZ || layer.zDepth);
}

/**
 * The editor must not turn a flat card/text into a 3D plane because an old
 * schema wrote 6/-14 to every layer. Keep genuine static/keyframed perspective
 * and all real 3D layers intact; stacking z is never a CSS depth coordinate.
 */
export function resolveEditorLayerProjection(layer: StageLayer, authored: StageLayer = layer, siblings: readonly StageLayer[] = []): Pick<StageLayer, 'rot3dX' | 'rot3dY' | 'rot3dZ' | 'zDepth' | 'perspectivePx'> {
  const projection = {
    rot3dX: layer.rot3dX ?? 0,
    rot3dY: layer.rot3dY ?? 0,
    rot3dZ: layer.rot3dZ ?? 0,
    zDepth: layer.zDepth ?? 0,
    perspectivePx: layer.perspectivePx ?? 960,
  };
  if (layer.kind === 'model3d' && !model3dHasRenderableSource(layer)) {
    return { rot3dX: 0, rot3dY: 0, rot3dZ: 0, zDepth: 0, perspectivePx: 960 };
  }
  if (layer.kind === 'model3d' || (layer.kind === 'rig_anchor' && layer.rig?.dimension === '3d')) return projection;

  const hasChannel = (source: StageLayer, channel: string): boolean => Boolean(
    source.motionKeyframes?.some((key) => key.channel === channel) ||
    source.expressions?.some((expression) => expression.enabled !== false && expression.channel === channel)
  );
  const ancestorHasChannel = (source: StageLayer, channels: readonly string[], seen = new Set<string>()): boolean => {
    if (!source.parentLayerId || seen.has(source.id)) return false;
    seen.add(source.id);
    const parent = siblings.find((candidate) => candidate.id === source.parentLayerId);
    return Boolean(parent && (channels.some((channel) => hasChannel(parent, channel)) || ancestorHasChannel(parent, channels, seen)));
  };
  const hasDepth = Boolean(authored.zDepth || hasChannel(authored, 'zDepth') || hasChannel(authored, 'z') || ancestorHasChannel(authored, ['zDepth', 'z']));
  const hasRoll = Boolean(authored.rot3dZ || hasChannel(authored, 'rot3dZ') || ancestorHasChannel(authored, ['rot3dZ']));
  // The motion evaluator copies stacking z into zDepth and ordinary parent rotation into rot3dZ.
  // Neither is authored perspective; applying them again would tilt/double-rotate flat children.
  if (authored.parentLayerId && !hasDepth) projection.zDepth = 0;
  if (authored.parentLayerId && !hasRoll) projection.rot3dZ = 0;
  const explicitProjection = Boolean(hasRoll || hasDepth || projection.perspectivePx !== 960 || hasChannel(authored, 'rot3dX') || hasChannel(authored, 'rot3dY') || hasChannel(authored, 'perspectivePx') || ancestorHasChannel(authored, ['rot3dX', 'rot3dY']));
  if (!explicitProjection && projection.rot3dX === 6 && projection.rot3dY === -14) {
    return { ...projection, rot3dX: 0, rot3dY: 0 };
  }
  return projection;
}

/** Editor-only CSS pose. Use 2D transforms for flat layers; never inherit z stacking as perspective. */
export function editorLayerTransform(layer: StageLayer, pose: { dxPx: number; dyPx: number; scale: number; rotationDeg: number }, authored: StageLayer = layer, siblings: readonly StageLayer[] = []): string {
  const projection = resolveEditorLayerProjection(layer, authored, siblings);
  /* v0.16.0: (anchorX, anchorY) places the anchor point at the authored
     position; callers set transform-origin to the same fractions so
     rotation/scale pivot there. Default 0.5/0.5 == legacy translate. */
  const aTx = Math.round(-(layer.anchorX ?? 0.5) * 10000) / 100;
  const aTy = Math.round(-(layer.anchorY ?? 0.5) * 10000) / 100;
  const base = `translate(${aTx}%, ${aTy}%) translate(${pose.dxPx.toFixed(1)}px, ${pose.dyPx.toFixed(1)}px) scale(${pose.scale.toFixed(3)}) rotate(${pose.rotationDeg.toFixed(1)}deg)`;
  if (!layerProjectionActive(projection)) return base;
  return `perspective(${projection.perspectivePx}px) translate(${aTx}%, ${aTy}%) translate3d(${pose.dxPx.toFixed(1)}px, ${pose.dyPx.toFixed(1)}px, ${projection.zDepth}px) scale(${pose.scale.toFixed(3)}) rotate(${pose.rotationDeg.toFixed(1)}deg) rotateX(${projection.rot3dX.toFixed(1)}deg) rotateY(${projection.rot3dY.toFixed(1)}deg) rotateZ(${projection.rot3dZ.toFixed(1)}deg)`;
}

/** CSS rotateX/rotateY/rotateZ order (right-to-left), then perspective and z translation. */
export function projectLayerPoint(x: number, y: number, layer: Pick<StageLayer, 'rot3dX' | 'rot3dY' | 'rot3dZ' | 'zDepth' | 'perspectivePx'>): ProjectedPoint {
  const rx = (layer.rot3dX ?? 0) * Math.PI / 180, ry = (layer.rot3dY ?? 0) * Math.PI / 180, rz = (layer.rot3dZ ?? 0) * Math.PI / 180;
  const cosX = Math.cos(rx), sinX = Math.sin(rx), cosY = Math.cos(ry), sinY = Math.sin(ry), cosZ = Math.cos(rz), sinZ = Math.sin(rz);
  const x1 = x * cosZ - y * sinZ, y1 = x * sinZ + y * cosZ;
  const x2 = x1 * cosY, z2 = -x1 * sinY;
  const y3 = y1 * cosX - z2 * sinX, z3 = y1 * sinX + z2 * cosX;
  const z = z3 + (layer.zDepth ?? 0);
  const p = Math.max(120, layer.perspectivePx ?? 960);
  const denominator = Math.max(0.08, 1 - z / p);
  return { x: x2 / denominator, y: y3 / denominator, z };
}

/** Triangle mesh warp: Canvas2D has only affine transforms, so subdivide the projected quad deterministically. */
export function warpProjectedCanvas(
  target: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
  rect: { x: number; y: number; width: number; height: number },
  center: { x: number; y: number },
  layer: Pick<StageLayer, 'rot3dX' | 'rot3dY' | 'rot3dZ' | 'zDepth' | 'perspectivePx'>,
  subdivisions = 8,
): void {
  if (![rect.x, rect.y, rect.width, rect.height, center.x, center.y].every(Number.isFinite) || rect.width <= 0 || rect.height <= 0) return;
  const n = Math.max(2, Math.min(16, Math.round(Number.isFinite(subdivisions) ? subdivisions : 8)));
  const points: Array<Array<{ sx: number; sy: number; dx: number; dy: number }>> = [];
  for (let y = 0; y <= n; y++) {
    points[y] = [];
    for (let x = 0; x <= n; x++) {
      const sx = rect.x + (x / n) * rect.width, sy = rect.y + (y / n) * rect.height;
      const projected = projectLayerPoint(sx - center.x, sy - center.y, layer);
      points[y][x] = { sx, sy, dx: center.x + projected.x, dy: center.y + projected.y };
    }
  }
  if (points.some((row) => row.some((point) => !Number.isFinite(point.dx) || !Number.isFinite(point.dy)))) return;

  const width = Math.max(1, source.width), height = Math.max(1, source.height);
  const scratch = getPooledCanvas('layer-projection-warp', width, height);
  const scratchCtx = scratch?.getContext('2d');
  const mesh = scratchCtx ?? target;
  const bounds = points.flat().reduce((box, point) => ({
    left: Math.min(box.left, point.dx), top: Math.min(box.top, point.dy),
    right: Math.max(box.right, point.dx), bottom: Math.max(box.bottom, point.dy),
  }), { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity });
  const left = Math.max(0, Math.floor(bounds.left - 2));
  const top = Math.max(0, Math.floor(bounds.top - 2));
  const right = Math.min(width, Math.ceil(bounds.right + 2));
  const bottom = Math.min(height, Math.ceil(bounds.bottom + 2));
  if (right <= left || bottom <= top) return;

  if (scratchCtx) {
    scratchCtx.setTransform(1, 0, 0, 1, 0, 0);
    scratchCtx.globalAlpha = 1;
    scratchCtx.globalCompositeOperation = 'source-over';
    scratchCtx.clearRect(left, top, right - left, bottom - top);
  }
  const outerPath = (ctx: CanvasRenderingContext2D): void => {
    ctx.beginPath();
    for (const p of [points[0][0], points[0][n], points[n][n], points[n][0]]) {
      if (p === points[0][0]) ctx.moveTo(p.dx, p.dy); else ctx.lineTo(p.dx, p.dy);
    }
    ctx.closePath();
  };
  if (!scratchCtx) { target.save(); outerPath(target); target.clip(); }

  // A Canvas clip on a diagonal is antialiased. Copying into it repeatedly erodes opacity at
  // shared edges (even when triangles overlap), while source-over doubles translucent artwork.
  // Rasterize each internal clip to pixel-center ownership instead: its staircase follows integer
  // edges, so copy replaces overlap exactly. The real outer boundary is clipped once on composite.
  const trianglePath = (ctx: CanvasRenderingContext2D, a: typeof points[number][number], b: typeof points[number][number], c: typeof points[number][number]): void => {
    const vertices = [a, b, c];
    const minY = Math.max(0, Math.floor(Math.min(a.dy, b.dy, c.dy) - 0.01));
    const maxY = Math.min(height, Math.ceil(Math.max(a.dy, b.dy, c.dy) + 0.01));
    const spans: Array<{ y: number; left: number; right: number }> = [];
    for (let y = minY; y < maxY; y++) {
      const sample = y + 0.5;
      let minX = Infinity, maxX = -Infinity;
      for (let edge = 0; edge < 3; edge++) {
        const from = vertices[edge], to = vertices[(edge + 1) % 3];
        if (sample < Math.min(from.dy, to.dy) - 0.01 || sample > Math.max(from.dy, to.dy) + 0.01) continue;
        if (Math.abs(from.dy - to.dy) < 1e-8) { minX = Math.min(minX, from.dx, to.dx); maxX = Math.max(maxX, from.dx, to.dx); }
        else {
          const x = from.dx + (to.dx - from.dx) * (sample - from.dy) / (to.dy - from.dy);
          minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        }
      }
      if (!Number.isFinite(minX) || !Number.isFinite(maxX)) continue;
      const left = Math.max(0, Math.ceil(minX - 0.5 - 0.01));
      const right = Math.min(width, Math.floor(maxX - 0.5 + 0.01) + 1);
      if (right > left) spans.push({ y, left, right });
    }
    ctx.beginPath();
    if (!spans.length) return;
    const first = spans[0], last = spans[spans.length - 1];
    ctx.moveTo(first.left, first.y);
    let previousLeft = first.left;
    for (const span of spans) {
      if (span.left !== previousLeft) { ctx.lineTo(previousLeft, span.y); ctx.lineTo(span.left, span.y); previousLeft = span.left; }
    }
    ctx.lineTo(previousLeft, last.y + 1); ctx.lineTo(last.right, last.y + 1);
    let previousRight = last.right;
    for (let index = spans.length - 2; index >= 0; index--) {
      const span = spans[index];
      if (span.right !== previousRight) { ctx.lineTo(previousRight, span.y + 1); ctx.lineTo(span.right, span.y + 1); previousRight = span.right; }
    }
    ctx.lineTo(previousRight, first.y); ctx.closePath();
  };

  const triangle = (a: typeof points[number][number], b: typeof points[number][number], c: typeof points[number][number]): void => {
    const det = (b.sx - a.sx) * (c.sy - a.sy) - (c.sx - a.sx) * (b.sy - a.sy);
    if (Math.abs(det) < 1e-8) return;
    const aa = ((b.dx - a.dx) * (c.sy - a.sy) - (c.dx - a.dx) * (b.sy - a.sy)) / det;
    const bb = ((b.dy - a.dy) * (c.sy - a.sy) - (c.dy - a.dy) * (b.sy - a.sy)) / det;
    const cc = ((c.dx - a.dx) * (b.sx - a.sx) - (b.dx - a.dx) * (c.sx - a.sx)) / det;
    const dd = ((c.dy - a.dy) * (b.sx - a.sx) - (b.dy - a.dy) * (c.sx - a.sx)) / det;
    const ee = a.dx - aa * a.sx - cc * a.sy, ff = a.dy - bb * a.sx - dd * a.sy;
    if (![aa, bb, cc, dd, ee, ff].every(Number.isFinite)) return;
    mesh.save();
    if (scratchCtx) mesh.globalCompositeOperation = 'copy';
    trianglePath(mesh, a, b, c); mesh.clip();
    mesh.transform(aa, bb, cc, dd, ee, ff); mesh.drawImage(source, 0, 0); mesh.restore();
  };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const a = points[y][x], b = points[y][x + 1], c = points[y + 1][x], d = points[y + 1][x + 1];
    triangle(a, b, c); triangle(b, d, c);
  }
  if (scratchCtx && scratch) {
    target.save(); outerPath(target); target.clip();
    target.drawImage(scratch, left, top, right - left, bottom - top, left, top, right - left, bottom - top);
    target.restore();
  } else target.restore();
}
