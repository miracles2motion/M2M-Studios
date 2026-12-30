import { describe, expect, it } from 'vitest';
import { applyStudioEdits } from '../ai/studioEdits';
import { assertDocumentLocks, describeDocChange } from '../ai/changeReceipt';
import { buildSceneAwarenessSnapshot, serializeDocForAi } from '../ai/coDirectorBrain';
import { EMPTY_ASSET_LIBRARY, registerAsset } from '../assets/projectAssetLibrary';
import { createBlankProjectRecord } from '../data/starterProjects';
import { evaluateMotionLayer } from '../stage/motionEvaluator';
import { motionChannelSchema, motionDocSchema, motionKeyframeSchema, stageLayerSchema, type MotionChannel, type MotionDoc } from '../types/motionDoc';
import { MOTION_CHANNEL_BOUNDS } from '../types/layerBounds';

const base = (): MotionDoc => createBlankProjectRecord().doc;
const withLayer = (patch: Record<string, unknown> = {}): MotionDoc => {
  const doc = base();
  doc.beats[0].layers = [stageLayerSchema.parse({ id: 'art', kind: 'vector', name: 'Artwork', vectorPrimitive: 'circle', widthPct: 30, ...patch })];
  return doc;
};
const patch = (doc: MotionDoc, value: Record<string, unknown>, notes?: string[]) => applyStudioEdits(doc, [{ operation: 'patchLayer', targetIds: ['art'], options: { patch: value } }], undefined, notes);


