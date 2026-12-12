/**
 * Variable font axis channels (Phase A / A1).
 *
 * The bundled @fontsource-variable families carry continuous design axes that the
 * studio never touched: every text layer picked one static `fontWeight` and stopped.
 * This module turns weight, width and slant into animatable channels that resolve
 * identically on Stage (CSS) and in export (Canvas 2D).
 *
 * Parity rule: we deliberately use the standard CSS properties (`font-weight`,
 * `font-stretch`, `font-style: oblique`) rather than `font-variation-settings`,
 * because Canvas 2D has no `font-variation-settings` equivalent. Browsers map all
 * three properties onto the matching variable axis, so Stage and export agree.
 *
 * Fallback rule: a family without an axis falls back to the nearest static
 * instance through the same channel, so authored films keep decoding unchanged.
 */

/** Which design axes each bundled family actually exposes. */
export interface FontAxisSupport {
  wght: boolean;
  wdth: boolean;
  slnt: boolean;
}

const NO_AXES: FontAxisSupport = { wght: false, wdth: false, slnt: false };

/**
 * Keyed by the first family name in the resolved stack (the variable face).
 * Static faces (Instrument Serif, IBM Plex Sans) are absent on purpose: they
 * fall back to the nearest static instance.
 */
export const VARIABLE_FONT_AXES: Readonly<Record<string, FontAxisSupport>> = {
  'Inter Variable': { wght: true, wdth: false, slnt: false },
  'Plus Jakarta Sans Variable': { wght: true, wdth: false, slnt: false },
  'Figtree Variable': { wght: true, wdth: false, slnt: true },
  'Space Grotesk Variable': { wght: true, wdth: false, slnt: false },
  'Bricolage Grotesque Variable': { wght: true, wdth: true, slnt: false },
  'JetBrains Mono Variable': { wght: true, wdth: false, slnt: false },
};

/** Resolved axis values for one layer at one instant. */
export interface FontAxisValues {
  weight: number;
  widthPct: number;
  slantDeg: number;
}

export const DEFAULT_FONT_AXES: FontAxisValues = { weight: 700, widthPct: 100, slantDeg: 0 };

/** Clamp bounds shared by the schema, the evaluator and the Inspector. */
export const FONT_AXIS_BOUNDS = {
  weight: { min: 100, max: 900 },
  widthPct: { min: 50, max: 200 },
  slantDeg: { min: -15, max: 15 },
} as const;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** First family in a CSS font stack, unquoted. `"Inter Variable", "Inter", sans-serif` -> `Inter Variable`. */
export function primaryFontFamily(fontStack: string): string {
  const first = fontStack.split(',')[0]?.trim() ?? '';
  return first.replace(/^["']|["']$/g, '');
}

/** Axis support for a resolved font stack. Unknown families report no axes. */
export function fontAxisSupport(fontStack: string): FontAxisSupport {
  return VARIABLE_FONT_AXES[primaryFontFamily(fontStack)] ?? NO_AXES;
}

/**
 * Resolve a layer's axis values, falling back to the static `fontWeight` when the
 * axis channel is unset. Pure: same layer in, same values out.
 */
export function resolveFontAxes(layer: {
  fontWeight?: number;
  fontAxisWeight?: number;
  fontAxisWidth?: number;
  fontAxisSlant?: number;
}): FontAxisValues {
  return {
    weight: clamp(
      layer.fontAxisWeight ?? layer.fontWeight ?? DEFAULT_FONT_AXES.weight,
      FONT_AXIS_BOUNDS.weight.min,
      FONT_AXIS_BOUNDS.weight.max
    ),
    widthPct: clamp(
      layer.fontAxisWidth ?? DEFAULT_FONT_AXES.widthPct,
      FONT_AXIS_BOUNDS.widthPct.min,
      FONT_AXIS_BOUNDS.widthPct.max
    ),
    slantDeg: clamp(
      layer.fontAxisSlant ?? DEFAULT_FONT_AXES.slantDeg,
      FONT_AXIS_BOUNDS.slantDeg.min,
      FONT_AXIS_BOUNDS.slantDeg.max
    ),
  };
}

/**
 * CSS properties for a text layer. Returns only the properties the family can honour,
 * so a static face never receives a stretch or oblique it cannot render.
 */
export function fontAxisCss(
  axes: FontAxisValues,
  fontStack: string,
  italicOverride?: 'normal' | 'italic'
): {
  fontWeight: number;
  fontStretch?: string;
  fontStyle?: string;
} {
  const support = fontAxisSupport(fontStack);
  const out: { fontWeight: number; fontStretch?: string; fontStyle?: string } = {
    fontWeight: Math.round(axes.weight),
  };
  if (support.wdth && Math.abs(axes.widthPct - 100) > 0.5) {
    out.fontStretch = `${axes.widthPct.toFixed(1)}%`;
  }
  if (italicOverride === 'italic') {
    out.fontStyle = 'italic';
  } else if (support.slnt && Math.abs(axes.slantDeg) > 0.05) {
    out.fontStyle = `oblique ${axes.slantDeg.toFixed(2)}deg`;
  }
  return out;
}

/**
 * Canvas 2D font shorthand for the same layer. Weight rides in the shorthand (variable
 * faces interpolate it); stretch and slant are applied by the caller through
 * `ctx.fontStretch` / the shorthand's oblique keyword, matching `fontAxisCss`.
 */
export function canvasFontShorthand(
  axes: FontAxisValues,
  fontStack: string,
  sizePx: number,
  italicOverride?: 'normal' | 'italic'
): string {
  const support = fontAxisSupport(fontStack);
  const style =
    italicOverride === 'italic'
      ? 'italic '
      : support.slnt && Math.abs(axes.slantDeg) > 0.05
        ? `oblique ${axes.slantDeg.toFixed(2)}deg `
        : '';
  return `${style}${Math.round(axes.weight)} ${Math.round(sizePx)}px ${fontStack}`;
}

/**
 * Canvas stretch, applied separately because `fontStretch` is a context property rather
 * than part of the shorthand. Returns undefined when the family has no width axis or the
 * runtime does not expose the property.
 */
export function canvasFontStretch(
  axes: FontAxisValues,
  fontStack: string,
  ctx: CanvasRenderingContext2D
): string | undefined {
  const support = fontAxisSupport(fontStack);
  if (!support.wdth || Math.abs(axes.widthPct - 100) <= 0.5) return undefined;
  if (!('fontStretch' in ctx)) return undefined;
  return `${axes.widthPct.toFixed(1)}%`;
}
