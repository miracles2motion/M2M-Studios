import { useEffect, useRef, useState } from 'react';
import type { StageLayer } from '../../types/motionDoc';
import type { Camera25dState } from '../camera2dParallax';
import { evaluateRig2dState } from '../../rig2d/rig2dEval';
import { paintRig2dToCanvas } from '../../rig2d/rig2dCanvasRenderer';
import { getRig2dWebGLRenderer } from './Rig2dWebGLRenderer';
import { nowMs, recordStage25dRigPaint } from '../../export/compositor25dTelemetry';

/**
 * v0.16.1 (Living 2.5D Phase 2): Stage canvas for `kind: 'rig2d'` layers.
 * Fills the layer box and repaints from the shared rig evaluator on every
 * (layer, timeSec, audioLevel, camera) change — preferring the pooled-
 * context WebGL renderer, falling back to the Canvas2D reference path
 * headlessly. The DOM layer transform (placement/anchor/rotation/camera
 * plane) is applied by the parent, so Stage, showcase and export poses
 * agree by construction.
 *
 * v0.16.04 hardening (W1/W2/W6): a ResizeObserver invalidates the paint
 * whenever the measured box arrives or changes; preview buffers are
 * capped to a 1080p envelope (`stage25dPreviewSize`) instead of
 * box×full-DPR; paint spans feed the Stage compositor25d telemetry
 * sampler.
 *
 * v0.16.05 fix (P0): the Stage layer frame sizes leaf layers by width
 * only — height derives from in-flow content. An absolutely-positioned
 * canvas contributes zero height, so the frame collapses to 0px tall and
 * the v0.16.04 parent measure read clientHeight 0 forever: the paint
 * effect early-returned on every frame and the rig never appeared on
 * Live Stage (Export, which sizes its own buffers, was unaffected). The
 * CSS box now falls back to the rig viewBox aspect when the parent
 * reports no height (mirroring how SVG vector layers derive height),
 * and the canvas carries that explicit pixel height. Parents that DO
 * report a height (Rig2dStudio's sized viewport) are measured as before.
 */

export interface Rig2dStageLayerViewProps {
  layer: StageLayer;
  timeSec: number;
  audioLevel?: number;
  camera25d?: Camera25dState;
  /** Studio preview overrides (Rig2dStudio sliders) — win over authored values. */
  paramOverrides?: Readonly<Record<string, number>>;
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

/**
 * v0.16.05 (P0): effective CSS box for the rig canvas. A measured parent
 * height wins; a collapsed (0-height) parent with a real width derives
 * height from the rig viewBox aspect — the same way an in-flow SVG gets
 * its height from its intrinsic ratio. Both zero stays zero (pre-layout;
 * the ResizeObserver repaints once layout lands).
 */
export function rig2dStageCssBox(
  parentW: number,
  parentH: number,
  viewBox: readonly [number, number],
): { w: number; h: number } {
  const w = Number.isFinite(parentW) && parentW > 0 ? parentW : 0;
  if (Number.isFinite(parentH) && parentH > 0) return { w, h: parentH };
  if (w <= 0) return { w: 0, h: 0 };
  const [vw, vh] = viewBox;
  const aspect = Number.isFinite(vw) && Number.isFinite(vh) && vw > 0 && vh > 0 ? vh / vw : 1;
  return { w, h: w * aspect };
}

export function Rig2dStageLayerView({ layer, timeSec, audioLevel = 0, camera25d, paramOverrides }: Rig2dStageLayerViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scratchRef = useRef<HTMLCanvasElement | null>(null);
  const overrideKey = paramOverrides ? JSON.stringify(paramOverrides) : '';
  const viewBox = layer.meshRig2d?.viewBox ?? ([100, 100] as readonly [number, number]);
  const viewBoxKey = `${viewBox[0]}x${viewBox[1]}`;
  const [boxCss, setBoxCss] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  // v0.16.05 (P0): measure through `rig2dStageCssBox` so a Stage leaf-layer
  // frame that collapsed to 0 height still yields a paintable box. The
  // ResizeObserver watches the parent (width drives the derived height);
  // the canvas itself is also observed so its own CSS-size changes (e.g.
  // studio viewport resize with a sized parent) repaint too.
  useEffect(() => {
    const canvas = canvasRef.current;
    const parent = canvas?.parentElement;
    if (!canvas || !parent || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const next = rig2dStageCssBox(parent.clientWidth || 0, parent.clientHeight || 0, viewBox);
      setBoxCss((prev) => (prev.w === next.w && prev.h === next.h ? prev : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    observer.observe(canvas);
    return () => observer.disconnect();
    // viewBox identity changes with the layer; key on its dimensions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewBoxKey]);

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

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        // Explicit measured height: with a collapsed Stage frame the
        // percentage height would resolve to 0 and the painted buffer
        // would display at zero size even though the paint ran.
        height: boxCss.h > 0 ? `${Math.round(boxCss.h)}px` : '100%',
        pointerEvents: 'none',
      }}
    />
  );
}
