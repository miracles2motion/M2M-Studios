import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FONT_AXES,
  FONT_AXIS_BOUNDS,
  canvasFontShorthand,
  fontAxisCss,
  fontAxisSupport,
  primaryFontFamily,
  resolveFontAxes,
} from '../fonts/fontAxes';
import { evaluateLayerStateValues } from '../stage/motionEvaluator';

const INTER = '"Inter Variable", "Inter", system-ui, sans-serif';
const SERIF = '"Instrument Serif", Georgia, serif';
const BRICOLAGE = '"Bricolage Grotesque Variable", "Bricolage Grotesque", sans-serif';
const FIGTREE = '"Figtree Variable", "Figtree", sans-serif';

describe('fontAxes — family resolution', () => {
  it('reads the first family out of a CSS stack', () => {
    expect(primaryFontFamily(INTER)).toBe('Inter Variable');
    expect(primaryFontFamily(SERIF)).toBe('Instrument Serif');
  });

  it('reports axes only for bundled variable faces', () => {
    expect(fontAxisSupport(INTER)).toEqual({ wght: true, wdth: false, slnt: false });
    expect(fontAxisSupport(BRICOLAGE)).toEqual({ wght: true, wdth: true, slnt: false });
    expect(fontAxisSupport(SERIF)).toEqual({ wght: false, wdth: false, slnt: false });
  });
});

describe('fontAxes — value resolution', () => {
  it('falls back to the static fontWeight when no axis is set', () => {
    expect(resolveFontAxes({ fontWeight: 500 }).weight).toBe(500);
  });

  it('prefers the axis channel over the static weight', () => {
    expect(resolveFontAxes({ fontWeight: 500, fontAxisWeight: 812 }).weight).toBe(812);
  });

  it('clamps every channel to its published bounds', () => {
    const axes = resolveFontAxes({ fontAxisWeight: 5000, fontAxisWidth: 1, fontAxisSlant: -99 });
    expect(axes.weight).toBe(FONT_AXIS_BOUNDS.weight.max);
    expect(axes.widthPct).toBe(FONT_AXIS_BOUNDS.widthPct.min);
    expect(axes.slantDeg).toBe(FONT_AXIS_BOUNDS.slantDeg.min);
  });

  it('defaults to the shipped static weight so old projects decode unchanged', () => {
    expect(resolveFontAxes({}).weight).toBe(DEFAULT_FONT_AXES.weight);
  });
});

describe('fontAxes — CSS and canvas parity', () => {
  it('emits weight only for a family with no width or slant axis', () => {
    const css = fontAxisCss({ weight: 640, widthPct: 140, slantDeg: 8 }, INTER);
    expect(css.fontWeight).toBe(640);
    expect(css.fontStretch).toBeUndefined();
    expect(css.fontStyle).toBeUndefined();
  });

  it('emits stretch for a family with a width axis', () => {
    const css = fontAxisCss({ weight: 640, widthPct: 140, slantDeg: 0 }, BRICOLAGE);
    expect(css.fontStretch).toBe('140.0%');
    expect(css.fontStyle).toBeUndefined();
  });

  it('emits oblique for a family with a slant axis', () => {
    const css = fontAxisCss({ weight: 640, widthPct: 100, slantDeg: 8 }, FIGTREE);
    expect(css.fontStyle).toBe('oblique 8.00deg');
    expect(css.fontStretch).toBeUndefined();
  });

  it('lets an explicit italic override win over the slant axis', () => {
    expect(fontAxisCss({ weight: 400, widthPct: 100, slantDeg: 8 }, FIGTREE, 'italic').fontStyle).toBe('italic');
  });

  it('builds the same weight and slant into the canvas shorthand', () => {
    const shorthand = canvasFontShorthand({ weight: 640, widthPct: 100, slantDeg: 8 }, FIGTREE, 48);
    expect(shorthand).toBe('oblique 8.00deg 640 48px ' + FIGTREE);
  });

  it('omits slant from the shorthand when the family has no slant axis', () => {
    const shorthand = canvasFontShorthand({ weight: 640, widthPct: 100, slantDeg: 8 }, INTER, 48);
    expect(shorthand).toBe('640 48px ' + INTER);
  });
});

describe('fontAxes — keyframeable through the sub-beat state machine', () => {
  it('interpolates weight between two states that both define it', () => {
    const states = [
      { atSec: 0, durationSec: 1, easing: 'linear' as const, fontAxisWeight: 300 },
      { atSec: 1, durationSec: 1, easing: 'linear' as const, fontAxisWeight: 900 },
    ];
    const mid = evaluateLayerStateValues({ scaleMul: 1, opacity: 1, rotateDeg: 0, fontAxisWeight: 300 }, states, 1.5);
    expect(mid.fontAxisWeight).toBeCloseTo(600, 5);
  });

  it('switches discretely when only the incoming state defines the axis', () => {
    const states = [{ atSec: 0.5, durationSec: 1, easing: 'linear' as const, fontAxisWeight: 900 }];
    const before = evaluateLayerStateValues({ scaleMul: 1, opacity: 1, rotateDeg: 0 }, states, 0.2);
    const after = evaluateLayerStateValues({ scaleMul: 1, opacity: 1, rotateDeg: 0 }, states, 0.6);
    expect(before.fontAxisWeight).toBeUndefined();
    expect(after.fontAxisWeight).toBe(900);
  });
});
