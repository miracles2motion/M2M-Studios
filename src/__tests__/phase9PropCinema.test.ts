import { describe, expect, it } from 'vitest';
import { applyStudioEdits } from '../ai/studioEdits';
import { scorePropCinemaTraits } from '../ai/propTraits';
import { BUILTIN_RIGS, PROP_RIG_IDS } from '../ai/rigLibrary';
import { evaluateFocusDistance } from '../stage/cameraEvaluator';
import { evaluateMotionLayer } from '../stage/motionEvaluator';
import { motionDocSchema, stageLayerSchema, type MotionDoc, type StageLayer } from '../types/motionDoc';

/**
 * Phase 9 — Prop Cinema. Note the architecture the codebase enforces:
 * schema-bounded Primitive3D/VoxelSwarm3D assemblies coexist with Phase 8-style
 * articulated object RIGS (one skeleton + bound parts), rendered procedurally
 * in 3D and as flat vectors in 2D. Transform-3D keyframes + rack focus supply choreography.
 */

const baseDoc = (): MotionDoc => motionDocSchema.parse({
  title: 'Prop Cinema',
  format: { aspectRatio: '16:9' },
  renderMode: '3dTactileClay',
  beats: [
    { id: 'b1', role: 'hook', durationSec: 4, displayName: 'Tiles', layers: [] },
    { id: 'b2', role: 'mechanism', durationSec: 4, displayName: 'Phone', layers: [] },
    { id: 'b3', role: 'cta', durationSec: 4, displayName: 'Coins', layers: [] },
  ],
});

const stampPropFilm = (): MotionDoc => {
  let doc = baseDoc();
  doc = applyStudioEdits(doc, [
    { operation: 'setRig', targetIds: ['b1'], options: { rig: { rigId: 'gloss-tile', dimension: '3d', poseId: 'hero' } } },
    { operation: 'setRig', targetIds: ['b2'], options: { rig: { rigId: 'phone-hero', dimension: '3d', poseId: 'showcase' } } },
    { operation: 'setRig', targetIds: ['b3'], options: { rig: { rigId: 'jelly-stack', dimension: '3d', clipId: 'settle' } } },
    { operation: 'setRig', targetIds: ['b3'], options: { rig: { rigId: 'soft-character', dimension: '3d', poseId: 'celebrate' } } },
  ]);
  return doc;
};

describe('Phase 9 hero props are rigs', () => {
  it('ships five glossy prop rigs with glossy material defaults', () => {
    expect(PROP_RIG_IDS).toEqual(['gloss-tile', 'gloss-coin', 'gloss-card', 'phone-hero', 'jelly-stack']);
    for (const id of PROP_RIG_IDS) {
      const rig = BUILTIN_RIGS.find((r) => r.id === id);
      expect(rig?.kind).toBe('object');
      expect(rig?.parts.some((p) => p.primitive3d !== 'none')).toBe(true);
    }
    const doc = applyStudioEdits(baseDoc(), [{ operation: 'setRig', targetIds: ['b1'], options: { rig: { rigId: 'gloss-coin', dimension: '3d' } } }]);
    const anchor = doc.beats[0].layers.find((l) => l.kind === 'rig_anchor')!;
    expect(anchor.material3d).toBe('glossyVinylToy');
  });

  it('accepts the bounded primitive and swarm markers but rejects legacy preset names', () => {
    expect(() => stageLayerSchema.parse({ id: 'legacy-1', kind: 'model3d', assembly3d: 'CoinStack3D', x: 50, y: 50, widthPct: 40 })).toThrow();
    expect(stageLayerSchema.parse({ id: 'owner-glb', kind: 'model3d', assembly3d: 'CustomGlb' }).assembly3d).toBe('CustomGlb');
    expect(stageLayerSchema.parse({ id: 'cube', kind: 'model3d', assembly3d: 'Primitive3D', primitiveShape: 'coin' }).primitiveShape).toBe('coin');
    expect(stageLayerSchema.parse({ id: 'swarm', kind: 'model3d', assembly3d: 'VoxelSwarm3D', particleCount: 300 }).particleCount).toBe(300);
  });

  it('a prop film scores on prop/rig/settle traits; a plain film scores zero', () => {
    const traits = scorePropCinemaTraits(stampPropFilm());
    expect(traits.propBeats).toBe(3);
    expect(traits.rig3dBeats).toBe(1);
    expect(traits.settleBeats).toBe(1);
    expect(traits.score).toBeGreaterThanOrEqual(45);
    expect(scorePropCinemaTraits(baseDoc()).score).toBe(0);
  });
});

