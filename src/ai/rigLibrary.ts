import { aspectRatioValue, rigDefinitionSchema, stageLayerSchema, type AspectRatio, type MotionDoc, type RigDefinition, type StageLayer } from '../types/motionDoc';
import { applyMotionEasing } from '../stage/motionEvaluator';

/**
 * Phase 8 — Rigged Characters & Objects. A rig is DATA: joints (skeleton),
 * parts bound to joints, named poses, animation clips. The same definition is
 * incarnated as grouped 2D vector layers (parent-rig FK through the existing
 * motion evaluator) or as one anchor layer the Three.js stages expand into a
 * procedural hierarchy. The Phase 7 hardcoded blob is now one rig family
 * among many; agents/users can author new skeletons via defineRig.
 *
 * Coordinate convention: rig space is 100 units wide, centred on (0,0),
 * y pointing DOWN (stage convention). Joint rotations are degrees, positive
 * clockwise on screen. FK is computed with pose angles baked into base layer
 * transforms; clips ride as absolute rotationDeg keyframes, so the shared
 * parent-rig evaluator animates children correctly in Stage and export.
 */

export interface RigBuildOptions {
  name?: string;
  x?: number;
  y?: number;
  widthPct?: number;
  aspectRatio?: AspectRatio;
  dimension?: '2d' | '3d';
  poseId?: string;
  clipId?: string;
  material3d?: 'pixarSoftClay' | 'glossyVinylToy' | 'brushedMetal' | 'frostedGlass' | 'mattePaperCraft';
  jointAngles?: Record<string, number>;
  /** v0.12.12 Part 2.5: per-anchor analytic 2-bone IK targets (spec §5d). */
  ikTargets?: NonNullable<StageLayer['rig']>['ikTargets'];
  jointAngles3d?: NonNullable<StageLayer['rig']>['jointAngles3d'];
  body?: string;
  belly?: string;
  accent?: string;
  ink?: string;
  squashStretch?: { enabled: boolean; intensity?: number; freqHz?: number };
  delaySec?: number;
  inSec?: number;
  outSec?: number;
  z?: number;
}

const EYE_PATH = 'M 22 50 a 8 10 0 1 0 16 0 a 8 10 0 1 0 -16 0 M 62 50 a 8 10 0 1 0 16 0 a 8 10 0 1 0 -16 0';
const EYE_SHINE_PATH = 'M 24.5 42 a 3 3.6 0 1 0 6 0 a 3 3.6 0 1 0 -6 0 M 64.5 42 a 3 3.6 0 1 0 6 0 a 3 3.6 0 1 0 -6 0';
const BLUSH_PATH = 'M 6 50 a 11 7 0 1 0 22 0 a 11 7 0 1 0 -22 0 M 72 50 a 11 7 0 1 0 22 0 a 11 7 0 1 0 -22 0';
const SMILE_PATH = 'M 32 36 Q 50 64 68 36';
const GRIPPER_PATH = 'M 30 6 h 14 v 34 h -14 Z M 56 6 h 14 v 34 h -14 Z M 22 40 h 56 v 12 H 22 Z';

function softCharacter(): RigDefinition {
  return rigDefinitionSchema.parse({
    id: 'soft-character', name: 'Soft Character', kind: 'character',
    joints: [
      { id: 'root', restX: 0, restY: 0 },
      { id: 'body', parentId: 'root', restX: 0, restY: 2 },
      { id: 'head', parentId: 'body', restX: 0, restY: -30 },
      { id: 'armL', parentId: 'body', restX: -30, restY: -8, minDeg: -170, maxDeg: 170 },
      { id: 'armR', parentId: 'body', restX: 30, restY: -8, minDeg: -170, maxDeg: 170 },
      { id: 'footL', parentId: 'body', restX: -14, restY: 40 },
      { id: 'footR', parentId: 'body', restX: 14, restY: 40 },
      { id: 'propHand', parentId: 'armR', restX: 0, restY: 36 },
    ],
    parts: [
      { id: 'shadow', jointId: 'root', shape2d: 'ellipse', primitive3d: 'none', colorSlot: 'ink', offsetY: 54, sizePct: 92, heightScale: 0.4 },
      { id: 'bodyPart', jointId: 'body', shape2d: 'blob', primitive3d: 'sphere', colorSlot: 'body', sizePct: 96, heightScale: 1.04 },
      { id: 'bellyPart', jointId: 'body', shape2d: 'ellipse', primitive3d: 'sphere', colorSlot: 'belly', offsetY: 18, sizePct: 56, heightScale: 0.78 },
      { id: 'armLPart', jointId: 'armL', shape2d: 'ellipse', primitive3d: 'capsule', colorSlot: 'body', offsetY: 15, sizePct: 21, heightScale: 1.7 },
      { id: 'armRPart', jointId: 'armR', shape2d: 'ellipse', primitive3d: 'capsule', colorSlot: 'body', offsetY: 15, sizePct: 21, heightScale: 1.7 },
      { id: 'footLPart', jointId: 'footL', shape2d: 'ellipse', primitive3d: 'sphere', colorSlot: 'body', sizePct: 25, heightScale: 0.5 },
      { id: 'footRPart', jointId: 'footR', shape2d: 'ellipse', primitive3d: 'sphere', colorSlot: 'body', sizePct: 25, heightScale: 0.5 },
      { id: 'blushPart', jointId: 'head', shape2d: 'path', pathData2d: BLUSH_PATH, primitive3d: 'none', colorSlot: 'accent', offsetY: 8, sizePct: 64, heightScale: 0.42 },
      { id: 'eyesPart', jointId: 'head', shape2d: 'path', pathData2d: EYE_PATH, primitive3d: 'sphere', colorSlot: 'ink', offsetY: -2, sizePct: 42, heightScale: 0.42 },
      { id: 'shinePart', jointId: 'head', shape2d: 'path', pathData2d: EYE_SHINE_PATH, primitive3d: 'none', colorSlot: 'paper', offsetY: -4, sizePct: 42, heightScale: 0.42 },
      { id: 'mouthPart', jointId: 'head', shape2d: 'path', pathData2d: SMILE_PATH, primitive3d: 'none', colorSlot: 'ink', offsetY: 12, sizePct: 28, heightScale: 0.6 },
    ],
    poses: [
      { id: 'idle', name: 'Idle', jointAngles: {} },
      { id: 'wave', name: 'Wave', jointAngles: { armR: -125, armL: 15 } },
      { id: 'celebrate', name: 'Celebrate', jointAngles: { armL: -115, armR: 115 } },
      { id: 'point', name: 'Point', jointAngles: { armR: -82, armL: 15 } },
      { id: 'hold', name: 'Hold', jointAngles: { armL: -48, armR: 48 } },
      { id: 'lookUp', name: 'Look up', jointAngles: { head: -9 } },
    ],
    clips: [
      { id: 'sway', name: 'Gentle sway', durationSec: 3.2, loop: true, tracks: [
        { jointId: 'body', keys: [{ timeSec: 0, deg: -3, easing: 'easeInOut' }, { timeSec: 1.6, deg: 3, easing: 'easeInOut' }, { timeSec: 3.2, deg: -3, easing: 'easeInOut' }] },
        { jointId: 'head', keys: [{ timeSec: 0, deg: 2, easing: 'easeInOut' }, { timeSec: 1.6, deg: -2, easing: 'easeInOut' }, { timeSec: 3.2, deg: 2, easing: 'easeInOut' }] },
      ] },
      { id: 'wave-loop', name: 'Waving', durationSec: 1.1, loop: true, tracks: [
        { jointId: 'armR', keys: [{ timeSec: 0, deg: -125, easing: 'easeInOut' }, { timeSec: 0.55, deg: -100, easing: 'easeInOut' }, { timeSec: 1.1, deg: -125, easing: 'easeInOut' }] },
      ] },
      { id: 'nod', name: 'Nod', durationSec: 1.4, loop: false, tracks: [
        { jointId: 'head', keys: [{ timeSec: 0, deg: 0, easing: 'easeInOut' }, { timeSec: 0.4, deg: 11, easing: 'easeInOut' }, { timeSec: 0.8, deg: 0, easing: 'easeInOut' }, { timeSec: 1.1, deg: 7, easing: 'easeInOut' }, { timeSec: 1.4, deg: 0, easing: 'easeInOut' }] },
      ] },
    ],
  });
}

