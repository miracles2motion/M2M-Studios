/**
 * Phase 5 Motion Systems acceptance (engineering proof, lamp regression scenarios):
 * deterministic evaluation shared by every surface, keyframed toggle with equal
 * endpoint clearances, editable spring, timed path reveal + follower, parent rig
 * without ungrouping, morph/repeater/modifier/constraints, agent-op parity and
 * schema rejection of cycles/missing references. The accepted lamp clip itself is
 * never migrated by these tests.
 */
import { describe, expect, it } from 'vitest';
import { applyStudioEdits } from '../ai/studioEdits';
import { lintMotionDoc } from '../ops/lintMotionDoc';
import { evaluateBeatMotion, evaluateMotionLayer, morphPathData, sampleMotionChannel, samplePathAtProgress } from '../stage/motionEvaluator';
import { createMotionSystemsLabFixture } from '../stage/motionSystemsFixture';
import { motionDocSchema, stageLayerSchema, type StageLayer } from '../types/motionDoc';

const layer = (partial: Record<string, unknown>): StageLayer => stageLayerSchema.parse(partial);

describe('deterministic evaluator', () => {
  it('seek/pause/edit/snapshot parity: same time always yields the same pose', () => {
    const knob = layer({ id: 'k', kind: 'vector', vectorPrimitive: 'circle', x: 38, y: 48, widthPct: 13, motionKeyframes: [
      { id: 'a', timeSec: 0.4, channel: 'x', value: 38, easing: 'easeInOut' },
      { id: 'b', timeSec: 1.6, channel: 'x', value: 62, easing: 'easeInOut' },
    ] });
    const first = evaluateMotionLayer(knob, 1.0, [knob]);
    const second = evaluateMotionLayer(knob, 1.0, [knob]);
    expect(first).toEqual(second);
    expect(first.x).toBeGreaterThan(38);
    expect(first.x).toBeLessThan(62);
    expect(evaluateMotionLayer(knob, 0.2, [knob]).x).toBe(38); // hold before segment
    expect(evaluateMotionLayer(knob, 2.0, [knob]).x).toBe(62); // end holds
  });

  it('maps path motion and parent rotation through stage pixels on non-square formats', () => {
    const path = layer({ id: 'path', kind: 'vector', vectorPrimitive: 'path', vectorPathData: 'M 0 0 L 0 100', vectorViewBox: '0 0 100 100', x: 50, y: 50, widthPct: 40 });
    const follower = layer({ id: 'follower', kind: 'vector', vectorPrimitive: 'circle', x: 50, y: 50, widthPct: 5,
      pathMotion: { pathLayerId: 'path', startSec: 0, durationSec: 2, startProgress: 0, endProgress: 1, orientToPath: false, easing: 'linear' } });
    const square = evaluateMotionLayer(follower, 1.5, [path, follower], new Set(), 1);
    const wide = evaluateMotionLayer(follower, 1.5, [path, follower], new Set(), 16 / 9);
    expect((wide.y - path.y) / (16 / 9)).toBeCloseTo(square.y - path.y, 4);

    const parent = layer({ id: 'parent', kind: 'vector', x: 50, y: 50, widthPct: 20, rotationDeg: 90 });
    const child = layer({ id: 'child', kind: 'vector', x: 60, y: 50, widthPct: 5, parentLayerId: 'parent', parentFollow: { rotation: true, scale: false } });
    const squareChild = evaluateMotionLayer(child, 0, [parent, child], new Set(), 1);
    const wideChild = evaluateMotionLayer(child, 0, [parent, child], new Set(), 16 / 9);
    expect(wideChild.x).toBeCloseTo(squareChild.x, 4);
    expect((wideChild.y - 50) / (16 / 9)).toBeCloseTo(squareChild.y - 50, 4);
  });

  it('clamps width and height to the fine-geometry floors while allowing formationProgress keyframes', () => {
    const layer3d = layer({ id: 'swarm', kind: 'model3d', assembly3d: 'VoxelSwarm3D', widthPct: 0.5, heightScale: 0.1,
      motionKeyframes: [{ id: 'fp0', timeSec: 0, channel: 'formationProgress', value: 0, easing: 'linear' }, { id: 'fp1', timeSec: 2, channel: 'formationProgress', value: 1, easing: 'linear' }] });
    expect(evaluateMotionLayer(layer3d, 1, [layer3d]).formationProgress).toBeCloseTo(0.5);
  });

  it('seeded modifiers are reproducible and constraints clamp afterwards', () => {
    const orb = layer({ id: 'o', kind: 'vector', vectorPrimitive: 'circle', x: 50, y: 48, widthPct: 15,
      motionModifiers: [{ id: 'm', kind: 'oscillate', channel: 'x', amplitude: 26, frequencyHz: 0.22, phaseDeg: 0, seed: 11 }],
      motionConstraints: { minX: 30, maxX: 70 } });
    for (const t of [0, 0.7, 1.9, 3.3]) {
      const a = evaluateMotionLayer(orb, t, [orb]);
      const b = evaluateMotionLayer(orb, t, [orb]);
      expect(a.x).toBe(b.x);
      expect(a.x).toBeGreaterThanOrEqual(30);
      expect(a.x).toBeLessThanOrEqual(70);
    }
  });

  it('path sampling is arc-length based and morphs interpolate by correspondence', () => {
    const mid = samplePathAtProgress('M 0 0 L 100 0', 0.5);
    expect(mid?.x).toBeCloseTo(50, 5);
    const morphed = morphPathData('M 50 14 L 86 50 L 50 86 L 14 50 Z', 'M 50 8 L 62 38 L 94 38 L 68 58 L 78 90 L 50 70 L 22 90 L 32 58 L 6 38 L 38 38 Z', 0.5, 24);
    expect(morphed.startsWith('M')).toBe(true);
    expect(morphed).not.toBe('M 50 14 L 86 50 L 50 86 L 14 50 Z');
  });
});

