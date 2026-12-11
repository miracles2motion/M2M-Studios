import { describe, expect, it } from 'vitest';
import {
  encodeStyledCharLines,
  parseStyledTextLine,
  sliceStyledTextMarkup,
  stripStyledTextMarkup,
  styledCharLines,
  tokenizeStyledTextLine,
  SELECTION_EDGE,
  SELECTION_FILL,
} from '../text/styledTextMarkup';
import {
  convergeFieldTokens,
  duplicatorPoses,
  frameDecorationGeometry,
  thermalHeatColor,
  thermalStippleDots,
} from '../stage/primitives';
import {
  applyVectorModifiers,
  clearVectorModifierCache,
  vectorModifierCacheSize,
  vectorModifierCacheKey,
} from '../vector/vectorModifiers';
import { vectorGradientStops, vectorRenderPath } from '../vector/vectorScene';
import { layoutItemsInBox } from '../types/layoutContainers';
import { computeSmartSnap } from '../stage/smartGuides';
import {
  cssToOklab,
  mixOklab,
  oklabMidpointCss,
  oklabToCss,
  resolveGradientStops,
  srgbToHex,
  srgbToOklab,
} from '../vector/oklab';
import {
  cardWidgetKindSchema,
  stageLayerSchema,
  type StageLayer,
} from '../types/motionDoc';
import { buildMotionStageSystemPrompt } from '../openui/motionStageLibrary';

const layer = (overrides: Record<string, unknown> = {}): StageLayer =>
  stageLayerSchema.parse({ id: 'l1', kind: 'text', text: 'Hello', ...overrides });
const vm = (mods: unknown): StageLayer['vectorModifiers'] => mods as StageLayer['vectorModifiers'];

describe('[[selection]] markup (Phase 5 item 9)', () => {
  const SAMPLE = 'Hello [[world]] and ==pill== *em* ~ul~ ~~gone~~';

  it('tokenizes selection runs distinctly from the other four marks', () => {
    const runs = parseStyledTextLine(SAMPLE);
    expect(runs.find((r) => r.text === 'world')?.selection).toBe(true);
    expect(runs.find((r) => r.text === 'pill')?.highlight).toBe(true);
    expect(runs.find((r) => r.text === 'em')?.accent).toBe(true);
    expect(runs.find((r) => r.text === 'ul')?.underline).toBe(true);
    expect(runs.find((r) => r.text === 'gone')?.strikethrough).toBe(true);
    expect(runs.find((r) => r.text === 'Hello ')?.selection).toBe(false);
  });

  it('strips, slices and word-tokenizes without leaking delimiters', () => {
    expect(stripStyledTextMarkup(SAMPLE)).toBe('Hello world and pill em ul gone');
    expect(sliceStyledTextMarkup(SAMPLE, 11)).toBe('Hello [[world]]');
    const words = tokenizeStyledTextLine('a [[b c]] d');
    expect(words.map((w) => `${w.text}:${w.selection ? 'sel' : 'plain'}`).join('|')).toBe(
      'a:plain| :plain|b:sel| :sel|c:sel| :plain|d:plain'
    );
  });

  it('round-trips through styled char lines including selection', () => {
    const lines = styledCharLines(SAMPLE);
    expect(lines[0].filter((c) => c.kind === 'selection').map((c) => c.ch).join('')).toBe('world');
    expect(encodeStyledCharLines(lines)).toBe(SAMPLE);
  });

  it('exports the shared OS selection style constants', () => {
    expect(SELECTION_FILL).toBe('rgba(37, 99, 235, 0.22)');
    expect(SELECTION_EDGE).toBe('#2563EB');
  });
});