function deskLamp(): RigDefinition {
  return rigDefinitionSchema.parse({
    id: 'desk-lamp', name: 'Desk Lamp', kind: 'object', defaultWidthPct: 38,
    body: '#D8DCE4', belly: '#F4F6FA', accent: '#F5C86B', ink: '#2A2E37',
    joints: [
      { id: 'root', restX: 0, restY: 0 },
      { id: 'base', parentId: 'root', restX: 0, restY: 40 },
      { id: 'armLower', parentId: 'base', restX: 0, restY: -4, minDeg: -80, maxDeg: 80 },
      { id: 'elbow', parentId: 'armLower', restX: 0, restY: -36 },
      { id: 'armUpper', parentId: 'elbow', restX: 0, restY: 0, minDeg: -120, maxDeg: 120 },
      { id: 'head', parentId: 'armUpper', restX: 0, restY: -34, minDeg: -120, maxDeg: 120 },
      { id: 'shade', parentId: 'head', restX: 0, restY: 4 },
    ],
    parts: [
      { id: 'shadow', jointId: 'root', shape2d: 'ellipse', primitive3d: 'none', colorSlot: 'ink', offsetY: 52, sizePct: 80, heightScale: 0.4 },
      { id: 'basePart', jointId: 'base', shape2d: 'roundedRectangle', primitive3d: 'cylinder', colorSlot: 'body', sizePct: 46, heightScale: 0.5 },
      { id: 'lowerArmPart', jointId: 'armLower', shape2d: 'capsule', primitive3d: 'capsule', colorSlot: 'body', offsetY: -17, sizePct: 13, heightScale: 1.7 },
      { id: 'elbowPart', jointId: 'elbow', shape2d: 'circle', primitive3d: 'sphere', colorSlot: 'accent', sizePct: 16, heightScale: 1 },
      { id: 'upperArmPart', jointId: 'armUpper', shape2d: 'capsule', primitive3d: 'capsule', colorSlot: 'body', offsetY: -16, sizePct: 12, heightScale: 1.6 },
      { id: 'shadePart', jointId: 'shade', shape2d: 'triangle', primitive3d: 'cone', colorSlot: 'accent', offsetY: 6, sizePct: 44, heightScale: 0.95 },
      { id: 'bulbPart', jointId: 'shade', shape2d: 'ellipse', primitive3d: 'sphere', colorSlot: 'paper', offsetY: 15, sizePct: 30, heightScale: 0.6 },
    ],
    poses: [
      // Silhouette first (export 11): the folded near-vertical rest pose read
      // as an abstract blob. Rest is now the classic lazy-Z: lower arm leans,
      // upper arm folds back, shade tips down-forward — unmistakably a lamp.
      { id: 'rest', name: 'Rest', jointAngles: { armLower: -30, armUpper: 46, head: -36 } },
      { id: 'lookDown', name: 'Look down', jointAngles: { armLower: -40, armUpper: 64, head: -48 } },
      { id: 'lookAt', name: 'Look at viewer', jointAngles: { armLower: -24, armUpper: 38, head: -58 } },
      { id: 'lookUp', name: 'Look up', jointAngles: { armLower: 10, armUpper: 10, head: 18 } },
      { id: 'stretch', name: 'Stretch tall', jointAngles: { armLower: -6, armUpper: 8, head: -6 } },
    ],
    clips: [
      { id: 'scan', name: 'Scanning look', durationSec: 3.6, loop: true, tracks: [
        { jointId: 'head', keys: [{ timeSec: 0, deg: -24, easing: 'easeInOut' }, { timeSec: 1.8, deg: 24, easing: 'easeInOut' }, { timeSec: 3.6, deg: -24, easing: 'easeInOut' }] },
      ] },
      { id: 'curious-tilt', name: 'Curious tilt', durationSec: 2, loop: false, tracks: [
        { jointId: 'head', keys: [{ timeSec: 0, deg: 0, easing: 'easeInOut' }, { timeSec: 0.6, deg: 18, easing: 'springGentle' }, { timeSec: 1.4, deg: 14, easing: 'easeInOut' }, { timeSec: 2, deg: 0, easing: 'easeInOut' }] },
      ] },
    ],
  });
}

function robotArm(): RigDefinition {
  return rigDefinitionSchema.parse({
    id: 'robot-arm', name: 'Robot Arm', kind: 'object', defaultWidthPct: 34,
    body: '#B9C4D6', belly: '#EDF1F8', accent: '#FF8A5C', ink: '#232833',
    joints: [
      { id: 'root', restX: 0, restY: 0 },
      { id: 'base', parentId: 'root', restX: 0, restY: 40, minDeg: -90, maxDeg: 90 },
      { id: 'shoulder', parentId: 'base', restX: 0, restY: -6, minDeg: -110, maxDeg: 110 },
      { id: 'elbow', parentId: 'shoulder', restX: 0, restY: -32, minDeg: -130, maxDeg: 130 },
      { id: 'wrist', parentId: 'elbow', restX: 0, restY: -28, minDeg: -150, maxDeg: 150 },
      { id: 'gripper', parentId: 'wrist', restX: 0, restY: -10 },
    ],
    parts: [
      { id: 'shadow', jointId: 'root', shape2d: 'ellipse', primitive3d: 'none', colorSlot: 'ink', offsetY: 52, sizePct: 76, heightScale: 0.4 },
      { id: 'basePart', jointId: 'base', shape2d: 'roundedRectangle', primitive3d: 'cylinder', colorSlot: 'body', sizePct: 42, heightScale: 0.55 },
      { id: 'shoulderPart', jointId: 'shoulder', shape2d: 'circle', primitive3d: 'sphere', colorSlot: 'accent', sizePct: 19, heightScale: 1 },
      { id: 'upperArmPart', jointId: 'shoulder', shape2d: 'capsule', primitive3d: 'capsule', colorSlot: 'body', offsetY: -15, sizePct: 15, heightScale: 1.35 },
      { id: 'elbowPart', jointId: 'elbow', shape2d: 'circle', primitive3d: 'sphere', colorSlot: 'accent', sizePct: 16, heightScale: 1 },
      { id: 'forearmPart', jointId: 'elbow', shape2d: 'capsule', primitive3d: 'capsule', colorSlot: 'body', offsetY: -13, sizePct: 13, heightScale: 1.2 },
      { id: 'gripperPart', jointId: 'gripper', shape2d: 'path', pathData2d: GRIPPER_PATH, primitive3d: 'box', colorSlot: 'ink', offsetY: -4, sizePct: 24, heightScale: 0.9 },
    ],
    poses: [
      // Opened rest (export 11 audit): the near-straight pole read as a stick.
      { id: 'rest', name: 'Rest', jointAngles: { shoulder: -34, elbow: 52, wrist: -24 } },
      { id: 'reach', name: 'Reach out', jointAngles: { shoulder: -38, elbow: 42, wrist: -32 } },
      { id: 'pick', name: 'Pick down', jointAngles: { shoulder: -16, elbow: 58, wrist: -52 } },
      { id: 'present', name: 'Present up', jointAngles: { shoulder: -52, elbow: 18, wrist: -10 } },
    ],
    clips: [
      { id: 'scan', name: 'Base scan', durationSec: 4, loop: true, tracks: [
        { jointId: 'base', keys: [{ timeSec: 0, deg: -18, easing: 'easeInOut' }, { timeSec: 2, deg: 18, easing: 'easeInOut' }, { timeSec: 4, deg: -18, easing: 'easeInOut' }] },
      ] },
    ],
  });
}

