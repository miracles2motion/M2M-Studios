/**
 * Macro 3D Phase 3 (v0.13.7): Advanced 3D Spline & Macro Lens authoring +
 * agent parity.
 *
 * Proposal rows covered here:
 *  - 3.3 agent parity: `readGlbMetadata` (real node/clip names from an
 *    uploaded GLB, no guessing) + the `inspectLayer` read op that surfaces
 *    them to the in-app agent.
 *  - 3.1 macro camera authoring: typed `splineStops[]` defaults validate
 *    against the real cameraStopSchema, ordering guard, and the
 *    cameraSpace localToLayer ↔ spaceLayerId superRefine contract that the
 *    new Advanced Engine camera row relies on.
 */
import { describe, expect, it } from 'vitest';
import { readGlbMetadata } from '../ai/glbMetadata';
import { applyStudioEdit, inspectLayerSummary } from '../ai/studioEdits';
import { beatNodeSchema, cameraStopListIssue, cameraStopSchema, motionDocSchema } from '../types/motionDoc';
import { defaultSplineStop } from '../inspector/AdvancedEngineSection';

/** Assembles a real GLB container (12-byte header + JSON chunk, space padded). */
function buildGlbDataUrl(gltfJson: unknown): string {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(gltfJson));
  const padded = Math.ceil(jsonBytes.length / 4) * 4;
  const total = 12 + 8 + padded;
  const bytes = new Uint8Array(total);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true); // 'glTF'
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, padded, true);
  view.setUint32(16, 0x4e4f534a, true); // 'JSON'
  bytes.set(jsonBytes, 20);
  for (let i = 20 + jsonBytes.length; i < total; i++) bytes[i] = 0x20;
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return `data:model/gltf-binary;base64,${btoa(binary)}`;
}

function miniDoc(layerPatch: Record<string, unknown> = {}) {
  return motionDocSchema.parse({
    title: 'Phase 3',
    beats: [
      {
        id: 'b1',
        role: 'hook',
        durationSec: 6,
        layers: [{ id: 'g', kind: 'model3d', assembly3d: 'CustomGlb', ...layerPatch }],
      },
    ],
  });
}

describe('Macro 3 Phase 3 · readGlbMetadata (real node + clip names)', () => {
  it('parses a real GLB container: unique node names + named/unnamed clips', () => {
    const url = buildGlbDataUrl({
      asset: { version: '2.0' },
      nodes: [{ name: 'Body' }, { name: 'Wheel' }, { name: 'Body' }, { name: '' }, {}],
      animations: [{ name: 'Idle' }, {}, { name: 'Spin' }],
    });
    const meta = readGlbMetadata(url);
    expect(meta).not.toBeNull();
    expect(meta!.nodeNames).toEqual(['Body', 'Wheel']);
    expect(meta!.clipNames).toEqual(['Idle', 'clip1', 'Spin']);
  });

  it('parses an embedded JSON .gltf data URL', () => {
    const json = JSON.stringify({ nodes: [{ name: 'Logo' }], animations: [] });
    const url = `data:model/gltf+json;base64,${btoa(json)}`;
    expect(readGlbMetadata(url)).toEqual({ nodeNames: ['Logo'], clipNames: [] });
  });

  it('returns null for garbage, truncation and missing payloads — never throws', () => {
    expect(readGlbMetadata(undefined)).toBeNull();
    expect(readGlbMetadata('')).toBeNull();
    expect(readGlbMetadata('data:;base64,AAAA')).toBeNull();
    expect(readGlbMetadata('https://example.com/model.glb')).toBeNull();
    // Valid magic but truncated JSON chunk.
    expect(readGlbMetadata('data:model/gltf-binary;base64,AAAA')).toBeNull();
    expect(readGlbMetadata('data:application/json;base64,' + btoa('{not json'))).toBeNull();
  });
});

