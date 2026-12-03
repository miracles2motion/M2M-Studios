import type { MotionDoc, StageLayer } from '../types/motionDoc';
import { estimateLayerBoxPct } from './lintMotionDoc';
import { auditBeatSafeZone } from './safeZoneEngine';

/**
 * Headless frame snapshot (alien-3D roadmap feedback loop). A geometry-only report for one beat:
 * every layer's estimated box, whether it is off-stage, and its safe-zone verdict. It does not
 * render pixels, so it runs anywhere (tests, tooling, the agent) without a browser or GPU.
 * It is NOT a screenshot; visual checks still need a browser render.
 */
export interface FrameSnapshotLayer {
  id: string;
  name: string;
  kind: StageLayer['kind'];
  box: { left: number; right: number; top: number; bottom: number; widthPct: number; heightPct: number };
  offStage: boolean;
  safeZoneViolation: boolean;
  safeZoneReasons: string[];
}

export interface FrameSnapshot {
  beatIndex: number;
  beatId: string;
  aspectRatio: MotionDoc['format']['aspectRatio'];
  layerCount: number;
  offStageCount: number;
  safeZoneViolationCount: number;
  allSafe: boolean;
  layers: FrameSnapshotLayer[];
}

/** Layers whose box extends past the frame edge are off-stage (artwork bleed is reported separately). */
function isOffStage(box: { left: number; right: number; top: number; bottom: number }): boolean {
  return box.left < 0 || box.right > 100 || box.top < 0 || box.bottom > 100;
}

export function frameSnapshotTelemetry(doc: MotionDoc, beatIndex: number): FrameSnapshot {
  const beat = doc.beats[beatIndex];
  if (!beat) throw new Error(`Beat ${beatIndex} does not exist (film has ${doc.beats.length} beats).`);
  const aspectRatio = doc.format.aspectRatio;
  const audit = auditBeatSafeZone(beat, aspectRatio, beatIndex);
  const violationById = new Map(audit.violations.map((v) => [v.layerId, v.reasons]));
  const layers: FrameSnapshotLayer[] = beat.layers.map((layer) => {
    const box = estimateLayerBoxPct(layer, aspectRatio);
    const reasons = violationById.get(layer.id) ?? [];
    return {
      id: layer.id,
      name: layer.name,
      kind: layer.kind,
      box: { left: box.left, right: box.right, top: box.top, bottom: box.bottom, widthPct: box.widthPct, heightPct: box.heightPct },
      offStage: isOffStage(box),
      safeZoneViolation: reasons.length > 0,
      safeZoneReasons: reasons,
    };
  });
  return {
    beatIndex,
    beatId: beat.id,
    aspectRatio,
    layerCount: layers.length,
    offStageCount: layers.filter((l) => l.offStage).length,
    safeZoneViolationCount: audit.violationCount,
    allSafe: audit.allSafe,
    layers,
  };
}
