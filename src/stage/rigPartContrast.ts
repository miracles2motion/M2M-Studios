import type { StageLayer } from '../types/motionDoc';

/**
 * v0.12.12 Part 2.5 — 2D rig_part legibility.
 *
 * Stamped rig parts often author `vectorStroke: none` with a dark solid fill;
 * on an obsidian stage they read as faint, low-contrast smudges. Rig parts are
 * the ONE layer kind that represents a physical object edge, so they get a
 * deterministic contrast outline: an ink stroke over light fills, a paper
 * stroke over dark fills. Pure, shared by Stage (SVG) and Canvas export —
 * object-agnostic (no rig/beat/document knowledge) and a no-op for any layer
 * that already authored a stroke.
 */

function relativeLuminance(hex: string): number | null {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const channel = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export const RIG_PART_INK = '#111318';
export const RIG_PART_PAPER = '#F4F1EA';

/** Returns the layer with a contrast stroke applied (rig_part + stroke none only), or unchanged. */
export function rigPartWithContrastStroke(layer: StageLayer): StageLayer {
  if (layer.kind !== 'rig_part') return layer;
  if ((layer.vectorStroke?.kind ?? 'none') !== 'none') return layer;
  const fillColor = layer.vectorFill?.kind !== 'none' ? layer.vectorFill.color : undefined;
  const luma = fillColor ? relativeLuminance(fillColor) : null;
  if (luma === null) return layer;
  const color = luma >= 0.5 ? RIG_PART_INK : RIG_PART_PAPER;
  return {
    ...layer,
    vectorStroke: { kind: 'solid', color, secondaryColor: color, angleDeg: 0, opacity: 1 },
    vectorStrokeWidth: Math.max(layer.vectorStrokeWidth ?? 0, 3),
  };
}
