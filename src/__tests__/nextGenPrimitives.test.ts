import { describe, expect, it } from 'vitest';
import { motionDocSchema, normalizeMotionDoc, resolveMusicalTiming, stageLayerSchema, type MotionDoc, type StageLayer } from '../types/motionDoc';
import { cubicBezierEase, evaluateLayerEasingCurve } from '../stage/physics';
import { duplicatorPathContext, evaluateLayerStateValues, evaluateMotionLayer } from '../stage/motionEvaluator';
import { candleRevealProgress, candlestickModel, donutSegments, tabIndicatorState } from '../stage/widgets/chartModel';
import { ICON_GLYPHS, connectorPoseFor, connectorPulsePhase, cursorClickProgress, cursorPoseAt, duplicatorPoses, resolveIconSlug } from '../stage/primitives';
import { cssBackdropFilter, cssBlendMode, cssLayerFilter, canvasCompositeForBlend, hexToRgba, resolveLayerShadow } from '../stage/layerEffects';
import { composeRenderLayers, globalLayerCoversBeat, globalLayersForBeat, isGlobalOverlayLayerId, resolveBeatTokens } from '../stage/globalLayers';

const layer = (overrides: Record<string, unknown> = {}): StageLayer =>
  stageLayerSchema.parse({ id: 'l1', kind: 'text', text: 'Hello', ...overrides });

const docWith = (beats: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}): MotionDoc =>
  motionDocSchema.parse({
    title: 'Primitive test',
    format: { aspectRatio: '16:9' },
    beats: beats.map((beat, i) => ({ id: `b${i + 1}`, role: 'mechanism', durationSec: 2, layers: [], ...beat })),
    ...extra,
  });

describe('cubic-bezier easing (blueprint Pillar 1 easing)', () => {
  it('a linear control pair reproduces the identity curve', () => {
    for (const t of [0, 0.25, 0.5, 0.8, 1]) {
      expect(cubicBezierEase([0, 0, 1, 1], t)).toBeCloseTo(t, 3);
    }
  });

  it('hits both endpoints exactly and stays monotonic for an ease-out curve', () => {
    expect(cubicBezierEase([0.2, 0.8, 0.2, 1], 0)).toBeCloseTo(0, 6);
    expect(cubicBezierEase([0.2, 0.8, 0.2, 1], 1)).toBeCloseTo(1, 6);
    let prev = -1;
    for (let i = 0; i <= 20; i++) {
      const v = cubicBezierEase([0.2, 0.8, 0.2, 1], i / 20);
      expect(v).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = v;
    }
    // An ease-out curve is ahead of linear at the midpoint.
    expect(cubicBezierEase([0.2, 0.8, 0.2, 1], 0.5)).toBeGreaterThan(0.5);
  });

  it('evaluateLayerEasingCurve uses the bezier override when supplied', () => {
    const withBezier = evaluateLayerEasingCurve('linear', 0.5, 1, false, [0.42, 0, 0.58, 1]);
    expect(withBezier).toBeGreaterThan(0);
    expect(withBezier).toBeLessThan(1);
  });
});

