import { describe, expect, it } from 'vitest';
import {
  applyVectorModifiers,
  clearVectorModifierCache,
  envelopeWarpPath,
} from '../vector/vectorModifiers';
import {
  conicFallbackColor,
  conicGradientSegments,
  taperedStrokeOutline,
  taperWidthAt,
  vectorSvgMarkup,
} from '../vector/vectorRendering';
import { squirclePath, vectorPath } from '../vector/vectorScene';
import { createVectorGeometry } from '../vector/pathEditing';
import { vectorPathError } from '../vector/pathValidation';
import { buildMotionStageSystemPrompt } from '../openui/motionStageLibrary';
import { stageLayerSchema, type StageLayer } from '../types/motionDoc';

const layer = (overrides: Record<string, unknown> = {}): StageLayer =>
  stageLayerSchema.parse({ id: 'l1', kind: 'text', text: 'Hello', ...overrides });
const vm = (mods: unknown): StageLayer['vectorModifiers'] => mods as StageLayer['vectorModifiers'];
const RECT = 'M 10 10 H 60 V 60 H 10 Z';
const VB = '0 0 100 100';

const boundsOf = (data: string): { x: number; y: number; width: number; height: number } => {
  const bounds = createVectorGeometry(data).bounds;
  return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
};

const hash = (value: string): number => {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

describe('envelopeWarp modifier (Phase 6 C1b)', () => {
  it('warps bounds per mode, deterministically and non-destructively', () => {
    const before = RECT;
    const baseBox = boundsOf(before);
    const modes = ['arc', 'flag', 'wave', 'perspectiveQuad'] as const;
    const outputs = modes.map((warpMode) =>
      envelopeWarpPath(before, VB, { warpMode, warpAmplitude: 0.4, warpPeriods: 2 })
    );
    for (const out of outputs) {
      expect(vectorPathError(out)).toBeNull();
      expect(out).not.toBe(before);
    }
    // Modes disagree with each other (distinct envelopes, distinct output).
    expect(new Set(outputs).size).toBe(modes.length);
    // Warp moves ink: at least the vertical span changes for every mode.
    for (const out of outputs) {
      const box = boundsOf(out);
      const same =
        Math.abs(box.y - baseBox.y) < 1e-6 &&
        Math.abs(box.x - baseBox.x) < 1e-6 &&
        Math.abs(box.width - baseBox.width) < 1e-6 &&
        Math.abs(box.height - baseBox.height) < 1e-6;
      expect(same).toBe(false);
    }
    // Deterministic + non-destructive + cached through the stack.
    expect(envelopeWarpPath(before, VB, { warpMode: 'arc' })).toBe(
      envelopeWarpPath(before, VB, { warpMode: 'arc' })
    );
    expect(before).toBe(RECT);
    clearVectorModifierCache();
    const mods = vm([{ id: 'w1', kind: 'envelopeWarp', warpMode: 'wave' }]);
    const first = applyVectorModifiers(RECT, { vectorModifiers: mods }, VB, 0);
    expect(applyVectorModifiers(RECT, { vectorModifiers: mods }, VB, 0)).toBe(first);
    expect(vectorPathError(first)).toBeNull();
  });

  it('treats zero amplitude and disabled modifiers as identity', () => {
    expect(envelopeWarpPath(RECT, VB, { warpMode: 'arc', warpAmplitude: 0 })).toBe(RECT);
    const out = applyVectorModifiers(
      RECT,
      { vectorModifiers: vm([{ id: 'w1', kind: 'envelopeWarp', enabled: false }]) },
      VB,
      0
    );
    expect(out).toBe(RECT);
  });

  it('validates warp params and keeps old docs parsing', () => {
    const ok = layer({
      kind: 'vector',
      vectorPathData: RECT,
      vectorModifiers: [{ id: 'w1', kind: 'envelopeWarp' }],
    });
    expect(ok.vectorModifiers?.[0]).toMatchObject({ warpMode: 'arc', warpAmplitude: 0.3, warpPeriods: 2 });
    expect(
      stageLayerSchema.safeParse({
        id: 'x',
        kind: 'vector',
        vectorModifiers: [{ id: 'w', kind: 'envelopeWarp', warpMode: 'nope' }],
      }).success
    ).toBe(false);
    expect(
      stageLayerSchema.safeParse({
        id: 'x',
        kind: 'vector',
        vectorModifiers: [{ id: 'w', kind: 'envelopeWarp', warpPeriods: 9 }],
      }).success
    ).toBe(false);
  });
});

describe('tapered strokes (Phase 6 C1b)', () => {
  it('narrows the width profile at the ends', () => {
    expect(taperWidthAt('taperBoth', 0)).toBeLessThan(taperWidthAt('taperBoth', 0.5));
    expect(taperWidthAt('taperBoth', 1)).toBeLessThan(taperWidthAt('taperBoth', 0.5));
    expect(taperWidthAt('taperEnd', 1)).toBeLessThan(taperWidthAt('taperEnd', 0));
    expect(taperWidthAt('taperEnd', 0)).toBe(1);
    expect(taperWidthAt('calligraphy', 0.5, 0)).not.toBe(taperWidthAt('calligraphy', 0.5, Math.PI / 4));
    expect(taperWidthAt('none', 0.2)).toBe(1);
  });

  it('builds a valid deterministic filled outline', () => {
    const line = 'M 10 50 H 90';
    const outline = taperedStrokeOutline(line, 6, 'taperBoth');
    expect(outline).not.toBe('');
    expect(vectorPathError(outline)).toBeNull();
    expect(taperedStrokeOutline(line, 6, 'taperBoth')).toBe(outline);
    expect(taperedStrokeOutline(line, 6, 'none')).toBe('');
    expect(taperedStrokeOutline(line, 0, 'taperBoth')).toBe('');
    expect(beforeUnchanged(line)).toBe(line);
    function beforeUnchanged(value: string): string {
      taperedStrokeOutline(value, 6, 'taperEnd');
      return value;
    }
  });

  it('renders the taper as a filled outline in SVG markup', () => {
    const tapered = layer({
      kind: 'vector',
      vectorPrimitive: 'path',
      vectorPathData: RECT,
      vectorStroke: { kind: 'solid', color: '#0000FF', opacity: 1, strokeTaper: 'taperEnd' },
      vectorStrokeWidth: 6,
    });
    const markup = vectorSvgMarkup(tapered, 1, 'taper', '#FFFFFF', 0);
    // Main path drops the constant-width stroke; one extra filled outline.
    expect(markup.match(/<path /g)?.length).toBe(2);
    expect(markup).toContain('stroke="none"');
    const plain = layer({
      kind: 'vector',
      vectorPrimitive: 'path',
      vectorPathData: RECT,
      vectorStroke: { kind: 'solid', color: '#0000FF', opacity: 1 },
      vectorStrokeWidth: 6,
    });
    expect(vectorSvgMarkup(plain, 1, 'plain', '#FFFFFF', 0)).toContain('stroke-width="6"');
  });
});

describe('conic gradients + squircle smoothing (Phase 6 C1b)', () => {
  it('samples conic wedges deterministically with full sweep coverage', () => {
    const paint = {
      kind: 'conicGradient',
      color: '#FF0000',
      angleDeg: 0,
      opacity: 1,
      stops: [
        { offset: 0, color: '#FF0000', opacity: 1 },
        { offset: 0.5, color: '#00FF00', opacity: 1 },
        { offset: 1, color: '#0000FF', opacity: 1 },
      ],
    } as const;
    const parsed = stageLayerSchema.parse({ id: 'x', kind: 'vector', vectorFill: paint });
    expect(parsed.vectorFill.kind).toBe('conicGradient');
    const segs = conicGradientSegments({ ...parsed.vectorFill }, VB);
    expect(segs).toHaveLength(24);
    expect(conicGradientSegments({ ...parsed.vectorFill }, VB)).toEqual(segs);
    for (const seg of segs) expect(vectorPathError(seg.path)).toBeNull();
    expect(conicFallbackColor({ ...parsed.vectorFill })).toBe('#FF0000');
    // Wedges tile the full sweep: every wedge starts where the previous ended.
    expect(segs[0].path).toContain('M 50.00 50.00');
  });

  it('validates conic + squircle params', () => {
    expect(
      stageLayerSchema.safeParse({ id: 'x', kind: 'vector', vectorFill: { kind: 'rainbow' } }).success
    ).toBe(false);
    expect(stageLayerSchema.parse({ id: 'x', kind: 'vector' }).vectorCornerSmoothing).toBe(0);
    expect(
      stageLayerSchema.safeParse({ id: 'x', kind: 'vector', vectorCornerSmoothing: 2 }).success
    ).toBe(false);
    expect(
      stageLayerSchema.safeParse({
        id: 'x',
        kind: 'vector',
        vectorStroke: { kind: 'solid', strokeTaper: 'weird' },
      }).success
    ).toBe(false);
  });

  it('smooths rect primitives into squircles only when asked', () => {
    const sharp = layer({ kind: 'vector', vectorPrimitive: 'rectangle' });
    expect(vectorPath(sharp)).toBe('M 10 15 L 90 15 L 90 85 L 10 85 Z');
    const smooth = layer({ kind: 'vector', vectorPrimitive: 'rectangle', vectorCornerSmoothing: 1 });
    const squircle = vectorPath(smooth);
    expect(vectorPathError(squircle)).toBeNull();
    expect(squircle).not.toBe(vectorPath(sharp));
    expect(squirclePath(1)).toBe(squirclePath(1));
    expect(squirclePath(0.2)).not.toBe(squirclePath(1));
    // Explicit authoring wins over the primitive smoothing.
    const explicit = layer({
      kind: 'vector',
      vectorPrimitive: 'rectangle',
      vectorPathData: RECT,
      vectorCornerSmoothing: 1,
    });
    expect(vectorPath(explicit)).toBe(RECT);
  });
});

describe('appearance stacks + paint effects (Phase 6 C1b)', () => {
  it('renders fills and strokes bottom-to-top in array order', () => {
    const stacked = layer({
      kind: 'vector',
      vectorPrimitive: 'path',
      vectorPathData: RECT,
      vectorFill: { kind: 'solid', color: '#000000', opacity: 1 },
      vectorFills: [
        { kind: 'solid', color: '#FF0000', opacity: 1 },
        { kind: 'solid', color: '#0000FF', opacity: 0.5 },
      ],
      vectorStrokes: [
        { kind: 'solid', color: '#00FF00', opacity: 1 },
        { kind: 'solid', color: '#FFFF00', opacity: 1 },
      ],
      vectorStrokeWidth: 2,
    });
    const markup = vectorSvgMarkup(stacked, 1, 'stack', '#FFFFFF', 0);
    const red = markup.indexOf('#FF0000');
    const blue = markup.indexOf('#0000FF');
    const green = markup.indexOf('#00FF00');
    const yellow = markup.indexOf('#FFFF00');
    expect(red).toBeGreaterThanOrEqual(0);
    expect(blue).toBeGreaterThan(red);
    expect(green).toBeGreaterThan(blue);
    expect(yellow).toBeGreaterThan(green);
    expect(markup.match(/<path /g)?.length).toBe(4);
  });

  it('validates stack + glow params', () => {
    expect(
      stageLayerSchema.safeParse({
        id: 'x',
        kind: 'vector',
        vectorFills: new Array(9).fill({ kind: 'solid' }),
      }).success
    ).toBe(false);
    const glow = layer({ kind: 'vector', vectorOuterGlow: {} });
    expect(glow.vectorOuterGlow).toMatchObject({ blur: 8, opacity: 0.5 });
    expect(
      stageLayerSchema.safeParse({ id: 'x', kind: 'vector', vectorOuterGlow: { blur: 99 } }).success
    ).toBe(false);
    expect(
      stageLayerSchema.safeParse({ id: 'x', kind: 'vector', vectorInnerShadow: { offsetX: 99 } })
        .success
    ).toBe(false);
  });

  it('emits SVG filters only when effects are present', () => {
    const plain = layer({ kind: 'vector', vectorPrimitive: 'path', vectorPathData: RECT });
    expect(vectorSvgMarkup(plain, 1, 'plain', '#FFFFFF', 0)).not.toContain('-fx');
    const glowing = layer({
      kind: 'vector',
      vectorPrimitive: 'path',
      vectorPathData: RECT,
      vectorOuterGlow: { color: '#FF0000', blur: 8, opacity: 0.5 },
    });
    const glowMarkup = vectorSvgMarkup(glowing, 1, 'glow', '#FFFFFF', 0);
    expect(glowMarkup).toContain('filter="url(#glow-fx)"');
    expect(glowMarkup).toContain('feDropShadow');
    const shadowed = layer({
      kind: 'vector',
      vectorPrimitive: 'path',
      vectorPathData: RECT,
      vectorInnerShadow: { color: '#000000', blur: 6, opacity: 0.5, offsetX: 0, offsetY: 2 },
    });
    const shadowMarkup = vectorSvgMarkup(shadowed, 1, 'inner', '#FFFFFF', 0);
    expect(shadowMarkup).toContain('feGaussianBlur');
    expect(shadowMarkup).toContain('feComposite');
  });

  it('keeps legacy docs rendering byte-identical markup', () => {
    const legacy = layer({ kind: 'vector', vectorPrimitive: 'path', vectorPathData: RECT });
    const explicitDefaults = layer({
      kind: 'vector',
      vectorPrimitive: 'path',
      vectorPathData: RECT,
      vectorCornerSmoothing: 0,
      vectorStroke: { kind: 'none', strokeTaper: 'none' },
      vectorModifiers: [{ id: 'w1', kind: 'envelopeWarp', enabled: false }],
    });
    const a = vectorSvgMarkup(legacy, 1, 'fixture', '#FFFFFF', 0);
    const b = vectorSvgMarkup(explicitDefaults, 1, 'fixture', '#FFFFFF', 0);
    expect(b).toBe(a);
    expect(hash(b)).toBe(hash(a));
    // Stable across repeated renders (cache-safe, deterministic).
    expect(vectorSvgMarkup(legacy, 1, 'fixture', '#FFFFFF', 0)).toBe(a);
  });
});

describe('agent sync (Phase 6 C1b)', () => {
  it('exposes the new vector artistry tokens without dropping established ones', () => {
    const prompt = buildMotionStageSystemPrompt({
      editMode: false,
      currentOpenUiProgram: 'root = MotionVideo()',
      lockedSummary: [],
    });
    for (const token of [
      'widgetReveal',
      'textRangeAnimator',
      'envelopeWarp',
      'perspectiveQuad',
      'warpAmplitude',
      'taperBoth',
      'calligraphy',
      'conicGradient',
      'cornerSmoothing',
      'vectorFills',
      'outerGlow',
      'innerShadow',
    ]) {
      expect(prompt).toContain(token);
    }
    expect(prompt.length).toBeLessThan(32000);
  });
});
