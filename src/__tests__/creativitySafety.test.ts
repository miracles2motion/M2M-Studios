import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { applyStudioEdits } from '../ai/studioEdits';
import { assertDocumentLocks, describeDocChange } from '../ai/changeReceipt';
import { buildCoDirectorSystemPrompt, buildDurationPacingContract, parseRequestedBeatCount, parseRequestedFilmDurationSec, parseCoDirectorStream, runKeylessCoDirectorTurn } from '../ai/coDirectorBrain';
import { AUTHORING_TEMPLATES, createStarterProjectRecord } from '../data/starterProjects';
import { buildProjectJsonExport, importProjectJson } from '../export/projectJson';
import { compileOpenUILangToDoc, docToOpenUILang } from '../openui/motionStageLibrary';
import { healAndLintAIDoc, lintMotionDoc } from '../ops/lintMotionDoc';
import { isRetiredAsset, readUserGlb, validateNewAuthoring } from '../ops/creationPolicy';
import { measureLayerSafeBox, fitDocToSafeZone, auditDocSafeZone } from '../ops/safeZoneEngine';
import { appendProjectFlight, getProject, saveProject } from '../persist/db';
import { useStudioStore } from '../store/studioStore';
import { isVisionCapableModel } from '../stage/captureStageSnapshot';
import { cardWidgetKindSchema, createEmptyIntentLedger, motionDocSchema, stageLayerSchema, type AIFlightEntry, type MotionDoc, type ProjectRecord, type StageLayer } from '../types/motionDoc';
import { measureVectorInkBox } from '../vector/vectorBounds';

const layer = (id: string, properties: Partial<StageLayer> = {}) => stageLayerSchema.parse({ id, kind: 'vector', name: id, vectorPrimitive: 'circle', x: 50, y: 50, widthPct: 20, entrance: 'none', ...properties });
const document = (layers = [layer('art')]) => motionDocSchema.parse({ title: 'Owner project', format: { aspectRatio: '16:9' }, beats: [{ id: 'scene', role: 'mechanism', durationSec: 8, layers }], audio: { soundPack: 'silent', musicBed: 'none', sfxEnabled: false, musicEnabled: false } });
let sequence = 0;
const project = (doc = document()): ProjectRecord => ({ id: `creativity-${++sequence}`, createdAt: 1, updatedAt: 1, doc, rail: [], opLog: [], aiFlightLog: [], intentLedger: createEmptyIntentLedger() });
const state = () => useStudioStore.getState();
function activate(record = project()) {
  useStudioStore.setState({ activeProject: record, selectedBeatId: record.doc.beats[0].id, selectedLayerId: record.doc.beats[0].layers[0]?.id ?? null, selectedLayerIds: record.doc.beats[0].layers.map((item) => item.id), undoStack: [], redoStack: [], agentStageTransaction: null, agentPreviewDoc: null, agentLastReceipt: null, vectorError: '', dragStartDocSnapshot: null, isPlaying: false, uiInteractionLog: [], renderDiagnostics: [] });
  return record;
}
function batch(operation: string, targets: string[], options: unknown, expected?: number) {
  return `edit = StudioEdit(${JSON.stringify(operation)}, ${JSON.stringify(targets)}, ${JSON.stringify(JSON.stringify(options))})\nroot = EditBatch([edit]${expected === undefined ? '' : `, ${expected}`})`;
}

beforeEach(() => activate());

