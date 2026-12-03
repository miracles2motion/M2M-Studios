import type { LayerBlendMode, LayerShadow } from '../types/motionDoc';

/**
 * Blueprint Pillar 8 — layer-level effects with one mapping for both render surfaces.
 *
 * Stage (DOM) uses CSS `filter` / `backdrop-filter` / `mix-blend-mode`; export (Canvas2D) uses
 * `shadow*`, `filter` and `globalCompositeOperation`. Pixel values are relative to the stage
 * scale (`mu`) exactly like the existing entrance blur: Stage uses them raw, export multiplies
 * by `mu / 3.8`. Shadows are per-layer drop shadows, so both surfaces match in shape while
 * Canvas applies the shadow to each sub-draw of the layer.
 */

export interface ResolvedLayerShadow {
  x: number;
  y: number;
  blur: number;
  color: string;
  opacity: number;
}

const SHADOW_PRESETS: Record<'softCard' | 'elevated' | 'glowAccent', Omit<ResolvedLayerShadow, 'color'> & { color: string | 'accent' }> = {
  softCard: { x: 0, y: 6, blur: 18, color: '#000000', opacity: 0.18 },
  elevated: { x: 0, y: 16, blur: 40, color: '#000000', opacity: 0.32 },
  glowAccent: { x: 0, y: 0, blur: 36, color: 'accent', opacity: 0.6 },
};

/** Resolve a shadow preset or custom spec to concrete values. `accent` is the palette accent hex. */
export function resolveLayerShadow(shadow: LayerShadow | undefined, accent: string): ResolvedLayerShadow | null {
  if (!shadow || shadow === 'none') return null;
  const spec = typeof shadow === 'string' ? SHADOW_PRESETS[shadow] : shadow;
  if (!spec) return null;
  const color = spec.color === 'accent' ? accent : spec.color;
  if (spec.blur <= 0 && spec.x === 0 && spec.y === 0) return null;
  return { x: spec.x, y: spec.y, blur: spec.blur, color, opacity: spec.opacity };
}

/** `#RRGGBB` + alpha → `rgba(r, g, b, a)`. Falls back to black for malformed input. */
export function hexToRgba(hex: string, alpha: number): string {
  const match = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  const value = match ? match[1] : '000000';
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  const a = Math.min(1, Math.max(0, alpha));
  return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
}

/** Combined CSS filter for the layer wrapper: entrance/transition blur, layer blur, then shadow. */
export function cssLayerFilter(blurPx: number, shadow: ResolvedLayerShadow | null, scale = 1): string | undefined {
  const parts: string[] = [];
  if (blurPx > 0.2) parts.push(`blur(${(blurPx * scale).toFixed(1)}px)`);
  if (shadow) {
    parts.push(
      `drop-shadow(${(shadow.x * scale).toFixed(1)}px ${(shadow.y * scale).toFixed(1)}px ${(shadow.blur * scale).toFixed(1)}px ${hexToRgba(shadow.color, shadow.opacity)})`
    );
  }
  return parts.length ? parts.join(' ') : undefined;
}

export function cssBackdropFilter(px: number): string | undefined {
  return px > 0.2 ? `blur(${px.toFixed(1)}px)` : undefined;
}

/** CSS `mix-blend-mode` value. `add` maps to `plus-lighter` (additive, as Canvas `lighter`). */
export function cssBlendMode(mode: LayerBlendMode | undefined): string | undefined {
  if (!mode || mode === 'normal') return undefined;
  return mode === 'add' ? 'plus-lighter' : mode;
}

/** Canvas `globalCompositeOperation` for a layer blend mode. */
export function canvasCompositeForBlend(mode: LayerBlendMode | undefined): GlobalCompositeOperation {
  switch (mode) {
    case 'multiply':
      return 'multiply';
    case 'screen':
      return 'screen';
    case 'overlay':
      return 'overlay';
    case 'add':
      return 'lighter';
    default:
      return 'source-over';
  }
}
