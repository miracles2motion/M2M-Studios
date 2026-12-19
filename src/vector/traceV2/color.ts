/**
 * Vector Trace Engine v2 — perceptual color utilities.
 *
 * OKLab distances are reported on the 0..100 "ΔE100" scale used throughout
 * the proposal thresholds (T_bg, T_aa, rare-color ΔE > 18, gradient span
 * ΔE < 6, …) so every constant reads exactly as specified.
 */

import { cssToOklab, oklabToCss, srgbToOklab, type Oklab } from '../oklab';

export type { Oklab };

/** sRGB bytes → OKLab. */
export function rgbToOklab(r: number, g: number, b: number): Oklab {
  return srgbToOklab({ r: r / 255, g: g / 255, b: b / 255 });
}

/** OKLab → `#rrggbb` hex. */
export function oklabToHex(lab: Oklab): string {
  return oklabToCss(lab);
}

/** Perceptual distance between two OKLab colors on the 0..100 ΔE scale. */
export function deltaE100(a: Oklab, b: Oklab): number {
  return Math.hypot(a.l - b.l, a.a - b.a, a.b - b.b) * 100;
}

export function hexToOklab(hex: string): Oklab {
  return cssToOklab(hex);
}

/** Distance between a raw RGB triple and a hex color, ΔE100 scale. */
export function rgbDeltaEToHex(r: number, g: number, b: number, hex: string): number {
  return deltaE100(rgbToOklab(r, g, b), hexToOklab(hex));
}

/** Parse `#rrggbb` (or `#rgb`) into bytes; null when unparseable. */
export function hexToRgb(hex: string): [number, number, number] | null {
  const raw = hex.trim().replace(/^#/, '');
  const full =
    raw.length === 3
      ? raw
          .split('')
          .map((c) => c + c)
          .join('')
      : raw.length === 6
        ? raw
        : null;
  if (!full || !/^[0-9a-fA-F]{6}$/.test(full)) return null;
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const byte = (v: number) => Math.min(255, Math.max(0, Math.round(v))).toString(16).padStart(2, '0');
  return `#${byte(r)}${byte(g)}${byte(b)}`;
}

/**
 * Deterministic linear plane fit `c(x, y) = c0 + ax·x + ay·y` per OKLab
 * channel over the given sample points (Stage 2 background field model).
 * Returns the fitted plane plus the RMSE in ΔE100 units.
 */
export interface RgbPlane {
  /** sRGB code-space intercept per channel [r, g, b]. */
  c0: [number, number, number];
  /** Slope along +x per channel. */
  ax: [number, number, number];
  /** Slope along +y per channel. */
  ay: [number, number, number];
  /** Residual RMSE measured in ΔE100 (perceptual, not code units). */
  rmse100: number;
}

/**
 * Least-squares plane over sRGB CODE values. Backgrounds and brand fills are
 * authored as linear sRGB ramps — in OKLab those curve through cbrt, so an
 * OKLab plane fit reports rmse ~11 for a perfectly clean gradient. Code space
 * fits them exactly; perceptual error is still measured via ΔE100.
 */
export function fitRgbPlane(
  samples: Array<{ x: number; y: number; rgb: [number, number, number] }>
): RgbPlane | null {
  const n = samples.length;
  if (n < 6) return null;
  // Center coordinates: the design matrix becomes [[sxx, sxy], [sxy, syy]].
  let mx = 0;
  let my = 0;
  for (const p of samples) {
    mx += p.x;
    my += p.y;
  }
  mx /= n;
  my /= n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  let sc = [0, 0, 0];
  let scx = [0, 0, 0];
  let scy = [0, 0, 0];
  for (const p of samples) {
    const dx = p.x - mx;
    const dy = p.y - my;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
    for (let ch = 0; ch < 3; ch++) {
      const c = p.rgb[ch];
      sc[ch] += c;
      scx[ch] += c * dx;
      scy[ch] += c * dy;
    }
  }
  const det = sxx * syy - sxy * sxy;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-9) return null;
  const c0: [number, number, number] = [0, 0, 0];
  const ax: [number, number, number] = [0, 0, 0];
  const ay: [number, number, number] = [0, 0, 0];
  for (let ch = 0; ch < 3; ch++) {
    const mean = sc[ch] / n;
    const slopeX = (scx[ch] * syy - scy[ch] * sxy) / det;
    const slopeY = (scy[ch] * sxx - scx[ch] * sxy) / det;
    ax[ch] = slopeX;
    ay[ch] = slopeY;
    c0[ch] = mean - slopeX * mx - slopeY * my;
  }
  let acc = 0;
  for (const p of samples) {
    const pred = evalRgbPlane({ c0, ax, ay }, p.x, p.y);
    const d = deltaE100(rgbToOklab(...p.rgb), rgbToOklab(...pred));
    acc += d * d;
  }
  return { c0, ax, ay, rmse100: Math.sqrt(acc / n) };
}

/** Evaluate a code-space plane at (x, y), clamped into the 0–255 gamut. */
export function evalRgbPlane(plane: Pick<RgbPlane, 'c0' | 'ax' | 'ay'>, x: number, y: number): [number, number, number] {
  const out: [number, number, number] = [0, 0, 0];
  for (let channel = 0; channel < 3; channel++) {
    const value = plane.c0[channel] + plane.ax[channel] * x + plane.ay[channel] * y;
    out[channel] = value < 0 ? 0 : value > 255 ? 255 : value;
  }
  return out;
}

/** Per-channel median of the samples — the flat fallback model. */
export function medianRgbPlane(
  samples: Array<{ x: number; y: number; rgb: [number, number, number] }>
): RgbPlane {
  const mid = (channel: 0 | 1 | 2): number => {
    const values = samples.map((s) => s.rgb[channel]).sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)];
  };
  return { c0: [mid(0), mid(1), mid(2)], ax: [0, 0, 0], ay: [0, 0, 0], rmse100: 0 };
}

/** Gradient direction of a plane: 0° = left→right, 90° = top→bottom (y-down). */
export function planeAngleDeg(plane: Pick<RgbPlane, 'ax' | 'ay'>): number {
  const dx = (plane.ax[0] + plane.ax[1] + plane.ax[2]) / 3;
  const dy = (plane.ay[0] + plane.ay[1] + plane.ay[2]) / 3;
  return (Math.atan2(dy, dx) * 180) / Math.PI;
}

/** Evaluate a fitted plane at (x, y). */

/** Gradient direction of a plane in pixel space (y down), degrees (0 = L→R, 90 = T→B). */

/** Deterministic mulberry32 PRNG (K-Means++ seeding, seed = 1 per proposal). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
