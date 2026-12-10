/**
 * Phase 7 (C4b) — 2D Lottie JSON export subset coverage.
 *
 * - Golden small doc → Lottie structure (v/fr/w/h/ip/op), layer count/types,
 *   keyframed transform times/values, beat offsets, text content.
 * - Preflight diagnostics: model3d + track-matte layers are both LISTED (never
 *   silently dropped); the matte layer still exports (without the matte).
 * - Unsupported easings (spring/overshoot) approximate to bezier tangents
 *   without crashing; `hold` degrades to static.
 * - Empty doc edge case: no throw, op >= 1, zero layers, zero diagnostics.
 * - Determinism: two exports of the same doc are byte-identical JSON.
 */
import { describe, expect, it } from 'vitest';
import { exportDocToLottie, LOTTIE_VERSION } from '../export/lottieExport';
import { motionDocSchema, type MotionDoc } from '../types/motionDoc';

function goldenDoc(): MotionDoc {
  return motionDocSchema.parse({
    title: 'Lottie Golden',
    format: { aspectRatio: '16:9', resolutionTier: '1080p', fps: 30 },
    beats: [
      {
        id: 'b1',
        role: 'hook',
        durationSec: 2,
        displayName: 'Beat 1',
        layers: [
          {
            id: 't1',
            kind: 'text',
            name: 'Hero',
            text: 'Hello *World*',
            align: 'center',
            fontSizeMu: 5.4,
            colorTone: 'primary',
            x: 20,
            y: 50,
            motionKeyframes: [
              { id: 'k1', timeSec: 0, channel: 'x', value: 20, easing: 'easeInOut' },
              { id: 'k2', timeSec: 1, channel: 'x', value: 80, easing: 'easeInOut' },
              { id: 'k3', timeSec: 0, channel: 'opacity', value: 0, easing: 'easeOut' },
              { id: 'k4', timeSec: 0.5, channel: 'opacity', value: 1, easing: 'easeOut' },
            ],
          },
          {
            id: 'v1',
            kind: 'vector',
            name: 'Disc',
            vectorPrimitive: 'ellipse',
            vectorFill: { kind: 'solid', color: '#FF0000', opacity: 1 },
            vectorStroke: { kind: 'none' },
            x: 70,
            y: 30,
            widthPct: 20,
          },
        ],
      },
      {
        id: 'b2',
        role: 'cta',
        durationSec: 3,
        displayName: 'Beat 2',
        layers: [
          {
            id: 't2',
            kind: 'text',
            name: 'Late line',
            text: 'Second beat',
            align: 'left',
            inSec: 0.5,
            x: 30,
            y: 70,
          },
          {
            id: 'm1',
            kind: 'media',
            name: 'Still',
            mediaKind: 'image',
            mediaUrl: 'https://example.com/still.png',
            x: 50,
            y: 50,
            widthPct: 40,
          },
        ],
      },
    ],
  });
}

type LottieLayer = Record<string, unknown>;
type KsProp = { a: number; k: unknown };

function layersOf(result: ReturnType<typeof exportDocToLottie>): LottieLayer[] {
  return result.lottie.layers as LottieLayer[];
}

