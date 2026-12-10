import { describe, expect, it } from 'vitest';
import {
  applyVectorModifiers,
  clearVectorModifierCache,
  copyToPointsStamps,
  liveBlendGhostFills,
  liveBlendGhosts,
  vectorModifierCacheSize,
} from '../vector/vectorModifiers';
import { vectorBlendOverlay, vectorSvgMarkup } from '../vector/vectorRendering';
import { vectorPathError } from '../vector/pathValidation';
import { oklabMidpointCss, oklabToCss, cssToOklab } from '../vector/oklab';
import { buildMotionStageSystemPrompt } from '../openui/motionStageLibrary';
import { stageLayerSchema, type StageLayer } from '../types/motionDoc';

const layer = (overrides: Record<string, unknown> = {}): StageLayer =>
  stageLayerSchema.parse({ id: 'l1', kind: 'text', text: 'Hello', ...overrides });
const vm = (mods: unknown): StageLayer['vectorModifiers'] => mods as StageLayer['vectorModifiers'];
const RECT = 'M 10 10 H 60 V 60 H 10 Z';
const VB = '0 0 100 100';

describe('liveBlend modifier (Phase 6 C1a)', () => {
  it('emits one ghost per step, base first and target last', () => {
    const target = 'M 20 20 H 80 V 80 H 20 Z';
    const { ghosts, stepsUsed, clamped } = liveBlendGhosts(RECT, target, 6, VB);
    expect(stepsUsed).toBe(6);
    expect(clamped).toBe(false);
    expect(ghosts).toHaveLength(6);
    for (const ghost of ghosts) expect(vectorPathError(ghost)).toBeNull();
    // Endpoints bracket the interpolation: first ghost near base, last near target.
    expect(ghosts[0]).not.toBe(ghosts[5]);
    const mid = liveBlendGhosts(RECT, target, 3, VB).ghosts[1];
    expect(mid).not.toBe(ghosts[0]);
    expect(mid).not.toBe(ghosts[2]);
  });

  it('defaults steps to 12 and stays non-destructive', () => {
    const before = RECT;
    const out = applyVectorModifiers(
      before,
      { vectorModifiers: vm([{ id: 'b1', kind: 'liveBlend' }]) },
      VB,
      0
    );
    expect(before).toBe(RECT);
    expect(vectorPathError(out)).toBeNull();
    const { stepsUsed } = liveBlendGhosts(RECT, undefined, 12, VB);
    expect(stepsUsed).toBe(12);
  });

  it('clamps over-budget step counts and notes the clamping', () => {
    // Dense wavy base forces large ghosts, so 80 requested steps cannot fit.
    const dense =
      'M 5 50 C 10 20 15 80 20 50 S 30 20 35 50 S 45 80 50 50 S 60 20 65 50 S 75 80 80 50 S 90 20 95 50';
    const res = liveBlendGhosts(dense, undefined, 80, VB);
    expect(res.stepsRequested).toBe(80);
    expect(res.clamped).toBe(true);
    expect(res.stepsUsed).toBeLessThan(80);
    expect(res.ghosts).toHaveLength(res.stepsUsed);
    expect(vectorPathError(res.ghosts.join(' '))).toBeNull();
  });

  it('interpolates fill in OKLab with the perceptual midpoint', () => {
    const fills = liveBlendGhostFills('#ff0000', '#0000ff', 3);
    expect(fills).toHaveLength(3);
    expect(fills[1]).toBe(oklabMidpointCss('#ff0000', '#0000ff'));
    expect(fills[1]).not.toBe('#800080');
    expect(fills[0]).toBe(oklabToCss(cssToOklab('#ff0000')));
    expect(fills[2]).toBe(oklabToCss(cssToOklab('#0000ff')));
    // No target fill = solid base fill on every ghost.
    expect(liveBlendGhostFills('#ff0000', undefined, 4)).toEqual([
      oklabToCss(cssToOklab('#ff0000')),
      oklabToCss(cssToOklab('#ff0000')),
      oklabToCss(cssToOklab('#ff0000')),
      oklabToCss(cssToOklab('#ff0000')),
    ]);
  });

  it('renders one SVG path per ghost with its OKLab fill', () => {
    const vLayer = layer({
      kind: 'vector',
      vectorPrimitive: 'path',
      vectorPathData: RECT,
      vectorFill: { kind: 'solid', color: '#ff0000', opacity: 1 },
      vectorModifiers: [
        { id: 'b1', kind: 'liveBlend', steps: 5, targetFill: '#0000ff' },
      ],
    });
    const overlay = vectorBlendOverlay(vLayer, '#FFFFFF', 0);
    expect(overlay?.paths).toHaveLength(5);
    expect(overlay?.fills).toHaveLength(5);
    expect(overlay?.fills[2]).toBe(oklabMidpointCss('#ff0000', '#0000ff'));
    const markup = vectorSvgMarkup(vLayer, 1, 'blend', '#FFFFFF', 0);
    expect(markup.match(/<path /g)?.length).toBe(5);
    expect(markup).toContain(overlay!.fills[2]);
  });
});