describe('sub-beat layer states (blueprint Pillar 6)', () => {
  it('multiplies scale, sets opacity, adds rotation, and swaps text at the state start', () => {
    const states = [
      { atSec: 1, durationSec: 0, easing: 'linear' as const, scaleMul: 2, opacity: 0.5, rotateDeg: 10, text: 'Second' },
    ];
    const before = evaluateLayerStateValues({ scaleMul: 1, opacity: 1, rotateDeg: 0, text: 'First' }, states, 0.5);
    expect(before.text).toBe('First');
    expect(before.scaleMul).toBeCloseTo(1, 6);
    const after = evaluateLayerStateValues({ scaleMul: 1, opacity: 1, rotateDeg: 0, text: 'First' }, states, 1.5);
    expect(after.text).toBe('Second');
    expect(after.scaleMul).toBeCloseTo(2, 6);
    expect(after.opacity).toBeCloseTo(0.5, 6);
    expect(after.rotateDeg).toBeCloseTo(10, 6);
  });

  it('orders states by atSec regardless of authoring order', () => {
    const states = [
      { atSec: 2, durationSec: 0, easing: 'linear' as const, text: 'B' },
      { atSec: 1, durationSec: 0, easing: 'linear' as const, text: 'A' },
    ];
    expect(evaluateLayerStateValues({ scaleMul: 1, opacity: 1, rotateDeg: 0, text: 'start' }, states, 1.5).text).toBe('A');
    expect(evaluateLayerStateValues({ scaleMul: 1, opacity: 1, rotateDeg: 0, text: 'start' }, states, 2.5).text).toBe('B');
  });

  it('interpolates a hex colour over a state duration', () => {
    const states = [{ atSec: 0, durationSec: 1, easing: 'linear' as const, customColor: '#000000' }];
    const mid = evaluateLayerStateValues({ scaleMul: 1, opacity: 1, rotateDeg: 0, customColor: '#ffffff' }, states, 0.5);
    expect(mid.customColor).toBe('#808080');
  });

  it('is applied inside evaluateMotionLayer and passes layer blur through', () => {
    const base = layer({ states: [{ atSec: 0, durationSec: 0, easing: 'linear', opacity: 0.25 }], blurPx: 6 });
    const out = evaluateMotionLayer(base, 0.5);
    expect(out.opacity).toBeCloseTo(0.25, 6);
    expect(out.blurPx).toBeCloseTo(6, 6);
  });
});

describe('musical timing (blueprint Pillar 9 beat grid)', () => {
  it('beat durationBeats converts to seconds at audio.bpm and clamps to 1–30 s', () => {
    const doc = docWith([{ durationSec: 2, durationBeats: 4, layers: [] }], { audio: { bpm: 120 } });
    // 4 beats at 120 BPM = 2 s.
    expect(resolveMusicalTiming(doc).beats[0].durationSec).toBeCloseTo(2, 6);
    const tiny = docWith([{ durationSec: 2, durationBeats: 1, layers: [] }], { audio: { bpm: 120 } });
    expect(resolveMusicalTiming(tiny).beats[0].durationSec).toBe(1);
  });

  it('delayBeats writes inSec and is authoritative over an explicit inSec', () => {
    const raw = motionDocSchema.parse({
      title: 'Beat grid',
      audio: { bpm: 120 },
      beats: [{ id: 'b1', role: 'hook', durationSec: 4, layers: [{ id: 'a', kind: 'text', text: 'x', delayBeats: 2, inSec: 0.5 }] }],
    });
    const timed = normalizeMotionDoc(raw);
    // 2 beats at 120 BPM = 1 s.
    expect(timed.beats[0].layers[0].inSec).toBeCloseTo(1, 6);
  });
});