describe('Lottie golden structure (doc → Lottie JSON)', () => {
  it('maps format to v/fr/w/h/ip/op', () => {
    const result = exportDocToLottie(goldenDoc());
    expect(result.lottie.v).toBe(LOTTIE_VERSION);
    expect(result.lottie.fr).toBe(30);
    expect(result.lottie.w).toBe(1920);
    expect(result.lottie.h).toBe(1080);
    expect(result.lottie.ip).toBe(0);
    // 2s + 3s at 30fps.
    expect(result.lottie.op).toBe(150);
    expect(result.filename).toContain('.lottie.json');
  });

  it('emits one background rect per beat plus content layers with expected types', () => {
    const result = exportDocToLottie(goldenDoc());
    const layers = layersOf(result);
    // 2 BG rects + text + vector + text + image.
    expect(layers).toHaveLength(6);
    const types = layers.map((l) => l.ty);
    expect(types.filter((t) => t === 4)).toHaveLength(3); // 2 BG + 1 vector
    expect(types.filter((t) => t === 5)).toHaveLength(2); // 2 text
    expect(types.filter((t) => t === 2)).toHaveLength(1); // 1 image
  });

  it('keyframes x/opacity channels with comp-frame times and px values', () => {
    const result = exportDocToLottie(goldenDoc());
    const hero = layersOf(result).find((l) => l.nm === 'Hero')!;
    expect(hero).toBeDefined();
    const ks = hero.ks as Record<string, KsProp>;
    // Position animated: frames 0 and 30 (beat offset 0).
    expect(ks.p.a).toBe(1);
    const pKeys = ks.p.k as Array<{ t: number; s: number[] }>;
    expect(pKeys.map((k) => k.t)).toEqual([0, 30]);
    expect(pKeys[0].s[0]).toBeCloseTo(384, 5); // 20% of 1920
    expect(pKeys[1].s[0]).toBeCloseTo(1536, 5); // 80% of 1920
    expect(pKeys[0].s[1]).toBeCloseTo(540, 5); // y 50% of 1080
    // Opacity animated 0 → 100 over frames 0 → 15.
    const oKeys = ks.o.k as Array<{ t: number; s: number }>;
    expect(oKeys.map((k) => k.t)).toEqual([0, 15]);
    expect(oKeys[0].s).toBe(0);
    expect(oKeys[1].s).toBe(100);
    // Easing tangents are cubic-bezier i/o pairs (documented approximation).
    const first = (ks.p.k as Array<Record<string, unknown>>)[0];
    expect(first.i).toBeDefined();
    expect(first.o).toBeDefined();
  });

  it('applies beat offsets to in/out points', () => {
    const result = exportDocToLottie(goldenDoc());
    const late = layersOf(result).find((l) => l.nm === 'Late line')!;
    // Beat 2 starts at 2s; inSec 0.5 → ip 75, full beat out → op 150.
    expect(late.ip).toBe(75);
    expect(late.op).toBe(150);
    expect(late.st).toBe(60);
    const bg2 = layersOf(result).find((l) => l.nm === 'BG b2')!;
    expect(bg2.ip).toBe(60);
    expect(bg2.op).toBe(150);
  });

  it('exports styled text as plain content with size, alignment and family', () => {
    const result = exportDocToLottie(goldenDoc());
    const hero = layersOf(result).find((l) => l.nm === 'Hero')!;
    const doc = (hero.t as { d: { k: Array<{ s: Record<string, unknown>; t: number }> } }).d.k[0].s;
    expect(doc.t).toBe('Hello World');
    expect(doc.j).toBe(2); // center
    expect(doc.s).toBeCloseTo(58.32, 2); // 5.4mu × 1080/100
    expect(doc.f).toBe('Inter');
    expect(Array.isArray(doc.fc)).toBe(true);
  });

  it('is deterministic across runs', () => {
    const doc = goldenDoc();
    const a = JSON.stringify(exportDocToLottie(doc).lottie);
    const b = JSON.stringify(exportDocToLottie(doc).lottie);
    expect(a).toBe(b);
  });
});

