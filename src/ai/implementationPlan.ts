import { createParser, isElementNode } from '@openuidev/lang-core';
import { chatRailLibrary } from '../openui/chatRailLibrary';
import { normalizeImplementationPlanBeatNumbers, type ImplementationPlan, type ImplementationPlanBeat, type MotionDoc } from '../types/motionDoc';
import { isConversationOnlyPrompt, parseRequestedBeatCount, parseRequestedFilmDurationSec } from './coDirectorBrain';
import { sanitizeNarrationLine } from '../ops/narrationIntegrity';
import type { DimensionProfile, TasteSkillSpec } from '../marketplace/tasteSkillTypes';
import type { ThreeDMode } from '../types/motionDoc';
import { effectiveDimensionProfile, mediumForSubject, recipeUses3d, threeDForbidden } from './subject3d';

/**
 * Implementation Plan — pure logic (owner directive 2026-12-02).
 * The app holds the plan; the agent drafts it and builds exactly one plan
 * beat per provider turn after owner approval. Everything in this module is
 * deterministic and unit-tested; the rail owns provider calls and UI.
 */

const CREATION_VERBS = /\b(create|make|build|generate|design|produce|craft|turn|convert|plan|draft)\b/i;
const CONTENT_VERBS = /\b(describe|explain|teach|present|walk me through|show)\b/i;
const FILM_NOUNS = /\b(film|video|explainer|reel|movie|trailer|animation|story|storyboard|presentation|project)\b/i;
const EDIT_VERBS = /\b(make|change|fix|edit|move|resize|delete|remove|shorten|lengthen|swap|replace|adjust|tweak|update|rename)\b/i;

/**
 * Does this owner message ask the agent to BUILD new film content (→ plan
 * first) rather than converse or make a scoped edit (→ no plan)? Deliberately
 * conservative on existing films; deliberately decisive on blank canvases,
 * matching the owner's two canonical prompts from the exports:
 * "In 6 beats explain what an API is…" and "Okay describe what an API means
 * to a complete newbie, use complex vector graphics…".
 */
export function isBuildRequest(text: string, doc: MotionDoc): boolean {
  const t = text.trim();
  if (!t || isConversationOnlyPrompt(t)) return false;
  if (/^\s*(clear|wipe|reset|empty)\s+(the\s+)?(screen|stage|canvas|all beats)/i.test(t)) return false;
  const lower = t.toLowerCase();
  const blank = doc.beats.every((beat) => !beat.layers.length);
  const rebuild = /\b(rebuild|redo|re-do|start over|from scratch|remake|replace the (film|video|whole|entire))\b/i.test(lower);
  if (rebuild && (FILM_NOUNS.test(lower) || blank || parseRequestedBeatCount(t) !== undefined)) return true;
  const statedBeats = parseRequestedBeatCount(t);
  // A beat-by-beat SPEC for a new film ("Build me a 7-beat film… Beat 1: …
  // Beat 2: …") enumerates beats that do not exist yet. It is a build, not
  // a scoped edit — however many edit-flavoured words ("move", "set") the
  // spec contains. (Owner export (14): the camera-showcase prompt was
  // misrouted to the edit path by the guard below and rejected as a bad
  // edit; no plan was ever drafted.)
  const enumeratedBeats = (lower.match(/\bbeat\s*\d+\b/g) ?? []).length;
  const createsFilm = CREATION_VERBS.test(lower) && FILM_NOUNS.test(lower);
  if (createsFilm && ((statedBeats !== undefined && statedBeats >= 2) || enumeratedBeats >= 3)) return true;
  // A scoped edit naming an existing beat/layer is never a new build.
  const targetsExisting = /\bbeat\s*\d+\b/i.test(lower) || /\b(this|that|the selected|selected) (beat|layer|title|text|music|voice)\b/i.test(lower);
  if (targetsExisting && EDIT_VERBS.test(lower) && !rebuild) return false;
  if (/\b(turn (on|off)|mute|unmute|set .{0,24} volume|switch (the )?(canvas|aspect)|fit safe zone)\b/i.test(lower)) return false;
  if (statedBeats !== undefined && statedBeats >= 2) return true;
  if (parseRequestedFilmDurationSec(t)) return true;
  if (CREATION_VERBS.test(lower) && FILM_NOUNS.test(lower)) return true;
  if (statedBeats === 1 && CREATION_VERBS.test(lower)) return true;
  // Blank canvas: a content-creation ask is a build (nothing exists to edit).
  if (blank && (CREATION_VERBS.test(lower) || CONTENT_VERBS.test(lower))) return true;
  // Existing film: an explain/describe ask with a film noun is a new build;
  // without one it is conversation and the agent answers in chat.
  if (CONTENT_VERBS.test(lower) && FILM_NOUNS.test(lower)) return true;
  return false;
}

interface StoryboardShotProps {
  shotNumber?: number;
  role?: ImplementationPlanBeat['role'];
  durationSec?: number;
  headline?: string;
  voiceoverLine?: string;
  whatMovesAndCamera?: string;
  morphToNext?: string;
  plateId?: string;
  colorMode?: ImplementationPlanBeat['colorMode'];
  componentRefs?: string[];
  componentSlots?: Record<string, Record<string, string>>;
  heroMedium?: ImplementationPlanBeat['heroMedium'];
  morphAnchors?: string[];
  estimatedVoSec?: number;
}

