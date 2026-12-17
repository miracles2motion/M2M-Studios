import { describe, expect, it } from 'vitest';
import { compileNativeBeat } from '../ai/nativeBeat';
import { applyStudioEdits } from '../ai/studioEdits';
import { scopeDocToBeat } from '../ai/changeReceipt';
import { advanceAfterHandover, handOverPlan, markBeatNeedsChange, planBeatReplacementRequested, preparePlanBeatRetry, resolveBuildRetryTarget } from '../ai/implementationPlan';
import { applyMotionFloor } from '../ai/motionFloor';
import { buildBlindJudgeRequest } from '../ai/designJudge';
import { ensureSoundPlan, inferStoryboardSoundPlan } from '../ai/soundPlan';
import { fallbackTransition, sharedMorphAnchors, withTransitionDefaults } from '../ai/transitionContract';
import { remainingVoiceoverBeatIds, mergeAutoVoiceoverClips, synthesizedBeatDuration, voiceoverClipSignature } from '../audio/voiceoverState';
import { applyTasteSkillToDoc, enforceSkillRulesOnDoc, getSkillById } from '../marketplace/tasteSkillsRegistry';
import { analyzeLayoutOverlaps, guardAgentBeatGeometry, repairLayoutOverlaps } from '../ops/layoutGuard';
import { implementationPlanSchema, motionDocSchema, stageLayerSchema } from '../types/motionDoc';

const base = () => motionDocSchema.parse({ title: 'Orchestrator', format: { aspectRatio: '9:16' }, audio: { soundPack: 'silent', musicBed: 'none', sfxEnabled: false, musicEnabled: false, selectionSource: 'unset' }, beats: [
  { id: 'first', role: 'hook', durationSec: 5, layers: [{ id: 'first-title', kind: 'text', text: 'First', x: 50, y: 24 }] },
  { id: 'second', role: 'mechanism', durationSec: 5, layers: [{ id: 'old', kind: 'text', text: 'Saved', x: 50, y: 24 }] },
] });

const plan = () => implementationPlanSchema.parse({ id: 'plan', title: 'Orchestrator', status: 'paused', failedBeatNumber: 2, beats: [{ n: 1, title: 'First', durationSec: 5, beatId: 'first', status: 'done' }, { n: 2, title: 'Second', durationSec: 5, beatId: 'second', status: 'needs-change', voiceoverLine: 'An API connects two systems.' }, { n: 3, title: 'Third', durationSec: 5, status: 'pending' }], createdAt: 1, updatedAt: 1 });

const native = (doc = base(), beat: Record<string, unknown>, opts: Record<string, unknown> = {}) => compileNativeBeat(JSON.stringify({ beat }), { baseDoc: doc, targetId: 'second', beatIndex: 1, ...opts });