describe('canonical layer and keyframe property audit', () => {
  it('exposes every schema field in at least one AI kind allowlist', () => {
    const fields = Object.keys(stageLayerSchema.shape);
    const kinds = ['text', 'metric', 'widget', 'shape', 'vector', 'logo', 'media', 'model3d', 'rig_anchor', 'rig_joint', 'rig_part', 'icon', 'duplicator', 'cursor', 'connector', 'adjustment', 'rig2d'] as const;
    const doc = base();
    doc.dimensionProfile = '3d';
    // Optional fields are absent from a blank parsed layer. Give each field a
    // defined sentinel so the test measures the allowlists, not Zod defaults.
    doc.beats[0].layers = kinds.map((kind) => ({
      ...stageLayerSchema.parse({ id: kind, kind }),
      ...Object.fromEntries(fields.filter((field) => field !== 'id' && field !== 'kind').map((field) => [field, '__audit__'])),
    }));
    const serialized = serializeDocForAi(doc) as { beats: Array<{ layers: Array<Record<string, unknown>> }> };
    const exposed = new Set(serialized.beats[0].layers.flatMap((layer) => Object.keys(layer)));
    expect(fields.filter((field) => !exposed.has(field))).toEqual([]);
  });

  it('reads and patches a representative property for all sixteen layer kinds', () => {
    const samples = [
      ['text', 'text', 'Audit text'], ['metric', 'metricValue', '42'], ['widget', 'widgetKind', 'CountdownTimer'],
      ['shape', 'shapeKind', 'circleOrb'], ['vector', 'vectorPoints', 7], ['logo', 'logoCaption', 'Audit logo'],
      ['media', 'mediaShape', 'circle'], ['model3d', 'text3dString', 'Audit 3D'],
      ['rig_anchor', 'rigClipTimeSec', 2], ['rig_joint', 'rigJointId', 'joint'], ['rig_part', 'rigPartId', 'part'],
      ['icon', 'iconSlug', 'lucide:send'], ['duplicator', 'duplicatorColumns', 4], ['cursor', 'cursorArriveSec', 2],
      ['connector', 'connectorWidthPx', 6], ['adjustment', 'adjustment', { brightness: 2 }],
    ] as const;
    for (const [kind, field, value] of samples) {
      const doc = base(); doc.dimensionProfile = '3d';
      doc.beats[0].layers = [stageLayerSchema.parse({ id: 'art', kind, ...(kind === 'model3d' ? { assembly3d: 'Text3D' } : {}) })];
      const next = patch(doc, { [field]: value });
      const serialized = (serializeDocForAi(next) as { beats: Array<{ layers: Array<Record<string, unknown>> }> }).beats[0].layers[0];
      if (typeof value === 'object') { expect(serialized[field], kind).toMatchObject(value); expect(next.beats[0].layers[0][field], kind).toMatchObject(value); }
      else { expect(serialized[field], kind).toBe(value); expect(next.beats[0].layers[0][field], kind).toBe(value); }
    }
    const text3d = withLayer({ kind: 'model3d', assembly3d: 'Text3D' });
    text3d.dimensionProfile = '3d';
    const styled = patch(text3d, { text: 'Fallback', text3dFontFamily: 'serif', text3dFontSize: 160, fontWeight: 800, fontAxisWeight: 750, letterSpacingEm: 0.1, fontStyleOverride: 'italic' });
    const serialized = (serializeDocForAi(styled) as { beats: Array<{ layers: Array<Record<string, unknown>> }> }).beats[0].layers[0];
    expect(serialized).toMatchObject({ text: 'Fallback', text3dFontFamily: 'serif', text3dFontSize: 160, fontWeight: 800, fontAxisWeight: 750, letterSpacingEm: 0.1, fontStyleOverride: 'italic' });
  });

  it('preserves nested object-union fields when patching only one property', () => {
    const doc = withLayer({ shadow: { x: 2, y: 4, blur: 12, color: '#123456', opacity: 0.4 } });
    const next = patch(doc, { shadow: { blur: 18 } });
    expect(next.beats[0].layers[0].shadow).toEqual({ x: 2, y: 4, blur: 18, color: '#123456', opacity: 0.4 });
  });

  it('reports field-qualified nulls and bounds without dropping the field silently', () => {
    expect(() => patch(withLayer(), { vectorPoints: 2 })).toThrow(/layer\.vectorPoints: must be at least 3/);
    expect(() => patch(withLayer(), { vectorPoints: null })).toThrow(/layer\.vectorPoints: null is not allowed/);
    expect(() => patch(withLayer(), { vectorStrokeWidth: null })).toThrow(/layer\.vectorStrokeWidth: null is not allowed/);
    expect(() => patch(withLayer(), { heightScale: 3.1 })).toThrow(/layer\.heightScale: must be at most 3/);
    const notes: string[] = [];
    const next = patch(withLayer(), { widthPct: 0 }, notes);
    expect(next.beats[0].layers[0].widthPct).toBe(0.5);
    expect(notes.join(' ')).toMatch(/layer\.widthPct: 0 was clamped to 0\.5/);
  });

  it('covers all canonical motion channels and rejects out-of-range authored values', () => {
    expect(Object.keys(MOTION_CHANNEL_BOUNDS).sort()).toEqual([...motionChannelSchema.options].sort());
    for (const channel of motionChannelSchema.options) {
      const { min, max } = MOTION_CHANNEL_BOUNDS[channel];
      expect(motionKeyframeSchema.safeParse({ id: 'min', timeSec: 0, channel, value: min }).success, channel).toBe(true);
      expect(motionKeyframeSchema.safeParse({ id: 'max', timeSec: 1, channel, value: max }).success, channel).toBe(true);
      expect(motionKeyframeSchema.safeParse({ id: 'bad', timeSec: 1, channel, value: max + 1 }).success, channel).toBe(false);
    }
    expect(motionKeyframeSchema.safeParse({ id: 'fraction', timeSec: 0, channel: 'vectorRepeaterCopies', value: 1.5 }).success).toBe(false);
  });

  it('applies ordinary vs wide keyframe bounds and reports the exact field', () => {
    const key = (channel: MotionChannel, value: number) => ({ id: 'key', timeSec: 0, channel, value });
    expect(() => applyStudioEdits(withLayer(), [{ operation: 'setMotionKeyframes', targetIds: ['art'], options: { keyframes: [key('widthPct', 120)] } }])).toThrow(/layer\.motionKeyframes\.0\.value: widthPct must be at most 96/);
    const wide = withLayer({ layerRole: 'background' });
    const next = applyStudioEdits(wide, [{ operation: 'setMotionKeyframes', targetIds: ['art'], options: { keyframes: [key('widthPct', 120)] } }]);
    expect(next.beats[0].layers[0].motionKeyframes[0].value).toBe(120);
    expect(() => motionDocSchema.parse({ ...withLayer(), beats: [{ ...withLayer().beats[0], layers: [stageLayerSchema.parse({ id: 'art', kind: 'vector', motionKeyframes: [key('x', 200)] })] }] })).toThrow(/x must be at most 130/);
  });

  it('exposes and patches global metadata without losing unrelated global data', () => {
    const doc = base();
    doc.globalLayers = [{ ...stageLayerSchema.parse({ id: 'overlay', kind: 'text', text: 'Overlay', locked: false }), placement: 'belowBeat', beatRange: [1, 3] }];
    const snapshot = JSON.parse(buildSceneAwarenessSnapshot(doc, null, 'overlay'));
    expect(snapshot.globalLayers[0]).toMatchObject({ id: 'overlay', placement: 'belowBeat', beatRange: [1, 3] });
    const next = applyStudioEdits(doc, [{ operation: 'patchLayer', targetIds: ['overlay'], options: { patch: { beatRange: [2, 4], text: 'Changed' } } }]);
    expect(next.globalLayers[0]).toMatchObject({ id: 'overlay', placement: 'belowBeat', beatRange: [2, 4], text: 'Changed' });
    expect(() => applyStudioEdits(doc, [{ operation: 'patchLayer', targetIds: ['overlay'], options: { patch: { beatRange: [1, 0] } } }])).toThrow(/global layer\.beatRange\.1/);
    expect(() => applyStudioEdits(doc, [{ operation: 'patchLayer', targetIds: ['overlay'], options: { patch: { beatRange: [4, 2] } } }])).toThrow(/starting beat must not exceed/i);
  });

  it('duplicates and locks global layers and includes them in change receipts', () => {
    const doc = base();
    doc.globalLayers = [{ ...stageLayerSchema.parse({ id: 'overlay', kind: 'text', text: 'Overlay' }), placement: 'belowBeat', beatRange: [1, 3] }];
    const next = applyStudioEdits(doc, [{ operation: 'duplicateLayer', targetIds: ['overlay'], options: { newIds: ['copy'], patches: [{ text: 'Copy' }] } }]);
    expect(next.globalLayers[1]).toMatchObject({ id: 'copy', placement: 'belowBeat', beatRange: [1, 3], text: 'Copy' });
    expect(describeDocChange(doc, next).changedLayerIds).toContain('copy');
    doc.globalLayers[0].locked = true;
    expect(() => assertDocumentLocks(doc, { ...doc, globalLayers: [] })).toThrow(/Global layer.*locked/);
  });

  it('resolves project asset IDs and persistent references for patches and replacements', () => {
    const logo = 'data:image/png;base64,bG9nbw==';
    const library = registerAsset(EMPTY_ASSET_LIBRARY, { id: 'logo-asset', kind: 'image', name: 'Logo.png', dataUrl: logo, at: '2026-12-13' }).library;
    const doc = withLayer({ kind: 'logo', logoDataUrl: logo });
    const next = applyStudioEdits(doc, [{ operation: 'patchLayer', targetIds: ['art'], options: { patch: { assetId: 'logo-asset' } } }], undefined, undefined, library);
    expect(next.beats[0].layers[0].logoDataUrl).toBe(logo);
    expect(next.beats[0].layers[0].name).toBe('Artwork');
    const replaced = applyStudioEdits(doc, [{ operation: 'replaceLayer', targetIds: ['art'], options: { layer: { kind: 'logo', assetRef: 'art' } } }]);
    expect(replaced.beats[0].layers[0].logoDataUrl).toBe(logo);
    expect(() => applyStudioEdits(doc, [{ operation: 'patchLayer', targetIds: ['art'], options: { patch: { assetRef: 'missing' } } }])).toThrow(/Uploaded asset missing does not exist/);
  });

  it('uses canonical formation and depth defaults in the evaluator', () => {
    const layer = stageLayerSchema.parse({ id: 'depth', kind: 'model3d', assembly3d: 'Primitive3D', zDepth: 20, formationProgress: 0 });
    expect(evaluateMotionLayer(layer, 0).zDepth).toBe(20);
    expect(evaluateMotionLayer(layer, 0).formationProgress).toBe(0);
    const legacy = stageLayerSchema.parse({ id: 'legacy-depth', kind: 'model3d', z: 15, expressions: [{ id: 'depth-base', channel: 'zDepth', expression: 'value + 1' }] });
    expect(evaluateMotionLayer(legacy, 0).zDepth).toBe(16);
  });

  it('preserves blinking and a full rig turn through the evaluator', () => {
    const layer = stageLayerSchema.parse({ id: 'animated', kind: 'vector', motionKeyframes: [
      { id: 'scale-start', channel: 'scale', timeSec: 0, value: 1, easing: 'linear' },
      { id: 'scale-blink', channel: 'scale', timeSec: 1, value: 0.12, easing: 'linear' },
      { id: 'scale-end', channel: 'scale', timeSec: 2, value: 1, easing: 'linear' },
      { id: 'turn-start', channel: 'rotationDeg', timeSec: 0, value: 0, easing: 'linear' },
      { id: 'turn-end', channel: 'rotationDeg', timeSec: 2, value: 360, easing: 'linear' },
    ] });
    expect(evaluateMotionLayer(layer, 1).scale).toBeCloseTo(0.12);
    expect(evaluateMotionLayer(layer, 1.5).rotationDeg).toBeCloseTo(270);
    expect(evaluateMotionLayer(layer, 2).rotationDeg).toBeCloseTo(360);
    const child = stageLayerSchema.parse({ id: 'child', kind: 'vector', parentLayerId: 'animated', parentFollow: { rotation: true, scale: true } });
    expect(evaluateMotionLayer(child, 1.5, [layer, child]).rotationDeg).toBeCloseTo(270);
  });
});
