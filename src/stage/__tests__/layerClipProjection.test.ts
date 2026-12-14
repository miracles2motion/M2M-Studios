import { describe, expect, it } from 'vitest';
import { stageLayerSchema } from '../../types/motionDoc';
import { evaluateMotionLayer } from '../motionEvaluator';
import { layerCornerRadius, layerMaskCss, layerMaskSvg } from '../layerClip';
import { layerProjectionActive, projectLayerPoint } from '../layerProjection';

const layer = (extra: Record<string, unknown> = {}) => stageLayerSchema.parse({ id: 'l', kind: 'text', text: 'Clip', ...extra });

describe('2D frame clipping and 3D transforms', () => {
  it('uses static/keyframed cornerRadiusPx and preserves glass corner fallback', () => {
    expect(layerCornerRadius(layer({ cornerRadiusPx: 120 }))).toBe(120);
    expect(layerCornerRadius(layer({ glassmorphic: { cornerRadius: 22 } }))).toBe(22);
    const animated = layer({ cornerRadiusPx: 10, motionKeyframes: [{ id: 'c1', channel: 'cornerRadiusPx', timeSec: 0, value: 10 }, { id: 'c2', channel: 'cornerRadiusPx', timeSec: 1, value: 100 }] });
    expect(evaluateMotionLayer(animated, 0.5, [animated], new Set(), 9 / 16).cornerRadiusPx).toBeCloseTo(55);
  });

  it('scales vector frame masks to a viewBox and supports inversion', () => {
    const base = layer({ clipContent: true, vectorViewBox: '-10 -20 100 200', vectorClipPathData: 'M 0 0 L 50 0 L 50 50 Z' });
    expect(layerMaskSvg(base)).toContain('viewBox="-10 -20 100 200"');
    expect(layerMaskCss(base).maskImage).toContain('data:image/svg+xml');
    expect(layerMaskSvg({ ...base, vectorMaskMode: 'inverted' })).toContain('M -10 -20 H 90 V 180 H -10 Z');
    expect(layerMaskSvg({ ...base, clipContent: false })).toBeUndefined();
  });

  it('evaluates static and keyframed 2D rotations and perspective', () => {
    const staticLayer = layer({ rot3dX: 35, rot3dY: -20, perspectivePx: 420 });
    expect(layerProjectionActive(staticLayer)).toBe(true);
    expect(evaluateMotionLayer(staticLayer, 0, [staticLayer], new Set(), 9 / 16).rot3dX).toBe(35);
    const animated = layer({ motionKeyframes: [{ id: 'p1', channel: 'perspectivePx', timeSec: 0, value: 200 }, { id: 'p2', channel: 'perspectivePx', timeSec: 1, value: 800 }] });
    expect(evaluateMotionLayer(animated, 0.5, [animated], new Set(), 9 / 16).perspectivePx).toBeCloseTo(500);
    const point = projectLayerPoint(10, 20, { rot3dX: 45, rot3dY: 0, rot3dZ: 0, zDepth: 0, perspectivePx: 400 });
    expect(point.x).not.toBe(10);
    expect(point.y).not.toBe(20);
  });
});
