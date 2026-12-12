/**
 * Optical kerning (Phase B / R2.4).
 *
 * Display type reads loose at large sizes because the archetype tracking is a
 * single number applied to every pair. This module tightens the pairs that
 * actually need it, and lets an author override any pair by hand.
 *
 * Pure: the same string and settings always produce the same per-character
 * offsets, so Stage and export agree and seeking stays deterministic.
 */

/**
 * Pairs that read loose in the bundled grotesques at display sizes.
 * Values are em deltas (negative = tighter). Deliberately conservative: a
 * wrong kern is more visible than a missing one.
 */
export const AUTO_KERN_PAIRS: Readonly<Record<string, number>> = {
  AV: -0.05, VA: -0.05, AT: -0.04, TA: -0.04, AW: -0.04, WA: -0.04,
  AY: -0.05, YA: -0.05, LT: -0.05, LY: -0.05, PA: -0.04, FA: -0.03,
  'F,': -0.04, 'P.': -0.04, 'T.': -0.04, 'V.': -0.04, 'W.': -0.03,
  'Y.': -0.04, 'r.': -0.03, 'r,': -0.03, 'y.': -0.02, 'v.': -0.02,
  To: -0.03, Te: -0.03, Ta: -0.03, Yo: -0.03, Ye: -0.03, Vo: -0.02,
  '1.': -0.03, '7.': -0.03, '9.': -0.02, '4.': -0.02,
  '""': -0.04, "''": -0.04, '“”': -0.04, '‘’': -0.04,
};

export interface KerningOptions {
  mode: 'none' | 'auto' | 'manual';
  /** Author overrides, keyed by the two-character pair. */
  pairs?: Record<string, number>;
  /** Base tracking in em, applied to every character. */
  baseTrackingEm?: number;
}

/**
 * Per-character advance adjustments in em.
 *
 * Returns one entry per character: the tracking to apply *before* that
 * character. The first character always gets the base tracking only, since
 * there is no preceding glyph to kern against.
 */
export function kerningOffsets(text: string, options: KerningOptions): number[] {
  const chars = Array.from(text);
  const base = options.baseTrackingEm ?? 0;
  const offsets = chars.map(() => base);
  if (options.mode === 'none' || chars.length < 2) return offsets;

  for (let i = 1; i < chars.length; i++) {
    const pair = chars[i - 1] + chars[i];
    const manual = options.pairs?.[pair];
    if (manual !== undefined) {
      offsets[i] = base + manual;
      continue;
    }
    if (options.mode === 'auto') {
      const auto = AUTO_KERN_PAIRS[pair];
      if (auto !== undefined) offsets[i] = base + auto;
    }
  }
  return offsets;
}

/** Total em advance of a run after kerning, for fit checks. */
export function kernedRunEm(text: string, options: KerningOptions): number {
  return kerningOffsets(text, options).reduce((sum, value) => sum + value, 0);
}
