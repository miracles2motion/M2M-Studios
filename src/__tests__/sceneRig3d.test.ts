import { describe, expect, it } from 'vitest';
import { stageLayerSchema, lightingRigSchema, cameraRigSchema } from '../types/motionDoc';
import { LIGHTING_RIG_PARAMS, ORBIT_RADIUS, resolveCameraPose, resolveLightingRig } from '../stage/three/sceneRig3d';

describe('shared 3D scene rig (Phases 2 and 5)', () => {
  it('keeps the two original lighting rigs at their exact previous numbers', () => {
    // v0.15.0 (B.5): softbox fill deliberately warmed 0.98 -> 1.04 + fillTint '#FFE9D2' (mobile true-colour look); macro rig untouched.
    expect(resolveLightingRig('softboxCyclorama')).toMatchObject({ fillIntensity: 1.04, keyIntensity: 2.05, rimIntensity: 1.15, keyPosition: [1.8, 6.0, 5.6], fillTint: '#FFE9D2' });
    expect(resolveLightingRig('macroKeyLight')).toMatchObject({ fillIntensity: 0.38, keyIntensity: 2.85, rimIntensity: 1.55, keyPosition: [1.6, 6.4, 5.2] });
  });

  it('accepts the two new lighting rigs and rejects unknown ones', () => {
    expect(lightingRigSchema.safeParse('neonEdge').success).toBe(true);
    expect(lightingRigSchema.safeParse('flatCatalog').success).toBe(true);
    expect(lightingRigSchema.safeParse('customShader').success).toBe(false);
  });

  it('gives neon edge a stronger accent rim than the default rig', () => {
    expect(LIGHTING_RIG_PARAMS.neonEdge.rimIntensity).toBeGreaterThan(LIGHTING_RIG_PARAMS.softboxCyclorama.rimIntensity);
    expect(LIGHTING_RIG_PARAMS.neonEdge.rimTint).toBe('accent');
    expect(LIGHTING_RIG_PARAMS.flatCatalog.rimIntensity).toBe(0);
  });

  it('falls back to the default rig for an undefined value', () => {
    expect(resolveLightingRig(undefined)).toEqual(LIGHTING_RIG_PARAMS.softboxCyclorama);
  });

  it('keeps the orbit pose identical to the previous inline math when no spline is given', () => {
    const pose = resolveCameraPose({ camPitchDeg: 0, camYawDeg: 0, camRollDeg: 0, localProgress: 0.5 });
    expect(pose.position[0]).toBeCloseTo(0, 6);
    expect(pose.position[1]).toBeCloseTo(0, 6);
    expect(pose.position[2]).toBeCloseTo(ORBIT_RADIUS, 6);
    expect(pose.up[1]).toBeCloseTo(1, 6);
    expect(pose.backgroundPosition[2]).toBe(ORBIT_RADIUS);
  });

  it('follows a spline from its first point at progress 0 to its last point at progress 1', () => {
    const points = [{ x: -3, y: 1, z: 6 }, { x: 0, y: 2, z: 7 }, { x: 3, y: 1, z: 6 }];
    const start = resolveCameraPose({ camPitchDeg: 0, camYawDeg: 0, camRollDeg: 0, splinePoints: points, localProgress: 0 });
    const end = resolveCameraPose({ camPitchDeg: 0, camYawDeg: 0, camRollDeg: 0, splinePoints: points, localProgress: 1 });
    expect(start.position[0]).toBeCloseTo(-3, 4);
    expect(end.position[0]).toBeCloseTo(3, 4);
    const mid = resolveCameraPose({ camPitchDeg: 0, camYawDeg: 0, camRollDeg: 0, splinePoints: points, localProgress: 0.5 });
    expect(mid.position[1]).toBeGreaterThan(1);
  });

  it('is deterministic for the same progress (safe for random seeks and export)', () => {
    const points = [{ x: -2, y: 0, z: 5 }, { x: 2, y: 0, z: 5 }];
    const a = resolveCameraPose({ camPitchDeg: 0, camYawDeg: 0, camRollDeg: 0, splinePoints: points, localProgress: 0.37 });
    const b = resolveCameraPose({ camPitchDeg: 0, camYawDeg: 0, camRollDeg: 0, splinePoints: points, localProgress: 0.37 });
    expect(a).toEqual(b);
  });

  it('clamps out-of-range progress onto the spline ends', () => {
    const points = [{ x: -2, y: 0, z: 5 }, { x: 2, y: 0, z: 5 }];
    expect(resolveCameraPose({ camPitchDeg: 0, camYawDeg: 0, camRollDeg: 0, splinePoints: points, localProgress: 4 }).position[0]).toBeCloseTo(2, 4);
    expect(resolveCameraPose({ camPitchDeg: 0, camYawDeg: 0, camRollDeg: 0, splinePoints: points, localProgress: -4 }).position[0]).toBeCloseTo(-2, 4);
  });

  it('validates camera spline points: 2 to 8 points, each within -500..500 (v0.15.02)', () => {
    const ok = cameraRigSchema.safeParse({ splinePoints: [{ x: 0, y: 0, z: 5 }, { x: 1, y: 0, z: 5 }] });
    expect(ok.success).toBe(true);
    expect(cameraRigSchema.safeParse({ splinePoints: [{ x: 0, y: 0, z: 5 }] }).success).toBe(false);
    expect(cameraRigSchema.safeParse({ splinePoints: [{ x: 501, y: 0, z: 5 }, { x: 0, y: 0, z: 5 }] }).success).toBe(false);
    expect(cameraRigSchema.parse({}).splinePoints).toBeUndefined();
    expect(stageLayerSchema).toBeDefined();
  });
});