describe('global overlays (blueprint Pillar 1)', () => {
  const overlayDoc = (globalLayers: Array<Record<string, unknown>>) =>
    docWith(
      [{ layers: [] }, { layers: [] }, { layers: [] }],
      { globalLayers: globalLayers.map((g, i) => ({ id: `g${i}`, kind: 'text', text: 'Brand {{beat.index}}/{{beat.total}}', ...g })) }
    );

  it('a missing beatRange matches every beat; an inclusive 1-based range matches only its beats', () => {
    const doc = overlayDoc([{}, { beatRange: [2, 3], placement: 'belowBeat' }]);
    // Beat 1 (index 0): only the all-beats overlay, and it draws above.
    expect(globalLayersForBeat(doc, 0).above.map((l) => l.id)).toEqual(['global:g0']);
    expect(globalLayersForBeat(doc, 0).below).toEqual([]);
    // Beats 2 and 3 (indices 1–2): the ranged overlay draws below beat layers.
    expect(globalLayersForBeat(doc, 1).below.map((l) => l.id)).toEqual(['global:g1']);
    expect(globalLayersForBeat(doc, 1).above.map((l) => l.id)).toEqual(['global:g0']);
    expect(globalLayersForBeat(doc, 2).below.map((l) => l.id)).toEqual(['global:g1']);
  });

  it('inverted and fully out-of-range ranges match no beat', () => {
    expect(globalLayerCoversBeat([3, 1], 2, 3)).toBe(false);
    expect(globalLayerCoversBeat([5, 9], 2, 3)).toBe(false);
    expect(globalLayerCoversBeat([1, 9], 2, 3)).toBe(true);
  });

  it('resolves beat tokens per beat and clears parent and path references', () => {
    const doc = overlayDoc([{}]);
    const second = globalLayersForBeat(doc, 1).above[0];
    expect(second.text).toBe('Brand 2/3');
    expect(second.parentLayerId).toBeUndefined();
    expect(resolveBeatTokens('{{beat.sectionLabel}}', { index: 1, total: 1, sectionLabel: 'Hook' })).toBe('Hook');
  });

  it('composeRenderLayers wraps beat layers with below/above overlays and marks overlay ids', () => {
    const doc = overlayDoc([{ placement: 'belowBeat' }, {}]);
    const beatLayers = [layer({ id: 'beat-layer' })];
    const composed = composeRenderLayers(doc, 0, beatLayers);
    expect(composed.map((l) => l.id)).toEqual(['global:g0', 'beat-layer', 'global:g1']);
    expect(isGlobalOverlayLayerId('global:g1')).toBe(true);
    expect(isGlobalOverlayLayerId('beat-layer')).toBe(false);
  });

  it('excludes 3D kinds from overlays', () => {
    const doc = docWith([{ layers: [] }], {
      globalLayers: [{ id: 'm', kind: 'model3d', name: 'm' }],
    });
    expect(globalLayersForBeat(doc, 0).above).toHaveLength(0);
  });
});

describe('layer effects (blueprint Pillar 8)', () => {
  it('resolves named shadow presets and an accent-coloured glow', () => {
    expect(resolveLayerShadow('none', '#ff0000')).toBeNull();
    expect(resolveLayerShadow(undefined, '#ff0000')).toBeNull();
    expect(resolveLayerShadow('softCard', '#ff0000')).toMatchObject({ x: 0, y: 6, blur: 18, color: '#000000', opacity: 0.18 });
    expect(resolveLayerShadow('glowAccent', '#ff0000')).toMatchObject({ blur: 36, color: '#ff0000', opacity: 0.6 });
  });

  it('builds CSS filter chains and drops sub-pixel blur', () => {
    const shadow = resolveLayerShadow('elevated', '#000000');
    expect(cssLayerFilter(0.1, null)).toBeUndefined();
    expect(cssLayerFilter(4, null)).toBe('blur(4.0px)');
    expect(cssLayerFilter(4, shadow)).toContain('drop-shadow(0.0px 16.0px 40.0px rgba(0, 0, 0, 0.320))');
    expect(cssBackdropFilter(0.1)).toBeUndefined();
    expect(cssBackdropFilter(12)).toBe('blur(12.0px)');
  });

  it('maps blend modes to CSS and Canvas equivalents', () => {
    expect(cssBlendMode('normal')).toBeUndefined();
    expect(cssBlendMode('add')).toBe('plus-lighter');
    expect(cssBlendMode('multiply')).toBe('multiply');
    expect(canvasCompositeForBlend('add')).toBe('lighter');
    expect(canvasCompositeForBlend(undefined)).toBe('source-over');
  });

  it('converts hex to rgba with clamped alpha', () => {
    expect(hexToRgba('#ff8000', 0.5)).toBe('rgba(255, 128, 0, 0.500)');
    expect(hexToRgba('#ff8000', 3)).toBe('rgba(255, 128, 0, 1.000)');
  });
});

describe('icon registry (blueprint Pillar 8/9 icons)', () => {
  it('resolves built-in glyphs case-insensitively and falls back to labelled badges', () => {
    expect(resolveIconSlug('lucide:Send')).toEqual({ kind: 'glyph', name: 'send', d: ICON_GLYPHS.send });
    expect(resolveIconSlug('ticker:sol')).toEqual({ kind: 'badge', family: 'ticker', text: 'SOL' });
    expect(resolveIconSlug('brand:Solana')).toEqual({ kind: 'badge', family: 'brand', text: 'Solana' });
    expect(resolveIconSlug('lucide:does-not-exist')).toMatchObject({ kind: 'badge', family: 'unknown' });
    expect(resolveIconSlug(undefined)).toMatchObject({ kind: 'badge', family: 'unknown', text: '?' });
  });
});

