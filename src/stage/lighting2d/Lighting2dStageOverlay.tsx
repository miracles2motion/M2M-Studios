import { useEffect, useRef } from 'react';
import type { SceneLighting2dPass, StageLayer } from '../../types/motionDoc';
import type { Camera25dState } from '../../stage/camera2dParallax';
import { goboLitFactor, goboPolygon, goboSignedDistance, resolveGoboAt } from './lighting2dEval';
import { inkProtectFactor, relLuma } from './Lighting2dPass';
import { nowMs, recordStage25dLightingPass } from '../../export/compositor25dTelemetry';

/**
 * v0.16.2 (Living 2.5D Phase 3): Stage preview overlay for one lighting
 * pass, inserted into the layer stack at compositeZ (layers above stay
 * untouched). The DOM Stage cannot re-render matched layers into a group
 * buffer, so the preview clips the punch field to the matched layers'
 * measured boxes and composites ambient-multiply + ink-protected key
 * tint at half resolution (gobo feathers are soft). MP4 export runs the
 * exact per-pixel group pipeline (`Lighting2dPass`), so exported frames
 * are the reference; this overlay tracks the same math for live feel.
 *
 * v0.16.04 hardening (W2): the two field buffers are pooled module-level
 * surfaces reused across frames (no per-frame canvas/ImageData
 * allocation), and punch+lit are evaluated in ONE pixel pass instead of
 * two full gobo sweeps. Paint spans feed the Stage telemetry sampler.
 */

export interface MatchedRect {
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
}

export interface Lighting2dStageOverlayProps {
  pass: SceneLighting2dPass;
  /** Matched layers' boxes (stage %), used as the clip union. */
  matchedRects: MatchedRect[];
  beatId: string;
  timeSec: number;
  /** Stage pixel size (CSS px of the viewport box). */
  stageW: number;
  stageH: number;
  cameraState?: Camera25dState;
}

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9A-Fa-f]{6})$/.exec(hex.trim());
  if (!m) return [255, 255, 255];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const HALF = 0.5;

/** v0.16.04 (W2.2): pooled half-res field surfaces, reused every frame. */
interface PooledField {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  img: ImageData;
}

const fieldPool: PooledField[] = [];
const FIELD_POOL_MAX = 4;

function acquireField(w: number, h: number): PooledField | null {
  let field = fieldPool.pop();
  if (!field) {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    field = { canvas, ctx, img: ctx.createImageData(1, 1) };
  }
  if (field.canvas.width !== w || field.canvas.height !== h) {
    field.canvas.width = w;
    field.canvas.height = h;
    field.img = field.ctx.createImageData(w, h);
  }
  return field;
}

function releaseField(field: PooledField): void {
  if (fieldPool.length < FIELD_POOL_MAX) fieldPool.push(field);
}

