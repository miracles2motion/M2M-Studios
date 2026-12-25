import { describe, expect, it } from 'vitest';
import { compileNativeBeat, extractNativeBeat } from '../ai/nativeBeat';
import { buildBeatUserContext, buildStaticBuildContext, contextTier } from '../ai/buildContext';
import { describeChangedBeatsForJudge, judgeFixPolicy, parseJudgeVerdict } from '../ai/designJudge';
import { scopeDocToBeat } from '../ai/changeReceipt';
import { auditBeatQuality } from '../ai/qualityLoop';
import { isProviderCapacityFailure, providerRecoveryMessage } from '../ai/providerRecovery';
import { getSkillById, resolveNamedSkillRequest } from '../marketplace/tasteSkillsRegistry';
import { applyStudioEdits } from '../ai/studioEdits';
import type { TasteSkillSpec } from '../marketplace/tasteSkillTypes';
import { applySkillBeatPolarity, expandSkillPlate } from '../marketplace/skillPlates';
import { expandVectorMacro } from '../vector/proceduralMacros';
import { isBackwardPlaybackScrub, mergeAutoVoiceoverClips, scaleBeatTiming, voiceoverClipSignature, voiceoverNeedsSynthesis } from '../audio/voiceoverState';
import { implementationPlanSchema, motionDocSchema } from '../types/motionDoc';
import { globalLayersForBeat } from '../stage/globalLayers';
import { resolveLayerBackingFill } from '../stage/stageContrast';
import { aspectFromOrientationText, isStandaloneOrientationIntent } from '../rail/planComposer';
import { autoFixLowContrastText } from '../ops/hydrateSkillComponents';

const skill = (): TasteSkillSpec => ({ ...getSkillById('swiss-brutalist-grid')!, id: 'obsidian-atelier-monograph', dimensionProfile: '2d+3d', plates: [{ id: 'specimen', name: 'Specimen', description: '3D specimen with caption', camera: { preset: 'frontClean', move: 'orbitLeft' }, slots: [{ slot: 'hero', kind: 'model3d', x: 40, y: 55, widthPct: 50, align: 'center' }, { slot: 'headline', kind: 'text', x: 8, y: 20, widthPct: 40, align: 'left', componentId: 'swiss-hero-title' }, { slot: 'caption', kind: 'text', x: 8, y: 80, widthPct: 30, align: 'left' }] }] });
const doc = () => motionDocSchema.parse({ title: 'Native test', format: { aspectRatio: '9:16' }, tasteSkillId: 'swiss-brutalist-grid', beats: [{ id: 'first', role: 'hook', durationSec: 5, layers: [{ id: 'hero', kind: 'model3d', assembly3d: 'Primitive3D', primitiveShape: 'torus', morphId: 'shared-rule', x: 50, y: 55, widthPct: 35 }] }, { id: 'second', role: 'mechanism', durationSec: 5, layers: [{ id: 'earlier', kind: 'text', text: 'Earlier', x: 50, y: 30 }] }] });
const plan = () => implementationPlanSchema.parse({ id: 'plan', title: 'Native', beats: [{ n: 1, title: 'First', durationSec: 5, beatId: 'first' }, { n: 2, title: 'Second', durationSec: 5, beatId: 'second', heroMedium: '3d-primitive', componentRefs: ['swiss-hero-title'], morphAnchors: ['shared-rule'] }], createdAt: 1, updatedAt: 1 });

function native(base = doc(), raw: unknown = { beat: { id: 'second', durationSec: 6, layers: [{ id: 'new', kind: 'text', text: 'New', x: 50, y: 60 }] } }, revision = false) {
  return compileNativeBeat(JSON.stringify(raw), { baseDoc: base, targetId: 'second', beatIndex: 1, revision, planBeat: plan().beats[1] });
}

