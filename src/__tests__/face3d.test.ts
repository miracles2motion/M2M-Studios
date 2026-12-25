/**
 * Layer 2 (v0.14.19) — curved face3d decal (`face3d.ts`).
 *
 * Contract: spec-format state key, cue-window resolution (expression / blink
 * / gaze from `mouthCues`), state-keyed redraw cache, headless 1×1
 * DataTexture fallback when no 2D canvas exists (jsdom has none), and the
 * outline-skip flag on the decal shell.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  createFace3dShell,
  createFace3dTexture,
  face3dStateKey,
  getFaceCueAt,
  type Face3dState,
} from '../stage/three/face3d';
import type { RigFaceConfig } from '../types/motionDoc';

const baseState: Face3dState = {
  style: 'animeSharp',
  mouthShape: 'rest',
  blink: false,
  expression: 'neutral',
  lookX: 0,
  lookY: 0,
};

describe('face3dStateKey — spec redraw key', () => {
  it('formats style|mouth|blink|expression|lookX|lookY with 2dp gaze', () => {
    expect(face3dStateKey(baseState)).toBe('animeSharp|rest|0|neutral|0.00|0.00');
    expect(face3dStateKey({ ...baseState, blink: true, lookX: 0.5, lookY: -0.25, expression: 'glow', mouthShape: 'open' }))
      .toBe('animeSharp|open|1|glow|0.50|-0.25');
  });

  it('is stable for sub-0.01 gaze jitter (no repaint churn)', () => {
    const a = face3dStateKey({ ...baseState, lookX: 0.341 });
    const b = face3dStateKey({ ...baseState, lookX: 0.344 });
    expect(a).toBe(b);
  });
});

describe('getFaceCueAt — cue windows drive expression/gaze', () => {
  const rig = {
    defaultExpression: 'focused',
    mouthCues: [
      { start: 0.5, end: 1.0, shape: 'open', expression: 'glow', lookX: 0.4 },
      { start: 1.0, end: 1.2, shape: 'closed', blink: true, lookY: -0.5 },
    ],
  } as unknown as RigFaceConfig;

  it('falls back to the rig default outside cue windows', () => {
    expect(getFaceCueAt(rig, 0.2)).toEqual({ expression: 'focused', blinkOverride: undefined, lookX: 0, lookY: 0 });
    expect(getFaceCueAt(undefined, 0.7).expression).toBe('neutral');
  });

  it('reads expression/gaze/blink inside their half-open windows', () => {
    expect(getFaceCueAt(rig, 0.75)).toMatchObject({ expression: 'glow', lookX: 0.4 });
    expect(getFaceCueAt(rig, 1.1)).toMatchObject({ blinkOverride: true, lookY: -0.5 });
    // window end is exclusive: t = 1.0 belongs to the blink cue, not the glow cue
    expect(getFaceCueAt(rig, 1.0).blinkOverride).toBe(true);
  });
});

describe('createFace3dTexture — headless safety + redraw cache', () => {
  it('falls back to a 1×1 transparent DataTexture without a 2D canvas', () => {
    const handle = createFace3dTexture(baseState);
    expect(handle.texture).toBeInstanceOf(THREE.DataTexture);
    expect(handle.texture.image).toMatchObject({ width: 1, height: 1 });
    // no canvas → never reports a repaint, never throws
    expect(handle.update({ ...baseState, mouthShape: 'wide' })).toBe(false);
    expect(() => handle.dispose()).not.toThrow();
    expect(() => handle.dispose()).not.toThrow(); // idempotent
  });

  it('shell hugs the +X front, skips outlines, and writes no depth', () => {
    const handle = createFace3dTexture(baseState);
    const shell = createFace3dShell(0.16, handle);
    expect(shell.name).toBe('face3d-shell');
    expect(shell.userData.skipOutline).toBe(true);
    const mat = shell.material as THREE.MeshBasicMaterial;
    expect(mat.depthWrite).toBe(false);
    expect(mat.transparent).toBe(true);
    // geometry spans the front hemisphere only (phi centred on π = +X):
    // every vertex stays on the +X side of the head centre
    shell.geometry.computeBoundingBox();
    const box = shell.geometry.boundingBox!;
    expect(box.max.x).toBeGreaterThan(0.1); // reaches toward the +X front pole
    expect(box.min.x).toBeGreaterThan(0.05); // never wraps to the back hemisphere
    handle.dispose();
  });
});
