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
  /** Phase 7 film look. 'neutral' = identity. Optional; defaults to 'neutral'. */
  filmLook?: FilmLook;
  /** 0 = off. Highlight halation: warm red-orange fringe glow around bright areas. */
  halation?: number;
  /** 0 = off. Radial chromatic aberration: channel shift growing toward the frame edges. */
  chromaticAberration?: number;
  /** -1..1, 0 = neutral. Warm (+) / cool (-) white-balance shift. */
  temperature?: number;
  /** -1..1, 0 = neutral. Magenta (+) / green (-) tint shift. */
  tint?: number;
  /** 0..2, 1 = neutral. Contrast around mid grey. Combined with the film look grade. */
  contrast?: number;
  /** Deterministic procedural overlay layer. 'none' = off. */
  overlayFx?: OverlayFxKind;
}

/** Cinema film look presets (Phase 7). All deterministic per-channel grades. */
export const FILM_LOOKS = ['neutral', 'kodak2383Warm', 'fujiEternaSoft', 'bleachBypass', 'cyberHalation'] as const;
export type FilmLook = (typeof FILM_LOOKS)[number];

/** Deterministic procedural overlay VFX kinds (Phase 7). 'none' = off. */
export const OVERLAY_FX_KINDS = ['none', 'caustics', 'warmLightLeak', 'subtleScanlines'] as const;
export type OverlayFxKind = (typeof OVERLAY_FX_KINDS)[number];

export const POST_FX_OFF: PostFxSettings = { vignette: 0, grain: 0, bloom: 0 };

/** Fully resolved post settings: every Phase 7 field present with its default. */
export interface ResolvedPostFx {
  vignette: number;
  grain: number;
  bloom: number;
  filmLook: FilmLook;
  halation: number;
  chromaticAberration: number;
  temperature: number;
  tint: number;
  contrast: number;
  overlayFx: OverlayFxKind;
}

function isFilmLook(value: unknown): value is FilmLook {
  return typeof value === 'string' && (FILM_LOOKS as readonly string[]).includes(value);
}

function isOverlayFxKind(value: unknown): value is OverlayFxKind {
  return typeof value === 'string' && (OVERLAY_FX_KINDS as readonly string[]).includes(value);
}

export function resolvePostFx(
  value: Partial<PostFxSettings> | undefined,
  opts: { toneMappingLook?: 'base' | 'punchy' } = {}
): ResolvedPostFx {
  const clamp01 = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);
  const clampSym = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(1, Math.max(-1, n)) : 0);
  // v0.15.0 (\u00a7B.5): punchy look lifts grade contrast (\u00d71.06, matching
  // toneMapping3d PUNCHY_AGX) on top of the authored value.
  const punchyContrastMul = opts.toneMappingLook === 'punchy' ? 1.06 : 1;
  const contrast =
    (typeof value?.contrast === 'number' && Number.isFinite(value.contrast)
      ? Math.min(2, Math.max(0, value.contrast))
      : 1) * punchyContrastMul;
  return {
    vignette: clamp01(value?.vignette),
    grain: clamp01(value?.grain),
    bloom: clamp01(value?.bloom),
    filmLook: isFilmLook(value?.filmLook) ? value.filmLook : 'neutral',
    halation: clamp01(value?.halation),
    chromaticAberration: clamp01(value?.chromaticAberration),
    temperature: clampSym(value?.temperature),
    tint: clampSym(value?.tint),
    contrast,
    overlayFx: isOverlayFxKind(value?.overlayFx) ? value.overlayFx : 'none',
  };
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

/**
 * Wave 3A §1.4 (W3-G1): dark-studio vignette. `obsidianInk` and
 * `studioCycloramaDark` get the spec's `#050911` edge -> `#0E1624` centre
 * instead of pure black, so the falloff reads as a lit cyclorama rather than
 * a hole punched in the frame. Shared by the CSS overlay and the canvas
 * export so both stay pixel-identical.
 */
export const DARK_STUDIO_VIGNETTE_EDGE: [number, number, number] = [5, 9, 17]; // #050911
export const DARK_STUDIO_VIGNETTE_CENTER: [number, number, number] = [14, 22, 36]; // #0E1624

export function darkStudioVignetteMood(mood: string | undefined | null): boolean {
  return mood === 'obsidianInk' || mood === 'studioCycloramaDark';
}