describe('commercial orbitRing extension (Phase 5 item 9)', () => {
  const items = Array.from({ length: 6 }, (_, i) => ({ label: `#${i + 1}` }));
  const base = { kind: 'duplicator', duplicatorItems: items, duplicatorDistribution: 'orbitRing' };

  it('legacy docs (no new fields) keep the exact legacy poses', () => {
    const legacy = duplicatorPoses(layer(base), 1.25);
    // Legacy reference: circular ring, turns-speed angle, authored order.
    const speed = 0.3;
    const innerCount = 4;
    expect(legacy).toHaveLength(6);
    for (let i = 0; i < 6; i++) {
      const isInner = i < innerCount;
      const ringN = isInner ? innerCount : 2;
      const ringIdx = isInner ? i : i - innerCount;
      const r = 0.28 * (isInner ? 0.58 : 1.0);
      const dir = isInner ? 1 : -0.75;
      const angle = (ringIdx / ringN) * Math.PI * 2 + 1.25 * speed * dir;
      expect(legacy[i].nx).toBeCloseTo(Math.cos(angle) * r, 10);
      expect(legacy[i].ny).toBeCloseTo(Math.sin(angle) * r, 10);
    }
  });

  it('elliptical radii scale axes independently and Z-sort back-to-front', () => {
    const ext = duplicatorPoses(
      layer({ ...base, radiusXPct: 40, radiusYPct: 10, orbitAngularSpeedDegPerSec: 90 }),
      0.5
    );
    expect(ext).toHaveLength(6);
    for (let i = 1; i < ext.length; i++) expect(ext[i].depth).toBeGreaterThanOrEqual(ext[i - 1].depth - 1e-9);
    // Ellipse: horizontal reach exceeds vertical reach.
    const maxNx = Math.max(...ext.map((p) => Math.abs(p.nx)));
    const maxNy = Math.max(...ext.map((p) => Math.abs(p.ny)));
    expect(maxNx).toBeGreaterThan(maxNy * 1.5);
  });

  it('deg/sec angular speed advances one quarter turn per second at 90°/s', () => {
    const spec = { ...base, radiusXPct: 28, radiusYPct: 28, orbitAngularSpeedDegPerSec: 90 };
    const at0 = duplicatorPoses(layer(spec), 0);
    const at1 = duplicatorPoses(layer(spec), 1);
    const p0 = at0.find((p) => p.index === 0)!;
    const p1 = at1.find((p) => p.index === 0)!;
    expect(p0.nx).toBeCloseTo(0.28 * 0.58, 8);
    expect(p0.ny).toBeCloseTo(0, 8);
    expect(p1.nx).toBeCloseTo(0, 8);
    expect(p1.ny).toBeCloseTo(0.28 * 0.58, 8);
  });
});

describe('frameDecoration + thermal/converge geometry (Phase 5 item 9)', () => {
  it('frameDecorationGeometry covers all four modes deterministically', () => {
    expect(frameDecorationGeometry('none')).toEqual({ kind: 'none', handles: [], dots: [], ticks: [] });
    expect(frameDecorationGeometry('selectionHandles').handles).toHaveLength(4);
    expect(frameDecorationGeometry('cornerRegistrationDots').dots).toHaveLength(4);
    expect(frameDecorationGeometry('crosshairTicks').ticks.length).toBeGreaterThan(8);
    expect(frameDecorationGeometry('selectionHandles')).toEqual(frameDecorationGeometry('selectionHandles'));
  });

  it('thermal stipple is seeded, deterministic and ignites with progress', () => {
    const a = thermalStippleDots('layer-1', 7, 60, 0.5);
    const b = thermalStippleDots('layer-1', 7, 60, 0.5);
    expect(a).toEqual(b);
    const other = thermalStippleDots('layer-1', 8, 60, 0.5);
    expect(other).not.toEqual(a);
    expect(a).toHaveLength(60);
    const cold = thermalStippleDots('layer-1', 7, 60, 0);
    const hot = thermalStippleDots('layer-1', 7, 60, 1);
    const mean = (dots: typeof a): number => dots.reduce((s, d) => s + d.alpha, 0) / dots.length;
    expect(mean(hot)).toBeGreaterThan(mean(a));
    expect(mean(a)).toBeGreaterThan(mean(cold));
    expect(thermalHeatColor(0)).toBe('rgb(49,46,129)');
    expect(thermalHeatColor(1)).toBe('rgb(255,255,255)');
  });

  it('convergeField tokens implode toward the target as progress rises', () => {
    const start = convergeFieldTokens('layer-2', 3, 10, 0);
    const end = convergeFieldTokens('layer-2', 3, 10, 1);
    expect(start).toEqual(convergeFieldTokens('layer-2', 3, 10, 0));
    const spread = (toks: typeof start): number =>
      toks.reduce((s, t) => s + Math.hypot(t.u - 0.5, t.v - 0.42), 0) / toks.length;
    expect(spread(end)).toBeLessThan(spread(start));
    expect(end[0].glyph).toBeTruthy();
  });
});