describe('Lottie preflight diagnostics (never silently drop)', () => {
  function diagDoc(): MotionDoc {
    return motionDocSchema.parse({
      title: 'Lottie Diag',
      format: { aspectRatio: '16:9', resolutionTier: '1080p', fps: 30 },
      beats: [
        {
          id: 'b1',
          role: 'hook',
          durationSec: 2,
          displayName: 'Beat 1',
          layers: [
            { id: 'solid3d', kind: 'model3d', name: 'Clay', assembly3d: 'Primitive3D', x: 50, y: 50 },
            {
              id: 'maskSrc',
              kind: 'vector',
              name: 'Mask',
              vectorPrimitive: 'ellipse',
              vectorFill: { kind: 'solid', color: '#00FF00', opacity: 1 },
              vectorStroke: { kind: 'none' },
              x: 50,
              y: 50,
            },
            {
              id: 'masked',
              kind: 'text',
              name: 'Masked type',
              text: 'Inside matte',
              trackMatte: { sourceLayerId: 'maskSrc', mode: 'alpha' },
              x: 50,
              y: 50,
            },
            {
              id: 'w1',
              kind: 'widget',
              name: 'Chart',
              widgetKind: 'SparklineTrend',
              x: 20,
              y: 20,
            },
          ],
        },
      ],
    });
  }

  it('lists model3d and matte layers with reasons, keeps the matte layer', () => {
    const result = diagDoc();
    const out = exportDocToLottie(result);
    const byId = new Map(out.diagnostics.map((d) => [d.layerId, d]));
    expect(byId.has('solid3d')).toBe(true);
    expect(byId.get('solid3d')!.reason).toMatch(/3D/i);
    expect(byId.has('masked')).toBe(true);
    expect(byId.get('masked')!.reason).toMatch(/matte/i);
    // Every diagnostic names its layer and reason.
    for (const d of out.diagnostics) {
      expect(d.layerId.length).toBeGreaterThan(0);
      expect(d.reason.length).toBeGreaterThan(0);
    }
    const names = layersOf(out).map((l) => l.nm);
    // Omitted 3D is listed, not silent; matte text still exports.
    expect(names).not.toContain('Clay');
    expect(names).toContain('Masked type');
    // Widget degrades to an honest placeholder, also listed.
    expect(byId.has('w1')).toBe(true);
    expect(names).toContain('Chart (placeholder)');
  });
});

describe('Lottie easing + empty-doc edge cases', () => {
  it('approximates spring/overshoot easings without crashing', () => {
    const doc = motionDocSchema.parse({
      title: 'Lottie Springs',
      format: { aspectRatio: '1:1', resolutionTier: '720p', fps: 24 },
      beats: [
        {
          id: 'b1',
          role: 'hook',
          durationSec: 2,
          displayName: 'Beat 1',
          layers: [
            {
              id: 's1',
              kind: 'text',
              name: 'Boing',
              text: 'Spring',
              motionKeyframes: [
                { id: 'k1', timeSec: 0, channel: 'scale', value: 1, easing: 'springBouncy' },
                { id: 'k2', timeSec: 1, channel: 'scale', value: 2, easing: 'overshootSnap' },
                { id: 'k3', timeSec: 1.5, channel: 'opacity', value: 0.2, easing: 'hold' },
                { id: 'k4', timeSec: 1.8, channel: 'opacity', value: 1, easing: 'hold' },
              ],
            },
          ],
        },
      ],
    });
    const out = exportDocToLottie(doc);
    const boing = (out.lottie.layers as LottieLayer[]).find((l) => l.nm === 'Boing')!;
    const ks = boing.ks as Record<string, KsProp>;
    // Scale keys carry flattened bezier tangents (no true springs in Lottie).
    const sKeys = ks.s.k as Array<Record<string, unknown>>;
    expect(sKeys.length).toBe(2);
    expect(sKeys[0]).toHaveProperty('i');
    expect(sKeys[0]).toHaveProperty('o');
    // Hold opacity stays keyframed with hold flags, no crash.
    expect(ks.o.a).toBe(1);
    const oKeys = ks.o.k as Array<Record<string, unknown>>;
    expect(oKeys.length).toBe(2);
    expect(oKeys.every((k) => k.h === 1)).toBe(true);
  });

  it('handles an empty doc without throwing', () => {
    // The schema requires >= 1 beat, so the zero-beat edge bypasses parse
    // (e.g. a programmatically emptied film) — the converter must not throw.
    const doc: MotionDoc = {
      ...motionDocSchema.parse({ title: 'Empty', beats: [{ id: 'b1', durationSec: 2, layers: [] }] }),
      beats: [],
    };
    const out = exportDocToLottie(doc);
    expect(out.lottie.op).toBeGreaterThanOrEqual(1);
    expect(out.lottie.layers).toEqual([]);
    expect(out.diagnostics).toEqual([]);
    expect(out.approximations.length).toBeGreaterThan(0);
  });
});
