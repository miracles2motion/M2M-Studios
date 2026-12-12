import { describe, expect, it } from 'vitest';
import { explodeOffset, hasPartKinematics, hingeAngleRad, translateOffset, windowProgress } from '../stage/three/partKinematics';

describe('partKinematics — legacy safety', () => {
  it('returns the identity when no channel is set', () => {
    expect(hingeAngleRad(undefined, 0.5)).toBe(0);
    expect(translateOffset(undefined, 0.5)).toEqual([0, 0, 0]);
    expect(explodeOffset(undefined, 0.5, [1, 2, 3])).toEqual([0, 0, 0]);
  });

  it('reports whether a part has any kinematics', () => {
    expect(hasPartKinematics({})).toBe(false);
    expect(hasPartKinematics({ hinge: { axis: 'y', angleDeg: 90 } })).toBe(true);
  });
});

describe('partKinematics — window progress', () => {
  it('holds at zero before the window and one after it', () => {
    expect(windowProgress(0.1, 0.5, 1)).toBe(0);
    expect(windowProgress(1, 0.5, 1)).toBe(1);
  });

  it('eases through the middle of the window', () => {
    expect(windowProgress(0.75, 0.5, 1)).toBeCloseTo(0.5, 5);
  });

  it('treats a zero-width window as a step', () => {
    expect(windowProgress(0.4, 0.5, 0.5)).toBe(0);
    expect(windowProgress(0.6, 0.5, 0.5)).toBe(1);
  });
});

describe('partKinematics — hinge', () => {
  it('swings from zero to the authored angle', () => {
    const hinge = { axis: 'y' as const, angleDeg: 90 };
    expect(hingeAngleRad(hinge, 0)).toBeCloseTo(0, 5);
    expect(hingeAngleRad(hinge, 1)).toBeCloseTo(Math.PI / 2, 5);
  });

  it('respects a delayed window', () => {
    const hinge = { axis: 'x' as const, angleDeg: 180, startProgress: 0.5, endProgress: 1 };
    expect(hingeAngleRad(hinge, 0.25)).toBe(0);
    expect(hingeAngleRad(hinge, 1)).toBeCloseTo(Math.PI, 5);
  });
});

describe('partKinematics — translate', () => {
  it('slides along the chosen axis only', () => {
    const slide = { axis: 'z' as const, distance: 2 };
    expect(translateOffset(slide, 1)).toEqual([0, 0, 2]);
  });

  it('slides backwards for a negative distance', () => {
    expect(translateOffset({ axis: 'x' as const, distance: -1 }, 1)).toEqual([-1, 0, 0]);
  });
});

describe('partKinematics — explode', () => {
  it('pushes each part outward along its own direction', () => {
    const delta = explodeOffset({ distance: 1 }, 1, [1, 0, 0]);
    expect(delta[0]).toBeCloseTo(1, 5);
    expect(delta[1]).toBeCloseTo(0, 5);
  });

  it('moves every part the same distance, so the group opens evenly', () => {
    const near = explodeOffset({ distance: 1 }, 1, [0.5, 0, 0]);
    const far = explodeOffset({ distance: 1 }, 1, [2, 0, 0]);
    expect(Math.hypot(...near)).toBeCloseTo(1, 5);
    expect(Math.hypot(...far)).toBeCloseTo(1, 5);
  });

  it('lifts a part sitting exactly on the centre instead of pinning it', () => {
    const delta = explodeOffset({ distance: 1 }, 1, [0, 0, 0]);
    expect(delta).toEqual([0, 1, 0]);
  });

  it('does nothing before the explode window opens', () => {
    expect(explodeOffset({ distance: 1, startProgress: 0.5 }, 0.2, [1, 1, 1])).toEqual([0, 0, 0]);
  });
});
