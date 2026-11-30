import 'fake-indexeddb/auto';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createStreamingParser } from '@openuidev/lang-core';
import { describe, expect, it } from 'vitest';
import { generateStudioBackgroundPlate } from '../ai/bgGenerator';
import {
  applyClearScreenReset,
  buildCoDirectorSystemPrompt,
  buildSceneAwarenessSnapshot,
  enforceFreshBackgroundIfNeeded,
  formatRecentRailHistory,
  isClearScreenCommand,
  parseCoDirectorStream,
  parseRequestedDurationSec,
  pickFreshArtDirections,
  runKeylessCoDirectorTurn,
} from '../ai/coDirectorBrain';
import {
  buildStoryboardFromReferenceAnalysis,
  inferClosestAspectRatio,
  segmentShotsFromLumaSamples,
} from '../ai/referenceVideoCloner';
import { createBlankProjectRecord, createStarterProjectRecord } from '../data/starterProjects';
import { serializeProjectJson } from '../export/projectJson';
import {
  buildQAReportOpenUICode,
  buildStoryboardSystemPrompt,
  chatRailLibrary,
  synthesizeOfflineStoryboardOpenUI,
} from '../openui/chatRailLibrary';
import {
  buildMotionStageSystemPrompt,
  compileOpenUILangToDoc,
  docToOpenUILang,
  extractOpenUICodeAndReasoning,
} from '../openui/motionStageLibrary';
import { healAndLintAIDoc, lintMotionDoc } from '../ops/lintMotionDoc';
import { ChatMarkdown } from '../rail/ChatMarkdown';
import { normalizeHexInput } from '../shell/HexColorField';
import { useStudioStore } from '../store/studioStore';
import { ensureUniqueStageIds, stageLayerSchema } from '../types/motionDoc';

