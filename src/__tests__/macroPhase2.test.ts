/**
 * Macro 3D Phase 2 (v0.13.6): shared-contract CustomGlb (proposal Pillar 5).
 *
 * Determinism law (acceptance #6): scrubbing `glbClipProgress` 0 → 1 → 0 and
 * applying `glbNodeOverrides[]` (explode, spin, keyframes, coupling) produces
 * seek-identical poses — the mixer is seeked with absolute time and every
 * overridden node is recomputed from its cached rest transform.
 *
 * Backwards-compatibility law (acceptance #7): a CustomGlb layer without the
 * new controls evaluates exactly the pre-Phase-2 behavior (loop over
 * animations[0], no node writes).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  beatNodeSchema,
  glbNodeOverrideSchema,
  motionDocSchema,
  stageLayerSchema,
} from '../types/motionDoc';
import {
  buildUploadedGlbGroup,
  evaluateUploadedGlbMotion,
  type UploadedGlbLayerControls,
} from '../stage/three/uploadedGlb';
import { applyGlbNodeOverrides } from '../stage/three/glbNodes';
import { resolveCameraRefWorld } from '../stage/three/cameraStops3d';

function makeClip(name: string, duration = 2): THREE.AnimationClip {
  const track = new THREE.VectorKeyframeTrack('.ClipNode.position', [0, duration], [0, 0, 0, 0, duration, 0]);
  return new THREE.AnimationClip(name, duration, [track]);
}

function makeGlbGroup(clips: THREE.AnimationClip[] = [makeClip('Idle')]) {
  const model = new THREE.Group();
  model.name = 'model';
  const nodeA = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), new THREE.MeshStandardMaterial({ roughness: 0.9 }));
  nodeA.name = 'NodeA';
  nodeA.position.set(1, 0, 0);
  const nodeB = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), new THREE.MeshStandardMaterial());
  nodeB.name = 'NodeB';
  nodeB.position.set(-1, 0, 0);
  const clipNode = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), new THREE.MeshStandardMaterial());
  clipNode.name = 'ClipNode';
  model.add(nodeA, nodeB, clipNode);
  model.updateMatrixWorld(true);
  const group = new THREE.Group();
  group.add(model);
  group.userData.animations = clips;
  group.userData.animatedModel = model;
  return { group, model, nodeA, nodeB, clipNode };
}

const explodeCfg = { offset: [2, 0, 0] as [number, number, number], startPct: 0, endPct: 1 };

describe('CustomGlb schema (proposal 5.1 + 5.2)', () => {
  it('bounds clip controls and rejects unknown clip modes', () => {
    const layer = stageLayerSchema.parse({
      id: 'g', kind: 'model3d', assembly3d: 'CustomGlb', glbDataUrl: 'data:model/gltf-binary;base64,AA==',
      glbClipName: 'Walk', glbClipIndex: 1, glbClipProgress: 0.5, glbClipMode: 'pingPong', glbClipSpeed: -2,
    });
    expect(layer.glbClipName).toBe('Walk');
    expect(layer.glbClipSpeed).toBe(-2);
    expect(() => stageLayerSchema.parse({ id: 'g', kind: 'model3d', assembly3d: 'CustomGlb', glbClipSpeed: 4.1 })).toThrow();
    expect(() => stageLayerSchema.parse({ id: 'g', kind: 'model3d', assembly3d: 'CustomGlb', glbClipIndex: 64 })).toThrow();
    expect(() => stageLayerSchema.parse({ id: 'g', kind: 'model3d', assembly3d: 'CustomGlb', glbClipMode: 'bounce' })).toThrow();
    expect(() => stageLayerSchema.parse({ id: 'g', kind: 'model3d', assembly3d: 'CustomGlb', glbClipProgress: 1.2 })).toThrow();
  });

  it('requires explode as a PartExplodeConfig object (not a bare number)', () => {
    expect(() => glbNodeOverrideSchema.parse({ nodeName: 'NodeA', explode: 0.5 })).toThrow();
    const ok = glbNodeOverrideSchema.parse({ nodeName: 'NodeA', explode: explodeCfg });
    expect(ok.explode?.offset).toEqual([2, 0, 0]);
    expect(ok.explode?.startPct).toBe(0);
  });

  it('reuses the Group3D 6-DOF oscillate schema on node overrides', () => {
    const ok = glbNodeOverrideSchema.parse({
      nodeName: 'NodeA',
      oscillate: { ampY: 0.4, ampRotZ: 30, ampScale: 0.2, speed: 2, phaseOffset: 1, waveShape: 'bounce' },
    });
    expect(ok.oscillate?.ampY).toBe(0.4);
    expect(ok.oscillate?.waveShape).toBe('bounce');
    // The retired {amp, speed, phaseDeg} shape no longer parses into fields.
    const legacy = glbNodeOverrideSchema.parse({ nodeName: 'NodeA', oscillate: { amp: 1, phaseDeg: 90 } as never });
    expect((legacy.oscillate as Record<string, unknown>).amp).toBeUndefined();
    expect(legacy.oscillate?.ampY).toBe(0);
  });

  it('caps glbNodeOverrides at 64 entries and validates sibling gear coupling', () => {
    const many = Array.from({ length: 65 }, (_, i) => ({ nodeName: `n${i}` }));
    expect(() => stageLayerSchema.parse({ id: 'g', kind: 'model3d', assembly3d: 'CustomGlb', glbNodeOverrides: many })).toThrow();
    const beat = beatNodeSchema.parse({
      id: 'b',
      layers: [{
        id: 'g', kind: 'model3d', assembly3d: 'CustomGlb',
        glbNodeOverrides: [
          { nodeName: 'NodeA', motionKeyframes: [{ id: 'k', timeSec: 0, channel: 'rotY', value: 0 }] },
          { nodeName: 'NodeB', coupledToPartId: 'NodeA', gearRatio: 2 },
        ],
      }],
    });
    expect(beat.layers[0].glbNodeOverrides).toHaveLength(2);
    expect(() =>
      beatNodeSchema.parse({
        id: 'b',
        layers: [{ id: 'g', kind: 'model3d', assembly3d: 'CustomGlb', glbNodeOverrides: [{ nodeName: 'NodeB', coupledToPartId: 'ghost' }] }],
      }),
    ).toThrow(/couples to missing node override ghost/);
  });

  it('accepts CustomGlb nodeName camera targets (GLB nodes are valid partIds)', () => {
    const beat = beatNodeSchema.parse({
      id: 'b',
      layers: [{ id: 'g', kind: 'model3d', assembly3d: 'CustomGlb', glbDataUrl: 'data:model/gltf-binary;base64,AA==' }],
      camera: { lookAtTarget: { layerId: 'g', partId: 'NodeA' }, focusTarget: { layerId: 'g', partId: 'NodeB' } },
    });
    expect(beat.camera.lookAtTarget?.partId).toBe('NodeA');
    // Group3D membership validation still rejects unknown part ids.
    expect(() =>
      beatNodeSchema.parse({
        id: 'b2',
        layers: [{ id: 'g', kind: 'model3d', assembly3d: 'Group3D', parts3d: [{ id: 'p1' }] }],
        camera: { lookAtTarget: { layerId: 'g', partId: 'ghost' } },
      }),
    ).toThrow(/missing part ghost/);
  });
});

describe('deterministic GLB clip scrubbing (proposal 5.1)', () => {
  it('selects clips by name then index, defaulting to animations[0]', () => {
    const clips = [makeClip('Idle'), makeClip('Walk')];
    const { group } = makeGlbGroup(clips);
    evaluateUploadedGlbMotion(group, 0.5, 0, { glbClipName: 'Walk' });
    expect((group.userData.mixerClip as THREE.AnimationClip).name).toBe('Walk');
    const { group: g2 } = makeGlbGroup(clips);
    evaluateUploadedGlbMotion(g2, 0.5, 0, { glbClipIndex: 1 });
    expect((g2.userData.mixerClip as THREE.AnimationClip).name).toBe('Walk');
    const { group: g3 } = makeGlbGroup(clips);
    evaluateUploadedGlbMotion(g3, 0.5, 0, { glbClipName: 'Nope' });
    expect((g3.userData.mixerClip as THREE.AnimationClip).name).toBe('Idle'); // falls back
    const { group: g4 } = makeGlbGroup(clips);
    evaluateUploadedGlbMotion(g4, 0.5, 0);
    expect((g4.userData.mixerClip as THREE.AnimationClip).name).toBe('Idle'); // legacy default
  });

  it('seeks keyframed progress absolutely (0 → 1 → 0 recouples exactly)', () => {
    const { group, clipNode } = makeGlbGroup();
    const controls: UploadedGlbLayerControls = { glbClipProgress: 1 };
    evaluateUploadedGlbMotion(group, 0, 0, controls);
    expect(group.userData.mixer.time).toBeCloseTo(2, 10);
    const top = clipNode.position.y;
    evaluateUploadedGlbMotion(group, 99, 0, { glbClipProgress: 0 });
    expect(group.userData.mixer.time).toBe(0);
    expect(clipNode.position.y).toBe(0);
    evaluateUploadedGlbMotion(group, 0, 0, { glbClipProgress: 1 });
    expect(clipNode.position.y).toBeCloseTo(top, 10); // seek-identical, history-free
  });

  it('defaults to keyframed when a progress value exists, else loops', () => {
    const { group } = makeGlbGroup();
    evaluateUploadedGlbMotion(group, 1.5, 0, { glbClipProgress: 0.25 });
    expect(group.userData.mixer.time).toBeCloseTo(0.5, 10); // 0.25 × 2s, NOT localTime
    const { group: loop } = makeGlbGroup();
    evaluateUploadedGlbMotion(loop, 2.5, 0, {}); // no progress → legacy loop
    expect(loop.userData.mixer.time).toBeCloseTo(0.5, 10);
    const { group: explicit } = makeGlbGroup();
    evaluateUploadedGlbMotion(explicit, 2.5, 0, { glbClipMode: 'loop', glbClipProgress: 0.9 });
    expect(explicit.userData.mixer.time).toBeCloseTo(0.5, 10); // explicit mode wins
  });

  it('applies glbClipSpeed to time-based modes (loop/pingPong/playOnce)', () => {
    const { group } = makeGlbGroup();
    evaluateUploadedGlbMotion(group, 1, 0, { glbClipMode: 'loop', glbClipSpeed: 2 });
    expect(group.userData.mixer.time).toBe(0); // 1s × 2 = 2s ≡ 0 mod 2
    const { group: rev } = makeGlbGroup();
    evaluateUploadedGlbMotion(rev, 0.5, 0, { glbClipMode: 'loop', glbClipSpeed: -1 });
    expect(rev.userData.mixer.time).toBeCloseTo(1.5, 10); // reverse loop
    const { group: pp } = makeGlbGroup();
    evaluateUploadedGlbMotion(pp, 3, 0, { glbClipMode: 'pingPong' });
    expect(pp.userData.mixer.time).toBeCloseTo(1, 10); // 3s → back down to 1s
    const { group: po } = makeGlbGroup();
    evaluateUploadedGlbMotion(po, 5, 0, { glbClipMode: 'playOnce' });
    expect(po.userData.mixer.time).toBe(2); // clamped at clip end
    const { group: poRev } = makeGlbGroup();
    evaluateUploadedGlbMotion(poRev, 5, 0, { glbClipMode: 'playOnce', glbClipSpeed: -1 });
    expect(poRev.userData.mixer.time).toBe(0); // negative speed holds at start
  });

  it('is history-free: identical inputs give identical mixer state', () => {
    const a = makeGlbGroup();
    const b = makeGlbGroup();
    // Different evaluation histories converge to the same pose.
    evaluateUploadedGlbMotion(a.group, 0.1, 0, { glbClipProgress: 0.7 });
    evaluateUploadedGlbMotion(a.group, 5.4, 0, { glbClipProgress: 0.3 });
    evaluateUploadedGlbMotion(b.group, 5.4, 0, { glbClipProgress: 0.3 });
    expect(a.clipNode.position.y).toBe(b.clipNode.position.y);
    expect(a.group.userData.mixer.time).toBe(b.group.userData.mixer.time);
  });
});

describe('glbNodeOverrides evaluator (proposal 5.2)', () => {
  const controls = (
    explodeProgress: number,
    over: Partial<NonNullable<UploadedGlbLayerControls['glbNodeOverrides']>[number]> = {},
  ): UploadedGlbLayerControls => ({
    explodeProgress,
    glbNodeOverrides: [{ nodeName: 'NodeA', ...over }],
  });

  it('is exactly identity at explodeProgress 0 and full offset at 1 (recouple)', () => {
    const { model, nodeA } = makeGlbGroup();
    applyGlbNodeOverrides(model, controls(0, { explode: explodeCfg }), 0);
    expect(nodeA.position.toArray()).toEqual([1, 0, 0]);
    applyGlbNodeOverrides(model, controls(1, { explode: explodeCfg }), 0);
    expect(nodeA.position.x).toBeCloseTo(3, 10); // rest 1 + offset 2
    expect(nodeA.position.y).toBe(0);
    applyGlbNodeOverrides(model, controls(0, { explode: explodeCfg }), 0);
    expect(nodeA.position.toArray()).toEqual([1, 0, 0]); // exact recouple
    expect(model.scale.toArray()).toEqual([1, 1, 1]); // never rescales the model
  });

  it('is seek-identical across mixed histories (zero cumulative drift)', () => {
    const fresh = makeGlbGroup();
    const seq = [0.3, 1.9, 0, 1.1, 0.7];
    for (const t of seq) applyGlbNodeOverrides(fresh.model, controls(0, { explode: explodeCfg, spinSpeed: 1.5, motionKeyframes: [{ id: 'k', timeSec: 0, channel: 'posY', value: 0, easing: 'linear' }, { id: 'k2', timeSec: 2, channel: 'posY', value: 1, easing: 'linear' }] }), t);
    const walked = makeGlbGroup();
    for (const t of seq) applyGlbNodeOverrides(walked.model, controls(0, { explode: explodeCfg, spinSpeed: 1.5, motionKeyframes: [{ id: 'k', timeSec: 0, channel: 'posY', value: 0, easing: 'linear' }, { id: 'k2', timeSec: 2, channel: 'posY', value: 1, easing: 'linear' }] }), t);
    const direct = makeGlbGroup();
    applyGlbNodeOverrides(direct.model, controls(0, { explode: explodeCfg, spinSpeed: 1.5, motionKeyframes: [{ id: 'k', timeSec: 0, channel: 'posY', value: 0, easing: 'linear' }, { id: 'k2', timeSec: 2, channel: 'posY', value: 1, easing: 'linear' }] }), 0.7);
    expect(walked.nodeA.position.toArray()).toEqual(direct.nodeA.position.toArray());
    expect(walked.nodeA.quaternion.toArray()).toEqual(direct.nodeA.quaternion.toArray());
    expect(fresh.nodeA.position.toArray()).toEqual(walked.nodeA.position.toArray());
  });

  it('interpolates per-node keyframes and applies spin about spinAxis', () => {
    const { model, nodeA } = makeGlbGroup();
    applyGlbNodeOverrides(model, controls(0, {
      motionKeyframes: [
        { id: 'a', timeSec: 0, channel: 'posX', value: 0, easing: 'linear' },
        { id: 'b', timeSec: 1, channel: 'posX', value: 2, easing: 'linear' },
      ],
      spinAxis: 'x',
      spinSpeed: 1,
    }), 0.5);
    expect(nodeA.position.x).toBeCloseTo(2, 10); // rest 1 + kf 1
    expect(nodeA.rotation.x).toBeCloseTo(0.5, 10); // 1 rad/s × 0.5s about x
    expect(nodeA.rotation.y).toBe(0); // spinAxis x leaves y alone
  });

  it('drives child nodes from a parent override keyframes × gearRatio', () => {
    const { model, nodeA, nodeB } = makeGlbGroup();
    const layer: UploadedGlbLayerControls = {
      glbNodeOverrides: [
        {
          nodeName: 'NodeA',
          motionKeyframes: [
            { id: 'a', timeSec: 0, channel: 'rotY', value: 0, easing: 'linear' },
            { id: 'b', timeSec: 2, channel: 'rotY', value: 90, easing: 'linear' },
          ],
        },
        { nodeName: 'NodeB', coupledToPartId: 'NodeA', gearRatio: 2 },
      ],
    };
    applyGlbNodeOverrides(model, layer, 1);
    expect(nodeA.rotation.y).toBeCloseTo(Math.PI / 4, 10); // 45°
    expect(nodeB.rotation.y).toBeCloseTo(Math.PI / 2, 10); // ×2 = 90°
    applyGlbNodeOverrides(model, layer, 0);
    expect(nodeB.rotation.y).toBe(0); // exact recouple at parent zero
  });

  it('applies static/keyframed opacity, visible and PBR overrides', () => {
    const { model, nodeA, nodeB } = makeGlbGroup();
    const matA = nodeA.material as THREE.MeshStandardMaterial;
    const baseOpacity = matA.opacity;
    applyGlbNodeOverrides(model, controls(0, { opacity: 0.5 }), 0);
    expect(matA.opacity).toBeCloseTo(baseOpacity * 0.5, 10);
    expect(matA.transparent).toBe(true);
    applyGlbNodeOverrides(model, controls(0, { visible: false }), 0);
    expect(nodeA.visible).toBe(false);
    // Keyframed opacity wins over the static value.
    applyGlbNodeOverrides(model, controls(0, {
      opacity: 0.5,
      motionKeyframes: [
        { id: 'o0', timeSec: 0, channel: 'opacity', value: 1, easing: 'linear' },
        { id: 'o1', timeSec: 1, channel: 'opacity', value: 0, easing: 'linear' },
      ],
    }), 0.5);
    expect(matA.opacity).toBeCloseTo(baseOpacity * 0.5, 10);
    // Missing node names are silent no-ops; other nodes still apply.
    expect(() => applyGlbNodeOverrides(model, { explodeProgress: 1, glbNodeOverrides: [{ nodeName: 'ghost', explode: explodeCfg }] }, 0)).not.toThrow();
    expect(nodeB.position.toArray()).toEqual([-1, 0, 0]);
    // Physical-material PBR overrides.
    const phys = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshPhysicalMaterial({ roughness: 0.9 }));
    phys.name = 'NodeP';
    model.add(phys);
    applyGlbNodeOverrides(model, { glbNodeOverrides: [{ nodeName: 'NodeP', pbr: { roughness: 0.2, ior: 1.8 } }] }, 0);
    const pmat = phys.material as THREE.MeshPhysicalMaterial;
    expect(pmat.roughness).toBeCloseTo(0.2, 10);
    expect(pmat.ior).toBeCloseTo(1.8, 10);
  });

  it('integrates with evaluateUploadedGlbMotion (mixer seek + overrides together)', () => {
    const { group, model, nodeA } = makeGlbGroup();
    evaluateUploadedGlbMotion(group, 0, 0, { glbClipProgress: 1, explodeProgress: 1, glbNodeOverrides: [{ nodeName: 'NodeA', explode: explodeCfg }] });
    expect(group.userData.mixer.time).toBeCloseTo(2, 10);
    expect(nodeA.position.x).toBeCloseTo(3, 10);
    evaluateUploadedGlbMotion(group, 0, 0, { glbClipProgress: 0, explodeProgress: 0, glbNodeOverrides: [{ nodeName: 'NodeA', explode: explodeCfg }] });
    expect(group.userData.mixer.time).toBe(0);
    expect(nodeA.position.toArray()).toEqual([1, 0, 0]);
    expect(model.scale.toArray()).toEqual([1, 1, 1]);
  });
});

describe('camera targets resolve to GLB nodes', () => {
  it('finds a named GLB node through the renderer layer cache', () => {
    const { group, nodeA } = makeGlbGroup();
    nodeA.position.set(0.5, 0.25, -0.1);
    group.updateMatrixWorld(true);
    const cache = new Map([['g', { group }]]);
    const world = resolveCameraRefWorld(cache, { layerId: 'g', partId: 'NodeA' });
    expect(world).not.toBeNull();
    expect(world![0]).toBeCloseTo(0.5, 6);
    expect(world![1]).toBeCloseTo(0.25, 6);
    expect(world![2]).toBeCloseTo(-0.1, 6);
    expect(resolveCameraRefWorld(cache, { layerId: 'g', partId: 'ghost' })).toBeNull();
    expect(resolveCameraRefWorld(cache, { layerId: 'missing', partId: 'NodeA' })).toBeNull();
  });

  it('keeps a legacy CustomGlb doc parsing with the new fields absent', () => {
    const doc = motionDocSchema.parse({
      title: 'Legacy GLB',
      beats: [{
        id: 'b',
        role: 'hook',
        durationSec: 3,
        layers: [{ id: 'm', kind: 'model3d', assembly3d: 'CustomGlb', glbDataUrl: 'data:model/gltf-binary;base64,AA==' }],
      }],
    });
    const layer = doc.beats[0].layers[0];
    expect(layer.glbClipName).toBeUndefined();
    expect(layer.glbClipMode).toBeUndefined();
    expect(layer.glbNodeOverrides).toBeUndefined();
    expect(layer.explodeProgress).toBeUndefined();
    // Legacy evaluation path: no controls → loop over animations[0], no writes.
    const { group, model } = makeGlbGroup();
    evaluateUploadedGlbMotion(group, 2.5, 0, layer);
    expect(group.userData.mixer.time).toBeCloseTo(0.5, 10);
    expect(model.userData.glbRestCache).toBeUndefined();
  });

  it('builds an empty group for missing data (unchanged legacy guard)', () => {
    expect(buildUploadedGlbGroup(undefined).children).toHaveLength(0);
  });
});