describe('Architecture v2 — native beat transaction', () => {
  it('extracts fenced JSON, rejects mismatched beat IDs and strips project patches outside beat 1', () => {
    expect(extractNativeBeat('<think>hidden</think>\n```json\n{"beat":{"id":"second","layers":[]}}\n```')?.payload?.beat).toEqual({ id: 'second', layers: [] });
    expect(native(doc(), { beat: { id: 'foreign', durationSec: 6, layers: [] } })?.ok).toBe(false);
    const stray = native(doc(), { projectPatch: { title: 'No' }, beat: { id: 'second', durationSec: 6, layers: [] } } as never)!;
    expect(stray.ok).toBe(true); expect(stray.doc?.title).toBe(doc().title); expect(stray.telemetry.autoHealed.some((note) => /stripped projectPatch/.test(note))).toBe(true);
    expect(native(doc(), { beat: { id: 'second', durationSec: 6, layers: [{ id: 'x', kind: 'model3d', assembly3d: 'Primitive3D', primitiveShape: 'torus', x: 50, y: 55 }] } })?.ok).toBe(false);
    expect(native({ ...doc(), tasteSkillId: undefined }, { beat: { id: 'second', durationSec: 6, layers: [{ id: 'x', kind: 'model3d', assembly3d: 'Primitive3D', primitiveShape: 'torus', x: 50, y: 55 }] } })?.ok).toBe(true);
  });
  it('compiles only the target, binds planned components and preserves adjacent morph anchors', () => {
    const base = doc();
    const compiled = native(base, { beat: { id: 'second', durationSec: 6, layers: [{ id: 'new', kind: 'vector', vectorPrimitive: 'circle', x: 50, y: 55, widthPct: 35 }] } } as never)!;
    expect(compiled.ok, compiled.telemetry.syntaxWarnings.join('; ')).toBe(true);
    expect(compiled.doc!.beats[0]).toEqual(base.beats[0]);
    expect(compiled.doc!.beats[1].layers.some((layer) => layer.componentRef === 'swiss-hero-title')).toBe(true);
    expect(compiled.doc!.beats[1].layers.find((layer) => layer.id === 'new')?.morphId).toBe('shared-rule');
    expect(scopeDocToBeat({ ...compiled.doc!, beats: compiled.doc!.beats.map((beat) => ({ ...beat, durationSec: 9 })) }, base, 'second').beats[0]).toEqual(base.beats[0]);
  });
  it('rejects model-invented GLB bytes and reports invalid layers without deleting prior work', () => {
    const base = { ...doc(), tasteSkillId: undefined };
    const failed = native(base, { beat: { id: 'second', layers: [{ id: 'x', kind: 'model3d', assembly3d: 'CustomGlb', glbDataUrl: 'data:model/gltf-binary;base64,AAAA' }] } } as never)!;
    expect(failed.doc?.beats[1].layers.some((layer) => layer.id === 'x')).toBe(false);
    expect(failed.telemetry.autoHealed.some((message) => /asset bytes|Dropped invalid layer/i.test(message))).toBe(true);
    expect(base.beats[1].layers[0].id).toBe('earlier');
  });
  it('does not materialize generic 3D when the provider omits it or duplicate hydrated recipes', () => {
    const base = doc();
    const result = native(base, { beat: { id: 'second', layers: [{ id: 'title', kind: 'text', text: 'API' }] } })!;
    expect(result.ok, result.telemetry.rejectedOps.join('; ')).toBe(true); expect(result.doc!.beats[1].layers.some((layer) => layer.kind === 'model3d')).toBe(false); expect(result.telemetry.autoHealed.some((note) => /no 3D was injected/i.test(note))).toBe(true);
    const hydrated = { ...base, beats: base.beats.map((beat, index) => index === 1 ? { ...beat, layers: [{ ...beat.layers[0], componentId: 'swiss-hero-title' }] } : beat) };
    const second = native(hydrated, { beat: { id: 'second', layers: [] } })!;
    expect(second.doc!.beats[1].layers.filter((layer) => layer.componentRef === 'swiss-hero-title')).toHaveLength(0);
  });
  it('salvages valid artwork on a new target and supports scoped surgical deletion', () => {
    const base = { ...doc(), tasteSkillId: undefined };
    const newBeat = compileNativeBeat(JSON.stringify({ beat: { id: 'third', layers: [{ id: 'x', kind: 'model3d', assembly3d: 'CustomGlb', glbDataUrl: 'data:model/gltf-binary;base64,AAAA' }, { id: 'valid', kind: 'text', text: 'Kept' }] } }), { baseDoc: base, beatIndex: 2 })!;
    expect(newBeat.ok).toBe(true); expect(newBeat.doc!.beats[2].layers.map((layer) => layer.id)).toEqual(['valid']);
    expect(newBeat.telemetry.autoHealed.some((message) => /Dropped invalid layer/.test(message))).toBe(true);
    const deleted = native(base, { beat: { id: 'second', deleteLayerIds: ['earlier'] } }, true)!;
    expect(deleted.ok, deleted.telemetry.rejectedOps.join('; ')).toBe(true); expect(deleted.doc!.beats[1].layers).toEqual([]); expect(deleted.doc!.beats[0]).toEqual(base.beats[0]);
    expect(native(base, { beat: { id: 'second', deleteLayerIds: ['hero'] } }, true)?.ok).toBe(false);
  });
  it('keeps sparse revision layers surgical and preserves authored fields', () => {
    const base = doc(); base.beats[1].layers[0] = { ...base.beats[1].layers[0], fontSizeMu: 8, customColor: '#FF0000', colorTone: 'custom' };
    const revised = native(base, { beat: { id: 'second', layers: [{ id: 'earlier', text: 'Fixed' }] } }, true)!;
    expect(revised.ok, revised.telemetry.rejectedOps.join('; ')).toBe(true); expect(revised.doc!.beats[1].layers[0]).toMatchObject({ id: 'earlier', text: 'Fixed', fontSizeMu: 8, customColor: '#FF0000' });
    expect(base.beats[1].layers[0].text).toBe('Earlier');
  });
});

