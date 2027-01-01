import { useEffect, useRef, useState } from 'react';
import type { StageLayer } from '../../types/motionDoc';
import type { Camera25dState } from '../camera2dParallax';
import { evaluateRig2dState } from '../../rig2d/rig2dEval';
import { paintRig2dToCanvas } from '../../rig2d/rig2dCanvasRenderer';
import { getRig2dWebGLRenderer } from './Rig2dWebGLRenderer';
import { nowMs, recordStage25dRigPaint } from '../../export/compositor25dTelemetry';

/**
 * v0.16.1 (Living 2.5D Phase 2): Stage canvas for `kind: 'rig2d'` layers.
 * Repaints from the shared rig evaluator on every (layer, timeSec,
 * audioLevel, camera) change — preferring the pooled-context WebGL
 * renderer, falling back to the Canvas2D reference path headlessly. The
 * DOM layer transform (placement/anchor/rotation/camera plane) is
 * applied by the parent frame, so Stage, showcase and export poses agree
 * by construction.
 *
 * v0.16.04 hardening (W1/W2/W6): ResizeObserver repaint so a pre-layout
 * measure never sticks blank; preview buffers capped to a 1080p envelope
 * (`stage25dPreviewSize`); paint spans feed Stage telemetry.
 *
 * v0.16.05 fix (P0): the Stage leaf-layer frame sizes by width only —
 * height derives from in-flow content. The old absolutely-positioned
 * canvas contributed zero height, the frame collapsed to 0px, and the
 * parent measure read clientHeight 0 forever: the rig never painted on
 * Live Stage (Export, which sizes its own buffers, always worked).
 *
 * v0.16.06 framing parity: the canvas is now IN FLOW with a viewBox
 * `aspect-ratio` (× heightScale), exactly like SVG vector layers — the
 * frame gains the rig box's real height, so anchor translation
 * (`translate(-anchorX%, -anchorY%)`), transform-origin pivots, DOF
 * filter regions and selection outlines all behave as in Export, whose
 * rig dest box is `bw × (rvh/rvw) × heightScale` centred on the anchor.
 * `fillParent` restores the absolute-fill behaviour for sized parents
 * (Rig2dStudio's tuning viewport + cage overlay alignment).
 */

export interface Rig2dStageLayerViewProps {
  layer: StageLayer;
  timeSec: number;
  audioLevel?: number;
  camera25d?: Camera25dState;
  /** Studio preview overrides (Rig2dStudio sliders) — win over authored values. */
  paramOverrides?: Readonly<Record<string, number>>;
  /**
   * Fill the parent box absolutely (Rig2dStudio's sized viewport).
   * Default (Stage): in-flow aspect-ratio box, Export-parity framing.
   */
  fillParent?: boolean;
}

/**
 * v0.16.04 (W2.3): live-preview buffer size for a CSS box at `dpr`, capped
 * to a 1920×1080 envelope (long edge ≤ 1920, short edge ≤ 1080) so a large
 * desktop Stage never allocates 4K offscreen surfaces per layer. Export
 * and storyboard keep full native resolution — this cap is Stage-only.
 */
export function stage25dPreviewSize(boxW: number, boxH: number, dpr: number): { width: number; height: number } {
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const rawW = Math.max(1, Math.round(Math.max(0, boxW) * safeDpr));
  const rawH = Math.max(1, Math.round(Math.max(0, boxH) * safeDpr));
  const longEdge = Math.max(rawW, rawH);
  const shortEdge = Math.min(rawW, rawH);
  const scale = Math.min(1, 1920 / Math.max(1, longEdge), 1080 / Math.max(1, shortEdge));
  return { width: Math.max(1, Math.round(rawW * scale)), height: Math.max(1, Math.round(rawH * scale)) };
}

export interface Rig2dStageCssBox {
  w: number;
  h: number;
  /** True when the parent reported no usable height and `h` was derived. */
  collapsed: boolean;
}

/**
 * v0.16.05 (P0) / v0.16.06: effective CSS box for the rig canvas in
 * `fillParent` mode. A measured parent height wins; a collapsed parent
 * derives height as Export does — `w × (vh/vw) × heightScale`. A
 * near-zero parent height (≤2px of chrome) counts as collapsed.
 */
export function rig2dStageCssBox(
  parentW: number,
  parentH: number,
  viewBox: readonly [number, number],
  heightScale = 1,
): Rig2dStageCssBox {
  const w = Number.isFinite(parentW) && parentW > 0 ? parentW : 0;
  if (Number.isFinite(parentH) && parentH > 2) return { w, h: parentH, collapsed: false };
  if (w <= 0) return { w: 0, h: 0, collapsed: true };
  const [vw, vh] = viewBox;
  const aspect = Number.isFinite(vw) && Number.isFinite(vh) && vw > 0 && vh > 0 ? vh / vw : 1;
  const hs = Number.isFinite(heightScale) && heightScale > 0 ? heightScale : 1;
  return { w, h: w * aspect * hs, collapsed: true };
}

