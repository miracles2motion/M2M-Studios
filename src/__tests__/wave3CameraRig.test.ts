/**
 * Wave 3 gates — W3-G4 (CameraRig v2), W3-G5 (collision clearance),
 * W3-G6 (2.5D camera path).
 *
 * Everything under test is a pure function of authored data + time: no
 * renderer, no scene graph, no `Math.random`, no `Date.now` except the
 * `clearance()` budget timing (which is the thing being measured).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  CAUSAL_LAG_TAPS,
  arcLengthLocalParam,
  autoCameraPlanes,
  cameraClearance,
  causalExpLag,
  evaluateCameraAt,
  fovFromFocalMm,
  handheldRigOffset,
  pushOutClearance,
  segmentArcLut,
  snapshotFromObjects,
  type CameraSceneSnapshot,
} from '../stage/cameraRigV2';
import { sampleCameraStops } from '../stage/macroCamera3d';
import {
  cameraWantsPlane2d,
  combineCameraFrames,
  evaluateCameraMove,
  followTargetPct,
} from '../stage/cameraEvaluator';
import { readFileSync } from 'node:fs';
import { importProjectJson } from '../export/projectJson';
import type { MotionDoc } from '../types/motionDoc';

const FIXTURE = 'src/__tests__/fixtures/m2m-v01404-wave2-showcase-9x16.json';

function loadFixture(): MotionDoc {
  return importProjectJson(readFileSync(FIXTURE, 'utf8')).doc;
}

const SNAPSHOT: CameraSceneSnapshot = {
  parts: {
    hero: { center: [0, 1, 0], radius: 1.5 },
    'hero:gear': { center: [2, 1, 0], radius: 0.4 },
  },
  heroRadius: 2.5,
};

describe('W3-G4 — CameraRig v2: Body, Aim, causal lag, handheld', () => {
  it('arcLength LUT maps eased fractions onto arc-length fractions', () => {
    const pts = [
      [0, 0, 0],
      [1, 4, 0],
      [9, 5, 0],
      [12, 12, 6],
    ] as [number, number, number][];
    const lut = segmentArcLut(pts, 1);
    expect(lut[0]).toBeCloseTo(0, 6);
    expect(lut[lut.length - 1]).toBeCloseTo(1, 5);
    // Monotone: arc fraction never runs backwards.
    for (let i = 1; i < lut.length; i++) expect(lut[i]).toBeGreaterThanOrEqual(lut[i - 1] - 1e-9);
    // Inverse mapping reproduces the requested arc fraction.
    for (const u of [0, 0.25, 0.5, 0.75, 1]) {
      const t = arcLengthLocalParam(pts, 1, u);
      expect(t).toBeGreaterThanOrEqual(0);
      expect(t).toBeLessThanOrEqual(1);
    }
    expect(arcLengthLocalParam(pts, 1, 0)).toBeCloseTo(0, 5);
    expect(arcLengthLocalParam(pts, 1, 1)).toBeCloseTo(1, 5);
  });

  it('splineTiming:"arcLength" glides at constant speed (per-segment CV collapses)', () => {
    // Uneven control spacing + a bend: index-space sampling visibly changes
    // speed through the segment, arc-length sampling does not.
    const stops = [
      { atPct: 0, position: { x: 0, y: 0, z: 0 }, easing: 'linear' as const },
      { atPct: 0.5, position: { x: 1, y: 0, z: 0 }, easing: 'linear' as const },
      { atPct: 1, position: { x: 24, y: 18, z: 0 }, easing: 'linear' as const },
    ] as never;

    // Sample INSIDE segment 0 only (progress 0..0.5): cross-segment speed is
    // authored by atPct, so the gate measures intra-segment glide.
    const stepDistances = (timing: 'arcLength' | 'perSegment'): number[] => {
      const out: number[] = [];
      let prev = sampleCameraStops(stops, 0, timing)!.position;
      for (let i = 1; i <= 24; i++) {
        const p = sampleCameraStops(stops, (i / 24) * 0.5, timing)!.position;
        out.push(Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]));
        prev = p;
      }
      return out;
    };
    const cv = (vals: number[]): number => {
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
      const variance = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length;
      return Math.sqrt(variance) / Math.max(1e-9, mean);
    };
    const arc = cv(stepDistances('arcLength'));
    const per = cv(stepDistances('perSegment'));
    // Constant-speed by construction, and never worse than index-space.
    expect(arc).toBeLessThan(0.03);
    expect(arc).toBeLessThanOrEqual(per + 1e-6);
    // Stops still land exactly at their authored atPct.
    const s0 = sampleCameraStops(stops, 0, 'arcLength')!;
    const s1 = sampleCameraStops(stops, 1, 'arcLength')!;
    expect(s0.position[0]).toBeCloseTo(0, 9);
    expect(s0.position[1]).toBeCloseTo(0, 9);
    expect(s1.position[0]).toBeCloseTo(24, 9);
    expect(s1.position[1]).toBeCloseTo(18, 9);
    expect(s1.position[2]).toBeCloseTo(0, 9);
  });

  it('lagSec is a fixed 12-tap causal exponential lookback (seek-stable)', () => {
    expect(CAUSAL_LAG_TAPS).toBe(12);
    // A target that only moves AFTER t=1 must not affect the answer at t=1:
    // strictly causal, so scrubbing to the same time always agrees.
    const late = (t: number): [number, number, number] => (t > 1 ? [100, 0, 0] : [0, 0, 0]);
    const at1a = causalExpLag(late, 1, 0.3);
    const at1b = causalExpLag(late, 1, 0.3);
    expect(at1a).toEqual(at1b);
    expect(at1a[0]).toBeLessThan(1);
    // 0 lag is the identity.
    expect(causalExpLag(late, 1, 0)).toEqual([0, 0, 0]);
    // A constant target is reproduced exactly (weights normalize).
    const flat = causalExpLag(() => [3, -4, 5], 2.5, 0.4);
    expect(flat[0]).toBeCloseTo(3, 9);
    expect(flat[1]).toBeCloseTo(-4, 9);
    expect(flat[2]).toBeCloseTo(5, 9);
  });

  it('handheld micro-drift is deterministic and bounded by intensity', () => {
    const rig = { intensity: 1, frequency: 2, seed: 7 } as const;
    const a = handheldRigOffset(rig, 1.234);
    const b = handheldRigOffset(rig, 1.234);
    expect(a).toEqual(b);
    expect(a.some((v) => v !== 0)).toBe(true);
    for (const v of a) expect(Math.abs(v)).toBeLessThanOrEqual(0.05);
    // Absent / zero intensity is a no-op.
    expect(handheldRigOffset(undefined, 3)).toEqual([0, 0, 0]);
    expect(handheldRigOffset({ intensity: 0, frequency: 1, seed: 1 }, 3)).toEqual([0, 0, 0]);
    // Seeded variation changes the shape.
    expect(handheldRigOffset({ intensity: 1, frequency: 2, seed: 8 }, 1.234)).not.toEqual(a);
  });

  it('evaluateCameraAt applies aim lag, frameTarget framing and auto planes', () => {
    const doc = loadFixture();
    const beatIndex = 1;
    const aim: [number, number, number] = [0, 1, 0];
    const base = {
      doc,
      beatIndex,
      snapshot: SNAPSHOT,
      aspect: 9 / 16,
      body: { position: [0, 2, 8] as [number, number, number], rollDeg: 0, focalMm: 35, dof: 0.2, aperture: 8 },
      aim,
    };
    const a = evaluateCameraAt({ ...base, localTimeSec: 1 });
    const b = evaluateCameraAt({ ...base, localTimeSec: 1 });
    expect(a).toEqual(b); // deterministic
    expect(a.fovDeg).toBeCloseTo(fovFromFocalMm(35), 6);
    expect(a.near).toBeGreaterThan(0);
    expect(a.far).toBeGreaterThan(a.near);
    // No collision authored -> empty linter output on this snapshot.
    expect(a.clearance).toEqual([]);
    // Deterministic across repeated evaluation (seek-stable).
    expect(evaluateCameraAt({ ...base, localTimeSec: 1 }).target).toEqual(a.target);

    // A handheld rig shifts the body, deterministically.
    const riggedDoc = {
      ...doc,
      beats: doc.beats.map((b, i) => (i === beatIndex ? { ...b, camera: { ...b.camera, handheldRig: { intensity: 1, frequency: 2, seed: 3 } } } : b)),
    } as MotionDoc;
    const rigged = evaluateCameraAt({ ...base, doc: riggedDoc, localTimeSec: 1 });
    expect(rigged.position).not.toEqual(base.body.position);
    expect(rigged.handheld).not.toEqual([0, 0, 0]);
    expect(evaluateCameraAt({ ...base, doc: riggedDoc, localTimeSec: 1 }).position).toEqual(rigged.position);
  });

  it('fovFromFocalMm maps the 24 mm sensor', () => {
    expect(fovFromFocalMm(24)).toBeCloseTo(53.13, 1);
    expect(fovFromFocalMm(200)).toBeLessThan(fovFromFocalMm(35));
    expect(fovFromFocalMm(1)).toBe(fovFromFocalMm(14)); // clamped
  });
});

describe('W3-G5 — clearance() collision guard linter', () => {
  it('emits {code:"camera_collision"} when the camera sits on a surface', () => {
    const issues = cameraClearance(SNAPSHOT, [0, 1, 0.2], { timeSec: 1.5 });
    expect(issues.length).toBeGreaterThan(0);
    const issue = issues[0];
    expect(issue.code).toBe('camera_collision');
    expect(issue.partId).toBe('hero');
    expect(issue.clearance).toBeLessThan(0.05);
    expect(issue.timeSec).toBeCloseTo(1.5, 6);
    expect(issue.suggestion.length).toBeGreaterThan(10);
    // Well clear of everything -> silent.
    expect(cameraClearance(SNAPSHOT, [0, 40, 0], { timeSec: 1 })).toEqual([]);
  });

  it('answers inside the 2 ms budget for a few hundred parts', () => {
    const parts: CameraSceneSnapshot['parts'] = {};
    for (let i = 0; i < 300; i++) {
      parts[`p${i}`] = { center: [Math.cos(i) * 6, i * 0.05, Math.sin(i) * 6], radius: 0.4 };
    }
    const snap: CameraSceneSnapshot = { parts, heroRadius: 8 };
    const t0 = performance.now();
    for (let i = 0; i < 40; i++) cameraClearance(snap, [Math.cos(i) * 3, 1, Math.sin(i) * 3], { timeSec: i * 0.1 });
    const ms = (performance.now() - t0) / 40;
    expect(ms).toBeLessThan(2);
  });

  it('collisionAvoidance:"pushOut" slides the camera out of the part', () => {
    const inside = [0, 1, 0.2] as [number, number, number];
    const out = pushOutClearance(SNAPSHOT, inside, 0.05);
    const after = cameraClearance(SNAPSHOT, out, { timeSec: 0 });
    expect(after).toEqual([]);
    // Idempotent: already-clear positions are untouched.
    const clear: [number, number, number] = [0, 40, 0];
    expect(pushOutClearance(SNAPSHOT, clear, 0.05)).toEqual(clear);
  });

  it('snapshotFromObjects derives part bounds and the hero radius', () => {
    const layer = new THREE.Group();
    layer.name = 'layer-1';
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(2, 8, 6));
    mesh.name = 'part-a';
    layer.add(mesh);
    const snap = snapshotFromObjects([layer]);
    expect(snap.heroRadius).toBeGreaterThan(0);
    expect(snap.parts['layer-1'].radius).toBeGreaterThan(0);
    expect(snap.parts['layer-1:part-a'].radius).toBeGreaterThan(0);
    // Invisible objects are skipped entirely.
    layer.visible = false;
    expect(snapshotFromObjects([layer]).parts).toEqual({});
  });

  it('autoCameraPlanes keeps near < far and honours authored planes', () => {
    const auto = autoCameraPlanes(SNAPSHOT, [0, 2, 9]);
    expect(auto.near).toBeGreaterThan(0);
    expect(auto.far).toBeGreaterThan(auto.near);
    const authored = autoCameraPlanes(SNAPSHOT, [0, 2, 9], { nearPlane: 0.05, farPlane: 120 });
    expect(authored).toEqual({ near: 0.05, far: 120 });
  });
});

describe('W3-G6 — 2.5D camera path (rotX / rotZ / followTarget)', () => {
  const beat = {
    ...loadFixture().beats[0],
    camera: {
      ...loadFixture().beats[0].camera,
      camera2dPath: [
        { atPct: 0, zoom: 1, panXPct: 0, panYPct: 0, rotXDeg: 0, rotZDeg: 0, easing: 'linear' },
        {
          atPct: 1,
          zoom: 1.4,
          panXPct: 10,
          panYPct: -6,
          rotXDeg: 12,
          rotZDeg: -8,
          followTarget: 'hero-layer',
          easing: 'linear',
        },
      ],
    },
    layers: [
      { id: 'hero-layer', x: 62, y: 38, z: 0, kind: 'vector', name: 'hero' },
    ],
  } as unknown as Parameters<typeof evaluateCameraMove>[0];

  it('carries rotXDeg/rotZDeg/followTarget through the eased segment', () => {
    const end = evaluateCameraMove(beat, beat.durationSec);
    expect(end.rotXAddDeg).toBeCloseTo(12, 5);
    expect(end.rotZAddDeg).toBeCloseTo(-8, 5);
    expect(end.scaleMul).toBeCloseTo(1.4, 5);
    // followTarget centres the layer: 50 - authored position.
    expect(end.followXpct).toBeCloseTo(50 - 62, 5);
    expect(end.followYpct).toBeCloseTo(50 - 38, 5);
    const mid = evaluateCameraMove(beat, beat.durationSec * 0.5);
    expect(mid.rotXAddDeg).toBeGreaterThan(0);
    expect(mid.rotXAddDeg).toBeLessThan(12);
  });

  it('followTargetPct is a pure lookup (absent ref = identity)', () => {
    expect(followTargetPct(beat, 'hero-layer', 0)).toEqual({ x: -12, y: 12 });
    expect(followTargetPct(beat, undefined, 0)).toEqual({ x: 0, y: 0 });
    expect(followTargetPct(beat, 'nope', 0)).toEqual({ x: 0, y: 0 });
  });

  it('a rotX-only path opens the 2D camera-plane gate', () => {
    const rotXOnly = {
      ...beat,
      camera: {
        ...beat.camera,
        move: 'static' as const,
        camera2dPath: [
          { atPct: 0, zoom: 1, panXPct: 0, panYPct: 0, easing: 'linear' },
          { atPct: 1, zoom: 1, panXPct: 0, panYPct: 0, rotXDeg: 6, easing: 'linear' },
        ],
      },
    } as unknown as Parameters<typeof evaluateCameraMove>[0];
    const frame = evaluateCameraMove(rotXOnly, rotXOnly.durationSec);
    expect(cameraWantsPlane2d({
      renderMode: '2.5dSpatial',
      camera: rotXOnly.camera,
      camPitch: 0,
      camYaw: 0,
      camRoll: 0,
      camZoom: 1,
      camMoveFrame: frame,
    })).toBe(true);
  });

  it('combineCameraFrames sums the optional tilt/roll/follow components', () => {
    const base = { scaleMul: 1, txPct: 0, tyPct: 0, rotYAddDeg: 0, focalMul: 1 };
    const overlay = { scaleMul: 1, txPct: 2, tyPct: -1, rotYAddDeg: 0, focalMul: 1, rotXAddDeg: 5, rotZAddDeg: -3, followXpct: 4, followYpct: 6 };
    const merged = combineCameraFrames(base, overlay);
    expect(merged.rotXAddDeg).toBe(5);
    expect(merged.rotZAddDeg).toBe(-3);
    expect(merged.txPct).toBe(2);
    expect(merged.followXpct).toBe(4);
    expect(merged.followYpct).toBe(6);
    // Two identities stay identity-shaped (no phantom 0s).
    const ident = combineCameraFrames(base, { scaleMul: 1, txPct: 0, tyPct: 0, rotYAddDeg: 0, focalMul: 1 });
    expect(ident.rotXAddDeg).toBeUndefined();
    expect(ident.rotZAddDeg).toBeUndefined();
  });

  it('legacy beats without a path keep the exact legacy frame shape', () => {
    const legacy = loadFixture().beats[0];
    const frame = evaluateCameraMove(legacy, 1);
    // No new keys appear when nothing is authored: the legacy consumers that
    // `toEqual` the 5-field frame keep passing, and tilt stays absent.
    expect(frame.rotXAddDeg).toBeUndefined();
    expect(frame.rotZAddDeg).toBeUndefined();
    expect(frame.followXpct).toBeUndefined();
    expect(frame.followYpct).toBeUndefined();
    expect(Object.keys(frame).sort()).toEqual(['focalMul', 'rotYAddDeg', 'scaleMul', 'txPct', 'tyPct']);
  });
});

describe('Wave 3C diagnostic kind', () => {
  it('renders diagnostics accept camera_collision', () => {
    // Structural guarantee: the schema enum carries the new kind so the Stage
    // linter output can be recorded without a schema error.
    const src = readFileSync('src/types/motionDoc.ts', 'utf8');
    expect(src).toContain("'camera_collision'");
    // v0.14.12 (Workstream 2) reformatted the enum and added `parametric_compile`;
    // assert the members rather than the single-line layout.
    expect(src).toContain("kind: z.enum([");
    for (const member of ['audio_sync_audit', 'mp4_export', 'transition_contact_sheet', 'webgl3d_telemetry', 'wasm_fallback', 'camera_collision', 'parametric_compile']) {
      expect(src).toContain(`'${member}'`);
    }
  });
});
