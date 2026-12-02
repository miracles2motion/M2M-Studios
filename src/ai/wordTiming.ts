/**
 * Narration word timing (Phase 7). When a speech provider returns measured word
 * timestamps, callers pass them through with source 'provider'. Otherwise timings
 * are ESTIMATED: syllable-weighted distribution of the words across the measured
 * speaking window. Estimates must always be labeled estimated — the product never
 * claims unmeasured synchronization (see StudioEdit contract).
 */

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function splitNarrationWords(text: string): string[] {
  return text.replace(/[*~]/g, '').split(/\s+/).map((word) => word.trim()).filter(Boolean);
}

function syllableWeight(word: string): number {
  const clean = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return 1;
  const groups = clean.replace(/e$/, '').match(/[aeiouy]+/g);
  return clamp(groups ? groups.length : 1, 1, 4) + clean.length * 0.04;
}

/**
 * Estimated per-word start times (seconds from the layer's entrance start).
 * Words occupy the speaking window in proportion to their syllable weight, with a
 * short lead-in so the first word lands as the voice starts.
 */
export function estimateWordTimings(text: string, speakingSec: number, leadInSec = 0.12): number[] {
  const words = splitNarrationWords(text);
  if (!words.length) return [];
  const window = Math.max(0.3, speakingSec - leadInSec - 0.15);
  const weights = words.map(syllableWeight);
  const total = weights.reduce((sum, w) => sum + w, 0) || 1;
  const timings: number[] = [];
  let cursor = leadInSec;
  words.forEach((_, index) => {
    timings.push(Math.round(cursor * 100) / 100);
    cursor += (weights[index] / total) * window;
  });
  return timings;
}