describe('Macro 3 Phase 3 · inspectLayer (agent read op)', () => {
  it('reports real GLB node + clip names into notes without mutating the document', () => {
    const url = buildGlbDataUrl({
      nodes: [{ name: 'Chassis' }, { name: 'Rotor' }],
      animations: [{ name: 'hover' }],
    });
    const doc = miniDoc({
      glbDataUrl: url,
      explodeProgress: 0.4,
      motionKeyframes: [
        { id: 'k1', timeSec: 0, channel: 'explodeProgress', value: 0, easing: 'easeInOut' },
        { id: 'k2', timeSec: 3, channel: 'explodeProgress', value: 1, easing: 'easeInOut' },
      ],
      glbNodeOverrides: [{ nodeName: 'Rotor', spinSpeed: 0.5 }],
    });
    const before = JSON.stringify(doc);
    const notes: string[] = [];
    applyStudioEdit(doc, { operation: 'inspectLayer', targetIds: ['g'], options: {} }, notes);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('inspectLayer(g)');
    expect(notes[0]).toContain('Chassis');
    expect(notes[0]).toContain('Rotor');
    expect(notes[0]).toContain('hover');
    expect(notes[0]).toContain('explodeProgress');
    expect(notes[0]).toContain('"spinSpeed":0.5');
    expect(JSON.stringify(doc)).toBe(before); // read op: zero mutation
  });

  it('finds the layer via options.layerId and throws for unknown layers', () => {
    const doc = miniDoc({ glbDataUrl: 'data:model/gltf-binary;base64,AA==' });
    const notes: string[] = [];
    applyStudioEdit(doc, { operation: 'inspectLayer', targetIds: [], options: { layerId: 'g' } }, notes);
    expect(notes[0]).toContain('inspectLayer(g)');
    expect(() => applyStudioEdit(doc, { operation: 'inspectLayer', targetIds: ['ghost'], options: {} }, [])).toThrow(/does not exist/);
    expect(() => applyStudioEdit(doc, { operation: 'inspectLayer', targetIds: [], options: {} }, [])).toThrow(/layerId/);
  });

  it('inspectLayerSummary exposes part ids, channels and omits glb block without a model', () => {
    const doc = miniDoc({ assembly3d: 'Group3D', parts3d: [{ id: 'arm' }] });
    const layer = doc.beats[0].layers[0];
    const summary = inspectLayerSummary(layer, 'b1');
    expect(summary.beatId).toBe('b1');
    expect(summary.partIds).toEqual(['arm']);
    expect(summary).not.toHaveProperty('glb');
    expect(summary.assembly3d).toBe('Group3D');
  });
});

describe('Macro 3 Phase 3 · macro camera authoring contracts', () => {
  it('defaultSplineStop validates against the real cameraStopSchema', () => {
    const stop = defaultSplineStop(0.25);
    expect(() => cameraStopSchema.parse(stop)).not.toThrow();
    expect(() => cameraStopSchema.parse(defaultSplineStop(0))).not.toThrow();
    expect(() => cameraStopSchema.parse({ ...stop, atPct: 1.5 })).toThrow();
    // v0.15.02: camera coords widened to ±500 m; x=40 is legal worldMeters authoring now.
    expect(cameraStopSchema.parse({ ...stop, position: { x: 40, y: 0, z: 0 } }).position.x).toBe(40);
    expect(() => cameraStopSchema.parse({ ...stop, position: { x: 501, y: 0, z: 0 } })).toThrow();
  });

  it('cameraStopListIssue enforces strictly increasing atPct (editor commit guard)', () => {
    const a = defaultSplineStop(0);
    const b = defaultSplineStop(0.5);
    const c = defaultSplineStop(1);
    expect(cameraStopListIssue([a, b, c])).toBeUndefined();
    expect(cameraStopListIssue([a, c, b])).toMatch(/strictly increase/);
    expect(cameraStopListIssue([b, a])).toMatch(/strictly increase/);
  });

  it('cameraSpace localToLayer requires spaceLayerId (the new camera row seeds it)', () => {
    const beat = { id: 'b', role: 'hook' as const, durationSec: 4 };
    expect(() => beatNodeSchema.parse({ ...beat, camera: { cameraSpace: 'localToLayer' } })).toThrow(/spaceLayerId/);
    expect(() => beatNodeSchema.parse({ ...beat, camera: { cameraSpace: 'localToLayer', spaceLayerId: 'part' } })).not.toThrow();
    expect(() => beatNodeSchema.parse({ ...beat, camera: { cameraSpace: 'world' } })).not.toThrow();
  });

  it('splineStops bounds and near/far plane bounds reject out-of-range authoring', () => {
    const beat = { id: 'b', role: 'hook' as const, durationSec: 4 };
    const twoStops = [defaultSplineStop(0), defaultSplineStop(1)];
    expect(() => beatNodeSchema.parse({ ...beat, camera: { splineStops: twoStops } })).not.toThrow();
    expect(() => beatNodeSchema.parse({ ...beat, camera: { splineStops: [defaultSplineStop(0)] } })).toThrow();
    expect(() => beatNodeSchema.parse({ ...beat, camera: { nearPlane: 0.001 } })).toThrow();
    expect(() => beatNodeSchema.parse({ ...beat, camera: { farPlane: 2001 } })).toThrow();
    expect(() => beatNodeSchema.parse({ ...beat, camera: { nearPlane: 0.01, farPlane: 200 } })).not.toThrow();
  });
});
