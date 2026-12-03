import { describe, expect, it } from 'vitest';
import { layoutItemsInBox, estimateLayoutHeightPct, type LayoutOptions } from '../types/layoutContainers';
import { beatNodeSchema, motionDocSchema, normalizeMotionDoc, type MotionDoc } from '../types/motionDoc';

const base = (over: Partial<LayoutOptions> = {}): LayoutOptions => ({
  mode: 'row', gapPct: 2, paddingPct: 0, justify: 'start', align: 'center', columns: 2, fillWidth: false, ...over,
});
const BOX = { x: 50, y: 50, widthPct: 80, heightPct: 40 };

describe('layoutItemsInBox (pure geometry)', () => {
  it('row: places children left to right with the gap between them', () => {
    const r = layoutItemsInBox(BOX, base({ gapPct: 4 }), [
      { id: 'a', widthPct: 10, heightPct: 5 },
      { id: 'b', widthPct: 10, heightPct: 5 },
    ]);
    expect(r.placements.a.x).toBeCloseTo(50 - 40 + 5, 6);
    expect(r.placements.b.x - r.placements.a.x).toBeCloseTo(10 + 4, 6);
    expect(r.placements.a.y).toBeCloseTo(50, 6);
    expect(r.shrunk).toBe(false);
  });

  it('row justify center and end move the group along the main axis', () => {
    const items = [{ id: 'a', widthPct: 10, heightPct: 5 }];
    const start = layoutItemsInBox(BOX, base({ justify: 'start' }), items).placements.a.x;
    const centre = layoutItemsInBox(BOX, base({ justify: 'center' }), items).placements.a.x;
    const end = layoutItemsInBox(BOX, base({ justify: 'end' }), items).placements.a.x;
    expect(centre - start).toBeCloseTo((80 - 10) / 2, 6);
    expect(end - start).toBeCloseTo(80 - 10, 6);
  });

  it('row justify between spreads children across the full width', () => {
    const r = layoutItemsInBox(BOX, base({ justify: 'between' }), [
      { id: 'a', widthPct: 10, heightPct: 5 },
      { id: 'b', widthPct: 10, heightPct: 5 },
    ]);
    expect(r.placements.a.x - 10 / 2).toBeCloseTo(10, 6); // left edge at container left (50-40=10)
    expect(r.placements.b.x + 10 / 2).toBeCloseTo(90, 6); // right edge at container right
  });

  it('column stacks top to bottom and aligns horizontally', () => {
    const r = layoutItemsInBox(BOX, base({ mode: 'column', gapPct: 1, align: 'start' }), [
      { id: 'a', widthPct: 20, heightPct: 6 },
      { id: 'b', widthPct: 20, heightPct: 6 },
    ]);
    expect(r.placements.b.y - r.placements.a.y).toBeCloseTo(6 + 1, 6);
    expect(r.placements.a.x).toBeCloseTo(10 + 10, 6); // align start: left edge
  });

  it('fillWidth stretches row children to fill the inner width exactly', () => {
    const r = layoutItemsInBox(BOX, base({ fillWidth: true, gapPct: 2 }), [
      { id: 'a', widthPct: 10, heightPct: 5 },
      { id: 'b', widthPct: 30, heightPct: 5 },
    ]);
    const total = r.placements.a.widthPct + r.placements.b.widthPct + 2;
    expect(total).toBeCloseTo(80, 6);
    expect(r.placements.b.widthPct / r.placements.a.widthPct).toBeCloseTo(3, 6); // proportions kept
  });

  it('shrinks proportionally and reports it when children overflow; never silently clips', () => {
    const r = layoutItemsInBox(BOX, base({ gapPct: 0 }), [
      { id: 'a', widthPct: 60, heightPct: 10 },
      { id: 'b', widthPct: 60, heightPct: 10 },
    ]);
    expect(r.shrunk).toBe(true);
    expect(r.placements.a.widthPct + r.placements.b.widthPct).toBeCloseTo(80, 6);
  });

  it('stack centres every child on the same point', () => {
    const r = layoutItemsInBox(BOX, base({ mode: 'stack', align: 'center', justify: 'center' }), [
      { id: 'a', widthPct: 20, heightPct: 10 },
      { id: 'b', widthPct: 30, heightPct: 14 },
    ]);
    expect(r.placements.a.x).toBeCloseTo(50, 6);
    expect(r.placements.b.x).toBeCloseTo(50, 6);
    expect(r.placements.a.y).toBeCloseTo(50, 6);
  });

  it('grid lays out columns and rows and keeps every child inside its cell', () => {
    const items = Array.from({ length: 4 }, (_, i) => ({ id: `g${i}`, widthPct: 10, heightPct: 5 }));
    const r = layoutItemsInBox(BOX, base({ mode: 'grid', columns: 2, gapPct: 0 }), items);
    expect(r.placements.g0.y).toBeLessThan(r.placements.g2.y); // second row is lower
    expect(r.placements.g1.x).toBeGreaterThan(r.placements.g0.x); // second column is to the right
    for (const p of Object.values(r.placements)) {
      expect(p.x - p.widthPct / 2).toBeGreaterThanOrEqual(10 - 1e-6);
      expect(p.x + p.widthPct / 2).toBeLessThanOrEqual(90 + 1e-6);
    }
  });

  it('padding insets the content from every edge of the container', () => {
    const r = layoutItemsInBox({ x: 50, y: 50, widthPct: 40, heightPct: 40 }, base({ paddingPct: 5, justify: 'start', align: 'start' }), [
      { id: 'a', widthPct: 4, heightPct: 4 },
    ]);
    expect(r.placements.a.x - 2).toBeCloseTo(30 + 5, 6);
    expect(r.placements.a.y - 2).toBeCloseTo(30 + 5, 6);
  });

  it('is deterministic and never mutates its input', () => {
    const items = [{ id: 'a', widthPct: 10, heightPct: 5 }, { id: 'b', widthPct: 12, heightPct: 7 }];
    const snapshot = JSON.stringify(items);
    expect(JSON.stringify(layoutItemsInBox(BOX, base(), items))).toBe(JSON.stringify(layoutItemsInBox(BOX, base(), items)));
    expect(JSON.stringify(items)).toBe(snapshot);
  });

  it('estimates text height from line count and returns a positive height', () => {
    const short = estimateLayoutHeightPct({ kind: 'text', text: 'Hi', fontSizeMu: 4, widthPct: 40 }, { width: 1920, height: 1080 });
    const long = estimateLayoutHeightPct({ kind: 'text', text: 'word '.repeat(60), fontSizeMu: 4, widthPct: 40 }, { width: 1920, height: 1080 });
    expect(short).toBeGreaterThan(0);
    expect(long).toBeGreaterThan(short * 3);
  });
});

