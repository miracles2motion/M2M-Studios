/**
 * Phase 1 (v0.13) — Canonical In-App Agent Tool Registry (spec Part 8.1).
 *
 * The Director operates through deterministic, high-leverage studio tools
 * instead of brittle raw coordinate blobs. Every Phase-1 tool is registered
 * here; `callAgentTool` is the single dispatch entry point used by the
 * Co-Director brain and by the Gate tests.
 *
 * Tools never throw for expected failures — they return `{ ok: false, error }`
 * with an actionable message (e.g. unknown componentRef listing valid IDs).
 */
import {
  buildStoryboardContactSheet,
  type ContactSheetArtifact,
  type ContactSheetOptions,
} from '../layout/contactSheet';
import { compileSceneTree } from '../layout/compiler';
import { buildLookDevUserPrompt, compileLookDevStudy, parseLookDevStudies } from './lookDev';
import { buildStaticBuildContext } from './buildContext';
import { streamByokOpenUI } from './streamClient';
import { enforceCameraSafe } from '../layout/cameraSafe';
import { auditBeatGeometry, type GeometryFinding } from '../layout/geometryAudit';
import { losslessSanitizeDoc, type SanitizeNotice } from '../layout/sanitizer';
import { reflowFilmOrientation, type ReflowOptions, type ReflowTarget } from '../layout/reflow';
import { replaceBeatAtomic, type RatchetInput } from '../layout/ratchet';
import { runVisionStoryboardCritic, type VisionFinding } from '../layout/visionCritic';
import { upgradeSkillToV21 } from '../layout/skillV21';
import { measureLayerBox } from '../ops/layerBounds';
import { measureTextBox } from '../stage/textMeasure';
import { getSkillById } from '../marketplace/tasteSkillsRegistry';
import { traceRasterToVectors } from '../vector/traceV2/engine';
import type { TraceImageToVectorsOptions, TraceMode, VectorTraceResult } from '../vector/traceV2/types';
import type { TasteSkillSpec } from '../marketplace/tasteSkillTypes';
import type { ByokConfig } from '../store/studioStore';
import { beatNodeObjectSchema, motionDocSchema, type BeatNode, type MotionDoc, type StageLayer } from '../types/motionDoc';
import { inspectStageTopology, resolveSpatialAnchors } from '../stage/stageTopology';

/* ------------------------------------------------------------------ */
/* Registry                                                            */
/* ------------------------------------------------------------------ */

/** Canonical tool names (spec Part 8.1) — docs must list every one. */
export type AgentToolName =
  | 'inspectSkillCatalog'
  | 'composeBeatFromSceneTree'
  | 'composeBeatsFromSceneTrees'
  | 'measureSceneLayout'
  | 'generateBeatLookDevStudies'
  | 'renderStoryboardContactSheet'
  | 'runVisionStoryboardCritic'
  | 'replaceBeatAtomic'
  | 'reflowFilmOrientation'
  | 'traceImageToVectors'
  | 'upgradeSkillToV21'
  | 'inspectStageTopology'
  | 'resolveSpatialAnchors';

export interface AgentToolSpec {
  name: AgentToolName;
  /** One-line purpose (kept in lockstep with public/llms.txt). */
  description: string;
  /** Human-readable argument contract for prompt/docs sync (Gate 6). */
  args: string;
  /** Phase this tool ships in (spec Part 10). */
  phase: 1 | 2 | 3;
}