describe('Architecture v2 — plates, macros and 9:16 chrome', () => {
  it('expands authored plate coordinates for 9:16 and honors explicit positions', () => {
    const active = skill();
    const beat = expandSkillPlate({ id: 'second', plateRef: 'specimen', slotBindings: { hero: { kind: 'model3d', assembly3d: 'Primitive3D', primitiveShape: 'torus' }, headline: 'API', caption: { text: 'A messenger', x: 65 } } }, active, '9:16');
    const layers = beat.layers as Record<string, unknown>[];
    expect(beat.camera).toEqual({ preset: 'frontClean', move: 'orbitLeft' });
    expect(layers.find((layer) => layer.id === 'second-hero')).toMatchObject({ x: 50, y: 60, widthPct: 70 });
    expect(layers.find((layer) => layer.id === 'second-headline')).toMatchObject({ x: 50, y: 24, componentRef: 'swiss-hero-title', slots: { headline: 'API' } });
    expect(layers.find((layer) => layer.id === 'second-caption')).toMatchObject({ x: 65, y: 76 });
    expect(applySkillBeatPolarity({ colorMode: 'accent' }, active)).toMatchObject({ backgroundOverride: { enabled: true, family: 'solid', preset: 'solidColor', customBgColor: active.palette.accent } });
  });
  it('produces editable vector geometry and rejects retired public macros', () => {
    const vector = expandVectorMacro({ id: 'ticks', kind: 'vector', vectorMacro: 'radialTicks', vectorMacroParams: { count: 12 } });
    expect(vector.vectorPrimitive).toBe('path'); expect((vector.vectorPathData as string).match(/ M /g)?.length).toBe(11); expect(vector.vectorFill).toEqual({ kind: 'none' });
    expect(vector).toMatchObject({ vectorMacro: 'radialTicks', vectorMacroParams: { count: 12 } });
    expect(expandVectorMacro({ ...vector, heightScale: 1.5 }).heightScale).toBe(1.5);
    expect(() => expandVectorMacro({ id: 'gear', kind: 'model3d', vectorMacro: 'precisionGear', vectorMacroParams: { teeth: 12 } })).toThrow(/Unknown/);
    expect(() => expandVectorMacro({ id: 'frame', kind: 'vector', vectorMacro: 'deviceFrame' })).toThrow(/Unknown/);
    expect(() => expandVectorMacro({ vectorMacro: 'invented' })).toThrow(/Unknown/);
  });
  it('normalizes provider-friendly 3D and widget fields without dropping authored content', () => {
    const base = { ...doc(), tasteSkillId: undefined }; const group = { ...plan().beats[1], heroMedium: '3d-group' as const };
    const result = compileNativeBeat(JSON.stringify({ beat: { id: 'second', layers: [{ id: 'group', kind: 'model3d', assembly3d: 'Group3D', parts3d: [{ id: 'part', kind: 'Primitive3D', primitiveShape: 'sphere', position: { x: 0, y: 1, z: 0 } }] }, { id: 'widget', kind: 'widget', widgetKind: 'CodeDiffWindow', widgetData: { title: 'Example', code: 'GET /photos' } }] } }), { baseDoc: base, targetId: 'second', beatIndex: 1, planBeat: group })!;
    expect(result.ok, result.telemetry.rejectedOps.join('; ')).toBe(true); expect(result.doc!.beats[1].layers.find((layer) => layer.id === 'group')?.parts3d?.[0].position).toEqual([0, 1, 0]); expect(result.doc!.beats[1].layers.find((layer) => layer.id === 'widget')).toMatchObject({ widgetTitle: 'Example', widgetData: { items: ['GET /photos'] } });
  });
  it('regenerates a procedural path when only its parameters change', () => {
    const base = doc(); base.beats[1].layers = [{ ...base.beats[1].layers[0], kind: 'vector', vectorMacro: 'radialTicks', vectorMacroParams: { count: 12 } }];
    const result = applyStudioEdits(base, [{ operation: 'patchLayer', targetIds: ['earlier'], options: { patch: { vectorMacroParams: { count: 8 } } } }]);
    expect(result.beats[1].layers[0].vectorMacroParams).toEqual({ count: 8 });
    expect(result.beats[1].layers[0].vectorPathData?.match(/ M /g)?.length).toBe(7);
  });
  it('keeps global chrome within portrait safe bands and exposes runtime palette tokens', () => {
    const base = doc(); base.globalLayers = [{ id: 'top', kind: 'text', text: '{{beat.index}}', x: 25, y: 10, widthPct: 20 }, { id: 'bottom', kind: 'text', text: '{{beat.total}}', x: 75, y: 90, widthPct: 20 }].map((layer) => ({ ...layer, placement: 'aboveBeat' as const })) as typeof base.globalLayers;
    const overlays = globalLayersForBeat(base, 0).above;
    expect(overlays[0]).toMatchObject({ x: 28, y: 6, text: '1' }); expect(overlays[1]).toMatchObject({ x: 72, y: 94, text: '2' });
  });
});