export interface VignetteColors {
  /** Centre stop (always alpha 0 — the tint only lives in the falloff). */
  center: string;
  /** Edge stop at full alpha; multiply by `vignetteGradient().edgeAlpha`. */
  edge: [number, number, number];
}

export function vignetteColors(darkStudio: boolean): VignetteColors {
  return darkStudio
    ? { center: 'rgba(14, 22, 36, 0)', edge: DARK_STUDIO_VIGNETTE_EDGE }
    : { center: 'rgba(0, 0, 0, 0)', edge: [0, 0, 0] };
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

/* ---------------------------------------------------------------------------
 * Phase 7 cinema film looks + optical grading (shared Stage <-> MP4 math).
 *
 * `resolveFilmGrade` merges a `filmLook` preset with the user temperature /
 * tint / contrast controls into ONE grade. `gradePixel` / `gradeRgbaPixels`
 * apply it per channel on plain RGB(A) arrays, so MP4 export uses the exact
 * same numbers with zero canvas dependency. The Stage overlay cannot run
 * per-channel lift/gain through CSS, so `gradeCssFilter` is a documented
 * approximation (saturate/contrast/sepia/hue-rotate only, no lift/gain and no
 * luma-accurate saturation); export always wins on exactness.
 * ------------------------------------------------------------------------- */

/** Resolved per-channel grade: temperature/tint offsets, saturation, contrast, lift + gain. Lift/gain are in 0..1 light units. */
export interface FilmGrade {
  filmLook: FilmLook;
  temperature: number;
  tint: number;
  saturation: number;
  contrast: number;
  lift: [number, number, number];
  gain: [number, number, number];
}

interface FilmLookBase {
  temperature: number;
  tint: number;
  saturation: number;
  contrast: number;
  lift: [number, number, number];
  gain: [number, number, number];
}

/** Preset base grades. `neutral` is the exact identity (all zeros/ones). */
export const FILM_LOOK_GRADES: Record<FilmLook, FilmLookBase> = {
  neutral: { temperature: 0, tint: 0, saturation: 1, contrast: 1, lift: [0, 0, 0], gain: [1, 1, 1] },
  // Warm print stock: warm balance push, red gain over blue, gentle S-curve, lifted warm shadows.
  kodak2383Warm: {
    temperature: 0.25, tint: 0.06, saturation: 1.1, contrast: 1.06,
    lift: [0.012, 0, -0.01], gain: [1.06, 1, 0.94],
  },
  // Soft pastel stock: milky lifted blacks, relaxed contrast, slightly muted saturation.
  fujiEternaSoft: {
    temperature: 0.05, tint: 0.02, saturation: 0.9, contrast: 0.94,
    lift: [0.02, 0.02, 0.015], gain: [1, 1.01, 0.99],
  },
  // Silver-retention: crushed saturation, hard contrast, faintly darkened shadows.
  bleachBypass: {
    temperature: 0, tint: 0, saturation: 0.45, contrast: 1.28,
    lift: [-0.02, -0.02, -0.02], gain: [1.05, 1.05, 1.05],
  },
  // Neon-noir: cool shadows, magenta highlights, pushed saturation and contrast.
  cyberHalation: {
    temperature: -0.15, tint: 0.1, saturation: 1.18, contrast: 1.1,
    lift: [0, -0.01, 0.03], gain: [1.08, 0.97, 1.06],
  },
};

/** Merge a filmLook preset with user temperature/tint/contrast into one grade. Unknown looks fall back to neutral. */
export function resolveFilmGrade(value: Partial<PostFxSettings> | undefined): FilmGrade {
  const base = isFilmLook(value?.filmLook) ? FILM_LOOK_GRADES[value.filmLook] : FILM_LOOK_GRADES.neutral;
  const sym = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(1, Math.max(-1, n)) : 0);
  const userContrast =
    typeof value?.contrast === 'number' && Number.isFinite(value.contrast)
      ? Math.min(2, Math.max(0, value.contrast))
      : 1;
  const temperature = Math.min(1, Math.max(-1, base.temperature + sym(value?.temperature)));
  const tint = Math.min(1, Math.max(-1, base.tint + sym(value?.tint)));
  return {
    filmLook: isFilmLook(value?.filmLook) ? value.filmLook : 'neutral',
    temperature,
    tint,
    saturation: Math.max(0, base.saturation),
    contrast: Math.max(0, base.contrast * userContrast),
    lift: [base.lift[0], base.lift[1], base.lift[2]],
    gain: [base.gain[0], base.gain[1], base.gain[2]],
  };
}