describe('vectorModifiers[] stack (Phase 5 item 10)', () => {
  const RECT = 'M 10 10 H 60 V 60 H 10 Z';

  it('leaves the authored base path untouched (non-destructive)', () => {
    const before = RECT;
    const mods = vm([
      { id: 'm1', kind: 'mirror', axis: 'x' },
      { id: 'm2', kind: 'roundCorners', radius: 4 },
      { id: 'm3', kind: 'offsetPath', distance: 3 },
    ]);
    const out = applyVectorModifiers(before, { vectorModifiers: mods }, '0 0 100 100', 0);
    expect(typeof out).toBe('string');
    expect(out.length).toBeGreaterThan(0);
    expect(before).toBe(RECT);
  });

  it('is a no-op without modifiers and memoizes repeated frames', () => {
    clearVectorModifierCache();
    expect(applyVectorModifiers(RECT, { vectorModifiers: [] }, '0 0 100 100', 3)).toBe(RECT);
    const mods = vm([{ id: 'm1', kind: 'roundCorners', radius: 4 }]);
    const first = applyVectorModifiers(RECT, { vectorModifiers: mods }, '0 0 100 100', 0);
    const sizeAfterFirst = vectorModifierCacheSize();
    const second = applyVectorModifiers(RECT, { vectorModifiers: mods }, '0 0 100 100', 0);
    expect(second).toBe(first);
    expect(vectorModifierCacheSize()).toBe(sizeAfterFirst);
  });

  it('liveBoolean fuses an operand and mirror flips deterministically', () => {
    const bool = applyVectorModifiers(
      RECT,
      {
        vectorModifiers: vm([
          { id: 'b1', kind: 'liveBoolean', operation: 'union', operandPathData: 'M 40 40 H 90 V 90 H 40 Z' },
        ]),
      },
      '0 0 100 100',
      0
    );
    expect(bool).not.toBe(RECT);
    const mirrorX = applyVectorModifiers(RECT, { vectorModifiers: vm([{ id: 'm', kind: 'mirror', axis: 'x' }]) }, '0 0 100 100', 0);
    const mirrorY = applyVectorModifiers(RECT, { vectorModifiers: vm([{ id: 'm', kind: 'mirror', axis: 'y' }]) }, '0 0 100 100', 0);
    // Both flips move the geometry (new strings) and are deterministic.
    expect(mirrorX).not.toBe(RECT);
    expect(mirrorY).not.toBe(RECT);
    expect(mirrorX).toBe(
      applyVectorModifiers(RECT, { vectorModifiers: vm([{ id: 'm', kind: 'mirror', axis: 'x' }]) }, '0 0 100 100', 0)
    );
    const asym = 'M 10 10 H 40 V 60 H 10 Z';
    expect(
      applyVectorModifiers(asym, { vectorModifiers: vm([{ id: 'm', kind: 'mirror', axis: 'x' }]) }, '0 0 100 100', 0)
    ).not.toBe(
      applyVectorModifiers(asym, { vectorModifiers: vm([{ id: 'm', kind: 'mirror', axis: 'y' }]) }, '0 0 100 100', 0)
    );
  });

  it('sketchBoil steps deterministically with time but is stable inside a step', () => {
    const mods = vm([{ id: 's', kind: 'sketchBoil', boilFps: 8, amount: 4, seed: 11 }]);
    const wobble = 'M 10 10 C 30 5 50 15 60 40 C 55 60 20 55 10 10 Z';
    const t0 = applyVectorModifiers(wobble, { vectorModifiers: mods }, '0 0 100 100', 0.01);
    const t0b = applyVectorModifiers(wobble, { vectorModifiers: mods }, '0 0 100 100', 0.05);
    const t1 = applyVectorModifiers(wobble, { vectorModifiers: mods }, '0 0 100 100', 0.5);
    expect(t0b).toBe(t0);
    expect(t1).not.toBe(t0);
    expect(wobble).toContain('C 30 5');
  });

  it('vectorRenderPath applies modifiers while vectorPath stays base', () => {
    const vLayer = layer({
      kind: 'vector',
      vectorPrimitive: 'path',
      vectorPathData: RECT,
      vectorModifiers: [{ id: 'm1', kind: 'offsetPath', distance: 5 }],
    });
    expect(vLayer.vectorPathData).toBe(RECT);
    expect(vectorRenderPath(vLayer, 0)).not.toBe(RECT);
  });

  it('cache key separates boil steps and modifier sets', () => {
    const mods = vm([{ id: 's', kind: 'sketchBoil', boilFps: 8, amount: 4, seed: 11 }]);
    const props = { vectorModifiers: mods };
    expect(vectorModifierCacheKey(RECT, props, '0 0 100 100', 0.01)).toBe(
      vectorModifierCacheKey(RECT, props, '0 0 100 100', 0.05)
    );
    expect(vectorModifierCacheKey(RECT, props, '0 0 100 100', 0.01)).not.toBe(
      vectorModifierCacheKey(RECT, props, '0 0 100 100', 0.5)
    );
  });
});

