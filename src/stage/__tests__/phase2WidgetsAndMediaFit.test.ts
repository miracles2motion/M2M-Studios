import { describe, expect, it } from 'vitest';
import { motionDocSchema, stageLayerSchema } from '../../types/motionDoc';
import {
  encodeStyledCharLines,
  parseStyledTextLine,
  stripStyledTextMarkup,
  styledCharLines,
} from '../../text/styledTextMarkup';
import { resolveMediaAspectRatio, resolveMediaClipCss } from '../mediaShapeUtils';
import bentoGridJson from '../../data/referenceProjects/r178-bento-widgets-grid.json';

describe('Phase 2: Widget Style Props, Strikethrough Markup & Media Slot Fit/Shape', () => {
  it('validates media slot fit/scale/offset/shape and widget style props in stageLayerSchema', () => {
    const mediaLayer = stageLayerSchema.parse({
      id: 'slot-1',
      kind: 'media',
      mediaKind: 'image',
      mediaShape: 'hexagon',
      mediaFit: 'contain',
      mediaAspectRatio: '4:5',
      mediaZoom: 1.65,
      mediaOffsetX: -20,
      mediaOffsetY: 15,
    });
    expect(mediaLayer.mediaShape).toBe('hexagon');
    expect(mediaLayer.mediaAspectRatio).toBe('4:5');
    expect(mediaLayer.mediaZoom).toBe(1.65);
    expect(mediaLayer.mediaOffsetX).toBe(-20);
    expect(mediaLayer.mediaOffsetY).toBe(15);

    const widgetLayer = stageLayerSchema.parse({
      id: 'wid-1',
      kind: 'widget',
      widgetKind: 'DonutRingChart',
      widgetCornerRadius: 24,
      widgetPadding: 16,
      widgetBgColor: '#121826',
      widgetBorderOpacity: 0.2,
      widgetAreaFill: false,
      widgetArcSpanDeg: 240,
    });
    expect(widgetLayer.widgetCornerRadius).toBe(24);
    expect(widgetLayer.widgetArcSpanDeg).toBe(240);
    expect(widgetLayer.widgetAreaFill).toBe(false);
  });

  it('parses, strips, and round-trips ~~strikethrough~~ alongside ~underline~', () => {
    const input = '~~Old Price~~ ~New~ *Deal*';
    const runs = parseStyledTextLine(input);
    expect(runs.find((r) => r.text === 'Old Price')?.strikethrough).toBe(true);
    expect(runs.find((r) => r.text === 'New')?.underline).toBe(true);
    expect(runs.find((r) => r.text === 'Deal')?.accent).toBe(true);
    expect(stripStyledTextMarkup(input)).toBe('Old Price New Deal');
    expect(encodeStyledCharLines(styledCharLines(input))).toBe(input);
  });

  it('resolves media aspect ratios and polygon clip-paths', () => {
    expect(resolveMediaAspectRatio('16:9', 'rect', 1)).toBeCloseTo(16 / 9, 4);
    expect(resolveMediaAspectRatio('auto', 'circle', 2)).toBe(1);
    expect(resolveMediaClipCss('diamond', 16).clipPath).toContain('polygon(');
    expect(resolveMediaClipCss('arch', 16).borderRadius).toBe('9999px 9999px 12px 12px');
  });

  it('parses r178-bento-widgets-grid.json cleanly with motionDocSchema', () => {
    const parsed = motionDocSchema.safeParse(bentoGridJson);
    if (!parsed.success) {
      throw new Error(JSON.stringify(parsed.error.issues, null, 2));
    }
    expect(parsed.success).toBe(true);
  });
});
