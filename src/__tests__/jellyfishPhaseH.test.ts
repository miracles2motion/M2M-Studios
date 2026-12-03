/**
 * World engine Phase H: the jellyfish example (docs/examples/jellyfish-foliage-bpm.json). A backlit Lathe3D bell
 * with a beat-locked emissive pulse and a film-time float. Tentacles are not in the example: each procedural layer
 * is centred and fit-scaled on its own, so separate tube layers cannot form a ring (engine limit, reported).
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { importProjectJson } from '../export/projectJson';
import { lintMotionDoc } from '../ops/lintMotionDoc';
import { repairMotionDoc } from '../ops/autoRepair';

const FILE = path.resolve(__dirname, '../../docs/examples/jellyfish-foliage-bpm.json');
const text = fs.readFileSync(FILE, 'utf8');

describe('jellyfish example', () => {
  it('imports with a QA score of 100 and needs no auto-repair', () => {
    const rec = importProjectJson(text);
    expect(lintMotionDoc(rec.doc).score).toBe(100);
    expect(repairMotionDoc(rec.doc).notes).toEqual([]);
  });

  it('uses the backlit preset, a Lathe3D bell and a beat-locked emissive pulse', () => {
    const doc = importProjectJson(text).doc;
    const bell = doc.beats[0].layers.find((l) => l.id === 'b1-bell');
    expect(bell?.assembly3d).toBe('Lathe3D');
    expect(bell?.material3d).toBe('foliageSSS');
    expect(bell?.materialGraph?.emissive?.rate).toBe('beat');
    expect(doc.audio.bpm).toBe(120);
  });

  it('floats on the film-time spline and does not spin', () => {
    const doc = importProjectJson(text).doc;
    const bell = doc.beats[0].layers.find((l) => l.id === 'b1-bell');
    expect(bell?.splinePath3dPoints?.length).toBeGreaterThanOrEqual(2);
    expect(bell?.spinSpeed).toBe(0);
  });

  it('documents the tentacle limit in the example text is not needed; the limit is in the guide', () => {
    const guide = fs.readFileSync(path.resolve(__dirname, '../../public/docs/m2m-core-guide.txt'), 'utf8');
    expect(guide).toContain('centred and scaled to fit on its own');
  });
});
