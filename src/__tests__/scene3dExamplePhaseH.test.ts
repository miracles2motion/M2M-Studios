import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { importProjectJson } from '../export/projectJson';
import { lintMotionDoc } from '../ops/lintMotionDoc';
import { repairMotionDoc } from '../ops/autoRepair';
import { SCENES, buildScene } from '../engine3d/buildScene';

const FILE = path.resolve(__dirname, '../../docs/examples/scene3d-six-scenes.json');
const text = fs.readFileSync(FILE, 'utf8');

describe('scene3d six-scenes example (World engine Phase H)', () => {
  it('uses each of the six shipped scenes exactly once', () => {
    const doc = importProjectJson(text).doc;
    const used = doc.beats.flatMap((b) => b.layers.filter((l) => l.assembly3d === 'Scene3D').map((l) => l.scene));
    expect(used.sort()).toEqual([...SCENES].sort());
  });

  it('imports with a QA score of 100 and needs no auto-repair', () => {
    const doc = importProjectJson(text).doc;
    const qa = lintMotionDoc(doc);
    expect(qa.checks.filter((c) => c.severity === 'error')).toHaveLength(0);
    expect(qa.score).toBe(100);
    expect(repairMotionDoc(doc).notes).toEqual([]);
  });

  it('every scene builds inside the mid-tier budget (triangles and draw calls) with no build error lints', () => {
    const doc = importProjectJson(text).doc;
    for (const layer of doc.beats.flatMap((b) => b.layers).filter((l) => l.assembly3d === 'Scene3D')) {
      const built = buildScene({ scene: layer.scene, params: layer.params });
      expect(built.lints, layer.scene).toHaveLength(0);
      expect(built.budget.tris, layer.scene).toBeLessThanOrEqual(150_000);
      expect(built.budget.drawCalls, layer.scene).toBeLessThanOrEqual(80);
    }
  });
});