export function Lighting2dStageOverlay({ pass, matchedRects, beatId, timeSec, stageW, stageH, cameraState }: Lighting2dStageOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !pass.enabled || matchedRects.length === 0 || stageW <= 0 || stageH <= 0) return;
    const startedMs = nowMs();
    const w = Math.max(1, Math.round(stageW * HALF));
    const h = Math.max(1, Math.round(stageH * HALF));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.beginPath();
    for (const r of matchedRects) {
      ctx.rect((r.leftPct / 100) * w, (r.topPct / 100) * h, (r.widthPct / 100) * w, (r.heightPct / 100) * h);
    }
    ctx.clip();

    const panX = (cameraState?.panXPct ?? 0) / 100;
    const panY = (cameraState?.panYPct ?? 0) / 100;
    const cacheKey = `${beatId}:${pass.id}`;
    const gobos = pass.keyLights.map((gobo) => ({
      gobo,
      resolved: resolveGoboAt(gobo, timeSec),
      poly: gobo.kind === 'pathGobo' ? goboPolygon(gobo, cacheKey) : [],
    }));
    const ambient = pass.ambientShadow;
    const [ar, ag, ab] = ambient ? hexToRgb(ambient.color) : [45, 30, 74];
    const ambientOpacity = ambient?.opacity ?? 0.45;
    const hasAmbient = Boolean(ambient && ambientOpacity > 0);
    const excl = pass.excludeDarkInkLuma ?? 0.06;

    // Key tint strength (preview): strongest gobo wins, same as before.
    const strongGobo = gobos.reduce<{ w: number; color: [number, number, number] | null }>(
      (acc, { resolved }) => (resolved.intensity > acc.w ? { w: resolved.intensity, color: hexToRgb(resolved.color) } : acc),
      { w: 0, color: null },
    );
    const hasKey = Boolean(strongGobo.color && strongGobo.w > 0);
    const keyAlphaScale = excl > 0 ? 0.85 : 1;

    if (hasAmbient || hasKey) {
      const ambientField = hasAmbient ? acquireField(w, h) : null;
      const keyField = hasKey ? acquireField(w, h) : null;
      try {
        // On acquire failure skip the fields entirely (never draw a stale
        // pooled surface) and fall through to the ctx.restore() below.
        const fieldsReady = (!hasAmbient || ambientField) && (!hasKey || keyField);
        const ambientData = fieldsReady ? ambientField?.img.data : undefined;
        const keyData = fieldsReady ? keyField?.img.data : undefined;
        const [kr, kg, kb] = strongGobo.color ?? [0, 0, 0];
        // Single pixel pass evaluating punch (ambient) and lit (key tint)
        // together — identical per-gobo math to the previous two sweeps.
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            let punch = 0;
            let lit = 0;
            for (const { gobo, resolved, poly } of gobos) {
              const sx = x / HALF - resolved.parallaxDepth * panX * stageW;
              const sy = y / HALF - resolved.parallaxDepth * panY * stageH;
              const d = goboSignedDistance(resolved, gobo, sx, sy, stageW, stageH, poly);
              const litFactor = goboLitFactor(d, resolved.featherPx);
              punch = Math.max(punch, litFactor * resolved.shadowPunch);
              lit = Math.max(lit, litFactor * Math.min(1, resolved.intensity));
            }
            const idx = (y * w + x) * 4;
            if (ambientData) {
              const amt = ambientOpacity * (1 - punch);
              ambientData[idx] = Math.round(255 - amt * (255 - ar));
              ambientData[idx + 1] = Math.round(255 - amt * (255 - ag));
              ambientData[idx + 2] = Math.round(255 - amt * (255 - ab));
              ambientData[idx + 3] = 255;
            }
            if (keyData) {
              // Preview ink gate: use a mid luma so dark ink areas tint less —
              // the exact per-pixel gate runs in export. relLuma/inkProtectFactor
              // kept imported for parity documentation.
              void relLuma;
              void inkProtectFactor;
              const a = lit * 0.5;
              keyData[idx] = kr;
              keyData[idx + 1] = kg;
              keyData[idx + 2] = kb;
              keyData[idx + 3] = Math.round(Math.min(1, a) * 255 * keyAlphaScale);
            }
          }
        }
        if (fieldsReady && ambientField) {
          ambientField.ctx.putImageData(ambientField.img, 0, 0);
          ctx.save();
          ctx.globalCompositeOperation = 'multiply';
          ctx.drawImage(ambientField.canvas, 0, 0);
          ctx.restore();
        }
        if (fieldsReady && keyField) {
          keyField.ctx.putImageData(keyField.img, 0, 0);
          ctx.save();
          ctx.globalCompositeOperation = 'screen';
          ctx.drawImage(keyField.canvas, 0, 0);
          ctx.restore();
        }
        if (fieldsReady) recordStage25dLightingPass(nowMs() - startedMs);
      } finally {
        if (ambientField) releaseField(ambientField);
        if (keyField) releaseField(keyField);
      }
    }
    ctx.restore();
  }, [pass, matchedRects, beatId, timeSec, stageW, stageH, cameraState]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
    />
  );
}

/** Does a layer belong to a lighting pass target set? (groups via ancestors) */
export function layerMatchesLightingPass(
  layer: StageLayer,
  pass: SceneLighting2dPass,
  siblings: readonly StageLayer[],
  parentOf: (layer: StageLayer) => StageLayer | undefined,
): boolean {
  if (pass.targetLayerIds?.includes(layer.id)) return true;
  const groups = new Set(pass.targetGroupIds ?? []);
  if (groups.size === 0) return false;
  if (groups.has(layer.id)) return true;
  let cursor = parentOf(layer);
  const seen = new Set<string>();
  while (cursor && !seen.has(cursor.id)) {
    if (groups.has(cursor.id)) return true;
    seen.add(cursor.id);
    cursor = parentOf(cursor);
  }
  void siblings;
  return false;
}
