import { describe, expect, it } from 'vitest';
import { above3dStackZ, beatLayerStackZ, foregroundSplitZ, hasAbove3dLayers, layerIn3dPass, model3dHasRenderableSource, model3dRenderPlane } from '../renderPlanes3d';
import { stageLayerSchema } from '../../../types/motionDoc';

describe('interleaved 3D render planes', () => {
  it('preserves behind2d as the implicit legacy default and honors explicit planes', () => {
    expect(model3dRenderPlane({ z: 100 })).toBe('behind2d');
    expect(model3dRenderPlane({ z: 100, renderPlane: 'behind2d' }, 0)).toBe('behind2d');
    expect(model3dRenderPlane({ z: -100, renderPlane: 'above2d' }, 0)).toBe('above2d');
    expect(model3dRenderPlane({ z: 0 }, 0)).toBe('behind2d');
    expect(model3dRenderPlane({ z: 1 }, 0)).toBe('above2d');
    expect(layerIn3dPass({ z: 1 }, 'above2d', 0)).toBe(true);
    expect(layerIn3dPass({ z: 1 }, 'behind2d', 0)).toBe(false);
    expect(layerIn3dPass({ z: 1 }, 'all', 0)).toBe(true);
  });

  it('recognizes explicit Thing instances and does not treat missing GLBs as renderable', () => {
    expect(model3dHasRenderableSource({ assembly3d: 'CustomGlb', glbDataUrl: undefined })).toBe(false);
    expect(model3dHasRenderableSource({ assembly3d: undefined, glbDataUrl: undefined, thingInstance: { thingId: 'thing-1' } })).toBe(true);
  });

  it('uses beat overrides, ignores non-model kinds and places the 3D split between adjacent 2D z values', () => {
    const model = stageLayerSchema.parse({ id: 'm', kind: 'model3d', assembly3d: 'Primitive3D', z: 10 });
    const text = stageLayerSchema.parse({ id: 't', kind: 'text', z: 10, renderPlane: 'above2d' });
    expect(foregroundSplitZ({ foregroundSplitZ: 2 }, { foregroundSplitZ: 0 })).toBe(0);
    expect(foregroundSplitZ({ foregroundSplitZ: 2 }, {})).toBe(2);
    expect(hasAbove3dLayers({}, { layers: [text] })).toBe(false);
    expect(hasAbove3dLayers({}, { layers: [model] })).toBe(false);
    expect(hasAbove3dLayers({ foregroundSplitZ: 0 }, { layers: [model] })).toBe(true);
    expect(beatLayerStackZ({ z: 0 }, 0)).toBeLessThan(above3dStackZ(0));
    expect(above3dStackZ(0)).toBeLessThan(beatLayerStackZ({ z: 1 }, 0));
    expect(above3dStackZ()).toBe(35);
  });
});
