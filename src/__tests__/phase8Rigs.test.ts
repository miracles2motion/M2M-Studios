import { describe, expect, it } from 'vitest';
import { BUILTIN_RIGS, buildRigLayers, evaluateRigJointAngles, rigForwardKinematics, sampleClipDeg, solveTwoBoneIkDeg, validateRigDefinition } from '../ai/rigLibrary';
import { applyStudioEdits } from '../ai/studioEdits';
import { dealBriefMascot, draftCreativeBrief } from '../ai/creativeBrief';
import { scoreLaunchTraits } from '../ai/launchTraits';
import { evaluateBeatMotion } from '../stage/motionEvaluator';
import { aspectRatioValue, motionDocSchema, type MotionDoc } from '../types/motionDoc';

const baseDoc = (): MotionDoc => motionDocSchema.parse({
  title: 'Rig Test',
  format: { aspectRatio: '16:9' },
  beats: [
    { id: 'b1', role: 'hook', durationSec: 4, displayName: 'One', layers: [] },
    { id: 'b2', role: 'cta', durationSec: 4, displayName: 'Two', layers: [] },
  ],
});

const palette = { accent: '#6C4CF1', secondary: '#FF9FB2', ink: '#17141F', paper: '#FFF8EC', stage: '#12262B' };

describe('Phase 8 rig definitions', () => {
  it('ships four families spanning characters and movable objects', () => {
    expect(BUILTIN_RIGS.map((r) => r.id)).toEqual(expect.arrayContaining(['soft-character', 'desk-lamp', 'robot-arm', 'quadruped']));
    expect(BUILTIN_RIGS.find((r) => r.id === 'desk-lamp')?.kind).toBe('object');
    expect(BUILTIN_RIGS.find((r) => r.id === 'quadruped')?.kind).toBe('character');
    for (const rig of BUILTIN_RIGS) {
      expect(rig.poses.length).toBeGreaterThanOrEqual(2);
      expect(rig.clips.length).toBeGreaterThanOrEqual(1);
      expect(() => validateRigDefinition(rig)).not.toThrow();
    }
    // The four Phase 8 families carry fuller pose libraries (Phase 9 prop rigs are leaner).
    for (const rig of BUILTIN_RIGS.slice(0, 4)) expect(rig.poses.length).toBeGreaterThanOrEqual(3);
  });

  it('validateRigDefinition rejects cycles, unknown parents and dangling parts', () => {
    const bad = { id: 'x', name: 'X', joints: [{ id: 'a', parentId: 'b' }, { id: 'b', parentId: 'a' }], parts: [{ id: 'p', jointId: 'a' }] };
    expect(() => validateRigDefinition(bad)).toThrow();
    const dangling = { id: 'x', name: 'X', joints: [{ id: 'a' }], parts: [{ id: 'p', jointId: 'nope' }] };
    expect(() => validateRigDefinition(dangling)).toThrow();
  });
});

describe('Phase 8 pose & clip evaluation', () => {
  const lamp = BUILTIN_RIGS.find((r) => r.id === 'desk-lamp')!;

  it('is deterministic and respects joint limits', () => {
    const a = evaluateRigJointAngles(lamp, { poseId: 'lookDown', jointAngles: { head: 999 } }, 0);
    const b = evaluateRigJointAngles(lamp, { poseId: 'lookDown', jointAngles: { head: 999 } }, 0);
    expect(a).toEqual(b);
    expect(a.head).toBeLessThanOrEqual(120); // head joint maxDeg
    expect(a.armLower).toBe(-40); // pose value passes through
  });

  it('samples looping clips deterministically (wrap = same angle)', () => {
    const at0 = sampleClipDeg(lamp, 'scan', 'head', 0);
    const at36 = sampleClipDeg(lamp, 'scan', 'head', 3.6);
    const at72 = sampleClipDeg(lamp, 'scan', 'head', 7.2);
    expect(at0).toBeCloseTo(-24);
    expect(at36).toBeCloseTo(at0);
    expect(at72).toBeCloseTo(at0);
    const mid = sampleClipDeg(lamp, 'scan', 'head', 0.9);
    expect(mid).toBeGreaterThan(-24);
    expect(mid).toBeLessThan(24);
  });

  it('FK moves children with parents: lamp head travels when the lower arm rotates', () => {
    const rest = rigForwardKinematics(lamp, evaluateRigJointAngles(lamp, { poseId: 'rest' }, 0));
    const down = rigForwardKinematics(lamp, evaluateRigJointAngles(lamp, { poseId: 'lookDown' }, 0));
    expect(rest.shade).toBeDefined();
    const moved = Math.hypot(down.shade.x - rest.shade.x, down.shade.y - rest.shade.y);
    expect(moved).toBeGreaterThan(2);
    expect(down.armLower.y).toBeCloseTo(rest.armLower.y); // the pivot itself does not translate
  });
});