/**
 * v0.16.06: vertical canvas offset inside a collapsed `fillParent`
 * frame — the frame transform anchors via `translate(-anchorY ×
 * frameHeight)` which vanishes at height 0, so compensate that exact
 * term. (The default in-flow mode needs no compensation: the frame has
 * real height and the transform applies verbatim.)
 */
export function rig2dStageCanvasTopOffset(box: Rig2dStageCssBox, anchorY: number): number {
  if (!box.collapsed || box.h <= 0) return 0;
  const clamped = Number.isFinite(anchorY) ? Math.min(2, Math.max(-1, anchorY)) : 0.5;
  return -clamped * box.h;
}

export function Rig2dStageLayerView({ layer, timeSec, audioLevel = 0, camera25d, paramOverrides, fillParent = false }: Rig2dStageLayerViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scratchRef = useRef<HTMLCanvasElement | null>(null);
  const overrideKey = paramOverrides ? JSON.stringify(paramOverrides) : '';
  const viewBox = layer.meshRig2d?.viewBox ?? ([100, 100] as readonly [number, number]);
  const viewBoxKey = `${viewBox[0]}x${viewBox[1]}`;
  const heightScale = layer.heightScale ?? 1;
  const [boxCss, setBoxCss] = useState<Rig2dStageCssBox>({ w: 0, h: 0, collapsed: true });

  // Measure the box the BUFFER must cover: the canvas itself in in-flow
  // mode (its aspect-ratio height is layout truth), the parent in
  // fillParent mode (CSS height is forced to the measured box there).
  // ResizeObserver on both elements repaints on any size arrival/change.
  useEffect(() => {
    const canvas = canvasRef.current;
    const parent = canvas?.parentElement;
    if (!canvas || !parent || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      let next: Rig2dStageCssBox;
      if (fillParent) {
        next = rig2dStageCssBox(parent.clientWidth || 0, parent.clientHeight || 0, viewBox, heightScale);
      } else {
        const w = canvas.clientWidth || 0;
        const h = canvas.clientHeight || 0;
        next = w > 0 && h > 0
          ? { w, h, collapsed: false }
          : rig2dStageCssBox(parent.clientWidth || 0, parent.clientHeight || 0, viewBox, heightScale);
      }
      setBoxCss((prev) => (prev.w === next.w && prev.h === next.h && prev.collapsed === next.collapsed ? prev : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    observer.observe(canvas);
    return () => observer.disconnect();
    // viewBox identity changes with the layer; key on its dimensions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewBoxKey, heightScale, fillParent]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !layer.meshRig2d) return;
    if (boxCss.w <= 0 || boxCss.h <= 0) return;
    const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    const { width: targetW, height: targetH } = stage25dPreviewSize(boxCss.w, boxCss.h, dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const overrides = overrideKey ? (JSON.parse(overrideKey) as Record<string, number>) : undefined;
    const state = evaluateRig2dState(layer, timeSec, { audioLevel, cameraState: camera25d, paramOverrides: overrides });
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const startedMs = nowMs();
    ctx.clearRect(0, 0, targetW, targetH);

    const renderer = getRig2dWebGLRenderer();
    let painted = false;
    let partsDrawn = 0;
    try {
      if (!scratchRef.current) scratchRef.current = document.createElement('canvas');
      const scratch = scratchRef.current;
      const info = renderer.renderToCanvas(state, scratch, targetW, targetH);
      if (info.usedWebGL && info.drawnParts > 0) {
        ctx.drawImage(scratch, 0, 0);
        painted = true;
        partsDrawn = info.drawnParts;
      }
    } catch {
      painted = false;
    }
    if (!painted) {
      // Canvas2D reference path — also the W1 fallback when the pooled
      // WebGL2 context is lost/incomplete: the unlit rig always draws.
      const result = paintRig2dToCanvas(ctx, layer, timeSec, targetW, targetH, {
        audioLevel,
        cameraState: camera25d,
        paramOverrides: overrides,
      });
      partsDrawn = result.drawnParts;
    }
    recordStage25dRigPaint(partsDrawn, nowMs() - startedMs);
  }, [layer, timeSec, audioLevel, camera25d, overrideKey, boxCss]);

  const [vw, vh] = viewBox;
  const safeHs = Number.isFinite(heightScale) && heightScale > 0 ? heightScale : 1;
  const aspectCss = Number.isFinite(vw) && Number.isFinite(vh) && vw > 0 && vh > 0
    ? `${vw} / ${vh * safeHs}`
    : '1 / 1';

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={fillParent
        ? {
            position: 'absolute',
            top: boxCss.h > 0 ? `${Math.round(rig2dStageCanvasTopOffset(boxCss, layer.anchorY ?? 0.5))}px` : 0,
            left: 0,
            width: '100%',
            height: boxCss.h > 0 ? `${Math.round(boxCss.h)}px` : '100%',
            pointerEvents: 'none',
          }
        : {
            // In-flow like VectorGraphic's SVG: the frame derives its
            // height from this box, so anchor/pivot/filter/outline math
            // matches every other leaf layer and Export's rig dest box.
            position: 'relative',
            display: 'block',
            width: '100%',
            height: 'auto',
            aspectRatio: aspectCss,
            pointerEvents: 'none',
          }}
    />
  );
}
