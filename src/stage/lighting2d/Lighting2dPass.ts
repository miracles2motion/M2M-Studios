import type { SceneLighting2dPass } from '../../types/motionDoc';
import type { Camera25dState } from '../camera2dParallax';
import { goboLitFactor, goboPolygon, goboSignedDistance, resolveGoboAt } from './lighting2dEval';

/**
 * v0.16.2 (Living 2.5D Phase 3): group cel-lighting compositing (Canvas2D
 * reference implementation). The pass operates on a single premultiplied
 * group buffer: ambient shadow multiply everywhere the light is blocked,
 * per-key key-colour blend weighted by lit*intensity*inkProtect, SDF rim
 * light sampled from the group's alpha, inner occlusion darkening deep
 * interiors. Ink protection keeps dark linework (#0C0815 hero ink) from
 * lifting: dark pixels receive almost no key tint. Every pixel is a pure
 * function of (scene, beat lighting2d, timeSec, camera pan) — the WebGL
 * pass mirrors this math exactly for interactive playback.
 */

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9A-Fa-f]{6})$/.exec(hex.trim());
  if (!m) return [255, 255, 255];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function relLuma(r: number, g: number, b: number): number {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

export function inkProtectFactor(luma: number, excludeDarkInkLuma: number): number {
  const lo = excludeDarkInkLuma * 0.5;
  const hi = Math.max(lo + 1e-6, excludeDarkInkLuma * 1.6);
  const t = Math.min(1, Math.max(0, (luma - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

export interface Lighting2dApplyOptions {
  cameraState?: Camera25dState;
  /** Content key for the gobo polygon cache (beat id + pass id). */
  cacheKey?: string;
  /** Optional CPU sampler for the WebGL telemetry path; unused here. */
  pixelRatio?: number;
}

/**
 * Apply one lighting pass in-place to a group ImageData-sized buffer area
 * of `ctx` (which must already contain the matched layers' compositing at
 * full stage size). Operates per-pixel: ambient multiply is blocked by the
 * key punch (shadow pools stay shadowed), key light is ink-protected.
 */
export function applyLighting2dToContext(
  ctx: CanvasRenderingContext2D,
  pass: SceneLighting2dPass,
  stageW: number,
  stageH: number,
  tSec: number,
  opts: Lighting2dApplyOptions = {},
): void {
  if (!pass.enabled || stageW <= 0 || stageH <= 0) return;
  let img: ImageData;
  try {
    img = ctx.getImageData(0, 0, stageW, stageH);
  } catch {
    return;
  }
  const data = img.data;
  const panX = (opts.cameraState?.panXPct ?? 0) / 100;
  const panY = (opts.cameraState?.panYPct ?? 0) / 100;
  const cacheKey = opts.cacheKey ?? `${pass.id}`;

  const resolvedGobos = pass.keyLights.map((gobo) => ({
    gobo,
    resolved: resolveGoboAt(gobo, tSec),
    poly: gobo.kind === 'pathGobo' ? goboPolygon(gobo, cacheKey) : [],
  }));
  const ambient = pass.ambientShadow;
  const [ar, ag, ab] = ambient ? hexToRgb(ambient.color) : [45, 30, 74];
  const ambientOpacity = ambient?.opacity ?? 0.45;
  const ambientMultiply = !ambient || ambient.blendMode === 'multiply';
  const rim = pass.rimLight;
  const [rr, rg, rb] = rim ? hexToRgb(rim.color) : [255, 240, 230];
  const occl = pass.innerOcclusion;
  const [or_, og, ob] = occl ? hexToRgb(occl.color) : [20, 11, 38];
  const excl = pass.excludeDarkInkLuma ?? 0.06;

  const rimDirX = rim ? Math.cos(((rim.angleDeg + 90) * Math.PI) / 180) : 0;
  const rimDirY = rim ? Math.sin(((rim.angleDeg + 90) * Math.PI) / 180) : 0;
  const rimRadius = rim?.enabled ? Math.max(1, rim.widthPx ?? 3) : 0;
  const blurSteps = rim?.enabled ? Math.max(1, Math.round((rim.blurPx ?? 1.5) / 2)) : 0;

  const alphaAt = (x: number, y: number) => {
    const cx = Math.min(stageW - 1, Math.max(0, x));
    const cy = Math.min(stageH - 1, Math.max(0, y));
    return data[(cy * stageW + cx) * 4 + 3] / 255;
  };

  for (let y = 0; y < stageH; y++) {
    for (let x = 0; x < stageW; x++) {
      const idx = (y * stageW + x) * 4;
      const a0 = data[idx + 3];
      if (a0 === 0) continue;
      const alpha = a0 / 255;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const luma = relLuma(r, g, b);

      let punch = 0;
      let keyTint: [number, number, number] | null = null;
      let keyWeight = 0;
      for (const { gobo, resolved, poly } of resolvedGobos) {
        const depth = resolved.parallaxDepth;
        const sx = x - depth * panX * stageW;
        const sy = y - depth * panY * stageH;
        const d = goboSignedDistance(resolved, gobo, sx, sy, stageW, stageH, poly);
        const lit = goboLitFactor(d, resolved.featherPx);
        punch = Math.max(punch, lit * resolved.shadowPunch);
        const [kr, kg, kb] = hexToRgb(resolved.color);
        const w = lit * resolved.intensity;
        if (w > keyWeight) {
          keyWeight = w;
          keyTint = [kr, kg, kb];
        }
      }

      let nr = r;
      let ng = g;
      let nb = b;

      // Ambient shadow: multiply color blended by ambientOpacity * (1 - punch).
      if (ambient && ambientOpacity > 0) {
        const amt = ambientOpacity * (1 - punch) * alpha;
        if (ambientMultiply) {
          nr *= 1 - amt + amt * (ar / 255);
          ng *= 1 - amt + amt * (ag / 255);
          nb *= 1 - amt + amt * (ab / 255);
        } else {
          nr += (ar - nr) * amt;
          ng += (ag - ng) * amt;
          nb += (ab - nb) * amt;
        }
      }

      // Key light: ink-protected tint/screen weighted by lit * intensity.
      const inkP = inkProtectFactor(luma, excl);
      const kw = Math.min(1, keyWeight) * inkP * alpha;
      if (keyTint && kw > 0) {
        const [kr, kg, kb] = keyTint;
        nr += (kr - nr) * kw * 0.85;
        ng += (kg - ng) * kw * 0.85;
        nb += (kb - nb) * kw * 0.85;
      }

      // Inner occlusion: darken where 8-tap min alpha around radius is high.
      if (occl?.enabled) {
        const radius = Math.max(1, Math.round(occl.radiusPx ?? 8));
        let minA = 1;
        for (let k = 0; k < 8; k++) {
          const ang = (k / 8) * Math.PI * 2;
          minA = Math.min(minA, alphaAt(x + Math.round(Math.cos(ang) * radius), y + Math.round(Math.sin(ang) * radius)));
        }
        const interior = minA > 0.85 ? (occl.opacity ?? 0.32) : 0;
        if (interior > 0) {
          nr += (or_ - nr) * interior * alpha;
          ng += (og - ng) * interior * alpha;
          nb += (ob - nb) * interior * alpha;
        }
      }

      // Rim light: alpha gradient toward the light direction, ring outside.
      if (rim?.enabled && rimRadius > 0) {
        const taps = 5;
        let outside = 0;
        for (let k = 0; k < taps; k++) {
          const t = (k / (taps - 1) - 0.5) * 2;
          const bx = x + Math.round(rimDirX * rimRadius * t);
          const by = y + Math.round(rimDirY * rimRadius * t);
          const here = alphaAt(bx, by);
          const ahead = alphaAt(bx + Math.round(rimDirX * rimRadius), by + Math.round(rimDirY * rimRadius));
          if (here < 0.5 && ahead >= 0.5) outside = Math.max(outside, 1 - here);
        }
        const rimAmt = outside * (rim.opacity ?? 0.75) * inkProtectFactor(luma, excl);
        if (rimAmt > 0) {
          const blurAmt = Math.min(1, rimAmt * (1 - Math.min(0.6, blurSteps * 0.08)));
          nr += (rr - nr) * blurAmt;
          ng += (rg - ng) * blurAmt;
          nb += (rb - nb) * blurAmt;
        }
      }

      data[idx] = Math.min(255, Math.max(0, nr));
      data[idx + 1] = Math.min(255, Math.max(0, ng));
      data[idx + 2] = Math.min(255, Math.max(0, nb));
    }
  }
  ctx.putImageData(img, 0, 0);
}
