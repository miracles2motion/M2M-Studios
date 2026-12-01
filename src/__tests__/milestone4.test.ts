import 'fake-indexeddb/auto';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createStreamingParser } from '@openuidev/lang-core';
import { describe, expect, it } from 'vitest';
import { generateStudioBackgroundPlate } from '../ai/bgGenerator';
import { applyClearScreenReset, buildCoDirectorSystemPrompt, buildSceneAwarenessSnapshot, formatRecentRailHistory, isClearScreenCommand, parseCoDirectorStream, parseRequestedDurationSec, runKeylessCoDirectorTurn } from '../ai/coDirectorBrain';
import { buildStoryboardFromReferenceAnalysis, inferClosestAspectRatio, segmentShotsFromLumaSamples } from '../ai/referenceVideoCloner';
import { createBlankProjectRecord, createStarterProjectRecord } from '../data/starterProjects';
import { serializeProjectJson } from '../export/projectJson';
import { buildQAReportOpenUICode, buildStoryboardSystemPrompt, chatRailLibrary } from '../openui/chatRailLibrary';
import { buildMotionStageSystemPrompt, compileOpenUILangToDoc, docToOpenUILang, extractOpenUICodeAndReasoning } from '../openui/motionStageLibrary';
import { healAndLintAIDoc, lintMotionDoc } from '../ops/lintMotionDoc';
import { ChatMarkdown } from '../rail/ChatMarkdown';
import { normalizeHexInput } from '../shell/HexColorField';
import { ensureUniqueStageIds, stageLayerSchema } from '../types/motionDoc';