/** True when the grade provably changes nothing, so renderers can skip the pixel pass bit-identically. */
export function isGradeIdentity(grade: FilmGrade): boolean {
  return (
    grade.temperature === 0 &&
    grade.tint === 0 &&
    grade.saturation === 1 &&
    grade.contrast === 1 &&
    grade.lift[0] === 0 && grade.lift[1] === 0 && grade.lift[2] === 0 &&
    grade.gain[0] === 1 && grade.gain[1] === 1 && grade.gain[2] === 1
  );
}

function gradeChannel01(c: number, lift: number, gain: number): number {
  return (c + lift) * gain;
}

/**
 * Grade one sRGB pixel. Inputs and outputs are 0..255 ints.
 * Order: temperature/tint balance -> lift/gain -> saturation (luma blend) -> contrast about mid grey.
 */
export function gradePixel(r: number, g: number, b: number, grade: FilmGrade): [number, number, number] {
  if (isGradeIdentity(grade)) return [Math.round(r), Math.round(g), Math.round(b)];
  let rf = r / 255;
  let gf = g / 255;
  let bf = b / 255;
  // White balance: warm pushes red and pulls blue; tint pushes magenta (red+blue) against green.
  rf += grade.temperature * 0.09 + grade.tint * 0.05;
  bf += -grade.temperature * 0.09 + grade.tint * 0.05;
  gf += -grade.tint * 0.05;
  // Lift (print-stock blacks) then per-channel gain.
  rf = gradeChannel01(rf, grade.lift[0], grade.gain[0]);
  gf = gradeChannel01(gf, grade.lift[1], grade.gain[1]);
  bf = gradeChannel01(bf, grade.lift[2], grade.gain[2]);
  // Saturation as a luma blend.
  const luma = 0.2126 * rf + 0.7152 * gf + 0.0722 * bf;
  rf = luma + (rf - luma) * grade.saturation;
  gf = luma + (gf - luma) * grade.saturation;
  bf = luma + (bf - luma) * grade.saturation;
  // Contrast about mid grey.
  rf = (rf - 0.5) * grade.contrast + 0.5;
  gf = (gf - 0.5) * grade.contrast + 0.5;
  bf = (bf - 0.5) * grade.contrast + 0.5;
  const toByte = (c: number) => Math.min(255, Math.max(0, Math.round(c * 255)));
  return [toByte(rf), toByte(gf), toByte(bf)];
}

/**
 * Grade an RGBA byte array (canvas ImageData layout) into a NEW array; alpha passes through untouched.
 * Pure: no canvas needed, so export and tests share it exactly.
 */
export function gradeRgbaPixels(src: Uint8ClampedArray, grade: FilmGrade): Uint8ClampedArray {
  if (isGradeIdentity(grade)) return src.slice();
  const out = new Uint8ClampedArray(src.length);
  for (let i = 0; i + 3 < src.length + 1; i += 4) {
    const [r, g, b] = gradePixel(src[i], src[i + 1], src[i + 2], grade);
    out[i] = r;
    out[i + 1] = g;
    out[i + 2] = b;
    out[i + 3] = src[i + 3];
  }
  return out;
}

/**
 * CSS filter approximation of a resolved grade for the Stage overlay.
 * APPROXIMATION (documented): covers saturation, contrast and a warm/cool +
 * magenta/green hint only. Per-channel lift/gain and luma-accurate saturation
 * have no CSS equivalent, so export pixel math is the reference.
 */
export function gradeCssFilter(grade: FilmGrade): string {
  if (isGradeIdentity(grade)) return 'none';
  const parts = [`saturate(${grade.saturation.toFixed(3)})`, `contrast(${grade.contrast.toFixed(3)})`];
  if (grade.temperature > 0) parts.push(`sepia(${(grade.temperature * 0.28).toFixed(3)})`);
  else if (grade.temperature < 0) parts.push(`hue-rotate(${(grade.temperature * 14).toFixed(2)}deg)`);
  if (grade.tint !== 0) parts.push(`hue-rotate(${(grade.tint * 10).toFixed(2)}deg)`);
  return parts.join(' ');
}