describe('OKLab gradients (Phase 5 item 10)', () => {
  it('converts white/black/red accurately and round-trips hex', () => {
    const white = srgbToOklab({ r: 1, g: 1, b: 1 });
    expect(white.l).toBeCloseTo(1, 3);
    expect(white.a).toBeCloseTo(0, 3);
    expect(white.b).toBeCloseTo(0, 3);
    const black = srgbToOklab({ r: 0, g: 0, b: 0 });
    expect(black.l).toBeCloseTo(0, 3);
    const red = srgbToOklab({ r: 1, g: 0, b: 0 });
    expect(red.l).toBeCloseTo(0.62796, 3);
    expect(red.a).toBeCloseTo(0.22486, 3);
    expect(oklabToCss(cssToOklab('#FFFFFF'))).toBe('#ffffff');
    expect(srgbToHex({ r: 1, g: 0, b: 0 })).toBe('#ff0000');
  });

  it('mixes symmetrically and the perceptual midpoint differs from sRGB averaging', () => {
    const mid = mixOklab(cssToOklab('#ff0000'), cssToOklab('#0000ff'), 0.5);
    expect(mid).toEqual(mixOklab(cssToOklab('#0000ff'), cssToOklab('#ff0000'), 0.5));
    const perceptual = oklabMidpointCss('#ff0000', '#0000ff');
    expect(perceptual).not.toBe('#800080');
  });

  it('keeps srgb stops byte-identical and subdivides oklab stops', () => {
    const stops = [
      { offset: 0, color: '#ff0000', opacity: 1 },
      { offset: 1, color: '#0000ff', opacity: 1 },
    ];
    expect(resolveGradientStops(stops, 'srgb')).toEqual(stops);
    const perceptual = resolveGradientStops(stops, 'oklab');
    expect(perceptual.length).toBeGreaterThan(2);
    expect(perceptual[0]).toEqual({ offset: 0, color: '#ff0000', opacity: 1 });
    expect(perceptual[perceptual.length - 1].color).toBe('#0000ff');
  });

  it('vectorGradientStops honors paint colorSpace with srgb default', () => {
    const paint = { kind: 'linearGradient', color: '#ff0000', secondaryColor: '#0000ff', opacity: 1 } as Parameters<typeof vectorGradientStops>[0];
    expect(vectorGradientStops(paint)).toEqual([
      { offset: 0, color: '#ff0000', opacity: 1 },
      { offset: 1, color: '#0000ff', opacity: 1 },
    ]);
    const wide = vectorGradientStops({ ...paint, colorSpace: 'oklab' });
    expect(wide.length).toBeGreaterThan(2);
  });
});

describe('autoLayout hug/fill/fixed axes (Phase 5 item 10)', () => {
  const box = { x: 50, y: 50, widthPct: 60, heightPct: 40 };
  const items = [
    { id: 'a', widthPct: 10, heightPct: 8 },
    { id: 'b', widthPct: 12, heightPct: 8 },
  ];
  const baseOptions = {
    mode: 'row',
    gapPct: 2,
    paddingPct: 2,
    justify: 'start',
    align: 'center',
    columns: 2,
    fillWidth: false,
  } as const;

  it('legacy behavior is unchanged when no axis mode is set', () => {
    const fixed = layoutItemsInBox(box, { ...baseOptions }, items);
    expect(fixed.computedBox).toBeUndefined();
    const hug = layoutItemsInBox(box, { ...baseOptions, sizing: 'hug' }, items);
    expect(hug.computedBox).toBeDefined();
    expect(hug.computedBox?.widthPct).toBeCloseTo(10 + 12 + 2 + 4, 6);
  });

  it('widthMode hug wraps width while heightMode fixed keeps container height', () => {
    const res = layoutItemsInBox(box, { ...baseOptions, widthMode: 'hug', heightMode: 'fixed' }, items);
    expect(res.computedBox?.widthPct).toBeCloseTo(10 + 12 + 2 + 4, 6);
    expect(res.computedBox?.heightPct).toBeCloseTo(40, 6);
  });

  it('fill stretches the axis to the stage cap', () => {
    const res = layoutItemsInBox(box, { ...baseOptions, widthMode: 'fill' }, items);
    expect(res.computedBox?.widthPct).toBe(96);
  });

  it('explicit fixed beats the legacy sizing hug flag per axis', () => {
    const res = layoutItemsInBox(box, { ...baseOptions, sizing: 'hug', heightMode: 'fixed' }, items);
    expect(res.computedBox?.heightPct).toBeCloseTo(40, 6);
    expect(res.computedBox?.widthPct).toBeLessThan(60);
  });
});