export const CANONICAL_AGENT_TOOLS: readonly AgentToolSpec[] = [
  {
    name: 'inspectSkillCatalog',
    description: "Returns the active Skill's lean token summary, exact valid componentRef IDs + slot names, and orientation-adapted plates — eliminating hallucinated componentRef drops.",
    args: 'skillId?, aspectRatio',
    phase: 1,
  },
  {
    name: 'composeBeatFromSceneTree',
    description: 'Compiles a declarative SceneTree + HeroCanvas through the Semantic Layout Compiler, Optical Type Fitter, WCAG Auto-Picker, and Camera-Safe Framing Lock into native editable M2M layers.',
    args: 'beatId, sceneTree, meta?',
    phase: 1,
  },
  {
    name: 'composeBeatsFromSceneTrees',
    description: 'Batch-compiles 2–3 declarative SceneTree beats in one pass (Multi-Beat Batch Build / Quota-Saver; 5 with the turbo option), returning per-beat layers + diagnostics with partial results — one bad entry never discards the valid beats.',
    args: 'beats: [{beatId, sceneTree, meta?}] (2–3 default, max 5), aspectRatio?',
    phase: 1,
  },
  {
    name: 'measureSceneLayout',
    description: 'Dry-run deterministic geometry inspector returning exact computed pixel/percent bounding boxes, line counts, post-camera bounds, and any collision/clipping flags before committing.',
    args: 'beatId? | sceneTree?, aspectRatio',
    phase: 1,
  },
  {
    name: 'generateBeatLookDevStudies',
    description: 'Compiles and renders 2–3 distinct Beat-1 visual studies to preview thumbnails for user selection before Beats 2–10 build.',
    args: 'beat1Brief, count: 2|3',
    phase: 2,
  },
  {
    name: 'renderStoryboardContactSheet',
    description: 'Renders a single compact multi-beat Contact Sheet PNG in-browser for visual inspection by the Vision Storyboard Critic or external MCP hosts.',
    args: 'beatIds?, phase: "intro"|"mid"|"settled"',
    phase: 1,
  },
  {
    name: 'runVisionStoryboardCritic',
    description: 'Runs the single-shot multimodal visual critique across the entire film and returns up to 3 surgical, beat-scoped repair directives.',
    args: 'contactSheetId, rubric?',
    phase: 1,
  },
  {
    name: 'replaceBeatAtomic',
    description: "Atomically replaces a beat's layers/tree as a single Undo transaction (never blindly appending) and auto-rolls back if deterministic QA checks regress.",
    args: 'beatId, replacement, ratchetGuard: true',
    phase: 1,
  },
  {
    name: 'reflowFilmOrientation',
    description: 'Recompiles all SceneTree-backed beats (and adapts raw beats) to a new aspect ratio (16:9 ↔ 9:16 ↔ 1:1 ↔ 4:5) in one atomic Undo step.',
    args: 'targetAspectRatio, options?',
    phase: 1,
  },
  {
    name: 'traceImageToVectors',
    description: 'Runs Vector Trace Engine v2 (celArt | logo | silhouette) on a project media/logo layer, emitting clean grouped cubic-Bezier layers and hiding the source raster.',
    args: 'layerId?, mode: "celArt"|"logo"|"silhouette", raster?',
    phase: 1,
  },
  {
    name: 'upgradeSkillToV21',
    description: 'Non-destructively augments an installed Skill v2.0 package with inferred responsive sizing hints and byAspectRatio plate presets.',
    args: 'skillId',
    phase: 1,
  },
  {
    name: 'inspectStageTopology',
    description: 'Resolves the persistent stage (stageEntities + stageDeltas + inheritStage) per beat and returns layer topology plus near_miss/overlap/anchor diagnostics — inspect before authoring anchors or deltas.',
    args: 'doc?',
    phase: 3,
  },
  {
    name: 'resolveSpatialAnchors',
    description: 'Returns every spatialAnchor in the resolved stage with its resolved world position (metres) and anchor cycle/missing diagnostics.',
    args: 'doc?',
    phase: 3,
  },
];

export const AGENT_TOOL_NAMES: readonly AgentToolName[] = CANONICAL_AGENT_TOOLS.map((tool) => tool.name);

/** Phase-1 tool count (Gate 6 asserts docs cover every one). */
export const PHASE1_TOOLS = CANONICAL_AGENT_TOOLS.filter((tool) => tool.phase === 1).length;

/* ------------------------------------------------------------------ */
/* Dispatch                                                            */
/* ------------------------------------------------------------------ */