describe('OpenUI compiler, explicit editing, advisory QA and reference analysis', () => {
  it('generates a creation-first editing contract instead of enforcing a fixed catalog/layout', () => {
    const record = createBlankProjectRecord();
    const stage = buildMotionStageSystemPrompt({ editMode: true, currentOpenUiProgram: docToOpenUILang(record.doc), lockedSummary: [] });
    const storyboard = buildStoryboardSystemPrompt({ aspectRatio: '9:16', renderMode: '2.5dSpatial' });
    expect(stage).toContain('EditBatch'); expect(stage).toContain('StudioEdit'); expect(stage).toContain('useUploadedModel'); expect(stage).toContain('user GLB');
    expect(stage).not.toMatch(/choose structured assemblies|VIBRANT 3D.*LAW|x=27|x=74/);
    expect(storyboard).toContain('StoryboardBlueprint'); expect(storyboard).toContain('BeatRow'); expect(storyboard).not.toContain('FocusCoreDome levitates');
  });

  it('losslessly round-trips saved legacy documents without offering their objects for new authoring', () => {
    const record = createStarterProjectRecord('tactile-clay-1x1');
    const code = docToOpenUILang(record.doc); expect(code).toContain('root = MotionVideo('); expect(code).toContain('Layer('); expect(code).toContain('Scene(');
    const result = compileOpenUILangToDoc({ rawModelOutput: code, baseDoc: record.doc });
    expect(result.ok, JSON.stringify(result.telemetry)).toBe(true); expect(result.doc!.beats).toEqual(record.doc.beats);
    expect(result.doc!.beats.some((beat) => beat.layers.some((layer) => layer.kind === 'model3d'))).toBe(true);
    expect(result.qa?.checks.filter((check) => check.severity === 'error')).toHaveLength(0);
  });

  it('strips model reasoning tags/fences and parses progressive vector statements without saving partial results', () => {
    const base = createBlankProjectRecord().doc;
    const raw = '<think>Internal fixture text.</think>\n```openui\ncfg = StageConfig("9:16", "2.5dSpatial", "warmPaper", "grid", "crosshairLedger", "geometricModern")\nv = VectorLayer("circle", "", 50, 50, 38, "#23B5D3", "", "#123456", 2)\nb1 = Beat("hook", 4, [v])\nroot = MotionVideo("Vector fixture", cfg, [b1])\n```';
    const extracted = extractOpenUICodeAndReasoning(raw); expect(extracted.reasoningCharsStripped).toBeGreaterThan(0); expect(extracted.code).not.toContain('<think>'); expect(extracted.code).not.toContain('```');
    const compiled = compileOpenUILangToDoc({ rawModelOutput: raw, baseDoc: base, streaming: true });
    expect(compiled.ok).toBe(true); expect(compiled.doc!.beats[0].layers[0].kind).toBe('vector'); expect(base.beats[0].layers).toHaveLength(0);
  });

  it('patches one legacy variable while preserving untouched beats and their complete properties', () => {
    const base = createStarterProjectRecord('editorial-pacing-9x16').doc;
    const result = compileOpenUILangToDoc({ rawModelOutput: 'l1_1 = TextLayer("Patched *surgical* headline.", "hero", 50, 44, 84, "center", 7.4, "primary", "wordBlurRise")', baseDoc: base, isPatch: true });
    expect(result.ok, JSON.stringify(result.telemetry)).toBe(true); expect(result.doc!.beats[0].layers[0].text).toContain('Patched'); expect(result.doc!.beats.slice(1)).toEqual(base.beats.slice(1));
  });

  it('enforces locks but no longer rewrites the owner\'s art, camera, copy or chosen atmosphere', () => {
    const base = createBlankProjectRecord().doc;
    base.beats[0].layers = [stageLayerSchema.parse({ id: 'owner', kind: 'text', text: 'Locked owner copy', locked: true })];
    const invalid = structuredClone(base); invalid.beats[0].layers[0].text = 'Unapproved change';
    const denied = healAndLintAIDoc(invalid, base); expect(denied.doc).toEqual(base); expect(denied.rejectedOps.length).toBeGreaterThan(0);
    const art = createStarterProjectRecord('tactile-clay-1x1').doc;
    art.background.family = 'threeWorld'; art.background.preset = 'dottedGlobe3D'; art.beats[0].camera.pitchX = 50;
    const preserved = healAndLintAIDoc(art, art); expect(preserved.doc).toEqual(art); expect(preserved.autoHealed).toEqual([]); expect(preserved.qa.visualQuality).toBe('not-evaluated');
  });

  it('parses authored storyboard/QA cards and still detects reference cuts/aspect ratios', () => {
    const code = 's1 = BeatRow(1, "hook", 4, "A ceramic bowl", "A potter shapes clay.", "Draw the bowl rim and silhouette from original Bezier paths.", "Follow the rim.")\nroot = StoryboardBlueprint("Ceramics", "9:16", "2.5dSpatial", 4, [s1])';
    const parser = createStreamingParser(chatRailLibrary.toJSONSchema()); expect(parser.set(code).root?.typeName).toBe('StoryboardBlueprint');
    const qa = buildQAReportOpenUICode({ qa: lintMotionDoc(createBlankProjectRecord().doc), validStatements: 2, autoHealed: [], rejectedOps: [] }); expect(createStreamingParser(chatRailLibrary.toJSONSchema()).set(qa).root?.typeName).toBe('QAReportCard');
    expect(inferClosestAspectRatio(1080, 1920)).toBe('9:16'); expect(inferClosestAspectRatio(1920, 1080)).toBe('16:9'); expect(inferClosestAspectRatio(1080, 1080)).toBe('1:1');
    const cuts = segmentShotsFromLumaSamples([{ timeSec: 0.5, lumaGrid: [20, 20, 20, 20] }, { timeSec: 2.6, lumaGrid: [180, 185, 190, 175] }, { timeSec: 5.2, lumaGrid: [25, 30, 22, 28] }, { timeSec: 8.4, lumaGrid: [200, 210, 195, 205] }], 11);
    expect(cuts.length).toBeGreaterThanOrEqual(3);
    expect(buildStoryboardFromReferenceAnalysis({ fileName: 'fixture.mp4', durationSec: 11, width: 1080, height: 1920, inferredAspect: '9:16', isDarkMood: true, contactSheetDataUrl: 'data:image/jpeg;base64,fixture', detectedShots: cuts })).toContain('StoryboardBlueprint');
  });

  it('keeps diagnostic secret scrubbing and labels procedural backdrop output as a substitute', async () => {
    const record = createBlankProjectRecord();
    const backdrop = await generateStudioBackgroundPlate({ prompt: 'A gallery fixture', byok: { providerId: 'openai', baseUrl: 'https://api.openai.com/v1', model: '', rememberKeyLocally: false, apiKey: '' }, accentHex: '#7C5CFF', secondaryHex: '#19D3DA', isDarkStage: true });
    expect(backdrop.ok).toBe(true); expect(backdrop.dataUrl).toMatch(/^data:image\//); expect(backdrop.source).not.toBe('byok-image-api');
    const secret = ['sk-proj', 'SECRET1234567890ABCDEFGHIJKLMN'].join('-');
    record.aiFlightLog.push({ turnId: 'fixture-flight', at: 1, phase: 'build', provider: 'fixture', model: 'fixture', httpStatus: 200, timing: { ttftMs: 1, totalMs: 2, streamChunks: 1, aborted: false }, promptDigest: { systemPromptHash: 'fnv1a_fixture', aspectRatio: '9:16', renderMode: '2.5dSpatial', beatCount: 1, lockedPaths: [] }, rawModelOutput: `Fixture diagnostic ${secret}`, openUiParse: { validStatements: 0, recoveredStatements: 0, syntaxWarnings: [], unknownComponents: [] }, linterReactions: { autoHealed: [], rejectedOps: [], autoRetryTriggered: false } });
    const json = serializeProjectJson({ project: record, includeDiagnostics: true, uiInteractionLog: [], renderDiagnostics: [] }); expect(json).toContain('fixture-flight'); expect(json).not.toContain(secret); expect(json).toContain('[REDACTED]'); expect(json).toContain('appVersion');
  });

  it('accepts explicit palette/lighting controls without injecting unrelated aesthetic changes', () => {
    for (const [input, output] of [['#7c5cff', '#7C5CFF'], ['00d2b4', '#00D2B4'], ['#f80', '#FF8800'], ['75F', '#7755FF']]) expect(normalizeHexInput(input)).toBe(output);
    expect(normalizeHexInput('#7C5C')).toBeNull();
    const base = createBlankProjectRecord().doc;
    const compiled = compileOpenUILangToDoc({ rawModelOutput: 'cfg = StageConfig("9:16", "2.5dSpatial", "obsidianInk", "materialStock", "obsidianAnodized", "geometricModern", "silent", 120, false, "macroKeyLight", "sand", true, "none", 0)\npalette = BrandPalette("#F26D50", "#55C1B5", "Owner palette")', baseDoc: base, isPatch: true });
    expect(compiled.ok).toBe(true); expect(compiled.doc!.background.preset).toBe('obsidianAnodized'); expect(compiled.doc!.background.lightingRig).toBe('macroKeyLight'); expect(compiled.doc!.brandKit.accent).toBe('#F26D50'); expect(compiled.doc!.audio.musicBed).toBe('none');
  });

  it('separates conversation from one complete action and does not fake keyless design work', () => {
    const record = createBlankProjectRecord();
    const noOp = runKeylessCoDirectorTurn({ userPrompt: 'Can you see the stage?', doc: record.doc, selectedBeatId: record.doc.beats[0].id, hasKey: false }); expect(noOp.actionKind).toBe('none'); expect(noOp.mutatedDoc).toBeUndefined();
    const parsed = parseCoDirectorStream('A proposal.\n```openui-stage\nroot = EditBatch([])\n```'); expect(parsed.actionKind).toBe('stage'); expect(parsed.replyText).toBe('A proposal.'); expect(parsed.inCodeBlock).toBe(false);
    const prompt = buildCoDirectorSystemPrompt({ project: record, selectedBeatId: record.doc.beats[0].id, selectedLayerId: null, hasVisionImageAttached: false }); expect(prompt).toContain('NO VISUAL IMAGE'); expect(prompt).toContain('uploaded'); expect(prompt).not.toContain('detailed thinking off');
  });

  it('rejects partial references instead of completing a film with canned content and clears explicitly', () => {
    const record = createBlankProjectRecord();
    expect(parseRequestedDurationSec('Make a 60-second film')).toBe(60); expect(parseRequestedDurationSec('one minute')).toBe(60);
    const failed = compileOpenUILangToDoc({ rawModelOutput: 'root = MotionVideo("Partial", cfg, [b1,b2,b3])', baseDoc: record.doc, isPatch: true }); expect(failed.ok).toBe(false); expect(failed.doc).toBeNull();
    expect(isClearScreenCommand('Clear screen')).toBe(true); expect(isClearScreenCommand('Do not clear screen')).toBe(false);
    const cleared = applyClearScreenReset(createStarterProjectRecord('editorial-pacing-9x16').doc); expect(cleared.beats).toHaveLength(1); expect(cleared.beats[0].layers).toHaveLength(0); expect(cleared.beats[0].headline).toBe('');
    const duplicate = structuredClone(cleared); duplicate.beats.push(structuredClone(duplicate.beats[0])); expect(new Set(ensureUniqueStageIds(duplicate).beats.map((beat) => beat.id)).size).toBe(2);
  });

  it('provides structured whole-film facts, relevant-beat details and readable Markdown without invented visual access', () => {
    const record = createStarterProjectRecord('phase4-workbench-lab');
    const data = JSON.parse(buildSceneAwarenessSnapshot(record.doc, 'p4-nodes', 'p4-curve'));
    expect(data.beats).toHaveLength(6); expect(data.selectedLayerId).toBe('p4-curve'); expect(data.geometryNotice).toContain('not proof of visual quality');
    expect(data.beats.find((beat: { id: string }) => beat.id === 'p4-nodes').layers.some((item: { bounds?: unknown }) => item.bounds)).toBe(true);
    record.rail.push({ id: 'recent', at: 1, role: 'user', text: 'Preserve the owner palette.' }); expect(formatRecentRailHistory(record)).toContain('Preserve the owner palette');
    const markup = renderToStaticMarkup(React.createElement(ChatMarkdown, { text: '| Item | Result |\n| --- | --- |\n| **One** | *Two* |' })); expect(markup).toContain('<table'); expect(markup).toContain('<strong'); expect(markup).not.toContain('**One**');
  });
});
