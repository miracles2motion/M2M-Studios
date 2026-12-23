/**
 * v0.14.05 (item 5) — deterministic Vision Critic trigger.
 *
 * The single-shot Vision Storyboard Critic used to run only when the owner had
 * it switched on. Now the deterministic audit ALSO auto-enforces it: whenever
 * it finds a real defect and a vision-capable model is configured, the
 * contact sheet → critic → `replaceBeatAtomic` chain fires on its own.
 *
 * Triggers (all deterministic, no model in the loop):
 *   1. design audit score < 75
 *   2. any beat with a missing headline
 *   3. any beat with <= 2 non-chrome layers
 *   4. detached component labels (a SkillComponent label whose box falls
 *      outside its own component's frame)
 */
import { auditDocQuality } from '../ai/qualityLoop';
import { measureLayerBox } from '../ops/layerBounds';
import { globalChromeRole } from '../stage/globalLayers';
import type { AspectRatio, CreativeBrief, MotionDoc, StageLayer } from '../types/motionDoc';

export interface CriticTriggerFinding {
  beatId: string;
  reason: string;
}

function componentFrameBox(members: readonly StageLayer[], aspect: AspectRatio): { left: number; right: number; top: number; bottom: number } | undefined {
  const frames = members.filter((layer) => layer.kind === 'vector' || layer.kind === 'shape');
  if (!frames.length) return undefined;
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (const frame of frames) {
    try {
      const box = measureLayerBox(frame, aspect);
      left = Math.min(left, box.left);
      right = Math.max(right, box.right);
      top = Math.min(top, box.top);
      bottom = Math.max(bottom, box.bottom);
    } catch { /* unmeasurable frame — skip it */ }
  }
  return Number.isFinite(left) && Number.isFinite(right) && Number.isFinite(top) && Number.isFinite(bottom)
    ? { left, right, top, bottom }
    : undefined;
}

/** Beat-scoped deterministic defects worth a vision pass. */
export function visionCriticTrigger(
  doc: MotionDoc,
  opts?: { brief?: CreativeBrief; designScore?: number; aspectRatio?: AspectRatio },
): CriticTriggerFinding[] {
  const findings: CriticTriggerFinding[] = [];
  const aspect = opts?.aspectRatio ?? doc.format.aspectRatio;
  let designScore = opts?.designScore;
  if (designScore === undefined) {
    try {
      designScore = auditDesignScore(doc, opts?.brief);
    } catch {
      designScore = undefined;
    }
  }
  if (designScore !== undefined && designScore < 75) {
    findings.push({ beatId: 'film', reason: `design audit ${designScore}/100 is below 75` });
  }
  void auditDesignScore;
  for (const beat of doc.beats) {
    if (!(beat.headline ?? '').trim()) findings.push({ beatId: beat.id, reason: 'missing headline' });
    const content = beat.layers.filter((layer) => !globalChromeRole(layer));
    if (content.length <= 2) findings.push({ beatId: beat.id, reason: `${content.length} non-chrome layer(s) (at most 2)` });
    const byComponent = new Map<string, StageLayer[]>();
    for (const layer of beat.layers) {
      if (!layer.componentId) continue;
      const members = byComponent.get(layer.componentId) ?? [];
      members.push(layer);
      byComponent.set(layer.componentId, members);
    }
    for (const [, members] of byComponent) {
      let frame: ReturnType<typeof componentFrameBox>;
      try {
        frame = componentFrameBox(members, aspect);
      } catch {
        frame = undefined;
      }
      if (!frame) continue;
      for (const member of members) {
        if (member.kind !== 'text' && member.kind !== 'metric') continue;
        try {
          const box = measureLayerBox(member, aspect);
          const cx = (box.left + box.right) / 2;
          const cy = (box.top + box.bottom) / 2;
          if (cx < frame.left - 1 || cx > frame.right + 1 || cy < frame.top - 1 || cy > frame.bottom + 1) {
            findings.push({ beatId: beat.id, reason: `detached component label "${member.id}" sits outside its card` });
          }
        } catch { /* unmeasurable label — skip */ }
      }
    }
  }
  return findings;
}

/** Design half of the deterministic audit, run only when the caller did not pass a score. */
function auditDesignScore(doc: MotionDoc, brief?: CreativeBrief): number {
  return auditDocQuality(doc, { brief }).design.score;
}
