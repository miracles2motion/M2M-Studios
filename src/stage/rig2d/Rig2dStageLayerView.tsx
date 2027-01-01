import { useEffect, useRef, useState } from 'react';
import type { StageLayer } from '../../types/motionDoc';
import type { Camera25dState } from '../camera2dParallax';
import { evaluateRig2dState } from '../../rig2d/rig2dEval';
import { paintRig2dToCanvas } from '../../rig2d/rig2dCanvasRenderer';
import { getRig2dWebGLRenderer } from './Rig2dWebGLRenderer';
import { nowMs, recordStage25dRigPaint } from '../../export/compositor25dTelemetry';

/**
 * v0.16.1 (Living 2.5D Phase 2): Stage canvas for `kind: 'rig2d'` layers.
 * Fills the layer box (100% × 100%, like VectorGraphic) and repaints from
 * the shared rig evaluator on every (layer, timeSec, audioLevel, camera)
 * change — preferring the pooled-context WebGL renderer, falling back to
 * the Canvas2D reference path headlessly. The DOM layer transform
 * (placement/anchor/rotation/camera plane) is applied by the parent, so
 * Stage, showcase and export poses agree by construction.
 *
 * v0.16.04 hardening (W1/W2/W6): a ResizeObserver invalidates the paint
 * whenever the measured box arrives or changes (a pre-layout 0×0 measure
 * must never stick blank at t=0); preview buffers are capped to a 1080p
 * envelope (`stage25dPreviewSize`) instead of box×full-DPR; paint spans
 * feed the Stage compositor25d telemetry sampler.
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

export function Rig2dStageLayerView({ layer, timeSec, audioLevel = 0, camera25d, paramOverrides }: Rig2dStageLayerViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scratchRef = useRef<HTMLCanvasElement | null>(null);
  const overrideKey = paramOverrides ? JSON.stringify(paramOverrides) : '';
  const [resizeTick, setResizeTick] = useState(0);
  const measuredRef = useRef({ w: 0, h: 0 });

  // v0.16.04 (W1.1): repaint on box arrival/resize. The paint effect below
  // early-returns on a 0×0 measure; without this invalidation a rig first
  // painted before layout (or after a viewport resize while paused) would
  // stay blank until the playhead next moved.
  useEffect(() => {
    const canvas = canvasRef.current;
    const parent = canvas?.parentElement;
    if (!canvas || !parent || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const w = parent.clientWidth || 0;
      const h = parent.clientHeight || 0;
      if (w !== measuredRef.current.w || h !== measuredRef.current.h) {
        measuredRef.current = { w, h };
        setResizeTick((tick) => tick + 1);
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !layer.meshRig2d) return;
    const parent = canvas.parentElement;
    const boxW = parent?.clientWidth ?? canvas.clientWidth ?? 0;
    const boxH = parent?.clientHeight ?? canvas.clientHeight ?? 0;
    if (boxW <= 0 || boxH <= 0) return;
    const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    const { width: targetW, height: targetH } = stage25dPreviewSize(boxW, boxH, dpr);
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
  }, [layer, timeSec, audioLevel, camera25d, overrideKey, resizeTick]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
    />
  );
}
