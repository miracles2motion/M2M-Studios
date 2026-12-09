/**
 * Milestone B (Phase 5 item 10): OKLab color conversion + perceptual gradient
 * interpolation. Pure, deterministic, dependency-free. sRGB <-> OKLab via the
 * standard linear-sRGB matrices (Björn Ottosson). All channels finite-safe:
 * unparseable input falls back to mid-grey rather than NaN so documents never
 * break rendering or export.
 */

export interface Oklab {
  l: number;
  a: number;
  b: number;
}

interface Srgb {
  r: number;
  g: number;
  b: number;
}

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

function parseHexColor(color: string): Srgb | null {
  const raw = color.trim().replace(/^#/, '');
  const full =
    raw.length === 3
      ? raw
          .split('')
          .map((c) => c + c)
          .join('')
      : raw.length === 6
        ? raw
        : raw.length === 8
          ? raw.slice(0, 6)
          : null;
  if (!full || !/^[0-9a-fA-F]{6}$/.test(full)) return null;
  return {
    r: parseInt(full.slice(0, 2), 16) / 255,
    g: parseInt(full.slice(2, 4), 16) / 255,
    b: parseInt(full.slice(4, 6), 16) / 255,
  };
}

function parseRgbFunction(color: string): Srgb | null {
  const match = color.trim().match(/^rgba?\(([^)]+)\)$/i);
  if (!match) return null;
  const parts = match[1].split(',').map((part) => Number(part.trim()));
  if (parts.length < 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return { r: clamp01(parts[0] / 255), g: clamp01(parts[1] / 255), b: clamp01(parts[2] / 255) };
}

export function parseSrgb(color: string, fallback = '#808080'): Srgb {
  return parseHexColor(color) ?? parseRgbFunction(color) ?? parseHexColor(fallback) ?? { r: 0.5, g: 0.5, b: 0.5 };
}

const srgbToLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const linearToSrgb = (c: number): number =>
  c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(Math.max(0, c), 1 / 2.4) - 0.055;

/** sRGB (0..1) -> OKLab. */
export function srgbToOklab(rgb: Srgb): Oklab {
  const r = srgbToLinear(clamp01(rgb.r));
  const g = srgbToLinear(clamp01(rgb.g));
  const b = srgbToLinear(clamp01(rgb.b));
  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;
  const l_ = Math.cbrt(Math.max(0, l));
  const m_ = Math.cbrt(Math.max(0, m));
  const s_ = Math.cbrt(Math.max(0, s));
  return {
    l: 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    a: 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    b: 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  };
}

/** OKLab -> sRGB (0..1), gamut-clamped. */
export function oklabToSrgb(lab: Oklab): Srgb {
  const l_ = lab.l + 0.3963377774 * lab.a + 0.2158037573 * lab.b;
  const m_ = lab.l - 0.1055613458 * lab.a - 0.0638541728 * lab.b;
  const s_ = lab.l - 0.0894841775 * lab.a - 1.291485548 * lab.b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  return {
    r: clamp01(linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)),
    g: clamp01(linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)),
    b: clamp01(linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)),
  };
}

export function srgbToHex(rgb: Srgb): string {
  const byte = (c: number): string => Math.round(clamp01(c) * 255).toString(16).padStart(2, '0');
  return `#${byte(rgb.r)}${byte(rgb.g)}${byte(rgb.b)}`;
}

/** Parse any CSS color to OKLab (finite-safe). */
export function cssToOklab(color: string): Oklab {
  return srgbToOklab(parseSrgb(color));
}

/** OKLab back to a six-digit hex sRGB string (gamut-clamped). */
export function oklabToCss(lab: Oklab): string {
  return srgbToHex(oklabToSrgb(lab));
}

/** Linear interpolation between two OKLab colors. */
export function mixOklab(from: Oklab, to: Oklab, t: number): Oklab {
  const u = Math.min(1, Math.max(0, t));
  return { l: from.l + (to.l - from.l) * u, a: from.a + (to.a - from.a) * u, b: from.b + (to.b - from.b) * u };
}

export interface GradientStopInput {
  offset: number;
  color: string;
  opacity: number;
}

/**
 * Resolve gradient stops for rendering. `srgb` returns stops sorted by offset
 * unchanged (legacy behavior). `oklab` subdivides every segment into
 * `subdivisions` perceptual steps interpolated in OKLab and converted back to
 * sRGB hex, so both SVG and Canvas2D render the perceptual ramp without new
 * renderer paths. Opacity interpolates linearly alongside.
 */
export function resolveGradientStops(
  stops: GradientStopInput[],
  colorSpace: 'srgb' | 'oklab',
  subdivisions = 8
): GradientStopInput[] {
  const sorted = [...stops].sort((a, b) => a.offset - b.offset);
  if (colorSpace !== 'oklab' || sorted.length < 2) return sorted;
  const steps = Math.min(16, Math.max(2, Math.round(subdivisions)));
  const out: GradientStopInput[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const from = sorted[i];
    const to = sorted[i + 1];
    const fromLab = cssToOklab(from.color);
    const toLab = cssToOklab(to.color);
    const span = to.offset - from.offset;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      out.push({
        offset: from.offset + span * t,
        color: oklabToCss(mixOklab(fromLab, toLab, t)),
        opacity: from.opacity + (to.opacity - from.opacity) * t,
      });
    }
  }
  const last = sorted[sorted.length - 1];
  out.push({ offset: last.offset, color: last.color, opacity: last.opacity });
  return out;
}

/**
 * Mid-segment reference color: the single perceptual midpoint between two CSS
 * colors in OKLab (as hex). Exported for tests and the gradient HUD.
 */
export function oklabMidpointCss(from: string, to: string): string {
  return oklabToCss(mixOklab(cssToOklab(from), cssToOklab(to), 0.5));
}