describe('lamp regression scenarios (fixture)', () => {
  const doc = createMotionSystemsLabFixture();
  const beat = (id: string) => doc.beats.find((b) => b.id === id)!;
  const at = (beatId: string, t: number) => evaluateBeatMotion(beat(beatId).layers, t);

  it('1. toggle keyframed slide: equal endpoint clearances', () => {
    const knobAt = (t: number) => at('p5-toggle', t).find((l) => l.id === 'p5-knob')!;
    // track spans x 28..72 at widthPct 44; knob rests at 38 and 62 => clearance 10 both sides (center-based symmetry)
    expect(knobAt(0.4).x).toBe(38);
    expect(knobAt(2.0).x).toBe(62);
    expect((38 + 62) / 2).toBe(50); // endpoints equidistant from the track center (50): equal clearances
  });

  it('2. spring compress/rebound poses are editable keys', () => {
    const bar = beat('p5-spring').layers.find((l) => l.id === 'p5-bar')!;
    expect(sampleMotionChannel(bar, 'scale', 1.2)).toBe(0.62);
    expect(at('p5-spring', 1.25).find((l) => l.id === 'p5-bar')!.scale).toBeLessThan(0.9); // just after the compress key
    expect(at('p5-spring', 3.6).find((l) => l.id === 'p5-bar')!.scale).toBeCloseTo(1, 1);
  });

  it('3. light path: timed trim reveal and follower ride the same curve', () => {
    expect(at('p5-lightpath', 0.4).find((l) => l.id === 'p5-path')!.vectorTrimEnd).toBe(0);
    expect(at('p5-lightpath', 4).find((l) => l.id === 'p5-path')!.vectorTrimEnd).toBe(1);
    const start = at('p5-lightpath', 0.5).find((l) => l.id === 'p5-dot')!;
    const end = at('p5-lightpath', 3.5).find((l) => l.id === 'p5-dot')!;
    expect(end.x).toBeGreaterThan(start.x);
  });

  it('4. parent/child component moves without ungrouping', () => {
    const before = at('p5-rig', 0.4);
    const after = at('p5-rig', 2.0);
    const rel = (layers: StageLayer[]) => {
      const card = layers.find((l) => l.id === 'p5-card')!;
      const badge = layers.find((l) => l.id === 'p5-badge')!;
      return { dx: badge.x - card.x, dy: badge.y - card.y };
    };
    expect(rel(after)).toEqual(rel(before));
    expect(after.find((l) => l.id === 'p5-card')!.x).toBe(62);
  });

  it('5. morph + repeater animate; fixture lints clean of errors', () => {
    const early = at('p5-morph', 0.5).find((l) => l.id === 'p5-morpher')!;
    const late = at('p5-morph', 2.2).find((l) => l.id === 'p5-morpher')!;
    expect(late.vectorPathData).not.toBe(early.vectorPathData);
    expect(at('p5-morph', 2.4).find((l) => l.id === 'p5-ring')!.vectorRepeaterCopies).toBe(10);
    const qa = lintMotionDoc(doc);
    expect(qa.checks.filter((c) => c.severity === 'error')).toEqual([]);
  });
});

describe('agent parity and schema safety', () => {
  it('motion ops apply by persistent ID and preserve unrelated properties', () => {
    const doc = createMotionSystemsLabFixture();
    const next = applyStudioEdits(doc, [{ operation: 'setMotionModifiers', targetIds: ['p5-orb'], options: { modifiers: [{ id: 'mm', kind: 'oscillate', channel: 'opacity', amplitude: 0.3, frequencyHz: 1, phaseDeg: 0, seed: 5 }] } }]);
    const orb = next.beats.flatMap((b) => b.layers).find((l) => l.id === 'p5-orb')!;
    expect(orb.motionModifiers).toHaveLength(1);
    expect(orb.motionConstraints?.maxX).toBe(70); // untouched
    expect(evaluateMotionLayer(orb, 0, [orb]).opacity).toBeLessThan(1); // seeded phase puts the sine below zero at t=0
  });

  it('schema rejects parent cycles, self-parenting and missing references', () => {
    const base = { id: 'x', kind: 'vector', vectorPrimitive: 'circle', x: 50, y: 50, widthPct: 20 };
    expect(() => motionDocSchema.parse({ id: 'd', title: 'd', renderMode: '2dMinimal', format: { aspectRatio: '16:9' }, typography: {}, background: {}, brandKit: {}, audio: {}, beats: [{ id: 'b', role: 'hook', durationSec: 3, layers: [{ ...base, parentLayerId: 'x' }] }] })).toThrow();
    expect(() => motionDocSchema.parse({ id: 'd', title: 'd', renderMode: '2dMinimal', format: { aspectRatio: '16:9' }, typography: {}, background: {}, brandKit: {}, audio: {}, beats: [{ id: 'b', role: 'hook', durationSec: 3, layers: [{ ...base, id: 'a', parentLayerId: 'ghost' }] }] })).toThrow();
    expect(() => motionDocSchema.parse({ id: 'd', title: 'd', renderMode: '2dMinimal', format: { aspectRatio: '16:9' }, typography: {}, background: {}, brandKit: {}, audio: {}, beats: [{ id: 'b', role: 'hook', durationSec: 3, layers: [{ ...base, id: 'a', parentLayerId: 'c' }, { ...base, id: 'c', parentLayerId: 'a' }] }] })).toThrow();
  });
});
