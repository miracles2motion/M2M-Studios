/**
 * Ink-Story-Shorts Phase 1 — deterministic word-timed visemes + blink track.
 *
 * Guards the three properties the whole feature rests on: the phoneme
 * heuristic produces the expected mouth for known words, silence really is
 * `rest`, and the evaluator is a pure function (identical input => identical
 * output, no clock, no RNG) so Stage and MP4 export never disagree.
 */
import { describe, expect, it } from 'vitest';
import {
  buildMouthTrack,
  classifyWordMouthCues,
  getBlinkStateAt,
  getMouthShapeAt,
  type MouthTrackCue,
} from '../audio/lipSyncVisemes';

const word = (w: string, start: number, end: number) => ({ word: w, start, end });

/** Shape at the middle of a word's window — the nucleus the author will read. */
function shapeAtMid(cues: readonly MouthTrackCue[], start: number, end: number): string {
  return getMouthShapeAt(cues, (start + end) / 2);
}

describe('classifyWordMouthCues — phoneme heuristic', () => {
  it.each([
    ['boom', 'round'], // o -> rounded, m/b bookends
    ['see', 'wide'], // ee -> spread
    ['hah', 'open'], // a -> open
    ['map', 'open'], // a nucleus between bilabials
  ])('%s => %s at the word midpoint', (w, expected) => {
    const cues = classifyWordMouthCues(w, 0.2, 1.0);
    expect(cues.length).toBeGreaterThan(0);
    expect(shapeAtMid(cues, 0.2, 1.0)).toBe(expected);
  });

  it('tiles the authored window exactly with non-overlapping cues', () => {
    const start = 0.13;
    const end = 0.87;
    const cues = classifyWordMouthCues('breakfast', start, end);
    expect(cues[0].start).toBe(start);
    expect(cues[cues.length - 1].end).toBe(end);
    for (let i = 1; i < cues.length; i++) {
      expect(cues[i].start).toBeGreaterThanOrEqual(cues[i - 1].end);
      expect(cues[i].start).toBeGreaterThan(cues[i - 1].start);
    }
    for (const cue of cues) {
      expect(cue.start).toBeGreaterThanOrEqual(start);
      expect(cue.end).toBeLessThanOrEqual(end);
      expect(cue.end).toBeGreaterThan(cue.start);
    }
  });

  it('degrades to [] for empty words and non-positive windows instead of throwing', () => {
    expect(classifyWordMouthCues('', 0, 1)).toEqual([]);
    expect(classifyWordMouthCues('123 !!', 0, 1)).toEqual([]);
    expect(classifyWordMouthCues('hi', 1, 1)).toEqual([]);
    expect(classifyWordMouthCues('hi', 2, 1)).toEqual([]);
    expect(classifyWordMouthCues('hi', Number.NaN, 1)).toEqual([]);
  });

  it('is a pure function of its arguments', () => {
    const a = classifyWordMouthCues('conversation', 0.4, 1.9);
    const b = classifyWordMouthCues('conversation', 0.4, 1.9);
    expect(a).toEqual(b);
  });
});

describe('buildMouthTrack — ordering, clamping and silence', () => {
  it('orders unsorted timings and leaves silence gaps as rest', () => {
    const track = buildMouthTrack([
      word('world', 1.0, 1.4),
      word('hello', 0.1, 0.5),
      word('again', 2.0, 2.4),
    ]);
    expect(track.map((c) => c.start)).toEqual([...track.map((c) => c.start)].sort((x, y) => x - y));
    // Gaps: 0.5..1.0 and 1.4..2.0 contain no cue.
    expect(getMouthShapeAt(track, 0.7)).toBe('rest');
    expect(getMouthShapeAt(track, 1.7)).toBe('rest');
    expect(getMouthShapeAt(track, 0.3)).not.toBe('rest');
    expect(getMouthShapeAt(track, 1.2)).not.toBe('rest');
  });

  it('clips overlapping words so two shapes never share an instant', () => {
    const track = buildMouthTrack([word('first', 0.0, 1.0), word('second', 0.6, 1.5)]);
    for (let i = 1; i < track.length; i++) {
      expect(track[i].start).toBeGreaterThanOrEqual(track[i - 1].end);
    }
    // 0.6..1.0 belongs to the earlier word only.
    expect(getMouthShapeAt(track, 0.99)).not.toBe('rest');
  });

  it('skips zero-length and non-finite entries without throwing', () => {
    expect(buildMouthTrack([word('bad', 1, 1), word('ok', 2, 2.4)])).not.toEqual([]);
    expect(buildMouthTrack([])).toEqual([]);
  });

  it('produces byte-identical tracks for the same input (determinism)', () => {
    const input = [word('fresh', 0.1, 0.45), word('bread', 0.48, 0.85), word('today', 1.0, 1.5)];
    expect(buildMouthTrack(input)).toEqual(buildMouthTrack([...input].reverse()));
  });

  it('reports rest before the first cue and after the last', () => {
    const track = buildMouthTrack([word('hi', 1, 1.3)]);
    expect(getMouthShapeAt(track, 0)).toBe('rest');
    expect(getMouthShapeAt(track, 1.3)).toBe('rest');
    expect(getMouthShapeAt([], 0.5)).toBe('rest');
    expect(getMouthShapeAt(track, Number.NaN)).toBe('rest');
  });
});

describe('getBlinkStateAt — seeded deterministic schedule', () => {
  it('is stable across calls and never returns a non-boolean', () => {
    for (const t of [0, 0.37, 2.6, 9.99, 60]) {
      const a = getBlinkStateAt(t, 42, 2.6);
      expect(a).toBe(getBlinkStateAt(t, 42, 2.6));
      expect(typeof a).toBe('boolean');
    }
  });

  it('treats negative/non-finite time and non-positive intervals as never blinking', () => {
    expect(getBlinkStateAt(-0.5)).toBe(false);
    expect(getBlinkStateAt(Number.POSITIVE_INFINITY)).toBe(false);
    expect(getBlinkStateAt(1, 0, 0)).toBe(false);
    expect(getBlinkStateAt(1, 0, -2)).toBe(false);
  });

  it('fires exactly one blink per interval window', () => {
    const interval = 2.6;
    const step = 0.01;
    const horizon = interval * 20;
    let episodes = 0;
    let prev = false;
    for (let t = 0; t < horizon; t += step) {
      const now = getBlinkStateAt(t, 7, interval);
      if (now && !prev) episodes++;
      prev = now;
    }
    expect(episodes).toBe(20);
  });

  it('different seeds desynchronise two characters', () => {
    const step = 0.01;
    let differing = 0;
    for (let t = 0; t < 30; t += step) {
      if (getBlinkStateAt(t, 1, 2.6) !== getBlinkStateAt(t, 2, 2.6)) differing++;
    }
    expect(differing).toBeGreaterThan(0);
  });
});
