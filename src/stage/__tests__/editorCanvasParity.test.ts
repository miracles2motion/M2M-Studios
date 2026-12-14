import { describe, expect, it } from 'vitest';
import { stageLayerSchema } from '../../types/motionDoc';
import { editorLayerTransform, resolveEditorLayerProjection } from '../layerProjection';
import { fitStageFrame } from '../stageFrameFit';
import { resolveEditorBeatTime } from '../stageTime';
import { evaluateMotionLayer } from '../motionEvaluator';
import { isProceduralForegroundAssembly, model3dHasRenderableSource } from '../three/renderPlanes3d';
import { isProceduralForegroundAssembly as rendererAssembly } from '../three/proceduralForeground3d';

const layer = (extra: Record<string, unknown> = {}) => stageLayerSchema.parse({ id: 'card', kind: 'vector', ...extra });
const pose = { dxPx: 0, dyPx: 0, scale: 1, rotationDeg: -12 };

describe('editor canvas parity', () => {
  it('keeps the initial beat pose but follows explicit scrubbing and pausing at any frame', () => {
    expect(resolveEditorBeatTime(2.2, 0, 0, false)).toBeCloseTo(1.21);
    expect(resolveEditorBeatTime(2.2, 3, 3, false)).toBeCloseTo(1.21);
    expect(resolveEditorBeatTime(2.2, 3, 3, true)).toBe(0);
    expect(resolveEditorBeatTime(2.2, 3, 4.1, true)).toBeCloseTo(1.1);
    expect(resolveEditorBeatTime(2.2, 3, 8, true)).toBe(2.2);
    expect(resolveEditorBeatTime(2.2, 3, 1, true)).toBe(0);
  });

  it('keeps legacy flat artwork flat while preserving its ordinary rotation and stacking', () => {
    const card = layer({ z: 120, rot3dX: 6, rot3dY: -14 });
    expect(resolveEditorLayerProjection(card)).toMatchObject({ rot3dX: 0, rot3dY: 0, zDepth: 0 });
    expect(editorLayerTransform(card, pose)).toBe('translate(-50%, -50%) translate(0.0px, 0.0px) scale(1.000) rotate(-12.0deg)');
    expect(editorLayerTransform(layer({ z: -120 }), pose)).not.toContain('translate3d');
    expect(editorLayerTransform(layer({ z: 120 }), pose)).toBe(editorLayerTransform(layer({ z: -120 }), pose));
  });

  it('does not treat parent stacking or ordinary parent rotation as child perspective', () => {
    const parent = layer({ id: 'parent', z: 80, motionKeyframes: [
      { id: 'start', channel: 'rotationDeg', timeSec: 0, value: 0 },
      { id: 'end', channel: 'rotationDeg', timeSec: 2, value: 20 },
    ] });
    const child = layer({ id: 'child', parentLayerId: 'parent', z: 20, rot3dX: 6, rot3dY: -14 });
    const siblings = [parent, child];
    const evaluated = evaluateMotionLayer(child, 1, siblings);
    expect(evaluated.zDepth).toBe(20);
    expect(evaluated.rot3dZ).toBe(10);
    expect(resolveEditorLayerProjection(evaluated, child, siblings)).toMatchObject({ rot3dX: 0, rot3dY: 0, rot3dZ: 0, zDepth: 0 });
    expect(editorLayerTransform(evaluated, { ...pose, rotationDeg: evaluated.rotationDeg }, child, siblings)).toContain('rotate(10.0deg)');
    expect(editorLayerTransform(evaluated, { ...pose, rotationDeg: evaluated.rotationDeg }, child, siblings)).not.toContain('rotateZ');
    const explicit = layer({ id: 'explicit', parentLayerId: 'parent', z: 20, rot3dX: 6, rot3dY: -14, zDepth: 20 });
    expect(resolveEditorLayerProjection(explicit, explicit, [parent, explicit])).toMatchObject({ rot3dX: 6, rot3dY: -14, zDepth: 20 });
  });

  it('preserves authored static and keyframed 2D perspective, including the legacy values when explicitly used', () => {
    const authored = layer({ rot3dX: 35, rot3dY: -20, perspectivePx: 420 });
    expect(editorLayerTransform(authored, pose)).toContain('perspective(420px)');
    expect(editorLayerTransform(authored, pose)).toContain('rotateX(35.0deg) rotateY(-20.0deg)');
    const keyed = layer({ rot3dX: 6, rot3dY: -14, motionKeyframes: [{ id: 'tilt', channel: 'rot3dY', timeSec: 1, value: -14 }] });
    expect(resolveEditorLayerProjection(keyed)).toMatchObject({ rot3dX: 6, rot3dY: -14 });
    expect(resolveEditorLayerProjection(layer({ rot3dX: 6, rot3dY: -14, zDepth: 20 }))).toMatchObject({ rot3dX: 6, rot3dY: -14, zDepth: 20 });
    expect(resolveEditorLayerProjection(layer({ rot3dX: 6, rot3dY: -14, perspectivePx: 420 }))).toMatchObject({ rot3dX: 6, rot3dY: -14 });
  });

  it('keeps a missing model slot flat but does not suppress actual 3D geometry or uploads', () => {
    const missing = layer({ kind: 'model3d', assembly3d: 'CustomGlb', rot3dX: 20, rot3dY: -30, zDepth: 10 });
    expect(model3dHasRenderableSource(missing)).toBe(false);
    expect(resolveEditorLayerProjection(missing)).toMatchObject({ rot3dX: 0, rot3dY: 0, zDepth: 0 });
    const procedural = layer({ kind: 'model3d', assembly3d: 'Primitive3D', rot3dX: 6, rot3dY: -14 });
    expect(model3dHasRenderableSource(procedural)).toBe(true);
    expect(resolveEditorLayerProjection(procedural)).toMatchObject({ rot3dX: 6, rot3dY: -14 });
    const uploaded = layer({ kind: 'model3d', assembly3d: 'CustomGlb', glbDataUrl: 'data:model/gltf-binary;base64,AAAA', rot3dX: 20 });
    expect(model3dHasRenderableSource(uploaded)).toBe(true);
    expect(resolveEditorLayerProjection(uploaded).rot3dX).toBe(20);
    expect(model3dHasRenderableSource(layer({ kind: 'model3d', assembly3d: 'Sheet3D' }))).toBe(true);
    for (const assembly of ['CustomGlb', 'Primitive3D', 'VoxelSwarm3D', 'Extrude3D', 'Sheet3D', 'Lathe3D', 'Tube3D', 'CSG3D', 'Text3D', 'Asset3D', 'Scene3D', 'Group3D', 'ShaderStage3D'] as const) {
      expect(isProceduralForegroundAssembly(assembly)).toBe(rendererAssembly(assembly));
    }
    expect(isProceduralForegroundAssembly(undefined)).toBe(rendererAssembly(undefined));
  });

  it('fits phone and desktop frames to the exact output ratio without independent rounding', () => {
    for (const [width, height, ratio, compact] of [[390, 520, 16 / 9, true], [360, 640, 9 / 16, true], [980, 1800, 16 / 9, false], [1440, 800, 4 / 3, false]] as const) {
      const size = fitStageFrame(width, height, ratio, compact);
      expect(size.w / size.h).toBeCloseTo(ratio, 10);
      expect(size.w).toBeLessThanOrEqual(width - (compact ? 8 : 44));
      expect(size.h).toBeLessThanOrEqual(height - (compact ? 6 : 26));
    }
    expect(fitStageFrame(390, 520, 16 / 9, true).w).toBe(382);
    expect(fitStageFrame(100, 50, 1, true)).toEqual({ w: 44, h: 44 });
  });
});
