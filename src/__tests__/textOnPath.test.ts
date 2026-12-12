import { describe, expect, it } from 'vitest';
import { layoutTextOnPath, samplePath, textOnPathRunLength } from '../text/textOnPath';
import { AUTO_KERN_PAIRS, kernedRunEm, kerningOffsets } from '../text/kerning';

/** A straight horizontal path 200 units long, so positions are easy to reason about. */
const STRAIGHT = 'M 0 0 L 200 0';
/** A closed square, which has a return half where the tangent points backwards. */
const SQUARE = 'M 0 0 L 100 0 L 100 100 L 0 100 Z';

const fixedWidth = (width: number) => () => width;

describe('textOnPath — sampling', () => {
  it('reports the path length', () => {
    expect(samplePath(STRAIGHT)!.length).toBeCloseTo(200, 3);
  });

  it('returns null for a malformed path instead of throwing', () => {
    expect(samplePath('not a path')).toBeNull();
  });

  it('samples a point and tangent along a straight path', () => {
    const point = samplePath(STRAIGHT)!.pointAt(50);
    expect(point.x).toBeCloseTo(50, 3);
    expect(point.y).toBeCloseTo(0, 3);
    expect(point.angleDeg).toBeCloseTo(0, 3);
  });
});

describe('textOnPath — layout', () => {
  it('places one glyph per character', () => {
    const glyphs = layoutTextOnPath('ABC', STRAIGHT, fixedWidth(10));
    expect(glyphs).toHaveLength(3);
    expect(glyphs.map((g) => g.char)).toEqual(['A', 'B', 'C']);
  });

  it('advances each glyph by its own width', () => {
    const glyphs = layoutTextOnPath('ABC', STRAIGHT, fixedWidth(10));
    // Each glyph sits at the midpoint of its own advance: 5, 15, 25.
    expect(glyphs[0].x).toBeCloseTo(5, 3);
    expect(glyphs[1].x).toBeCloseTo(15, 3);
    expect(glyphs[2].x).toBeCloseTo(25, 3);
  });

  it('applies tracking between glyphs', () => {
    const glyphs = layoutTextOnPath('AB', STRAIGHT, fixedWidth(10), { tracking: 10 });
    expect(glyphs[1].x).toBeCloseTo(25, 3);
  });

  it('centres the run on the path when asked', () => {
    const glyphs = layoutTextOnPath('AB', STRAIGHT, fixedWidth(10), { align: 'center' });
    // Run is 20 wide on a 200 path, so it starts at 90 and the first glyph sits at 95.
    expect(glyphs[0].x).toBeCloseTo(95, 3);
  });

  it('flips glyphs on the return half so text never renders upside down', () => {
    const glyphs = layoutTextOnPath('ABCDEFGH', SQUARE, fixedWidth(10));
    const upsideDown = glyphs.filter((g) => g.angleDeg > 90 || g.angleDeg < -90);
    expect(upsideDown).toHaveLength(0);
  });

  it('returns an empty layout for empty text', () => {
    expect(layoutTextOnPath('', STRAIGHT, fixedWidth(10))).toEqual([]);
  });

  it('reports the run length for fit checks', () => {
    expect(textOnPathRunLength('ABC', fixedWidth(10), 2)).toBeCloseTo(34, 5);
  });
});

describe('kerning', () => {
  it('applies no adjustment when kerning is off', () => {
    expect(kerningOffsets('AV', { mode: 'none' })).toEqual([0, 0]);
  });

  it('tightens a known loose pair in auto mode', () => {
    const offsets = kerningOffsets('AV', { mode: 'auto' });
    expect(offsets[1]).toBeCloseTo(AUTO_KERN_PAIRS.AV, 5);
  });

  it('leaves an unlisted pair alone in auto mode', () => {
    expect(kerningOffsets('AB', { mode: 'auto' })[1]).toBe(0);
  });

  it('lets a manual pair override the automatic value', () => {
    const offsets = kerningOffsets('AV', { mode: 'manual', pairs: { AV: -0.1 } });
    expect(offsets[1]).toBeCloseTo(-0.1, 5);
  });

  it('adds the base tracking to every character', () => {
    const offsets = kerningOffsets('ABC', { mode: 'none', baseTrackingEm: -0.02 });
    expect(offsets).toEqual([-0.02, -0.02, -0.02]);
  });

  it('sums to a smaller run when kerning tightens', () => {
    const loose = kernedRunEm('AV', { mode: 'none' });
    const tight = kernedRunEm('AV', { mode: 'auto' });
    expect(tight).toBeLessThan(loose);
  });
});
