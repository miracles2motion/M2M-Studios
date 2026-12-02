/**
 * Layout Guard + Safe Zone quality guarantees (owner field reports, v0.07.85 films).
 * Agent layouts must keep text readable: artwork/lines never cover or cross text,
 * labels stay on their cards, Safe Zone fit improves (never worsens) collisions,
 * and design poverty (dark outline piles, stamped-identical titles) is measurable.
 */
import { describe, expect, it } from 'vitest';
import { analyzeDesignRichness, analyzeLayoutOverlaps, repairLayoutOverlaps } from '../ops/layoutGuard';
import { fitDocToSafeZone, measureLayerSafeBox } from '../ops/safeZoneEngine';
import { motionDocSchema, stageLayerSchema, type MotionDoc, type StageLayer } from '../types/motionDoc';

const layer = (partial: Record<string, unknown>): StageLayer => stageLayerSchema.parse(partial);
const text = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) => layer({ id, kind: 'text', name: id, text: id, fontSizeMu: 5, widthPct: 40, x, y, ...extra });

function docWith(layers: StageLayer[], aspectRatio: MotionDoc['format']['aspectRatio'] = '16:9'): MotionDoc {
  return motionDocSchema.parse({
    id: 'guard-doc', title: 'guard', renderMode: '2dMinimal',
    format: { aspectRatio }, typography: {}, background: {}, brandKit: {}, audio: {},
    beats: [{ id: 'b1', role: 'mechanism', durationSec: 5, displayName: 'Beat 1', layers }],
  });
}

function overlapArea(doc: MotionDoc): number {
  let area = 0;
  for (const beat of doc.beats) {
    const boxes = beat.layers.filter((l) => l.layerRole !== 'background').map((l) => measureLayerSafeBox(l, doc.format.aspectRatio));
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      if (beat.layers[i].groupId && beat.layers[i].groupId === beat.layers[j].groupId) continue;
      const ox = Math.min(boxes[i].right, boxes[j].right) - Math.max(boxes[i].left, boxes[j].left);
      const oy = Math.min(boxes[i].bottom, boxes[j].bottom) - Math.max(boxes[i].top, boxes[j].top);
      if (ox > 0 && oy > 0) area += ox * oy;
    }
  }
  return area;
}

describe('layout guard analysis', () => {
  it('flags a dark line crossing text (the "black line over words" defect) and repair moves only the line', () => {
    const doc = docWith([
      text('t1', 50, 30),
      layer({ id: 'ln', kind: 'vector', name: 'ln', vectorPrimitive: 'line', vectorStroke: { kind: 'solid', color: '#14213D' }, vectorStrokeWidth: 3, widthPct: 60, x: 50, y: 31 }),
    ]);
    const found = analyzeLayoutOverlaps(doc);
    expect(found.some((o) => o.otherLayerId === 'ln' && o.textLayerId === 't1')).toBe(true);
    const { doc: repaired, movedLayerIds } = repairLayoutOverlaps(doc);
    expect(movedLayerIds).toContain('ln');
    expect(analyzeLayoutOverlaps(repaired)).toHaveLength(0);
    const before = doc.beats[0].layers.find((l) => l.id === 't1')!;
    const after = repaired.beats[0].layers.find((l) => l.id === 't1')!;
    expect([after.x, after.y]).toEqual([before.x, before.y]);
  });

  it('flags artwork covering text but exempts label-on-card and grouped internals', () => {
    const doc = docWith([
      layer({ id: 'card', kind: 'vector', name: 'card', vectorPrimitive: 'roundedRectangle', vectorFill: { kind: 'solid', color: '#2A9D8F' }, widthPct: 44, x: 30, y: 40, z: 1 }),
      text('label', 30, 40, { z: 5, widthPct: 30 }), // label inside its card, above it
      layer({ id: 'blob', kind: 'vector', name: 'blob', vectorPrimitive: 'circle', vectorFill: { kind: 'solid', color: '#E76F51' }, widthPct: 20, x: 78, y: 40, z: 9 }),
      text('victim', 78, 40, { z: 2, widthPct: 30 }), // artwork painted over this text
    ]);
    const found = analyzeLayoutOverlaps(doc);
    expect(found.some((o) => o.otherLayerId === 'card')).toBe(false);
    expect(found.some((o) => o.kind === 'artwork-covers-text' && o.textLayerId === 'victim')).toBe(true);
  });

  it('flags text-on-text reading collisions', () => {
    const doc = docWith([text('a', 50, 30), text('b', 52, 31)]);
    expect(analyzeLayoutOverlaps(doc).some((o) => o.kind === 'text-overlaps-text')).toBe(true);
  });

  it('does not let one locked overlap block repair of a later movable overlap', () => {
    const doc = docWith([
      text('locked-victim', 25, 30),
      layer({ id: 'locked-art', kind: 'vector', name: 'locked-art', locked: true, vectorPrimitive: 'circle', vectorFill: { kind: 'solid', color: '#E76F51' }, widthPct: 20, x: 25, y: 30, z: 9 }),
      text('free-victim', 75, 70),
      layer({ id: 'free-art', kind: 'vector', name: 'free-art', vectorPrimitive: 'circle', vectorFill: { kind: 'solid', color: '#2A9D8F' }, widthPct: 20, x: 75, y: 70, z: 9 }),
    ]);
    expect(analyzeLayoutOverlaps(doc)).toHaveLength(2);
    const repaired = repairLayoutOverlaps(doc);
    expect(repaired.movedLayerIds).toContain('free-art');
    expect(repaired.movedLayerIds).not.toContain('locked-art');
    expect(repaired.unresolved).toHaveLength(1);
    expect(repaired.unresolved[0].otherLayerId).toBe('locked-art');
  });
});