function quadruped(): RigDefinition {
  return rigDefinitionSchema.parse({
    id: 'quadruped', name: 'Quadruped Pal', kind: 'character',
    body: '#F2B880', belly: '#FFF1DE', accent: '#7A4A2B', ink: '#33241A',
    joints: [
      { id: 'root', restX: 0, restY: 0 },
      { id: 'body', parentId: 'root', restX: 0, restY: 0 },
      { id: 'neck', parentId: 'body', restX: 34, restY: -10, minDeg: -60, maxDeg: 60 },
      { id: 'head', parentId: 'neck', restX: 10, restY: -6, minDeg: -60, maxDeg: 60 },
      { id: 'tail', parentId: 'body', restX: -40, restY: -8, minDeg: -80, maxDeg: 80 },
      { id: 'legFL', parentId: 'body', restX: 24, restY: 14, minDeg: -70, maxDeg: 70 },
      { id: 'legFLow', parentId: 'legFL', restX: 0, restY: 17 },
      { id: 'legFR', parentId: 'body', restX: 33, restY: 14, minDeg: -70, maxDeg: 70 },
      { id: 'legFRLow', parentId: 'legFR', restX: 0, restY: 17 },
      { id: 'legBL', parentId: 'body', restX: -24, restY: 14, minDeg: -70, maxDeg: 70 },
      { id: 'legBLLow', parentId: 'legBL', restX: 0, restY: 17 },
      { id: 'legBR', parentId: 'body', restX: -33, restY: 14, minDeg: -70, maxDeg: 70 },
      { id: 'legBRLow', parentId: 'legBR', restX: 0, restY: 17 },
    ],
    parts: [
      { id: 'shadow', jointId: 'root', shape2d: 'ellipse', primitive3d: 'none', colorSlot: 'ink', offsetY: 46, sizePct: 96, heightScale: 0.4 },
      { id: 'bodyPart', jointId: 'body', shape2d: 'ellipse', primitive3d: 'sphere', colorSlot: 'body', sizePct: 88, heightScale: 0.6 },
      { id: 'headPart', jointId: 'head', shape2d: 'circle', primitive3d: 'sphere', colorSlot: 'body', sizePct: 34, heightScale: 0.95 },
      { id: 'snoutPart', jointId: 'head', shape2d: 'ellipse', primitive3d: 'sphere', colorSlot: 'belly', offsetX: 12, offsetY: 5, sizePct: 20, heightScale: 0.6 },
      { id: 'eyePart', jointId: 'head', shape2d: 'circle', primitive3d: 'sphere', colorSlot: 'ink', offsetX: 7, offsetY: -4, sizePct: 8, heightScale: 1 },
      { id: 'tailPart', jointId: 'tail', shape2d: 'capsule', primitive3d: 'capsule', colorSlot: 'body', offsetX: -10, offsetY: -4, sizePct: 12, heightScale: 1.6, restRotDeg: -50 },
      { id: 'legFLPart', jointId: 'legFL', shape2d: 'capsule', primitive3d: 'capsule', colorSlot: 'body', offsetY: 9, sizePct: 12, heightScale: 1.5 },
      { id: 'legFLowPart', jointId: 'legFLow', shape2d: 'capsule', primitive3d: 'capsule', colorSlot: 'body', offsetY: 8, sizePct: 10, heightScale: 1.4 },
      { id: 'legFRPart', jointId: 'legFR', shape2d: 'capsule', primitive3d: 'capsule', colorSlot: 'belly', offsetY: 9, sizePct: 12, heightScale: 1.5 },
      { id: 'legFRLowPart', jointId: 'legFRLow', shape2d: 'capsule', primitive3d: 'capsule', colorSlot: 'belly', offsetY: 8, sizePct: 10, heightScale: 1.4 },
      { id: 'legBLPart', jointId: 'legBL', shape2d: 'capsule', primitive3d: 'capsule', colorSlot: 'body', offsetY: 9, sizePct: 12, heightScale: 1.5 },
      { id: 'legBLLowPart', jointId: 'legBLLow', shape2d: 'capsule', primitive3d: 'capsule', colorSlot: 'body', offsetY: 8, sizePct: 10, heightScale: 1.4 },
      { id: 'legBRPart', jointId: 'legBR', shape2d: 'capsule', primitive3d: 'capsule', colorSlot: 'belly', offsetY: 9, sizePct: 12, heightScale: 1.5 },
      { id: 'legBRLowPart', jointId: 'legBRLow', shape2d: 'capsule', primitive3d: 'capsule', colorSlot: 'belly', offsetY: 8, sizePct: 10, heightScale: 1.4 },
    ],
    poses: [
      { id: 'stand', name: 'Stand', jointAngles: {} },
      { id: 'alert', name: 'Alert', jointAngles: { neck: -12, head: -8, tail: 24 } },
      { id: 'sit', name: 'Sit', jointAngles: { body: -7, legBL: 62, legBR: 62, legBLLow: -30, legBRLow: -30, head: -6 } },
      { id: 'bow', name: 'Play bow', jointAngles: { legFL: 34, legFR: 34, neck: 16, tail: 30 } },
    ],
    clips: [
      { id: 'trot', name: 'Trot', durationSec: 0.9, loop: true, tracks: [
        { jointId: 'legFL', keys: [{ timeSec: 0, deg: 20, easing: 'easeInOut' }, { timeSec: 0.45, deg: -20, easing: 'easeInOut' }, { timeSec: 0.9, deg: 20, easing: 'easeInOut' }] },
        { jointId: 'legBR', keys: [{ timeSec: 0, deg: 20, easing: 'easeInOut' }, { timeSec: 0.45, deg: -20, easing: 'easeInOut' }, { timeSec: 0.9, deg: 20, easing: 'easeInOut' }] },
        { jointId: 'legFR', keys: [{ timeSec: 0, deg: -20, easing: 'easeInOut' }, { timeSec: 0.45, deg: 20, easing: 'easeInOut' }, { timeSec: 0.9, deg: -20, easing: 'easeInOut' }] },
        { jointId: 'legBL', keys: [{ timeSec: 0, deg: -20, easing: 'easeInOut' }, { timeSec: 0.45, deg: 20, easing: 'easeInOut' }, { timeSec: 0.9, deg: -20, easing: 'easeInOut' }] },
      ] },
      { id: 'tail-wag', name: 'Tail wag', durationSec: 0.7, loop: true, tracks: [
        { jointId: 'tail', keys: [{ timeSec: 0, deg: -26, easing: 'easeInOut' }, { timeSec: 0.35, deg: 26, easing: 'easeInOut' }, { timeSec: 0.7, deg: -26, easing: 'easeInOut' }] },
      ] },
    ],
  });
}

/**
 * Phase 9 (Prop Cinema): glossy hero props are RIGS TOO — single-skeleton
 * object rigs (root joint + bound parts). They remain a distinct, articulated
 * option alongside the bounded Primitive3D and VoxelSwarm3D assemblies. Unrigged
 * in spirit (one root joint), posable via transform-3D keyframes on the anchor,
 * glossy via the studio material system. PROP_RIG_IDS is the trait-scoring set.
 */
export const PROP_RIG_IDS = ['gloss-tile', 'gloss-coin', 'gloss-card', 'phone-hero', 'jelly-stack'];

function glossTile(): RigDefinition {
  return rigDefinitionSchema.parse({
    id: 'gloss-tile', name: 'Gloss Tile', kind: 'object',
    body: '#6C4CF1', belly: '#8F7BF5', accent: '#FFD166', ink: '#241B4D',
    joints: [{ id: 'root', restX: 0, restY: 0 }, { id: 'face', parentId: 'root', restX: 0, restY: 0 }],
    parts: [
      { id: 'shadow', jointId: 'root', shape2d: 'ellipse', primitive3d: 'none', colorSlot: 'ink', offsetY: 52, sizePct: 90, heightScale: 0.4 },
      { id: 'tilePart', jointId: 'root', shape2d: 'roundedRectangle', primitive3d: 'box', colorSlot: 'body', sizePct: 92, heightScale: 0.92 },
      { id: 'facePart', jointId: 'face', shape2d: 'roundedRectangle', primitive3d: 'box', colorSlot: 'belly', offsetZ: 14, sizePct: 66, heightScale: 0.66 },
      { id: 'dotPart', jointId: 'face', shape2d: 'circle', primitive3d: 'sphere', colorSlot: 'accent', offsetZ: 22, sizePct: 20, heightScale: 1 },
    ],
    poses: [
      { id: 'rest', name: 'Rest', jointAngles: {} },
      { id: 'tilt', name: 'Tilt', jointAngles: { root: -10 } },
      { id: 'hero', name: 'Hero lean', jointAngles: { root: 7 } },
    ],
    clips: [{ id: 'flip', name: 'Flip', durationSec: 1.4, loop: false, tracks: [{ jointId: 'root', keys: [{ timeSec: 0, deg: 0, easing: 'easeInOut' }, { timeSec: 0.7, deg: 92, easing: 'springGentle' }, { timeSec: 1.4, deg: 180, easing: 'easeInOut' }] }] }],
  });
}

