import type { MediaAspectRatio, MediaShape } from '../types/motionDoc';

const HEXAGON_PTS: ReadonlyArray<readonly [number, number]> = [
  [0.5, 0],
  [0.933, 0.25],
  [0.933, 0.75],
  [0.5, 1],
  [0.067, 0.75],
  [0.067, 0.25],
];

const DIAMOND_PTS: ReadonlyArray<readonly [number, number]> = [
  [0.5, 0],
  [1, 0.5],
  [0.5, 1],
  [0, 0.5],
];

const STAR_PTS: ReadonlyArray<readonly [number, number]> = [
  [0.5, 0],
  [0.618, 0.354],
  [0.98, 0.354],
  [0.688, 0.573],
  [0.794, 0.915],
  [0.5, 0.706],
  [0.206, 0.915],
  [0.312, 0.573],
  [0.02, 0.354],
  [0.382, 0.354],
];

function toCssPolygon(pts: ReadonlyArray<readonly [number, number]>): string {
  return `polygon(${pts.map(([x, y]) => `${(x * 100).toFixed(1)}% ${(y * 100).toFixed(1)}%`).join(', ')})`;
}

const SQUARE_SHAPES: ReadonlySet<MediaShape> = new Set(['circle', 'star', 'hexagon', 'diamond']);

export function resolveMediaAspectRatio(
  ratio: MediaAspectRatio | undefined,
  shape: MediaShape | undefined,
  heightScale: number,
): number {
  // A circle is geometrically 1:1; symmetric polygon shapes also default to 1:1 unless overridden.
  if (shape === 'circle') return 1;
  if (ratio === '1:1') return 1;
  if (ratio === '16:9') return 16 / 9;
  if (ratio === '9:16') return 9 / 16;
  if (ratio === '4:3') return 4 / 3;
  if (ratio === '4:5') return 4 / 5;
  if (shape && SQUARE_SHAPES.has(shape)) return 1 / Math.max(0.1, heightScale);
  if (shape === 'arch') return 0.8 / Math.max(0.1, heightScale);
  if (shape === 'squircle') return 1 / Math.max(0.1, heightScale);
  return 1.5 / Math.max(0.1, heightScale);
}

export function resolveMediaClipCss(
  shape: MediaShape,
  cornerRadius: number,
  customPathData?: string,
): { borderRadius?: string; clipPath?: string } {
  if (shape === 'rect') return { borderRadius: '0px' };
  if (shape === 'circle' || shape === 'pill') return { borderRadius: '9999px' };
  if (shape === 'squircle') return { borderRadius: `${Math.max(18, cornerRadius * 1.4)}px` };
  if (shape === 'arch') return { borderRadius: '9999px 9999px 12px 12px' };
  if (shape === 'hexagon') return { clipPath: toCssPolygon(HEXAGON_PTS) };
  if (shape === 'diamond') return { clipPath: toCssPolygon(DIAMOND_PTS) };
  if (shape === 'star') return { clipPath: toCssPolygon(STAR_PTS) };
  if (shape === 'customPath') {
    return {
      clipPath: customPathData ? `path('${customPathData.replace(/'/g, '')}')` : undefined,
    };
  }
  return { borderRadius: `${cornerRadius}px` };
}

function tracePolygon(
  ctx: CanvasRenderingContext2D,
  pts: ReadonlyArray<readonly [number, number]>,
  boxW: number,
  boxH: number,
): void {
  ctx.beginPath();
  pts.forEach(([px, py], idx) => {
    const x = (px - 0.5) * boxW;
    const y = (py - 0.5) * boxH;
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
}

export function traceArchPath(
  ctx: CanvasRenderingContext2D,
  boxW: number,
  boxH: number,
): void {
  const x = -boxW * 0.5;
  const y = -boxH * 0.5;
  const topR = Math.min(boxW * 0.5, boxH * 0.5);
  const botR = Math.min(12, boxW * 0.2, boxH * 0.2);
  ctx.beginPath();
  ctx.moveTo(x + topR, y);
  ctx.lineTo(x + boxW - topR, y);
  ctx.quadraticCurveTo(x + boxW, y, x + boxW, y + topR);
  ctx.lineTo(x + boxW, y + boxH - botR);
  ctx.quadraticCurveTo(x + boxW, y + boxH, x + boxW - botR, y + boxH);
  ctx.lineTo(x + botR, y + boxH);
  ctx.quadraticCurveTo(x, y + boxH, x, y + boxH - botR);
  ctx.lineTo(x, y + topR);
  ctx.quadraticCurveTo(x, y, x + topR, y);
  ctx.closePath();
}

export function clipMediaShapeCanvas(
  ctx: CanvasRenderingContext2D,
  shape: MediaShape,
  boxW: number,
  boxH: number,
  cornerRadius: number,
  drawRoundedRect: (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => void,
  customPathData?: string,
): void {
  if (shape === 'customPath' && customPathData && typeof Path2D !== 'undefined') {
    ctx.clip(new Path2D(customPathData));
    return;
  }
  if (shape === 'circle') {
    const r = Math.min(boxW, boxH) * 0.5;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.clip();
    return;
  }
  if (shape === 'hexagon') {
    tracePolygon(ctx, HEXAGON_PTS, boxW, boxH);
    ctx.clip();
    return;
  }
  if (shape === 'diamond') {
    tracePolygon(ctx, DIAMOND_PTS, boxW, boxH);
    ctx.clip();
    return;
  }
  if (shape === 'star') {
    tracePolygon(ctx, STAR_PTS, boxW, boxH);
    ctx.clip();
    return;
  }
  if (shape === 'arch') {
    traceArchPath(ctx, boxW, boxH);
    ctx.clip();
    return;
  }
  const r =
    shape === 'rect' ? 0
    : shape === 'pill' ? Math.min(boxW, boxH) * 0.5
    : shape === 'squircle' ? Math.min(Math.min(boxW, boxH) * 0.35, Math.max(18, cornerRadius * 1.4))
    : Math.min(Math.min(boxW, boxH) * 0.5, cornerRadius);
  drawRoundedRect(ctx, -boxW * 0.5, -boxH * 0.5, boxW, boxH, r);
  ctx.clip();
}