describe('Architecture v2 — context and scoped QA/judge', () => {
  it('finds explicitly named registered Skills without silently aliasing unknown styles', () => {
    const active = skill();
    expect(resolveNamedSkillRequest("Create a 9:16 film explaining What's an API? using Obsidian Atelier Monograph", [active])).toEqual({ name: active.name, skill: active });
    expect(resolveNamedSkillRequest('using obsidian-atelier-monograph', [active]).skill?.id).toBe(active.id);
    expect(resolveNamedSkillRequest('using Obsidian Atelier Monograph', [])).toEqual({ name: 'Obsidian Atelier Monograph' });
    expect(resolveNamedSkillRequest('build a film using our skill', [])).toEqual({});
    expect(resolveNamedSkillRequest('build a film with narration', [])).toEqual({});
    expect(resolveNamedSkillRequest('Matching Taste Skill: align palette, font pairing, and motion DNA with the closest Taste Skill for this aesthetic.', [])).toEqual({});
    expect(resolveNamedSkillRequest('For every screen capture, product photo, or video insert in a shot, author a replaceable media slot with realistic widthPct matching the reference framing.\nMatching Taste Skill: align palette, font pairing, and motion DNA with the closest Taste Skill for this aesthetic.', [])).toEqual({});
    expect(resolveNamedSkillRequest('plan a film about Swiss Brutalist Grid', [getSkillById('swiss-brutalist-grid')!])).toEqual({});
  });
  it('keeps film intent separate from standalone orientation commands', () => {
    expect(isStandaloneOrientationIntent('make a film for reels')).toBe(false);
    expect(isStandaloneOrientationIntent('Create a vertical film explaining an API')).toBe(false);
    expect(aspectFromOrientationText('make a film for reels')).toBe('9:16');
    expect(isStandaloneOrientationIntent('make it vertical')).toBe(true);
    expect(isStandaloneOrientationIntent('switch canvas to 4:5')).toBe(true);
    expect(isStandaloneOrientationIntent('make the film vertical')).toBe(true);
  });
  it('keeps static system context stable and target user context compact', () => {
    const active = skill(), base = doc(), row = plan().beats[1];
    const blocks = buildStaticBuildContext(active);
    expect(blocks.map((block) => block.text)).toEqual(buildStaticBuildContext(active).map((block) => block.text));
    expect(blocks.every((block) => block.stable)).toBe(true);
    const context = buildBeatUserContext({ doc: base, plan: plan(), beat: row, tier: 'compact' });
    expect(context.length).toBeLessThan(7000); expect(context).toContain('shared-rule'); expect(context).not.toContain('Earlier');
    expect(contextTier({ contextLength: 256000, supportsReasoning: true })).toBe('cinema'); expect(contextTier({ contextLength: 32000, supportsReasoning: true })).toBe('compact');
  });
  it('injects the inkShort block from prompt intent on a blank canvas (v0.14.21 catch-22)', () => {
    const base = doc();
    expect(base.inkShortProfile).toBeUndefined();
    const animeRow = { ...plan().beats[1], visualDirection: 'anime character hero in a trench coat walks through blue rain' };
    const withIntent = buildBeatUserContext({ doc: base, plan: plan(), beat: animeRow, tier: 'standard' });
    expect(withIntent).toContain('INK-STORY-SHORTS');
    expect(withIntent).toContain('char3dRig');
    const neutral = buildBeatUserContext({ doc: base, plan: plan(), beat: plan().beats[1], tier: 'standard' });
    expect(neutral).not.toContain('INK-STORY-SHORTS');
    const viaNotes = buildBeatUserContext({ doc: base, plan: plan(), beat: plan().beats[1], tier: 'standard', queueNotes: 'make a story short about a hooded hunter' });
    expect(viaNotes).toContain('char3dRig');
  });
  it('describes only the target and bounds judge revisions', () => {
    const base = doc(); expect(describeChangedBeatsForJudge(base, ['earlier'], 'second')).toHaveLength(1); expect(describeChangedBeatsForJudge(base, ['earlier'], 'second')[0]).toContain('Earlier'); expect(describeChangedBeatsForJudge(base, ['earlier'], 'second')[0]).not.toContain('hero');
    expect(judgeFixPolicy(2, parseJudgeVerdict('{"score":5,"subjectGuess":"API","issues":[]}'), 'education')).toBe('ask-owner');
    expect(auditBeatQuality(base, 'second')?.doc.beats).toHaveLength(1);
  });
  it('resolves grouped vector backing and preserves explicitly contrast-safe ink', () => {
    const base = doc(); const backing = { ...base.beats[0].layers[0], id: 'back', kind: 'vector' as const, groupId: 'card', z: 1, x: 50, y: 50, widthPct: 70, vectorPrimitive: 'rectangle' as const, vectorFill: { kind: 'solid' as const, color: '#090A0D', secondaryColor: '#090A0D', opacity: 1, angleDeg: 0 } };
    const text = { ...base.beats[1].layers[0], groupId: 'card', x: 50, y: 50, z: 20, colorTone: 'custom' as const, customColor: '#FFFFFF' };
    expect(resolveLayerBackingFill(text, [backing, text], '#FFFFFF', base, base.beats[0])).toBe('#090A0D');
    const fixed = autoFixLowContrastText({ ...base, beats: [{ ...base.beats[0], layers: [backing, text] }] }).doc;
    expect(fixed.beats[0].layers.find((layer) => layer.id === text.id)?.customColor).toBe('#FFFFFF');
  });
});

