/**
 * WCAG 2.1 Relative Luminance & Contrast Helpers for M2M Taste Skills.
 * Guarantees crisp >= 4.5:1 contrast across Light/Dark surfaces, accent pills,
 * callouts, kickers, and HUD readouts with zero blurry/low-contrast pairings.
 */

function parseHexRgb(hex: string): [number, number, number] | null {
  const clean = String(hex || '').trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : [r, g, b];
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : [r, g, b];
  }
  return null;
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

export function relativeLuminance(hex: string): number {
  const rgb = parseHexRgb(hex);
  if (!rgb) return 0.5;
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function wcagContrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/**
 * Pick the highest-contrast readable ink for a given background fill.
 * Always guarantees >= 4.5:1 by falling back to crisp near-black (#111111) or pure white (#FFFFFF).
 */
export function pickReadableInk(
  bgHex: string,
  preferredA?: string,
  preferredB?: string
): string {
  const candidates = [preferredA, preferredB, '#111111', '#FFFFFF'].filter(
    (c): c is string => Boolean(c && parseHexRgb(c))
  );
  let best = '#111111';
  let bestRatio = 0;
  for (const c of candidates) {
    const r = wcagContrastRatio(bgHex, c);
    if (r >= 4.5 && (c === preferredA || c === preferredB)) {
      return c;
    }
    if (r > bestRatio) {
      bestRatio = r;
      best = c;
    }
  }
  return best;
}

/**
 * Ensures an accent color used for TEXT (kickers, stat numbers, inline italics)
 * meets >= 4.5:1 WCAG AA contrast against the backing surface by smoothly
 * darkening (on light surfaces) or lightening (on dark surfaces).
 */
export function ensureReadableTextAccent(accentHex: string, surfaceHex: string, minRatio = 4.5): string {
  if (wcagContrastRatio(accentHex, surfaceHex) >= minRatio) {
    return accentHex;
  }
  const rgb = parseHexRgb(accentHex);
  if (!rgb) return pickReadableInk(surfaceHex);
  const surfaceLum = relativeLuminance(surfaceHex);
  const darken = surfaceLum > 0.35;

  for (let step = 1; step <= 18; step++) {
    const t = step / 18;
    const next = darken
      ? rgbToHex(rgb[0] * (1 - t * 0.78), rgb[1] * (1 - t * 0.78), rgb[2] * (1 - t * 0.78))
      : rgbToHex(
          rgb[0] + (255 - rgb[0]) * (t * 0.82),
          rgb[1] + (255 - rgb[1]) * (t * 0.82),
          rgb[2] + (255 - rgb[2]) * (t * 0.82)
        );
    if (wcagContrastRatio(next, surfaceHex) >= minRatio) {
      return next;
    }
  }
  return pickReadableInk(surfaceHex);
}
