import type { BeatNode, MotionDoc, StageLayer } from '../types/motionDoc';
import { aspectRatioValue } from '../types/motionDoc';
import { evaluateMotionLayer } from './motionEvaluator';
import { clamp, evaluateLayerEasingCurve, estimateVelocity2D, motionBlurAmountPx, motionBlurGhostOffsets, resolveMotionBlurSpec, type LayerPose2D } from './physics';

export interface LayerMotionBlurGhost { dxPx: number; dyPx: number; scale: number; rotDeg: number; weight: number; }
export interface LayerMotionBlurPlan { amountPx: number; ghosts: LayerMotionBlurGhost[]; }

/** Shared deterministic pose sampler: actual keyframes/parent motion + drift + entrance, not entrance alone. */
export function layerMotionBlurPlan(args: {
  layer: StageLayer;
  beat: BeatNode;
  doc: MotionDoc;
  timeSec: number;
  width: number;
  height: number;
  entranceAt: (layer: StageLayer, timeSec: number) => { dxPx: number; dyPx: number; scaleMul: number; rotAddDeg: number };
  audioLevel?: number;
}): LayerMotionBlurPlan | undefined {
  const { layer, beat, doc, timeSec, width, height, entranceAt } = args;
  const spec = resolveMotionBlurSpec(layer.motionBlur, doc.motionBlur);
  if (!spec) return undefined;
  const fps = doc.format.fps ?? 30;
  const mu = Math.min(width, height) / 100;
  const poseAt = (t: number): LayerPose2D => {
    const local = Math.max(0, Math.min(beat.durationSec, t));
    const evaluated = evaluateMotionLayer(layer, local, beat.layers, new Set(), aspectRatioValue(doc.format.aspectRatio), args.audioLevel ?? 0, beat);
    const entrance = entranceAt(evaluated, local);
    const progress = clamp(local / Math.max(0.1, beat.durationSec), 0, 1);
    const driftCurve = layer.easing && layer.easing !== 'auto'
      ? clamp(evaluateLayerEasingCurve(layer.easing, local, Math.max(0.2, beat.durationSec), false), 0, 1.25)
      : progress;
    const mt = evaluated.motionTarget;
    return {
      xPx: ((evaluated.x + (mt?.dxPct ?? 0) * driftCurve) / 100) * width + entrance.dxPx * (mu / 3.4),
      yPx: ((evaluated.y + (mt?.dyPct ?? 0) * driftCurve) / 100) * height + entrance.dyPx * (mu / 3.4),
      scale: evaluated.scale * entrance.scaleMul * (1 + (mt?.dScale ?? 0) * driftCurve),
      rotDeg: evaluated.rotationDeg + (mt?.dRotDeg ?? 0) * driftCurve + entrance.rotAddDeg,
    };
  };
  const shutterSec = (clamp(spec.shutterAngleDeg ?? 180, 0, 360) / 360) * (1 / Math.max(1, fps));
  if (shutterSec <= 0) return { amountPx: 0, ghosts: [] };
  const velocity = estimateVelocity2D(poseAt, timeSec, shutterSec);
  const amountPx = motionBlurAmountPx(spec, velocity, 9 * (mu / 3.8), fps, Math.min(width, height) * 0.18);
  const offsets = motionBlurGhostOffsets(poseAt, timeSec, spec, fps);
  const current = poseAt(timeSec);
  const ghosts = offsets
    .filter((offset) => Math.abs(offset.dtSec) > 1e-6)
    .map((offset) => {
      const pose = poseAt(timeSec + offset.dtSec);
      return { dxPx: pose.xPx - current.xPx, dyPx: pose.yPx - current.yPx, scale: pose.scale / Math.max(0.001, current.scale), rotDeg: pose.rotDeg - current.rotDeg, weight: offset.weight };
    })
    .filter((ghost) => Math.hypot(ghost.dxPx, ghost.dyPx) > 0.01 || Math.abs(ghost.scale - 1) > 0.0001 || Math.abs(ghost.rotDeg) > 0.01);
  return { amountPx, ghosts };
}
