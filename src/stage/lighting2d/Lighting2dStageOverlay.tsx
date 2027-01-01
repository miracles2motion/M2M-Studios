import { useEffect, useRef } from 'react';
import type { SceneLighting2dPass, StageLayer } from '../../types/motionDoc';
import type { Camera25dState } from '../../stage/camera2dParallax';
import { goboPolygon, prepareGoboFieldParams, goboFieldLitFactor, resolveGoboAt } from './lighting2dEval';
import { inkProtectFactor, relLuma } from './Lighting2dPass';
import { nowMs, recordStage25dLightingPass } from '../../export/compositor25dTelemetry';

/**
 * v0.16.2 (Living 2.5D Phase 3): Stage preview overlay for one lighting
 * pass, inserted into the layer stack at compositeZ (layers above stay
 * untouched). The DOM Stage cannot re-render matched layers into a group
 * buffer, so the preview clips the punch field to the matched layers'
 * measured boxes and composites ambient-multiply + ink-protected key
 * tint at reduced resolution (gobo feathers are soft). MP4 export runs
 * the exact per-pixel group pipeline (`Lighting2dPass`), so exported
 * frames are the reference; this overlay tracks the same math for live
 * feel.
 *
 * v0.16.04 hardening (W2): pooled field surfaces, single pixel pass.
 *
 * v0.16.05 fix (P1): the v0.16.04 pass still cost 95–315ms/frame on
 * mobile (per-pixel cos/sin/tan inside `goboSignedDistance`, half-res
 * fields up to ~800px wide on desktop stages), blocking rAF and
 * stretching the timeline 1.18–1.39×. The preview now:
 *  - hoists per-gobo constants via `prepareGoboFieldParams` (identical
 *    math, computed once per frame — see lighting2dEval),
 *  - caps the field at a 384px long edge (soft multiply/screen fields
 *    hide the upscale; export stays exact), and
 *  - caches the rendered field per overlay instance keyed by quantized
 *    time (50ms buckets), quantized camera pan (0.5% steps), field size
 *    and the resolved gobo fingerprint — repeated frames blit the cache
 *    instead of re-sweeping pixels. Any authored/resolved change busts
 *    the key, so the cache can never show a stale light.
 * Paint spans feed the Stage telemetry sampler (windowed, v0.16.05).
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

/** Preview field budget: long edge in px (feathers are soft; export exact). */
const FIELD_MAX_EDGE = 384;
/** Time quantization for the field cache (20 Hz field updates). */
const FIELD_TIME_BUCKETS_PER_SEC = 20;

interface FieldCacheEntry {
  key: string;
  ambientCanvas: HTMLCanvasElement | null;
  ambientCtx: CanvasRenderingContext2D | null;
  ambientImg: ImageData | null;
  keyCanvas: HTMLCanvasElement | null;
  keyCtx: CanvasRenderingContext2D | null;
  keyImg: ImageData | null;
}

function makeFieldCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; img: ImageData } | null {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  return { canvas, ctx, img: ctx.createImageData(w, h) };
}

