import { describe, expect, it } from 'vitest';
import {
  adjustmentCanvasFilter,
  adjustmentCssFilter,
  applyTrackMattePixels,
  buildTrackMatteMask,
  clampAdjustmentParams,
  hiddenMatteSourceIdsFor,
  isIdentityAdjustment,
  resolveTrackMatteSource,
  trackMatteCssMask,
} from '../stage/matteAdjustment';
import { lintMotionDoc } from '../ops/lintMotionDoc';
import { motionDocSchema, stageLayerSchema } from '../types/motionDoc';

function layer(overrides: Record<string, unknown>) {
  return stageLayerSchema.parse({ id: 'l', kind: 'text', text: 'Hello', ...overrides });
}

describe('Phase 6 C2a track mattes + adjustment layers', () => {
  it('clamps adjustment params to their bounded ranges', () => {
    expect(clampAdjustmentParams(undefined)).toEqual({ blurPx: 0, glow: 0, brightness: 1, contrast: 1, saturation: 1 });
    expect(clampAdjustmentParams({ blurPx: 99, glow: 2, brightness: -1, contrast: 5, saturation: Number.NaN })).toEqual({
      blurPx: 20,
      glow: 1,
      brightness: 0,
      contrast: 3,
      saturation: 1,
    });
    expect(clampAdjustmentParams({ blurPx: 4, glow: 0.5, brightness: 1.2, contrast: 0.9, saturation: 1.4 })).toEqual({
      blurPx: 4,
      glow: 0.5,
      brightness: 1.2,
      contrast: 0.9,
      saturation: 1.4,
    });
  });

  it('detects identity adjustments and builds deterministic filter strings', () => {
    expect(isIdentityAdjustment(undefined)).toBe(true);
    expect(isIdentityAdjustment({ blurPx: 0, glow: 0, brightness: 1, contrast: 1, saturation: 1 })).toBe(true);
    expect(isIdentityAdjustment({ blurPx: 0.1, glow: 0, brightness: 1, contrast: 1, saturation: 1 })).toBe(false);
    expect(adjustmentCssFilter(undefined)).toBeUndefined();
    expect(adjustmentCssFilter({ blurPx: 4, glow: 0.5, brightness: 1.2, contrast: 1, saturation: 1 })).toBe(
      'blur(4.00px) brightness(1.200)'
    );
    // Glow is a screen-blend pass, never part of the filter string.
    expect(adjustmentCssFilter({ blurPx: 0, glow: 0.5, brightness: 1, contrast: 1, saturation: 1 })).toBeUndefined();
    // Canvas blur scales with effectScale; grade terms are unitless.
    expect(adjustmentCanvasFilter({ blurPx: 4, glow: 0, brightness: 1.2, contrast: 1, saturation: 1 }, 2)).toBe(
      'blur(8.00px) brightness(1.200)'
    );
    expect(adjustmentCanvasFilter({ blurPx: 4, glow: 0, brightness: 1.2, contrast: 1, saturation: 1 }, 2)).toBe(
      adjustmentCanvasFilter({ blurPx: 4, glow: 0, brightness: 1.2, contrast: 1, saturation: 1 }, 2)
    );
  });

  it('applies alpha matte math on synthetic grids', () => {
    const content = new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 200]);
    const matte = new Uint8ClampedArray([0, 0, 0, 128, 0, 0, 0, 0]);
    applyTrackMattePixels(content, matte, 'alpha');
    expect(Array.from(content)).toEqual([10, 20, 30, 128, 40, 50, 60, 0]);
  });

  it('inverts the alpha matte exactly', () => {
    const content = new Uint8ClampedArray([10, 20, 30, 255]);
    const matte = new Uint8ClampedArray([0, 0, 0, 128]);
    applyTrackMattePixels(content, matte, 'alphaInverted');
    expect(content[3]).toBe(127);
  });

  it('applies luma matte math from source luminance', () => {
    const white = new Uint8ClampedArray([255, 255, 255, 255]);
    const black = new Uint8ClampedArray([0, 0, 0, 255]);
    const red = new Uint8ClampedArray([255, 0, 0, 255]);
    const c1 = new Uint8ClampedArray([0, 0, 0, 200]);
    applyTrackMattePixels(c1, white, 'luma');
    expect(c1[3]).toBe(200);
    const c2 = new Uint8ClampedArray([0, 0, 0, 200]);
    applyTrackMattePixels(c2, black, 'luma');
    expect(c2[3]).toBe(0);
    const c3 = new Uint8ClampedArray([9, 9, 9, 200]);
    applyTrackMattePixels(c3, red, 'luma');
    expect(c3[3]).toBe(Math.round(200 * 0.2126));
    expect(Array.from(c3.slice(0, 3))).toEqual([9, 9, 9]);
    const c4 = new Uint8ClampedArray([0, 0, 0, 200]);
    applyTrackMattePixels(c4, red, 'lumaInverted');
    expect(c4[3]).toBe(Math.round(200 * (1 - 0.2126)));
  });

  it('builds an opaque-white mask canvas payload', () => {
    const matte = new Uint8ClampedArray([255, 0, 0, 128, 0, 0, 0, 64]);
    const mask = buildTrackMatteMask(matte, 'alpha');
    expect(Array.from(mask)).toEqual([255, 255, 255, 128, 255, 255, 255, 64]);
  });

  it('resolves matte sources; self and missing ids mean matte ignored', () => {
    const src = layer({ id: 'src', kind: 'text', text: 'MASK' });
    const content = layer({ id: 'content', trackMatte: { sourceLayerId: 'src', mode: 'alpha' } });
    const layers = [src, content];
    expect(resolveTrackMatteSource(layers, content)?.id).toBe('src');
    expect(resolveTrackMatteSource(layers, src)).toBeUndefined();
    const self = layer({ id: 'self', trackMatte: { sourceLayerId: 'self', mode: 'luma' } });
    expect(resolveTrackMatteSource([self], self)).toBeUndefined();
    const missing = layer({ id: 'm', trackMatte: { sourceLayerId: 'nope', mode: 'alpha' } });
    expect(resolveTrackMatteSource(layers, missing)).toBeUndefined();
  });

  it('collects hidden matte sources only when referenced', () => {
    const src = layer({ id: 'src', hideMatteSource: true });
    const content = layer({ id: 'c', trackMatte: { sourceLayerId: 'src', mode: 'alpha' } });
    const stray = layer({ id: 'stray', hideMatteSource: true });
    expect(hiddenMatteSourceIdsFor([src, content, stray])).toEqual(new Set(['src']));
    expect(hiddenMatteSourceIdsFor([src, stray])).toEqual(new Set());
  });

  it('builds distinct deterministic CSS masks per matte mode', () => {
    const contentBox = { left: 0, top: 0, widthPct: 100, heightPct: 100 };
    const sourceBox = { left: 25, top: 25, widthPct: 50, heightPct: 50 };
    const source = layer({ id: 'src', kind: 'text', text: 'Big/Type', fontWeight: 800 });
    const font = { fontFamily: 'Inter, sans-serif', fontWeight: 800, color: '#FF0000' };
    const alpha = trackMatteCssMask(contentBox, sourceBox, source, 'alpha', font);
    const alphaInv = trackMatteCssMask(contentBox, sourceBox, source, 'alphaInverted', font);
    const luma = trackMatteCssMask(contentBox, sourceBox, source, 'luma', font);
    const lumaInv = trackMatteCssMask(contentBox, sourceBox, source, 'lumaInverted', font);
    for (const mask of [alpha, alphaInv, luma, lumaInv]) {
      expect(mask?.maskSize).toBe('100% 100%');
      expect(mask?.maskPosition).toBe('0% 0%');
      expect(decodeURIComponent(mask!.maskImage)).toContain('x="50.000" y="50.000" width="100.000" height="100.000"');
      expect(mask?.maskImage.startsWith('url("data:image/svg+xml,')).toBe(true);
    }
    const images = new Set([alpha, alphaInv, luma, lumaInv].map((m) => m?.maskImage));
    expect(images.size).toBe(4);
    expect(luma?.maskImage).toContain('%23FF0000');
    expect(lumaInv?.maskImage).toContain('feColorMatrix');
    expect(decodeURIComponent(alphaInv!.maskImage)).toContain('0 0 0 -1 1');
    expect(decodeURIComponent(lumaInv!.maskImage)).toContain('-0.2126 -0.7152 -0.0722 0 1');
    expect(trackMatteCssMask(contentBox, sourceBox, source, 'alpha', font)).toEqual(alpha);
  });

  it('ignores unsupported matte previews in Stage (undefined mask)', () => {
    const contentBox = { left: 0, top: 0, widthPct: 100, heightPct: 100 };
    const sourceBox = { left: 0, top: 0, widthPct: 50, heightPct: 50 };
    const font = { fontFamily: 'Inter', fontWeight: 700, color: '#FFFFFF' };
    const shape = layer({ id: 'shape', kind: 'shape', text: 'x' });
    expect(trackMatteCssMask(contentBox, sourceBox, shape, 'alpha', font)).toBeUndefined();
    const empty = layer({ id: 'empty', kind: 'text', text: '   ' });
    expect(trackMatteCssMask(contentBox, sourceBox, empty, 'alpha', font)).toBeUndefined();
    const text = layer({ id: 't', kind: 'text', text: 'Hi' });
    expect(trackMatteCssMask({ ...contentBox, widthPct: 0 }, sourceBox, text, 'alpha', font)).toBeUndefined();
  });

  it('supports native vector and explicit shape matte sources with alpha-preserving SVG', () => {
    const content = { left: 10, top: 20, widthPct: 60, heightPct: 50 };
    const source = { left: 20, top: 30, widthPct: 40, heightPct: 25 };
    const opts = { fontFamily: 'Inter', fontWeight: 700, color: '#FF2E88', mu: 10 };
    const shape = layer({ id: 'shape', kind: 'shape', shapeKind: 'highlightBlock', fillMode: 'solid' });
    const vector = layer({ id: 'vector', kind: 'vector', vectorPrimitive: 'ellipse', vectorFill: { kind: 'solid', color: '#FF2E88' } });
    const shapeMask = trackMatteCssMask(content, source, shape, 'alpha', opts)!;
    const vectorMask = trackMatteCssMask(content, source, vector, 'luma', opts)!;
    expect(decodeURIComponent(shapeMask.maskImage)).toContain('<rect');
    expect(decodeURIComponent(shapeMask.maskImage)).toContain('fill-opacity="0.13333333333333333"');
    expect(decodeURIComponent(vectorMask.maskImage)).toContain('<path');
    expect(decodeURIComponent(vectorMask.maskImage)).toContain('#FF2E88');
    expect(decodeURIComponent(vectorMask.maskImage)).toContain('0.2126 0.7152 0.0722 0 0');
  });

  it('parses docs with matte + adjustment layers; old docs are unchanged', () => {
    const matteLayer = layer({ id: 'content', trackMatte: { sourceLayerId: 'src', mode: 'luma' } });
    expect(matteLayer.trackMatte).toEqual({ sourceLayerId: 'src', mode: 'luma' });
    expect(matteLayer.hideMatteSource).toBe(false);
    const adj = stageLayerSchema.parse({ id: 'adj', kind: 'adjustment', adjustment: { blurPx: 6, glow: 0.4 } });
    expect(adj.adjustment).toMatchObject({ blurPx: 6, glow: 0.4, brightness: 1, contrast: 1, saturation: 1 });
    const legacy = stageLayerSchema.parse({ id: 'old', kind: 'text', text: 'Hi' });
    expect(legacy.trackMatte).toBeUndefined();
    expect(legacy.hideMatteSource).toBe(false);
    expect(legacy.adjustment).toBeUndefined();
    for (const kind of ['text', 'metric', 'widget', 'shape', 'vector', 'logo', 'media', 'model3d', 'icon', 'duplicator', 'cursor', 'connector']) {
      expect(stageLayerSchema.parse({ id: `k-${kind}`, kind }).kind).toBe(kind);
    }
    expect(stageLayerSchema.safeParse({ id: 'bad', kind: 'adjustment', adjustment: { blurPx: 99 } }).success).toBe(false);
  });

  it('lints invalid matte sources; valid mattes stay quiet', () => {
    const doc = motionDocSchema.parse({
      beats: [
        {
          id: 'b1',
          role: 'hook',
          durationSec: 4,
          layers: [
            { id: 'content', kind: 'text', text: 'Video here', trackMatte: { sourceLayerId: 'ghost', mode: 'alpha' } },
            { id: 'ok-content', kind: 'text', text: 'Masked', trackMatte: { sourceLayerId: 'mask', mode: 'luma' } },
            { id: 'mask', kind: 'text', text: 'TYPE' },
            { id: 'self', kind: 'text', text: 'Self', trackMatte: { sourceLayerId: 'self', mode: 'alpha' } },
            { id: 'grade', kind: 'adjustment', adjustment: { blurPx: 6, glow: 0.3 } },
          ],
        },
      ],
    });
    const report = lintMotionDoc(doc);
    const matteChecks = report.checks.filter((c) => c.id.startsWith('track-matte-'));
    expect(matteChecks.map((c) => c.id).sort()).toEqual(['track-matte-content', 'track-matte-self']);
    expect(matteChecks.every((c) => c.severity === 'warn')).toBe(true);
    expect(report.checks.some((c) => c.id === 'track-matte-ok-content')).toBe(false);
    expect(report.checks.some((c) => c.id === 'track-matte-grade')).toBe(false);
  });

  it('warns on 3D matte sources (not rasterizable for the matte pass)', () => {
    const doc = motionDocSchema.parse({
      beats: [
        {
          id: 'b1',
          role: 'hook',
          durationSec: 4,
          layers: [
            { id: 'content', kind: 'text', text: 'Video', trackMatte: { sourceLayerId: 'three', mode: 'alpha' } },
            { id: 'three', kind: 'model3d' },
          ],
        },
      ],
    });
    const report = lintMotionDoc(doc);
    expect(report.checks.some((c) => c.id === 'track-matte-content' && c.severity === 'warn')).toBe(true);
  });
});
