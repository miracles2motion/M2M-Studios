/**
 * Regression for the showcase crash and layout drift. Auto-layout sized a non-text child as a square, so a
 * 1.4-high card measured as 139% tall and its children were placed above the card. Auto-layout must size
 * every non-vector kind with the same box model as the bounds module.
 */
import { describe, expect, it } from 'vitest';
import { createStarterProjectRecord } from '../data/starterProjects';
import { normalizeMotionDoc, autoLayoutShrinkReport } from '../types/motionDoc';
import { estimateLayoutHeightPct } from '../types/layoutContainers';
import { measureLayerBox } from '../ops/layerBounds';
import type { StageLayer } from '../types/motionDoc';

const ASPECT = { width: 1920, height: 1080 };

describe('auto-layout and layer-bounds measure the same box', () => {
  it.each([
    ['text', { kind: 'text', text: 'Hello layout', fontSizeMu: 3, widthPct: 40 }],
    ['shape highlightBlock', { kind: 'shape', shapeKind: 'highlightBlock', widthPct: 56, heightScale: 1.4 }],
    ['shape pillLine', { kind: 'shape', shapeKind: 'pillLine', widthPct: 30, heightScale: 1 }],
    ['metric', { kind: 'metric', metricValue: '42', metricLabel: 'Items', fontSizeMu: 8, widthPct: 30 }],
    ['logo', { kind: 'logo', logoAspectRatio: 2, widthPct: 30, logoCaption: 'M2M' }],
  ] as const)('%s: layout height equals bounds height at scale 1', (_name, partial) => {
    const layer = { id: 'l', name: 'l', x: 50, y: 50, z: 1, scale: 1, rotationDeg: 0, ...partial } as unknown as StageLayer;
    const layoutPct = estimateLayoutHeightPct(layer, ASPECT);
    const safe = measureLayerBox(layer, '16:9');
    expect(layoutPct).toBeCloseTo(safe.heightPct, 1);
  });

  it('a non-square card is no longer measured as a square', () => {
    const wide = estimateLayoutHeightPct({ kind: 'shape', shapeKind: 'highlightBlock', widthPct: 56, heightScale: 0.34 }, ASPECT);
    expect(wide).toBeLessThan(10);
  });
});

describe('showcase template auto-layout', () => {
  const record = createStarterProjectRecord('m2-next-gen-showcase-16x9');
  const doc = normalizeMotionDoc(record.doc);
  const beat = doc.beats[0];
  const card = beat.layers.find((l) => l.id === 'show-card') as StageLayer;
  const children = beat.layers.filter((l) => l.layoutParentId === 'show-card');

  it('does not shrink the card children', () => {
    expect(autoLayoutShrinkReport(record.doc)).toEqual([]);
  });

  it('keeps every child inside the card box, with children at least 0.5 wide', () => {
    const half = card.heightScale ? (estimateLayoutHeightPct(card, ASPECT) / 2) : 0;
    for (const child of children) {
      expect(child.widthPct).toBeGreaterThanOrEqual(0.5);
      const h = estimateLayoutHeightPct(child, ASPECT);
      expect(child.y - h / 2).toBeGreaterThanOrEqual(card.y - half - 0.01);
      expect(child.y + h / 2).toBeLessThanOrEqual(card.y + half + 0.01);
    }
  });
});

describe('opening the showcase keeps its authored card and children', () => {
  it('the template opened in the studio has the authored card width and scale, and centred children', () => {
    // Phase D: createNewProject no longer fits - starter doc opens as authored.
    const record = createStarterProjectRecord('m2-next-gen-showcase-16x9');
    const opened = normalizeMotionDoc(record.doc); // auto-layout normalization derives child positions (no safe-zone fit)
    const beat = opened.beats[0];
    const card = beat.layers.find((l) => l.id === 'show-card') as StageLayer;
    expect(card.widthPct).toBe(56);
    expect(card.scale).toBe(1);
    expect(card.heightScale).toBe(1.4);
    const children = beat.layers.filter((l) => l.layoutParentId === 'show-card');
    expect(children.length).toBe(2);
    for (const child of children) {
      expect(Math.abs(child.x - card.x)).toBeLessThan(28); // align:start children sit inside the card's left half, not stage centre
    }
  });
});
