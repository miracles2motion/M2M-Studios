import { describe, expect, it } from 'vitest';
import { computeStage3dBaseScale } from '../three/sceneRig3d';
import { resolveAccessibleStagePalette } from '../stageContrast';
import { computeOutgoingBeatExitParams } from '../transitions';
import { isDarkStageMood, motionDocSchema } from '../../types/motionDoc';

describe('Phase A: Compositing, Solid Studio Grounds, Transitions & Aspect-Invariant 3D Framing', () => {
  it('keeps 16:9 base scale intact while scaling 9:16 proportionally to aspect', () => {
    const s169 = computeStage3dBaseScale(62, 1, 16 / 9);
    const s11 = computeStage3dBaseScale(62, 1, 1);
    const s916 = computeStage3dBaseScale(62, 1, 9 / 16);

    expect(s169).toBeCloseTo(0.86, 5);
    expect(s11).toBeCloseTo(0.86, 5);
    expect(s916).toBeCloseTo(0.86 * (9 / 16), 5);
    expect(s916).toBeLessThan(s169);
  });

  it('resolves texture-free solid studioCycloramaWhite and studioCycloramaDark moods', () => {
    const doc = motionDocSchema.parse({
      version: 1,
      title: 'Test',
      format: { aspectRatio: '16:9', fps: 30 },
      beats: [{ id: 'b1', durationSec: 2, layers: [] }],
    });
    doc.background.stageMood = 'studioCycloramaWhite';
    const whitePal = resolveAccessibleStagePalette(doc);
    expect(whitePal.bgBaseHex).toBe('#FFFFFF');
    expect(whitePal.bgGradient).toBe('#FFFFFF');
    expect(whitePal.isDarkStage).toBe(false);
    expect(isDarkStageMood('studioCycloramaWhite')).toBe(false);

    doc.background.stageMood = 'studioCycloramaDark';
    const darkPal = resolveAccessibleStagePalette(doc);
    expect(darkPal.bgBaseHex).toBe('#0B0D12');
    expect(darkPal.bgGradient).toBe('#0B0D12');
    expect(darkPal.isDarkStage).toBe(true);
    expect(isDarkStageMood('studioCycloramaDark')).toBe(true);
  });

  it('fades worldCameraContinuous outgoing overlay cleanly to zero opacity', () => {
    const atEnd = computeOutgoingBeatExitParams('worldCameraContinuous', 1);
    expect(atEnd.opacity).toBe(0);
  });
});