describe('Project-owned atomic agent transactions', () => {
  it('starts without changing audio, the document, persistence or undo history', () => {
    const before = structuredClone(state().activeProject!.doc);
    const id = state().beginAgentStageStream()!;
    expect(state().isAgentStageStreamCurrent(id)).toBe(true);
    expect(state().activeProject!.doc).toEqual(before); expect(state().undoStack).toHaveLength(0);
  });
  it('isolates previews from the saved document and cancels without an undo entry', async () => {
    const record = activate(); await saveProject(record);
    const id = state().beginAgentStageStream()!;
    expect(state().updateAgentStageStreamLive({ ...record.doc, title: 'Preview only' }, id)).toBe(true);
    expect(state().agentPreviewDoc?.title).toBe('Preview only'); expect(state().activeProject!.doc.title).toBe(record.doc.title);
    expect((await getProject(record.id))!.doc.title).toBe(record.doc.title);
    state().cancelAgentStageStream(id);
    expect(state().agentPreviewDoc).toBeNull(); expect(state().undoStack).toHaveLength(0);
  });
  it('rejects a stale result after a manual edit without overwriting the owner', () => {
    const before = state().activeProject!.doc; const id = state().beginAgentStageStream()!;
    state().mutateDoc('owner_edit', 'Owner changed the title', (doc) => ({ ...doc, title: 'New owner title' }));
    const receipt = state().commitAgentStageStream('late', 'Late result', { ...before, title: 'Stale model title' }, id);
    expect(receipt.status).toBe('rejected'); expect(state().activeProject!.doc.title).toBe('New owner title'); expect(state().undoStack).toHaveLength(1);
  });
  it('cannot apply to a different project or cancel that project\'s newer generation', () => {
    const first = state().activeProject!; const oldId = state().beginAgentStageStream()!;
    const other = activate(project({ ...document(), title: 'Other project' }));
    const newer = state().beginAgentStageStream()!;
    const receipt = state().commitAgentStageStream('late', 'Wrong project', first.doc, oldId);
    expect(receipt.status).toBe('rejected'); expect(state().activeProject!.id).toBe(other.id); expect(state().activeProject!.doc.title).toBe('Other project');
    expect(state().isAgentStageStreamCurrent(newer)).toBe(true); expect(state().agentLastReceipt).toBeNull();
  });
  it('invalidates a generation after edit then undo, even when the document content matches again', () => {
    const before = state().activeProject!.doc; const id = state().beginAgentStageStream()!;
    state().mutateDoc('change', 'Owner edit', (doc) => ({ ...doc, title: 'Temporary edit' })); state().undo();
    expect(state().activeProject!.doc).toEqual(before); expect(state().isAgentStageStreamCurrent(id)).toBe(false);
    expect(state().commitAgentStageStream('late', 'Late', { ...before, title: 'Should not apply' }, id).status).toBe('rejected');
  });
  it('invalidates a generation during live canvas edits and keeps the owner drag', () => {
    const before = state().activeProject!.doc; const id = state().beginAgentStageStream()!;
    state().beginLayerDrag(); state().updateLayerLive('scene', 'art', { x: 61 });
    expect(state().commitAgentStageStream('late', 'Late', before, id).status).toBe('rejected'); expect(state().activeProject!.doc.beats[0].layers[0].x).toBe(61);
  });
  it('requires a scoped confirmation for replacement, then commits once with one undo step', () => {
    activate(project(document([layer('keep'), layer('replace')])));
    const before = state().activeProject!.doc; const id = state().beginAgentStageStream()!;
    const candidate = applyStudioEdits(before, [{ operation: 'deleteLayer', targetIds: ['replace'], options: {} }]);
    const pending = state().commitAgentStageStream('replace', 'Proposed removal', candidate, id);
    expect(pending.status).toBe('pending-confirmation'); expect(state().activeProject!.doc).toEqual(before); expect(state().undoStack).toHaveLength(0);
    expect(state().confirmAgentStageStream(id)?.status).toBe('committed'); expect(state().undoStack).toHaveLength(1); expect(state().activeProject!.doc.beats[0].layers).toHaveLength(1);
    expect(state().confirmAgentStageStream(id)).toBeNull(); state().undo(); expect(state().activeProject!.doc).toEqual(before);
  });
  it('expires a pending replacement when the owner edits instead of confirming', () => {
    activate(project(document([layer('keep'), layer('remove')]))); const id = state().beginAgentStageStream()!;
    state().commitAgentStageStream('remove', 'Proposed', applyStudioEdits(state().activeProject!.doc, [{ operation: 'deleteLayer', targetIds: ['remove'], options: {} }]), id);
    state().updateSelectedLayer('Owner color edit', { opacity: 0.6 });
    expect(state().confirmAgentStageStream(id)).toBeNull(); expect(state().activeProject!.doc.beats[0].layers).toHaveLength(2);
  });
  it('reports no-op and rejected work without success or persistence mutations', () => {
    const before = state().activeProject!.doc; const id = state().beginAgentStageStream()!;
    const receipt = state().commitAgentStageStream('noop', 'No change', structuredClone(before), id);
    expect(receipt.status).toBe('no-op'); expect(receipt.message).not.toContain('Applied'); expect(state().undoStack).toHaveLength(0);
    const next = state().beginAgentStageStream()!;
    expect(state().commitAgentStageStream('invalid', 'Bad input', { ...before, beats: [] }, next).status).toBe('rejected'); expect(state().activeProject!.doc).toEqual(before);
  });
});