describe('Phase 8 stamping & agent ops', () => {
  it('setRig stamps a jointed 2D group; re-stamp replaces (never duplicates)', () => {
    let doc = applyStudioEdits(baseDoc(), [{ operation: 'setRig', targetIds: ['b1'], options: { rig: { rigId: 'soft-character', poseId: 'idle' } } }]);
    const group = () => doc.beats[0].layers.filter((l) => l.groupId === 'rig:soft-character');
    const count = group().length;
    expect(count).toBeGreaterThanOrEqual(15);
    expect(group().some((l) => l.kind === 'rig_anchor')).toBe(true);
    expect(group().some((l) => l.kind === 'rig_joint')).toBe(true);
    expect(group().some((l) => l.kind === 'rig_part')).toBe(true);
    const armJoint = group().find((l) => l.rigJointId === 'armR' && l.kind === 'rig_joint')!;
    expect(armJoint.parentLayerId).toBeTruthy();

    doc = applyStudioEdits(doc, [{ operation: 'setRig', targetIds: ['b1'], options: { rig: { rigId: 'soft-character', poseId: 'wave', clipId: 'wave-loop' } } }]);
    expect(group().length).toBe(count);
    const anchor = group().find((l) => l.kind === 'rig_anchor')!;
    expect(anchor.rig?.poseId).toBe('wave');
    expect(anchor.rig?.clipId).toBe('wave-loop');
    const wavedArm = group().find((l) => l.rigJointId === 'armR' && l.kind === 'rig_joint')!;
    expect(wavedArm.rotationDeg).toBeLessThan(-90);
    expect(wavedArm.motionKeyframes.length).toBeGreaterThan(4);
  });

  it('the shared motion evaluator animates rig children through parents (Stage/export parity path)', () => {
    const doc = applyStudioEdits(baseDoc(), [{ operation: 'setRig', targetIds: ['b1'], options: { rig: { rigId: 'soft-character', poseId: 'wave', clipId: 'wave-loop' } } }]);
    const layers = doc.beats[0].layers;
    const at0 = evaluateBeatMotion(layers, 0.1);
    const atHalf = evaluateBeatMotion(layers, 0.65);
    const handAt0 = at0.find((l) => l.rigPartId === 'armRPart')!;
    const handAtHalf = atHalf.find((l) => l.rigPartId === 'armRPart')!;
    expect(Math.abs(handAtHalf.rotationDeg - handAt0.rotationDeg)).toBeGreaterThan(3);
    const eyes = at0.find((l) => l.rigPartId === 'eyesPart')!;
    expect(eyes).toBeDefined();
    // Determinism: same time, same pose.
    const again = evaluateBeatMotion(layers, 0.65);
    expect(again.find((l) => l.rigPartId === 'armRPart')!.rotationDeg).toBeCloseTo(handAtHalf.rotationDeg, 6);
  });

  it('3D instances stamp as a single anchor; setRigPose re-poses in place', () => {
    let doc = applyStudioEdits(baseDoc(), [{ operation: 'setRig', targetIds: ['b2'], options: { rig: { rigId: 'desk-lamp', dimension: '3d', poseId: 'rest', inSec: 0.8, outSec: 2.4 } } }]);
    const anchors = doc.beats[1].layers.filter((l) => l.kind === 'rig_anchor');
    expect(anchors).toHaveLength(1);
    expect(anchors[0].rig?.dimension).toBe('3d');
    expect(anchors[0].inSec).toBe(0.8);
    expect(anchors[0].outSec).toBe(2.4);
    doc = applyStudioEdits(doc, [{ operation: 'setRigPose', targetIds: [anchors[0].id], options: { rig: { poseId: 'lookAt', clipId: 'scan' } } }]);
    const after = doc.beats[1].layers.filter((l) => l.kind === 'rig_anchor');
    expect(after).toHaveLength(1);
    expect(after[0].rig?.poseId).toBe('lookAt');
    expect(after[0].rig?.clipId).toBe('scan');
    expect(after[0].inSec).toBe(0.8);
    expect(after[0].outSec).toBe(2.4);
  });

  it('defineRig registers a custom skeleton that setRig can then stamp', () => {
    const custom = {
      id: 'wind-up-key', name: 'Wind-up Key Toy', kind: 'object',
      joints: [
        { id: 'root', restX: 0, restY: 0 },
        { id: 'stem', parentId: 'root', restX: 0, restY: -20 },
        { id: 'key', parentId: 'stem', restX: 0, restY: -22 },
      ],
      parts: [
        { id: 'bodyPart', jointId: 'root', shape2d: 'roundedRectangle', primitive3d: 'box', colorSlot: 'body', sizePct: 60, heightScale: 0.8 },
        { id: 'keyPart', jointId: 'key', shape2d: 'ellipse', primitive3d: 'torus', colorSlot: 'accent', sizePct: 40, heightScale: 0.7 },
      ],
      poses: [{ id: 'idle', name: 'Idle', jointAngles: {} }],
      clips: [{ id: 'wind', name: 'Winding', durationSec: 1.2, loop: true, tracks: [{ jointId: 'key', keys: [{ timeSec: 0, deg: 0, easing: 'linear' }, { timeSec: 1.2, deg: 360, easing: 'linear' }] }] }],
    };
    let doc = applyStudioEdits(baseDoc(), [{ operation: 'defineRig', targetIds: [], options: { rig: custom } }]);
    expect(doc.rigDefinitions?.some((r) => r.id === 'wind-up-key')).toBe(true);
    doc = applyStudioEdits(doc, [{ operation: 'setRig', targetIds: ['b1'], options: { rig: { rigId: 'wind-up-key', clipId: 'wind' } } }]);
    expect(doc.beats[0].layers.some((l) => l.groupId === 'rig:wind-up-key')).toBe(true);
    expect(() => applyStudioEdits(baseDoc(), [{ operation: 'setRig', targetIds: ['b1'], options: { rig: { rigId: 'does-not-exist' } } }])).toThrow();
  });
});

