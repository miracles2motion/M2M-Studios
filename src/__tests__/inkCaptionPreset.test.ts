/**
 * Ink-Story-Shorts Phase 5 — native caption chunk builder.
 */
import { describe, expect, it } from 'vitest';
import {
  buildInkCaptionLayers,
  chunkWordTimings,
  INK_CAPTION_DEFAULT_STYLE,
  inkCaptionFontFloorPx,
  inkCaptionSafeMaxWidthPx,
  isInkCaptionLayer,
  resolveInkCaptionStroke,
  resolveInkCaptionStyle,
} from '../text/inkCaptionPreset';
import { contrastRatio, resolveAccessibleStagePalette, resolveLayerTextInk } from '../stage/stageContrast';
import { createBlankProjectRecord } from '../data/starterProjects';
import { motionDocSchema, stageLayerSchema, type InkShortProfile, type WordTimingEntry } from '../types/motionDoc';

const words: WordTimingEntry[] = [
  { word: 'Golden', start: 0.15, end: 0.37 },
  { word: 'light', start: 0.42, end: 0.64 },
  { word: 'spills', start: 0.69, end: 0.91 },
  { word: 'across', start: 0.96, end: 1.18 },
  { word: 'the', start: 1.23, end: 1.45 },
  { word: 'sleepy', start: 1.5, end: 1.72 },
  { word: 'street', start: 1.77, end: 1.99 },
];

describe('chunkWordTimings', () => {
  it('groups 1–4 words per chunk with first-start/last-end windows', () => {
    const chunks = chunkWordTimings(words);
    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toMatchObject({ text: 'Golden light spills across', startSec: 0.15, endSec: 1.18 });
    expect(chunks[1]).toMatchObject({ text: 'the sleepy street', startSec: 1.23, endSec: 1.99 });
    expect(chunks[0].words).toHaveLength(4);
  });

  it('honours a custom maxWordsPerChunk and sorts unsorted input', () => {
    const shuffled = [...words].reverse();
    const chunks = chunkWordTimings(shuffled, 3);
    expect(chunks.map((c) => c.text)).toEqual(['Golden light spills', 'across the sleepy', 'street']);
  });

  it('drops malformed entries instead of throwing', () => {
    const messy = [
      ...words,
      { word: '', start: 0, end: 1 },
      { word: 'backwards', start: 2, end: 1 },
      { word: 'nan', start: Number.NaN, end: 1 },
    ] as unknown as WordTimingEntry[];
    expect(chunkWordTimings(messy).flatMap((c) => c.words)).toHaveLength(7);
    expect(chunkWordTimings([])).toEqual([]);
  });
});

describe('resolveInkCaptionStyle', () => {
  it('defaults to gold Poppins Bold 80px with ink stroke at y 80%', () => {
    expect(resolveInkCaptionStyle(undefined)).toEqual(INK_CAPTION_DEFAULT_STYLE);
    expect(INK_CAPTION_DEFAULT_STYLE.fillHex).toBe('#DCA906');
    expect(INK_CAPTION_DEFAULT_STYLE.strokeHex).toBe('#0B0B0B');
    expect(INK_CAPTION_DEFAULT_STYLE.fontSizePx).toBe(80);
  });

  it('reads overrides from the document profile captionStyle', () => {
    const profile = { captionStyle: { fillHex: '#FF0000', maxWordsPerChunk: 2, yPct: 0.85 } } as InkShortProfile;
    const style = resolveInkCaptionStyle(profile);
    expect(style.fillHex).toBe('#FF0000');
    expect(style.maxWordsPerChunk).toBe(2);
    expect(style.yPct).toBe(0.85);
    expect(style.fontFamily).toBe('Poppins');
  });
});

describe('buildInkCaptionLayers', () => {
  it('emits schema-valid editable text layers with the ink caption style', () => {
    const layers = buildInkCaptionLayers(words);
    expect(layers).toHaveLength(2);
    for (const layer of layers) {
      expect(stageLayerSchema.parse(layer).id).toBe(layer.id);
      expect(layer.kind).toBe('text');
      expect(layer.textRole).toBe('caption');
      expect(layer.align).toBe('center');
      expect(layer.y).toBe(80);
      expect(layer.x).toBe(50);
      expect(layer.fontFamilyOverride).toBe('Poppins');
      expect(layer.fontWeight).toBe(700);
      expect(layer.fontSizeMu).toBeCloseTo(80 / 10.8, 10);
      expect(layer.colorTone).toBe('custom');
      expect(layer.customColor).toBe('#DCA906');
      expect(layer.textStrokeHex).toBe('#0B0B0B');
      expect(layer.textStrokePx).toBe(6);
      expect(layer.entrance).toBe('none');
    }
    expect(layers[0]).toMatchObject({ id: 'ink-caption-1', text: 'Golden light spills across', inSec: 0.15, outSec: 1.18 });
    expect(layers[1]).toMatchObject({ id: 'ink-caption-2', text: 'the sleepy street', inSec: 1.23, outSec: 1.99 });
  });

  it('is deterministic and honours idPrefix + profile style', () => {
    const profile = { captionStyle: { fillHex: '#FFFFFF', fontSizePx: 54 } } as InkShortProfile;
    const a = buildInkCaptionLayers(words, { profile, idPrefix: 'cap-b2' });
    const b = buildInkCaptionLayers(words, { profile, idPrefix: 'cap-b2' });
    expect(a).toEqual(b);
    expect(a[0].id).toBe('cap-b2-1');
    expect(a[0].customColor).toBe('#FFFFFF');
    expect(a[0].fontSizeMu).toBeCloseTo(54 / 10.8, 10);
  });

  it('returns no layers for empty or fully malformed timings', () => {
    expect(buildInkCaptionLayers([])).toEqual([]);
    expect(buildInkCaptionLayers([{ word: 'x', start: 1, end: 1 }])).toEqual([]);
  });
});