describe('Architecture v2 — provider and audio recovery', () => {
  it('recognizes capacity failures without silently changing the provider', () => {
    expect(isProviderCapacityFailure({ httpStatus: 503, error: { code: '503', message: 'Service unavailable' } })).toBe(true);
    expect(isProviderCapacityFailure({ httpStatus: 200, error: { code: 'overloaded_error', message: 'Temporarily overloaded' } })).toBe(true);
    expect(isProviderCapacityFailure({ httpStatus: 401, error: { code: '401', message: 'Unauthorized' } })).toBe(false);
    expect(providerRecoveryMessage(2)).toContain('beat 2'); expect(providerRecoveryMessage(2)).toContain('switch provider');
  });
  it('scales timing proportionally and merges only current signatures and IDs', () => {
    const base = doc(); const beat = { ...base.beats[0], voiceoverLine: 'An API is a messenger.', inSec: undefined, layers: [{ ...base.beats[0].layers[0], inSec: 1, outSec: 4, motionKeyframes: [{ id: 'k1', easing: 'linear' as const, channel: 'x' as const, timeSec: 2, value: 1 }] }] };
    const scaled = scaleBeatTiming(beat, 10);
    expect(scaled.layers[0]).toMatchObject({ inSec: 2, outSec: 8, motionKeyframes: [{ channel: 'x', timeSec: 4, value: 1 }] });
    const generated = { ...base, beats: [{ ...beat, voiceoverAudioDataUrl: 'data:audio/wav;base64,AA', voiceoverClipSig: voiceoverClipSignature(base, beat), voiceoverDurationSec: 4, durationSec: 6 }] };
    const merged = mergeAutoVoiceoverClips({ ...base, audio: { ...base.audio, voiceAutoSyncEnabled: true }, beats: [beat] }, generated);
    expect(merged.appliedCount).toBe(1); expect(merged.doc.beats[0].durationSec).toBe(4.6);
    const stale = mergeAutoVoiceoverClips({ ...base, beats: [{ ...beat, voiceoverLine: 'A changed line.' }] }, generated);
    expect(stale.appliedCount).toBe(0); expect(voiceoverNeedsSynthesis({ ...base, audio: { ...base.audio, voiceoverEnabled: true, ttsEngine: 'byokCloud' }, beats: [beat] })).toBe(true);
    expect(isBackwardPlaybackScrub(10, 8)).toBe(true); expect(isBackwardPlaybackScrub(10, 9.95)).toBe(false);
  });
});