describe('safe zone fit quality', () => {
  it('never increases collisions and keeps a label glued to its card (rigid group)', () => {
    const doc = docWith([
      layer({ id: 'bg', kind: 'vector', name: 'bg', layerRole: 'background', vectorPrimitive: 'rectangle', vectorFill: { kind: 'solid', color: '#0B1D3A' }, widthPct: 96, x: 50, y: 50 }),
      text('title', 50, 16),
      layer({ id: 'card', kind: 'vector', name: 'card', groupId: 'g1', vectorPrimitive: 'roundedRectangle', vectorFill: { kind: 'solid', color: '#1D3557' }, widthPct: 40, x: 50, y: 47, z: 1 }),
      text('cap', 50, 47, { groupId: 'g1', z: 4, widthPct: 30, fontSizeMu: 3 }),
      layer({ id: 'stray', kind: 'vector', name: 'stray', vectorPrimitive: 'circle', vectorFill: { kind: 'solid', color: '#E9C46A' }, widthPct: 24, x: 52, y: 20, z: 8 }), // sits on the title
    ]);
    const before = overlapArea(doc);
    expect(before).toBeGreaterThan(0);
    const fitted = fitDocToSafeZone(doc, { decollide: true, respectLocks: false }).doc;
    expect(overlapArea(fitted)).toBeLessThanOrEqual(before);
    const b = fitted.beats[0];
    const card = b.layers.find((l) => l.id === 'card')!;
    const cap = b.layers.find((l) => l.id === 'cap')!;
    expect(cap.x - card.x).toBe(0);
    expect(cap.y - card.y).toBe(0);
    const { doc: repaired } = repairLayoutOverlaps(fitted);
    expect(analyzeLayoutOverlaps(repaired)).toHaveLength(0);
  });
});

describe('design richness audit', () => {
  it('flags heavy dark outlines and stamped-identical title layouts', () => {
    const beats = [0, 1, 2, 3, 4].map((i) => ({
      id: `rb${i}`, role: 'mechanism', durationSec: 5, displayName: `R${i}`,
      layers: [
        text(`rt${i}`, 50, 20),
        layer({ id: `rs${i}`, kind: 'vector', name: `rs${i}`, vectorPrimitive: 'rectangle', vectorStroke: { kind: 'solid', color: '#14213D' }, vectorStrokeWidth: 3, vectorFill: { kind: 'solid', color: '#FFFFFF' }, widthPct: 20, x: 30 + i * 5, y: 55 }),
      ],
    }));
    const doc = motionDocSchema.parse({ id: 'rich-doc', title: 'r', renderMode: '2dMinimal', format: { aspectRatio: '16:9' }, typography: {}, background: {}, brandKit: {}, audio: {}, beats });
    const facts = analyzeDesignRichness(doc);
    expect(facts.stats.darkOutlineCount).toBe(5);
    expect(facts.issues.some((i) => /dark outlines/.test(i))).toBe(true);
    expect(facts.issues.some((i) => /identical title placement/.test(i))).toBe(true);
  });
});