function glossCoin(): RigDefinition {
  return rigDefinitionSchema.parse({
    id: 'gloss-coin', name: 'Gloss Coin', kind: 'object',
    body: '#F5C86B', belly: '#FFE1A1', accent: '#B97F26', ink: '#4A3208',
    joints: [{ id: 'root', restX: 0, restY: 0 }, { id: 'face', parentId: 'root', restX: 0, restY: 0 }],
    parts: [
      { id: 'shadow', jointId: 'root', shape2d: 'ellipse', primitive3d: 'none', colorSlot: 'ink', offsetY: 50, sizePct: 84, heightScale: 0.4 },
      { id: 'coinPart', jointId: 'root', shape2d: 'circle', primitive3d: 'cylinder', colorSlot: 'body', sizePct: 84, heightScale: 1 },
      { id: 'rimPart', jointId: 'root', shape2d: 'circle', primitive3d: 'torus', colorSlot: 'accent', offsetZ: 4, sizePct: 84, heightScale: 1 },
      { id: 'facePart', jointId: 'face', shape2d: 'circle', primitive3d: 'sphere', colorSlot: 'belly', offsetZ: 12, sizePct: 34, heightScale: 0.6 },
    ],
    poses: [
      { id: 'rest', name: 'Rest', jointAngles: {} },
      { id: 'tilt', name: 'Tilt', jointAngles: { root: -14 } },
    ],
    clips: [{ id: 'spin', name: 'Spin', durationSec: 1.6, loop: true, tracks: [{ jointId: 'root', keys: [{ timeSec: 0, deg: 0, easing: 'linear' }, { timeSec: 1.6, deg: 360, easing: 'linear' }] }] }],
  });
}

function glossCard(): RigDefinition {
  return rigDefinitionSchema.parse({
    id: 'gloss-card', name: 'Gloss Card', kind: 'object',
    body: '#232946', belly: '#3A4166', accent: '#8FD7EF', ink: '#12152A',
    joints: [{ id: 'root', restX: 0, restY: 0 }],
    parts: [
      { id: 'shadow', jointId: 'root', shape2d: 'ellipse', primitive3d: 'none', colorSlot: 'ink', offsetY: 48, sizePct: 96, heightScale: 0.4 },
      { id: 'cardPart', jointId: 'root', shape2d: 'roundedRectangle', primitive3d: 'box', colorSlot: 'body', sizePct: 96, heightScale: 0.6 },
      { id: 'stripePart', jointId: 'root', shape2d: 'roundedRectangle', primitive3d: 'box', colorSlot: 'ink', offsetY: -26, offsetZ: 10, sizePct: 92, heightScale: 0.2 },
      { id: 'chipPart', jointId: 'root', shape2d: 'roundedRectangle', primitive3d: 'box', colorSlot: 'accent', offsetX: -30, offsetY: 6, offsetZ: 10, sizePct: 20, heightScale: 0.22 },
    ],
    poses: [
      { id: 'rest', name: 'Rest', jointAngles: {} },
      { id: 'hero', name: 'Hero lean', jointAngles: { root: -9 } },
    ],
    clips: [{ id: 'flip', name: 'Flip', durationSec: 1.4, loop: false, tracks: [{ jointId: 'root', keys: [{ timeSec: 0, deg: 0, easing: 'easeInOut' }, { timeSec: 1.4, deg: 180, easing: 'springGentle' }] }] }],
  });
}

function phoneHero(): RigDefinition {
  return rigDefinitionSchema.parse({
    id: 'phone-hero', name: 'Phone Hero', kind: 'object',
    body: '#17141F', belly: '#DCD2FF', accent: '#6C4CF1', ink: '#17141F',
    joints: [{ id: 'root', restX: 0, restY: 0 }],
    parts: [
      { id: 'shadow', jointId: 'root', shape2d: 'ellipse', primitive3d: 'none', colorSlot: 'ink', offsetY: 54, sizePct: 70, heightScale: 0.4 },
      { id: 'shellPart', jointId: 'root', shape2d: 'roundedRectangle', primitive3d: 'box', colorSlot: 'ink', sizePct: 52, heightScale: 1.9 },
      { id: 'screenPart', jointId: 'root', shape2d: 'roundedRectangle', primitive3d: 'box', colorSlot: 'belly', offsetZ: 10, sizePct: 45, heightScale: 1.78 },
      { id: 'glowPart', jointId: 'root', shape2d: 'roundedRectangle', primitive3d: 'box', colorSlot: 'accent', offsetY: -24, offsetZ: 16, sizePct: 30, heightScale: 0.2 },
    ],
    poses: [
      { id: 'rest', name: 'Rest', jointAngles: {} },
      { id: 'showcase', name: 'Showcase lean', jointAngles: { root: -6 } },
    ],
    clips: [{ id: 'bob', name: 'Gentle bob', durationSec: 2.6, loop: true, tracks: [{ jointId: 'root', keys: [{ timeSec: 0, deg: -2, easing: 'easeInOut' }, { timeSec: 1.3, deg: 2, easing: 'easeInOut' }, { timeSec: 2.6, deg: -2, easing: 'easeInOut' }] }] }],
  });
}

function jellyStack(): RigDefinition {
  return rigDefinitionSchema.parse({
    id: 'jelly-stack', name: 'Jelly Stack', kind: 'object',
    body: '#F26D8D', belly: '#FFB3C6', accent: '#7A1F3D', ink: '#4A1226',
    joints: [
      { id: 'root', restX: 0, restY: 0 },
      { id: 'slab1', parentId: 'root', restX: 0, restY: 30 },
      { id: 'slab2', parentId: 'slab1', restX: 0, restY: -22, minDeg: -40, maxDeg: 40 },
      { id: 'slab3', parentId: 'slab2', restX: 0, restY: -22, minDeg: -40, maxDeg: 40 },
      { id: 'top', parentId: 'slab3', restX: 0, restY: -24 },
    ],
    parts: [
      { id: 'shadow', jointId: 'root', shape2d: 'ellipse', primitive3d: 'none', colorSlot: 'ink', offsetY: 52, sizePct: 92, heightScale: 0.4 },
      { id: 'slab1Part', jointId: 'slab1', shape2d: 'roundedRectangle', primitive3d: 'box', colorSlot: 'body', sizePct: 88, heightScale: 0.42 },
      { id: 'slab2Part', jointId: 'slab2', shape2d: 'roundedRectangle', primitive3d: 'box', colorSlot: 'belly', sizePct: 72, heightScale: 0.42 },
      { id: 'slab3Part', jointId: 'slab3', shape2d: 'roundedRectangle', primitive3d: 'box', colorSlot: 'body', sizePct: 56, heightScale: 0.42 },
      { id: 'topPart', jointId: 'top', shape2d: 'circle', primitive3d: 'sphere', colorSlot: 'accent', sizePct: 22, heightScale: 1 },
    ],
    poses: [
      { id: 'rest', name: 'Rest', jointAngles: {} },
      { id: 'lean', name: 'Lean', jointAngles: { slab2: 7, slab3: -9 } },
    ],
    clips: [
      { id: 'settle', name: 'Stack settle', durationSec: 1.1, loop: false, tracks: [
        { jointId: 'slab2', keys: [{ timeSec: 0, deg: -7, easing: 'springBouncy' }, { timeSec: 0.55, deg: 3, easing: 'easeInOut' }, { timeSec: 1.1, deg: 0, easing: 'easeInOut' }] },
        { jointId: 'slab3', keys: [{ timeSec: 0, deg: 8, easing: 'springBouncy' }, { timeSec: 0.6, deg: -3, easing: 'easeInOut' }, { timeSec: 1.1, deg: 0, easing: 'easeInOut' }] },
      ] },
      { id: 'wobble', name: 'Wobble', durationSec: 1.8, loop: true, tracks: [
        { jointId: 'slab3', keys: [{ timeSec: 0, deg: -4, easing: 'easeInOut' }, { timeSec: 0.9, deg: 4, easing: 'easeInOut' }, { timeSec: 1.8, deg: -4, easing: 'easeInOut' }] },
      ] },
    ],
  });
}

