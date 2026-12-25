/**
 * Layer 2 (v0.14.19) — pure character kinematics (`rigMath.ts`).
 *
 * The contract: the Williams 8-key walk table sampled by cyclic Catmull-Rom,
 * ankle compensation `footWorld − (thigh + knee)`, exact ground-contact
 * pelvis height (`max` of the two leg drops, never below either foot), and
 * distance-locked locomotion that settles to idle through the trailing-
 * velocity weight — all closed-form in `(spec, t)`, zero clock/RNG inputs.
 */
import { describe, expect, it } from 'vitest';
import {
  ankleFromFootWorld,
  computeGroundPelvisY,
  computeLegDrop,
  idleSpineYAt,
  locomotionPoseAt,
  moveWeightAt,
  sampleWalkCycle,
  squashAt,
  walkPhaseAt,
  WALK_KEYS,
  wrapWalkPhase,
  type LegDims,
} from '../stage/three/rigMath';
import { mulberry32 } from '../stage/three/seededRng';
import { actorLocomotionSchema } from '../types/motionDoc';

const DIMS: LegDims = { thighLen: 0.45, shinLen: 0.44, footSole: 0.04, height: 1.88 };

describe('seededRng — mulberry32 seam', () => {
  it('is deterministic per seed and stays in [0, 1)', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const seqA = Array.from({ length: 8 }, () => a());
    const seqB = Array.from({ length: 8 }, () => b());
    expect(seqA).toEqual(seqB);
    for (const v of seqA) expect(v).toBeGreaterThanOrEqual(0);
    for (const v of seqA) expect(v).toBeLessThan(1);
    expect(mulberry32(43)()).not.toBe(seqA[0]);
    expect(mulberry32()()).toBe(mulberry32(1)()); // default seed = 1
  });
});

describe('Williams walk table', () => {
  it('carries the 8 authored keys at exact cycle fractions', () => {
    expect(WALK_KEYS).toHaveLength(8);
    expect(WALK_KEYS.map((k) => k.p)).toEqual([0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875]);
    // Contact key: left thigh swung forward (+X), knee nearly straight.
    expect(WALK_KEYS[0].thighDeg).toBe(24);
    expect(WALK_KEYS[0].kneeDeg).toBe(-2);
  });

  it('hits authored key values exactly at key phases (CR passes through keys)', () => {
    const pose = sampleWalkCycle(0.125);
    expect(pose.left.thighDeg).toBeCloseTo(8, 6);
    expect(pose.left.kneeDeg).toBeCloseTo(-46, 6);
    expect(pose.left.footWorldDeg).toBeCloseTo(0, 6);
    expect(pose.spineTiltDeg).toBeCloseTo(7, 6);
  });

  it('puts the right leg half a cycle ahead of the left', () => {
    const pose = sampleWalkCycle(0);
    expect(pose.left.thighDeg).toBeCloseTo(24, 6);
    expect(pose.right.thighDeg).toBeCloseTo(-20, 6); // table key at p = 0.5
  });

  it('is cyclic: p, p−1 and p+1 pose identically', () => {
    const a = sampleWalkCycle(0.3);
    const b = sampleWalkCycle(1.3);
    const c = sampleWalkCycle(-0.7);
    expect(b.left.thighDeg).toBeCloseTo(a.left.thighDeg, 9);
    expect(c.left.kneeDeg).toBeCloseTo(a.left.kneeDeg, 9);
    expect(wrapWalkPhase(-0.25)).toBeCloseTo(0.75, 12);
    expect(wrapWalkPhase(2.5)).toBeCloseTo(0.5, 12);
  });
});

describe('ankle compensation + ground-contact pelvis', () => {
  it('ankle = footWorld − (thigh + knee)', () => {
    expect(ankleFromFootWorld(24, -2, 12)).toBe(-10);
    const pose = sampleWalkCycle(0.37);
    expect(pose.left.thighDeg + pose.left.kneeDeg + ankleFromFootWorld(pose.left.thighDeg, pose.left.kneeDeg, pose.left.footWorldDeg))
      .toBeCloseTo(pose.left.footWorldDeg, 9);
  });

  it('pelvis height is exactly the max leg drop at every phase (no sink, no float)', () => {
    for (let i = 0; i <= 24; i++) {
      const p = i / 24;
      const pose = sampleWalkCycle(p);
      const dropL = computeLegDrop(pose.left.thighDeg, pose.left.kneeDeg, pose.left.footWorldDeg, DIMS);
      const dropR = computeLegDrop(pose.right.thighDeg, pose.right.kneeDeg, pose.right.footWorldDeg, DIMS);
      const pelvisY = computeGroundPelvisY(p, DIMS);
      expect(pelvisY).toBeCloseTo(Math.max(dropL, dropR), 9);
      expect(pelvisY).toBeGreaterThanOrEqual(dropL - 1e-9);
      expect(pelvisY).toBeGreaterThanOrEqual(dropR - 1e-9);
    }
  });

  it('straight-leg drop equals thigh + shin + sole (stand height)', () => {
    expect(computeLegDrop(0, 0, 0, DIMS)).toBeCloseTo(DIMS.thighLen + DIMS.shinLen + DIMS.footSole, 9);
  });
});

