import { describe, expect, it } from 'vitest';
import { stageLayerSchema } from '../types/motionDoc';
import { resolveTextLayerColor } from '../stage/stageContrast';
import { BUILTIN_RIGS, buildRigLayers } from '../ai/rigLibrary';
import { aspectRatioValue } from '../types/motionDoc';

/**
 * Regression guards for the v0.08.30 render post-mortem. Each test locks behaviour that the
 * post-mortem reported as broken and that the current code already handles.
 */
describe('v0.08.30 post-mortem regression guards', () => {
  it('Fix 1: an explicit customColor is returned literally, never darkened by stage mood', () => {
    const palette = { fgPrimary: '#111111', fgSecondary: '#333333', fgAccent: '#6A3FD0' };
    expect(resolveTextLayerColor({ colorTone: 'custom', customColor: '#FFFFFF' }, palette)).toBe('#FFFFFF');
    expect(resolveTextLayerColor({ colorTone: 'custom', customColor: '#5A5570' }, palette)).toBe('#5A5570');
  });

  it('Fix 2a: rig parts may shrink to the 0.5% floor instead of inflating to 8%', () => {
    expect(stageLayerSchema.parse({ id: 'glint', kind: 'rig_part', widthPct: 0.5 }).widthPct).toBe(0.5);
    expect(stageLayerSchema.safeParse({ id: 'tiny', kind: 'rig_part', widthPct: 0.4 }).success).toBe(false);
  });

  it('Fix 2b: rig joint offsets are square on 16:9, so characters keep their proportions', () => {
    const def = BUILTIN_RIGS.find((r) => r.id === 'soft-character') ?? BUILTIN_RIGS[0];
    const at = (aspectRatio: '1:1' | '16:9') => buildRigLayers('b1', def, { x: 50, y: 50, widthPct: 20, aspectRatio, name: 'Pom' });
    const square = at('1:1');
    const wide = at('16:9');
    const jointOf = (layers: ReturnType<typeof at>, id: string) => layers.find((l) => l.kind === 'rig_joint' && l.rigJointId === id)!;
    const anchor1 = square.find((l) => l.kind === 'rig_anchor')!;
    const anchor2 = wide.find((l) => l.kind === 'rig_anchor')!;
    const joint = def.joints.find((j) => j.parentId)!.id;
    const sqDx = jointOf(square, joint).x - anchor1.x;
    const sqDy = jointOf(square, joint).y - anchor1.y;
    const wdDx = jointOf(wide, joint).x - anchor2.x;
    const wdDy = jointOf(wide, joint).y - anchor2.y;
    // Horizontal stays put; vertical grows by W/H, so a square rig unit is the same size in pixels.
    expect(wdDx).toBeCloseTo(sqDx, 4);
    expect(wdDy / sqDy).toBeCloseTo(16 / 9, 2);
    // The scale factor itself comes from the shared aspect source, pinned exactly so a drift is caught.
    expect(aspectRatioValue('16:9')).toBeCloseTo(16 / 9, 6);
    expect(aspectRatioValue('1:1')).toBeCloseTo(1, 6);
  });

  it('Fix 3: heightScale floor is 0.1 and vectorCornerRadius is documented in viewBox space', () => {
    expect(stageLayerSchema.safeParse({ id: 'b', kind: 'vector', heightScale: 0.1 }).success).toBe(true);
    expect(stageLayerSchema.safeParse({ id: 'b', kind: 'vector', heightScale: 0.05 }).success).toBe(false);
  });
});