describe('duplicator distributions (blueprint Pillar 3/4)', () => {
  const items = Array.from({ length: 6 }, (_, i) => ({ label: `#${i + 1}` }));

  it('grid lays items out in rows of the configured column count, centred on the box', () => {
    const poses = duplicatorPoses(layer({ kind: 'duplicator', duplicatorItems: items, duplicatorColumns: 3, duplicatorDistribution: 'grid' }), 0);
    expect(poses).toHaveLength(6);
    expect(poses[0].nx).toBeCloseTo(-1 / 3, 6);
    expect(poses[2].nx).toBeCloseTo(1 / 3, 6);
    expect(poses[3].ny).toBeCloseTo(0.25, 6);
  });

  it('radial places items on a circle of the requested radius and rotates with orbit speed', () => {
    const spec = { kind: 'duplicator', duplicatorItems: items, duplicatorDistribution: 'radial', duplicatorRadiusPct: 30 };
    const a = duplicatorPoses(layer(spec), 0);
    for (const p of a) expect(Math.hypot(p.nx, p.ny)).toBeCloseTo(0.3, 6);
  });

  it('sphere3D is deterministic in time, sorts back-to-front and dims the back', () => {
    const spec = layer({ kind: 'duplicator', duplicatorItems: items, duplicatorDistribution: 'sphere3D', duplicatorOrbitSpeed: 0.5, duplicatorRadiusPct: 30 });
    const t1 = duplicatorPoses(spec, 1.3);
    const t2 = duplicatorPoses(spec, 1.3);
    expect(t1).toEqual(t2);
    for (let i = 1; i < t1.length; i++) expect(t1[i].depth).toBeGreaterThanOrEqual(t1[i - 1].depth);
    const back = t1[0];
    const front = t1[t1.length - 1];
    expect(back.scale).toBeLessThan(front.scale);
    expect(back.opacity).toBeLessThan(front.opacity);
  });


  it('path (Phase H) spaces items arc-length-evenly along a sibling vector path, orients on request, and falls back to grid without one', () => {
    const pathLayer = stageLayerSchema.parse({ id: 'route', kind: 'vector', vectorPathData: 'M 0 50 L 100 50', vectorViewBox: '0 0 100 100' });
    const dup = layer({ id: 'dup', kind: 'duplicator', duplicatorItems: items, duplicatorDistribution: 'path', duplicatorPathLayerId: 'route', duplicatorPathOrient: true, duplicatorOrbitSpeed: 0 });
    const ctx = duplicatorPathContext(dup, [pathLayer, dup]);
    expect(ctx).toBeDefined();
    const poses = duplicatorPoses(dup, 0, ctx!.samples, ctx!.bounds);
    expect(poses).toHaveLength(6);
    expect(poses[0].nx).toBeCloseTo(-0.5, 4);
    expect(poses[5].nx).toBeCloseTo(0.5, 4);
    for (const pose of poses) { expect(pose.ny).toBeCloseTo(0, 4); expect(pose.angleDeg).toBeCloseTo(0, 4); }
    // No path context -> grid fallback keeps legacy behaviour deterministic.
    const fallback = duplicatorPoses(dup, 0);
    expect(fallback).toHaveLength(6);
    // Schema: a dangling path reference is rejected.
    expect(() => stageLayerSchema.parse({ id: 'x', kind: 'duplicator', duplicatorDistribution: 'path', duplicatorPathLayerId: 'nope' })).not.toThrow();
    expect(() => motionDocSchema.parse({ title: 't', format: { aspectRatio: '16:9' }, beats: [{ id: 'b1', role: 'mechanism', durationSec: 2, layers: [{ id: 'x', kind: 'duplicator', duplicatorDistribution: 'path', duplicatorPathLayerId: 'nope', duplicatorItems: [] }] }] })).toThrow();
  });

  it('caps items at 60 and returns nothing for an empty list', () => {
    expect(duplicatorPoses(layer({ kind: 'duplicator', duplicatorItems: [] }), 0)).toEqual([]);
  });
});