function humanoidEditorial(): RigDefinition {
  return rigDefinitionSchema.parse({
    id: 'humanoid-editorial', name: 'Editorial Character', kind: 'character', defaultWidthPct: 24,
    body: '#2563EB', belly: '#DBEAFE', accent: '#F59E0B', ink: '#0F172A',
    joints: [
      { id: 'root', restX: 0, restY: 0 },
      { id: 'torso', parentId: 'root', restX: 0, restY: -4 },
      { id: 'head', parentId: 'torso', restX: 0, restY: -32, minDeg: -35, maxDeg: 35 },
      { id: 'upperArmL', parentId: 'torso', restX: -22, restY: -12, minDeg: -160, maxDeg: 160 },
      { id: 'foreArmL', parentId: 'upperArmL', restX: -6, restY: 22, minDeg: -145, maxDeg: 145 },
      { id: 'upperArmR', parentId: 'torso', restX: 22, restY: -12, minDeg: -160, maxDeg: 160 },
      { id: 'foreArmR', parentId: 'upperArmR', restX: 6, restY: 22, minDeg: -145, maxDeg: 145 },
      { id: 'legL', parentId: 'root', restX: -11, restY: 24, minDeg: -80, maxDeg: 80 },
      { id: 'legR', parentId: 'root', restX: 11, restY: 24, minDeg: -80, maxDeg: 80 },
    ],
    parts: [
      { id: 'shadow', jointId: 'root', shape2d: 'ellipse', primitive3d: 'none', colorSlot: 'ink', offsetY: 56, sizePct: 68, heightScale: 0.25 },
      { id: 'legLPart', jointId: 'legL', shape2d: 'capsule', primitive3d: 'capsule', colorSlot: 'ink', offsetY: 16, sizePct: 16, heightScale: 2.0 },
      { id: 'legRPart', jointId: 'legR', shape2d: 'capsule', primitive3d: 'capsule', colorSlot: 'ink', offsetY: 16, sizePct: 16, heightScale: 2.0 },
      { id: 'torsoPart', jointId: 'torso', shape2d: 'roundedRectangle', primitive3d: 'capsule', colorSlot: 'body', sizePct: 44, heightScale: 1.25 },
      { id: 'headPart', jointId: 'head', shape2d: 'circle', primitive3d: 'sphere', colorSlot: 'belly', sizePct: 34, heightScale: 1 },
      { id: 'eyesPart', jointId: 'head', shape2d: 'path', pathData2d: EYE_PATH, primitive3d: 'sphere', colorSlot: 'ink', offsetY: -2, sizePct: 24, heightScale: 0.4 },
      { id: 'mouthPart', jointId: 'head', shape2d: 'path', pathData2d: SMILE_PATH, primitive3d: 'none', colorSlot: 'ink', offsetY: 8, sizePct: 18, heightScale: 0.55 },
      { id: 'upperArmLPart', jointId: 'upperArmL', shape2d: 'capsule', primitive3d: 'capsule', colorSlot: 'body', offsetY: 11, sizePct: 13, heightScale: 1.8 },
      { id: 'foreArmLPart', jointId: 'foreArmL', shape2d: 'capsule', primitive3d: 'capsule', colorSlot: 'accent', offsetY: 10, sizePct: 12, heightScale: 1.7 },
      { id: 'upperArmRPart', jointId: 'upperArmR', shape2d: 'capsule', primitive3d: 'capsule', colorSlot: 'body', offsetY: 11, sizePct: 13, heightScale: 1.8 },
      { id: 'foreArmRPart', jointId: 'foreArmR', shape2d: 'capsule', primitive3d: 'capsule', colorSlot: 'accent', offsetY: 10, sizePct: 12, heightScale: 1.7 },
    ],
    poses: [
      { id: 'idle', name: 'Idle', jointAngles: {} },
      { id: 'present', name: 'Present', jointAngles: { upperArmR: -70, foreArmR: -45, head: -6 } },
      { id: 'wave', name: 'Wave', jointAngles: { upperArmR: -130, foreArmR: -30 } },
    ],
    clips: [
      { id: 'walk', name: 'Walk', durationSec: 1.2, loop: true, tracks: [
        { jointId: 'legL', keys: [{ timeSec: 0, deg: -24, easing: 'easeInOut' }, { timeSec: 0.6, deg: 24, easing: 'easeInOut' }, { timeSec: 1.2, deg: -24, easing: 'easeInOut' }] },
        { jointId: 'legR', keys: [{ timeSec: 0, deg: 24, easing: 'easeInOut' }, { timeSec: 0.6, deg: -24, easing: 'easeInOut' }, { timeSec: 1.2, deg: 24, easing: 'easeInOut' }] },
        { jointId: 'upperArmL', keys: [{ timeSec: 0, deg: 18, easing: 'easeInOut' }, { timeSec: 0.6, deg: -18, easing: 'easeInOut' }, { timeSec: 1.2, deg: 18, easing: 'easeInOut' }] },
        { jointId: 'upperArmR', keys: [{ timeSec: 0, deg: -18, easing: 'easeInOut' }, { timeSec: 0.6, deg: 18, easing: 'easeInOut' }, { timeSec: 1.2, deg: -18, easing: 'easeInOut' }] },
      ] },
      { id: 'wave', name: 'Wave', durationSec: 1.2, loop: true, tracks: [
        { jointId: 'upperArmR', keys: [{ timeSec: 0, deg: -120, easing: 'easeInOut' }, { timeSec: 0.6, deg: -145, easing: 'easeInOut' }, { timeSec: 1.2, deg: -120, easing: 'easeInOut' }] },
        { jointId: 'foreArmR', keys: [{ timeSec: 0, deg: -25, easing: 'easeInOut' }, { timeSec: 0.6, deg: 20, easing: 'easeInOut' }, { timeSec: 1.2, deg: -25, easing: 'easeInOut' }] },
      ] },
    ],
    springBones: [{ jointId: 'head', stiffness: 0.5, damping: 0.35, gravity: 0.1, ampDeg: 7 }],
    faceRig: { eyePartId: 'eyesPart', mouthPartId: 'mouthPart', blinkIntervalSec: 2.4, audioLipSync: true },
    squashStretch: { enabled: true, intensity: 0.08, freqHz: 1.1 },
  });
}

function mechaBot(): RigDefinition {
  return rigDefinitionSchema.parse({
    id: 'mecha-bot', name: 'Mecha Bot', kind: 'character', defaultWidthPct: 26,
    body: '#1E293B', belly: '#38BDF8', accent: '#10B981', ink: '#0F172A',
    joints: [
      { id: 'root', restX: 0, restY: 0 },
      { id: 'chassis', parentId: 'root', restX: 0, restY: 0 },
      { id: 'visor', parentId: 'chassis', restX: 0, restY: -22, minDeg: -25, maxDeg: 25 },
      { id: 'antenna', parentId: 'visor', restX: 0, restY: -22, minDeg: -45, maxDeg: 45 },
      { id: 'armL', parentId: 'chassis', restX: -32, restY: -4, minDeg: -150, maxDeg: 150 },
      { id: 'armR', parentId: 'chassis', restX: 32, restY: -4, minDeg: -150, maxDeg: 150 },
    ],
    parts: [
      { id: 'shadow', jointId: 'root', shape2d: 'ellipse', primitive3d: 'none', colorSlot: 'ink', offsetY: 48, sizePct: 74, heightScale: 0.28 },
      { id: 'chassisPart', jointId: 'chassis', shape2d: 'roundedRectangle', primitive3d: 'box', colorSlot: 'body', sizePct: 62, heightScale: 0.9 },
      { id: 'corePart', jointId: 'chassis', shape2d: 'circle', primitive3d: 'sphere', colorSlot: 'accent', offsetY: 8, sizePct: 22, heightScale: 1 },
      { id: 'visorPart', jointId: 'visor', shape2d: 'capsule', primitive3d: 'box', colorSlot: 'belly', sizePct: 48, heightScale: 0.45 },
      { id: 'eyesPart', jointId: 'visor', shape2d: 'path', pathData2d: EYE_PATH, primitive3d: 'sphere', colorSlot: 'ink', sizePct: 30, heightScale: 0.42 },
      { id: 'antennaPart', jointId: 'antenna', shape2d: 'capsule', primitive3d: 'cylinder', colorSlot: 'accent', offsetY: -8, sizePct: 8, heightScale: 2.2 },
      { id: 'armLPart', jointId: 'armL', shape2d: 'capsule', primitive3d: 'capsule', colorSlot: 'body', offsetY: 14, sizePct: 16, heightScale: 1.7 },
      { id: 'armRPart', jointId: 'armR', shape2d: 'capsule', primitive3d: 'capsule', colorSlot: 'body', offsetY: 14, sizePct: 16, heightScale: 1.7 },
    ],
    poses: [
      { id: 'idle', name: 'Idle', jointAngles: {} },
      { id: 'scan', name: 'Scan', jointAngles: { visor: 10, armR: -80 } },
      { id: 'celebrate', name: 'Celebrate', jointAngles: { armL: -120, armR: 120 } },
    ],
    clips: [
      { id: 'hover', name: 'Hover', durationSec: 1.6, loop: true, tracks: [
        { jointId: 'armL', keys: [{ timeSec: 0, deg: 12, easing: 'easeInOut' }, { timeSec: 0.8, deg: -12, easing: 'easeInOut' }, { timeSec: 1.6, deg: 12, easing: 'easeInOut' }] },
        { jointId: 'armR', keys: [{ timeSec: 0, deg: -12, easing: 'easeInOut' }, { timeSec: 0.8, deg: 12, easing: 'easeInOut' }, { timeSec: 1.6, deg: -12, easing: 'easeInOut' }] },
      ] },
    ],
    springBones: [{ jointId: 'antenna', stiffness: 0.35, damping: 0.28, gravity: 0.15, ampDeg: 18 }],
    faceRig: { eyePartId: 'eyesPart', blinkIntervalSec: 2.8, audioLipSync: false },
    squashStretch: { enabled: true, intensity: 0.12, freqHz: 1.25 },
  });
}