export interface AgentToolContext {
  doc: MotionDoc;
  /** Active skill (defaults to doc.tasteSkillId via registry lookup). */
  skill?: TasteSkillSpec;
  byok?: ByokConfig;
  /** Baseline snapshot for the ratchet gate (replaceBeatAtomic). */
  baseline?: RatchetInput['baseline'];
  pushUndo?: (snapshot: MotionDoc) => void;
  /** Rasterized contact sheet PNG (browser) for the vision critic pass. */
  contactSheetPng?: string;
  contactSheet?: ContactSheetArtifact;
  aspectRatio?: string;
  /** Latest doc after the last tool (callers chain tools through results). */
  onDocChange?: (doc: MotionDoc) => void;
}

export type AgentToolResult<T = unknown> =
  | { ok: true; tool: AgentToolName; data: T }
  | { ok: false; tool: AgentToolName; error: string };

function ok<T>(tool: AgentToolName, data: T): AgentToolResult<T> {
  return { ok: true, tool, data };
}

function fail(tool: AgentToolName, error: string): AgentToolResult<never> {
  return { ok: false, tool, error };
}

function aspectOf(ctx: AgentToolContext, explicit?: string): string {
  return String(explicit ?? ctx.aspectRatio ?? ctx.doc.format?.aspectRatio ?? '16:9');
}

function skillOf(ctx: AgentToolContext, skillId?: string): TasteSkillSpec | undefined {
  if (skillId) return getSkillById(skillId);
  if (ctx.skill) return ctx.skill;
  return ctx.doc.tasteSkillId ? getSkillById(ctx.doc.tasteSkillId) : undefined;
}

/* ------------------------------------------------------------------ */
/* Tool implementations                                                */
/* ------------------------------------------------------------------ */

interface InspectSkillArgs {
  skillId?: string;
  aspectRatio?: string;
}

function toolInspectSkillCatalog(args: InspectSkillArgs, ctx: AgentToolContext): AgentToolResult {
  const skill = skillOf(ctx, args.skillId);
  if (!skill) return fail('inspectSkillCatalog', `Unknown skill "${args.skillId ?? ctx.doc.tasteSkillId ?? '(none)'}" — pass skillId of an installed skill.`);
  const aspectRatio = aspectOf(ctx, args.aspectRatio);
  return ok('inspectSkillCatalog', {
    skillId: skill.id,
    skillVersion: skill.skillVersion ?? '2.0',
    name: skill.name,
    palette: skill.palette,
    fontSizeMuScale: skill.rules?.fontSizeMuScale,
    grid: skill.grid,
    components: (skill.components ?? []).map((component) => ({
      id: component.id,
      name: component.name,
      category: component.category,
      slots: component.slots ?? [],
      responsive: component.responsive,
    })),
    plates: (skill.plates ?? []).map((plate) => ({
      id: plate.id,
      name: plate.name,
      flow: plate.flow,
      byAspectRatio: plate.byAspectRatio,
      slots: plate.slots?.map((slot) => slot.slot),
    })),
    visualCriticRubric: skill.visualCriticRubric,
    copyRules: skill.copyRules,
    aspectRatio,
  });
}

interface ComposeBeatArgs {
  beatId: string;
  sceneTree: unknown;
  meta?: Record<string, unknown>;
}

function toolComposeBeatFromSceneTree(args: ComposeBeatArgs, ctx: AgentToolContext): AgentToolResult {
  if (!args.beatId) return fail('composeBeatFromSceneTree', 'beatId is required.');
  if (!args.sceneTree) return fail('composeBeatFromSceneTree', 'sceneTree is required (declarative StageRoot AST).');
  try {
    const aspectRatio = aspectOf(ctx);
    const skill = skillOf(ctx);
    const beatNumber = ctx.doc.beats.findIndex((beat) => beat.id === args.beatId) + 1;
    const compiled = compileSceneTree(args.sceneTree, {
      aspectRatio,
      doc: ctx.doc,
      beatId: args.beatId,
      beatNumber: beatNumber > 0 ? beatNumber : undefined,
      skill,
    });
    const existing = ctx.doc.beats.find((beat) => beat.id === args.beatId);
    let candidate: BeatNode = existing
      ? { ...existing, layers: compiled.layers }
      : { ...beatNodeObjectSchema.parse({ id: args.beatId, sceneTree: args.sceneTree }), layers: compiled.layers };
    const locked = enforceCameraSafe(candidate, { aspectRatio });
    candidate = locked.beat;
    const sanitized = losslessSanitizeDoc({ ...ctx.doc, beats: [{ ...candidate }] }, { skill });
    const finalBeat = sanitized.doc.beats[0];
    return ok('composeBeatFromSceneTree', {
      beatId: args.beatId,
      layers: finalBeat.layers,
      diagnostics: [...compiled.diagnostics, ...locked.notes, ...locked.residual],
      notices: sanitized.notices,
      cameraLocked: locked.clamped,
      sceneTree: args.sceneTree,
    });
  } catch (error) {
    return fail('composeBeatFromSceneTree', error instanceof Error ? error.message : String(error));
  }
}

