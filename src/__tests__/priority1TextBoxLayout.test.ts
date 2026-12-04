import { describe, expect, it } from 'vitest';
import { measureTextBox } from '../stage/textMeasure';
import { unscaledLayerBoxPx } from '../types/layerBoxModel';
import {
  motionDocSchema,
  resolveAutoLayoutDoc,
  stageLayerSchema,
  type StageLayer,
} from '../types/motionDoc';

describe('Priority 1 — Intrinsic Text Measurement, Native boxStyle & Hug Auto-Layout', () => {
  it('measures intrinsic text box width and wrapped line counts accurately', () => {
    const shortBox = measureTextBox({
      text: 'Live',
      fontSizePx: 24,
      fontWeight: 700,
      maxWidthPx: 400,
      paddingXMu: 1.5,
      paddingYMu: 0.8,
      mu: 10,
      hugContent: true,
    });
    const longBox = measureTextBox({
      text: 'Autonomous Motion Graphics Engine / Second Line',
      fontSizePx: 24,
      fontWeight: 700,
      maxWidthPx: 400,
      paddingXMu: 1.5,
      paddingYMu: 0.8,
      mu: 10,
      hugContent: true,
    });

    expect(shortBox.widthPx).toBeLessThan(longBox.widthPx);
    expect(longBox.lineCount).toBeGreaterThanOrEqual(2);
    expect(longBox.heightPx).toBeGreaterThan(shortBox.heightPx);
  });

  it('computes unscaledLayerBoxPx using native boxStyle padding and hug sizing', () => {
    const plain = stageLayerSchema.parse({
      id: 'txt-plain',
      kind: 'text',
      name: 'Plain Label',
      text: 'Release',
      fontSizeMu: 4.0,
      widthPct: 30,
    });
    const pill = stageLayerSchema.parse({
      id: 'txt-pill',
      kind: 'text',
      name: 'Pill Label',
      text: 'Release',
      fontSizeMu: 4.0,
      widthPct: 30,
      boxStyle: {
        fill: '#111827',
        borderColor: '#38BDF8',
        borderWidthPx: 1,
        radiusPx: 999,
        paddingXMu: 2.2,
        paddingYMu: 1.1,
        hugContent: true,
      },
    });

    const plainBox = unscaledLayerBoxPx(plain, 1920, 1080);
    const pillBox = unscaledLayerBoxPx(pill, 1920, 1080);
    expect(pillBox.heightPx).toBeGreaterThan(plainBox.heightPx);
    expect(pillBox.widthPx).toBeLessThan(plainBox.widthPx);
  });

  it('expands hug-content autoLayout containers around children without shrinking', () => {
    const container = stageLayerSchema.parse({
      id: 'hug-col',
      kind: 'shape',
      name: 'Hug Card',
      x: 50,
      y: 50,
      widthPct: 16,
      heightScale: 0.4,
      autoLayout: {
        mode: 'column',
        gapPct: 2,
        paddingPct: 3,
        justify: 'center',
        align: 'center',
        sizing: 'hug',
      },
    });
    const childA = stageLayerSchema.parse({
      id: 'hc-1',
      kind: 'text',
      name: 'Title',
      layoutParentId: 'hug-col',
      text: 'Cognitive Spike',
      widthPct: 34,
      fontSizeMu: 4.2,
    });
    const childB = stageLayerSchema.parse({
      id: 'hc-2',
      kind: 'text',
      name: 'Sub',
      layoutParentId: 'hug-col',
      text: 'Measured cleanly',
      widthPct: 28,
      fontSizeMu: 2.8,
    });

    const doc = motionDocSchema.parse({
      title: 'P1 Hug Test',
      beats: [{ id: 'b1', layers: [container, childA, childB] }],
    });

    const resolved = resolveAutoLayoutDoc(doc);
    const hugContainer = resolved.beats[0].layers.find((l: StageLayer) => l.id === 'hug-col')!;
    expect(hugContainer.widthPct).toBeGreaterThan(16);
    expect(hugContainer.heightScale).toBeGreaterThan(0.4);
    expect(hugContainer.layoutShrunk).toBe(false);
  });
});
