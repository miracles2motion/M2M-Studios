import type { ImplementationPlanBeat, MotionDoc, StageLayer, ThreeDMode } from '../types/motionDoc';
import type { DimensionProfile, SkillComponentRecipe, TasteSkillSpec } from '../marketplace/tasteSkillTypes';

export const subject3dRule = '2d forbids 3D. 2d+3d is subject-led: 3D is unlocked, never mandatory; pure 2D, 2.5D cards, vectors and UI are fully valid (0% 3D). 3d expects subject-matched 3D heroes across most beats. Choose 3d-* only for a concrete topic-relevant object that serves the narration; never stamp abstract sample geometry or a generic sphere/torus onto conceptual/software/business work. 3D Mode: auto = subject-led; 2d-only forbids 3D; 3d-featured prefers relevant 3D without inventing props.';

export function effectiveDimensionProfile(doc: Pick<MotionDoc, 'dimensionProfile'>, skill?: TasteSkillSpec): DimensionProfile | undefined {
  if (doc.dimensionProfile === '2d' || skill?.dimensionProfile === '2d') return '2d';
  if (doc.dimensionProfile === '3d' || skill?.dimensionProfile === '3d') return '3d';
  return skill?.dimensionProfile ?? doc.dimensionProfile;
}

export function effectiveThreeDMode(doc: Pick<MotionDoc, 'threeDMode'>, plan?: { threeDMode?: ThreeDMode }): ThreeDMode {
  return plan?.threeDMode ?? doc.threeDMode ?? 'auto';
}

export function threeDForbidden(profile?: DimensionProfile, mode: ThreeDMode = 'auto'): boolean {
  return profile === '2d' || mode === '2d-only';
}

export function recipeUses3d(recipe: SkillComponentRecipe): boolean {
  return recipe.category === '3d' || recipe.layers.some((part) => part.kind === 'model3d');
}

/** Never infer subject geometry from a vocabulary list; only an explicit 3D direction opts in. */
export function subjectRequests3d(beat: Pick<ImplementationPlanBeat, 'title' | 'idea' | 'headline' | 'visualDirection' | 'voiceoverLine'>): boolean {
  return /\b(?:3d|3[- ]dimensional|three[- ]dimensional)\b/i.test([beat.idea, beat.visualDirection].join(' '));
}

export function mediumForSubject(beat: ImplementationPlanBeat, profile?: DimensionProfile, mode: ThreeDMode = 'auto'): ImplementationPlanBeat['heroMedium'] {
  const medium = beat.heroMedium;
  if (threeDForbidden(profile, mode)) return medium?.startsWith('3d-') ? 'vector-schematic' : medium;
  if (medium) return medium;
  if (subjectRequests3d(beat)) return '3d-primitive';
  return undefined;
}

/** Inherit material and lighting, not the Skill's sample geometry. Explicit layer values win. */
export function inheritSkill3dDna(layer: Record<string, unknown>, skill?: TasteSkillSpec): Record<string, unknown> {
  if (!skill || layer.kind !== 'model3d') return layer;
  const patch = skill.docPatch?.background as Record<string, unknown> | undefined;
  const project = skill.docPatch as Record<string, unknown> | undefined;
  const sample = skill.components.filter(recipeUses3d).flatMap((recipe) => recipe.layers).find((part) => part.kind === 'model3d' && (part.material3d || part.pbr || part.envPreset || part.colorGradient));
  const out = { ...layer };
  for (const key of ['material3d', 'pbr', 'envPreset', 'envIntensity', 'envBounceColor', 'envBounceIntensity', 'colorGradient'] as const) {
    if (out[key] !== undefined) continue;
    const value = key.startsWith('env') ? patch?.[key] ?? project?.[key] ?? sample?.[key] : sample?.[key];
    if (value !== undefined) out[key] = value;
  }
  return out;
}

/** Apply only to explicit, already-authored 3D; never import sample geometry. */
export function inheritSkill3dForLayers(layers: StageLayer[], skill?: TasteSkillSpec): StageLayer[] {
  if (!skill) return layers;
  return layers.map((layer) => layer.kind === 'model3d' ? inheritSkill3dDna(layer as unknown as Record<string, unknown>, skill) as unknown as StageLayer : layer);
}