describe('magnetic smart guides (Phase 5 item 10)', () => {
  const siblings = [
    { id: 'b', x: 70, y: 50, widthPct: 20, heightPct: 20 },
    { id: 'c', x: 20, y: 80, widthPct: 10, heightPct: 10 },
  ];

  it('snaps a matching edge within threshold and emits a guide', () => {
    // Moving box 20 wide centred at 59.5: right edge 69.5 ≈ sibling left edge 60? no —
    // sibling b spans 60..80; moving right edge at 60 snaps to 60.
    const res = computeSmartSnap({ id: 'a', x: 50.4, y: 50, widthPct: 20, heightPct: 20 }, siblings, 1.2);
    // Left edges: 40.4 vs 60 (Δ19.6); right edges: 60.4 vs 60 (Δ0.4) → snaps.
    expect(res.snappedX).toBe(true);
    expect(res.x).toBeCloseTo(50, 6);
    expect(res.guides.some((g) => g.axis === 'v' && Math.abs(g.pos - 60) < 1e-9)).toBe(true);
  });

  it('leaves distant boxes alone but still reports Alt distances', () => {
    const res = computeSmartSnap({ id: 'a', x: 5, y: 5, widthPct: 6, heightPct: 6 }, siblings, 1.2);
    expect(res.snappedX).toBe(false);
    expect(res.snappedY).toBe(false);
    expect(res.x).toBe(5);
    expect(res.distances.length).toBeGreaterThan(0);
  });

  it('never snaps a layer to itself', () => {
    const res = computeSmartSnap({ id: 'b', x: 70, y: 50, widthPct: 20, heightPct: 20 }, siblings, 5);
    expect(res.snappedX).toBe(false);
    expect(res.snappedY).toBe(false);
  });
});

describe('schema back-compat (Phase 5 items 9+10)', () => {
  it('old docs parse with new fields defaulted and unchanged behavior', () => {
    const old = layer({ kind: 'duplicator', duplicatorDistribution: 'orbitRing' });
    expect(old.vectorModifiers).toEqual([]);
    expect(old.frameDecoration).toBe('none');
    expect(old.revealEffect).toBe('none');
    expect(old.orbitAngularSpeedDegPerSec).toBeUndefined();
    expect(old.radiusXPct).toBeUndefined();
    expect(old.vectorFill.colorSpace ?? 'srgb').toBe('srgb');
    expect(old.autoLayout).toBeUndefined();
    // Legacy orbit output has no perspective dimming.
    const poses = duplicatorPoses(old, 0.7);
    expect(poses.every((p) => p.opacity === 1)).toBe(true);
  });

  it('new fields validate and new widget kinds register', () => {
    expect(cardWidgetKindSchema.safeParse('ComposerPromptCard').success).toBe(true);
    const next = layer({
      kind: 'vector',
      vectorPathData: 'M 0 0 H 10 V 10 H 0 Z',
      vectorModifiers: [{ id: 'm1', kind: 'sketchBoil', boilFps: 8, amount: 2, seed: 5 }],
      vectorFill: { kind: 'linearGradient', color: '#ff0000', secondaryColor: '#0000ff', colorSpace: 'oklab' },
      frameDecoration: 'cornerRegistrationDots',
      revealEffect: 'thermalDiffusion',
      revealSeed: 42,
      autoLayout: { mode: 'column', widthMode: 'hug', heightMode: 'fixed' },
    });
    expect(next.vectorModifiers).toHaveLength(1);
    expect(next.vectorFill.colorSpace).toBe('oklab');
    expect(next.autoLayout?.widthMode).toBe('hug');
  });

  it('rejects out-of-range orbit/modifier values', () => {
    expect(stageLayerSchema.safeParse({ id: 'x', kind: 'duplicator', orbitAngularSpeedDegPerSec: 900 }).success).toBe(false);
    expect(
      stageLayerSchema.safeParse({ id: 'x', kind: 'vector', vectorModifiers: [{ id: 'm', kind: 'nope' }] }).success
    ).toBe(false);
  });
});

