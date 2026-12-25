/**
 * Ink-Story-Shorts Phase 3 — travelling camera presets compiled into the
 * unified CameraStop[] pipeline.
 *
 * The contract: every preset emits a schema-valid, strictly increasing stop
 * ladder that lands exactly on its authored final pose, survives a nonzero
 * beat start (`beat[0].t > 0`) without NaN, and never introduces a second
 * camera system — `beat.camera.splineStops` keeps precedence.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  beatNodeObjectSchema,
  cameraStopListIssue,
  cameraStopSchema,
  type BeatNode,
} from '../types/motionDoc';
import {
  compileInkCameraPreset,
  evaluateBeatLandingError,
  INK_CAMERA_PRESETS,
  isCameraMovePreset,
  resetInkCameraPresetWarnings,
} from '../stage/inkCameraPresets';
import { resolveBeatCameraStops } from '../stage/three/cameraStops3d';

const beat = (camera: Record<string, unknown>, durationSec = 2.4): BeatNode =>
  beatNodeObjectSchema.parse({ id: 'b1', durationSec, layers: [], camera }) as BeatNode;

const worldLimitOk = (v: number) => Number.isFinite(v) && v >= -12 && v <= 12;

describe('compileInkCameraPreset — every preset is schema-valid and lands', () => {
  it('exposes all 11 preset names', () => {
    expect(INK_CAMERA_PRESETS).toHaveLength(11);
    for (const name of INK_CAMERA_PRESETS) expect(isCameraMovePreset(name)).toBe(true);
    expect(isCameraMovePreset('nope')).toBe(false);
  });

  it.each(INK_CAMERA_PRESETS)('%s emits a strictly increasing, in-bounds stop ladder', (preset) => {
    const stops = compileInkCameraPreset(preset, {});
    expect(stops.length).toBeGreaterThanOrEqual(2);
    expect(cameraStopListIssue(stops)).toBeUndefined();

    let prev = -Infinity;
    for (const stop of stops) {
      expect(Number.isFinite(stop.atPct)).toBe(true);
      expect(stop.atPct).toBeGreaterThan(prev);
      expect(stop.atPct).toBeGreaterThanOrEqual(0);
      expect(stop.atPct).toBeLessThanOrEqual(1);
      prev = stop.atPct;

      expect(worldLimitOk(stop.position.x)).toBe(true);
      expect(worldLimitOk(stop.position.y)).toBe(true);
      expect(worldLimitOk(stop.position.z)).toBe(true);
      expect(stop.lookAt).toBeDefined();
      expect(worldLimitOk(stop.lookAt!.x)).toBe(true);
      expect(worldLimitOk(stop.lookAt!.y)).toBe(true);
      expect(worldLimitOk(stop.lookAt!.z)).toBe(true);

      // Round-trips through the authored schema (bounds are enforced there).
      expect(cameraStopSchema.safeParse(stop).success).toBe(true);
    }
  });

  it.each(INK_CAMERA_PRESETS)('%s lands exactly on its final stop', (preset) => {
    const stops = compileInkCameraPreset(preset, {});
    const err = evaluateBeatLandingError({ stops });
    expect(err.posError).toBeLessThanOrEqual(0.01);
    expect(err.lookError).toBeLessThanOrEqual(0.01);
    expect(err.ok).toBe(true);
  });

  it.each(INK_CAMERA_PRESETS)('%s is a pure function of (preset, ctx)', (preset) => {
    const ctx = { target: { x: 1, y: 0.5, z: -1 }, subjectHeight: 1.6, focalMm: 40 };
    expect(compileInkCameraPreset(preset, ctx)).toEqual(compileInkCameraPreset(preset, ctx));
  });
});

describe('compileInkCameraPreset — beat[0].t > 0 (nonzero start)', () => {
  it.each(INK_CAMERA_PRESETS)('%s stays finite and strictly increasing with t0 > 0', (preset) => {
    const stops = compileInkCameraPreset(preset, { t0: 1.6, durationSec: 4 });
    expect(stops.length).toBeGreaterThanOrEqual(2);
    let prev = -Infinity;
    for (const stop of stops) {
      const nums = [
        stop.atPct,
        stop.position.x, stop.position.y, stop.position.z,
        stop.lookAt!.x, stop.lookAt!.y, stop.lookAt!.z,
        stop.focalLengthMm!, stop.rollDeg!,
      ];
      for (const n of nums) expect(Number.isFinite(n)).toBe(true);
      expect(stop.atPct).toBeGreaterThan(prev);
      prev = stop.atPct;
    }
    // The move starts partway into the beat and still reaches 1.
    expect(stops[0].atPct).toBeCloseTo(0.4, 6);
    expect(stops[stops.length - 1].atPct).toBe(1);
    expect(cameraStopListIssue(stops)).toBeUndefined();
  });

  it('degrades to a plain 0..1 ladder for missing/absurd time bases', () => {
    expect(compileInkCameraPreset('ORBIT', { t0: Number.NaN, durationSec: 4 })[0].atPct).toBe(0);
    expect(compileInkCameraPreset('ORBIT', { t0: 2, durationSec: Number.NaN })[0].atPct).toBe(0);
    expect(compileInkCameraPreset('ORBIT', { t0: -1, durationSec: 2 })[0].atPct).toBe(0);
    // t0 past the beat is clamped so the ladder can never collapse.
    const late = compileInkCameraPreset('ORBIT', { t0: 99, durationSec: 2 });
    expect(late[0].atPct).toBeCloseTo(0.9, 6);
    expect(cameraStopListIssue(late)).toBeUndefined();
  });
});

describe('TOPDOWN_GRAPHIC — overhead framing stays safe', () => {
  it('keeps elevation above the 52° overhead-swap threshold at every stop', () => {
    for (const stop of compileInkCameraPreset('TOPDOWN_GRAPHIC', {})) {
      const dy = stop.position.y - stop.lookAt!.y;
      const horizontal = Math.hypot(stop.position.x - stop.lookAt!.x, stop.position.z - stop.lookAt!.z);
      const elevationDeg = (Math.atan2(dy, horizontal) * 180) / Math.PI;
      expect(elevationDeg).toBeGreaterThanOrEqual(52);
    }
  });

  it('never aims straight down (view vector stays off the world up axis)', () => {
    for (const preset of ['TOPDOWN_GRAPHIC', 'TOPDOWN_SPIN_ROLL'] as const) {
      for (const stop of compileInkCameraPreset(preset, {})) {
        const d = [
          stop.position.x - stop.lookAt!.x,
          stop.position.y - stop.lookAt!.y,
          stop.position.z - stop.lookAt!.z,
        ];
        const len = Math.hypot(d[0], d[1], d[2]);
        expect(len).toBeGreaterThan(0);
        const n = d.map((v) => v / len);
        // up x view — zero length would mean a degenerate lookAt basis.
        const crossLen = Math.hypot(1 * n[2] - 0 * n[1], 0 * n[0] - 0 * n[2], 0 * n[1] - 1 * n[0]);
        expect(crossLen).toBeGreaterThan(0.05);
      }
    }
  });
});

describe('compileInkCameraPreset — unknown names warn once and never throw', () => {
  it('returns [] and logs a single warning per unknown name', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    resetInkCameraPresetWarnings();
    expect(compileInkCameraPreset('NOT_A_REAL_PRESET')).toEqual([]);
    expect(compileInkCameraPreset('NOT_A_REAL_PRESET')).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('NOT_A_REAL_PRESET');
    warn.mockRestore();
    resetInkCameraPresetWarnings();
  });
});

describe('resolveBeatCameraStops — splineStops always wins over movePreset', () => {
  it('uses authored splineStops when both are present', () => {
    const authored = [
      { atPct: 0, position: { x: 0, y: 1, z: 5 }, lookAt: { x: 0, y: 0, z: 0 } },
      { atPct: 1, position: { x: 0, y: 1, z: 3 }, lookAt: { x: 0, y: 0, z: 0 } },
    ];
    const stops = resolveBeatCameraStops(beat({ movePreset: 'ORBIT', splineStops: authored }));
    expect(stops).toHaveLength(2);
    expect(stops![0].position.z).toBe(5);
  });

  it('compiles movePreset when splineStops is absent', () => {
    const stops = resolveBeatCameraStops(beat({ movePreset: 'PUSH_INTO' }));
    expect(stops).toBeDefined();
    expect(stops!.length).toBeGreaterThanOrEqual(2);
    expect(cameraStopListIssue(stops!)).toBeUndefined();
  });

  it('returns undefined when neither is present (legacy pose untouched)', () => {
    expect(resolveBeatCameraStops(beat({}))).toBeUndefined();
  });

  it('ignores an unparseable preset name rather than throwing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    resetInkCameraPresetWarnings();
    // Bypass Zod (the enum rejects it at parse time) to exercise the runtime guard.
    const b = beat({});
    (b.camera as { movePreset?: string }).movePreset = 'TOTALLY_MADE_UP';
    expect(resolveBeatCameraStops(b)).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
    resetInkCameraPresetWarnings();
  });
});
