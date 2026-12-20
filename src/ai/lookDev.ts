/**
 * Beat-1 Visual Look-Dev Gate (proposal Part 2, token-aware single call).
 *
 * ONE LLM request returns 2–3 distinct Beat-1 `SceneTree` studies; every
 * study compiles locally through the Semantic Layout Compiler → Optical
 * Type Fitter → Camera-Safe Lock → Lossless Sanitizer, then the host renders
 * instant Canvas thumbnails. Never N separate calls.
 */
import { compileSceneTree } from '../layout/compiler';
import { enforceCameraSafe } from '../layout/cameraSafe';
import { losslessSanitizeDoc } from '../layout/sanitizer';
import type { TasteSkillSpec } from '../marketplace/tasteSkillTypes';
import { getSkillById } from '../marketplace/tasteSkillsRegistry';
import type { MotionDoc } from '../types/motionDoc';

export interface LookDevStudyResult {
  id: string;
  title: string;
  direction: string;
  sceneTree: Record<string, unknown>;
}

export interface CompiledLookDevStudy extends LookDevStudyResult {
  layers: MotionDoc['beats'][number]['layers'];
  diagnostics: string[];
}

const DIRECTION_BRIEFS: Record<string, string> = {
  A: 'Direction A: Editorial Typographic Specimen — type-led composition, oversized headline, strict grid, minimal supporting art.',
  B: 'Direction B: Custom HeroCanvas Diagram — a bespoke vector/shape hero diagram in 0–1000 artboard space with compact labels.',
  C: 'Direction C: 2.5D/3D Focal Study — a layered depth composition with a concrete subject-matched hero (only when the film allows 3D).',
};

export function buildLookDevUserPrompt(opts: {
  beat1Brief: string;
  count: 2 | 3;
  aspectRatio: string;
  allows3d: boolean;
}): string {
  const directions = ['A', 'B', 'C'].slice(0, opts.count).filter((id) => id !== 'C' || opts.allows3d);
  const effective = directions.length >= 2 ? directions : ['A', 'B'];
  return [
    `LOOK-DEV GATE — Beat 1 only. Return ONLY {"studies":[…]} with exactly ${effective.length} DISTINCT visual directions for beat 1 of this film (one LLM call; no prose, no fences).`,
    `Each study: {"id":"${effective[0]}","title":"<≤6 words>","direction":"<one-line rationale>","sceneTree":{StageRoot…}} using the SceneTree grammar from the system prompt. Every study must be genuinely different in composition strategy, yet honor the same brand/skill DNA, orientation (${opts.aspectRatio}) and narration.`,
    ...effective.map((id) => DIRECTION_BRIEFS[id]),
    `Beat-1 brief: ${opts.beat1Brief.slice(0, 1200)}`,
  ].join('\n');
}

/** Parse the single-call response into 2–3 studies (fences/thinking tolerated). */
export function parseLookDevStudies(raw: string, expected: 2 | 3): { studies: LookDevStudyResult[]; error?: string } {
  if (!raw.trim()) return { studies: [], error: 'Empty Look-Dev response.' };
  const clean = raw.trim().replace(/<think[\s\S]*?<\/think>/gi, '').trim();
  const fence = /```(?:json|jsonc)?\s*\n([\s\S]*?)```/i.exec(clean);
  const body = fence?.[1] ?? clean;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) return { studies: [], error: 'Look-Dev response contained no JSON object.' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(body.slice(start, end + 1));
  } catch (error) {
    return { studies: [], error: `Invalid Look-Dev JSON: ${error instanceof Error ? error.message : 'parse error'}` };
  }
  const list = (parsed as { studies?: unknown }).studies;
  if (!Array.isArray(list) || !list.length) return { studies: [], error: 'Response missing a non-empty "studies" array.' };
  const studies: LookDevStudyResult[] = [];
  for (const [index, entry] of list.entries()) {
    const record = entry && typeof entry === 'object' ? entry as Record<string, unknown> : undefined;
    const tree = record?.sceneTree && typeof record.sceneTree === 'object' ? record.sceneTree as Record<string, unknown> : undefined;
    if (!record || !tree) continue;
    const id = typeof record.id === 'string' && record.id.trim() ? record.id.trim().slice(0, 8) : String.fromCharCode(65 + index);
    studies.push({
      id,
      title: typeof record.title === 'string' && record.title.trim() ? record.title.trim().slice(0, 60) : `Direction ${id}`,
      direction: typeof record.direction === 'string' ? record.direction.trim().slice(0, 200) : '',
      sceneTree: tree,
    });
    if (studies.length >= expected) break;
  }
  if (studies.length < 2) return { studies: [], error: `Expected at least 2 distinct studies, received ${studies.length}.` };
  return { studies };
}

/** Deterministic local compile of one study (same pipeline as the Build path). */
export function compileLookDevStudy(
  study: LookDevStudyResult,
  opts: { doc: MotionDoc; beatId: string; skill?: TasteSkillSpec },
): CompiledLookDevStudy | { error: string } {
  try {
    const compiled = compileSceneTree(study.sceneTree, {
      aspectRatio: opts.doc.format.aspectRatio,
      doc: opts.doc,
      beatId: opts.beatId,
      beatNumber: 1,
      skill: opts.skill,
    });
    if (!compiled.layers.length) return { error: `Study ${study.id} compiled to zero layers.` };
    const base = opts.doc.beats.find((beat) => beat.id === opts.beatId) ?? opts.doc.beats[0];
    const locked = enforceCameraSafe({ ...base, id: opts.beatId, layers: compiled.layers }, { aspectRatio: opts.doc.format.aspectRatio });
    const sanitized = losslessSanitizeDoc({ ...opts.doc, beats: [{ ...locked.beat }] }, { skill: opts.skill });
    return { ...study, layers: sanitized.doc.beats[0].layers, diagnostics: [...compiled.diagnostics, ...locked.notes, ...locked.residual] };
  } catch (error) {
    return { error: `Study ${study.id}: ${error instanceof Error ? error.message : String(error)}` };
  }
}

export function skillForDoc(doc: MotionDoc): TasteSkillSpec | undefined {
  return doc.tasteSkillId ? getSkillById(doc.tasteSkillId) : undefined;
}
