/**
 * Render budget model (Phase D / R6.1).
 *
 * Answers one question before a render starts: will this project finish in a
 * sensible time at this resolution, and where will it be slow?
 *
 * The model is deliberately simple and explainable — a per-frame cost in
 * milliseconds derived from what the frame actually has to do — because a
 * budget nobody can reason about is a budget nobody trusts. It is calibrated
 * against the measured headless numbers (see the CLI render), not guessed.
 */
import type { MotionDoc, ResolutionTier } from '../types/motionDoc';
import { resolvePixelDimensions } from '../types/motionDoc';

/** Measured cost of one megapixel of plain 2D compositing, in milliseconds. */
const MS_PER_MEGAPIXEL_2D = 6;

/** Extra cost per 3D layer, in milliseconds per frame at 1080p. */
const MS_PER_3D_LAYER = 14;

/** Extra cost per particle burst / swarm, in milliseconds per frame at 1080p. */
const MS_PER_PARTICLE_LAYER = 9;

/** Extra cost per shader stage, in milliseconds per frame at 1080p. */
const MS_PER_SHADER_LAYER = 22;

/** Extra cost per blur / shadow effect, in milliseconds per frame at 1080p. */
const MS_PER_EFFECT_LAYER = 4;

export interface RenderBudgetEstimate {
  width: number;
  height: number;
  megapixels: number;
  fps: number;
  totalFrames: number;
  /** Estimated milliseconds for one frame. */
  msPerFrame: number;
  /** Estimated wall-clock seconds for the whole render. */
  estimatedSeconds: number;
  /** True when the estimate exceeds the frame budget at the project's fps. */
  overBudget: boolean;
  /** The heaviest layers, so a slow render has a named cause. */
  hotLayers: Array<{ id: string; name: string; kind: string; ms: number }>;
}

/**
 * Estimate a render's cost from the document itself.
 *
 * Pure: same doc in, same estimate out. Used by the export dialog to warn
 * before a long render, and by the CLI to explain a slow one.
 */
export function estimateRenderBudget(doc: MotionDoc, tier?: ResolutionTier): RenderBudgetEstimate {
  const effectiveTier = tier ?? doc.format.resolutionTier;
  const { width, height } = resolvePixelDimensions(doc.format.aspectRatio, effectiveTier);
  const megapixels = (width * height) / 1_000_000;
  const fps = doc.format.fps;

  const totalDuration = doc.beats.reduce((sum, beat) => sum + beat.durationSec, 0);
  const totalFrames = Math.max(1, Math.round(Math.max(0.5, totalDuration) * fps));

  // Resolution scales the 2D cost linearly; the per-layer costs are quoted at
  // 1080p and scale with the same factor.
  const resolutionScale = megapixels / ((1920 * 1080) / 1_000_000);
  let msPerFrame = megapixels * MS_PER_MEGAPIXEL_2D;
  const hotLayers: Array<{ id: string; name: string; kind: string; ms: number }> = [];

  for (const beat of doc.beats) {
    for (const layer of beat.layers) {
      let ms = 0;
      if (layer.kind === 'model3d' || layer.kind === 'rig_anchor' || layer.kind === 'rig_part') {
        ms += MS_PER_3D_LAYER * resolutionScale;
      }
      if (layer.shapeKind === 'particleBurst' || layer.assembly3d === 'VoxelSwarm3D') {
        ms += MS_PER_PARTICLE_LAYER * resolutionScale;
      }
      if (layer.assembly3d === 'ShaderStage3D') {
        ms += MS_PER_SHADER_LAYER * resolutionScale;
      }
      // Blur, backdrop blur and shadow are the three effects that cost real
      // time per frame; each is a separate full-frame pass in the export path.
      if ((layer.blurPx ?? 0) > 0) ms += MS_PER_EFFECT_LAYER * resolutionScale;
      if ((layer.backdropBlurPx ?? 0) > 0) ms += MS_PER_EFFECT_LAYER * resolutionScale;
      if (layer.shadow) ms += MS_PER_EFFECT_LAYER * resolutionScale;
      if (ms > 0) {
        msPerFrame += ms;
        hotLayers.push({ id: layer.id, name: layer.name, kind: layer.kind, ms: Math.round(ms * 100) / 100 });
      }
    }
  }

  hotLayers.sort((a, b) => b.ms - a.ms);
  const budgetMs = 1000 / Math.max(1, fps);

  return {
    width,
    height,
    megapixels: Math.round(megapixels * 100) / 100,
    fps,
    totalFrames,
    msPerFrame: Math.round(msPerFrame * 100) / 100,
    estimatedSeconds: Math.round((msPerFrame * totalFrames) / 100) / 10,
    overBudget: msPerFrame > budgetMs,
    hotLayers: hotLayers.slice(0, 8),
  };
}
