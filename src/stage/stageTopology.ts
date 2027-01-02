import type { MotionDoc } from '../types/motionDoc';
import {
  lintSpatialPreflight,
  resolveBeatStageIssues,
  resolveBeatStageLayers,
  type SpatialPreflightIssue,
} from './stageEntities';

/**
 * v0.17 PR5: read-only stage topology inspection shared by the MCP server
 * (`inspectStageTopology` / `resolveSpatialAnchors`) and the in-app
 * Co-Director agent tools. Pure functions over the authored document:
 * persistent-stage composition is resolved through the same compiler the
 * render hosts use, so an external agent sees exactly the stage that
 * Stage / Storyboard / Export will render.
 */
export interface StageTopologyLayer {
  id: string;
  kind: string;
  assembly3d?: string;
  worldPositionM?: [number, number, number];
  hasSpatialAnchor: boolean;
}

export interface StageTopologyBeat {
  beatId: string;
  layers: StageTopologyLayer[];
  anchorIssues: SpatialPreflightIssue[];
}

export interface StageTopologyReport {
  stageEntities: Array<{ id: string; beatRange?: readonly [number, number] }>;
  beats: StageTopologyBeat[];
  /** Whole-document spatial preflight: near_miss / shallow overlap / anchor cycle+missing. */
  spatialIssues: SpatialPreflightIssue[];
}

export function inspectStageTopology(doc: MotionDoc): StageTopologyReport {
  const beats: StageTopologyBeat[] = (doc.beats ?? []).map((beat, i) => ({
    beatId: beat.id,
    layers: resolveBeatStageLayers(doc, i).map((layer) => ({
      id: layer.id,
      kind: layer.kind,
      ...(layer.assembly3d ? { assembly3d: layer.assembly3d } : {}),
      ...(layer.worldPosition ? { worldPositionM: layer.worldPosition } : {}),
      hasSpatialAnchor: Boolean(layer.spatialAnchor),
    })),
    anchorIssues: resolveBeatStageIssues(doc, i),
  }));
  return {
    stageEntities: (doc.stageEntities ?? []).map((e) => ({
      id: e.id,
      ...(e.beatRange ? { beatRange: e.beatRange } : {}),
    })),
    beats,
    spatialIssues: lintSpatialPreflight(doc),
  };
}

export interface ResolvedSpatialAnchor {
  beatId: string;
  layerId: string;
  align: string;
  targetId: string;
  targetPartId?: string;
  socketId?: string;
  /** Post-resolution world position (metres) — null when the anchor could not resolve. */
  resolvedPositionM: [number, number, number] | null;
}

export interface SpatialAnchorReport {
  anchors: ResolvedSpatialAnchor[];
  issues: SpatialPreflightIssue[];
}

/** Every spatialAnchor in the resolved stage, with its resolved position. */
export function resolveSpatialAnchors(doc: MotionDoc): SpatialAnchorReport {
  const anchors: ResolvedSpatialAnchor[] = [];
  const issues: SpatialPreflightIssue[] = [];
  (doc.beats ?? []).forEach((beat, i) => {
    issues.push(...resolveBeatStageIssues(doc, i));
    for (const layer of resolveBeatStageLayers(doc, i)) {
      const anchor = layer.spatialAnchor;
      if (!anchor) continue;
      anchors.push({
        beatId: beat.id,
        layerId: layer.id,
        align: anchor.align,
        targetId: anchor.targetId,
        ...(anchor.targetPartId ? { targetPartId: anchor.targetPartId } : {}),
        ...(anchor.socketId ? { socketId: anchor.socketId } : {}),
        resolvedPositionM: layer.worldPosition ?? null,
      });
    }
  });
  return { anchors, issues };
}
