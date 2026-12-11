import type { MotionDoc, StageLayer } from '../types/motionDoc';
import { estimateLayerBoxPct } from './lintMotionDoc';

/**
 * Headless frame snapshot (Phase D: safe-zone audit retired).
 * Geometry-only report for one beat: every layer's estimated box and whether
 * it extends past the stage edge. Full-bleed layers are intentional - there
 * is no safe-zone verdict. Runs anywhere (tests, tooling, the agent).
 */
export interface FrameSnapshotLayer {
  id: string;
  name: string;
  kind: StageLayer['kind'];
  box: { left: number; right: number; top: number; bottom: number; widthPct: number; heightPct: number };
  offStage: boolean;
}

export interface FrameSnapshot {
  beatIndex: number;
  beatId: string;
  aspectRatio: MotionDoc['format']['aspectRatio'];
  layerCount: number;
  offStageCount: number;
  layers: FrameSnapshotLayer[];
}

function isOffStage(box: { left: number; right: number; top: number; bottom: number }): boolean {
  return box.left < 0 || box.right > 100 || box.top < 0 || box.bottom > 100;
}

export function frameSnapshotTelemetry(doc: MotionDoc, beatIndex: number): FrameSnapshot {
  const beat = doc.beats[beatIndex];
  if (!beat) throw new Error(`Beat ${beatIndex} does not exist (film has ${doc.beats.length} beats).`);
  const aspectRatio = doc.format.aspectRatio;
  const layers: FrameSnapshotLayer[] = beat.layers.map((layer) => {
    const box = estimateLayerBoxPct(layer, aspectRatio);
    return {
      id: layer.id,
      name: layer.name,
      kind: layer.kind,
      box: { left: box.left, right: box.right, top: box.top, bottom: box.bottom, widthPct: box.widthPct, heightPct: box.heightPct },
      offStage: isOffStage(box),
    };
  });
  return {
    beatIndex,
    beatId: beat.id,
    aspectRatio,
    layerCount: layers.length,
    offStageCount: layers.filter((l) => l.offStage).length,
    layers,
  };
}
