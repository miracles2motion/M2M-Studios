import { describe, expect, it } from 'vitest';
import { lintMotionDoc } from '../ops/lintMotionDoc';
import { autoLayoutShrinkReport, motionDocSchema, normalizeMotionDoc, type MotionDoc } from '../types/motionDoc';

const docWith = (children: unknown[], containerWidth = 40): MotionDoc => motionDocSchema.parse({
  id: 'al', title: 'AL', renderMode: '2dMinimal', format: { aspectRatio: '16:9', fps: 30, posterizeFps: 0 },
  typography: { archetype: 'precisionGrotesk' }, brandKit: {}, audio: {}, background: {},
  beats: [{
    id: 'b1', displayName: 'b1', role: 'premise', durationSec: 3,
    layers: [
      { id: 'card', kind: 'shape', name: 'Card', shapeKind: 'highlightBlock', x: 50, y: 50, widthPct: containerWidth, autoLayout: { mode: 'row', gapPct: 2, paddingPct: 0 } },
      ...children,
    ],
  }],
});

const child = (id: string, widthPct: number) => ({ id, kind: 'text', name: id, text: 'Hello', x: 0, y: 0, widthPct, layoutParentId: 'card' });

describe('auto-layout shrink report (R1 open item)', () => {
  it('reports a container whose children cannot fit at their widths', () => {
    const doc = docWith([child('a', 40), child('b', 40), child('c', 40)], 40);
    expect(autoLayoutShrinkReport(doc).map((r) => r.containerId)).toEqual(['card']);
  });

  it('does not report a container whose children fit', () => {
    const doc = docWith([child('a', 10), child('b', 10)], 80);
    expect(autoLayoutShrinkReport(doc)).toEqual([]);
  });

  it('lint surfaces the shrink as a warning with the beat id', () => {
    const report = lintMotionDoc(docWith([child('a', 40), child('b', 40), child('c', 40)], 40));
    const warn = report.checks.find((c) => c.id === 'auto-layout-shrink');
    expect(warn?.severity).toBe('warn');
    expect(warn?.beatId).toBe('b1');
  });

  it('reads the authored document: the report is stable across re-normalisation of the input', () => {
    const doc = docWith([child('a', 40), child('b', 40), child('c', 40)], 40);
    expect(autoLayoutShrinkReport(doc).map((r) => r.containerId)).toEqual(['card']);
    const sum = normalizeMotionDoc(doc).beats[0].layers.filter((l) => l.layoutParentId === 'card').reduce((s, l) => s + l.widthPct, 0);
    expect(sum).toBeLessThanOrEqual(40 + 0.5);
  });

  it('a fitted container reports nothing once its children are shrunk to fit', () => {
    const doc = docWith([child('a', 40), child('b', 40), child('c', 40)], 40);
    const fitted = normalizeMotionDoc(doc);
    expect(autoLayoutShrinkReport(fitted)).toEqual([]);
  });
});
