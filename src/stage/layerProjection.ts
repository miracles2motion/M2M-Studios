import type { StageLayer } from '../types/motionDoc';

export interface ProjectedPoint { x: number; y: number; z: number; }

export function layerProjectionActive(layer: Pick<StageLayer, 'rot3dX' | 'rot3dY' | 'rot3dZ' | 'zDepth'>): boolean {
  return Boolean(layer.rot3dX || layer.rot3dY || layer.rot3dZ || layer.zDepth);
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
  const n = Math.max(2, Math.min(16, Math.round(subdivisions)));
  const points: Array<Array<{ sx: number; sy: number; dx: number; dy: number }>> = [];
  for (let y = 0; y <= n; y++) {
    points[y] = [];
    for (let x = 0; x <= n; x++) {
      const sx = rect.x + (x / n) * rect.width, sy = rect.y + (y / n) * rect.height;
      const projected = projectLayerPoint(sx - center.x, sy - center.y, layer);
      points[y][x] = { sx, sy, dx: center.x + projected.x, dy: center.y + projected.y };
    }
  }
  const triangle = (a: typeof points[number][number], b: typeof points[number][number], c: typeof points[number][number]): void => {
    const det = (b.sx - a.sx) * (c.sy - a.sy) - (c.sx - a.sx) * (b.sy - a.sy);
    if (Math.abs(det) < 1e-8) return;
    const aa = ((b.dx - a.dx) * (c.sy - a.sy) - (c.dx - a.dx) * (b.sy - a.sy)) / det;
    const bb = ((b.dy - a.dy) * (c.sy - a.sy) - (c.dy - a.dy) * (b.sy - a.sy)) / det;
    const cc = ((c.dx - a.dx) * (b.sx - a.sx) - (b.dx - a.dx) * (c.sx - a.sx)) / det;
    const dd = ((c.dy - a.dy) * (b.sx - a.sx) - (b.dy - a.dy) * (c.sx - a.sx)) / det;
    const ee = a.dx - aa * a.sx - cc * a.sy, ff = a.dy - bb * a.sx - dd * a.sy;
    if (![aa, bb, cc, dd, ee, ff].every(Number.isFinite)) return;
    target.save();
    target.beginPath(); target.moveTo(a.dx, a.dy); target.lineTo(b.dx, b.dy); target.lineTo(c.dx, c.dy); target.closePath(); target.clip();
    target.transform(aa, bb, cc, dd, ee, ff); target.drawImage(source, 0, 0); target.restore();
  };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const a = points[y][x], b = points[y][x + 1], c = points[y + 1][x], d = points[y + 1][x + 1];
    triangle(a, b, c); triangle(b, d, c);
  }
}
