import { createParser, isElementNode } from '@openuidev/lang-core';
import { chatRailLibrary } from '../openui/chatRailLibrary';
import type { ImplementationPlan, ImplementationPlanBeat, MotionDoc } from '../types/motionDoc';
import { isConversationOnlyPrompt, parseRequestedBeatCount, parseRequestedFilmDurationSec } from './coDirectorBrain';
import { sanitizeNarrationLine } from '../ops/narrationIntegrity';

/**
 * Implementation Plan — pure logic (owner directive 2026-12-02).
 * The app holds the plan; the agent drafts it and builds exactly one plan
 * beat per provider turn after owner approval. Everything in this module is
 * deterministic and unit-tested; the rail owns provider calls and UI.
 */

const CREATION_VERBS = /\b(create|make|build|generate|design|produce|craft|turn|convert)\b/i;
const CONTENT_VERBS = /\b(describe|explain|teach|present|walk me through|show)\b/i;
const FILM_NOUNS = /\b(film|video|explainer|reel|movie|trailer|animation|story|storyboard|presentation)\b/i;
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
}

/** Parse a StoryboardBlueprint OpenUI program into an app-held plan. Throws with a plain message when invalid. */
export function planFromStoryboardCode(code: string, meta: { sourcePrompt: string; source: 'agent' | 'owner-paste' }): ImplementationPlan {
  const parsed = createParser(chatRailLibrary.toJSONSchema(), 'StoryboardBlueprint').parse(code);
  if (!parsed.root || parsed.root.typeName !== 'StoryboardBlueprint' || parsed.meta.errors.length) {
    throw new Error('The plan draft was incomplete or invalid. No plan was saved and nothing was built.');
  }
  const props = parsed.root.props as Record<string, unknown>;
  const shots = Array.isArray(props.shots) ? props.shots : [];
  if (!shots.length || shots.some((shot) => !isElementNode(shot))) throw new Error('The plan draft had no complete beats. No plan was saved and nothing was built.');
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
    return {
      n: typeof p.shotNumber === 'number' ? Math.min(128, Math.max(1, Math.round(p.shotNumber))) : index + 1,
      role: p.role ?? 'premise',
      title: clip(headline, 160) || `Beat ${index + 1}`,
      idea: clip(moves || headline, 600),
      headline: clip(headline, 200),
      voiceoverLine: clip(sanitizeNarrationLine(String(p.voiceoverLine ?? '')), 500),
      visualDirection: clip(moves, 800),
      motionNotes: clip(String(p.morphToNext ?? '').trim(), 500),
      durationSec: typeof p.durationSec === 'number' ? Math.min(30, Math.max(1, p.durationSec)) : 4,
      status: 'pending' as const,
    };
  }).sort((a, b) => a.n - b.n);
  const totalSeconds = typeof props.totalSeconds === 'number' ? props.totalSeconds : beats.reduce((sum, beat) => sum + beat.durationSec, 0);
  const now = Date.now();
  return {
    id: `plan_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    title: clip(String(props.title ?? 'Untitled film').trim(), 200) || 'Untitled film',
    promise: clip(String((props as { promise?: unknown }).promise ?? '').trim(), 400),
    audience: '',
    soundPlan: clip(String((props as { soundPlan?: unknown }).soundPlan ?? '').trim(), 400),
    totalSeconds,
    sourcePrompt: meta.sourcePrompt.slice(0, 2000),
    source: meta.source,
    status: 'draft',
    beats,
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

export function awaitingBeat(plan: ImplementationPlan): ImplementationPlanBeat | undefined {
  return plan.beats.find((beat) => beat.status === 'awaiting-owner');
}

/** Mark a plan beat as the one being built right now. */
export function markBeatBuilding(plan: ImplementationPlan, n: number): ImplementationPlan {
  return { ...plan, status: 'building', updatedAt: Date.now(), beats: plan.beats.map((beat) => (beat.n === n ? { ...beat, status: 'building' as const } : beat)) };
}

export type AdvanceOutcome = 'awaiting-owner' | 'continue' | 'complete';

/** After a beat commits: Manual halts for the owner; Auto ticks and continues; the last beat completes the plan. */
export function advancePlanAfterCommit(plan: ImplementationPlan, n: number, mode: 'manual' | 'auto', beatId: string | undefined): { plan: ImplementationPlan; outcome: AdvanceOutcome } {
  const beats = plan.beats.map((beat) => (beat.n === n ? { ...beat, status: (mode === 'manual' ? 'awaiting-owner' : 'done') as ImplementationPlanBeat['status'], ...(beatId ? { beatId } : {}) } : beat));
  const complete = beats.every((beat) => beat.status === 'done');
  const next: ImplementationPlan = { ...plan, beats, status: complete ? 'complete' : 'building', updatedAt: Date.now() };
  return { plan: next, outcome: complete ? 'complete' : mode === 'manual' ? 'awaiting-owner' : 'continue' };
}

/** Owner said continue in Manual: tick the awaiting beat and report what is next. */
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
 * A beat wedged at 'building' by an interruption becomes 'awaiting-owner'
 * in Manual (still needs the owner's yes) or 'done' in Auto; a 'pending'
 * beat that was built externally is 'done' (the owner confirmed that work).
 * Awaiting/needs-change beats are the owner's open decisions — untouched.
 * A 'pending' beat only ticks when `changedLayerIds` proves THIS commit
 * built into it (a plan drafted over an already-built film must not
 * auto-tick beats nobody just built).
 */
export function reconcilePlanWithDoc(plan: ImplementationPlan, doc: MotionDoc, mode: 'manual' | 'auto', changedLayerIds?: ReadonlySet<string>): { plan: ImplementationPlan; changed: number } {
  if (plan.status !== 'building' && plan.status !== 'paused') return { plan, changed: 0 };
  let changed = 0;
  const beats = plan.beats.map((beat) => {
    if (beat.status !== 'pending' && beat.status !== 'building') return beat;
    const docBeat = (beat.beatId ? doc.beats.find((candidate) => candidate.id === beat.beatId) : undefined) ?? doc.beats[beat.n - 1];
    if (!docBeat || docBeat.layers.length === 0) return beat;
    if (beat.status === 'pending' && !(changedLayerIds && docBeat.layers.some((layer) => changedLayerIds.has(layer.id)))) return beat;
    changed += 1;
    return { ...beat, status: (beat.status === 'building' && mode === 'manual' ? 'awaiting-owner' : 'done') as ImplementationPlanBeat['status'], beatId: docBeat.id };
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
 * The revised plan returns to 'draft' — the owner approves the amendment
 * before anything else builds.
 */
export function applyRevisionPreservingProgress(oldPlan: ImplementationPlan, revised: ImplementationPlan): ImplementationPlan {
  const oldByN = new Map(oldPlan.beats.map((beat) => [beat.n, beat]));
  const beats = revised.beats.map((beat) => {
    const old = oldByN.get(beat.n);
    if (old && (old.status === 'done' || old.status === 'awaiting-owner' || old.status === 'building')) {
      return { ...beat, status: old.status === 'building' ? ('awaiting-owner' as const) : old.status, beatId: old.beatId };
    }
    return beat;
  });
  for (const old of oldPlan.beats) {
    if ((old.status === 'done' || old.status === 'awaiting-owner') && !beats.some((beat) => beat.n === old.n)) beats.push(old);
  }
  beats.sort((a, b) => a.n - b.n);
  return { ...revised, id: oldPlan.id, source: oldPlan.source, status: 'draft', beats, createdAt: oldPlan.createdAt, updatedAt: Date.now() };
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
    return `${beat.n}. [${marker}] ${beat.role} — "${beat.title}" (${beat.durationSec}s)${beat.idea ? ` · Idea: ${beat.idea}` : ''}${beat.voiceoverLine ? ` · Narration draft: "${beat.voiceoverLine}"` : ''}${beat.visualDirection ? ` · Visual: ${beat.visualDirection}` : ''}${beat.motionNotes ? ` · Motion/transition: ${beat.motionNotes}` : ''}`;
  });
  return [
    `IMPLEMENTATION PLAN (held by the app — this is the source of truth; build ONLY the current beat, never re-plan or build ahead): "${plan.title}"${plan.promise ? ` — ${plan.promise}` : ''}${plan.soundPlan ? ` Sound plan: ${plan.soundPlan}` : ''}`,
    ...lines,
  ].join('\n');
}
