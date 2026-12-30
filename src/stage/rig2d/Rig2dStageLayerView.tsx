import { useEffect, useRef } from 'react';
import type { StageLayer } from '../../types/motionDoc';
import type { Camera25dState } from '../camera2dParallax';
import { evaluateRig2dState } from '../../rig2d/rig2dEval';
import { paintRig2dToCanvas } from '../../rig2d/rig2dCanvasRenderer';
import { getRig2dWebGLRenderer } from './Rig2dWebGLRenderer';

/**
 * v0.16.1 (Living 2.5D Phase 2): Stage canvas for `kind: 'rig2d'` layers.
 * Fills the layer box (100% × 100%, like VectorGraphic) and repaints from
 * the shared rig evaluator on every (layer, timeSec, audioLevel, camera)
 * change — preferring the pooled-context WebGL renderer, falling back to
 * the Canvas2D reference path headlessly. The DOM layer transform
 * (placement/anchor/rotation/camera plane) is applied by the parent, so
 * Stage, showcase and export poses agree by construction.
 */

export interface Rig2dStageLayerViewProps {
  layer: StageLayer;
  timeSec: number;
  audioLevel?: number;
  camera25d?: Camera25dState;
  /** Studio preview overrides (Rig2dStudio sliders) — win over authored values. */
  paramOverrides?: Readonly<Record<string, number>>;
}

export function Rig2dStageLayerView({ layer, timeSec, audioLevel = 0, camera25d, paramOverrides }: Rig2dStageLayerViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scratchRef = useRef<HTMLCanvasElement | null>(null);
  const overrideKey = paramOverrides ? JSON.stringify(paramOverrides) : '';

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !layer.meshRig2d) return;
    const parent = canvas.parentElement;
    const boxW = parent?.clientWidth ?? canvas.clientWidth ?? 0;
    const boxH = parent?.clientHeight ?? canvas.clientHeight ?? 0;
    if (boxW <= 0 || boxH <= 0) return;
    const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    const targetW = Math.max(1, Math.round(boxW * dpr));
    const targetH = Math.max(1, Math.round(boxH * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const overrides = overrideKey ? (JSON.parse(overrideKey) as Record<string, number>) : undefined;
    const state = evaluateRig2dState(layer, timeSec, { audioLevel, cameraState: camera25d, paramOverrides: overrides });
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, targetW, targetH);

    const renderer = getRig2dWebGLRenderer();
    let painted = false;
    try {
      if (!scratchRef.current) scratchRef.current = document.createElement('canvas');
      const scratch = scratchRef.current;
      const info = renderer.renderToCanvas(state, scratch, targetW, targetH);
      if (info.usedWebGL && info.drawnParts > 0) {
        ctx.drawImage(scratch, 0, 0);
        painted = true;
      }
    } catch {
      painted = false;
    }
    if (!painted) {
      paintRig2dToCanvas(ctx, layer, timeSec, targetW, targetH, {
        audioLevel,
        cameraState: camera25d,
        paramOverrides: overrides,
      });
    }
  }, [layer, timeSec, audioLevel, camera25d, overrideKey]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
    />
  );
}
