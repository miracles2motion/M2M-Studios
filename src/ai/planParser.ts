import { createParser, isElementNode } from '@openuidev/lang-core';
import { chatRailLibrary } from '../openui/chatRailLibrary';
import type { ThreeDMode, ImplementationPlan, ImplementationPlanBeat } from '../types/motionDoc';
import type { DimensionProfile } from '../marketplace/tasteSkillTypes';
import { sanitizeNarrationLine } from '../ops/narrationIntegrity';
import { mediumForSubject } from './subject3d';
import { enforceSkillPlanContract, pacingForNarration } from './implementationPlan';
import type { TasteSkillSpec } from '../marketplace/tasteSkillTypes';

/**
 * v0.14.0 (G1): StoryboardBlueprint parsing pulls @openuidev/lang-core plus
 * the chat rail component library — both are studio-only (AgentRail), so they
 * live here instead of implementationPlan, which the store imports on every
 * boot. implementationPlan re-exports nothing: the only caller (AgentRailPanel)
 * imports from this module directly.
 */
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
    const minimum = typeof p.durationSec === 'number' ? 1 : voice ? pacingForNarration(voice) : 1;
    const rawDuration = typeof p.durationSec === 'number' ? p.durationSec : voice ? pacingForNarration(voice) : 4;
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