describe('Lossless canonical state and scoped property edits', () => {
  it('round-trips identity, all layer kinds, user assets and non-default owner properties', () => {
    const doc = document([
      layer('owner-text', { kind: 'text', text: 'Owner copy', soundCue: 'successChime', soundVolume: 0.25, soundPitch: 1.3, heightScale: 1.4, exitDurationSec: 1.7, groupId: 'illustration', locked: true }),
      layer('metric', { kind: 'metric', metricValue: '23', metricLabel: 'items', customColor: '#123456', fontSizeMu: 7.14159 }),
      layer('widget', { kind: 'widget', widgetKind: 'ProcessFlow', widgetData: { items: ['One', 'Two'], primaryText: 'Owner value' } }),
      layer('shape', { kind: 'shape', shapeKind: 'circleOrb', colorTone: 'secondary', rotationDeg: 16.123456 }),
      layer('gradient', { vectorPrimitive: 'path', vectorPathData: 'M 5 5 Q 90 5 90 90 Z', vectorFill: { kind: 'linearGradient', color: '#123456', opacity: 0.38, startX: 0.12, startY: 0.22, endX: 0.91, endY: 0.83, stops: [{ offset: 0, color: '#123456', opacity: 0.2 }, { offset: 1, color: '#654321', opacity: 0.9 }] } as StageLayer['vectorFill'], logoDataUrl: '' }),
      layer('logo', { kind: 'logo', logoDataUrl: 'data:image/png;base64,AAAA', logoAspectRatio: 1.23456 }),
      layer('upload', { kind: 'model3d', assembly3d: 'CustomGlb', glbDataUrl: 'data:model/gltf-binary;base64,AAAA', spinSpeed: 0.731 }),
    ]);
    const code = docToOpenUILang(doc);
    expect(code).toContain('Scene('); expect(code).toContain('Layer('); expect(code).not.toContain('data:image'); expect(code).not.toContain('data:model');
    const compiled = compileOpenUILangToDoc({ rawModelOutput: code, baseDoc: doc });
    expect(compiled.ok, JSON.stringify(compiled.telemetry)).toBe(true); expect(compiled.doc!.beats[0].layers).toEqual(doc.beats[0].layers);
    const audio = compileOpenUILangToDoc({ rawModelOutput: batch('patchProject', [], { patch: { audio: { musicVolume: 0.15 } } }), baseDoc: doc, isPatch: true });
    expect(audio.ok).toBe(true); expect(audio.doc!.beats[0].layers).toEqual(doc.beats[0].layers);
  });
  it('merges nested paint, camera and project patches without injecting defaults', () => {
    const doc = document([layer('gradient', { vectorFill: { kind: 'radialGradient', color: '#123456', opacity: 0.6, angleDeg: 30, stops: [{ offset: 0, color: '#123456', opacity: 0.2 }, { offset: 1, color: '#654321', opacity: 1 }] } as StageLayer['vectorFill'] })]);
    doc.beats[0].camera = { ...doc.beats[0].camera, pitchX: 11, yawY: 17, dof: 0.4, shutterBlur: false };
    doc.audio.voiceRate = 1.17; doc.audio.musicFadeInSec = 2.4;
    const after = applyStudioEdits(doc, [
      { operation: 'patchLayer', targetIds: ['gradient'], options: { patch: { vectorFill: { opacity: 0.2 } } } },
      { operation: 'patchBeat', targetIds: ['scene'], options: { patch: { camera: { zoom: 1.1 } } } },
      { operation: 'patchProject', targetIds: [], options: { patch: { audio: { musicEnabled: false } } } },
    ]);
    expect(after.beats[0].layers[0].vectorFill).toEqual({ ...doc.beats[0].layers[0].vectorFill, opacity: 0.2 });
    expect(after.beats[0].camera).toEqual({ ...doc.beats[0].camera, zoom: 1.1 }); expect(after.audio).toEqual({ ...doc.audio, musicEnabled: false });
  });
  it('preserves earlier explicit operations in a creation batch and decodes upload references', () => {
    const doc = document([layer('upload', { kind: 'model3d', assembly3d: 'CustomGlb', glbDataUrl: 'data:model/gltf-binary;base64,AAAA' })]);
    const next = applyStudioEdits(doc, [{ operation: 'patchProject', targetIds: [], options: { patch: { title: 'New title' } } }, { operation: 'createFilm', targetIds: [], options: { beats: [{ id: 'new-scene', durationSec: 4, layers: [{ id: 'model-copy', kind: 'model3d', assembly3d: 'CustomGlb', assetRef: 'upload' }] }] } }]);
    expect(next.title).toBe('New title'); expect(next.beats[0].layers[0].glbDataUrl).toBe(doc.beats[0].layers[0].glbDataUrl);
  });
  it('does not treat deletion words or negation as permission to destroy artwork', () => {
    const before = document([layer('first'), layer('second')]);
    const after = applyStudioEdits(before, [{ operation: 'deleteLayer', targetIds: ['second'], options: {} }]);
    expect(describeDocChange(before, after).status).toBe('pending-confirmation');
    activate(project(before)); const id = state().beginAgentStageStream()!;
    expect(state().commitAgentStageStream('patch', 'Do not delete any artwork', after, id).status).toBe('pending-confirmation'); expect(state().activeProject!.doc).toEqual(before);
  });
  it('rejects lock changes and locked layer reparenting; reports unknown patch fields', () => {
    const before = document([layer('locked', { locked: true })]);
    expect(() => applyStudioEdits(before, [{ operation: 'patchLayer', targetIds: ['locked'], options: { patch: { x: 66 } } }])).toThrow(/locked/);
    const moved = { ...before, beats: [{ ...before.beats[0], layers: [] }, { ...before.beats[0], id: 'other', layers: before.beats[0].layers }] };
    expect(() => assertDocumentLocks(before, moved)).toThrow(/locked/);
    const reported: string[] = [];
    expect(applyStudioEdits(before, [{ operation: 'patchProject', targetIds: [], options: { patch: { imaginarySetting: true } } }], undefined, reported).title).toBe(before.title);
    expect(reported.join(' ')).toMatch(/imaginarySetting.*was ignored/);
    expect(applyStudioEdits(before, [{ operation: 'patchLayer', targetIds: ['locked'], options: { patch: { locked: false } } }]).beats[0].layers[0].locked).toBe(false);
  });
  it('rejects incomplete references, invalid required arguments and wrong final beat counts', () => {
    const base = document();
    for (const code of ['root = MotionVideo("Partial", cfg, [b1,b2,b3])', 'a = Layer()\nb1 = Scene("{\\"id\\":\\"scene\\"}", [a])\nroot = MotionVideo("Partial", cfg, [b1])']) expect(compileOpenUILangToDoc({ rawModelOutput: code, baseDoc: base, isPatch: true }).ok).toBe(false);
    const wrongCount = compileOpenUILangToDoc({ rawModelOutput: batch('patchProject', [], { patch: { title: 'Only one scene' } }, 12), baseDoc: base });
    expect(wrongCount.ok).toBe(false); expect(wrongCount.doc).toBeNull(); expect(base.title).toBe('Owner project');
  });
  it('rejects duplicate IDs and model-authored binary/URL assets', () => {
    const doc = document();
    expect(() => applyStudioEdits(doc, [{ operation: 'createLayer', targetIds: ['scene'], options: { layer: { id: 'art', kind: 'text', text: 'Duplicate' } } }])).toThrow(/already exists/);
    expect(() => applyStudioEdits(doc, [{ operation: 'createLayer', targetIds: ['scene'], options: { layer: { id: 'invented', kind: 'logo', logoDataUrl: 'data:image/png;base64,AAAA' } } }])).toThrow(/assetRef/);
  });
});