/** Tight short beats; longer scripts retain a slower comprehension margin and the 30s schema ceiling. */
export function pacingForNarration(line: string): number {
  const words = sanitizeNarrationLine(line).split(/\s+/).filter(Boolean).length;
  if (!words) return 0;
  return words <= 12 ? Math.max(3.5, Math.round((words / 2.4 + 0.65) * 2) / 2) : Math.min(30, Math.ceil((words / 2.3 + 0.8) * 2) / 2);
}

/** Deterministically binds sparse model plans to the active Skill; never invents component IDs. */
export function enforceSkillPlanContract(beats: ImplementationPlanBeat[], skill: TasteSkillSpec, prompt = '', mode: ThreeDMode = 'auto', dimensionProfile?: DimensionProfile): ImplementationPlanBeat[] {
  const profile = effectiveDimensionProfile({ dimensionProfile }, skill);
  const recipes = skill.components;
  const plates = skill.plates ?? [];
  const technical = /\b(metric|metrics|widget|widgets|chart|charts|telemetry|statistics)\b/i.test(prompt);
  const modeCount = skill.variableModes ? 2 : 0;
  const out = beats.map((beat) => {
    const declared = Array.isArray(beat.componentRefs) ? beat.componentRefs : [];
    const chosen = [...new Set([...declared, ...Object.keys(beat.componentSlots ?? {})])].filter((id) => recipes.some((recipe) => recipe.id === id && (!threeDForbidden(profile, mode) || !recipeUses3d(recipe)))).slice(0, 3);
    const availablePlate = beat.plateId && (plates.some((plate) => plate.id === beat.plateId) || /^(split|solo|stack|warning|cta|autoReflow|2\.5dCards|fullBleed3D|blueprint|console|statPunctuation|colophon)$/i.test(beat.plateId)) ? beat.plateId : undefined;
    const plate = availablePlate;
    const component = chosen;
    const paced = pacingForNarration(beat.voiceoverLine);
    const heroMedium = mediumForSubject(beat, profile, mode);
    return { ...beat, ...(heroMedium !== beat.heroMedium ? { heroMedium } : {}), ...(paced && !beat.referenceShots?.length ? { durationSec: paced, estimatedVoSec: beat.estimatedVoSec ?? Number((sanitizeNarrationLine(beat.voiceoverLine).split(/\s+/).filter(Boolean).length / 2.4).toFixed(2)) } : {}), ...(plate ? { plateId: plate } : {}), ...(component.length ? { componentRefs: component } : beat.componentRefs?.length ? { componentRefs: [] } : {}) };
  });
  if (modeCount && out.length) {
    const primary = skill.variableModes?.activeMode ?? 'dark'; const inverse = primary === 'dark' ? 'light' : 'dark';
    const explicit = (value: 'dark' | 'light' | 'accent') => out.filter((beat) => beat.colorMode === value).length;
    const open = () => out.flatMap((beat, index) => beat.colorMode ? [] : [index]);
    if (out.length > 1) {
      const inverseTarget = out.length >= 4 ? Math.max(1, Math.round(out.length * 0.3)) : 1;
      const available = open();
      if (explicit(inverse) < inverseTarget) {
        const slots = out.length >= 4 ? Array.from({ length: inverseTarget }, (_, i) => Math.min(out.length - 2, Math.max(1, Math.round((i + 1) * out.length / (inverseTarget + 1)) - 1))) : [1];
        for (const slot of slots) if (explicit(inverse) < inverseTarget && available.includes(slot)) out[slot] = { ...out[slot], colorMode: inverse };
        for (const slot of available) if (explicit(inverse) < inverseTarget && !out[slot].colorMode) out[slot] = { ...out[slot], colorMode: inverse };
      }
      if (out.length > 2 && !explicit('accent') && !out[out.length - 1].colorMode) out[out.length - 1] = { ...out[out.length - 1], colorMode: 'accent' };
    }
    for (const index of open()) out[index] = { ...out[index], colorMode: primary };
  }
  if (technical) {
    for (const medium of ['metric', 'widget'] as const) {
      if (medium === 'metric' && !/\b(metric|metrics|statistics|telemetry)\b/i.test(prompt) || medium === 'widget' && !/\b(widget|widgets|chart|charts)\b/i.test(prompt)) continue;
      if (out.some((beat) => beat.heroMedium === medium)) continue;
      const i = out.findIndex((beat) => beat.heroMedium === undefined);
      if (i >= 0) out[i] = { ...out[i], heroMedium: medium };
    }
  }
  for (let i = 1; i < out.length; i++) {
    const previousPlate = plates.find((plate) => plate.id === out[i - 1].plateId);
    const centered = /center|centred/i.test(`${out[i].visualDirection} ${out[i - 1].visualDirection} ${previousPlate?.id ?? ''} ${previousPlate?.name ?? ''} ${previousPlate?.description ?? ''}`);
    if (out[i].plateId && out[i].plateId === out[i - 1].plateId && centered) {
      const next = plates.find((plate) => plate.id !== out[i - 1].plateId && !/center|centred/i.test(`${plate.id} ${plate.name} ${plate.description}`));
      out[i] = { ...out[i], plateId: next?.id ?? 'split' };
    }
  }
  if (skill.id.includes('monograph') && out.length >= 2 && !out.some((beat, index) => index > 0 && beat.morphAnchors?.includes('meridian-rule') && out[index - 1].morphAnchors?.includes('meridian-rule'))) {
    for (let index = 0; index < Math.min(2, out.length); index++) out[index] = { ...out[index], morphAnchors: [...new Set([...(out[index].morphAnchors ?? []), 'meridian-rule'])] };
  }
  return out;
}

