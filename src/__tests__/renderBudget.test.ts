import { describe, expect, it } from 'vitest';
import { estimateRenderBudget } from '../export/renderBudget';
import { motionDocSchema, type MotionDoc } from '../types/motionDoc';

function doc(layers: unknown[], overrides: Record<string, unknown> = {}): MotionDoc {
  return motionDocSchema.parse({
    title: 'budget test',
    format: { aspectRatio: '16:9', fps: 30, resolutionTier: '1080p' },
    beats: [{ id: 'b1', role: 'hook', durationSec: 4, layers }],
    ...overrides,
  });
}

const textLayer = { id: 't1', kind: 'text', name: 'Title', text: 'Hello' };

describe('renderBudget — shape of the estimate', () => {
  it('reports the resolution and frame count', () => {
    const estimate = estimateRenderBudget(doc([textLayer]));
    expect(estimate.width).toBe(1920);
    expect(estimate.height).toBe(1080);
    expect(estimate.fps).toBe(30);
    expect(estimate.totalFrames).toBe(120);
  });

  it('scales the estimate with the resolution tier', () => {
    const hd = estimateRenderBudget(doc([textLayer]), '1080p');
    const sd = estimateRenderBudget(doc([textLayer]), '720p');
    expect(sd.msPerFrame).toBeLessThan(hd.msPerFrame);
  });

  it('is deterministic', () => {
    const a = estimateRenderBudget(doc([textLayer]));
    const b = estimateRenderBudget(doc([textLayer]));
    expect(a).toEqual(b);
  });
});

describe('renderBudget — cost attribution', () => {
  it('charges nothing extra for a plain text layer', () => {
    expect(estimateRenderBudget(doc([textLayer])).hotLayers).toEqual([]);
  });

  it('names a 3D layer as the cause of a slow frame', () => {
    const estimate = estimateRenderBudget(
      doc([textLayer, { id: 'm1', kind: 'model3d', name: 'Hero', assembly3d: 'Primitive3D' }])
    );
    expect(estimate.hotLayers[0].id).toBe('m1');
    expect(estimate.hotLayers[0].ms).toBeGreaterThan(0);
  });

  it('charges more for a shader stage than for a plain 3D layer', () => {
    const plain = estimateRenderBudget(doc([{ id: 'm1', kind: 'model3d', name: 'A', assembly3d: 'Primitive3D' }]));
    const shader = estimateRenderBudget(doc([{ id: 'm1', kind: 'model3d', name: 'A', assembly3d: 'ShaderStage3D' }]));
    expect(shader.msPerFrame).toBeGreaterThan(plain.msPerFrame);
  });

  it('charges for blur, backdrop blur and shadow', () => {
    const plain = estimateRenderBudget(doc([textLayer]));
    const blurred = estimateRenderBudget(doc([{ ...textLayer, blurPx: 12 }]));
    const shadowed = estimateRenderBudget(doc([{ ...textLayer, shadow: { blurPx: 20 } }]));
    expect(blurred.msPerFrame).toBeGreaterThan(plain.msPerFrame);
    expect(shadowed.msPerFrame).toBeGreaterThan(plain.msPerFrame);
  });

  it('flags a frame that cannot hit the project fps', () => {
    const heavy = estimateRenderBudget(
      doc([
        { id: 's1', kind: 'model3d', name: 'Shader', assembly3d: 'ShaderStage3D' },
        { id: 's2', kind: 'model3d', name: 'Shader2', assembly3d: 'ShaderStage3D' },
        { id: 's3', kind: 'model3d', name: 'Shader3', assembly3d: 'ShaderStage3D' },
      ])
    );
    expect(heavy.overBudget).toBe(true);
  });

  it('estimates a whole-render wall clock from the per-frame cost', () => {
    const estimate = estimateRenderBudget(doc([textLayer]));
    expect(estimate.estimatedSeconds).toBeGreaterThan(0);
    expect(estimate.estimatedSeconds).toBeCloseTo((estimate.msPerFrame * estimate.totalFrames) / 1000, 0);
  });
});