describe('Creation-first policy and truthful scene facts', () => {
  it('rejects legacy foreground catalog assets while allowing the bounded procedural scope', () => {
    const base = document();
    const legacy = JSON.parse(JSON.stringify(base)) as MotionDoc;
    legacy.beats[0].layers.push(
      { id: 'stock', kind: 'model3d', assembly3d: 'ExpressiveClayOrb' } as unknown as StageLayer,
      { id: 'old-widget', kind: 'widget', widgetKind: 'Text3DMonument' } as unknown as StageLayer,
    );
    expect(() => validateNewAuthoring(legacy, base)).toThrow(/Unsupported foreground 3D assembly/);
    expect(() => importProjectJson(JSON.stringify(legacy))).toThrow(/unsupported retired presets/);
    expect(() => stageLayerSchema.parse({ id: 'stock', kind: 'model3d', assembly3d: 'Vault3DSafe' })).toThrow();
    expect(cardWidgetKindSchema.safeParse('Text3DMonument').success).toBe(false);
    expect(AUTHORING_TEMPLATES.length).toBeGreaterThan(0);
    expect(AUTHORING_TEMPLATES.every((template) => template.doc.beats.every((beat) => beat.layers.every((item) => !isRetiredAsset(item))))).toBe(true);

    const hero = JSON.stringify({ title: 'Legacy 3D hero', typography: { enableText3DHero: true }, beats: [{ id: 'b1', role: 'hook', durationSec: 4, layers: [] }] });
    expect(() => importProjectJson(hero)).toThrow(/typography.enableText3DHero/);
  });
  it('blocks retired creation in the store as well as the agent grammar', () => {
    expect(state().addLayerToSelectedBeat({ kind: 'model3d', assembly3d: 'SdfHardwarePod' } as never)).toBeNull();
    expect(state().addLayerToSelectedBeat({ kind: 'widget', widgetKind: 'ClayDominoChain' } as never)).toBeNull();
    expect(() => state().mutateDoc('bypass', 'Do not bypass policy', (doc) => ({ ...doc, beats: [{ ...doc.beats[0], layers: [...doc.beats[0].layers, layer('stock', { kind: 'model3d', assembly3d: 'ClockworkGears3D' } as never)] }] }))).toThrow();
    expect(compileOpenUILangToDoc({ rawModelOutput: batch('createLayer', ['scene'], { layer: { id: 'bad', kind: 'model3d', assembly3d: 'ExpressiveClayOrb' } }), baseDoc: state().activeProject!.doc }).ok).toBe(false);
  });
  it('allows bounded foreground primitives and swarms through the store, edit grammar and import policy', () => {
    const base = activate().doc;
    const primitive = state().addLayerToSelectedBeat({ kind: 'model3d', assembly3d: 'Primitive3D', name: 'Logo cube', primitiveShape: 'roundedCube', faceDecals: { front: { kind: 'icon', iconSlug: 'brand:solana', color: '#FFFFFF', scale: 0.65 } } });
    const swarm = state().addLayerToSelectedBeat({ kind: 'model3d', assembly3d: 'VoxelSwarm3D', name: 'Voxels', particleCount: 120, swarmFormation: 'vortex' });
    expect(primitive?.assembly3d).toBe('Primitive3D');
    expect(swarm?.assembly3d).toBe('VoxelSwarm3D');
    const current = state().activeProject!.doc;
    expect(() => validateNewAuthoring(current, base)).not.toThrow();
    const edited = applyStudioEdits(base, [{ operation: 'createLayer', targetIds: ['scene'], options: { layer: { id: 'authored-primitive', kind: 'model3d', assembly3d: 'Primitive3D', primitiveShape: 'phone' } } }]);
    expect(edited.beats[0].layers.at(-1)?.assembly3d).toBe('Primitive3D');
    const parsed = compileOpenUILangToDoc({ rawModelOutput: batch('createLayer', ['scene'], { layer: { id: 'streamed-swarm', kind: 'model3d', assembly3d: 'VoxelSwarm3D', particleCount: 80 } }), baseDoc: base });
    expect(parsed.ok).toBe(true);
    expect(parsed.doc?.beats[0].layers.at(-1)?.assembly3d).toBe('VoxelSwarm3D');
  });
  it('keeps user GLB uploads and uploaded-asset instancing enabled', () => {
    const uploaded = state().addLayerToSelectedBeat({ kind: 'model3d', assembly3d: 'CustomGlb', name: 'Owner model', glbDataUrl: 'data:model/gltf-binary;base64,AAAA' });
    expect(uploaded?.assembly3d).toBe('CustomGlb');
    const next = applyStudioEdits(state().activeProject!.doc, [{ operation: 'useUploadedModel', targetIds: ['scene'], options: { assetLayerId: uploaded!.id, layer: { id: 'second-model', name: 'Owner asset copy' } } }]);
    expect(next.beats[0].layers.at(-1)!.glbDataUrl).toBe(uploaded!.glbDataUrl);
    expect(() => applyStudioEdits(document(), [{ operation: 'useUploadedModel', targetIds: ['scene'], options: { assetLayerId: 'imaginary', layer: { id: 'bad' } } }])).toThrow(/Upload/);
  });
  it('validates a self-contained GLB and rejects external buffers or invalid binary headers', async () => {
    const asset = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [] }] };
    const text = JSON.stringify(asset); const padded = text.padEnd(Math.ceil(text.length / 4) * 4, ' '); const bytes = new ArrayBuffer(20 + padded.length); const view = new DataView(bytes);
    view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, bytes.byteLength, true); view.setUint32(12, padded.length, true); view.setUint32(16, 0x4e4f534a, true); new Uint8Array(bytes, 20).set(new TextEncoder().encode(padded));
    const file = new File([bytes], 'owner.glb', { type: 'model/gltf-binary' }); Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes });
    await expect(readUserGlb(file)).resolves.toMatch(/^data:/);
    const external = new TextEncoder().encode(JSON.stringify({ asset: { version: '2.0' }, buffers: [{ uri: 'external.bin' }] })).buffer;
    const gltf = new File([external], 'owner.gltf'); Object.defineProperty(gltf, 'arrayBuffer', { value: async () => external });
    await expect(readUserGlb(gltf)).rejects.toThrow(/Embed external/);
    const invalid = new File(['bad'], 'invalid.glb'); Object.defineProperty(invalid, 'arrayBuffer', { value: async () => new ArrayBuffer(3) }); await expect(readUserGlb(invalid)).rejects.toThrow(/valid/);
  });
  it('does not detach intentional artwork or pretend QA certifies visual quality', () => {
    const doc = document([layer('body', { groupId: 'rocket', layerRole: 'component' }), layer('window', { groupId: 'rocket', layerRole: 'component', widthPct: 8 })]);
    const result = healAndLintAIDoc(doc, doc);
    expect(result.doc).toEqual(doc); expect(result.autoHealed).toEqual([]); expect(result.qa.visualQuality).toBe('not-evaluated'); expect(result.qa.fulfillment).toBe('not-evaluated');
    expect(lintMotionDoc(doc).checks.some((check) => check.id.startsWith('overlap-'))).toBe(false);
  });
  it('measures overflow, stroke and repeated-copy ink instead of trusting only a viewBox', () => {
    const overflow = layer('overflow', { vectorPrimitive: 'path', vectorPathData: 'M 0 0 H 1000 V 1000 H 0 Z', vectorViewBox: '0 0 100 100', widthPct: 20 });
    const measured = measureLayerSafeBox(overflow, '16:9'); expect(measured.widthPct).toBeGreaterThanOrEqual(200); expect(measured.isOutsideSafeZone).toBe(true);
    const base = layer('stroked', { vectorPrimitive: 'rectangle', vectorStroke: { kind: 'solid', color: '#FFFFFF' } as StageLayer['vectorStroke'], vectorStrokeWidth: 10 });
    const repeated = { ...base, vectorRepeaterCopies: 4, vectorRepeaterScale: 1.5, vectorRepeaterRotation: 20 };
    expect(measureVectorInkBox(repeated, '16:9').widthPct).toBeGreaterThan(measureVectorInkBox(base, '16:9').widthPct);
  });
  it('fits asymmetric ink by its measured offset rather than assuming the viewBox center is the artwork center', () => {
    const doc = document([layer('bubble', { vectorPrimitive: 'speechBubble', widthPct: 38, heightScale: 1.3, y: 85, vectorStroke: { kind: 'solid', color: '#FFFFFF' } as StageLayer['vectorStroke'], vectorStrokeWidth: 3 })]);
    const fitted = fitDocToSafeZone(doc, { allowResize: true, decollide: false }).doc;
    expect(auditDocSafeZone(fitted).violations).toEqual([]); expect(fitted.beats[0].layers[0].vectorPrimitive).toBe('speechBubble');
  });
  it('makes manual reading-time repair duration-aware and leaves artwork/cameras untouched', () => {
    const doc = document([layer('copy', { kind: 'text', text: 'This intentionally long title needs much more time for the audience to read every word comfortably.', x: 5, y: 93 })]); doc.beats[0].durationSec = 1; doc.beats[0].camera.pitchX = 35;
    activate(project(doc)); state().autoFixReadTimeFloors(); expect(state().activeProject!.doc.beats[0].layers).toEqual(doc.beats[0].layers); expect(state().activeProject!.doc.beats[0].camera).toEqual(doc.beats[0].camera);
    expect(state().activeProject!.doc.beats[0].durationSec).toBeGreaterThan(1);
    activate(project({ ...doc, constraints: { durationSec: 1, toleranceSec: 0.5 } })); state().autoFixReadTimeFloors(); expect(state().activeProject!.doc.beats[0].durationSec).toBe(1); expect(state().vectorError).toContain('fixed film duration');
  });
  it('does not fabricate a canned design in keyless mode', () => {
    const doc = document(); const result = runKeylessCoDirectorTurn({ doc, userPrompt: 'Create a nursing-clinic film', selectedBeatId: 'scene', hasKey: false });
    expect(result.actionKind).toBe('none'); expect(result.mutatedDoc).toBeUndefined(); expect(result.replyText).toContain('provider');
  });
});