/* ---------------------------------------------------------------------------
 * Halation (highlight bloom with a warm red-orange fringe).
 * Export screen-blends a thresholded, blurred, warmed copy of the frame;
 * Stage shows the same plan through a backdrop-filter overlay with
 * mix-blend-mode: screen. Same numbers, same order, both deterministic.
 * ------------------------------------------------------------------------- */

export interface HalationPlan {
  blurPx: number;
  /** Opacity of the screen-blended glow layer. */
  alpha: number;
  brightness: number;
  contrast: number;
}

/** Halation parameters for a strength. Null when off. */
export function halationPlan(strength: number): HalationPlan | null {
  const s = Math.min(1, Math.max(0, Number.isFinite(strength) ? strength : 0));
  if (s <= 0) return null;
  return { blurPx: 6 + 30 * s, alpha: 0.1 + 0.45 * s, brightness: 1.4 + 0.8 * s, contrast: 1.2 + 0.5 * s };
}

/** Canvas 2D filter string for the export halation pass (sepia warms the fringe red-orange). */
export function halationCanvasFilter(plan: HalationPlan): string {
  return `brightness(${plan.brightness.toFixed(3)}) contrast(${plan.contrast.toFixed(3)}) sepia(0.850) saturate(2.200) blur(${plan.blurPx.toFixed(2)}px)`;
}

/** CSS backdrop-filter string for the Stage halation overlay. Identical to the export filter. */
export function halationBackdropFilter(plan: HalationPlan): string {
  return halationCanvasFilter(plan);
}

/* ---------------------------------------------------------------------------
 * Radial chromatic aberration (lateral channel shift).
 * Export shifts the R/B channels radially on exact pixels
 * (`chromaticAberrationPixels`, pure, no canvas). The Stage overlay cannot
 * read frame pixels through the DOM, so it draws a procedural radial
 * red/cyan edge-fringe canvas instead (see `chromaticAberrationFringe`) as a
 * documented approximation with strength-matched falloff.
 * ------------------------------------------------------------------------- */

/** Maximum radial channel offset in px. 0 when off; capped so text stays readable. */
export function chromaticAberrationMaxPx(strength: number, frameWidth: number): number {
  const s = Math.min(1, Math.max(0, Number.isFinite(strength) ? strength : 0));
  if (s <= 0) return 0;
  const w = typeof frameWidth === 'number' && Number.isFinite(frameWidth) ? Math.max(0, frameWidth) : 0;
  return Math.min(12, w * 0.008 * s);
}

/**
 * Apply radial chromatic aberration to an RGBA byte array (ImageData layout).
 * Red samples from slightly toward the center, blue from slightly outward,
 * green stays; offset grows linearly with radius. Nearest-neighbor and edge-
 * clamped, so output is deterministic per input. Pure: no canvas needed.
 */
export function chromaticAberrationPixels(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  strength: number
): Uint8ClampedArray {
  const maxPx = chromaticAberrationMaxPx(strength, width);
  if (maxPx <= 0 || width <= 0 || height <= 0 || src.length < width * height * 4) return src.slice();
  const cx = width / 2;
  const cy = height / 2;
  const maxDist = Math.hypot(cx, cy) || 1;
  const out = new Uint8ClampedArray(src);
  const sample = (x: number, y: number, ch: number): number => {
    const sx = Math.min(width - 1, Math.max(0, Math.round(x)));
    const sy = Math.min(height - 1, Math.max(0, Math.round(y)));
    return src[(sy * width + sx) * 4 + ch];
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.5) continue;
      const shift = maxPx * (dist / maxDist);
      const ux = dx / dist;
      const uy = dy / dist;
      const o = (y * width + x) * 4;
      out[o] = sample(x - ux * shift, y - uy * shift, 0);
      out[o + 2] = sample(x + ux * shift, y + uy * shift, 2);
    }
  }
  return out;
}

/**
 * Stage approximation of chromatic aberration: procedural radial edge fringe.
 * Returns one [r, g, b, a] pixel for normalized coords (0..1). Red fringe on
 * the right/bottom edges, cyan on the left/top, alpha rising with radius and
 * strength. Deterministic and static in time (CA has no temporal component).
 */
