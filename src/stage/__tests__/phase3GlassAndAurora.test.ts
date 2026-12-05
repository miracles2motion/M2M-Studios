import { describe, expect, it } from 'vitest';
import { motionDocSchema } from '../../types/motionDoc';
import { renderMotionDocSubframeToCtx } from '../../export/videoExportEngine';

describe('Phase 3: Glassmorphic Cards & Soft Aurora Edge Ground', () => {
  it('parses softAuroraEdge background preset and glassmorphic layer surface', () => {
    const doc = motionDocSchema.parse({
      version: 1,
      title: 'Glass Aurora',
      format: { aspectRatio: '16:9', fps: 30 },
      background: { family: 'shader', preset: 'softAuroraEdge', stageMood: 'studioCycloramaWhite' },
      beats: [
        {
          id: 'b1',
          durationSec: 2,
          layers: [
            {
              id: 'card1',
              kind: 'metric',
              text: '$105.500',
              glassmorphic: { enabled: true, blurPx: 18, tintOpacity: 0.22, borderOpacity: 0.4, cornerRadius: 20 },
            },
          ],
        },
      ],
    });
    expect(doc.background.preset).toBe('softAuroraEdge');
    expect(doc.beats[0].layers[0].glassmorphic?.enabled).toBe(true);
    expect(doc.beats[0].layers[0].glassmorphic?.blurPx).toBe(18);

    // Ensure Canvas2D export subframe path executes cleanly without errors in headless mode
    const ops: string[] = [];
    const noop = () => {};
    const mockCtx = {
      save: noop, restore: noop, translate: noop, scale: noop, rotate: noop,
      clearRect: noop, fillRect: () => ops.push('fillRect'), strokeRect: noop,
      beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, arc: noop,
      quadraticCurveTo: noop, bezierCurveTo: noop, rect: noop, clip: noop,
      fill: noop, stroke: noop, fillText: noop, drawImage: noop, setLineDash: noop,
      measureText: () => ({ width: 40 }),
      getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
      canvas: { width: 640, height: 360 },
      createLinearGradient: () => ({ addColorStop: noop }),
      createRadialGradient: () => ({ addColorStop: noop }),
      fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, globalAlpha: 1, font: '12px sans-serif',
    } as unknown as CanvasRenderingContext2D;

    renderMotionDocSubframeToCtx({ ctx: mockCtx, doc, timeSec: 0.5, width: 640, height: 360 });
    expect(ops.length).toBeGreaterThan(0);
  });
});