describe('v0.14.19 Part 0.2 — caption stroke parity + safe bounds', () => {
  it('stroke resolver: null without authored stroke, 2× width with round join + miterLimit 2', () => {
    expect(resolveInkCaptionStroke({}, 10.8)).toBeNull();
    expect(resolveInkCaptionStroke({ textStrokePx: 6 }, 10.8)).toBeNull();
    expect(resolveInkCaptionStroke({ textStrokeHex: '#0B0B0B' }, 10.8)).toBeNull();
    const atMaster = resolveInkCaptionStroke({ textStrokeHex: '#0B0B0B', textStrokePx: 6 }, 10.8);
    expect(atMaster).toEqual({ cssWidthPx: 12, canvasWidthPx: 12, lineJoin: 'round', miterLimit: 2 });
    // authored at the 1080 master → scales with mu/10.8, then ×2
    expect(resolveInkCaptionStroke({ textStrokeHex: '#0B0B0B', textStrokePx: 6 }, 5.4)?.canvasWidthPx).toBe(6);
  });

  it('safe width caps at 920 master px and scales with canvas width', () => {
    expect(inkCaptionSafeMaxWidthPx(2000, 1080)).toBe(920);
    expect(inkCaptionSafeMaxWidthPx(500, 1080)).toBe(500);
    expect(inkCaptionSafeMaxWidthPx(2000, 540)).toBe(460);
    expect(inkCaptionSafeMaxWidthPx(2000, 0)).toBe(2000);
  });

  it('font floor is 44px at the 1080 master (3.2mu floor dominates only below mu≈7.4)', () => {
    expect(inkCaptionFontFloorPx(10.8)).toBeCloseTo(44, 6);
    expect(inkCaptionFontFloorPx(5.4)).toBeCloseTo(22, 6);
  });

  it('isInkCaptionLayer recognises only stroked native captions', () => {
    expect(isInkCaptionLayer({ kind: 'text', textRole: 'caption', textStrokeHex: '#000000' })).toBe(true);
    expect(isInkCaptionLayer({ kind: 'text', textRole: 'caption' })).toBe(false);
    expect(isInkCaptionLayer({ kind: 'text', textRole: 'subtitle', textStrokeHex: '#000000' })).toBe(false);
  });

  it('authored gold fill is never contrast-swapped away on a stroked caption', () => {
    const raw = JSON.parse(JSON.stringify(createBlankProjectRecord().doc)) as Record<string, unknown>;
    const bg = (raw.background ?? {}) as Record<string, unknown>;
    raw.background = { ...bg, family: 'solid', preset: 'solidColor', customBgColor: '#F2B59A' };
    const doc = motionDocSchema.parse(raw);
    const palette = resolveAccessibleStagePalette(doc);
    // precondition: gold on this ground genuinely fails WCAG AA…
    expect(contrastRatio('#DCA906', palette.bgBaseHex)).toBeLessThan(4.5);
    const stroked = stageLayerSchema.parse({
      id: 'cap', kind: 'text', text: 'Golden light', textRole: 'caption',
      colorTone: 'custom', customColor: '#DCA906', textStrokeHex: '#0B0B0B', textStrokePx: 6,
    });
    // …yet the stroked caption keeps its authored gold (stroke carries contrast)
    expect(resolveLayerTextInk(stroked, palette, [], doc)).toBe('#DCA906');
    // control: the same caption WITHOUT the stroke is swapped to readable ink
    const plain = stageLayerSchema.parse({
      id: 'cap', kind: 'text', text: 'Golden light', textRole: 'caption',
      colorTone: 'custom', customColor: '#DCA906',
    });
    expect(resolveLayerTextInk(plain, palette, [], doc)).not.toBe('#DCA906');
  });
});
