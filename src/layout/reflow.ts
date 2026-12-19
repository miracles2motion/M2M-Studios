/**
 * Phase 1 (v0.13) — 1-Click Reflow (proposal 3.3): flip the film between
 * 9:16 and 16:9 and recompile every SceneTree-backed beat for the new
 * orientation — layer ids and structure preserved, zero loss.
 *
 * Raw beats (no sceneTree) are never touched — reflow only affects beats
 * the semantic compiler can deterministically re-derive.
 */
import { compileSceneTree } from './compiler';
import { enforceCameraSafe } from './cameraSafe';
import { getSkillById } from '../marketplace/tasteSkillsRegistry';
import { motionDocSchema, type AspectRatio, type BeatNode, type MotionDoc, type StageLayer } from '../types/motionDoc';

export interface ReflowResult {
  doc: MotionDoc;
  recompiled: string[];
  skipped: string[];
  diagnostics: string[];
  clamped: string[];
}

export type ReflowTarget = '9:16' | '16:9';

export interface ReflowOptions {
  /** Reflow only these beat IDs (default: all sceneTree-backed beats). */
  beatIds?: string[];
  /** Skip the camera-safe re-projection pass (tests may isolate stages). */
  skipCameraSafe?: boolean;
  /** Override the skill used for compilation (defaults to doc.tasteSkillId). */
  skillId?: string;
}

function asAspectRatio(value: string): AspectRatio {
  return (['16:9', '9:16', '1:1', '4:5', '5:4', '4:3'].includes(value) ? value : '16:9') as AspectRatio;
}

/** Preserve the pre-existing text layer ids for a recompiled beat. */
function preserveTextIds(previous: StageLayer[], next: StageLayer[]): StageLayer[] {
  const previousTextIds = previous.filter((layer) => layer.kind === 'text').map((layer) => layer.id);
  const nextTextIds = next.filter((layer) => layer.kind === 'text').map((layer) => layer.id);
  if (previousTextIds.length !== nextTextIds.length) return next;
  const map = new Map<string, string>();
  for (let i = 0; i < nextTextIds.length; i += 1) map.set(nextTextIds[i], previousTextIds[i]);
  return next.map((layer) => (layer.kind === 'text' && map.has(layer.id) ? { ...layer, id: map.get(layer.id)! } : layer));
}

/**
 * One-click reflow: flip every SceneTree-backed beat to `target` orientation.
 * Deterministic; layer ids & beat order preserved; raw beats untouched.
 */
export function reflowFilmOrientation(doc: MotionDoc, target: ReflowTarget, options: ReflowOptions = {}): ReflowResult {
  const skill =
    options.skillId !== undefined
      ? getSkillById(options.skillId)
      : doc.tasteSkillId
        ? getSkillById(doc.tasteSkillId)
        : undefined;

  const recompiled: string[] = [];
  const skipped: string[] = [];
  const diagnostics: string[] = [];
  const clamped: string[] = [];
  const targetAspect = asAspectRatio(String(target));

  const beats: BeatNode[] = doc.beats.map((beat) => {
    const selected = !options.beatIds || options.beatIds.includes(beat.id);
    if (!beat.sceneTree || !selected) {
      if (beat.sceneTree && !selected) skipped.push(beat.id);
      else if (!beat.sceneTree && selected) skipped.push(beat.id);
      return beat;
    }

    // 1. Recompile the SceneTree for the new orientation.
    const compiled = compileSceneTree(beat.sceneTree, {
      aspectRatio: targetAspect,
      doc,
      beatId: beat.id,
      beatNumber: doc.beats.findIndex((candidate) => candidate.id === beat.id) + 1,
      skill,
    });
    diagnostics.push(...compiled.diagnostics);
    let nextLayers = preserveTextIds(beat.layers, compiled.layers);

    // 2. Camera-Safe Framing Lock on the recompiled beat.
    if (!options.skipCameraSafe) {
      let candidate: BeatNode = { ...beat, layers: nextLayers };
      const locked = enforceCameraSafe(candidate, { aspectRatio: targetAspect });
      candidate = locked.beat;
      nextLayers = candidate.layers;
      if (locked.clamped) clamped.push(beat.id);
      diagnostics.push(...locked.residual);
    }

    recompiled.push(beat.id);
    return { ...beat, layers: nextLayers };
  });

  const next: MotionDoc = {
    ...doc,
    format: { ...doc.format, aspectRatio: targetAspect } as MotionDoc['format'],
    beats,
  };

  // Validate the reflowed doc — deterministic compile should always parse.
  const parsed = motionDocSchema.safeParse(next);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    diagnostics.push(`reflow produced an invalid document at ${first.path.join('.')}: ${first.message}`);
    return { doc, recompiled: [], skipped: doc.beats.map((beat) => beat.id), diagnostics, clamped: [] };
  }

  return { doc: parsed.data as MotionDoc, recompiled, skipped, diagnostics, clamped };
}