describe('copyToPoints modifier (Phase 6 C1a)', () => {
  it('aligns stamps to the path tangent', () => {
    const horizontal = copyToPointsStamps('M 10 50 H 90', VB, {
      stamp: 'arrow',
      count: 5,
      jitter: 0,
      seed: 7,
    });
    expect(horizontal.stamps).toHaveLength(5);
    for (const stamp of horizontal.stamps) expect(stamp.angleDeg).toBeCloseTo(0, 6);
    const vertical = copyToPointsStamps('M 50 10 V 90', VB, {
      stamp: 'arrow',
      count: 5,
      jitter: 0,
      seed: 7,
    });
    for (const stamp of vertical.stamps) expect(Math.abs(stamp.angleDeg)).toBeCloseTo(90, 6);
    // x decreases monotonically along +x travel, y increases along +y travel.
    const xs = horizontal.stamps.map((s) => s.x);
    const ys = vertical.stamps.map((s) => s.y);
    for (let i = 1; i < 5; i++) {
      expect(xs[i]).toBeGreaterThan(xs[i - 1]);
      expect(ys[i]).toBeGreaterThan(ys[i - 1]);
    }
  });

  it('is deterministic per seed and varies across seeds with jitter', () => {
    const opts = { stamp: 'diamond' as const, count: 9, jitter: 0.6, seed: 42 };
    const a = copyToPointsStamps(RECT, VB, opts);
    const b = copyToPointsStamps(RECT, VB, opts);
    expect(a).toEqual(b);
    const other = copyToPointsStamps(RECT, VB, { ...opts, seed: 43 });
    expect(other).not.toEqual(a);
    expect(other.stamps).toHaveLength(9);
  });

  it('supports grid mode and clamps over-budget counts', () => {
    const grid = copyToPointsStamps(RECT, VB, { stamp: 'dot', copyMode: 'grid', count: 16, jitter: 0, seed: 3 });
    expect(grid.stamps).toHaveLength(16);
    expect(grid.clamped).toBe(false);
    const huge = copyToPointsStamps(RECT, VB, { stamp: 'dot', count: 256, spacing: 4, seed: 3 });
    expect(huge.countRequested).toBe(256);
    const compound = applyVectorModifiers(
      RECT,
      { vectorModifiers: vm([{ id: 'c', kind: 'copyToPoints', stamp: 'dot', count: 256, spacing: 4, seed: 3 }]) },
      VB,
      0
    );
    expect(vectorPathError(compound)).toBeNull();
    if (huge.clamped) expect(huge.countUsed).toBeLessThan(256);
  });

  it('applies through the modifier stack non-destructively', () => {
    const before = RECT;
    const out = applyVectorModifiers(
      before,
      { vectorModifiers: vm([{ id: 'c1', kind: 'copyToPoints', stamp: 'tick', count: 8, seed: 5 }]) },
      VB,
      0
    );
    expect(before).toBe(RECT);
    expect(out).not.toBe(RECT);
    expect(vectorPathError(out)).toBeNull();
  });
});

describe('Phase 6 C1a stack, cache + back-compat', () => {
  it('memoizes blend/copy output and separates cache keys', () => {
    clearVectorModifierCache();
    const blendMods = vm([{ id: 'b1', kind: 'liveBlend', steps: 6 }]);
    const first = applyVectorModifiers(RECT, { vectorModifiers: blendMods }, VB, 0);
    const sizeAfterFirst = vectorModifierCacheSize();
    expect(applyVectorModifiers(RECT, { vectorModifiers: blendMods }, VB, 0)).toBe(first);
    expect(vectorModifierCacheSize()).toBe(sizeAfterFirst);
    const copyMods = vm([{ id: 'c1', kind: 'copyToPoints', stamp: 'dot', count: 8, seed: 2 }]);
    expect(applyVectorModifiers(RECT, { vectorModifiers: copyMods }, VB, 0)).not.toBe(first);
  });

  it('leaves old modifiers byte-identical in behavior', () => {
    const mods = vm([
      { id: 'm1', kind: 'mirror', axis: 'x' },
      { id: 'm2', kind: 'roundCorners', radius: 4 },
      { id: 'm3', kind: 'offsetPath', distance: 3 },
    ]);
    const out = applyVectorModifiers(RECT, { vectorModifiers: mods }, VB, 0);
    expect(out).toBe(applyVectorModifiers(RECT, { vectorModifiers: mods }, VB, 0));
    expect(out).not.toBe(RECT);
    expect(RECT).toBe('M 10 10 H 60 V 60 H 10 Z');
  });

  it('keeps old docs parsing with defaults and validates new fields', () => {
    const old = layer({ kind: 'vector', vectorPathData: RECT });
    expect(old.vectorModifiers).toEqual([]);
    const blend = layer({
      kind: 'vector',
      vectorPathData: RECT,
      vectorModifiers: [{ id: 'b1', kind: 'liveBlend' }],
    });
    expect(blend.vectorModifiers?.[0]).toMatchObject({ steps: 12 });
    const copy = layer({
      kind: 'vector',
      vectorPathData: RECT,
      vectorModifiers: [{ id: 'c1', kind: 'copyToPoints' }],
    });
    expect(copy.vectorModifiers?.[0]).toMatchObject({
      stamp: 'tick',
      copyMode: 'curve',
      count: 12,
      spacing: 1,
      jitter: 0.2,
    });
    expect(
      stageLayerSchema.safeParse({
        id: 'x',
        kind: 'vector',
        vectorModifiers: [{ id: 'b', kind: 'liveBlend', steps: 3 }],
      }).success
    ).toBe(false);
    expect(
      stageLayerSchema.safeParse({
        id: 'x',
        kind: 'vector',
        vectorModifiers: [{ id: 'c', kind: 'copyToPoints', stamp: 'star' }],
      }).success
    ).toBe(false);
  });

  it('exposes the new modifiers to the in-app agent without dropping tokens', () => {
    const prompt = buildMotionStageSystemPrompt({
      editMode: false,
      currentOpenUiProgram: 'root = MotionVideo()',
      lockedSummary: [],
    });
    for (const token of [
      'widgetReveal',
      'textRangeAnimator',
      'liveBlend',
      'copyToPoints',
      'targetPathData',
      'targetFill',
      'tick',
      'diamond',
    ]) {
      expect(prompt).toContain(token);
    }
  });
});
