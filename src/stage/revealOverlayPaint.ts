/**
 * Milestone B (Phase 5 item 9): shared reveal-effect + frame-decoration painters.
 *
 * Pure Canvas2D routines consumed by `videoExportEngine.ts`. The Stage renders
 * the same geometry through SVG (`RevealOverlay.tsx`) from the same helpers in
 * `primitives.ts`, so preview and MP4 export agree. All coordinates are
 * box-local: x in -bw/2..bw/2, y in -bh/2..bh/2.
 */

import {
  convergeFieldTokens,
  frameDecorationGeometry,
  thermalHeatColor,
  thermalStippleDots,
  type FrameDecoration,
} from './primitives';

export function paintFrameDecorationCanvas(
  ctx: CanvasRenderingContext2D,
  kind: FrameDecoration,
  bw: number,
  bh: number
): void {
  if (kind === 'none' || bw <= 0 || bh <= 0) return;
  const geo = frameDecorationGeometry(kind);
  const X = (u: number): number => (u - 0.5) * bw;
  const Y = (v: number): number => (v - 0.5) * bh;
  const unit = Math.max(1, Math.min(bw, bh));
  ctx.save();
  if (kind === 'selectionHandles') {
    ctx.strokeStyle = '#0D99FF';
    ctx.lineWidth = Math.max(1, unit * 0.006);
    ctx.strokeRect(-bw / 2, -bh / 2, bw, bh);
    ctx.fillStyle = '#FFFFFF';
    for (const h of geo.handles) {
      const s = h.size * bw;
      ctx.fillRect(X(h.u) - s / 2, Y(h.v) - (s * (bw / Math.max(1, bh))) / 2, s, s * (bw / Math.max(1, bh)));
      ctx.strokeRect(X(h.u) - s / 2, Y(h.v) - (s * (bw / Math.max(1, bh))) / 2, s, s * (bw / Math.max(1, bh)));
    }
  } else if (kind === 'cornerRegistrationDots') {
    ctx.fillStyle = '#111111';
    for (const d of geo.dots) {
      ctx.beginPath();
      ctx.arc(X(d.u), Y(d.v), Math.max(1, d.r * bw), 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    ctx.strokeStyle = 'rgba(17,17,17,0.85)';
    ctx.lineWidth = Math.max(1, unit * 0.005);
    ctx.beginPath();
    for (const t of geo.ticks) {
      ctx.moveTo(X(t.x1), Y(t.y1));
      ctx.lineTo(X(t.x2), Y(t.y2));
    }
    ctx.stroke();
  }
  ctx.restore();
}

export function paintRevealEffectCanvas(
  ctx: CanvasRenderingContext2D,
  effect: 'none' | 'thermalDiffusion' | 'convergeField',
  layerId: string,
  seed: number,
  bw: number,
  bh: number,
  progress: number
): void {
  if (effect === 'none' || bw <= 0 || bh <= 0) return;
  const X = (u: number): number => (u - 0.5) * bw;
  const Y = (v: number): number => (v - 0.5) * bh;
  ctx.save();
  if (effect === 'thermalDiffusion') {
    const dots = thermalStippleDots(layerId, seed, 140, progress);
    for (const dot of dots) {
      if (dot.alpha <= 0.01) continue;
      ctx.save();
      ctx.globalAlpha *= Math.min(1, dot.alpha);
      ctx.fillStyle = thermalHeatColor(dot.heat);
      ctx.beginPath();
      ctx.arc(X(dot.u), Y(dot.v), Math.max(0.5, dot.r * bw), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else {
    const tokens = convergeFieldTokens(layerId, seed, 28, progress);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const tok of tokens) {
      if (tok.alpha <= 0.02) continue;
      ctx.save();
      ctx.globalAlpha *= tok.alpha;
      ctx.font = `600 ${Math.max(6, tok.size * bw)}px ui-monospace, monospace`;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(tok.glyph, X(tok.u), Y(tok.v));
      ctx.restore();
    }
  }
  ctx.restore();
}