/** Parse a StoryboardBlueprint OpenUI program into an app-held plan. Throws with a plain message when invalid. */
export function planFromStoryboardCode(code: string, meta: { sourcePrompt: string; source: 'agent' | 'owner-paste'; skill?: TasteSkillSpec; dimensionProfile?: DimensionProfile; threeDMode?: ThreeDMode }): ImplementationPlan {
  const parsed = createParser(chatRailLibrary.toJSONSchema(), 'StoryboardBlueprint').parse(code);
  if (!parsed.root || parsed.root.typeName !== 'StoryboardBlueprint' || parsed.meta.errors.length) {
    throw new Error('The plan draft was incomplete or invalid. No plan was saved and nothing was built.');
  }
  const props = parsed.root.props as Record<string, unknown>;
  const shots = Array.isArray(props.shots) ? props.shots : [];
  if (!shots.length || shots.some((shot) => !isElementNode(shot))) throw new Error('The plan draft had no complete beats. No plan was saved and nothing was built.');
  if (shots.length > 128) throw new Error('The plan draft had more than 128 beats. No plan was saved and nothing was built.');
  // Truncate every field to the persisted plan schema's limits AT DRAFT
  // TIME. Model prose routinely exceeds them (a 600-char promise), and an
  // over-limit field makes the whole project record fail its strict parse
  // on the next reload — which used to strip the plan, mode and blueprint
  // (owner incident: crashed tab mid-build, plan gone after reload).
  const clip = (value: string, max: number) => (value.length > max ? value.slice(0, max) : value);
  const beats: ImplementationPlanBeat[] = shots.map((shot, index) => {
    const p = (shot as { props: StoryboardShotProps }).props;
    const headline = String(p.headline ?? '').trim();
    const moves = String(p.whatMovesAndCamera ?? '').trim();
    const voice = sanitizeNarrationLine(String(p.voiceoverLine ?? ''));
    const estimated = Number.isFinite(p.estimatedVoSec) ? p.estimatedVoSec : voice ? Number((voice.split(/\s+/).length / 2.4).toFixed(2)) : undefined;
    const minimum = voice ? pacingForNarration(voice) : 1;
    const rawDuration = voice && meta.source !== 'owner-paste' ? pacingForNarration(voice) : typeof p.durationSec === 'number' ? p.durationSec : voice ? pacingForNarration(voice) : 4;
    return {
      // The ordered shots list is authoritative. Model-supplied shotNumber can repeat or skip beats.
      n: index + 1,
      role: p.role ?? 'premise',
      title: clip(headline, 160) || `Beat ${index + 1}`,
      idea: clip(moves || headline, 600),
      headline: clip(headline, 200),
      voiceoverLine: clip(voice, 500),
      ...(p.plateId ? { plateId: clip(p.plateId, 120) } : {}),
      ...(p.colorMode ? { colorMode: p.colorMode } : {}),
      ...(Array.isArray(p.componentRefs) ? { componentRefs: p.componentRefs.slice(0, 3).map((id) => clip(String(id), 120)) } : {}),
      ...(p.componentSlots && typeof p.componentSlots === 'object' ? { componentSlots: p.componentSlots } : {}),
      ...(p.heroMedium ? { heroMedium: p.heroMedium } : {}),
      ...(Array.isArray(p.morphAnchors) ? { morphAnchors: p.morphAnchors.slice(0, 12).map((id) => clip(String(id), 120)) } : {}),
      ...(estimated !== undefined ? { estimatedVoSec: estimated } : {}),
      visualDirection: clip(moves, 800),
      motionNotes: clip(String(p.morphToNext ?? '').trim(), 500),
      durationSec: Math.min(30, Math.max(minimum, rawDuration)),
      status: 'pending' as const,
    };
  });
  const threeDMode = meta.threeDMode ?? (['auto', '2d-only', '3d-featured'].includes(String(props.threeDMode)) ? props.threeDMode as ThreeDMode : undefined);
  const enforced = meta.skill ? enforceSkillPlanContract(beats, meta.skill, meta.sourcePrompt, threeDMode, meta.dimensionProfile) : beats.map((beat) => { const heroMedium = mediumForSubject(beat, meta.dimensionProfile, threeDMode); return heroMedium === beat.heroMedium ? beat : { ...beat, heroMedium }; });
  const totalSeconds = typeof props.totalSeconds === 'number' && !meta.skill ? props.totalSeconds : enforced.reduce((sum, beat) => sum + beat.durationSec, 0);
  const now = Date.now();
  return {
    id: `plan_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    title: clip(String(props.title ?? 'Untitled film').trim(), 200) || 'Untitled film',
    promise: clip(String((props as { promise?: unknown }).promise ?? '').trim(), 400),
    audience: '',
    soundPlan: clip(String((props as { soundPlan?: unknown }).soundPlan ?? '').trim(), 400),
    ...(threeDMode ? { threeDMode } : {}),
    totalSeconds,
    sourcePrompt: meta.sourcePrompt.slice(0, 2000),
    source: meta.source,
    status: 'draft',
    beats: enforced,
    createdAt: now,
    updatedAt: now,
  };
}

/** Owner-pasted plans are structured by the agent into the same StoryboardBlueprint shape, then parsed identically. */
export function buildPlanStructureInstruction(ownerPlanText: string): string {
  return [
    'Structure the owner\'s own plan below into a StoryboardBlueprint program, faithfully: keep their beat count, order, ideas and wording wherever they are given; only fill gaps (durations, roles) where the owner left them open. Do not invent a different film and do not build anything — this turn only structures the plan.',
    'OWNER PLAN:',
    ownerPlanText.slice(0, 6000),
  ].join('\n\n');
}

export function nextPendingBeat(plan: ImplementationPlan): ImplementationPlanBeat | undefined {
  return plan.beats.find((beat) => beat.status === 'pending');
}

/** Resolve a failure independently of the currently previewed document beat. */
export function resolveBuildRetryTarget(plan: ImplementationPlan | null | undefined, opts?: { requestedBeatN?: number | null; failedBeatNumber?: number | null; needsChangeBeatId?: string | null; lastStopReason?: string | null }): ImplementationPlanBeat | undefined {
  if (!plan) return undefined;
  const failed = opts?.failedBeatNumber ?? plan.failedBeatNumber ?? (opts?.lastStopReason ? Number(/\bbeat\s+(\d+)\b/i.exec(opts.lastStopReason)?.[1]) || undefined : undefined);
  const needsId = opts?.needsChangeBeatId ?? plan.needsChangeBeatId;
  if (opts?.requestedBeatN != null) return plan.beats.find((beat) => beat.n === opts.requestedBeatN);
  if (failed != null) { const beat = plan.beats.find((item) => item.n === failed); if (beat) return beat; }
  if (needsId) { const beat = plan.beats.find((item) => item.beatId === needsId || item.status === 'needs-change' && item.n === Number(/beat[-_ ]?(\d+)$/i.exec(needsId)?.[1])); if (beat) return beat; }
  return plan.beats.find((beat) => beat.status === 'needs-change') ?? plan.beats.find((beat) => beat.status === 'building') ?? plan.beats.find((beat) => beat.status === 'pending');
}

/** Ordinary retries preserve prior artwork; only an owner-flagged re-handover requests a replacement. */
export function planBeatReplacementRequested(plan: ImplementationPlan, n: number, beatId?: string): boolean {
  const beat = plan.beats.find((item) => item.n === n);
  if (beat?.status === 'needs-change') return true;
  if (beatId && plan.needsChangeBeatId === beatId) return true;
  const snapshot = plan.handoverSnapshot?.beats?.find((item) => item.n === n);
  return snapshot?.status === 'needs-change';
}

/** A retry preserves a committed beat link; explicit replacement is still possible, never an append. */
export function preparePlanBeatRetry(plan: ImplementationPlan, n: number): ImplementationPlan {
  return { ...plan, failedBeatNumber: undefined, needsChangeBeatId: undefined, beats: plan.beats.map((beat) => beat.n === n ? { ...beat, status: 'pending' as const } : beat), updatedAt: Date.now() };
}

/**
 * Phase 2 build lock (pure): Build opens only for a real plan — one carrying
 * a handover snapshot, or sitting in an actionable/resumable status. Legacy
 * paused plans with no snapshot stay viewable (resumable), while draft /
 * rejected / superseded / missing plans keep Build locked.
 * Note: 'needs-change' is a beat-level status, matched literally here so a
 * future plan-level value (or snapshot-less paused legacy) also unlocks.
 */
export function canEnterBuild(plan: ImplementationPlan | null | undefined): boolean {
  if (!plan) return false;
  if (plan.handoverSnapshot) return true;
  return (['awaiting-handover', 'building', 'paused', 'complete', 'needs-change'] as readonly string[]).includes(plan.status);
}

export function awaitingBeat(plan: ImplementationPlan): ImplementationPlanBeat | undefined {
  return plan.beats.find((beat) => beat.status === 'awaiting-owner');
}

/** Mark a plan beat as the one being built right now. */
export function markBeatBuilding(plan: ImplementationPlan, n: number): ImplementationPlan {
  return { ...plan, status: 'building', updatedAt: Date.now(), beats: plan.beats.map((beat) => (beat.n === n ? { ...beat, status: 'building' as const } : beat)) };
}

/**
 * Resume after a handover pause: the first beat still needing work
 * ('pending' or 'needs-change') goes back to 'building' and the plan
 * returns to 'building'. Pure; a plan with nothing resumable is returned
 * unchanged (no-op safe).
 */
export function advanceAfterHandover(plan: ImplementationPlan): ImplementationPlan {
  const next = plan.beats.find((beat) => beat.status === 'pending' || beat.status === 'needs-change');
  if (!next) return plan;
  return { ...plan, status: 'building', updatedAt: Date.now(), beats: plan.beats.map((beat) => (beat.n === next.n ? { ...beat, status: 'building' as const } : beat)) };
}

/** Flag one beat for revision without losing the committed document link. */
export function markBeatNeedsChange(plan: ImplementationPlan, beatN: number): ImplementationPlan {
  const target = plan.beats.find((beat) => beat.n === beatN);
  return { ...plan, ...(target?.beatId ? { needsChangeBeatId: target.beatId } : {}), updatedAt: Date.now(), beats: plan.beats.map((beat) => (beat.n === beatN ? { ...beat, status: 'needs-change' as const } : beat)) };
}

/** Context captured at handover: everything the Build driver needs, frozen. */
export interface HandoverContext {
  brief?: unknown;
  brand?: unknown;
  skillId?: string;
  palette?: unknown;
  audio?: unknown;
  threeDMode?: ThreeDMode;
}

/**
 * The ONLY building trigger: snapshot the settled Plan packet (brief, brand,
 * skill, palette, beats, per-beat reference shots) and park the plan at
 * 'awaiting-handover'. The shell switches to Build and the driver starts via
 * advanceAfterHandover. Chat wording never calls this.
 */
export function handOverPlan(plan: ImplementationPlan, ctx: HandoverContext): ImplementationPlan {
  const referenceShots = plan.beats.flatMap((beat) => beat.referenceShots ?? []);
  return {
    ...plan,
    status: 'awaiting-handover',
    updatedAt: Date.now(),
    handoverSnapshot: {
      capturedAt: Date.now(),
      ...(ctx.brief !== undefined ? { brief: ctx.brief } : {}),
      ...(ctx.brand !== undefined ? { brand: ctx.brand } : {}),
      ...(ctx.skillId ? { skillId: ctx.skillId } : {}),
      ...(ctx.threeDMode ?? plan.threeDMode ? { threeDMode: ctx.threeDMode ?? plan.threeDMode } : {}),
      ...(ctx.audio !== undefined ? { audio: ctx.audio } : {}),
      ...(ctx.palette !== undefined ? { palette: ctx.palette } : {}),
      beats: plan.beats.map((beat) => ({ ...beat }) as Record<string, unknown>),
      ...(referenceShots.length ? { referenceShots } : {}),
    },
  };
}

/** Beats a post-handover plan edit has invalidated — the Re-handover set. */
export function beatsNeedingRehandover(plan: ImplementationPlan): ImplementationPlanBeat[] {
  return plan.beats.filter((beat) => beat.status === 'needs-change');
}

export interface CloneBeatReceipt {
  /** Plan beat number. */
  n: number;
  status: ImplementationPlanBeat['status'];
  /** Reference timing contract (seconds), when the beat carries clone shots. */
  referenceSec: number | null;
  /** Built doc beat duration (seconds), when built. */
  builtSec: number | null;
  /** built − reference, rounded to 0.1s; null when either side is missing. */
  deltaSec: number | null;
  /** True when this beat carries a clone timing/content contract. */
  hasContract: boolean;
  /** Non-null when the beat must be flagged, not silently shown done. */
  warning: string | null;
  /** Compact one-line receipt for chips/tooltips. */
  label: string;
}

/**
 * Clone receipt for one plan beat: status + reference-vs-built duration
 * delta + content-match hint. A beat missing its timing/content contract
 * (clone shots without content, no built beat, or a duration drift over
 * 1.5s and 25%) is flagged with a warning instead of reading as clean done.
 */
export function cloneReceiptForBeat(
  beat: ImplementationPlanBeat,
  docBeat: { durationSec: number; layers: unknown[] } | undefined
): CloneBeatReceipt {
  const shots = beat.referenceShots ?? [];
  const hasContract = shots.length > 0;
  const referenceSec = hasContract
    ? Math.round(shots.reduce((sum, shot) => sum + (shot.timingWindowSec ?? 0), 0) * 10) / 10 || beat.durationSec
    : null;
  const builtSec = docBeat ? Math.round(docBeat.durationSec * 10) / 10 : null;
  const deltaSec = referenceSec != null && builtSec != null ? Math.round((builtSec - referenceSec) * 10) / 10 : null;
  let warning: string | null = null;
  if (hasContract && shots.some((shot) => !shot.content.trim())) {
    warning = 'Clone contract missing shot content — flag for re-plan.';
  } else if (hasContract && beat.status === 'done' && !docBeat) {
    warning = 'Marked done but no built beat exists — contract unmet.';
  } else if (hasContract && deltaSec != null && Math.abs(deltaSec) > 1.5 && Math.abs(deltaSec) > (referenceSec ?? 0) * 0.25) {
    warning = `Timing drift ${deltaSec > 0 ? '+' : ''}${deltaSec}s vs reference ${referenceSec}s.`;
  } else if (beat.status === 'needs-change') {
    warning = 'Needs changes — re-hand over to rebuild this beat.';
  }
  const label = hasContract
    ? `Beat ${beat.n} ${beat.status}${referenceSec != null ? ` · ref ${referenceSec}s` : ''}${builtSec != null ? ` · built ${builtSec}s` : ''}${deltaSec != null && deltaSec !== 0 ? ` · Δ ${deltaSec > 0 ? '+' : ''}${deltaSec}s` : ''}${warning ? ' · ⚠ contract' : ''}`
    : `Beat ${beat.n} ${beat.status}${warning ? ' · ⚠' : ''}`;
  return { n: beat.n, status: beat.status, referenceSec, builtSec, deltaSec, hasContract, warning, label };
}

/**
 * Flag clone beats whose contract is unmet as needs-change (pure). Done
 * beats with a broken contract never stay silently done.
 */
export function flagUnmetCloneContracts(plan: ImplementationPlan, doc: MotionDoc): { plan: ImplementationPlan; flagged: number[] } {
  const flagged: number[] = [];
  const beats = plan.beats.map((beat) => {
    if (beat.status !== 'done') return beat;
    const docBeat = (beat.beatId ? doc.beats.find((b) => b.id === beat.beatId) : undefined) ?? doc.beats[beat.n - 1];
    const receipt = cloneReceiptForBeat(beat, docBeat ? { durationSec: docBeat.durationSec, layers: docBeat.layers } : undefined);
    if (!receipt.warning || !receipt.hasContract) return beat;
    flagged.push(beat.n);
    return { ...beat, status: 'needs-change' as const };
  });
  return flagged.length ? { plan: { ...plan, beats, updatedAt: Date.now() }, flagged } : { plan, flagged };
}

export type AdvanceOutcome = 'continue' | 'complete';

/**
 * Auto-only: after a beat commits it is done; the driver continues to the
 * next beat without an owner gate. The last beat completes the plan.
 */
export function advancePlanAfterCommit(plan: ImplementationPlan, n: number, beatId: string | undefined): { plan: ImplementationPlan; outcome: AdvanceOutcome } {
  const beats = plan.beats.map((beat) => (beat.n === n ? { ...beat, status: 'done' as const, ...(beatId ? { beatId } : {}) } : beat));
  const complete = beats.every((beat) => beat.status === 'done');
  const next: ImplementationPlan = { ...plan, beats, status: complete ? 'complete' : 'building', ...(plan.failedBeatNumber === n ? { failedBeatNumber: undefined } : {}), ...(plan.needsChangeBeatId && (plan.needsChangeBeatId === beatId || plan.beats.find((beat) => beat.n === n)?.beatId === plan.needsChangeBeatId) ? { needsChangeBeatId: undefined } : {}), updatedAt: Date.now() };
  return { plan: next, outcome: complete ? 'complete' : 'continue' };
}

/**
 * Legacy tick: beats left 'awaiting-owner' by the retired Manual mode are
 * approved work in Auto-only — tick them done and report what is next.
 * No user-facing flow asks the owner to trigger this any more; the driver
 * applies it automatically when it meets a legacy awaiting beat.
 */
export function tickAwaitingBeat(plan: ImplementationPlan): { plan: ImplementationPlan; next: ImplementationPlanBeat | undefined } {
  const beats = plan.beats.map((beat) => (beat.status === 'awaiting-owner' ? { ...beat, status: 'done' as const } : beat));
  const next = beats.find((beat) => beat.status === 'pending');
  const complete = beats.every((beat) => beat.status === 'done');
  return { plan: { ...plan, beats, status: complete ? 'complete' : 'building', updatedAt: Date.now() }, next };
}

/**
 * Reconcile the app-held plan with the film actually on the canvas.
 *
 * Owner report (v0.08.11 session): beats built outside the plan driver — an
 * owner-confirmed wholesale apply, an interrupted driver turn — left the
 * plan showing ▶/○ forever ("the plan never ticked"). The canvas is the
 * visible truth: a plan beat whose doc beat exists with artwork is built.
 * A beat wedged at 'building' by an interruption becomes 'done' (Auto-only); a 'pending'
 * beat that was built externally is 'done' (the owner confirmed that work).
 * Awaiting/needs-change beats are the owner's open decisions — untouched.
 * A 'pending' beat only ticks when `changedLayerIds` proves THIS commit
 * built into it (a plan drafted over an already-built film must not
 * auto-tick beats nobody just built).
 */
export function reconcilePlanWithDoc(plan: ImplementationPlan, doc: MotionDoc, changedLayerIds?: ReadonlySet<string>): { plan: ImplementationPlan; changed: number } {
  if (plan.status !== 'building' && plan.status !== 'paused') return { plan, changed: 0 };
  let changed = 0;
  const beats = plan.beats.map((beat) => {
    if (beat.status !== 'pending' && beat.status !== 'building') return beat;
    const docBeat = (beat.beatId ? doc.beats.find((candidate) => candidate.id === beat.beatId) : undefined) ?? doc.beats[beat.n - 1];
    if (!docBeat || docBeat.layers.length === 0) return beat;
    if (beat.status === 'pending' && !(changedLayerIds && docBeat.layers.some((layer) => changedLayerIds.has(layer.id)))) return beat;
    if (beat.status === 'building' && docBeat.layers.length && (plan.failedBeatNumber === beat.n || plan.needsChangeBeatId === docBeat.id)) return beat;
    changed += 1;
    return { ...beat, status: 'done' as const, beatId: docBeat.id };
  });
  if (!changed) return { plan, changed: 0 };
  const complete = beats.every((beat) => beat.status === 'done');
  return { plan: { ...plan, beats, status: complete ? 'complete' : plan.status, updatedAt: Date.now() }, changed };
}

/** "Complete all beats", "finish the rest", "build everything" — finish-the-plan intent (distinct from a one-beat continue). */
export function isCompletePlanRequest(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t) return false;
  // Coaching the driver ("complete it one beat at a time", "build beat by
  // beat") IS a finish request — the driver already builds exactly that way.
  // Owners say this precisely when a build has stopped, sometimes at length
  // (Wisp export: "Can you complete the project one beat at a time you are
  // in auto mode for god's sake"), so it is matched before the length cap.
  if (/\b(one beat at a time|beat by beat|one at a time)\b/.test(t) && /\b(complete|finish|build|continue)\b/.test(t)) return true;
  if (t.length > 80) return false;
  return /\b(complete|finish|build|do)\b[^.!?]*\b(all|everything|the rest|remaining|them all)\b/.test(t)
    || /^(finish|complete)( (it|the film|the plan|the project|the video))?[.!]?$/.test(t);
}

/** Set one beat's status (halt/failure/needs-change bookkeeping). */
export function withBeatStatus(plan: ImplementationPlan, n: number, status: ImplementationPlanBeat['status']): ImplementationPlan {
  return { ...plan, updatedAt: Date.now(), beats: plan.beats.map((beat) => (beat.n === n ? { ...beat, status } : beat)) };
}

export function withPlanStatus(plan: ImplementationPlan, status: ImplementationPlan['status']): ImplementationPlan {
  return { ...plan, status, updatedAt: Date.now() };
}

/**
 * A revision replaces the specs of unfinished beats but never un-builds the
 * film: beats already done/awaiting keep their status and doc beat link.
 * The revised plan returns to 'draft' — nothing builds until the owner
 * hands it over again (Re-handover rebuilds only the flagged beats).
 *
 * When `scopedBeatN` is provided, only that beat is allowed to change.
 * Any other beat the model modified is reverted to the previous version.
 * If the beat count changes in scoped mode, the previous list is kept and
 * a flag is returned for the caller to surface in the rail receipt.
 */
function planBeatContentChanged(old: ImplementationPlanBeat, revised: ImplementationPlanBeat): boolean {
  const content = (beat: ImplementationPlanBeat) => { const { status: _status, beatId: _beatId, ...fields } = beat; return JSON.stringify(fields); };
  return content(old) !== content(revised);
}

export function applyRevisionPreservingProgress(oldPlan: ImplementationPlan, revised: ImplementationPlan, scopedBeatN?: number | null): { plan: ImplementationPlan; revertedCount: number; countChanged: boolean } {
  oldPlan = normalizeImplementationPlanBeatNumbers(oldPlan);
  revised = normalizeImplementationPlanBeatNumbers(revised);
  const oldByN = new Map(oldPlan.beats.map((beat) => [beat.n, beat]));

  // Scoped mode: revert any beat other than scopedBeatN that the model changed.
  if (scopedBeatN != null) {
    const oldCount = oldPlan.beats.length;
    const newCount = revised.beats.length;
    const countChanged = oldCount !== newCount;

    // If the beat count changed in scoped mode, revert to the previous list entirely.
    if (countChanged) {
      return { plan: { ...oldPlan, status: 'draft', updatedAt: Date.now() }, revertedCount: oldCount, countChanged: true };
    }

    const beats = revised.beats.map((beat) => {
      const old = oldByN.get(beat.n);
      if (!old) return beat; // new beat — shouldn't happen in scoped mode with same count, but keep it
      if (beat.n === scopedBeatN) {
        // This is the scoped beat: apply the normal revision logic.
        if (old.status === 'done' || old.status === 'awaiting-owner' || old.status === 'building') {
          return { ...beat, status: old.status === 'building' ? ('pending' as const) : ('done' as const), beatId: old.beatId };
        }
        if (planBeatContentChanged(old, beat)) {
          return { ...beat, status: 'needs-change' as const, beatId: old.beatId };
        }
        return beat;
      }
      // Non-scoped beat: always preserve the previous state (status, beatId, all fields).
	return { ...old };
    });

    const revertedCount = revised.beats.filter((beat) => {
      const old = oldByN.get(beat.n);
      if (!old || beat.n === scopedBeatN) return false;
      return planBeatContentChanged(old, beat);
    }).length;

    beats.sort((a, b) => a.n - b.n);
    return { plan: { ...revised, id: oldPlan.id, source: oldPlan.source, status: 'draft', beats, createdAt: oldPlan.createdAt, handoverSnapshot: oldPlan.handoverSnapshot, updatedAt: Date.now() }, revertedCount, countChanged: false };
  }

  // Non-scoped (default) behavior — unchanged from original.
  const beats = revised.beats.map((beat) => {
    const old = oldByN.get(beat.n);
    if (old && (old.status === 'done' || old.status === 'awaiting-owner' || old.status === 'building')) {
      return { ...beat, status: old.status === 'building' ? ('pending' as const) : ('done' as const), beatId: old.beatId };
    }
    if (old && (old.title !== beat.title || old.idea !== beat.idea || old.voiceoverLine !== beat.voiceoverLine || old.visualDirection !== beat.visualDirection)) {
      return { ...beat, status: 'needs-change' as const, beatId: old.beatId };
    }
    return beat;
  });
  for (const old of oldPlan.beats) {
    if ((old.status === 'done' || old.status === 'awaiting-owner') && !beats.some((beat) => beat.n === old.n)) beats.push(old);
  }
  beats.sort((a, b) => a.n - b.n);
  return { plan: { ...revised, id: oldPlan.id, source: oldPlan.source, status: 'draft', beats, createdAt: oldPlan.createdAt, handoverSnapshot: oldPlan.handoverSnapshot, updatedAt: Date.now() }, revertedCount: 0, countChanged: false };
}

/** Plain-language summary of what a revision changed (for the owner's chat). */
export function summarizePlanDiff(oldPlan: ImplementationPlan, revised: ImplementationPlan): string[] {
  const lines: string[] = [];
  if (oldPlan.beats.length !== revised.beats.length) lines.push(`Beat count changed from ${oldPlan.beats.length} to ${revised.beats.length}.`);
  const oldByN = new Map(oldPlan.beats.map((beat) => [beat.n, beat]));
  for (const beat of revised.beats) {
    const old = oldByN.get(beat.n);
    if (!old) { lines.push(`Beat ${beat.n} is new: "${beat.title}".`); continue; }
    if (old.title !== beat.title) lines.push(`Beat ${beat.n} changed from "${old.title}" to "${beat.title}".`);
    else if (old.idea !== beat.idea || old.voiceoverLine !== beat.voiceoverLine) lines.push(`Beat ${beat.n} ("${beat.title}") was revised.`);
  }
  for (const old of oldPlan.beats) if (!revised.beats.some((beat) => beat.n === old.n)) lines.push(`Beat ${old.n} ("${old.title}") was removed.`);
  return lines.slice(0, 6);
}

const STATUS_MARK: Record<ImplementationPlanBeat['status'], string> = {
  done: '✓', building: '▶', 'awaiting-owner': '⏸', pending: '○', 'needs-change': '⚠',
};

/** Owner-facing checklist lines used by the plan panel and chat receipts. */
export function formatPlanChecklist(plan: ImplementationPlan): string {
  return plan.beats.map((beat) => `${STATUS_MARK[beat.status]} Beat ${beat.n} — ${beat.title}`).join('\n');
}

export function planSummaryText(plan: ImplementationPlan): string {
  return `${plan.title}: ${plan.beats.map((beat) => `${beat.n}. ${beat.title}`).join(' · ')}`.slice(0, 3000);
}

/** Compact, complete plan context injected into every build turn (the agent consults the app-held plan; it never re-plans). */
export function formatPlanForPrompt(plan: ImplementationPlan, currentN: number): string {
  const lines = plan.beats.map((beat) => {
    const marker = beat.n === currentN ? '▶ CURRENT' : STATUS_MARK[beat.status];
    return `${beat.n}. [${marker}] ${beat.role} — "${beat.title}" (${beat.durationSec}s)${beat.idea ? ` · Idea: ${beat.idea}` : ''}${beat.voiceoverLine ? ` · Narration draft: "${beat.voiceoverLine}"` : ''}${beat.visualDirection ? ` · Visual: ${beat.visualDirection}` : ''}${beat.motionNotes ? ` · Motion/transition: ${beat.motionNotes}` : ''}${beat.plateId ? ` · Plate: ${beat.plateId}` : ''}${beat.colorMode ? ` · Color: ${beat.colorMode}` : ''}${beat.componentRefs?.length ? ` · Components: ${beat.componentRefs.join(', ')}` : ''}${beat.componentSlots && Object.keys(beat.componentSlots).length ? ` · Slots: ${JSON.stringify(beat.componentSlots)}` : ''}${beat.heroMedium ? ` · Hero: ${beat.heroMedium}` : ''}${beat.morphAnchors?.length ? ` · Morph anchors: ${beat.morphAnchors.join(', ')}` : ''}${beat.estimatedVoSec ? ` · VO estimate: ${beat.estimatedVoSec}s` : ''}`;
  });
  return [
    `IMPLEMENTATION PLAN (held by the app — this is the source of truth; build ONLY the current beat, never re-plan or build ahead): "${plan.title}"${plan.promise ? ` — ${plan.promise}` : ''}${plan.soundPlan ? ` Sound plan: ${plan.soundPlan}` : ''}`,
    ...lines,
  ].join('\n');
}