describe('Milestone 4 — OpenUI Lang Compiler, mergeStatements Patcher, Auto-Healer & aiFlightLog', () => {
  it('generates OpenUI Lang system prompts for both motionStageLibrary and chatRailLibrary', () => {
    const starter = createStarterProjectRecord('focus-architecture-3d');
    const stageSys = buildMotionStageSystemPrompt({
      editMode: false,
      currentOpenUiProgram: docToOpenUILang(starter.doc),
      lockedSummary: [],
    });
    const railSys = buildStoryboardSystemPrompt({
      aspectRatio: '9:16',
      renderMode: 'hybridCinema',
    });

    expect(stageSys).toContain('MotionVideo');
    expect(stageSys).toContain('Beat');
    expect(stageSys).toContain('Model3DLayer');
    expect(railSys).toContain('StoryboardBlueprint');
    expect(railSys).toContain('BeatRow');
  });

  it('round-trips MotionDoc -> docToOpenUILang -> compileOpenUILangToDoc with zero QA errors', () => {
    const starter = createStarterProjectRecord('focus-architecture-3d');
    const openUiCode = docToOpenUILang(starter.doc);

    expect(openUiCode).toContain('root = MotionVideo(');
    expect(openUiCode).toContain('StageConfig(');

    const compiled = compileOpenUILangToDoc({
      rawModelOutput: openUiCode,
      baseDoc: starter.doc,
      streaming: false,
    });
    expect(compiled.ok).toBe(true);
    expect(compiled.telemetry.validStatements).toBeGreaterThanOrEqual(8);
    expect(compiled.doc).not.toBeNull();
    expect(compiled.doc!.beats.length).toBe(starter.doc.beats.length);

    const qa = lintMotionDoc(compiled.doc!);
    expect(qa.score).toBeGreaterThanOrEqual(90);
    expect(qa.checks.filter((c) => c.severity === 'error')).toHaveLength(0);
  });

  it('strips <think> reasoning traces & markdown fences and parses partial streaming OpenUI progressively', () => {
    const blank = createBlankProjectRecord();
    const rawStreamChunk = `
<think>
Let me plan a crisp film with a 3D SDF Hardware Pod and clean typography.
</think>
\`\`\`openui
cfg = StageConfig("9:16", "hybridCinema", "obsidianInk", "materialStock", "obsidianAnodized", "geometricModern", "warmTactile", 120, false)
c1 = CameraShot("heroTiltReveal", 10, -12, 0, 1.04, 0.16)
t1 = TextLayer("Deep focus builds *momentum*.", "hero", 50, 28, 84, "center", 7.2, "primary", "wordBlurRise")
m1 = Model3DLayer("SdfHardwarePod", "glossyVinylToy", "", 50, 68, 56, 1.0, "popSpring")
b1 = Beat("hook", 3.2, [t1, m1], "magicMoveMorph", c1, "Deep focus builds real momentum.")
root = MotionVideo("Momentum Film", cfg, [b1])
\`\`\`
`;
    const extracted = extractOpenUICodeAndReasoning(rawStreamChunk);
    expect(extracted.reasoningCharsStripped).toBeGreaterThan(20);
    expect(extracted.code).not.toContain('<think>');
    expect(extracted.code).not.toContain('```');

    const compiled = compileOpenUILangToDoc({
      rawModelOutput: rawStreamChunk,
      baseDoc: blank.doc,
      streaming: true,
    });
    expect(compiled.ok).toBe(true);
    expect(compiled.doc!.title).toBe('Momentum Film');
    expect(compiled.doc!.beats).toHaveLength(1);
    expect(compiled.doc!.beats[0].layers.some((l) => l.kind === 'model3d')).toBe(true);
  });

  it('incrementally patches a single beat via mergeStatements while preserving all untouched beats', () => {
    const starter = createStarterProjectRecord('signal-vs-noise');
    const originalBeatCount = starter.doc.beats.length;
    expect(originalBeatCount).toBeGreaterThanOrEqual(3);

    // Patch ONLY l1_1 (Beat 1 layer 1) statement!
    const patchCode = `l1_1 = TextLayer("Patched *surgical* headline.", "hero", 50, 44, 84, "center", 7.4, "primary", "wordBlurRise")`;

    const patched = compileOpenUILangToDoc({
      rawModelOutput: patchCode,
      baseDoc: starter.doc,
      isPatch: true,
      streaming: false,
    });

    expect(patched.ok).toBe(true);
    expect(patched.doc!.beats.length).toBe(originalBeatCount);
    const beat1Text = patched.doc!.beats[0].layers.find((l) => l.kind === 'text')?.text ?? '';
    expect(beat1Text).toContain('Patched *surgical* headline.');
    // Beat 2 & Beat 3 remain intact
    expect(patched.doc!.beats[1].role).toBe(starter.doc.beats[1].role);
    expect(patched.doc!.beats[2].role).toBe(starter.doc.beats[2].role);
  });

  it('enforces locks, One-Loud-Thing harmony, Golden 3D Font Law, and camera clamps in healAndLintAIDoc', () => {
    const prev = createBlankProjectRecord().doc;
    prev.locks['beats.0'] = true;
    prev.beats[0].locked = true;
    prev.beats[0].layers = [
      stageLayerSchema.parse({
        id: 'locked_hero',
        kind: 'text',
        name: 'Locked Hero',
        text: 'Original locked copy.',
        x: 50,
        y: 50,
      }),
    ];

    const noisyCandidate = JSON.parse(JSON.stringify(prev));
    noisyCandidate.background.family = 'threeWorld';
    noisyCandidate.background.preset = 'dottedGlobe3D';
    noisyCandidate.beats[0].layers[0].text = 'AI tried to overwrite locked beat!';
    noisyCandidate.beats.push({
      id: 'beat_2_cta',
      role: 'cta',
      durationSec: 1.2,
      headline: '',
      voiceoverLine: '',
      layout: 'heroCenter',
      cardWidget: 'none',
      isHero: true,
      transitionOut: 'cleanCut',
      camera: {
        preset: 'dutchEditorial',
        pitchX: 55,
        yawY: -60,
        rollZ: 18,
        zoom: 1.1,
        dof: 0,
        shutterBlur: true,
        locked: false,
      },
      locked: false,
      layers: [
        stageLayerSchema.parse({
          id: 'bad_3d_text',
          kind: 'model3d',
          name: 'Too Many Words 3D',
          assembly3d: 'ExtrudedText3D',
          text3dContent: 'ONE TWO THREE FOUR FIVE SIX',
          x: 99,
          y: 4,
          widthPct: 60,
        }),
      ],
    });

    const healed = healAndLintAIDoc(noisyCandidate, prev);

    // 1. Locked beat 0 was protected and restored
    expect(healed.doc.beats[0].layers[0].text).toBe('Original locked copy.');
    expect(healed.rejectedOps.length).toBeGreaterThanOrEqual(1);

    // 2. Loud 3D globe + 3D extruded foreground triggered One-Loud-Thing auto-calm
    expect(healed.doc.background.family).not.toBe('threeWorld');
    expect(healed.autoHealed.length).toBeGreaterThanOrEqual(1);

    // 3. ExtrudedText3D truncated to max 3 words & spatial bleed clamped into [8..92]
    const l3d = healed.doc.beats[1].layers[0];
    expect(l3d.text3dContent?.split(/\s+/).length).toBeLessThanOrEqual(3);
    expect(l3d.x).toBeLessThanOrEqual(92);
    expect(l3d.y).toBeGreaterThanOrEqual(8);

    // 4. Final CTA beat camera locked upright (`frontClean`, 0/0/0)
    expect(healed.doc.beats[1].camera.preset).toBe('frontClean');
    expect(healed.doc.beats[1].camera.pitchX).toBe(0);
    expect(healed.doc.beats[1].camera.yawY).toBe(0);
    expect(healed.doc.beats[1].camera.rollZ).toBe(0);
  });

  it('parses StoryboardBlueprint & QAReportCard in chatRailLibrary and segments reference video cuts', () => {
    const doc = createBlankProjectRecord().doc;
    const sbCode = synthesizeOfflineStoryboardOpenUI(
      'Launch an AI hardware companion that eliminates phone distractions',
      doc
    );
    const parser = createStreamingParser(chatRailLibrary.toJSONSchema());
    const parsedSb = parser.set(sbCode);
    expect(parsedSb.root?.typeName).toBe('StoryboardBlueprint');
    expect(parsedSb.meta.statementCount).toBeGreaterThanOrEqual(6);

    const qaReport = lintMotionDoc(doc);
    const qaCode = buildQAReportOpenUICode({
      qa: qaReport,
      validStatements: 12,
      autoHealed: ['Clamped Beat 2 camera yaw'],
      rejectedOps: [],
    });
    const qaParser = createStreamingParser(chatRailLibrary.toJSONSchema());
    expect(qaParser.set(qaCode).root?.typeName).toBe('QAReportCard');

    // Reference video luma cut detector
    expect(inferClosestAspectRatio(1080, 1920)).toBe('9:16');
    expect(inferClosestAspectRatio(1920, 1080)).toBe('16:9');
    expect(inferClosestAspectRatio(1080, 1080)).toBe('1:1');

    const cuts = segmentShotsFromLumaSamples(
      [
        { timeSec: 0.5, lumaGrid: [20, 20, 20, 20] },
        { timeSec: 2.6, lumaGrid: [180, 185, 190, 175] },
        { timeSec: 5.2, lumaGrid: [25, 30, 22, 28] },
        { timeSec: 8.4, lumaGrid: [200, 210, 195, 205] },
      ],
      11.0
    );
    expect(cuts.length).toBeGreaterThanOrEqual(3);
    const clonedSb = buildStoryboardFromReferenceAnalysis({
      fileName: 'ref-reel.mp4',
      durationSec: 11.0,
      width: 1080,
      height: 1920,
      inferredAspect: '9:16',
      isDarkMood: true,
      contactSheetDataUrl: 'data:image/jpeg;base64,stub',
      detectedShots: cuts,
    });
    expect(clonedSb).toContain('StoryboardBlueprint');
  });

  it('exports full aiFlightLog telemetry in project.json with 100% secret scrubbing and generates procedural AI backdrop', async () => {
    const proj = createBlankProjectRecord();
    const bgRes = await generateStudioBackgroundPlate({
      prompt: 'Brutalist obsidian architectural gallery',
      byok: {
        providerId: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        model: '',
        rememberKeyLocally: false,
        apiKey: '',
      },
      accentHex: '#7C5CFF',
      secondaryHex: '#19D3DA',
      isDarkStage: true,
    });
    expect(bgRes.ok).toBe(true);
    expect(bgRes.dataUrl.startsWith('data:image/')).toBe(true);

    proj.aiFlightLog.push({
      turnId: 'turn_test_m4',
      at: Date.now(),
      phase: 'build',
      provider: 'openai',
      model: 'gpt-4.1',
      httpStatus: 200,
      timing: { ttftMs: 312, totalMs: 1480, streamChunks: 28, aborted: false },
      usage: { promptTokens: 820, completionTokens: 340, reasoningCharsStripped: 0 },
      promptDigest: {
        systemPromptHash: 'fnv1a_1234abcd',
        aspectRatio: '9:16',
        renderMode: 'hybridCinema',
        beatCount: 5,
        lockedPaths: ['beats.0'],
      },
      rawModelOutput:
        'root = MotionVideo("Clean Film", cfg, [b1]) // leaked sk-proj-SECRET1234567890ABCDEFGHIJKLMN',
      openUiParse: {
        validStatements: 8,
        recoveredStatements: 0,
        syntaxWarnings: [],
        unknownComponents: [],
      },
      linterReactions: {
        autoHealed: ['Clamped CTA camera'],
        rejectedOps: [],
        autoRetryTriggered: false,
      },
    });

    const exportedJson = serializeProjectJson({
      project: proj,
      includeDiagnostics: true,
      uiInteractionLog: [],
      renderDiagnostics: [],
      appMilestone: 'M4-OpenUI-BYOK-Director',
    });

    expect(exportedJson).toContain('"M4-OpenUI-BYOK-Director"');
    expect(exportedJson).toContain('"turn_test_m4"');
    expect(exportedJson).toContain('"fnv1a_1234abcd"');
    expect(exportedJson).not.toContain('sk-proj-SECRET1234567890ABCDEFGHIJKLMN');
    expect(exportedJson).toContain('[REDACTED]');
  });

  it('M4.1: supports live 3/6-digit hex colour input, full studio palette prompt, anti-grey-orb healer, vibrant 3D colorTone, clean beat selection & 9:16<->16:9 reflow', async () => {
    // 1. Live Hex Color Field normalization (3-char shorthand + 6-char with or without `#`)
    expect(normalizeHexInput('#7c5cff')).toBe('#7C5CFF');
    expect(normalizeHexInput('00d2b4')).toBe('#00D2B4');
    expect(normalizeHexInput('#f80')).toBe('#FF8800');
    expect(normalizeHexInput('75F')).toBe('#7755FF');
    expect(normalizeHexInput('#7C5C')).toBeNull();

    // 2. Full Studio Palette exposed in OpenUI stage system prompt (zero fake widget names!)
    const baseDoc = createBlankProjectRecord().doc;
    const sysPrompt = buildMotionStageSystemPrompt({
      editMode: false,
      currentOpenUiProgram: docToOpenUILang(baseDoc),
      lockedSummary: [],
    });
    expect(sysPrompt).toContain('silkFolds');
    expect(sysPrompt).toContain('isometricBlueprint');
    expect(sysPrompt).toContain('cottonRagWatercolor');
    expect(sysPrompt).toContain('LockSecurity');
    expect(sysPrompt).toContain('zPortalFlyThrough');
    expect(sysPrompt).not.toContain('WalletKey');
    expect(sysPrompt).not.toContain('DonutMetric');

    // 3. Synonym widget mapping (`WalletKey` -> `LockSecurity`), vibrant `accent` 3D tone,
    //    Topic-Driven Atmosphere Diversifier (`obsidianAnodized` -> `isometricBlueprint`),
    //    and Anti-Grey-Ball CTA cleaner (`circleOrb` -> `pillLine`)
    const rawWeb3OpenUI = [
      'cfg = StageConfig("9:16", "hybridCinema", "obsidianInk", "materialStock", "obsidianAnodized", "geometricModern", "warmTactile", 120, false)',
      'c1 = CameraShot("heroTiltReveal", 8, -10, 0, 1.04, 0.18)',
      'l1_1 = TextLayer("Your *keys*, your crypto vault.", "hero", 50, 26, 82, "center", 6.2, "primary", "wordBlurRise")',
      'l1_2 = WidgetLayer("WalletKey", "Private Keys", "Your Seed", "Verified", [], [98, 92, 100], 50, 66, 82, "fadeScaleUp")',
      'b1 = Beat("hook", 3.2, [l1_1, l1_2], "floodShapeMorph", c1, "Your keys, your crypto vault.")',
      'c2 = CameraShot("isometricLeft", 8, -10, 0, 1.04, 0.18)',
      'l2_1 = TextLayer("Hardware *isolation* stops phishing.", "title", 50, 26, 82, "center", 5.8, "primary", "wordBlurRise")',
      'l2_2 = Model3DLayer("Vault3DSafe", "pixarSoftClay", "", 50, 65, 58, 1.0, "popSpring")',
      'b2 = Beat("mechanism", 3.2, [l2_1, l2_2], "magicMoveMorph", c2, "Hardware isolation stops phishing.")',
      'c3 = CameraShot("frontClean", 0, 0, 0, 1.0, 0)',
      'l3_1 = TextLayer("Own your *wallet* today.", "hero", 50, 28, 80, "center", 6.2, "primary", "scaleSnapLock")',
      'l3_2 = ShapeLayer("circleOrb", "primary", "solid", 50, 68, 38)',
      'b3 = Beat("cta", 2.8, [l3_1, l3_2], "blurCrossfade", c3, "")',
      'root = MotionVideo("Web3 Self-Custody Vault", cfg, [b1, b2, b3])',
    ].join('\n');

    const compiled = compileOpenUILangToDoc({
      rawModelOutput: rawWeb3OpenUI,
      baseDoc,
      streaming: false,
    });
    expect(compiled.doc).not.toBeNull();
    expect(compiled.doc!.beats[0].layers[1].widgetKind).toBe('LockSecurity');
    expect(compiled.doc!.beats[1].layers[1].colorTone).toBe('accent');

    const healed = healAndLintAIDoc(compiled.doc!, undefined);
    expect(healed.doc.background.preset).toBe('isometricBlueprint');
    expect(healed.doc.beats[2].layers[1].shapeKind).toBe('pillLine');
    expect(healed.doc.beats[2].layers[0].y).toBe(48);

    // 4. Clean beat preview (`selectedLayerId === null`) + smart `9:16` -> `16:9` split reflow
    const created = await useStudioStore.getState().createNewProject('editorial-pacing-9x16');
    expect(useStudioStore.getState().selectedLayerId).toBeNull();
    useStudioStore.getState().selectBeat(created.doc.beats[1].id);
    expect(useStudioStore.getState().selectedLayerId).toBeNull();

    useStudioStore.getState().setProjectAspectRatio('16:9');
    const reflowedBeat2 = useStudioStore.getState().activeProject!.doc.beats[1];
    expect(reflowedBeat2.layers[0].x).toBe(30);
    expect(reflowedBeat2.layers[1].x).toBe(74);

    // 5. Continuous 25.1s dark-stage video segments into ~8 snappy ~3.1s beats (never 5.0s slides!)
    const smoothSamples = Array.from({ length: 12 }, (_, i) => ({
      timeSec: Number(((i / 11) * 25.1).toFixed(1)),
      lumaGrid: [24, 26, 25, 24],
    }));
    const smoothShots = segmentShotsFromLumaSamples(smoothSamples, 25.1);
    expect(smoothShots.length).toBeGreaterThanOrEqual(7);
    expect(smoothShots[0].durationSec).toBeLessThanOrEqual(3.6);
  });

  it('M4.2: Co-Director Brain converses naturally, sees live canvas state, never hijacks questions into Storyboard builds, and supports 3D dropBounce + spinSpeed', () => {
    const proj = createBlankProjectRecord();
    const emptySnapshot = buildSceneAwarenessSnapshot(proj.doc, proj.doc.beats[0].id, null);
    expect(emptySnapshot).toContain('EMPTY (0 layers on screen right now)');

    // 1. Keyless Co-Director handles conversational & screen-check messages WITHOUT mutating or building!
    const chatReply = runKeylessCoDirectorTurn({
      userPrompt: 'Can you talk to me?',
      doc: proj.doc,
      selectedBeatId: proj.doc.beats[0].id,
      hasKey: true,
    });
    expect(chatReply.actionKind).toBe('none');
    expect(chatReply.mutatedDoc).toBeUndefined();
    expect(chatReply.replyText.toLowerCase()).toContain('chat');

    const questionMarkReply = runKeylessCoDirectorTurn({
      userPrompt: '?',
      doc: proj.doc,
      selectedBeatId: proj.doc.beats[0].id,
      hasKey: true,
    });
    expect(questionMarkReply.actionKind).toBe('none');
    expect(questionMarkReply.mutatedDoc).toBeUndefined();

    // 2. Honest procedural 3D piggy-bank / wallet placement on 1 beat ONLY (no fake copy, no extra beats!)
    const piggyTurn = runKeylessCoDirectorTurn({
      userPrompt: 'Can you generate a 3d wallet more like a piggy bank',
      doc: proj.doc,
      selectedBeatId: proj.doc.beats[0].id,
      hasKey: true,
    });
    expect(piggyTurn.actionKind).toBe('stage');
    expect(piggyTurn.mutatedDoc!.beats.length).toBe(1);
    expect(piggyTurn.mutatedDoc!.beats[0].layers.length).toBe(1);
    expect(piggyTurn.mutatedDoc!.beats[0].layers[0].assembly3d).toBe('CoinStack3D');
    expect(piggyTurn.replyText).toContain('.glb');

    // 3. Screen inspection sees the newly placed `CoinStack3D`!
    const seeTurn = runKeylessCoDirectorTurn({
      userPrompt: 'Can you see the 3d element on screen?',
      doc: piggyTurn.mutatedDoc!,
      selectedBeatId: piggyTurn.mutatedDoc!.beats[0].id,
      hasKey: true,
    });
    expect(seeTurn.actionKind).toBe('none');
    expect(seeTurn.replyText).toContain('CoinStack3D');

    // 4. 17-word feasibility question is answered conversationally (NEVER hijacked into a 4-beat Storyboard!)
    const askDropSpin = runKeylessCoDirectorTurn({
      userPrompt: 'So the animation of the stack. Is it possible while it drops down you animate it to rotate?',
      doc: piggyTurn.mutatedDoc!,
      selectedBeatId: piggyTurn.mutatedDoc!.beats[0].id,
      hasKey: true,
    });
    expect(askDropSpin.actionKind).toBe('none');
    expect(askDropSpin.replyText).toContain('dropBounce');
    expect(askDropSpin.replyText).toContain('spinSpeed');

    // 5. Streaming parser separates human prose from mid-stream and completed ```openui-stage blocks,
    //    and `Model3DLayer` compiles `dropBounce` + `spinSpeed` + `squashIntensity` cleanly!
    const midStream =
      'Done — I set your CoinStack3D to drop from above while spinning smoothly!\n\n```openui-stage\nm1 = Model3DLayer("CoinStack3D", "pixarSoftClay", "", 50, 52, 58, 1.0, "dropBounce", "accent", 1.6, 0.22)';
    const midParsed = parseCoDirectorStream(midStream);
    expect(midParsed.inCodeBlock).toBe(true);
    expect(midParsed.actionKind).toBe('stage');
    expect(midParsed.replyText).not.toContain('Model3DLayer');

    const fullStream = `${midStream}\nb1 = Beat("hook", 3.2, [m1], "blurCrossfade", c1, "")\nroot = MotionVideo("Coin Drop", cfg, [b1])\n\`\`\``;
    const finalParsed = parseCoDirectorStream(fullStream);
    expect(finalParsed.inCodeBlock).toBe(false);
    expect(finalParsed.actionKind).toBe('stage');
    expect(finalParsed.replyText).toContain('spinning smoothly');

    const compiledDrop = compileOpenUILangToDoc({
      rawModelOutput: finalParsed.openUiCode,
      baseDoc: piggyTurn.mutatedDoc!,
      isPatch: true,
      streaming: false,
    });
    expect(compiledDrop.ok).toBe(true);
    const layer3d = compiledDrop.doc!.beats[0].layers[0];
    expect(layer3d.entrance).toBe('dropBounce');
    expect(layer3d.spinSpeed).toBe(1.6);
    expect(layer3d.squashIntensity).toBe(0.22);

    // 6. System prompt includes live screen snapshot + recent rail history
    proj.rail.push({ id: 'r1', at: Date.now(), role: 'user', text: 'Can you see the stack?' });
    const historyStr = formatRecentRailHistory(proj, 5);
    expect(historyStr).toContain('USER: Can you see the stack?');
    const coDirPrompt = buildCoDirectorSystemPrompt({
      project: proj,
      selectedBeatId: proj.doc.beats[0].id,
      selectedLayerId: null,
    });
    expect(coDirPrompt).toContain('MODE A: CONVERSATION');
    expect(coDirPrompt).toContain('LIVE SCREEN SNAPSHOT');
  });

  it('M4.3: prevents duplicate beat IDs (2 selected cards bug), guarantees distinct non-repeating backgrounds across topics, recovers truncated 60s builds, and clears screen cleanly', () => {
    const blank = createBlankProjectRecord();

    // 1. Exact reproduction of the "2 beat cards selected at the same time" bug:
    //    Turn 1 creates ["beat-1", "b2", "b3", "b4"], Turn 2 inserts [b1, b2, b3, b5, b6, b4, b7]!
    const turn1 = compileOpenUILangToDoc({
      rawModelOutput: [
        'cfg = StageConfig("16:9", "2.5dSpatial", "midnightNavy", "grid", "gridPulseBeams", "geometricModern", "cleanGlass", 120, false)',
        'c1 = CameraShot("isometricLeft", 8, -13, 0, 1.04, 0.22)',
        'l1_1 = TextLayer("Hook one", "hero", 30, 48, 44, "left", 6.4, "primary", "wordBlurRise")',
        'b1 = Beat("hook", 3.4, [l1_1], "zPortalFlyThrough", c1, "")',
        'b2 = Beat("mechanism", 3.4, [l1_1], "whipPanDirectional", c1, "")',
        'b3 = Beat("rule", 3.4, [l1_1], "focusRackDissolve", c1, "")',
        'b4 = Beat("cta", 2.8, [l1_1], "blurCrossfade", c1, "")',
        'root = MotionVideo("Cloud Launch", cfg, [b1, b2, b3, b4])',
      ].join('\n'),
      baseDoc: blank.doc,
      isPatch: true,
    });
    expect(turn1.ok).toBe(true);
    expect(turn1.doc!.beats.length).toBe(4);

    const turn2 = compileOpenUILangToDoc({
      rawModelOutput: [
        'c5 = CameraShot("orbitSweep", 10, -10, 0, 1.05, 0.22)',
        'l5_1 = TextLayer("Inserted five", "title", 30, 46, 44, "left", 6.0, "primary", "wordBlurRise")',
        'b5 = Beat("mechanism", 3.4, [l5_1], "worldCameraContinuous", c5, "")',
        'b6 = Beat("rule", 3.4, [l5_1], "zPortalFlyThrough", c5, "")',
        'b7 = Beat("cta", 2.8, [l5_1], "blurCrossfade", c5, "")',
        'root = MotionVideo("Cloud Launch", cfg, [b1, b2, b3, b5, b6, b4, b7])',
      ].join('\n'),
      baseDoc: turn1.doc!,
      isPatch: true,
    });
    expect(turn2.ok).toBe(true);
    expect(turn2.doc!.beats.length).toBe(7);
    const beatIds = turn2.doc!.beats.map((b) => b.id);
    expect(new Set(beatIds).size).toBe(7); // ZERO duplicate "b4" IDs!

    // Also test store-level invariant directly on artificially duplicated beat IDs
    const forcedDup = ensureUniqueStageIds({
      ...turn2.doc!,
      beats: turn2.doc!.beats.map((b) => ({ ...b, id: 'b4' })),
    });
    expect(new Set(forcedDup.beats.map((b) => b.id)).size).toBe(7);

    // 2. Distinct Studio Art Directions across War History, Lip Gloss Launch, and SaaS + "Use a different background"
    const warDirs = pickFreshArtDirections(
      'Write a 60 seconds explainer video on the longest war ever fought in history',
      blank.doc.background,
      't1'
    );
    expect(['espressoVelvet', 'editorialIvory']).toContain(warDirs[0].stageMood);

    const glossDirs = pickFreshArtDirections(
      'Lip gloss launch in 60 seconds',
      blank.doc.background,
      't2'
    );
    expect(['crimsonNoir', 'studioCyclorama']).toContain(glossDirs[0].stageMood);
    expect(glossDirs[0].bgPreset).not.toBe(warDirs[0].bgPreset);

    // Even if a lazy LLM outputs the exact same background when user asks "Use a different background",
    // enforceFreshBackgroundIfNeeded guarantees a visibly distinct mood + preset!
    const lazySameBgDoc = enforceFreshBackgroundIfNeeded({
      compiledDoc: turn1.doc!,
      baseDoc: turn1.doc!,
      userPrompt: 'Expand the core idea to 60 seconds. Use a different background',
      turnSalt: 'turn_bg',
    });
    expect(lazySameBgDoc.background.preset).not.toBe(turn1.doc!.background.preset);
    expect(lazySameBgDoc.background.stageMood).not.toBe(turn1.doc!.background.stageMood);

    // 3. 60-second duration parsing & offline 60s storyboard generation (~14 beats totaling ~60s)
    expect(parseRequestedDurationSec('I need a 60 seconds video for a SaaS cloud launch')).toBe(60);
    expect(parseRequestedDurationSec('1 minute explainer')).toBe(60);
    const sb60 = synthesizeOfflineStoryboardOpenUI(
      'Write a 60 seconds explainer video on the longest war ever fought',
      blank.doc
    );
    const beatRowCount = (sb60.match(/=\s*BeatRow\(/g) ?? []).length;
    expect(beatRowCount).toBeGreaterThanOrEqual(12);

    // 4. Clean "Clear screen" leaves 1 genuinely empty beat (0 layers, ZERO "Cleared." text!)
    expect(isClearScreenCommand('Clear screen')).toBe(true);
    expect(isClearScreenCommand('Clear all beats screen and leave only 1 beat card')).toBe(true);
    const cleared = applyClearScreenReset(turn2.doc!);
    expect(cleared.beats.length).toBe(1);
    expect(cleared.beats[0].layers.length).toBe(0);
  });

  it('M4.4: BrandPalette & lighting access, two-tier Heading + Subtitle stacking (widescreen + CTA), full beat awareness, and zero-asterisk ChatMarkdown', () => {
    const blank = createBlankProjectRecord();
    const initialStage = [
      'cfg = StageConfig("16:9", "hybridCinema", "mineralSlate", "grid", "isometricBlueprint", "systemsMono", "editorialAnalog", 97, true)',
      'palette = BrandPalette("#163636", "#E0E0E0", "Murky Slate")',
      'c1 = CameraShot("isometricLeft", 10, -14, 0, 1.04, 0.22)',
      'l1_1 = TextLayer("One war lasted *335 years*", "hero", 32, 50, 44, "left", 6.2, "primary", "wordBlurRise")',
      'l1_2 = Model3DLayer("ClockworkGears3D", "brushedMetal", "", 72, 50, 42, 1.0, "popSpring", "accent", 0.35, 0)',
      'b1 = Beat("hook", 3.6, [l1_1, l1_2], "whipPanDirectional", c1, "One war lasted three hundred and thirty-five years — with zero casualties.")',
      'c2 = CameraShot("frontClean", 0, 0, 0, 1.0, 0)',
      'l2_1 = TextLayer("*335 years*. Zero shots. One handshake.", "hero", 50, 48, 82, "center", 7.2, "primary", "scaleSnapLock")',
      'b2 = Beat("cta", 3.4, [l2_1], "blurCrossfade", c2, "Three hundred and thirty-five years, zero shots fired, and one final handshake.")',
      'root = MotionVideo("The Longest War in Human History", cfg, [b1, b2], palette)',
    ].join('\n');

    const base = compileOpenUILangToDoc({
      rawModelOutput: initialStage,
      baseDoc: blank.doc,
      isPatch: false,
    });
    expect(base.ok).toBe(true);

    // 1. Full untruncated beat awareness across ALL beats (no 26-char slice truncation!)
    const snapshot = buildSceneAwarenessSnapshot(base.doc!, base.doc!.beats[0].id, null);
    expect(snapshot).toContain('*335 years*. Zero shots. One handshake.');
    expect(snapshot).toContain('VO: "Three hundred and thirty-five years, zero shots fired, and one final handshake."');

    // 2. Surgical 2-line BrandPalette + StageConfig lighting/music patch updates brand hexes & lighting across all beats!
    const paletteAndLookPatch = [
      'cfg = StageConfig("16:9", "2dMinimal", "espressoVelvet", "shader", "lineEngraving", "editorialAuthority", "editorialAnalog", 97, true, "macroKeyLight", "sand", false, "editorialDrone", 15)',
      'palette = BrandPalette("#D97736", "#F59E0B", "Archival Amber")',
    ].join('\n');
    const restyled = compileOpenUILangToDoc({
      rawModelOutput: paletteAndLookPatch,
      baseDoc: base.doc!,
      isPatch: true,
    });
    expect(restyled.ok).toBe(true);
    expect(restyled.doc!.beats.length).toBe(2);
    expect(restyled.doc!.brandKit.accent).toBe('#D97736');
    expect(restyled.doc!.brandKit.secondary).toBe('#F59E0B');
    expect(restyled.doc!.brandKit.name).toBe('Archival Amber');
    expect(restyled.doc!.background.lightingRig).toBe('macroKeyLight');
    expect(restyled.doc!.background.counterLightTone).toBe('sand');
    expect(restyled.doc!.background.floorReflection).toBe(false);
    expect(restyled.doc!.audio.musicBed).toBe('editorialDrone');
    expect(restyled.doc!.format.posterizeFps).toBe(12);

    // 3. Replacing 3D with two-tier Heading + Subtitle stacks vertically (NEVER splits left/right on 16:9, NEVER collides on CTA!)
    const subtitleDelta = [
      'l1_1 = TextLayer("One war lasted *335 years*", "hero")',
      'l1_2 = TextLayer("Between the Netherlands and the Isles of Scilly — without a single shot fired.", "subtitle")',
      'b1 = Beat("hook", 3.6, [l1_1, l1_2], "whipPanDirectional", c1, "One war lasted three hundred and thirty-five years — with zero casualties.")',
      'l2_2 = TextLayer("Signed in April 1986 after three centuries of forgotten diplomacy.", "subtitle")',
      'b2 = Beat("cta", 3.4, [l2_1, l2_2], "blurCrossfade", c2, "Signed in April 1986.")',
    ].join('\n');

    const withSubtitles = compileOpenUILangToDoc({
      rawModelOutput: subtitleDelta,
      baseDoc: restyled.doc!,
      isPatch: true,
    });
    expect(withSubtitles.ok).toBe(true);
    const beat1Layers = withSubtitles.doc!.beats[0].layers;
    expect(beat1Layers.length).toBe(2);
    expect(beat1Layers[0].x).toBe(50);
    expect(beat1Layers[1].x).toBe(50);
    expect(beat1Layers[1].y).toBeGreaterThan(beat1Layers[0].y + 16);
    expect(beat1Layers[1].delaySec).toBeCloseTo(0.16, 2);

    const ctaLayers = withSubtitles.doc!.beats[1].layers;
    expect(ctaLayers.length).toBe(2);
    expect(ctaLayers[1].y).toBeGreaterThan(ctaLayers[0].y + 16);
    expect(withSubtitles.qa!.score).toBeGreaterThanOrEqual(95);

    // 4. ChatMarkdown formats headings, **bold**, *italic*, `code`, lists, and `---` with ZERO raw asterisks!
    const sampleMd = [
      '### Archival Redesign Ready',
      'I switched your stage to **espressoVelvet** with `lineEngraving` and *Archival Amber* highlights:',
      '---',
      '- **Typography**: `editorialAuthority` paired with staggered subtitles',
      '1–3: Replaced 3D props with concise historical subtitles',
      '✓ Applied to stage · 12 beats · QA 100/100',
    ].join('\n');
    const html = renderToStaticMarkup(React.createElement(ChatMarkdown, { text: sampleMd }));
    const visibleText = html.replace(/<[^>]+>/g, ' ');
    expect(visibleText).not.toContain('**');
    expect(visibleText).not.toContain('*Archival');
    expect(html).toContain('<strong');
    expect(html).toContain('<em');
    expect(html).toContain('<code');
    expect(html).toContain('<hr');
  });
});