function docWith(layers: unknown[]): MotionDoc {
  return motionDocSchema.parse({
    id: 'al', title: 'Auto layout', renderMode: '2dMinimal',
    format: { aspectRatio: '16:9', fps: 30, posterizeFps: 0 },
    typography: { archetype: 'precisionGrotesk' }, brandKit: {}, audio: {}, background: {},
    beats: [beatNodeSchema.parse({ id: 'b1', displayName: 'b1', role: 'premise', durationSec: 3, layers })],
  });
}

const container = (over: Record<string, unknown> = {}) => ({
  id: 'row', kind: 'text', name: 'Row', text: 'Row', x: 50, y: 50, widthPct: 60,
  autoLayout: { mode: 'row', gapPct: 2, justify: 'center', align: 'center' }, ...over,
});

describe('auto-layout containers in MotionDoc (schema + normalization)', () => {
  it('normalization places a container\'s children; they follow the container, not their authored x/y', () => {
    const doc = docWith([
      container(),
      { id: 'c1', kind: 'text', name: 'A', text: 'A', x: 3, y: 3, widthPct: 10, layoutParentId: 'row' },
      { id: 'c2', kind: 'text', name: 'B', text: 'B', x: 97, y: 97, widthPct: 10, layoutParentId: 'row' },
    ]);
    const out = normalizeMotionDoc(doc).beats[0].layers;
    const a = out.find((l) => l.id === 'c1')!;
    const b = out.find((l) => l.id === 'c2')!;
    expect(a.y).toBeCloseTo(50, 1);
    expect(b.y).toBeCloseTo(50, 1);
    expect(b.x).toBeGreaterThan(a.x);
    expect(a.x).toBeGreaterThan(20);
    expect(b.x).toBeLessThan(80);
  });

  it('normalization is idempotent: a second pass leaves the resolved positions unchanged', () => {
    const doc = docWith([
      container(),
      { id: 'c1', kind: 'text', name: 'A', text: 'A', x: 3, y: 3, widthPct: 10, layoutParentId: 'row' },
      { id: 'c2', kind: 'text', name: 'B', text: 'B', x: 97, y: 97, widthPct: 10, layoutParentId: 'row' },
    ]);
    const once = normalizeMotionDoc(doc);
    const twice = normalizeMotionDoc(once);
    expect(JSON.stringify(twice.beats[0].layers)).toBe(JSON.stringify(once.beats[0].layers));
  });

  it('nested containers: an inner row is placed by its outer column, then lays out its own children', () => {
    const doc = docWith([
      { id: 'outer', kind: 'text', name: 'Outer', text: 'Outer', x: 50, y: 50, widthPct: 70, autoLayout: { mode: 'column', gapPct: 4, justify: 'center', align: 'center' } },
      { id: 'inner', kind: 'text', name: 'Inner', text: 'Inner', x: 0, y: 0, widthPct: 50, layoutParentId: 'outer', autoLayout: { mode: 'row', gapPct: 2, justify: 'center', align: 'center' } },
      { id: 'leaf1', kind: 'text', name: 'L1', text: 'L1', x: 0, y: 0, widthPct: 10, layoutParentId: 'inner' },
      { id: 'leaf2', kind: 'text', name: 'L2', text: 'L2', x: 0, y: 0, widthPct: 10, layoutParentId: 'inner' },
      { id: 'sibling', kind: 'text', name: 'S', text: 'S', x: 0, y: 0, widthPct: 30, layoutParentId: 'outer' },
    ]);
    const out = normalizeMotionDoc(doc).beats[0].layers;
    const inner = out.find((l) => l.id === 'inner')!;
    const leaf1 = out.find((l) => l.id === 'leaf1')!;
    const leaf2 = out.find((l) => l.id === 'leaf2')!;
    // The inner row sits inside the outer column's inner width, and its leaves sit inside the inner row.
    expect(inner.x).toBeCloseTo(50, 0);
    expect(leaf1.x).toBeLessThan(leaf2.x);
    expect(leaf1.x).toBeGreaterThan(inner.x - inner.widthPct / 2);
    expect(leaf2.x).toBeLessThan(inner.x + inner.widthPct / 2);
    expect(leaf1.y).toBeCloseTo(inner.y, 0);
  });

  it('schema rejects a child whose parent does not exist, is itself, or has no autoLayout', () => {
    expect(() => docWith([{ id: 'c1', kind: 'text', name: 'A', text: 'A', x: 3, y: 3, widthPct: 10, layoutParentId: 'ghost' }])).toThrow();
    expect(() => docWith([{ id: 'c1', kind: 'text', name: 'A', text: 'A', x: 3, y: 3, widthPct: 10, layoutParentId: 'c1' }])).toThrow();
    expect(() => docWith([
      { id: 'plain', kind: 'text', name: 'P', text: 'P', x: 50, y: 50, widthPct: 30 },
      { id: 'c1', kind: 'text', name: 'A', text: 'A', x: 3, y: 3, widthPct: 10, layoutParentId: 'plain' },
    ])).toThrow();
  });

  it('schema rejects a cycle between containers', () => {
    expect(() => docWith([
      container({ id: 'p', layoutParentId: 'q' }),
      container({ id: 'q', layoutParentId: 'p' }),
    ])).toThrow();
  });

  it('schema rejects more than 24 children in one container', () => {
    const kids = Array.from({ length: 25 }, (_, i) => ({ id: `k${i}`, kind: 'text', name: 'K', text: 'K', x: 3, y: 3, widthPct: 2, layoutParentId: 'row' }));
    expect(() => docWith([container(), ...kids])).toThrow();
  });

  it('a document with no layout fields is returned unchanged by normalization', () => {
    const doc = docWith([{ id: 'plain', kind: 'text', name: 'P', text: 'P', x: 20, y: 30, widthPct: 30 }]);
    const out = normalizeMotionDoc(doc).beats[0].layers[0];
    expect(out.x).toBe(20);
    expect(out.y).toBe(30);
  });
});