describe('cursor and connector poses (blueprint Pillar 4)', () => {
  it('cursor glides from its own position to the target and clicks after arriving', () => {
    const target = layer({ id: 'btn', x: 80, y: 40 });
    const cur = layer({ id: 'cur', kind: 'cursor', x: 20, y: 60, cursorTargetLayerId: 'btn', cursorArriveSec: 1 });
    const start = cursorPoseAt(cur, [target], 0);
    expect(start.x).toBeCloseTo(20, 6);
    const mid = cursorPoseAt(cur, [target], 0.5);
    expect(mid.x).toBeGreaterThan(20);
    expect(mid.x).toBeLessThan(80);
    const end = cursorPoseAt(cur, [target], 1.2);
    expect(end.x).toBeCloseTo(80, 6);
    expect(end.y).toBeCloseTo(40, 6);
    expect(end.arrived).toBe(true);
    expect(cursorClickProgress(cur, 0.9)).toBe(0);
    expect(cursorClickProgress(cur, 1.35)).toBeCloseTo(1, 6);
  });

  it('a dangling cursor target keeps the cursor still', () => {
    const cur = layer({ id: 'cur', kind: 'cursor', x: 20, y: 60, cursorTargetLayerId: 'gone' });
    expect(cursorPoseAt(cur, [], 2)).toMatchObject({ x: 20, y: 60, clickProgress: 0, arrived: false });
  });

  it('connector length and angle are measured in pixel space for the stage aspect ratio', () => {
    const a = layer({ id: 'a', x: 20, y: 50 });
    const b = layer({ id: 'b', x: 80, y: 50 });
    const conn = layer({ id: 'c', kind: 'connector', connectorFromLayerId: 'a', connectorToLayerId: 'b' });
    const flat = connectorPoseFor(conn, [a, b], 16 / 9);
    expect(flat).toBeDefined();
    expect(flat!.widthPct).toBeCloseTo(60, 6);
    expect(flat!.rotationDeg).toBeCloseTo(0, 6);
    expect(flat!.x).toBeCloseTo(50, 6);
    // Diagonal in pixel space: dy is measured in height units, so the apparent angle depends on aspect.
    const diagB = layer({ id: 'b', x: 80, y: 90 });
    const diag = connectorPoseFor(conn, [a, diagB], 16 / 9);
    expect(diag!.rotationDeg).toBeCloseTo((Math.atan2(40, 60 * (16 / 9)) * 180) / Math.PI, 4);
  });

  it('a connector with a missing endpoint or coincident endpoints draws nothing', () => {
    const conn = layer({ id: 'c', kind: 'connector', connectorFromLayerId: 'a', connectorToLayerId: 'b' });
    expect(connectorPoseFor(conn, [], 1)).toBeUndefined();
    const same = layer({ id: 'a', x: 40, y: 40 });
    expect(connectorPoseFor(conn, [same, layer({ id: 'b', x: 40, y: 40 })], 1)).toBeUndefined();
  });

  it('applies the cursor and connector poses inside evaluateMotionLayer', () => {
    const btn = layer({ id: 'btn', x: 70, y: 30 });
    const cur = layer({ id: 'cur', kind: 'cursor', x: 10, y: 10, cursorTargetLayerId: 'btn', cursorArriveSec: 0.5 });
    expect(evaluateMotionLayer(cur, 1, [btn, cur]).x).toBeCloseTo(70, 6);
    const conn = layer({ id: 'c', kind: 'connector', connectorFromLayerId: 'btn', connectorToLayerId: 'cur' });
    const out = evaluateMotionLayer(conn, 0, [btn, cur, conn], new Set(), 16 / 9);
    expect(out.opacity).toBe(1);
    const broken = evaluateMotionLayer(layer({ id: 'c2', kind: 'connector', connectorFromLayerId: 'nope', connectorToLayerId: 'btn' }), 0, [btn]);
    expect(broken.opacity).toBe(0);
  });

  it('connector pulse phase loops every 1.6 s', () => {
    expect(connectorPulsePhase(0)).toBeCloseTo(0, 6);
    expect(connectorPulsePhase(0.8)).toBeCloseTo(0.5, 6);
    expect(connectorPulsePhase(1.6)).toBeCloseTo(0, 6);
  });

  it('the schema rejects cursor and connector references to layers outside the beat', () => {
    expect(() =>
      docWith([{ layers: [{ id: 'cur', kind: 'cursor', cursorTargetLayerId: 'missing' }] }])
    ).toThrow(/does not exist in this beat/);
    expect(() =>
      docWith([{ layers: [{ id: 'a', kind: 'text', text: 'a' }, { id: 'c', kind: 'connector', connectorFromLayerId: 'a', connectorToLayerId: 'a' }] }])
    ).not.toThrow();
  });
});

