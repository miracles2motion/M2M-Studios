import { describe, expect, it } from 'vitest';
import { decomposeWidgetToLayers } from '../stage/widgets/widgetDecompose';
import { motionDocSchema, normalizeMotionDoc, stageLayerSchema } from '../types/motionDoc';

describe('Priority 7 — Dynamic Decomposable Widgets & Open Custom GLSL', () => {
  it('supports frameless cardChrome: none and explicit widget reveal timing fields', () => {
    const widget = stageLayerSchema.parse({
      id: 'w-frameless',
      kind: 'widget',
      name: 'Frameless Flow',
      widgetKind: 'ProcessFlow',
      cardChrome: 'none',
      widgetData: {
        items: ['Prompt', 'Shaders', '60fps'],
        itemColors: ['#00F5D4', '#3B82F6', '#FF4D8D'],
        revealStartSec: 0.4,
        revealDurationSec: 1.5,
        itemStaggerSec: 0.2,
      },
    });
    expect(widget.cardChrome).toBe('none');
    expect(widget.widgetData?.revealStartSec).toBe(0.4);
    expect(widget.widgetData?.revealDurationSec).toBe(1.5);
    expect(widget.widgetData?.itemColors).toHaveLength(3);
  });

  it('decomposes ProcessFlow and BarGrowth widgets into individually editable autoLayout + text/shape layers', () => {
    const flow = stageLayerSchema.parse({
      id: 'w-flow',
      kind: 'widget',
      name: 'Pipeline',
      widgetKind: 'ProcessFlow',
      x: 50,
      y: 50,
      widthPct: 70,
      widgetData: { items: ['Ingest', 'Synthesize', 'Export'], itemStaggerSec: 0.15 },
    });
    const decomposedFlow = decomposeWidgetToLayers(flow);
    expect(decomposedFlow.length).toBe(4);
    expect(decomposedFlow[0].autoLayout?.sizing).toBe('hug');
    expect(decomposedFlow[1].kind).toBe('text');
    expect(decomposedFlow[1].boxStyle?.radiusPx).toBe(999);
    expect(decomposedFlow[2].inSec).toBeCloseTo(0.15, 3);

    const bars = stageLayerSchema.parse({
      id: 'w-bars',
      kind: 'widget',
      name: 'Growth',
      widgetKind: 'BarGrowth',
      x: 50,
      y: 50,
      widthPct: 60,
      widgetData: { values: [25, 50, 85], itemColors: ['#00F5D4', '#38BDF8', '#FF4D8D'] },
    });
    const decomposedBars = decomposeWidgetToLayers(bars);
    expect(decomposedBars.length).toBe(4);
    expect(decomposedBars[1].customColor).toBe('#00F5D4');
    expect(decomposedBars[3].heightScale).toBeGreaterThan(decomposedBars[1].heightScale ?? 0);

    const doc = normalizeMotionDoc(motionDocSchema.parse({
      title: 'Detached Check',
      beats: [{ id: 'b1', layers: decomposedFlow }],
    }));
    expect(doc.beats[0].layers).toHaveLength(4);
  });
});
