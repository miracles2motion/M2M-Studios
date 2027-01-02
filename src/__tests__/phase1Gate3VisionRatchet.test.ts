/**
 * Phase 1 Gate 3 — Vision Critic & Atomic Ratchet (spec Part 10).
 *
 * - Full film builds run 0 blind text-only per-beat Judges (prompt contract)
 * - 1 Settled Contact Sheet (≤1400px) generated per review
 * - 1 Vision Critic multimodal pass — never loops/retries (≤3 findings)
 * - replaceBeatAtomic leaves 0 duplicate layers and auto-rolls back on an
 *   injected regression (single Undo push per accepted replace)
 */
import { describe, expect, it, vi } from 'vitest';
import {
  CANONICAL_AGENT_TOOLS,
  callAgentTool,
  type AgentToolContext,
} from '../ai/agentTools';
import { buildCoDirectorSystemPrompt } from '../ai/coDirectorBrain';
import { buildStoryboardContactSheet } from '../layout/contactSheet';
import { auditBeatGeometry, type GeometryFinding } from '../layout/geometryAudit';
import { evaluateRatchet, replaceBeatAtomic } from '../layout/ratchet';
import { buildCriticSystemPrompt, buildCriticUserPrompt, parseVisionFindings, VISION_CRITIC_MAX_FINDINGS } from '../layout/visionCritic';
import { getSkillById } from '../marketplace/tasteSkillsRegistry';
import { motionDocSchema, type BeatNode, type MotionDoc } from '../types/motionDoc';

const streamMock = vi.hoisted(() => vi.fn());

vi.mock('../ai/streamClient', () => ({
  streamByokOpenUI: streamMock,
}));

const skill = getSkillById('swiss-brutalist-grid')!;

function baseDoc(): MotionDoc {
  return motionDocSchema.parse({
    title: 'Gate 3',
    format: { aspectRatio: '9:16' },
    tasteSkillId: skill.id,
    beats: [
      {
        id: 'r1',
        displayName: 'one',
        role: 'premise',
        headline: 'A clean beat',
        voiceoverLine: 'One clean line.',
        layers: [
          { id: 'r1-title', kind: 'text', name: 'title', text: 'Contracts are friendly', x: 50, y: 30, widthPct: 70, fontSizeMu: 6, z: 2 },
          { id: 'r1-body', kind: 'text', name: 'body', text: 'Typed requests in, typed responses out.', x: 50, y: 55, widthPct: 74, fontSizeMu: 3.4, z: 3 },
        ],
      },
      {
        id: 'r2',
        displayName: 'two',
        role: 'mechanism',
        headline: 'Second beat',
        voiceoverLine: 'Second line.',
        layers: [
          { id: 'r2-title', kind: 'text', name: 'title', text: 'Version everything', x: 50, y: 40, widthPct: 66, fontSizeMu: 6, z: 2 },
        ],
      },
      {
        id: 'r3',
        displayName: 'three',
        role: 'consequence',
        headline: 'Third beat',
        voiceoverLine: 'Third line.',
        layers: [
          { id: 'r3-title', kind: 'text', name: 'title', text: 'Ship the smallest honest contract', x: 50, y: 40, widthPct: 70, fontSizeMu: 6, z: 2 },
        ],
      },
    ],
  });
}

/** Parse a raw layer through the schema so it carries the full output shape. */
function layer(raw: Record<string, unknown>): BeatNode['layers'][number] {
  return motionDocSchema.parse({ title: 't', beats: [{ id: 'b', layers: [raw] }] }).beats[0].layers[0];
}

function snapshotFor(beat: BeatNode, doc: MotionDoc): { beat: BeatNode; findings: GeometryFinding[] } {
  return { beat, findings: auditBeatGeometry(beat, doc, { aspectRatio: doc.format.aspectRatio, sceneTreeBacked: true }) };
}