export function chromaticAberrationFringe(
  nx: number,
  ny: number,
  strength: number
): [number, number, number, number] {
  const s = Math.min(1, Math.max(0, Number.isFinite(strength) ? strength : 0));
  if (s <= 0) return [0, 0, 0, 0];
  const dx = nx - 0.5;
  const dy = ny - 0.5;
  const radius = Math.min(1, Math.hypot(dx, dy) * 2);
  const edge = Math.min(1, Math.max(0, (radius - 0.55) / 0.45));
  if (edge <= 0) return [0, 0, 0, 0];
  const a = Math.round(s * edge * edge * 96);
  const warmSide = dx + dy >= 0;
  return warmSide ? [255, 64, 32, a] : [32, 200, 255, a];
}

/* ---------------------------------------------------------------------------
 * Deterministic procedural overlay VFX (shared Stage <-> MP4 math).
 * `overlayFxPixel` is the single source of truth: one [r, g, b, a] sample for
 * normalized coords at a frame time. Both renderers paint it into a small
 * canvas and scale it up with the per-kind composite mode. Animation derives
 * ONLY from `timeSec` (never Date.now), so the same time renders the same
 * pixels in Stage and export.
 * ------------------------------------------------------------------------- */

/** Composite recipe per overlay kind. */
export function overlayFxComposite(kind: OverlayFxKind): { mode: 'screen' | 'multiply'; alpha: number } {
  if (kind === 'subtleScanlines') return { mode: 'multiply', alpha: 1 };
  return { mode: 'screen', alpha: kind === 'none' ? 0 : 0.85 };
}

/** Small deterministic fract helper for pattern tiling. */
function overlayFract(n: number): number {
  return n - Math.floor(n);
}

/**
 * One overlay sample for normalized coords (0..1) at `timeSec`.
 * - caustics: animated warm interference web (time-driven).
 * - warmLightLeak: animated warm blob drifting near the top-right corner plus a faint wash.
 * - subtleScanlines: static dark hairlines (no time component by design).
 */
export function overlayFxPixel(
  kind: OverlayFxKind,
  nx: number,
  ny: number,
  timeSec: number
): [number, number, number, number] {
  const t = Number.isFinite(timeSec) ? timeSec : 0;
  if (kind === 'caustics') {
    const a = Math.sin(nx * 7 + t * 0.6 + Math.sin(ny * 6 - t * 0.7) * 1.4);
    const b = Math.sin(ny * 6 - t * 0.5 + Math.sin(nx * 5 + t * 0.4) * 1.4);
    const web = Math.pow(1 - Math.abs(a * b), 8);
    return [255, 244, 224, Math.round(web * 110)];
  }
  if (kind === 'warmLightLeak') {
    const cx = 0.85 + 0.05 * Math.sin(t * 0.3);
    const cy = 0.12 + 0.05 * Math.cos(t * 0.23);
    const dx = (nx - cx) * 1.6;
    const dy = (ny - cy) * 1.2;
    const blob = Math.exp(-(dx * dx + dy * dy) * 7);
    const wash = (1 - nx) * 0.1 * (0.6 + 0.4 * Math.sin(t * 0.5 + ny * 3));
    const v = Math.min(1, blob + Math.max(0, wash));
    return [255, 138, 58, Math.round(v * 150)];
  }
  if (kind === 'subtleScanlines') {
    const row = overlayFract(ny * 160);
    return row < 0.45 ? [0, 0, 0, 16] : [0, 0, 0, 0];
  }
  return [0, 0, 0, 0];
}

/** Paint an overlay tile (RGBA bytes, row-major) for a canvas of w x h. Pure. */
export function paintOverlayFxRgba(
  width: number,
  height: number,
  kind: OverlayFxKind,
  timeSec: number
): Uint8ClampedArray {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  const out = new Uint8ClampedArray(w * h * 4);
  if (kind === 'none') return out;
  for (let y = 0; y < h; y++) {
    const ny = h === 1 ? 0 : y / (h - 1);
    for (let x = 0; x < w; x++) {
      const nx = w === 1 ? 0 : x / (w - 1);
      const [r, g, b, a] = overlayFxPixel(kind, nx, ny, timeSec);
      const o = (y * w + x) * 4;
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
      out[o + 3] = a;
    }
  }
  return out;
}

/** FNV-1a hash of an overlay tile: determinism probe for tests (same inputs = same hash). */
export function overlayFxTileHash(kind: OverlayFxKind, width: number, height: number, timeSec: number): number {
  const px = paintOverlayFxRgba(width, height, kind, timeSec);
  let hash = 0x811c9dc5;
  for (let i = 0; i < px.length; i++) {
    hash ^= px[i];
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}