describe('agent + prompt parity (Phase 5 items 9+10)', () => {
  const prompt = buildMotionStageSystemPrompt({
    editMode: false,
    currentOpenUiProgram: 'root = MotionVideo()',
    lockedSummary: [],
  });

  it('keeps the established authoring tokens', () => {
    for (const token of ['widgetReveal', 'textRangeAnimator']) expect(prompt).toContain(token);
  });

  it('exposes every Milestone B Slice 5 authorable field', () => {
    for (const token of [
      '[[',
      'selection',
      'ComposerPromptCard',
      'frameDecoration',
      'selectionHandles',
      'cornerRegistrationDots',
      'crosshairTicks',
      'thermalDiffusion',
      'convergeField',
      'revealSeed',
      'orbitAngularSpeedDegPerSec',
      'radiusXPct',
      'radiusYPct',
      'vectorModifiers',
      'liveBoolean',
      'sketchBoil',
      'roundCorners',
      'offsetPath',
      'oklab',
      'colorSpace',
      'widthMode',
      'heightMode',
    ]) {
      expect(prompt).toContain(token);
    }
  });
});

describe('Phase B renderer bug fixes (§8)', () => {
  it('Bug1: export decoration box uses intrinsic size, not rotation-expanded AABB', async () => {
    const { unscaledLayerBoxPx } = await import('../types/layerBoxModel');
    const { measureLayerSafeBox } = await import('../ops/safeZoneEngine');
    const base = { id: 'x', kind: 'text' as const, name: 'X', x: 50, y: 50, widthPct: 40, fontSizeMu: 5, text: 'Hello', textRole: 'title' as const, align: 'center' as const, colorTone: 'primary' as const, fontWeight: 700 as const, rotationDeg: 30, frameDecoration: 'cornerRegistrationDots' as const };
    const intrinsic = unscaledLayerBoxPx(base as never, 1920, 1080);
    const aabb = measureLayerSafeBox(base as never, '16:9');
    // AABB height (rotation-expanded) must exceed intrinsic height at 30deg - the old bug sized dots by AABB.
    expect((aabb.heightPct / 100) * 1080).toBeGreaterThan(intrinsic.heightPx);
    expect(intrinsic.heightPx).toBeGreaterThan(0);
  });
  it('Bug2: measured text height carries >=0.25em headroom and lineHeight floor is applied by callers', async () => {
    const { measureTextBox } = await import('../stage/textMeasure');
    const tight = measureTextBox({ text: 'gypsy', fontSizePx: 50, lineHeight: 1.0, maxWidthPx: 600, mu: 10 });
    const floor = measureTextBox({ text: 'gypsy', fontSizePx: 50, lineHeight: 1.25, maxWidthPx: 600, mu: 10 });
    expect(tight.heightPx).toBeGreaterThanOrEqual(50 * 1.0 + 12.5); // 1 line + 0.25em
    expect(floor.heightPx).toBeGreaterThan(tight.heightPx);
  });
  it('Bug3+4: cursor label colors validate (hex) and readable ink picks contrast-safe on accent', async () => {
    const { cursorChoreographySchema } = await import('../types/motionDoc');
    const ok = cursorChoreographySchema.parse({ waypoints: [{ tSec: 0, xPct: 50, yPct: 50 }], labelBgColor: '#84CC16', labelTextColor: '#111111' });
    expect(ok.labelBgColor).toBe('#84CC16');
    expect(() => cursorChoreographySchema.parse({ waypoints: [{ tSec: 0, xPct: 50, yPct: 50 }], labelBgColor: 'red' })).toThrow();
    const { pickReadableInk } = await import('../marketplace/wcagContrast');
    expect(['#111111', '#FFFFFF']).toContain(pickReadableInk('#84CC16', '#FFFFFF', '#111111'));
  });
});