describe('Phase 1 Gate 3 — vision critic & atomic ratchet', () => {
  it('the Co-Director brain routes review through the sheet + vision critic + atomic replace (0 blind text-Judge retries)', () => {
    const prompt = buildCoDirectorSystemPrompt({
      project: { doc: baseDoc(), intentLedger: { beats: [], decisions: [], openQuestions: [] }, aiFlightLog: [] } as never,
      selectedBeatId: null,
      selectedLayerId: null,
    });
    expect(prompt).toContain('never a text-Judge retry loop per beat');
    expect(prompt).toContain('renderStoryboardContactSheet');
    expect(prompt).toContain('runVisionStoryboardCritic');
    expect(prompt).toContain('replaceBeatAtomic');
    expect(prompt).toContain('composeBeatFromSceneTree');
    expect(prompt).toContain('inspectSkillCatalog');
    expect(prompt).toContain('APPROVE TO BUILD');
    expect(prompt).toContain('must never appear in film copy');
    // No legacy per-beat text-Judge retry wording anywhere in the brain.
    expect(prompt).not.toMatch(/text[- ]judge retry\b(?! loop)/i);
    expect(prompt).not.toMatch(/re-?run the (text )?judge/i);
  });

  it('renders exactly one Settled contact sheet capped at 1400px for the whole film', async () => {
    const doc = baseDoc();
    const ctx: AgentToolContext = { doc, skill, aspectRatio: '9:16' };
    const result = await callAgentTool('renderStoryboardContactSheet', { phase: 'settled' }, ctx);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const data = result.data as { width: number; cells: number; svg: string; cappedAt1400: boolean; phase: string };
    expect(data.phase).toBe('settled');
    expect(data.cells).toBe(3);
    expect(data.width).toBeLessThanOrEqual(1400);
    expect(data.cappedAt1400).toBe(true);
    expect(data.svg).toContain('<svg');
    for (const beat of doc.beats) expect(data.svg).toContain(beat.id);

    // Direct builder parity (the critic consumes the same artifact).
    const sheet = buildStoryboardContactSheet(doc, { maxWidth: 1400, aspectRatio: '9:16' });
    expect(sheet.width).toBeLessThanOrEqual(1400);
    expect(sheet.beatIds).toEqual(['r1', 'r2', 'r3']);
    expect(sheet.diagnostics).toEqual([]);
  });

  it('runs exactly 1 multimodal critic pass —4 mocked findings collapse to ≤3, no retry loop', async () => {
    streamMock.mockClear();
    streamMock.mockResolvedValue({
      ok: true,
      httpStatus: 200,
      rawText: JSON.stringify({
        pass: false,
        findings: [
          { beatId: 'r1', severity: 'blocking', visualDefect: 'headline clipped at frame edge', repairDirective: 'shrink display to 8mu', layerId: 'r1-title' },
          { beatId: 'r2', severity: 'major', visualDefect: 'low contrast body', repairDirective: 'raise ink contrast', layerId: 'r2-title' },
          { beatId: 'r3', severity: 'minor', visualDefect: 'empty lower third', repairDirective: 'add caption', layerId: 'r3-title' },
          { beatId: 'r1', severity: 'minor', visualDefect: 'extra fourth finding', repairDirective: 'ignore', layerId: 'r1-body' },
        ],
      }),
      totalMs: 12,
      ttftMs: 4,
      streamChunks: 1,
      aborted: false,
      completed: true,
      requestId: 'gate3',
      reasoningCharsStripped: 0,
    });

    const doc = baseDoc();
    const ctx: AgentToolContext = { doc, skill, aspectRatio: '9:16', byok: { provider: 'anthropic', apiKey: 'test-key', model: 'claude-sonnet-4-6' } as never, contactSheetPng: 'data:image/png;base64,iVBORw0KGgo=' };
    const result = await callAgentTool('runVisionStoryboardCritic', { contactSheetId: 'current' }, ctx);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const data = result.data as { pass: boolean; findings: unknown[]; singlePass: boolean; maxFindings: number };
    expect(streamMock).toHaveBeenCalledTimes(1); // ONE pass — never a loop
    expect(data.findings.length).toBeLessThanOrEqual(VISION_CRITIC_MAX_FINDINGS);
    expect(data.findings).toHaveLength(3);
    expect(data.pass).toBe(false);
    expect(data.singlePass).toBe(true);
    expect(data.maxFindings).toBe(3);

    // System prompt is the single-shot contract; user prompt carries the sheet.
    const systemArg = streamMock.mock.calls[0][0] as { system: string; userPrompt: string; imageDataUrl: string };
    expect(systemArg.system).toContain('At most 3 findings');
    expect(systemArg.userPrompt).toContain('r1, r2, r3');
    expect(systemArg.userPrompt).toContain('at most 3 findings');
    expect(systemArg.imageDataUrl.startsWith('data:image/png')).toBe(true);

    // Missing prerequisites fail cleanly (no silent success).
    streamMock.mockClear();
    const noKey = await callAgentTool('runVisionStoryboardCritic', { contactSheetId: 'current' }, { doc, skill });
    expect(noKey.ok).toBe(false);
    expect(streamMock).not.toHaveBeenCalled();
    const noSheet = await callAgentTool('runVisionStoryboardCritic', { contactSheetId: 'current' }, { doc, skill, byok: { provider: 'anthropic', apiKey: 'k', model: 'm' } as never });
    expect(noSheet.ok).toBe(false);
    expect(streamMock).not.toHaveBeenCalled();
  });

  it('parseVisionFindings tolerates fences and rejects malformed payloads', () => {
    const fenced = parseVisionFindings('```json\n{"pass":true,"findings":[]}\n```');
    expect(fenced).toEqual({ pass: true, findings: [] });
    expect(parseVisionFindings('not json at all')).toEqual({ pass: false, findings: [] });
    const missingPass = parseVisionFindings('{"findings":[]}');
    expect(missingPass.pass).toBe(false);
    const blockingKeepsPassFalse = parseVisionFindings(
      JSON.stringify({ pass: true, findings: [{ beatId: 'x', severity: 'blocking', visualDefect: 'bad', repairDirective: 'fix' }] }),
    );
    expect(blockingKeepsPassFalse.pass).toBe(false);
    // Prompts are stable and single-shot worded.
    expect(buildCriticSystemPrompt()).toContain('ONE contact sheet image');
    expect(buildCriticUserPrompt({ beatIds: ['a'], aspectRatio: '9:16' })).toContain('at most 3 findings');
  });

  it('replaceBeatAtomic: accepted replace = 1 undo push, 0 duplicate layers; injected regressions auto-roll back', () => {
    const doc = baseDoc();
    const beat = doc.beats[0];
    const baseline = snapshotFor(beat, doc);

    // --- Accepted replace: identical layers + one extra (within budget) ----
    const goodCandidate: BeatNode = {
      ...beat,
      layers: [
        ...beat.layers,
        layer({ id: 'r1-extra', kind: 'shape', name: 'accent', shapeKind: 'highlightBlock', x: 50, y: 78, widthPct: 40, heightScale: 0.4, z: 1 }),
      ],
    };
    const undoPushes: MotionDoc[] = [];
    const accepted = replaceBeatAtomic(doc, 'r1', goodCandidate, {
      baseline,
      aspectRatio: '9:16',
      pushUndo: (snapshot) => undoPushes.push(snapshot),
    });
    expect(accepted.ok).toBe(true);
    expect(accepted.rolledBack).toBe(false);
    expect(undoPushes).toHaveLength(1); // exactly one Undo transaction
    expect(accepted.doc.beats[0].layers).toHaveLength(3);
    expect(new Set(accepted.doc.beats[0].layers.map((layer) => layer.id)).size).toBe(3);
    expect(JSON.stringify(undoPushes[0])).toBe(JSON.stringify(doc)); // snapshot before change

    // --- Injected regression 1: layer drop (ratchet) -----------------------
    const dropCandidate: BeatNode = { ...beat, layers: beat.layers.slice(0, 1) };
    const undoDrops: MotionDoc[] = [];
    const dropped = replaceBeatAtomic(doc, 'r1', dropCandidate, {
      baseline,
      aspectRatio: '9:16',
      layerBudgetDelta: 0,
      pushUndo: (snapshot) => undoDrops.push(snapshot),
    });
    expect(dropped.ok).toBe(false);
    expect(dropped.rolledBack).toBe(true);
    expect(dropped.reason).toMatch(/drop|layer-drops/i);
    expect(undoDrops).toHaveLength(0); // rollback never touches undo
    expect(JSON.stringify(dropped.doc)).toBe(JSON.stringify(doc)); // ORIGINAL returned

    // --- Injected regression 2: new sibling text overlap -------------------
    const overlapCandidate: BeatNode = {
      ...beat,
      layers: [
        { ...beat.layers[0], id: 'ov-a', x: 50, y: 45, widthPct: 80, fontSizeMu: 7 },
        { ...beat.layers[1], id: 'ov-b', x: 50, y: 45, widthPct: 80, fontSizeMu: 7 },
      ],
    };
    const undoOverlap: MotionDoc[] = [];
    const regressed = replaceBeatAtomic(doc, 'r1', overlapCandidate, {
      baseline,
      aspectRatio: '9:16',
      pushUndo: (snapshot) => undoOverlap.push(snapshot),
    });
    expect(regressed.ok).toBe(false);
    expect(regressed.rolledBack).toBe(true);
    expect(regressed.reason).toMatch(/textOverlap|overlap/i);
    expect(undoOverlap).toHaveLength(0);
    expect(regressed.newFindings.length).toBeGreaterThan(0);

    // --- Schema gate: invalid layer rejected before any mutation -----------
    const invalidCandidate: BeatNode = {
      ...beat,
      layers: [Object.assign({}, beat.layers[0], { x: 9999 })],
    };
    const undoInvalid: MotionDoc[] = [];
    const rejected = replaceBeatAtomic(doc, 'r1', invalidCandidate, {
      baseline,
      aspectRatio: '9:16',
      pushUndo: (snapshot) => undoInvalid.push(snapshot),
    });
    expect(rejected.ok).toBe(false);
    expect(rejected.rolledBack).toBe(true);
    expect(rejected.reason).toMatch(/schema/i);
    expect(undoInvalid).toHaveLength(0);
    expect(JSON.stringify(rejected.doc)).toBe(JSON.stringify(doc));

    // --- Missing baseline fails cleanly ------------------------------------
    const noBaseline = replaceBeatAtomic(doc, 'r1', goodCandidate, { aspectRatio: '9:16' } as unknown as Parameters<typeof replaceBeatAtomic>[3]);
    expect(noBaseline.ok).toBe(false);
  });

  it('evaluateRatchet is symmetric: within budget passes, new camera clip rolls back', () => {
    const doc = baseDoc();
    const beat = doc.beats[0];
    const baseline = snapshotFor(beat, doc);

    const withinBudget = evaluateRatchet({
      baseline,
      candidate: { ...beat, layers: [...beat.layers, layer({ id: 'x1', kind: 'shape', name: 'x', x: 10, y: 10, widthPct: 6, heightScale: 0.2, z: 0 })] },
      aspectRatio: '9:16',
      layerBudgetDelta: 2,
    });
    expect(withinBudget.ok).toBe(true);

    const overBudget = evaluateRatchet({
      baseline,
      candidate: { ...beat, layers: [] },
      aspectRatio: '9:16',
      layerBudgetDelta: 1,
    });
    expect(overBudget.ok).toBe(false);
    expect(overBudget.rolledBack).toBe(true);

    // New camera clip (text pushed far outside the safe window) → rollback.
    const clipped = evaluateRatchet({
      baseline,
      candidate: { ...beat, camera: { ...beat.camera, zoom: 2.5 }, layers: beat.layers.map((layer, i) => (i === 0 ? { ...layer, y: 4, x: 6, widthPct: 90, fontSizeMu: 9 } : layer)) },
      aspectRatio: '9:16',
    });
    expect(clipped.ok).toBe(false);
    expect(clipped.newFindings.some((finding) => finding.kind === 'cameraClip' || finding.kind === 'textOverlap')).toBe(true);
  });

  it('registers every Phase-1 canonical tool (spec Part 8.1)', async () => {
    expect(CANONICAL_AGENT_TOOLS.map((tool) => tool.name)).toEqual([
      'inspectSkillCatalog',
      'composeBeatFromSceneTree',
      'composeBeatsFromSceneTrees',
      'measureSceneLayout',
      'generateBeatLookDevStudies',
      'renderStoryboardContactSheet',
      'runVisionStoryboardCritic',
      'replaceBeatAtomic',
      'reflowFilmOrientation',
      'traceImageToVectors',
      'upgradeSkillToV21',
      'inspectStageTopology',
      'resolveSpatialAnchors',
    ]);
    const unknown = await callAgentTool('nopeTool', {}, { doc: baseDoc() });
    expect(unknown).toMatchObject({ ok: false });
  });
});
