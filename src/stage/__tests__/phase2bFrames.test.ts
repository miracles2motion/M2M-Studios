import { describe, expect, it } from 'vitest';
import { motionDocSchema, stageLayerSchema } from '../../types/motionDoc';
import { evaluateMotionLayer } from '../motionEvaluator';
import { interpolateMorphedLayer } from '../transitions';
import { resolveBeatEffectiveDoc } from '../stageContrast';
import { paintFullStageBackgroundToCanvas, BACKGROUND_PRESETS_BY_FAMILY } from '../StageBackgroundRenderer';

type Ctx = Record<string, unknown>;
function fakeCtx(): { ctx: CanvasRenderingContext2D; calls: string[] } {
  const calls: string[] = [];
  const grad = { addColorStop: () => undefined };
  const ctx: Ctx = new Proxy({}, {
    get(_t, p) {
      if (p === 'fillStyle' || p === 'globalAlpha') return undefined;
      if (p === 'createLinearGradient' || p === 'createRadialGradient') return () => grad;
      if (typeof p === 'string') return (...a: unknown[]) => { calls.push(`${p}:${JSON.stringify(a)}`); };
      return undefined;
    },
    set(_t, p, v) { if (typeof p === 'string') calls.push(`set:${p}=${String(v)}`); return true; },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}
const layer = (over: Record<string, unknown> = {}) => stageLayerSchema.parse({ id: 'l1', kind: 'shape', name: 'L', ...over });

describe('Phase 2b: unbounded world gate', () => {
  const docWith = (layers: unknown[], camera?: unknown) => motionDocSchema.safeParse({
    version: 1, title: 'T', format: { aspectRatio: '16:9', fps: 30 },
    beats: [{ id: 'b1', durationSec: 2, ...(camera ? { camera } : {}), layers }],
  });
  it('rejects wide content layers in a normal beat', () => {
    expect(docWith([{ id: 'a', kind: 'shape', x: 200, widthPct: 200 }]).success).toBe(false);
  });
  it('allows wide background and camera2dPath beats', () => {
    expect(docWith([{ id: 'a', kind: 'shape', layerRole: 'background', x: -200, widthPct: 300 }]).success).toBe(true);
    expect(docWith([{ id: 'a', kind: 'shape', x: 200 }], { camera2dPath: [{ atPct: 0 }, { atPct: 1 }] }).success).toBe(true);
  });
});

describe('Phase 2b: solid ground', () => {
  it('catalogs solidColor and paints only the flat color', () => {
    expect(BACKGROUND_PRESETS_BY_FAMILY.solid).toEqual([{ id: 'solidColor', label: 'Solid Color' }]);
    const doc = motionDocSchema.parse({ version: 1, title: 'T', format: { aspectRatio: '16:9', fps: 30 },
      background: { family: 'solid', preset: 'solidColor', customBgColor: '#112233' },
      beats: [{ id: 'b1', durationSec: 1, layers: [] }] });
    const pal = { isDarkStage: false, bgBaseHex: '#FFFFFF', bgGradient: '', fgAccent: '#000', fgAccent2: '#000', fgPrimary: '#000', fgSecondary: '#000' } as never;
    const { ctx, calls } = fakeCtx();
    paintFullStageBackgroundToCanvas(ctx, doc, pal, 0, 0, 640, 360, new Map());
    expect(calls).toContain('set:fillStyle=#112233');
    expect(calls.filter((c) => c.startsWith('fillRect'))).toHaveLength(1);
  });
  it('propagates per-beat customBgColor through the effective doc', () => {
    const doc = motionDocSchema.parse({ version: 1, title: 'T', format: { aspectRatio: '16:9', fps: 30 },
      beats: [{ id: 'b1', durationSec: 1, backgroundOverride: { enabled: true, family: 'solid', preset: 'solidColor', customBgColor: '#445566' }, layers: [] }] });
    expect(resolveBeatEffectiveDoc(doc, doc.beats[0]).background.customBgColor).toBe('#445566');
  });
});

describe('Phase 2b: frame channels + parent scroll/sticky/opacity inheritance', () => {
  it('applies scroll keyframes and reads them back', () => {
    const l = layer({ scrollY: 0, motionKeyframes: [{ id: 'k1', channel: 'scrollY', timeSec: 1, value: 120, easing: 'easeInOut' }] });
    const out = evaluateMotionLayer(l, 1);
    expect(out.scrollY).toBe(120);
  });
  it('parent scroll shifts children except sticky top/left', () => {
    const parent = layer({ id: 'p', kind: 'widget', scrollX: 10, scrollY: 20 });
    const child = layer({ id: 'c', parentLayerId: 'p', x: 50, y: 50 });
    const sticky = layer({ id: 's', parentLayerId: 'p', stickyEdge: 'top', x: 50, y: 50 });
    const out = evaluateMotionLayer(child, 0, [parent, child, sticky]);
    const outSticky = evaluateMotionLayer(sticky, 0, [parent, child, sticky]);
    expect(out.x).toBeCloseTo(40); expect(out.y).toBeCloseTo(30);
    expect(outSticky.y).toBeCloseTo(50); expect(outSticky.x).toBeCloseTo(40);
  });
  it('parent opacity multiplies into children; rot3dZ keyframes apply', () => {
    const parent = layer({ id: 'p', kind: 'widget', opacity: 0.5 });
    const child = layer({ id: 'c', parentLayerId: 'p', opacity: 0.8, motionKeyframes: [{ id: 'k', channel: 'rot3dZ', timeSec: 0, value: 30, easing: 'linear' }] });
    const out = evaluateMotionLayer(child, 0, [parent, child]);
    expect(out.opacity).toBeCloseTo(0.4); expect(out.rot3dZ).toBe(30);
  });
});

describe('Phase 2b: parametric morph box', () => {
  it('interpolates corner radius, scroll and 2.5D across morphId pairs', () => {
    const a = layer({ id: 'a', glassmorphic: { cornerRadius: 0 }, scrollY: 0, rot3dY: 0 });
    const b = layer({ id: 'b', glassmorphic: { cornerRadius: 40 }, scrollY: 100, rot3dY: 20 });
    const mid = interpolateMorphedLayer(a, b, 0.5);
    expect(mid.glassmorphic!.cornerRadius).toBeCloseTo(20);
    expect(mid.scrollY).toBeCloseTo(50); expect(mid.rot3dY).toBeCloseTo(10);
  });
});