describe('Agent Orchestrator regression contracts', () => {
  it('retries the failed linked beat and atomically replaces only that artwork', () => {
    const initial = plan();
    expect(resolveBuildRetryTarget(initial)?.n).toBe(2);
    expect(resolveBuildRetryTarget(initial, { requestedBeatN: 3 })?.n).toBe(3);
    expect(resolveBuildRetryTarget({ ...initial, failedBeatNumber: undefined, beats: initial.beats.map((beat) => beat.n === 2 ? { ...beat, status: 'pending' } : beat) }, { lastStopReason: 'Beat 2: stopped' })?.n).toBe(2);
    const flagged = markBeatNeedsChange(initial, 2);
    expect(planBeatReplacementRequested(flagged, 2, 'second')).toBe(true);
    const ordinary = { ...initial, failedBeatNumber: 2, beats: initial.beats.map((beat) => beat.n === 2 ? { ...beat, status: 'building' as const } : beat) };
    expect(planBeatReplacementRequested(ordinary, 2, 'second')).toBe(false);
    expect(planBeatReplacementRequested(preparePlanBeatRetry(ordinary, 2), 2, 'second')).toBe(false);
    const rehanded = advanceAfterHandover(handOverPlan(flagged, {}));
    expect(rehanded.beats[1].status).toBe('building');
    expect(planBeatReplacementRequested(rehanded, 2, 'second')).toBe(true);
    expect(flagged.needsChangeBeatId).toBe('second');
    const retry = preparePlanBeatRetry(flagged, 2);
    expect(retry.beats[1]).toMatchObject({ n: 2, beatId: 'second', status: 'pending' });
    const doc = base();
    const surgical = native(doc, { id: 'second', layers: [{ id: 'new', kind: 'text', text: 'Added', x: 60, y: 24 }] }, { rebuild: planBeatReplacementRequested(ordinary, 2, 'second') })!;
    expect(surgical.ok, surgical.telemetry.rejectedOps.join('; ')).toBe(true);
    expect(surgical.doc!.beats[1].layers.map((layer) => layer.id)).toEqual(['old', 'new']);
    const result = native(doc, { id: 'second', replaceLayers: true, layers: [{ id: 'new', kind: 'text', text: 'Replacement', x: 50, y: 24 }] }, { rebuild: true })!;
    expect(result.ok, result.telemetry.rejectedOps.join('; ')).toBe(true);
    expect(result.doc!.beats.map((beat) => beat.id)).toEqual(['first', 'second']);
    expect(result.doc!.beats[0]).toEqual(doc.beats[0]);
    expect(result.doc!.beats[1].layers.map((layer) => layer.id)).toEqual(['new']);
    expect(result.mergedSource).not.toContain('deleteLayer');
    const invalid = native(doc, { id: 'second', replaceLayers: true, layers: [{ id: 'bad', kind: 'model3d', assembly3d: 'Group3D', parts3d: [] }] }, { rebuild: true })!;
    expect(invalid.ok).toBe(false);
    expect(doc.beats[1].layers[0].id).toBe('old');
    expect(native(doc, { id: 'second', replaceLayers: true, layers: [] }, { rebuild: true })?.ok).toBe(false);
    expect(native(doc, { id: 'second', durationSec: 4 }, { rebuild: true })?.ok).toBe(false);
    expect(() => applyStudioEdits(doc, [{ operation: 'patchBeat', targetIds: ['second'], options: { replaceLayers: true, patch: { layers: [] } } }])).toThrow(/empty layer array/);
    const scoped = scopeDocToBeat({ ...doc, title: 'Should not leak', beats: doc.beats.map((beat) => beat.id === 'second' ? { ...beat, durationSec: 4 } : { ...beat, durationSec: 9 }) }, doc, 'second', true);
    expect(scoped.title).toBe(doc.title); expect(scoped.beats[0]).toEqual(doc.beats[0]); expect(scoped.beats[1].durationSec).toBe(4);
    expect(scopeDocToBeat({ ...doc, title: 'No target' }, doc, 'absent', true)).toEqual(doc);
  });

  it('compiles bounded SVG, rejects malformed SVG and empty Group3D, heals camera stops and preserves prior groups', () => {
    const doc = base();
    expect(native(doc, { id: 'second', layers: [{ id: 'svg', kind: 'svg', svg: '<svg></svg>' }] })?.ok).toBe(false);
    const svg = native(doc, { id: 'second', layers: [{ id: 'svg', kind: 'svg', svg: '<svg viewBox="0 0 100 100"><rect x="10" y="10" width="20" height="20"/></svg>' }] })!;
    expect(svg.ok, svg.telemetry.rejectedOps.join('; ')).toBe(true); expect(svg.doc!.beats[1].layers.find((layer) => layer.id === 'svg')?.kind).toBe('vector');
    const camera = native(doc, { id: 'second', camera: { camera2dPath: [{ t: 0, x: 50 }, { t: 100, x: 60 }] } })!;
    expect(camera.ok, camera.telemetry.rejectedOps.join('; ')).toBe(true);
    expect(camera.doc!.beats[1].camera.camera2dPath?.map((stop) => stop.atPct)).toEqual([0, 1]);
    const group = stageLayerSchema.parse({ id: 'group', kind: 'model3d', assembly3d: 'Group3D', parts3d: [{ id: 'core', kind: 'Primitive3D', primitiveShape: 'sphere', position: [0, 0, 0] }] });
    const existing = { ...doc, beats: [{ ...doc.beats[0] }, { ...doc.beats[1], layers: [group] }] };
    const revised = applyStudioEdits(existing, [{ operation: 'patchLayer', targetIds: ['group'], options: { patch: { primitiveColor: '#FF0000' } } }]);
    expect(revised.beats[1].layers[0].parts3d).toHaveLength(1);
    expect(() => applyStudioEdits(existing, [{ operation: 'patchLayer', targetIds: ['group'], options: { patch: { assembly3d: 'Group3D', parts3d: [] } } }])).toThrow(/non-empty/);
  });

  it('compiles grouped SVG edits without stale contours or lost locked artwork', () => {
    const svg = (paths: string) => `<svg viewBox="0 0 100 100"><g transform="translate(2 3), "><path d="M 0 0 L 20 20" fill="none" stroke="#ABCDEF"/>${paths}</g></svg>`;
    const original = native(base(), { id: 'second', layers: [{ id: 'svg', kind: 'svg', svg: svg('<path id="extra" d="M 20 20 L 30 30"/>'), opacity: 0.8, entrance: 'none' }] })!;
    expect(original.ok, original.telemetry.rejectedOps.join('; ')).toBe(true);
    const first = original.doc!.beats[1].layers.find((layer) => layer.id === 'svg')!;
    expect(first).toMatchObject({ kind: 'vector', opacity: 0.8, entrance: 'none', vectorStroke: { color: '#ABCDEF' } });
    expect(original.doc!.beats[1].layers.some((layer) => layer.id === 'svg-extra')).toBe(true);
    const patched = native(original.doc!, { id: 'second', layers: [{ id: 'svg', kind: 'svg', svg: svg('') }] })!;
    expect(patched.ok, patched.telemetry.rejectedOps.join('; ')).toBe(true);
    expect(patched.doc!.beats[1].layers.some((layer) => layer.id === 'svg-extra')).toBe(false);
    expect(patched.doc!.beats[1].layers.find((layer) => layer.id === 'svg')).toMatchObject({ opacity: 0.8, entrance: 'none' });
    const locked = { ...original.doc!, beats: original.doc!.beats.map((beat) => beat.id === 'second' ? { ...beat, layers: beat.layers.map((layer) => layer.id === 'svg-extra' ? { ...layer, locked: true } : layer) } : beat) };
    expect(native(locked, { id: 'second', layers: [{ id: 'svg', kind: 'svg', svg: svg('') }] })?.ok).toBe(false);
    const rawPatch = applyStudioEdits(original.doc!, [{ operation: 'patchLayer', targetIds: ['svg'], options: { patch: { svg: svg(''), opacity: 0.6 } } }]);
    expect(rawPatch.beats[1].layers.some((layer) => layer.id === 'svg-extra')).toBe(false);
    expect(rawPatch.beats[1].layers.find((layer) => layer.id === 'svg')?.opacity).toBe(0.6);
  });

  it('honors Skill sound choices and explicit storyboard overrides without confusing SFX silence with voice silence', () => {
    const skill = getSkillById('swiss-brutalist-grid')!;
    const silent = { ...skill, docPatch: { ...skill.docPatch, audio: { musicBed: 'none', soundPack: 'silent' } } };
    const blank = base();
    expect(ensureSoundPlan(blank, blank, '', silent).doc.audio).toMatchObject({ musicEnabled: false, musicBed: 'none', sfxEnabled: false, soundPack: 'silent' });
    expect(ensureSoundPlan(blank, blank, 'piano chord music; clean glass SFX', silent).doc.audio).toMatchObject({ musicEnabled: true, musicBed: 'pianoChord', sfxEnabled: true, soundPack: 'cleanGlass' });
    const named = { ...skill, docPatch: { ...skill.docPatch, audio: { musicBed: 'editorialDrone', soundPack: 'editorialAnalog' } } };
    expect(ensureSoundPlan(blank, blank, 'background music and SFX', named).doc.audio).toMatchObject({ musicEnabled: true, musicBed: 'editorialDrone', sfxEnabled: true, soundPack: 'editorialAnalog' });
    const narrated = { ...blank, beats: [{ ...blank.beats[0], voiceoverLine: 'Spoken words.' }] };
    expect(ensureSoundPlan(narrated, blank, 'No sound effects', named).doc.audio).toMatchObject({ voiceoverEnabled: true, sfxEnabled: false });
    expect(ensureSoundPlan(narrated, blank, 'Silent', named).doc.audio).toMatchObject({ voiceoverEnabled: false, musicEnabled: false, sfxEnabled: false });
  });

  it('requires unique outgoing morph anchors and fills non-authored transition timing', () => {
    const doc = base();
    const result = native(doc, { id: 'second', transitionOut: 'magicMoveMorph', layers: [{ id: 'solo', kind: 'vector', vectorPrimitive: 'circle' }] })!;
    expect(result.doc!.beats[1].transitionOut).toBe('baselineMaskWipe');
    expect(sharedMorphAnchors([{ morphId: 'same' }, { morphId: 'same' }], [{ morphId: 'same' }])).toEqual([]);
    expect(sharedMorphAnchors([{ morphId: 'same' }], [{ morphId: 'same' }])).toEqual(['same']);
    expect(withTransitionDefaults({ transitionDurationSec: 0.8 })).toMatchObject({ transitionDurationSec: 0.8, transitionOverlapSec: 0.12, transitionEasing: 'expoInOut' });
    expect(fallbackTransition(getSkillById('swiss-brutalist-grid'))).toBe('splitColumnShutter');
    const emptyNext = { ...doc, beats: [doc.beats[0], { ...doc.beats[1], layers: [] }] };
    const planned = plan();
    const outgoing = compileNativeBeat(JSON.stringify({ beat: { id: 'first', transitionOut: 'magicMoveMorph', layers: [{ id: 'anchor', kind: 'vector', vectorPrimitive: 'line', morphId: 'rule' }] } }), { baseDoc: emptyNext, targetId: 'first', beatIndex: 0, planBeat: { ...planned.beats[0], morphAnchors: ['rule'] }, nextPlanBeat: { ...planned.beats[1], morphAnchors: ['rule'] } })!;
    expect(outgoing.ok).toBe(true); expect(outgoing.doc!.beats[0].transitionOut).toBe('magicMoveMorph');
  });

  it('preserves Skill aspect/audio/motion blur and explicit owner silence', () => {
    const skill = getSkillById('swiss-brutalist-grid')!;
    const patched = { ...skill, docPatch: { ...skill.docPatch, format: { aspectRatio: '4:5' }, motionBlur: { enabled: true, shutterAngleDeg: 210, samples: 8 }, audio: { soundPack: 'editorialAnalog', musicBed: 'pianoChord' } } };
    const blank = base();
    const applied = applyTasteSkillToDoc(blank, patched);
    expect(applied.format.aspectRatio).toBe('4:5');
    expect(applied.audio).toMatchObject({ soundPack: 'editorialAnalog', musicBed: 'pianoChord', sfxEnabled: true, musicEnabled: true });
    expect(applied.motionBlur).toMatchObject({ enabled: true, shutterAngleDeg: 210 });
    expect(enforceSkillRulesOnDoc({ ...applied, audio: { ...applied.audio, soundPack: 'silent', musicBed: 'none', sfxEnabled: false, musicEnabled: false } }, patched).doc.audio).toMatchObject({ soundPack: 'editorialAnalog', musicBed: 'pianoChord' });
    const owner = { ...blank, audio: { ...blank.audio, selectionSource: 'user' as const } };
    expect(applyTasteSkillToDoc(owner, patched).audio).toEqual(owner.audio);
    expect(inferStoryboardSoundPlan(blank.audio, 'No music; clean glass SFX')).toMatchObject({ musicEnabled: false, musicBed: 'none', sfxEnabled: true, soundPack: 'cleanGlass' });
    expect(ensureSoundPlan({ ...blank, beats: [{ ...blank.beats[0], voiceoverLine: 'Spoken.' }] }, blank, 'No voiceover; piano chord music').doc.audio).toMatchObject({ voiceoverEnabled: false, musicEnabled: true, musicBed: 'pianoChord' });
  });

  it('sweeps remaining scripted beats without replacing custom clips or stale signatures', () => {
    const doc = base();
    const scripted = { ...doc, audio: { ...doc.audio, voiceoverEnabled: true }, beats: doc.beats.map((beat, i) => ({ ...beat, voiceoverLine: `Line ${i + 1}.` })) };
    expect(remainingVoiceoverBeatIds(scripted)).toEqual(['first', 'second']);
    const custom = { ...scripted, beats: scripted.beats.map((beat, i) => i === 0 ? { ...beat, voiceoverAudioDataUrl: 'data:audio/wav;base64,AA' } : beat) };
    expect(remainingVoiceoverBeatIds(custom)).toEqual(['second']);
    const generated = { ...custom, beats: custom.beats.map((beat) => ({ ...beat, voiceoverAudioDataUrl: 'data:audio/wav;base64,BB', voiceoverClipSig: voiceoverClipSignature(custom, beat), voiceoverDurationSec: 3 })) };
    const merged = mergeAutoVoiceoverClips(custom, generated);
    expect(merged.appliedCount).toBe(1);
    expect(merged.doc.beats[0].voiceoverAudioDataUrl).toBe('data:audio/wav;base64,AA');
    expect(remainingVoiceoverBeatIds(merged.doc)).toEqual([]);
    const stale = { ...scripted, beats: scripted.beats.map((beat) => ({ ...beat, voiceoverAudioDataUrl: 'data:audio/wav;base64,AA', voiceoverClipSig: 'stale', voiceoverDurationSec: 3 })) };
    expect(remainingVoiceoverBeatIds(stale)).toEqual(['first', 'second']);
    const superseded = mergeAutoVoiceoverClips({ ...scripted, beats: scripted.beats.map((beat) => ({ ...beat, voiceoverLine: 'New owner words.' })) }, generated);
    expect(superseded.appliedCount).toBe(0);
    const lockedTiming = { ...scripted, beats: scripted.beats.map((beat) => ({ ...beat, durationSec: 8, visualDurationSec: 8, visualDurationLocked: true })) };
    expect(mergeAutoVoiceoverClips(lockedTiming, generated).doc.beats[1].durationSec).toBe(8);
    expect(synthesizedBeatDuration(5.4)).toBe(6);
  });

  it('moves model artwork instead of text and preserves grouped geometry and locks', () => {
    const doc = base();
    const text = stageLayerSchema.parse({ id: 'title', kind: 'text', text: 'Read me', x: 50, y: 30, widthPct: 65, z: 5 });
    const model = stageLayerSchema.parse({ id: 'hero', kind: 'model3d', assembly3d: 'Primitive3D', primitiveShape: 'torus', x: 50, y: 30, widthPct: 42, z: 8 });
    const colliding = { ...doc, beats: [{ ...doc.beats[0], layers: [model, text] }] };
    expect(analyzeLayoutOverlaps(colliding).length).toBeGreaterThan(0);
    const repaired = repairLayoutOverlaps(colliding);
    expect(repaired.movedLayerIds).toContain('hero');
    expect(repaired.doc.beats[0].layers.find((layer) => layer.id === 'title')).toEqual(text);
    const grouped = { ...doc, beats: [{ ...doc.beats[0], layers: [{ ...model, groupId: 'specimen', x: 8 }, { ...text, groupId: 'specimen', x: 12, y: 35 }] }] };
    const guarded = guardAgentBeatGeometry(grouped, 'first');
    const dx = guarded.doc.beats[0].layers[0].x - 8;
    expect(guarded.doc.beats[0].layers[1].x - 12).toBeCloseTo(dx, 3);
    const locked = { ...doc, beats: [{ ...doc.beats[0], layers: [{ ...model, locked: true, x: 1 }] }] };
    expect(guardAgentBeatGeometry(locked).doc.beats[0].layers[0].x).toBe(1);
    const lockedGroup = { ...grouped, beats: [{ ...grouped.beats[0], layers: grouped.beats[0].layers.map((layer, index) => index === 0 ? { ...layer, locked: true } : layer) }] };
    expect(guardAgentBeatGeometry(lockedGroup).doc.beats[0].layers).toEqual(lockedGroup.beats[0].layers);
  });

  it('adds motion only to still 3D heroes and scopes Judge requirements to Skill dimensions', () => {
    const skill = getSkillById('obsidian-macro-hardware')!;
    const doc = base();
    const model = stageLayerSchema.parse({ id: 'model', kind: 'model3d', assembly3d: 'Primitive3D', primitiveShape: 'torus', x: 50, y: 55, widthPct: 42 });
    const motion = applyMotionFloor({ ...doc, tasteSkillId: skill.id, beats: [{ ...doc.beats[0], layers: [model] }] }, undefined);
    expect(motion.doc.beats[0].layers[0].motionKeyframes?.some((key) => key.channel === 'rot3dY')).toBe(true);
    expect(motion.doc.beats[0].layers[0].spinSpeed).toBeGreaterThan(0);
    const twoD = buildBlindJudgeRequest(['Beat 1: title'], undefined, getSkillById('swiss-brutalist-grid'));
    expect(twoD.user).toContain('This Skill is 2D: do not penalize the absence of 3D');
    expect(twoD.user).not.toContain('missing hybrid 3D');
    expect(buildBlindJudgeRequest(['Beat 1: title'], undefined, skill).user).toContain('coverage across the film rather than on each beat');
  });
});