export const BUILTIN_RIGS: RigDefinition[] = [softCharacter(), humanoidEditorial(), mechaBot(), deskLamp(), robotArm(), quadruped(), glossTile(), glossCoin(), glossCard(), phoneHero(), jellyStack()];

export function resolveRigDefinition(doc: MotionDoc | undefined, rigId: string): RigDefinition | undefined {
  return BUILTIN_RIGS.find((rig) => rig.id === rigId) ?? doc?.rigDefinitions?.find((rig) => rig.id === rigId);
}

export function withRigColors(def: RigDefinition, o: RigBuildOptions): RigDefinition {
  return { ...def, body: o.body ?? def.body, belly: o.belly ?? def.belly, accent: o.accent ?? def.accent, ink: o.ink ?? def.ink };
}

/** Sample a clip track (degrees) at a beat-local time; loops wrap deterministically. */
export function sampleClipDeg(def: RigDefinition, clipId: string | undefined, jointId: string, timeSec: number): number {
  if (!clipId) return 0;
  const clip = def.clips.find((c) => c.id === clipId);
  const track = clip?.tracks.find((t) => t.jointId === jointId);
  if (!clip || !track?.keys.length) return 0;
  let t = Math.max(0, timeSec);
  if (clip.loop && clip.durationSec > 0) t = t % clip.durationSec;
  const keys = [...track.keys].sort((a, b) => a.timeSec - b.timeSec);
  if (t <= keys[0].timeSec) return keys[0].deg;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i]; const b = keys[i + 1];
    if (t >= a.timeSec && t <= b.timeSec) {
      const span = Math.max(0.0001, b.timeSec - a.timeSec);
      return a.deg + (b.deg - a.deg) * applyMotionEasing(a.easing, (t - a.timeSec) / span, span);
    }
  }
  return keys[keys.length - 1].deg;
}

/** Resolved joint angle (deg, relative to rest): pose → clip(at t) → overrides. */
export function evaluateRigJointAngles(def: RigDefinition, opts: { poseId?: string; clipId?: string; jointAngles?: Record<string, number> }, timeSec = 0): Record<string, number> {
  const out: Record<string, number> = {};
  const pose = def.poses.find((p) => p.id === opts.poseId);
  const clip = def.clips.find((c) => c.id === opts.clipId);
  for (const joint of def.joints) {
    // Clip tracks carry ABSOLUTE joint angles: a tracked joint follows the clip,
    // untracked joints hold the pose. Explicit overrides always win.
    const tracked = Boolean(clip?.tracks.some((t) => t.jointId === joint.id));
    let deg = tracked ? sampleClipDeg(def, opts.clipId, joint.id, timeSec) : (pose?.jointAngles[joint.id] ?? 0);
    if (opts.jointAngles && joint.id in opts.jointAngles) deg = opts.jointAngles[joint.id];
    if (joint.minDeg !== undefined) deg = Math.max(joint.minDeg, deg);
    if (joint.maxDeg !== undefined) deg = Math.min(joint.maxDeg, deg);
    out[joint.id] = deg;
  }
  return out;
}

export interface RigJointTransform3d {
  rotDeg: [number, number, number];
  scale: [number, number, number];
}

function sampleClipTransform3d(
  def: RigDefinition,
  clipId: string | undefined,
  jointId: string,
  timeSec: number,
  fallbackRot: [number, number, number],
  fallbackScale: [number, number, number],
): RigJointTransform3d {
  if (!clipId) return { rotDeg: fallbackRot, scale: fallbackScale };
  const clip = def.clips.find((c) => c.id === clipId);
  const track = clip?.tracks.find((t) => t.jointId === jointId);
  if (!clip || !track?.keys.length) return { rotDeg: fallbackRot, scale: fallbackScale };
  let t = Math.max(0, timeSec);
  if (clip.loop && clip.durationSec > 0) t = t % clip.durationSec;
  const keys = [...track.keys].sort((a, b) => a.timeSec - b.timeSec);
  const rotOf = (k: typeof keys[number]): [number, number, number] => k.deg3d ?? [0, 0, k.deg];
  const scaleOf = (k: typeof keys[number]): [number, number, number] => k.scale3d ?? [1, 1, 1];
  if (t <= keys[0].timeSec) return { rotDeg: rotOf(keys[0]), scale: scaleOf(keys[0]) };
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (t >= a.timeSec && t <= b.timeSec) {
      const span = Math.max(0.0001, b.timeSec - a.timeSec);
      const u = applyMotionEasing(a.easing, (t - a.timeSec) / span, span);
      const ra = rotOf(a); const rb = rotOf(b);
      const sa = scaleOf(a); const sb = scaleOf(b);
      return {
        rotDeg: [ra[0] + (rb[0] - ra[0]) * u, ra[1] + (rb[1] - ra[1]) * u, ra[2] + (rb[2] - ra[2]) * u],
        scale: [sa[0] + (sb[0] - sa[0]) * u, sa[1] + (sb[1] - sa[1]) * u, sa[2] + (sb[2] - sa[2]) * u],
      };
    }
  }
  const last = keys[keys.length - 1];
  return { rotDeg: rotOf(last), scale: scaleOf(last) };
}

/** Evaluates 3-axis joint rotations `[rx, ry, rz]` and squash/stretch scales `[sx, sy, sz]`. */
export function evaluateRigJointTransforms3d(
  def: RigDefinition,
  opts: { poseId?: string; clipId?: string; jointAngles?: Record<string, number> },
  timeSec = 0,
): Record<string, RigJointTransform3d> {
  const out: Record<string, RigJointTransform3d> = {};
  const pose = def.poses.find((p) => p.id === opts.poseId);
  const clip = def.clips.find((c) => c.id === opts.clipId);
  for (const joint of def.joints) {
    const tracked = Boolean(clip?.tracks.some((t) => t.jointId === joint.id));
    const poseRot: [number, number, number] = pose?.jointAngles3d?.[joint.id] ?? [0, 0, pose?.jointAngles[joint.id] ?? 0];
    const poseScale: [number, number, number] = pose?.jointScales3d?.[joint.id] ?? [1, 1, 1];
    const sampled = tracked
      ? sampleClipTransform3d(def, opts.clipId, joint.id, timeSec, poseRot, poseScale)
      : { rotDeg: [...poseRot] as [number, number, number], scale: [...poseScale] as [number, number, number] };
    if (opts.jointAngles && joint.id in opts.jointAngles) {
      sampled.rotDeg[2] = opts.jointAngles[joint.id];
    }
    if (joint.minDeg !== undefined) sampled.rotDeg[2] = Math.max(joint.minDeg, sampled.rotDeg[2]);
    if (joint.maxDeg !== undefined) sampled.rotDeg[2] = Math.min(joint.maxDeg, sampled.rotDeg[2]);
    out[joint.id] = sampled;
  }
  return out;
}

interface FkNode { x: number; y: number; rot: number }
/** Forward kinematics in rig space for a resolved angle set. */
export function rigForwardKinematics(def: RigDefinition, angles: Record<string, number>): Record<string, FkNode> {
  const out: Record<string, FkNode> = {};
  const jointById = new Map(def.joints.map((j) => [j.id, j]));
  const resolve = (jointId: string, guard: Set<string>): FkNode => {
    if (out[jointId]) return out[jointId];
    const joint = jointById.get(jointId);
    if (!joint || guard.has(jointId)) return { x: 0, y: 0, rot: 0 };
    guard.add(jointId);
    const rot = (joint.restRotDeg ?? 0) + (angles[jointId] ?? 0);
    if (!joint.parentId || !jointById.has(joint.parentId)) {
      out[jointId] = { x: joint.restX, y: joint.restY, rot };
      return out[jointId];
    }
    const parent = resolve(joint.parentId, guard);
    const rad = (parent.rot * Math.PI) / 180;
    const node = {
      x: parent.x + joint.restX * Math.cos(rad) - joint.restY * Math.sin(rad),
      y: parent.y + joint.restX * Math.sin(rad) + joint.restY * Math.cos(rad),
      rot: parent.rot + rot,
    };
    out[jointId] = node;
    return node;
  };
  for (const joint of def.joints) resolve(joint.id, new Set());
  return out;
}