interface ComposeBatchEntry {
  beatId?: string;
  sceneTree: unknown;
  meta?: Record<string, unknown>;
}

interface ComposeBatchArgs {
  beats: ComposeBatchEntry[];
  aspectRatio?: string;
}

/**
 * Multi-Beat Batch Build compiler (proposal 0.5.2): the same
 * SceneTree → compiler → Camera-Safe → Lossless Sanitizer pipeline as the
 * single-beat tool, run per entry with PARTIAL results — valid beats are
 * returned even when another entry fails, so the host commits them atomically
 * and scopes its retry to exactly the failed beats.
 */
function toolComposeBeatsFromSceneTrees(args: ComposeBatchArgs, ctx: AgentToolContext): AgentToolResult {
  if (!Array.isArray(args.beats) || args.beats.length === 0) return fail('composeBeatsFromSceneTrees', 'beats must be a non-empty array of {beatId, sceneTree} entries.');
  if (args.beats.length > 5) return fail('composeBeatsFromSceneTrees', 'Batch limit is 5 beats per request — split larger films into multiple batches.');
  const aspectRatio = args.aspectRatio ? String(args.aspectRatio) : aspectOf(ctx);
  const skill = skillOf(ctx);
  const composed: Array<Record<string, unknown>> = [];
  const failed: Array<{ index: number; beatId?: string; error: string }> = [];
  for (let index = 0; index < args.beats.length; index++) {
    const entry = args.beats[index];
    const beatId = typeof entry?.beatId === 'string' && entry.beatId ? entry.beatId : `batch-${index + 1}`;
    if (!entry?.sceneTree) {
      failed.push({ index, beatId: entry?.beatId, error: 'sceneTree is required (declarative StageRoot AST).' });
      continue;
    }
    try {
      const compiled = compileSceneTree(entry.sceneTree, { aspectRatio, doc: ctx.doc, beatId, skill });
      if (!compiled.layers.length) {
        failed.push({ index, beatId, error: 'sceneTree compiled to zero layers.' });
        continue;
      }
      const existingBeat = ctx.doc.beats.find((beat) => beat.id === beatId);
      let candidate: BeatNode = { ...(existingBeat ?? beatNodeObjectSchema.parse({ id: beatId, sceneTree: entry.sceneTree })), layers: compiled.layers };
      const locked = enforceCameraSafe(candidate, { aspectRatio });
      candidate = locked.beat;
      const sanitized = losslessSanitizeDoc({ ...ctx.doc, beats: [{ ...candidate }] }, { skill });
      const finalBeat = sanitized.doc.beats[0];
      composed.push({
        beatId,
        layers: finalBeat.layers,
        diagnostics: [...compiled.diagnostics, ...locked.notes, ...locked.residual],
        notices: sanitized.notices,
        cameraLocked: locked.clamped,
        sceneTree: entry.sceneTree,
      });
    } catch (error) {
      failed.push({ index, beatId, error: error instanceof Error ? error.message : String(error) });
    }
  }
  if (!composed.length) {
    return fail('composeBeatsFromSceneTrees', `Every batch entry failed: ${failed.map((item) => `#${item.index + 1} ${item.error}`).join('; ')}`);
  }
  return ok('composeBeatsFromSceneTrees', { composed, failed, partial: failed.length > 0 });
}

interface MeasureSceneArgs {
  beatId?: string;
  sceneTree?: unknown;
  aspectRatio?: string;
}

function toolMeasureSceneLayout(args: MeasureSceneArgs, ctx: AgentToolContext): AgentToolResult {
  const aspectRatio = aspectOf(ctx, args.aspectRatio);
  let layers: StageLayer[];
  let beatId: string;
  if (args.sceneTree) {
    beatId = args.beatId ?? 'measure-dry-run';
    const compiled = compileSceneTree(args.sceneTree, { aspectRatio, doc: ctx.doc, beatId, skill: skillOf(ctx) });
    layers = compiled.layers;
  } else if (args.beatId) {
    const beat = ctx.doc.beats.find((candidate) => candidate.id === args.beatId);
    if (!beat) return fail('measureSceneLayout', `Unknown beat "${args.beatId}".`);
    beatId = beat.id;
    layers = beat.layers;
  } else {
    return fail('measureSceneLayout', 'Provide beatId (existing beat) or sceneTree (dry-run compile).');
  }

  const boxes = layers.map((layer) => {
    const bounds = measureLayerBox(layer, aspectRatio as never);
    let lineCount: number | undefined;
    let midWordBreak: boolean | undefined;
    if (layer.kind === 'text' && layer.text) {
      const measured = measureTextBox({
        text: layer.text,
        fontSizePx: (layer.fontSizeMu ?? 5.4) * (aspectRatio === '9:16' || aspectRatio === '4:5' ? 10.8 : 10.8),
        lineHeight: layer.lineHeight ?? 1.12,
        maxWidthPx: ((layer.widthPct ?? 50) / 100) * 1920,
        mu: 10.8,
        hugContent: false,
      });
      lineCount = measured.lineCount;
      midWordBreak = measured.midWordBreak;
    }
    return {
      id: layer.id,
      kind: layer.kind,
      bounds: { left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom },
      ...(lineCount !== undefined ? { lineCount, midWordBreak } : {}),
    };
  });

  const findings = args.sceneTree
    ? []
    : auditBeatGeometry(
        { ...(ctx.doc.beats.find((beat) => beat.id === beatId) ?? ({ id: beatId, locked: false, durationSec: 3, layers } as BeatNode)) },
        ctx.doc,
        { aspectRatio },
      );

  return ok('measureSceneLayout', {
    beatId,
    aspectRatio,
    boxes,
    findings: findings.map((finding) => ({ kind: finding.kind, severity: finding.severity, layerIds: finding.layerIds, message: finding.message })),
  });
}

interface LookDevArgs {
  beat1Brief: string;
  count?: 2 | 3;
}

async function toolGenerateBeatLookDevStudies(args: LookDevArgs, ctx: AgentToolContext): Promise<AgentToolResult> {
  if (!ctx.byok) return fail('generateBeatLookDevStudies', 'No BYOK config — configure an API key in Settings → AI Providers.');
  const brief = String(args.beat1Brief ?? '').trim();
  if (!brief) return fail('generateBeatLookDevStudies', 'beat1Brief is required.');
  const count: 2 | 3 = args.count === 3 ? 3 : 2;
  const aspectRatio = aspectOf(ctx);
  const skill = skillOf(ctx);
  const allows3d = ctx.doc.threeDMode !== '2d-only';
  const system = buildStaticBuildContext(skill).map((block) => block.text).join('\n\n');
  const outcome = await streamByokOpenUI({
    byok: ctx.byok,
    system,
    userPrompt: buildLookDevUserPrompt({ beat1Brief: brief, count, aspectRatio, allows3d }),
    temperature: 0.7,
    maxOutputTokens: 6000,
  });
  if (!outcome.ok) return fail('generateBeatLookDevStudies', outcome.error?.message ?? `Look-Dev call failed (HTTP ${outcome.httpStatus ?? 'n/a'}).`);
  const parsed = parseLookDevStudies(outcome.rawText, count);
  if (parsed.error) return fail('generateBeatLookDevStudies', parsed.error);
  const studies: ReturnType<typeof compileLookDevStudy>[] = [];
  const compileErrors: string[] = [];
  const beatId = ctx.doc.beats[0]?.id ?? 'beat-1';
  for (const study of parsed.studies) {
    const result = compileLookDevStudy(study, { doc: ctx.doc, beatId, skill });
    if ('error' in result) compileErrors.push(result.error);
    else studies.push(result);
  }
  if (!studies.length) return fail('generateBeatLookDevStudies', `No study compiled: ${compileErrors.join('; ')}`);
  return ok('generateBeatLookDevStudies', {
    studies,
    singleCall: true,
    compileErrors,
    usage: { promptTokens: outcome.promptTokens, completionTokens: outcome.completionTokens, cachedTokens: outcome.cachedPromptTokens },
  });
}

interface ContactSheetArgs {
  beatIds?: string[];
  phase?: 'intro' | 'mid' | 'settled';
  aspectRatio?: string;
}

function toolRenderStoryboardContactSheet(args: ContactSheetArgs, ctx: AgentToolContext): AgentToolResult {
  const aspectRatio = aspectOf(ctx, args.aspectRatio);
  const sheet = buildStoryboardContactSheet(ctx.doc, {
    aspectRatio,
    ...(args.beatIds ? { beatIds: args.beatIds } : {}),
    ...(args.phase === 'intro' ? {} : {}),
  } as ContactSheetOptions);
  return ok('renderStoryboardContactSheet', {
    phase: args.phase ?? 'settled',
    beatIds: sheet.beatIds,
    svg: sheet.svg,
    width: sheet.width,
    height: sheet.height,
    cells: sheet.beatIds.length,
    cappedAt1400: sheet.width <= 1400,
    diagnostics: sheet.diagnostics,
    ...(ctx.contactSheetPng ? { png: ctx.contactSheetPng } : {}),
  });
}

interface VisionCriticArgs {
  contactSheetId?: string;
  rubric?: string[];
}

async function toolRunVisionStoryboardCritic(args: VisionCriticArgs, ctx: AgentToolContext): Promise<AgentToolResult> {
  if (!ctx.byok) return fail('runVisionStoryboardCritic', 'No BYOK config — configure an API key in Settings → AI Providers.');
  if (!ctx.contactSheetPng) {
    return fail('runVisionStoryboardCritic', 'No contact sheet PNG available — run renderStoryboardContactSheet in the browser first.');
  }
  const sheet = ctx.contactSheet ?? buildStoryboardContactSheet(ctx.doc, { aspectRatio: aspectOf(ctx) });
  if (args.contactSheetId && args.contactSheetId !== 'current') {
    return fail('runVisionStoryboardCritic', `Unknown contactSheetId "${args.contactSheetId}" — render one with renderStoryboardContactSheet first (id "current" refers to the latest sheet).`);
  }
  const baseSkill = skillOf(ctx);
  const criticSkill = args.rubric?.length && baseSkill ? { ...baseSkill, visualCriticRubric: args.rubric } : baseSkill;
  const result = await runVisionStoryboardCritic({
    doc: ctx.doc,
    byok: ctx.byok,
    imageDataUrl: ctx.contactSheetPng,
    sheet,
    aspectRatio: aspectOf(ctx),
    skill: criticSkill,
  });
  if (result.error && !result.findings.length) return fail('runVisionStoryboardCritic', result.error);
  return ok('runVisionStoryboardCritic', {
    pass: result.pass,
    findings: result.findings as VisionFinding[],
    maxFindings: 3,
    singlePass: true,
    sheet: { beatIds: sheet.beatIds, width: sheet.width, height: sheet.height },
  });
}

interface ReplaceBeatArgs {
  beatId: string;
  replacement: BeatNode;
  ratchetGuard?: boolean;
}

function toolReplaceBeatAtomic(args: ReplaceBeatArgs, ctx: AgentToolContext): AgentToolResult {
  if (!args.replacement) return fail('replaceBeatAtomic', 'replacement beat is required.');
  if (!ctx.baseline) return fail('replaceBeatAtomic', 'baseline snapshot is required for the ratchet gate (take one when the beat opens for edit).');
  const aspectRatio = aspectOf(ctx);
  const result = replaceBeatAtomic(ctx.doc, args.beatId, args.replacement, {
    baseline: ctx.baseline,
    aspectRatio,
    ...(ctx.pushUndo ? { pushUndo: ctx.pushUndo } : {}),
  });
  if (!result.ok) {
    return fail('replaceBeatAtomic', `${result.reason ?? 'ratchet rejected the replacement.'}${result.notes.length ? ` ${result.notes.join(' ')}` : ''}`);
  }
  ctx.onDocChange?.(result.doc);
  return ok('replaceBeatAtomic', {
    beatId: args.beatId,
    doc: result.doc,
    delta: result.delta,
    rolledBack: false,
    notes: result.notes,
    undoSteps: 1,
  });
}

interface ReflowArgs {
  targetAspectRatio: ReflowTarget;
  options?: ReflowOptions;
}

function toolReflowFilmOrientation(args: ReflowArgs, ctx: AgentToolContext): AgentToolResult {
  const target = String(args.targetAspectRatio);
  if (!['16:9', '9:16', '1:1', '4:5'].includes(target)) {
    return fail('reflowFilmOrientation', `Unsupported target aspect "${target}" — use 16:9, 9:16, 1:1 or 4:5.`);
  }
  const result = reflowFilmOrientation(ctx.doc, target as ReflowTarget, args.options ?? {});
  if (result.diagnostics.some((line) => line.startsWith('reflow produced an invalid'))) {
    return fail('reflowFilmOrientation', result.diagnostics.find((line) => line.startsWith('reflow produced an invalid'))!);
  }
  ctx.onDocChange?.(result.doc);
  return ok('reflowFilmOrientation', {
    doc: result.doc,
    targetAspectRatio: target,
    recompiled: result.recompiled,
    skipped: result.skipped,
    clamped: result.clamped,
    diagnostics: result.diagnostics,
    undoSteps: 1,
  });
}

interface TraceArgs {
  layerId?: string;
  mode?: TraceMode;
  /** Raw raster (RGBA) — required in non-browser runtimes. */
  raster?: { width: number; height: number; data: number[] | Uint8ClampedArray };
}

function toolTraceImageToVectors(args: TraceArgs, ctx: AgentToolContext): AgentToolResult {
  const mode: TraceMode = args.mode ?? 'auto';
  if (!['auto', 'celArt', 'logo', 'silhouette'].includes(mode)) {
    return fail('traceImageToVectors', `Unsupported mode "${String(mode)}" — use celArt | logo | silhouette (or auto).`);
  }
  const layer = args.layerId ? ctx.doc.beats.flatMap((beat) => beat.layers).find((candidate) => candidate.id === args.layerId) : undefined;
  if (args.layerId && !layer) return fail('traceImageToVectors', `Unknown layer "${args.layerId}".`);
  if (layer && layer.kind !== 'media' && layer.kind !== 'logo') {
    return fail('traceImageToVectors', `Layer "${args.layerId}" is ${layer.kind} — traceImageToVectors needs a media or logo raster layer.`);
  }
  if (!args.raster) {
    return fail('traceImageToVectors', 'raster is required (width, height, RGBA data) — decode the source media first (browser canvas or Worker).');
  }
  try {
    const raster = {
      width: args.raster.width,
      height: args.raster.height,
      data: args.raster.data instanceof Uint8ClampedArray ? args.raster.data : new Uint8ClampedArray(args.raster.data),
    };
    const options: TraceImageToVectorsOptions = { mode };
    const result: VectorTraceResult = traceRasterToVectors(raster, options);
    // Hide the source raster — the traced grouped layers replace it.
    const doc = layer
      ? {
          ...ctx.doc,
          beats: ctx.doc.beats.map((beat) => ({
            ...beat,
            layers: beat.layers.map((candidate) => (candidate.id === layer.id ? { ...candidate, opacity: 0, hidden: true } as StageLayer : candidate)),
          })),
        }
      : ctx.doc;
    ctx.onDocChange?.(doc);
    return ok('traceImageToVectors', {
      mode: result.mode,
      viewBox: result.viewBox,
      palette: result.palette,
      layerCount: result.layers.length,
      layers: result.layers,
      sourceLayerHidden: Boolean(layer),
      doc,
    });
  } catch (error) {
    return fail('traceImageToVectors', error instanceof Error ? error.message : String(error));
  }
}

interface UpgradeSkillArgs {
  skillId: string;
}

interface StageTopologyArgs {
  doc?: MotionDoc;
}

function stageTopologyDoc(args: StageTopologyArgs, ctx: AgentToolContext): MotionDoc | null {
  const parsed = motionDocSchema.safeParse(args.doc ?? ctx.doc);
  return parsed.success ? parsed.data : null;
}

function toolInspectStageTopology(args: StageTopologyArgs, ctx: AgentToolContext): AgentToolResult {
  const doc = stageTopologyDoc(args, ctx);
  if (!doc) return fail('inspectStageTopology', 'Invalid MotionDoc for inspectStageTopology.');
  return ok('inspectStageTopology', inspectStageTopology(doc));
}

function toolResolveSpatialAnchors(args: StageTopologyArgs, ctx: AgentToolContext): AgentToolResult {
  const doc = stageTopologyDoc(args, ctx);
  if (!doc) return fail('resolveSpatialAnchors', 'Invalid MotionDoc for resolveSpatialAnchors.');
  return ok('resolveSpatialAnchors', resolveSpatialAnchors(doc));
}

function toolUpgradeSkillToV21(args: UpgradeSkillArgs, ctx: AgentToolContext): AgentToolResult {
  const skill = skillOf(ctx, args.skillId);
  if (!skill) return fail('upgradeSkillToV21', `Unknown skill "${args.skillId}".`);
  const upgraded = upgradeSkillToV21(skill);
  return ok('upgradeSkillToV21', {
    skillId: upgraded.id,
    skillVersion: upgraded.skillVersion,
    changed: JSON.stringify(upgraded) !== JSON.stringify(skill),
    skill: upgraded,
  });
}

/* ------------------------------------------------------------------ */
/* Public dispatcher                                                   */
/* ------------------------------------------------------------------ */

/**
 * Single dispatch entry point for every canonical agent tool. Async because
 * the vision critic performs the one multimodal pass.
 */
export async function callAgentTool(name: string, args: Record<string, unknown>, ctx: AgentToolContext): Promise<AgentToolResult> {
  switch (name as AgentToolName) {
    case 'inspectSkillCatalog':
      return toolInspectSkillCatalog(args as unknown as InspectSkillArgs, ctx);
    case 'composeBeatFromSceneTree':
      return toolComposeBeatFromSceneTree(args as unknown as ComposeBeatArgs, ctx);
    case 'composeBeatsFromSceneTrees':
      return toolComposeBeatsFromSceneTrees(args as unknown as ComposeBatchArgs, ctx);
    case 'measureSceneLayout':
      return toolMeasureSceneLayout(args as unknown as MeasureSceneArgs, ctx);
    case 'generateBeatLookDevStudies':
      return toolGenerateBeatLookDevStudies(args as unknown as LookDevArgs, ctx);
    case 'renderStoryboardContactSheet':
      return toolRenderStoryboardContactSheet(args as unknown as ContactSheetArgs, ctx);
    case 'runVisionStoryboardCritic':
      return toolRunVisionStoryboardCritic(args as unknown as VisionCriticArgs, ctx);
    case 'replaceBeatAtomic':
      return toolReplaceBeatAtomic(args as unknown as ReplaceBeatArgs, ctx);
    case 'reflowFilmOrientation':
      return toolReflowFilmOrientation(args as unknown as ReflowArgs, ctx);
    case 'traceImageToVectors':
      return toolTraceImageToVectors(args as unknown as TraceArgs, ctx);
    case 'upgradeSkillToV21':
      return toolUpgradeSkillToV21(args as unknown as UpgradeSkillArgs, ctx);
    case 'inspectStageTopology':
      return toolInspectStageTopology(args as unknown as StageTopologyArgs, ctx);
    case 'resolveSpatialAnchors':
      return toolResolveSpatialAnchors(args as unknown as StageTopologyArgs, ctx);
    default:
      return fail(name as AgentToolName, `Unknown agent tool "${name}". Registered tools: ${AGENT_TOOL_NAMES.join(', ')}.`);
  }
}

/** Sanitizer notices + geometry findings helper re-export for brain wiring. */
export type { SanitizeNotice, GeometryFinding, ContactSheetArtifact };
