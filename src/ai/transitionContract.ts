import { transitionPresetSchema, type BeatNode, type ImplementationPlanBeat, type TransitionPreset } from '../types/motionDoc';
import type { TasteSkillSpec } from '../marketplace/tasteSkillTypes';

export const DEFAULT_TRANSITION_TIMING = { transitionDurationSec: 0.45, transitionOverlapSec: 0.12, transitionEasing: 'expoInOut' as const };

/** A morph anchor must occur once in each adjacent beat; duplicate IDs are not continuity. */
export function uniqueMorphAnchors(layers: readonly { morphId?: string }[]): Set<string> {
  const counts = new Map<string, number>();
  for (const layer of layers) { const id = layer.morphId?.trim(); if (id && !/^(?:undefined|null)$/i.test(id)) counts.set(id, (counts.get(id) ?? 0) + 1); }
  return new Set([...counts].filter(([, count]) => count === 1).map(([id]) => id));
}

export function sharedMorphAnchors(a: readonly { morphId?: string }[], b: readonly { morphId?: string }[]): string[] {
  const left = uniqueMorphAnchors(a); const right = uniqueMorphAnchors(b);
  return [...left].filter((id) => right.has(id));
}

export function fallbackTransition(skill?: TasteSkillSpec): TransitionPreset {
  const allowed = skill?.rules?.allowedTransitions?.length ? new Set(skill.rules.allowedTransitions) : undefined;
  const forbidden = new Set(skill?.rules?.forbiddenTransitions ?? []);
  const candidates = [skill?.beatDefaults?.transitionOut, skill?.motionSignature.transitionOut, 'blurCrossfade', 'softScaleThrough', 'baselineMaskWipe', ...(allowed ?? [])];
  return (candidates.find((value) => value && value !== 'magicMoveMorph' && transitionPresetSchema.options.includes(value as TransitionPreset) && !forbidden.has(value) && (!allowed || allowed.has(value))) ?? 'blurCrossfade') as TransitionPreset;
}

export function plannedMorphContinuity(current?: ImplementationPlanBeat, next?: ImplementationPlanBeat): boolean {
  return Boolean(current?.morphAnchors?.some((id) => next?.morphAnchors?.includes(id)));
}

/** Preserve authored timing; only fill absent values for a new build. */
export function withTransitionDefaults<T extends Partial<BeatNode> | Record<string, unknown>>(beat: T, skill?: TasteSkillSpec): T {
  const defaults = skill?.beatDefaults ?? {};
  return { ...beat,
    transitionDurationSec: beat.transitionDurationSec ?? defaults.transitionDurationSec ?? DEFAULT_TRANSITION_TIMING.transitionDurationSec,
    transitionOverlapSec: beat.transitionOverlapSec ?? defaults.transitionOverlapSec ?? DEFAULT_TRANSITION_TIMING.transitionOverlapSec,
    transitionEasing: beat.transitionEasing ?? defaults.transitionEasing ?? DEFAULT_TRANSITION_TIMING.transitionEasing,
  } as T;
}