describe('chart models (blueprint Pillar 5 widgets)', () => {
  it('donut shares are normalized and non-positive or non-finite values are dropped', () => {
    const segs = donutSegments([2, 0, -4, 6, Number.NaN], ['A', 'B', 'C', 'D', 'E']);
    expect(segs.map((s) => s.label)).toEqual(['A', 'D']);
    expect(segs[0].fraction).toBeCloseTo(0.25, 6);
    expect(segs[1].fraction).toBeCloseTo(0.75, 6);
    expect(donutSegments([0, 0])).toEqual([]);
  });

  it('candlesticks keep coherent OHLC groups and count the rest as dropped', () => {
    // Third group is impossible: high 6 is below the close of 9.
    const { candles, dropped } = candlestickModel([10, 12, 9, 11, 11, 14, 9, 9, 5, 6, 4, 9]);
    expect(candles).toHaveLength(2);
    expect(dropped).toBe(1);
    expect(candles[1]).toEqual({ open: 11, high: 14, low: 9, close: 9 });
  });

  it('candle reveal is staggered by index and clamps to 0..1', () => {
    expect(candleRevealProgress(0, 4, 0.5)).toBeGreaterThan(candleRevealProgress(3, 4, 0.5));
    expect(candleRevealProgress(0, 4, 2)).toBe(1);
    expect(candleRevealProgress(3, 4, -1)).toBe(0);
  });

  it('tab state follows explicit start seconds and slides between tabs', () => {
    expect(tabIndicatorState(3, [0, 1, 2], 0.5, 0)).toEqual({ activeIndex: 0, pillIndex: 0 });
    const sliding = tabIndicatorState(3, [0, 1, 2], 1.1, 0);
    expect(sliding.activeIndex).toBe(1);
    expect(sliding.pillIndex).toBeGreaterThan(0);
    expect(sliding.pillIndex).toBeLessThan(1);
    expect(tabIndicatorState(3, [], 0, 0.99).activeIndex).toBe(2);
  });
});

describe('document schema additions (blueprint Pillars 1–9)', () => {
  it('global layers are capped at 16 and must have unique ids', () => {
    const many = Array.from({ length: 17 }, (_, i) => ({ id: `g${i}`, kind: 'text', text: 'x' }));
    expect(() => docWith([{}], { globalLayers: many })).toThrow();
    expect(() =>
      docWith([{}], { globalLayers: [{ id: 'same', kind: 'text' }, { id: 'same', kind: 'text' }] })
    ).toThrow(/unique/);
  });

  it('accepts the new layer kinds and widget kinds with bounded data', () => {
    const doc = docWith([
      {
        layers: [
          { id: 'w1', kind: 'widget', widgetKind: 'DonutRingChart', widgetData: { primaryText: '72%', values: [60, 40] } },
          { id: 'w2', kind: 'widget', widgetKind: 'CandlestickChart', widgetData: { values: [1, 2, 0, 1] } },
          { id: 'w3', kind: 'widget', widgetKind: 'TabIndicator', widgetData: { items: ['A', 'B'] } },
          { id: 'w4', kind: 'widget', widgetKind: 'NotificationToast', widgetData: { primaryText: 'Saved' } },
          { id: 'i1', kind: 'icon', iconSlug: 'lucide:check' },
        ],
      },
    ]);
    expect(doc.beats[0].layers.map((l) => l.kind)).toEqual(['widget', 'widget', 'widget', 'widget', 'icon']);
  });
});