describe('Phase 8 casting rule (owner: no default mascots)', () => {
  it('does NOT deal a mascot for an AI-assistant product film alone', () => {
    expect(dealBriefMascot('Build a launch film for an AI pocket assistant app', palette, 'Wisp')).toBeUndefined();
    expect(dealBriefMascot('Explain how our agent platform works', palette, 'Platform')).toBeUndefined();
  });

  it('deals a mascot only for explicit character requests', () => {
    expect(dealBriefMascot('Give the film a mascot, a small robot guide', palette, 'Robo Launch')?.name).toBeTruthy();
    expect(dealBriefMascot('A character-led story starring a companion fox', palette, 'Fox Tales')).toBeTruthy();
  });

  it('rig-stamped films count toward launch traits like the legacy compound', () => {
    let doc = baseDoc();
    doc = applyStudioEdits(doc, [{ operation: 'setRig', targetIds: ['b1'], options: { rig: { rigId: 'soft-character', poseId: 'idle' } } }]);
    doc = applyStudioEdits(doc, [{ operation: 'setRig', targetIds: ['b2'], options: { rig: { rigId: 'desk-lamp', dimension: '3d' } } }]);
    const traits = scoreLaunchTraits(doc);
    expect(traits.mascotBeats).toBeGreaterThanOrEqual(1);
    expect(draftCreativeBrief).toBeTypeOf('function');
  });
});