describe('Phase 9 transform-3D keyframes', () => {
  it('evaluates rot3dX/rot3dY/zDepth through the shared motion evaluator', () => {
    const layer = {
      id: 'phone-anchor', kind: 'rig_anchor', name: 'Phone', x: 50, y: 50, z: 0, widthPct: 40,
      motionKeyframes: [
        { id: 'k1', timeSec: 0, channel: 'rot3dY', value: -40, easing: 'easeInOut' },
        { id: 'k2', timeSec: 2, channel: 'rot3dY', value: 40, easing: 'easeInOut' },
        { id: 'k3', timeSec: 0, channel: 'zDepth', value: -120, easing: 'linear' },
        { id: 'k4', timeSec: 2, channel: 'zDepth', value: 60, easing: 'linear' },
      ],
    } as unknown as StageLayer;
    const parsed = motionDocSchema.parse({ title: 'T', beats: [{ id: 'b1', role: 'hook', durationSec: 4, layers: [layer] }] }).beats[0].layers[0];
    const at0 = evaluateMotionLayer(parsed, 0, [parsed]);
    const atMid = evaluateMotionLayer(parsed, 1, [parsed]);
    const atEnd = evaluateMotionLayer(parsed, 3, [parsed]);
    expect(at0.rot3dY).toBeCloseTo(-40);
    expect(atMid.rot3dY).toBeGreaterThan(-40);
    expect(atMid.rot3dY).toBeLessThan(40);
    expect(atEnd.rot3dY).toBeCloseTo(40);
    expect(atMid.z).toBeCloseTo(-30, 0);
    expect(evaluateMotionLayer(parsed, 1, [parsed]).rot3dY).toBeCloseTo(atMid.rot3dY, 9);
  });

  it('setMotionKeyframes accepts 3D channels on a rig anchor via the agent op', () => {
    let doc = applyStudioEdits(baseDoc(), [{ operation: 'setRig', targetIds: ['b2'], options: { rig: { rigId: 'phone-hero', dimension: '3d' } } }]);
    const anchorId = doc.beats[1].layers.find((l) => l.kind === 'rig_anchor')!.id;
    doc = applyStudioEdits(doc, [{ operation: 'setMotionKeyframes', targetIds: [anchorId], options: { keyframes: [{ id: 'turn-a', timeSec: 0, channel: 'rot3dY', value: -30, easing: 'easeInOut' }, { id: 'turn-b', timeSec: 2, channel: 'rot3dY', value: 30, easing: 'easeInOut' }] } }]);
    expect(doc.beats[1].layers.find((l) => l.id === anchorId)!.motionKeyframes).toHaveLength(2);
    expect(scorePropCinemaTraits(doc).motion3dBeats).toBe(1);
  });
});

describe('Phase 9 rack focus (Camera 2.1)', () => {
  it('travels focus between anchor depths and falls back without anchors', () => {
    let doc = stampPropFilm();
    const nearId = doc.beats[0].layers.find((l) => l.kind === 'rig_anchor')!.id;
    doc = applyStudioEdits(doc, [
      { operation: 'patchLayer', targetIds: [nearId], options: { patch: { z: -160 } } },
      { operation: 'patchBeat', targetIds: ['b1'], options: { patch: { camera: { focusAnchorA: nearId, focusAnchorB: nearId, focusRackSec: 2, dof: 0.8, aperture: 2 } } } },
    ]);
    // Single-anchor travel is degenerate; use two props at different depths.
    let doc2 = baseDoc();
    doc2 = applyStudioEdits(doc2, [
      { operation: 'setRig', targetIds: ['b1'], options: { rig: { rigId: 'gloss-coin', dimension: '3d', x: 32 } } },
      { operation: 'setRig', targetIds: ['b1'], options: { rig: { rigId: 'gloss-tile', dimension: '3d', x: 68 } } },
    ]);
    const [coin, tile] = doc2.beats[0].layers.filter((l) => l.kind === 'rig_anchor');
    doc2 = applyStudioEdits(doc2, [
      { operation: 'patchLayer', targetIds: [coin.id], options: { patch: { z: -160 } } },
      { operation: 'patchLayer', targetIds: [tile.id], options: { patch: { z: 160 } } },
      { operation: 'patchBeat', targetIds: ['b1'], options: { patch: { camera: { focusAnchorA: coin.id, focusAnchorB: tile.id, focusRackSec: 2, dof: 0.8, aperture: 2 } } } },
    ]);
    const beat = doc2.beats[0];
    expect(evaluateFocusDistance(beat, 0)).toBeCloseTo((-160 + 240) / 480, 2);
    expect(evaluateFocusDistance(beat, 2.5)).toBeCloseTo((160 + 240) / 480, 2);
    expect(scorePropCinemaTraits(doc2).rackFocusBeats).toBe(1);
    const plain = baseDoc().beats[0];
    expect(evaluateFocusDistance(plain, 1)).toBe(plain.camera.focusDistance);
    expect(doc.beats[0].layers.length).toBeGreaterThan(0);
  });
});
