/**
 * Frame post effects shared by Stage and MP4 export (alien-3D roadmap Phase 2, the 2D-compatible part).
 *
 * Vignette and grain are composited over the finished frame. Both renderers derive their values from
 * the same pure functions below, so the look is defined once. Bloom and SSAO are NOT here: they need
 * a WebGL depth/render pass and a visual parity check on real frames.
 */

export interface PostFxSettings {
  /** 0 = off. Darkens the frame edges. */
  vignette: number;
  /** 0 = off. Film grain amplitude. */
  grain: number;
  /** 0 = off. Glow: a blurred, brightened, screen-blended copy of the frame. */
  bloom: number;
}

export const POST_FX_OFF: PostFxSettings = { vignette: 0, grain: 0, bloom: 0 };

export function resolvePostFx(value: Partial<PostFxSettings> | undefined): PostFxSettings {
  const clamp01 = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);
  return { vignette: clamp01(value?.vignette), grain: clamp01(value?.grain), bloom: clamp01(value?.bloom) };
}

export interface BloomPlan {
  blurPx: number;
  /** Opacity of the screen-blended glow layer. */
  alpha: number;
  brightness: number;
  contrast: number;
}

/**
 * Glow parameters for a bloom strength. Null when off. This is a whole-frame glow: the brightness and
 * contrast steps push light areas up before the blur. It is not a luminance-threshold bloom, and it is
 * not SSAO. Stage and export derive their values from this one function.
 */
export function bloomPlan(strength: number): BloomPlan | null {
  const s = Math.min(1, Math.max(0, Number.isFinite(strength) ? strength : 0));
  if (s <= 0) return null;
  return { blurPx: 4 + 28 * s, alpha: 0.15 + 0.55 * s, brightness: 1.1 + 0.6 * s, contrast: 1.1 + 0.4 * s };
}

/**
 * Export glow fallback for canvases without `ctx.filter` (Safari before 18). The frame is shrunk by this factor and
 * drawn back up with smoothing, which blurs it by roughly the same radius as the filter. Always in (0, 1].
 */
export function bloomDownscaleFactor(plan: BloomPlan): number {
  const radiusPx = Math.max(1, plan.blurPx);
  return Math.min(1, Math.max(1 / 24, 2 / radiusPx));
}

/** Canvas 2D filter string for the export glow pass. */
export function bloomCanvasFilter(plan: BloomPlan): string {
  return `brightness(${plan.brightness.toFixed(3)}) contrast(${plan.contrast.toFixed(3)}) blur(${plan.blurPx.toFixed(2)}px)`;
}

/** CSS backdrop-filter string for the Stage glow overlay. */
export function bloomBackdropFilter(plan: BloomPlan): string {
  return `brightness(${plan.brightness.toFixed(3)}) contrast(${plan.contrast.toFixed(3)}) blur(${plan.blurPx.toFixed(2)}px)`;
}

export interface VignetteGradient {
  innerRadiusFactor: number;
  outerRadiusFactor: number;
  edgeAlpha: number;
}

/** Radii are fractions of the frame's shorter side for the inner circle and longer side for the outer. */
export function vignetteGradient(strength: number): VignetteGradient {
  const s = Math.min(1, Math.max(0, strength));
  return { innerRadiusFactor: 0.35, outerRadiusFactor: 0.75, edgeAlpha: s * 0.85 };
}

export const GRAIN_TILE_SIZE = 96;
export const GRAIN_SEED = 17;

/** Seeded grain tile as grayscale RGBA bytes. Pure: identical bytes for the same seed everywhere. */
export function grainTileRgba(size = GRAIN_TILE_SIZE, seed = GRAIN_SEED): Uint8ClampedArray {
  const out = new Uint8ClampedArray(size * size * 4);
  let a = seed >>> 0;
  for (let i = 0; i < size * size; i++) {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const v = ((t ^ (t >>> 14)) >>> 0) & 0xff;
    const o = i * 4;
    out[o] = v;
    out[o + 1] = v;
    out[o + 2] = v;
    out[o + 3] = 255;
  }
  return out;
}

/** Grain offset for a frame, so grain animates per frame but stays identical for the same time. */
export function grainOffsetPx(timeSec: number, fps = 30, size = GRAIN_TILE_SIZE): { x: number; y: number } {
  const frame = Math.max(0, Math.floor((Number.isFinite(timeSec) ? timeSec : 0) * fps));
  return { x: (frame * 37) % size, y: (frame * 61) % size };
}

/** Grain alpha: the tile is scaled into a 0..0.22 opacity range so it never dominates the frame. */
export function grainAlpha(grain: number): number {
  return Math.min(1, Math.max(0, grain)) * 0.22;
}