const slotColor = (def: RigDefinition, slot: string): string => slot === 'belly' ? def.belly : slot === 'accent' ? def.accent : slot === 'ink' ? def.ink : slot === 'paper' ? '#FFFFFF' : def.body;

type LayerInput = Record<string, unknown>;
const vec = (input: LayerInput): LayerInput => ({ kind: 'vector', vectorFill: { kind: 'solid', color: '#888888' }, vectorStroke: { kind: 'none' }, ...input });

/**
 * Stamp a rig onto a beat. 2D: anchor + joint anchors + part layers wired by
 * parentLayerId (group `rig:<id>`; re-stamping replaces the group). 3D: a
 * single anchor layer the Three stages expand procedurally.
 */
/**
 * Analytical 2-bone Inverse Kinematics solver in rig-space (y-down, clockwise +deg).
 * Solves root and mid joint angles so the effector reaches (targetX, targetY).
 */
export function solveTwoBoneIkDeg(
  rootPos: { x: number; y: number },
  l1: number,
  l2: number,
  targetX: number,
  targetY: number,
  bendSign: 1 | -1 = 1
): { rootDeg: number; midDeg: number } {
  const dx = targetX - rootPos.x;
  const dy = targetY - rootPos.y;
  const len1 = Math.max(1, l1);
  const len2 = Math.max(1, l2);
  const dist = Math.min(len1 + len2 - 0.01, Math.max(Math.abs(len1 - len2) + 0.01, Math.hypot(dx, dy)));
  const baseAngle = Math.atan2(dy, dx);
  const cosA = Math.max(-1, Math.min(1, (len1 * len1 + dist * dist - len2 * len2) / (2 * len1 * dist)));
  const cosB = Math.max(-1, Math.min(1, (len1 * len1 + len2 * len2 - dist * dist) / (2 * len1 * len2)));
  const a = Math.acos(cosA);
  const b = Math.acos(cosB);
  const rootRad = baseAngle - bendSign * a - Math.PI / 2;
  const midRad = bendSign * (Math.PI - b);
  return {
    rootDeg: (rootRad * 180) / Math.PI,
    midDeg: (midRad * 180) / Math.PI,
  };
}

/**
 * Fold a computed rig rotation into the stage-layer schema's [-180, 180]
 * window. FK/IK poses legitimately compose past ±180° (rest rotation + solved
 * angle), and a raw sum makes `stageLayerSchema.parse` reject the whole stamp —
 * the fold is visually identity (rotation is modulo 360).
 */
function wrapLayerRotationDeg(deg: number): number {
  const folded = ((deg + 180) % 360 + 360) % 360 - 180;
  return Number(folded.toFixed(2));
}