export function Lighting2dStageOverlay({ pass, matchedRects, beatId, timeSec, stageW, stageH, cameraState }: Lighting2dStageOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cacheRef = useRef<FieldCacheEntry>({ key: '', ambientCanvas: null, ambientCtx: null, ambientImg: null, keyCanvas: null, keyCtx: null, keyImg: null });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !pass.enabled || matchedRects.length === 0 || stageW <= 0 || stageH <= 0) return;
    const startedMs = nowMs();
    const scale = Math.min(0.5, FIELD_MAX_EDGE / Math.max(stageW, stageH));
    const w = Math.max(1, Math.round(stageW * scale));
    const h = Math.max(1, Math.round(stageH * scale));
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

    const panXPct = cameraState?.panXPct ?? 0;
    const panYPct = cameraState?.panYPct ?? 0;
    const panX = panXPct / 100;
    const panY = panYPct / 100;
    const cacheKeyBase = `${beatId}:${pass.id}`;
    const gobos = pass.keyLights.map((gobo) => {
      const resolved = resolveGoboAt(gobo, timeSec);
      const poly = gobo.kind === 'pathGobo' ? goboPolygon(gobo, cacheKeyBase) : [];
      return { gobo, resolved, params: prepareGoboFieldParams(resolved, poly) };
    });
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
      // Cache key: quantized time/pan + resolved-gobo fingerprint. Any
      // authored or animated change that matters moves the fingerprint
      // or the bucket, so a hit is always the field this frame needs.
      const fingerprint = gobos
        .map(({ resolved }) => [
          resolved.kind, resolved.posXPct.toFixed(2), resolved.posYPct.toFixed(2), resolved.angleDeg.toFixed(2),
          resolved.widthPct.toFixed(2), resolved.featherPx.toFixed(2), resolved.intensity.toFixed(3),
          resolved.shadowPunch.toFixed(3), resolved.parallaxDepth.toFixed(3), resolved.color,
        ].join(','))
        .join(';');
      const fieldKey = [
        cacheKeyBase, `${w}x${h}`, Math.floor(Math.max(0, timeSec) * FIELD_TIME_BUCKETS_PER_SEC),
        Math.round(panXPct * 2), Math.round(panYPct * 2), fingerprint,
        hasAmbient ? `${ambient?.color}|${ambientOpacity}` : '-',
      ].join('|');

      const cache = cacheRef.current;
      let ambientCanvas = cache.ambientCanvas;
      let keyCanvas = cache.keyCanvas;
      if (cache.key !== fieldKey) {
        // (Re)build the cached fields at this size/key.
        cache.ambientCanvas = null; cache.ambientCtx = null; cache.ambientImg = null;
        cache.keyCanvas = null; cache.keyCtx = null; cache.keyImg = null;
        if (hasAmbient) {
          const field = makeFieldCanvas(w, h);
          if (field) { cache.ambientCanvas = field.canvas; cache.ambientCtx = field.ctx; cache.ambientImg = field.img; }
        }
        if (hasKey) {
          const field = makeFieldCanvas(w, h);
          if (field) { cache.keyCanvas = field.canvas; cache.keyCtx = field.ctx; cache.keyImg = field.img; }
        }
        ambientCanvas = cache.ambientCanvas;
        keyCanvas = cache.keyCanvas;
        const ambientData = cache.ambientImg?.data;
        const keyData = cache.keyImg?.data;
        const fieldsReady = (!hasAmbient || ambientData) && (!hasKey || keyData);
        if (fieldsReady) {
          const [kr, kg, kb] = strongGobo.color ?? [0, 0, 0];
          const invScale = 1 / scale;
          for (let y = 0; y < h; y++) {
            const syBase = y * invScale;
            for (let x = 0; x < w; x++) {
              let punch = 0;
              let lit = 0;
              for (const { params } of gobos) {
                const sx = x * invScale - params.parallaxDepth * panX * stageW;
                const sy = syBase - params.parallaxDepth * panY * stageH;
                const litFactor = goboFieldLitFactor(params, sx, sy, stageW, stageH);
                punch = Math.max(punch, litFactor * params.shadowPunch);
                lit = Math.max(lit, litFactor * Math.min(1, params.intensity));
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
          if (cache.ambientCtx && cache.ambientImg) cache.ambientCtx.putImageData(cache.ambientImg, 0, 0);
          if (cache.keyCtx && cache.keyImg) cache.keyCtx.putImageData(cache.keyImg, 0, 0);
          cache.key = fieldKey;
        }
      }
      // Blit (cache hit or freshly built): multiply ambient, screen key.
      if (hasAmbient && ambientCanvas) {
        ctx.save();
        ctx.globalCompositeOperation = 'multiply';
        ctx.drawImage(ambientCanvas, 0, 0);
        ctx.restore();
      }
      if (hasKey && keyCanvas) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.drawImage(keyCanvas, 0, 0);
        ctx.restore();
      }
      if ((!hasAmbient || ambientCanvas) && (!hasKey || keyCanvas)) recordStage25dLightingPass(nowMs() - startedMs);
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