describe('Contracts, provider visibility and private diagnostics', () => {
  it.each([30, 60, 90, 120, 3600])('issues a non-inverted duration contract for %s seconds', (seconds) => {
    const range = buildDurationPacingContract(seconds)!.match(/Choose (\d+) to (\d+)/)!;
    expect(Number(range[1])).toBeLessThanOrEqual(Number(range[2])); expect(Number(range[2])).toBeLessThanOrEqual(128);
  });
  it('does not mistake referenced beats or local animation duration for a new film count/runtime', () => {
    expect(parseRequestedBeatCount('Create a 12-beat film', 1)).toBe(12); expect(parseRequestedBeatCount('Add two beats', 12)).toBe(14);
    expect(parseRequestedBeatCount('Fix the last 3 beats', 20)).toBeUndefined(); expect(parseRequestedBeatCount('Resize the first 2 beats', 20)).toBeUndefined();
    expect(parseRequestedFilmDurationSec('Make the transition last 2 seconds')).toBeNull(); expect(parseRequestedFilmDurationSec('Create a 90-second film about ceramics')).toBe(90);
  });
  it('exposes no forced thinking-off, layout or stencil instructions and accurately declares no image', () => {
    const record = state().activeProject!; record.doc.brandKit.origin = 'applicationDefault';
    const prompt = buildCoDirectorSystemPrompt({ project: record, selectedBeatId: 'scene', selectedLayerId: 'art', userPrompt: 'Create an original ceramics film', hasVisionImageAttached: false });
    expect(prompt).toContain('NO VISUAL IMAGE IS ATTACHED'); expect(prompt).toContain('EditBatch'); expect(prompt.length).toBeLessThan(35000);
    expect(prompt).not.toMatch(/detailed thinking off|under 80 words|x=27|x=74|choose structured assemblies|FocusCoreDome|CoinStack3D|ClayDominoChain/);
    expect(prompt).toContain('application default'); expect(prompt).toContain('no mandatory layout');
    expect(isVisionCapableModel('meta-ai', 'unknown-model', 'enabled')).toBe(true); expect(isVisionCapableModel('meta-ai', 'unknown-model', 'disabled', true)).toBe(false);
  });
  it('treats unclosed or multiple action blocks as invalid, not a completed transaction', () => {
    expect(parseCoDirectorStream('Preparing\n```openui-stage\nroot = EditBatch([])').inCodeBlock).toBe(true);
    expect(parseCoDirectorStream('```openui-stage\nroot = EditBatch([])\n```\n```openui-stage\nroot = EditBatch([])\n```').validationError).toBeTruthy();
  });
  it('filters diagnostics by project and stamps exact version/build provenance', () => {
    const record = state().activeProject!;
    const exported = buildProjectJsonExport({ project: record, includeDiagnostics: true, uiInteractionLog: [{ at: 1, route: `/studio/${record.id}`, event: 'own', projectId: record.id }, { at: 2, route: '/studio/other', event: 'foreign', projectId: 'other' }, { at: 3, route: '/projects', event: 'unscoped' }], renderDiagnostics: [] });
    expect(exported.diagnostics!.uiInteractionLog.map((event) => event.event)).toEqual(['own']); expect(exported.appVersion).toMatch(/^v/); expect(exported.gitSha).toBeTruthy(); expect(exported.buildIso).toBeTruthy();
  });
  it('appends late-attempt diagnostics without overwriting a project document', async () => {
    const record = project(); await saveProject(record);
    const newer = { ...record, doc: { ...record.doc, title: 'Newer saved document' } }; await saveProject(newer);
    const entry: AIFlightEntry = { turnId: 'attempt', at: 1, phase: 'patch', provider: 'fixture', model: 'fixture', httpStatus: 200, timing: { ttftMs: 1, totalMs: 2, streamChunks: 1, aborted: false }, promptDigest: { aspectRatio: '16:9', renderMode: '2dMinimal', beatCount: 1, lockedPaths: [] }, rawModelOutput: '', openUiParse: { validStatements: 0, recoveredStatements: 0, syntaxWarnings: [], unknownComponents: [] }, linterReactions: { autoHealed: [], rejectedOps: [], autoRetryTriggered: false } };
    await appendProjectFlight(record.id, entry); const saved = (await getProject(record.id))!;
    expect(saved.doc.title).toBe('Newer saved document'); expect(saved.aiFlightLog.at(-1)?.turnId).toBe('attempt');
  });
  it('does not preserve retired props for backward compatibility', () => {
    const current = createStarterProjectRecord('tactile-clay-1x1').doc;
    expect(current.beats.every((beat) => beat.layers.every((item) => item.kind !== 'model3d'))).toBe(true);
    const legacy = JSON.parse(JSON.stringify(current));
    legacy.beats[0].layers.push({ id: 'legacy-orb', kind: 'model3d', assembly3d: 'ExpressiveClayOrb' });
    expect(() => importProjectJson(JSON.stringify(legacy))).toThrow(/unsupported retired presets/);
  });
});
