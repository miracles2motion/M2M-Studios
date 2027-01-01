import type { MeshGradientSpec, MotionDoc } from '../types/motionDoc';
import { getMeshGradientTile, meshGradientCacheKey } from '../vector/meshGradientEval';
import { resolveVectorSymbol, vectorRenderPath } from '../vector/vectorScene';
import { brushBoilStep, getBrushGrainTile } from '../vector/vectorBrushPass';
import { getRig2dPartTexture } from '../rig2d/partPaint';
import { nowMs } from '../export/compositor25dTelemetry';
import { docUsesStageComposition, resolveBeatStageLayers } from './stageEntities';

/**
 * v0.16.05 (P2): idle pre-warming of a beat's Stage surface caches.
 *
 * The store dispatches `m2m:prewarm-beat` 250ms before a playback cut,
 * but only the volumetric 3D stage consumed it. The Canvas2D/DOM surfaces
 * — mesh-gradient tiles, sketch-boil path displacement, brush grain
 * tiles, rig part textures — initialized lazily on first mount, so a
 * Beat1→Beat2 cut on mobile hitched for seconds (`boilFps` layers first
 * computing their step-0 caches under the cut).
 *
 * `collectBeatSurfaceWarmTasks` enumerates the deterministic cache fills
 * a beat needs (the same exported helpers the render path calls, so the
 * cache keys match exactly); `scheduleBeatSurfacePrewarm` runs them in
 * small time-sliced chunks so warming never blocks the current beat.
 * StageViewport schedules the NEXT beat when the active beat changes
 * (warming across the whole previous beat) and also consumes the
 * store's 250ms prewarm event as a final sweep.
 *
 * Warming is telemetry-grade only: every task is an idempotent cache
 * fill through the same pure evaluators render uses — no render math,
 * no Math.random, no Date.now (the slice budget rides `nowMs()`).
 */

export type BeatSurfaceWarmKind = 'meshTile' | 'boilPath' | 'brushGrain' | 'rigTexture';

export interface BeatSurfaceWarmTask {
  kind: BeatSurfaceWarmKind;
  run: () => void;
}

/** Boil steps warmed per boil layer (t=0 is the cut frame; the rest cover the first second). */
const BOIL_WARM_TIMES = [0, 0.25, 0.5, 0.75, 1] as const;
/** Grain steps warmed per brush layer (deduped through `brushBoilStep`). */
const BRUSH_WARM_TIMES = [0, 0.125, 0.25, 0.375, 0.5] as const;

type WarmPaint = { kind?: string; meshGradient?: MeshGradientSpec } | undefined;

export function collectBeatSurfaceWarmTasks(doc: MotionDoc, beatId: string): BeatSurfaceWarmTask[] {
  const beat = doc.beats.find((b) => b.id === beatId);
  if (!beat) return [];
  const tasks: BeatSurfaceWarmTask[] = [];
  const seenMeshSpecs = new Set<string>();

  // v0.17 PR1: warm the RESOLVED beat surfaces (persistent entities and
  // inherited layers included) so the first paint after a cut is cache-hot.
  const beatIndex = doc.beats.findIndex((b) => b.id === beatId);
  const warmLayers = docUsesStageComposition(doc) ? resolveBeatStageLayers(doc, beatIndex) : beat.layers;
  for (const layer of warmLayers) {
    // Rig part textures: synchronous vector bakes (headless → null, safe).
    if (layer.kind === 'rig2d' && layer.meshRig2d) {
      for (const part of layer.meshRig2d.parts) {
        tasks.push({ kind: 'rigTexture', run: () => { getRig2dPartTexture(part); } });
      }
    }

    // Mesh-gradient tiles at the exact size the vector renderer requests.
    const paints: WarmPaint[] = [layer.vectorFill, ...(layer.vectorFills ?? []), ...(layer.vectorStrokes ?? [])];
    for (const paint of paints) {
      if (paint?.kind !== 'meshGradient' || !paint.meshGradient) continue;
      const spec = paint.meshGradient;
      const key = meshGradientCacheKey(spec, 256);
      if (seenMeshSpecs.has(key)) continue;
      seenMeshSpecs.add(key);
      tasks.push({ kind: 'meshTile', run: () => { getMeshGradientTile(spec, 256); } });
    }

    // Sketch-boil displaced paths: `vectorRenderPath` is the Stage call,
    // so warming it fills the same modifier cache the cut frame reads.
    const mods = layer.vectorModifiers ?? [];
    if (mods.some((m) => m.kind === 'sketchBoil' && m.enabled !== false)) {
      const resolved = resolveVectorSymbol(doc, layer);
      for (const t of BOIL_WARM_TIMES) {
        tasks.push({ kind: 'boilPath', run: () => { vectorRenderPath(resolved, t); } });
      }
    }

    // Brush grain tiles (Canvas2D/storyboard surface; cheap insurance).
    const brush = layer.vectorBrush;
    if (brush && brush.kind !== 'cleanInk' && brush.grainAmount > 0) {
      const steps = new Set(BRUSH_WARM_TIMES.map((t) => brushBoilStep(brush, t)));
      for (const step of steps) {
        tasks.push({ kind: 'brushGrain', run: () => { getBrushGrainTile(brush, step); } });
      }
    }
  }
  return tasks;
}

export interface BeatSurfacePrewarmOptions {
  /** Max ms of warming per idle slice (default 8ms — well under a frame). */
  budgetMs?: number;
}

/**
 * Run a beat's warm tasks in time-sliced chunks; returns a cancel fn.
 * The first slice runs synchronously (cache hits are free, misses are
 * bounded by `budgetMs`), then the runner yields via setTimeout(0) so
 * playback of the current beat is never visibly blocked. Cancelling is
 * idempotent; partially warmed caches stay valid (fills are idempotent).
 */
export function scheduleBeatSurfacePrewarm(doc: MotionDoc, beatId: string, opts: BeatSurfacePrewarmOptions = {}): () => void {
  const tasks = collectBeatSurfaceWarmTasks(doc, beatId);
  if (tasks.length === 0) return () => undefined;
  const budgetMs = Math.max(1, opts.budgetMs ?? 8);
  let index = 0;
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const slice = () => {
    if (cancelled) return;
    const startedMs = nowMs();
    while (index < tasks.length) {
      const task = tasks[index]!;
      index += 1;
      try {
        task.run();
      } catch {
        // Best-effort cache fills: a failed warm must never break playback.
      }
      if (nowMs() - startedMs >= budgetMs) break;
    }
    if (index < tasks.length && !cancelled) {
      timer = setTimeout(slice, 0);
    }
  };
  slice();

  return () => {
    cancelled = true;
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
}