describe('distance-locked stride + settle weight', () => {
  it('walkPhase = distance / (2 · ratio · H)', () => {
    expect(walkPhaseAt(2 * 0.58 * 1.88, 0.58, 1.88)).toBeCloseTo(1, 9);
    expect(walkPhaseAt(0, 0.58, 1.88)).toBe(0);
  });

  it('moveWeight is 0 standing still and saturates at walking speed', () => {
    const still = (t: number) => t * 0;
    const walking = (t: number) => t * 1.4;
    expect(moveWeightAt(still, 2)).toBe(0);
    expect(moveWeightAt(walking, 2)).toBeGreaterThan(0.99);
    // smoothstep(0, 1, speed/0.35): saturates at 0.35 m/s, midpoint at 0.175
    expect(moveWeightAt((t: number) => t * 0.35, 2)).toBeCloseTo(1, 6);
    expect(moveWeightAt((t: number) => t * 0.175, 2)).toBeCloseTo(0.5, 6);
  });

  it('squash preserves volume (scaleX · scaleY = 1) and breathes at 1.6 rad/s by default', () => {
    for (const p of [0, 0.13, 0.4, 0.77]) {
      const s = squashAt(p);
      expect(s.scaleX * s.scaleY).toBeCloseTo(1, 9);
    }
    expect(idleSpineYAt(Math.PI / 3.2)).toBeCloseTo(0.006, 9); // sin(1.6t) peaks at t = π/3.2
  });
});

describe('locomotionPoseAt', () => {
  const loc = actorLocomotionSchema.parse({
    startPos: [0, 0, 0],
    endPos: [4, 0, 0],
    speedMps: 1,
    facing: [1, 0, 0],
  });

  it('travels start→end by distance and stops at the end', () => {
    const mid = locomotionPoseAt(loc, 2, DIMS);
    expect(mid.position[0]).toBeCloseTo(2, 9);
    expect(mid.traveledM).toBeCloseTo(2, 9);
    const done = locomotionPoseAt(loc, 30, DIMS);
    expect(done.position[0]).toBeCloseTo(4, 9);
    expect(done.traveledM).toBeCloseTo(4, 9);
  });

  it('caps travel at walkUntilSec and settles to idle after stopping', () => {
    const capped = actorLocomotionSchema.parse({
      startPos: [0, 0, 0], endPos: [10, 0, 0], speedMps: 1, walkUntilSec: 2, facing: [1, 0, 0],
    });
    const pose = locomotionPoseAt(capped, 5, DIMS);
    expect(pose.traveledM).toBeCloseTo(2, 9);
    expect(pose.position[0]).toBeCloseTo(2, 9);
    // well past the trailing window the settle weight is back to idle
    expect(pose.moveWeight).toBe(0);
    // idle pelvis = straight-leg stand height
    expect(pose.pelvisY).toBeCloseTo(DIMS.thighLen + DIMS.shinLen + DIMS.footSole, 9);
  });

  it('while walking, pelvisY matches the exact ground-contact height', () => {
    const pose = locomotionPoseAt(loc, 1.3, DIMS);
    expect(pose.moveWeight).toBeGreaterThan(0.99);
    expect(pose.pelvisY).toBeCloseTo(computeGroundPelvisY(pose.phase, DIMS), 9);
  });

  it('is a pure function of (spec, t): identical inputs pose identically', () => {
    const a = locomotionPoseAt(loc, 2.37, DIMS);
    const b = locomotionPoseAt(loc, 2.37, DIMS);
    expect(a).toEqual(b);
  });

  it('yaw faces the authored facing vector', () => {
    const east = locomotionPoseAt(loc, 0, DIMS);
    expect(east.yawRad).toBeCloseTo(0, 9);
    const north = locomotionPoseAt(actorLocomotionSchema.parse({ facing: [0, 0, -1] }), 0, DIMS);
    expect(Math.abs(north.yawRad)).toBeCloseTo(Math.PI / 2, 9);
  });
});