describe('Desk lamp silhouette (export 11: the folded blob)', () => {
  const lamp = BUILTIN_RIGS.find((r) => r.id === 'desk-lamp')!;

  it('stamps with stage presence by default, not a 26% thumbnail', () => {
    const layers = buildRigLayers('beat-1', lamp, { dimension: '2d', poseId: 'rest' });
    const anchor = layers.find((layer) => layer.kind === 'rig_anchor');
    expect(anchor?.widthPct).toBe(38);
    const shade = layers.find((layer) => layer.id.endsWith('-p-shadePart'));
    expect(shade?.widthPct).toBeGreaterThanOrEqual(14);
  });

  it('rest pose opens the lazy-Z: the head travels away from the base axis', () => {
    const angles = evaluateRigJointAngles(lamp, { poseId: 'rest' }, 0);
    const fk = rigForwardKinematics(lamp, angles);
    // Base sits at x=0 in rig space; a folded lamp keeps the head near x=0.
    expect(Math.abs(fk.head.x)).toBeGreaterThan(6);
    expect(fk.head.y).toBeLessThan(fk.base.y - 40); // and well above the base
  });

  it('stamps 2D rig offsets in square-pixel units across portrait, square and landscape', () => {
    const character = BUILTIN_RIGS.find((r) => r.id === 'soft-character')!;
    const ratios = ['9:16', '1:1', '16:9'] as const;
    const positions = ratios.map((aspectRatio) => {
      const layers = buildRigLayers('beat-1', character, { dimension: '2d', widthPct: 40, x: 50, y: 50, aspectRatio });
      const root = layers.find((layer) => layer.id.endsWith('-root'))!;
      const eye = layers.find((layer) => layer.id.endsWith('-p-eyesPart'))!;
      return { root, eye, ratio: aspectRatioValue(aspectRatio) };
    });
    for (const { root, eye, ratio } of positions) {
      expect((eye.y - root.y) / ratio).toBeCloseTo((positions[1].eye.y - positions[1].root.y) / positions[1].ratio, 4);
      expect(eye.x - root.x).toBeCloseTo(positions[1].eye.x - positions[1].root.x, 4);
    }
  });

  it('drops cross-family clip references instead of stamping dead clips', () => {
    const layers = buildRigLayers('beat-1', lamp, { dimension: '2d', clipId: 'sway' }); // 'sway' belongs to soft-character
    const anchor = layers.find((layer) => layer.kind === 'rig_anchor');
    expect(anchor?.rig?.clipId).toBeUndefined();
  });

  it('robot arm: opened rest pose and stage presence (same export-11 audit)', () => {
    const arm = BUILTIN_RIGS.find((r) => r.id === 'robot-arm')!;
    const layers = buildRigLayers('beat-1', arm, { dimension: '2d', poseId: 'rest' });
    expect(layers.find((layer) => layer.kind === 'rig_anchor')?.widthPct).toBe(34);
    const fk = rigForwardKinematics(arm, evaluateRigJointAngles(arm, { poseId: 'rest' }, 0));
    const xs = Object.values(fk).map((node) => node.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(15); // not a straight pole
  });

  it('supports data-driven 2-bone IK, springBones, faceRig, squashStretch, and new archetypes', () => {
    const ik = solveTwoBoneIkDeg({ x: 0, y: 0 }, 24, 22, 26, 20, 1);
    expect(Number.isFinite(ik.rootDeg)).toBe(true);
    expect(Number.isFinite(ik.midDeg)).toBe(true);

    const mecha = BUILTIN_RIGS.find((r) => r.id === 'mecha-bot')!;
    const humanoid = BUILTIN_RIGS.find((r) => r.id === 'humanoid-editorial')!;
    expect(mecha).toBeDefined();
    expect(humanoid).toBeDefined();

    const mechaLayers = buildRigLayers('beat-1', mecha, { dimension: '2d' });
    const anchor = mechaLayers.find((l) => l.kind === 'rig_anchor')!;
    expect(anchor.motionModifiers.some((m) => m.id.endsWith('-squash-scale'))).toBe(true);
    const antennaJoint = mechaLayers.find((l) => l.rigJointId === 'antenna')!;
    expect(antennaJoint.motionKeyframes.length).toBeGreaterThan(4); // springBones generated keyframes

    const humanoidLayers = buildRigLayers('beat-1', humanoid, { dimension: '2d', clipId: 'walk' });
    const mouth = humanoidLayers.find((l) => l.rigPartId === 'mouthPart')!;
    expect(mouth.motionModifiers.some((m) => m.id.endsWith('-lipsync'))).toBe(true);
  });
});
