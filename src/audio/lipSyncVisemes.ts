/**
 * Deterministic word-timed viseme + blink evaluation (Ink-Story-Shorts).
 *
 * Phase 1 of the Ink-Story-Shorts upgrade: a PURE evaluator with zero
 * Three.js imports and zero side effects, so the live Stage, the offscreen
 * export rig and `scripts/render.mjs` all drive the mouth from the exact same
 * `(doc, t)` function — bit-identical on every run and every machine.
 *
 * Rules honoured here (spec §1):
 *  - zero `Math.random()`, zero `Date.now()`, no wall-clock input;
 *  - every output is a pure function of its arguments;
 *  - no object/character-specific literals — any language works.
 *
 * Phoneme heuristic (deliberately simple and stable, so captions, mouth cards
 * and the exported film never disagree):
 *   o/u/w -> round   e/i/y -> wide   m/b/p -> closed   a/h -> open
 *   every other letter -> closed (neutral consonant mouth)
 * Silence between words is not emitted as a cue; `getMouthShapeAt` reports
 * `rest` outside every cue.
 */
import type { MouthTrackCue, VisemeShape, WordTimingEntry } from '../types/motionDoc';

export type { MouthTrackCue, VisemeShape, WordTimingEntry };

/** Default blink cadence; mirrors `rigFaceSchema.blinkIntervalSec`. */
export const DEFAULT_BLINK_INTERVAL_SEC = 2.6;
/** A blink is fast: 120 ms of lid-closed, clamped to half the interval. */
export const BLINK_DUR_SEC = 0.12;

/** Letter -> viseme class. Bilabials close the lips, rounded vowels round them. */
const LETTER_SHAPE: Readonly<Record<string, VisemeShape>> = {
  a: 'open',
  e: 'wide',
  i: 'wide',
  o: 'round',
  u: 'round',
  y: 'wide',
  w: 'round',
  m: 'closed',
  b: 'closed',
  p: 'closed',
  h: 'open',
};
/** Neutral mouth for every consonant without a distinctive lip posture. */
const DEFAULT_SHAPE: VisemeShape = 'closed';

/** Lower-cases and strips everything that is not a letter (apostrophes, spaces, digits). */
function lettersOf(word: string): string {
  return word.toLowerCase().replace(/[^a-z]+/g, '');
}

/**
 * Splits one word's `[start, end]` window into non-overlapping viseme cues.
 *
 * Each letter is classified, consecutive equal classes collapse into a run, and
 * every run takes a slice of the window proportional to its letter count — so
 * the nucleus of the word lands mid-window and the cues always tile
 * `[start, end]` exactly (first cue start and last cue end are pinned to the
 * authored bounds so floating-point drift cannot leak outside the word).
 *
 * Returns `[]` for words with no letters and for non-positive windows, which is
 * how malformed `wordTimings` degrade instead of throwing.
 */
export function classifyWordMouthCues(word: string, start: number, end: number): MouthTrackCue[] {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return [];
  const letters = lettersOf(word);
  if (letters.length === 0) return [];

  const from = Math.max(0, start);
  const to = Math.max(from, end);
  if (to <= from) return [];
  const n = letters.length;
  const span = to - from;

  const shapes: VisemeShape[] = new Array(n);
  for (let i = 0; i < n; i++) shapes[i] = LETTER_SHAPE[letters[i]] ?? DEFAULT_SHAPE;

  const cues: MouthTrackCue[] = [];
  let runStart = 0;
  for (let i = 1; i <= n; i++) {
    if (i < n && shapes[i] === shapes[runStart]) continue;
    cues.push({
      start: from + (runStart / n) * span,
      end: from + (i / n) * span,
      shape: shapes[runStart],
    });
    runStart = i;
  }
  // Pin the tiles to the authored window exactly (float-safe coverage).
  if (cues.length > 0) {
    cues[0].start = from;
    cues[cues.length - 1].end = to;
  }
  return cues;
}

/**
 * Builds the whole mouth track from `wordTimings`.
 *
 * Words are ordered by `(start, end, input index)` so the result is stable no
 * matter how the author sorted the array, and each word's cues are clipped to
 * the next word's start so overlapping or out-of-order timings can never emit
 * two shapes at the same instant (the last writer would otherwise be
 * machine-dependent). Gaps between words stay empty: silence is `rest`.
 */
export function buildMouthTrack(words: readonly WordTimingEntry[]): MouthTrackCue[] {
  const ordered = words
    .map((w, i) => ({ w, i }))
    .sort((a, b) => a.w.start - b.w.start || a.w.end - b.w.end || a.i - b.i)
    .map((entry) => entry.w);

  const out: MouthTrackCue[] = [];
  for (let k = 0; k < ordered.length; k++) {
    const cur = ordered[k];
    const next = ordered[k + 1];
    let end = cur.end;
    // Boundary clamp: never cross into the following word.
    if (next && next.start > cur.start && next.start < end) end = next.start;
    if (!Number.isFinite(cur.start) || end <= cur.start) continue;
    const cues = classifyWordMouthCues(cur.word, cur.start, end);
    for (const cue of cues) {
      const prev = out[out.length - 1];
      // Defensive: keep the track strictly non-overlapping and sorted.
      if (prev && cue.start < prev.end) cue.start = prev.end;
      if (cue.end <= cue.start) continue;
      out.push(cue);
    }
  }
  return out;
}

/**
 * Viseme at `timeSec` on a half-open `[start, end)` basis, or `rest` in every
 * silence gap and before the first cue. Binary search keeps the per-frame cost
 * O(log n) for the 2000-word ceiling the schema allows.
 */
export function getMouthShapeAt(track: readonly MouthTrackCue[], timeSec: number): VisemeShape {
  if (!Number.isFinite(timeSec) || track.length === 0) return 'rest';
  let lo = 0;
  let hi = track.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (track[mid].start <= timeSec) lo = mid;
    else hi = mid - 1;
  }
  const cue = track[lo];
  return cue.start <= timeSec && timeSec < cue.end ? cue.shape : 'rest';
}

/** Integer avalanche (xorshift* style) mapping an int32 to a stable [0, 1). */
function hash01(n: number): number {
  let h = n | 0;
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

/**
 * Deterministic blink schedule: every `intervalSec` window carries one
 * `BLINK_DUR_SEC` blink whose offset inside the window is hashed from
 * `(window index, seed)`, so two characters with different `blinkSeed`s never
 * blink in lockstep while the same character blinks identically on every
 * render. Pure — no clock, no RNG.
 */
export function getBlinkStateAt(
  timeSec: number,
  seed = 0,
  intervalSec: number = DEFAULT_BLINK_INTERVAL_SEC,
): boolean {
  if (!Number.isFinite(timeSec) || timeSec < 0) return false;
  if (!Number.isFinite(intervalSec) || intervalSec <= 0) return false;
  const dur = Math.min(BLINK_DUR_SEC, intervalSec * 0.5);
  const idx = Math.floor(timeSec / intervalSec);
  const phase = timeSec - idx * intervalSec;
  const span = Math.max(0, intervalSec - dur);
  const offset = hash01(idx * 2654435761 + Math.trunc(seed) * 40503) * span;
  return phase >= offset && phase < offset + dur;
}