export function buildRigLayers(beatId: string, defRaw: RigDefinition, raw: RigBuildOptions = {}): StageLayer[] {
  const def = withRigColors(defRaw, raw);
  const o = {
    name: raw.name?.trim() || def.name,
    x: raw.x ?? 62, y: raw.y ?? 58, widthPct: raw.widthPct ?? def.defaultWidthPct ?? 26,
    dimension: raw.dimension ?? '2d' as const,
    // Unknown pose/clip ids (models cross-wire clip names between families)
    // fall back to rest instead of stamping a dead reference.
    poseId: raw.poseId && def.poses.some((pose) => pose.id === raw.poseId) ? raw.poseId : undefined,
    clipId: raw.clipId && def.clips.some((clip) => clip.id === raw.clipId) ? raw.clipId : undefined,
    jointAngles: raw.jointAngles ?? {},
    delaySec: raw.delaySec ?? 0,
    inSec: raw.inSec,
    outSec: raw.outSec,
    z: raw.z ?? 6,
  };
  const timing = {
    ...(o.inSec !== undefined ? { inSec: o.inSec } : {}),
    ...(o.outSec !== undefined ? { outSec: o.outSec } : {}),
  };
  const groupId = `rig:${def.id}`;
  const prefix = `${beatId}-rig-${def.id}`;
  const instance = {
    rigId: def.id,
    dimension: o.dimension,
    ...(o.poseId ? { poseId: o.poseId } : {}),
    ...(o.clipId ? { clipId: o.clipId } : {}),
    jointAngles: o.jointAngles,
    ...(raw.ikTargets?.length ? { ikTargets: raw.ikTargets } : {}),
    ...(raw.jointAngles3d ? { jointAngles3d: raw.jointAngles3d } : {}),
  };
  const anchor: LayerInput = {
    id: `${prefix}-root`, kind: 'rig_anchor', name: o.name, groupId,
    x: o.x, y: o.y, z: o.z, widthPct: o.widthPct, heightScale: 1,
    entrance: 'none', delaySec: o.delaySec, ...timing, rig: instance,
    material3d: raw.material3d ?? (def.kind === 'object' ? 'glossyVinylToy' : 'pixarSoftClay'),
  };
  if (o.dimension === '3d') return [stageLayerSchema.parse(anchor)];

  const baseAngles = evaluateRigJointAngles(def, { poseId: o.poseId, jointAngles: o.jointAngles }, 0);
  // Apply declarative 2-bone IK chains when present on the rig definition
  if (def.ikChains && def.ikChains.length > 0) {
    const preFk = rigForwardKinematics(def, baseAngles);
    for (const chain of def.ikChains) {
      const rootJoint = def.joints.find((j) => j.id === chain.rootJointId);
      const midJoint = def.joints.find((j) => j.id === chain.midJointId);
      const effJoint = chain.effectorJointId ? def.joints.find((j) => j.id === chain.effectorJointId) : undefined;
      if (!rootJoint || !midJoint) continue;
      const rootPos = preFk[rootJoint.id] ?? { x: rootJoint.restX, y: rootJoint.restY };
      const l1 = Math.hypot(midJoint.restX, midJoint.restY);
      const l2 = effJoint ? Math.hypot(effJoint.restX, effJoint.restY) : l1 * 0.9;
      const solved = solveTwoBoneIkDeg(rootPos, l1, l2, chain.targetX, chain.targetY, chain.bendSign);
      if (o.jointAngles[rootJoint.id] === undefined) baseAngles[rootJoint.id] = solved.rootDeg;
      if (o.jointAngles[midJoint.id] === undefined) baseAngles[midJoint.id] = solved.midDeg;
    }
  }
  // v0.12.12 Part 2.5: per-anchor analytic 2-bone IK (spec §5d). `rig.ikTargets`
  // on the rig_anchor drives the same deterministic solver for the stamped 2D
  // rig — Stage and export share this one evaluation.
  if (raw.ikTargets?.length) {
    const ikFk = rigForwardKinematics(def, baseAngles);
    for (const ik of raw.ikTargets) {
      const rootJoint = def.joints.find((j) => j.id === ik.rootJointId);
      const midJoint = def.joints.find((j) => j.id === ik.midJointId);
      const effJoint = def.joints.find((j) => j.id === ik.endJointId);
      if (!rootJoint || !midJoint || !effJoint) continue;
      const rootPos = ikFk[rootJoint.id] ?? { x: rootJoint.restX, y: rootJoint.restY };
      const l1 = Math.max(0.01, Math.hypot(midJoint.restX - rootJoint.restX, midJoint.restY - rootJoint.restY));
      const l2 = Math.max(0.01, Math.hypot(effJoint.restX - midJoint.restX, effJoint.restY - midJoint.restY));
      const solved = solveTwoBoneIkDeg(rootPos, l1, l2, ik.targetX, ik.targetY, ik.poleDir ?? 1);
      if (o.jointAngles[rootJoint.id] === undefined) baseAngles[rootJoint.id] = solved.rootDeg;
      if (o.jointAngles[midJoint.id] === undefined) baseAngles[midJoint.id] = solved.midDeg;
    }
  }
  const fk = rigForwardKinematics(def, baseAngles);
  const stageAspect = raw.aspectRatio ? aspectRatioValue(raw.aspectRatio) : 1;
  // Rig units are square pixels anchored to the rig's width, not equal stage percentages.
  const toStage = (rigX: number, rigY: number) => ({ x: o.x + (rigX / 100) * o.widthPct, y: o.y + (rigY / 100) * o.widthPct * stageAspect });
  const anchorIdFor = (jointId: string) => {
    const joint = def.joints.find((j) => j.id === jointId);
    if (!joint?.parentId) return `${prefix}-root`;
    return `${prefix}-j-${jointId}`;
  };
  const layers: LayerInput[] = [anchor];
  const squashCfg = raw.squashStretch ?? def.squashStretch;
  if (squashCfg?.enabled) {
    const amp = squashCfg.intensity ?? 0.16;
    const freq = squashCfg.freqHz ?? 1.2;
    anchor.motionModifiers = [
      { id: `${prefix}-squash-scale`, kind: 'pulse', channel: 'scale', amplitude: amp, frequencyHz: freq, phaseDeg: 0, seed: 19 },
    ];
  }

  for (const joint of def.joints) {
    if (!joint.parentId) continue;
    const node = fk[joint.id] ?? { x: joint.restX, y: joint.restY, rot: 0 };
    const pos = toStage(node.x, node.y);
    const clip = def.clips.find((c) => c.id === o.clipId);
    const hasClipTrack = Boolean(clip?.tracks.some((t) => t.jointId === joint.id));
    const springCfg = def.springBones?.find((s) => s.jointId === joint.id);
    const keyframes = hasClipTrack && clip
      ? Array.from({ length: Math.max(2, Math.round(clip.durationSec / 0.15) + 1) }, (_, i) => {
          const t = Math.min(clip.durationSec, i * 0.15);
          const deg = (joint.restRotDeg ?? 0) + evaluateRigJointAngles(def, { poseId: o.poseId, clipId: o.clipId, jointAngles: o.jointAngles }, t)[joint.id];
          return { id: `${prefix}-j-${joint.id}-k${i}`, timeSec: Number(t.toFixed(2)), channel: 'rotationDeg' as const, value: Number(deg.toFixed(2)), easing: 'easeInOut' as const };
        })
      : springCfg
      ? Array.from({ length: 9 }, (_, i) => {
          const t = Number((i * 0.25).toFixed(2));
          const decay = Math.exp(-springCfg.damping * t * 1.4);
          const osc = Math.sin(t * (2.5 + springCfg.stiffness * 6)) * springCfg.ampDeg * decay;
          const deg = (joint.restRotDeg ?? 0) + (baseAngles[joint.id] ?? 0) + osc + springCfg.gravity * 4;
          return { id: `${prefix}-j-${joint.id}-sp${i}`, timeSec: t, channel: 'rotationDeg' as const, value: Number(deg.toFixed(2)), easing: 'easeInOut' as const };
        })
      : undefined;
    layers.push(vec({
      id: `${prefix}-j-${joint.id}`, kind: 'rig_joint', name: `${o.name} ${joint.id}`, groupId,
      x: pos.x, y: pos.y, z: o.z, widthPct: 0.5, heightScale: 0.1,
      entrance: 'none', delaySec: o.delaySec, ...timing,
      rotationDeg: wrapLayerRotationDeg((joint.restRotDeg ?? 0) + (baseAngles[joint.id] ?? 0)),
      parentLayerId: joint.parentId === def.joints.find((j) => !j.parentId)?.id ? `${prefix}-root` : `${prefix}-j-${joint.parentId}`,
      parentFollow: { rotation: true, scale: true },
      rigJointId: joint.id, rig: { rigId: def.id, dimension: '2d', jointAngles: {} },
      ...(keyframes ? { motionKeyframes: keyframes } : {}),
    }));
  }

  const zOrder: Record<string, number> = { shadow: 0, bodyPart: 2, bellyPart: 3, armLPart: 3, armRPart: 3, footLPart: 1, footRPart: 1, lowerArmPart: 2, upperArmPart: 3, basePart: 1 };
  for (const part of def.parts) {
    const jointNode = fk[part.jointId] ?? { x: 0, y: 0, rot: 0 };
    const rad = (jointNode.rot * Math.PI) / 180;
    const px = jointNode.x + part.offsetX * Math.cos(rad) - part.offsetY * Math.sin(rad);
    const py = jointNode.y + part.offsetX * Math.sin(rad) + part.offsetY * Math.cos(rad);
    const pos = toStage(px, py);
    const isMouth = part.id === 'mouthPart';
    const isBodyBlob = part.id === 'bodyPart' && part.shape2d === 'blob';
    layers.push(vec({
      id: `${prefix}-p-${part.id}`, kind: 'rig_part', name: `${o.name} ${part.id}`, groupId,
      x: pos.x, y: pos.y, z: o.z + (zOrder[part.id] ?? 4), widthPct: Math.max(0.5, (o.widthPct * part.sizePct) / 100),
      heightScale: Math.max(0.1, part.heightScale), rotationDeg: wrapLayerRotationDeg(jointNode.rot + (part.restRotDeg ?? 0)),
      entrance: 'none', delaySec: o.delaySec, ...timing,
      parentLayerId: anchorIdFor(part.jointId), parentFollow: { rotation: true, scale: true },
      rigPartId: part.id, rigJointId: part.jointId, rig: { rigId: def.id, dimension: '2d', jointAngles: {} },
      vectorPrimitive: part.shape2d === 'path' ? 'path' : part.shape2d,
      ...(part.shape2d === 'path' && part.pathData2d ? { vectorPathData: part.pathData2d } : {}),
      ...(isBodyBlob ? { vectorFill: { kind: 'radialGradient', color: def.belly, secondaryColor: def.body } } : isMouth ? { vectorFill: { kind: 'none' }, vectorStroke: { kind: 'solid', color: def.ink }, vectorStrokeWidth: 6 } : { vectorFill: { kind: 'solid', color: slotColor(def, part.colorSlot) } }),
      ...(part.id === 'shadow' ? { opacity: 0.16 } : {}),
      ...(part.id === 'shinePart' ? { opacity: 0.95 } : {}),
      ...(part.id === 'blushPart' ? { opacity: 0.55 } : {}),
      ...(part.id === (def.faceRig?.eyePartId ?? 'eyesPart') ? { motionKeyframes: [1.4, 1.4 + (def.faceRig?.blinkIntervalSec ?? 2.5)].flatMap((t, i) => ([
        { id: `${prefix}-blink${i}a`, timeSec: Number(t.toFixed(2)), channel: 'scale' as const, value: 1, easing: 'easeInOut' as const },
        { id: `${prefix}-blink${i}b`, timeSec: Number((t + 0.09).toFixed(2)), channel: 'scale' as const, value: 0.12, easing: 'easeInOut' as const },
        { id: `${prefix}-blink${i}c`, timeSec: Number((t + 0.18).toFixed(2)), channel: 'scale' as const, value: 1, easing: 'easeInOut' as const },
      ])) } : {}),
      ...(part.id === (def.faceRig?.mouthPartId ?? 'mouthPart') && def.faceRig?.audioLipSync ? { motionModifiers: [
        { id: `${prefix}-lipsync`, kind: 'pulse', channel: 'scale', amplitude: 0.16, frequencyHz: 3.4, phaseDeg: 0, seed: 29 },
      ] } : {}),
      ...(isBodyBlob ? { motionModifiers: [
        { id: `${prefix}-breathe`, kind: 'pulse', channel: 'scale', amplitude: 0.022, frequencyHz: 0.22, phaseDeg: 0, seed: 7 },
        { id: `${prefix}-bob`, kind: 'oscillate', channel: 'y', amplitude: 0.7, frequencyHz: 0.22, phaseDeg: 0, seed: 11 },
      ] } : {}),
    }));
  }
  return layers.map((layer) => stageLayerSchema.parse(layer));
}

/** Validate a candidate rig definition (defineRig): joints/parts cross-refs, acyclic parents. */
export function validateRigDefinition(candidate: unknown): RigDefinition {
  const def = rigDefinitionSchema.parse(candidate);
  const ids = new Set<string>();
  for (const joint of def.joints) {
    if (ids.has(joint.id)) throw new Error(`Duplicate joint id: ${joint.id}`);
    ids.add(joint.id);
  }
  for (const joint of def.joints) {
    if (joint.parentId && !ids.has(joint.parentId)) throw new Error(`Joint ${joint.id} references unknown parent ${joint.parentId}.`);
    const seen = new Set<string>();
    let cursor: typeof joint | undefined = joint;
    while (cursor?.parentId) {
      if (seen.has(cursor.id)) throw new Error(`Joint hierarchy has a cycle at ${cursor.id}.`);
      seen.add(cursor.id);
      cursor = def.joints.find((j) => j.id === cursor!.parentId);
    }
  }
  for (const part of def.parts) if (!ids.has(part.jointId)) throw new Error(`Part ${part.id} references unknown joint ${part.jointId}.`);
  for (const pose of def.poses) for (const jointId of Object.keys(pose.jointAngles)) if (!ids.has(jointId)) throw new Error(`Pose ${pose.id} references unknown joint ${jointId}.`);
  for (const clip of def.clips) for (const track of clip.tracks) if (!ids.has(track.jointId)) throw new Error(`Clip ${clip.id} references unknown joint ${track.jointId}.`);
  return def;
}
