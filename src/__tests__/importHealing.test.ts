import { describe, expect, it } from 'vitest';
import { importProjectJson } from '../export/projectJson';

const filmWith = (layers: Array<Record<string, unknown>>) =>
  JSON.stringify({
    title: 'Healing Test',
    beats: [{ id: 'beat-1', role: 'hook', durationSec: 4, layers }],
  });

describe('import healing for AI-authored files', () => {
  it('clamps a 112% bleed background and 6% dots instead of rejecting the film', () => {
    const doc = importProjectJson(
      filmWith([
        { id: 'b1-curve', kind: 'vector', vectorPrimitive: 'path', vectorPathData: 'M 0 50 L 100 50', layerRole: 'background', widthPct: 112, x: 50, y: 50 },
        { id: 'b1-dot', kind: 'vector', vectorPrimitive: 'circle', widthPct: 6, x: 20, y: 20 },
        { id: 'b1-hero', kind: 'text', text: 'Hello.', textRole: 'hero', widthPct: 80 },
      ])
    ).doc;
    const [curve, dot] = doc.beats[0].layers;
    expect(curve.widthPct).toBe(96);
    expect(dot.widthPct).toBe(8);
    expect(doc.beats[0].layers).toHaveLength(3);
  });

  it('clamps beat durations into 1..30', () => {
    const text = JSON.stringify({ title: 'T', beats: [{ id: 'b1', durationSec: 45, layers: [] }] });
    expect(importProjectJson(text).doc.beats[0].durationSec).toBe(30);
  });

  it('still rejects invalid enums with a friendly, path-named error', () => {
    const text = filmWith([{ id: 'x', kind: 'text', entrance: 'teleportIn' }]);
    expect(() => importProjectJson(text)).toThrow(/does not match the M2M project format/);
    expect(() => importProjectJson(text)).toThrow(/entrance/);
  });

  it('rejects non-JSON with a plain-language message', () => {
    expect(() => importProjectJson('here is your film! {')).toThrow(/not valid JSON/);
  });
});
