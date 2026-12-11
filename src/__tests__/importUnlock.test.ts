import { describe, expect, it } from 'vitest';
import { motionDocSchema, normalizeMotionDoc, strippedLocksDoc } from '../types/motionDoc';
import { importProjectJson } from '../export/projectJson';
import { createStarterProjectRecord } from '../data/starterProjects';
import { assertDocumentLocks } from '../ai/changeReceipt';

const baseDoc = () => motionDocSchema.parse({
  title: 'Locked import',
  format: { aspectRatio: '16:9' },
  background: { stageMood: 'midnightNavy', family: 'grid', preset: 'swissHairlineGrid' },
  locks: { background: true, 'brandKit.accent': true },
  beats: [{
    id: 'b1', role: 'hook', durationSec: 3, locked: true,
    camera: { locked: true },
    layers: [
      { id: 'bg-plate', kind: 'shape', name: 'Background plate', layerRole: 'background', shapeKind: 'frameBox', locked: true, x: 50, y: 50, widthPct: 90 },
      { id: 'hero', kind: 'text', name: 'Hero', text: 'Hello', locked: true, x: 50, y: 40, widthPct: 60 },
    ],
  }],
});

describe('Import unlock: external/template/agent content opens fully editable', () => {
  it('normalizeMotionDoc strips layer, beat, camera and doc locks (idempotent)', () => {
    const once = normalizeMotionDoc(baseDoc());
    expect(once.locks).toEqual({});
    expect(once.beats[0].locked).toBe(false);
    expect(once.beats[0].camera.locked).toBe(false);
    expect(once.beats[0].layers.every((l) => l.locked === false)).toBe(true);
    expect(normalizeMotionDoc(once)).toEqual(once);
    expect(strippedLocksDoc(baseDoc()).beats[0].layers[0].locked).toBe(false);
  });

  it('importProjectJson of a fully-locked raw MotionDoc yields an editable doc (edit + delete pass lock asserts)', () => {
    const rec = importProjectJson(JSON.stringify(baseDoc()));
    const doc = rec.doc;
    expect(doc.beats[0].layers.every((l) => !l.locked)).toBe(true);
    // Agent edit path: change background + delete a layer must no longer throw.
    const edited = {
      ...doc,
      background: { ...doc.background, stageMood: 'crimsonNoir' as const },
      beats: doc.beats.map((b) => ({ ...b, layers: b.layers.filter((l) => l.id !== 'bg-plate'), backgroundOverride: { enabled: true, stageMood: 'emeraldNocturne' as const, family: doc.background.family, preset: doc.background.preset } })),
    };
    expect(() => assertDocumentLocks(doc, edited)).not.toThrow();
  });

  it('template clones open unlocked even if a starter doc somehow carries locks', () => {
    const rec = createStarterProjectRecord();
    const normalized = normalizeMotionDoc(rec.doc);
    expect(normalized.beats.every((b) => !b.locked && !b.camera.locked)).toBe(true);
    expect(normalized.beats.flatMap((b) => b.layers).every((l) => !l.locked)).toBe(true);
    expect(Object.values(normalized.locks ?? {}).some(Boolean)).toBe(false);
  });
});
