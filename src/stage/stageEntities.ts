/**
 * v0.17 PR1 (Pillars 1 + 6) — persistent stage composition compiler.
 *
 * `resolveBeatStageLayers(doc, beatIndex)` deterministically folds, in order:
 *   1. the previous beat's RESOLVED entries when `beat.inheritStage ===
 *      'previous'` (entity entries whose beatRange has expired are dropped),
 *   2. doc-level `stageEntities` whose beatRange covers this beat,
 *   3. this beat's `stageDeltas[]` (clone-on-write; authored layers are
 *      never mutated, so untouched entities keep object identity and the
 *      GPU retention pool reuses their groups across cuts),
 *   4. beat-local `layers[]` (replace-by-id, authored order preserved).
 * Spatial anchors (layer- and part-level) then resolve against canonical
 * authored AABBs in world space; `visible: false` layers are dropped from
 * the RENDERED set. One pure implementation feeds Live Stage (via
 * `resolveDualBeatComposition` + the StageViewport editor path), Storyboard
 * PNG and WebCodecs MP4 (via the same dual-beat resolver) — Stage ≡ Export
 * by construction. Docs without stage features take the identity fast path
 * (the authored `beat.layers` array itself), so legacy rendering is
 * byte-identical.
 *
 * Determinism: pure function of (doc, beatIndex). No clocks, no randomness.
 * Results are memoized per doc object identity (docs are immutable in this
 * codebase — edits produce a new doc object), which keeps per-frame calls
 * O(1) and layer references stable for downstream memoization.
 */
import type {
  BeatNode,
  Group3DPart,
  MotionDoc,
  SpatialAlign,
  SpatialAnchor,
  StageDeltaOp,
  StageEntity,
  StageLayer,
} from '../types/motionDoc';
import {
  authoredLayerLocalBox,
  authoredLayerWorldScale,
  authoredPartLocalBoxes,
  hiddenGroup3dPartIds,
} from './three/actorCollision3d';
import type { WorldAabb } from './three/worldGrounding3d';

export type SpatialPreflightKind = 'near_miss' | 'overlap' | 'anchor_cycle' | 'anchor_missing';

export interface SpatialPreflightIssue {
  beatId: string;
  layerId: string;
  partId?: string;
  kind: SpatialPreflightKind;
  gapMm?: number;
  overlapMm?: number;
  message: string;
}

/** Pairs closer than this (but not touching) are near misses; shallow
 *  intersections up to this depth are kissing overlaps worth flagging. */
export const SPATIAL_PREFLIGHT_THRESHOLD_M = 0.005;

interface StageEntry {
  layer: StageLayer;
  entityId?: string;
}

interface BeatResolution {
  /** Pre-anchor resolved entries (the inheritance carry). */
  entries: StageEntry[];
  /** Post-anchor, visible-filtered rendered layers. */
  layers: StageLayer[];
  /** Beat wrapper `{...beat, layers}` — cached so identity is stable. */
  beat: BeatNode;
  anchorIssues: SpatialPreflightIssue[];
}

const resolutionCache = new WeakMap<MotionDoc, Map<number, BeatResolution>>();

const compositionCache = new WeakMap<MotionDoc, boolean>();

/** True when the doc uses any persistent-stage feature (fast-path gate).
 *  Includes authored spatial anchors (a beat-local anchored layer must
 *  resolve even in a doc with no entities/deltas). Cached per doc object —
 *  docs are immutable in this codebase, same assumption as the resolution
 *  memo above. */
export function docUsesStageComposition(doc: MotionDoc): boolean {
  const hit = compositionCache.get(doc);
  if (hit !== undefined) return hit;
  let result = false;
  if (doc.stageEntities && doc.stageEntities.length > 0) {
    result = true;
  } else {
    for (const beat of doc.beats) {
      if (beat.inheritStage === 'previous' || (beat.stageDeltas && beat.stageDeltas.length > 0)) {
        result = true;
        break;
      }
      for (const layer of beat.layers) {
        if (layer.spatialAnchor || layer.parts3d?.some((p) => p.spatialAnchor)) {
          result = true;
          break;
        }
      }
      if (result) break;
    }
  }
  compositionCache.set(doc, result);
  return result;
}

function beatRangeCovers(entity: StageEntity, beatIndex: number): boolean {
  if (!entity.beatRange) return true;
  return beatIndex >= entity.beatRange[0] && beatIndex <= entity.beatRange[1];
}

// ---------------------------------------------------------------------------
// Stage deltas (applied to the resolved entry map, clone-on-write)
// ---------------------------------------------------------------------------

type SetMaterialOp = Extract<StageDeltaOp, { op: 'setMaterial' }>;

function mergedPbr(
  pbr: Group3DPart['pbr'],
  op: SetMaterialOp,
): Group3DPart['pbr'] {
  if (op.roughness === undefined && op.metalness === undefined) return pbr;
  return {
    ...pbr,
    ...(op.roughness !== undefined ? { roughness: op.roughness } : {}),
    ...(op.metalness !== undefined ? { metalness: op.metalness } : {}),
  };
}

function applyMaterialToPart(part: Group3DPart, op: SetMaterialOp): Group3DPart {
  const next: Group3DPart = { ...part };
  if (op.colorHex !== undefined) next.primitiveColor = op.colorHex;
  if (op.emissiveColorHex !== undefined) next.emissiveColor = op.emissiveColorHex;
  if (op.emissiveIntensity !== undefined) next.emissiveIntensity = op.emissiveIntensity;
  if (op.opacity !== undefined) next.opacity = op.opacity;
  if (op.transmission !== undefined) next.transmission = op.transmission;
  next.pbr = mergedPbr(part.pbr, op);
  return next;
}

function applyMaterialToLayer(layer: StageLayer, op: SetMaterialOp): void {
  if (op.colorHex !== undefined) layer.primitiveColor = op.colorHex;
  if (op.emissiveColorHex !== undefined) layer.emissiveColor = op.emissiveColorHex;
  if (op.emissiveIntensity !== undefined) layer.emissiveIntensity = op.emissiveIntensity;
  if (op.opacity !== undefined) layer.opacity = op.opacity;
  if (op.transmission !== undefined) layer.transmission = op.transmission;
  layer.pbr = mergedPbr(layer.pbr, op);
}

function applyStageDelta(entries: Map<string, StageEntry>, op: StageDeltaOp): void {
  let entry = entries.get(op.targetId);
  if (!entry) {
    for (const candidate of entries.values()) {
      if (candidate.entityId === op.targetId) {
        entry = candidate;
        break;
      }
    }
  }
  if (!entry) return; // Unknown target: deterministic no-op (never throws).

  const mutableLayer = (): StageLayer => {
    const clone: StageLayer = { ...entry!.layer };
    entry = { layer: clone, entityId: entry!.entityId };
    entries.set(clone.id, entry);
    return clone;
  };

  switch (op.op) {
    case 'setVisible': {
      const layer = mutableLayer();
      if (op.partId) {
        if (layer.parts3d) {
          layer.parts3d = layer.parts3d.map((p) => (p.id === op.partId ? { ...p, visible: op.visible } : p));
        }
      } else {
        layer.visible = op.visible;
      }
      return;
    }
    case 'addParts': {
      const layer = mutableLayer();
      const merged = [...(layer.parts3d ?? [])];
      for (const incoming of op.parts) {
        const idx = merged.findIndex((p) => p.id === incoming.id);
        if (idx >= 0) merged[idx] = incoming;
        else merged.push(incoming);
      }
      layer.parts3d = merged;
      return;
    }
    case 'removeParts': {
      const layer = mutableLayer();
      const remove = new Set(op.partIds);
      layer.parts3d = (layer.parts3d ?? []).filter((p) => !remove.has(p.id));
      return;
    }
    case 'setMaterial': {
      const layer = mutableLayer();
      if (op.partId) {
        if (layer.parts3d) {
          layer.parts3d = layer.parts3d.map((p) => (p.id === op.partId ? applyMaterialToPart(p, op) : p));
        }
      } else {
        applyMaterialToLayer(layer, op);
      }
      return;
    }
    case 'setAssetOverride': {
      const layer = mutableLayer();
      layer.assetOverrides = {
        ...(layer.assetOverrides ?? { colorMode: 'auto' as const }),
        ...op.overrides,
      } as StageLayer['assetOverrides'];
      return;
    }
    case 'setCutaway': {
      const layer = mutableLayer();
      layer.cutaway3d = op.cutaway;
      return;
    }
    case 'queueActions': {
      const layer = mutableLayer();
      layer.actionSequence = [...(layer.actionSequence ?? []), ...op.actions];
      return;
    }
    case 'snapTo': {
      const layer = mutableLayer();
      if (op.partId) {
        if (layer.parts3d) {
          layer.parts3d = layer.parts3d.map((p) => (p.id === op.partId ? { ...p, spatialAnchor: op.anchor } : p));
        }
      } else {
        layer.spatialAnchor = op.anchor;
      }
      return;
    }
  }
}

// ---------------------------------------------------------------------------
// Spatial anchoring (Pillar 6)
// ---------------------------------------------------------------------------

function toWorldBox(local: WorldAabb, origin: readonly number[], scale: number, yawRad: number): WorldAabb {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  const cosY = Math.cos(yawRad);
  const sinY = Math.sin(yawRad);
  for (const lx of [local.min[0], local.max[0]])
    for (const ly of [local.min[1], local.max[1]])
      for (const lz of [local.min[2], local.max[2]]) {
        const sx = lx * scale;
        const sz = lz * scale;
        const pt: [number, number, number] = [
          origin[0] + sx * cosY + sz * sinY,
          origin[1] + ly * scale,
          origin[2] - sx * sinY + sz * cosY,
        ];
        for (let i = 0; i < 3; i++) {
          if (pt[i] < min[i]) min[i] = pt[i];
          if (pt[i] > max[i]) max[i] = pt[i];
        }
      }
  return { min, max };
}

function layerWorldBox(layer: StageLayer): WorldAabb | null {
  const local = authoredLayerLocalBox(layer);
  if (!local) return null;
  const scale = authoredLayerWorldScale(layer, local);
  return toWorldBox(local, layer.worldPosition ?? [0, 0, 0], scale, ((layer.rot3dY ?? 0) * Math.PI) / 180);
}

function partWorldBox(layer: StageLayer, partId: string): WorldAabb | null {
  const local = authoredPartLocalBoxes(layer).get(partId);
  if (!local) return null;
  const scale = authoredLayerWorldScale(layer, authoredLayerLocalBox(layer) ?? local);
  return toWorldBox(local, layer.worldPosition ?? [0, 0, 0], scale, ((layer.rot3dY ?? 0) * Math.PI) / 180);
}

function boxCenter(box: WorldAabb): [number, number, number] {
  return [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2];
}

/** World-space translation that places `moving` per the alignment against
 *  `target`, plus the authored offset. Pure AABB math, millimetre-stable. */
function alignDeltaWorld(
  align: SpatialAlign,
  moving: WorldAabb,
  target: WorldAabb,
  offsetM: readonly number[],
): [number, number, number] {
  const mc = boxCenter(moving);
  const tc = boxCenter(target);
  let dx = tc[0] - mc[0];
  let dy = tc[1] - mc[1];
  let dz = tc[2] - mc[2];
  switch (align) {
    case 'onTopOf':
    case 'perchOn':
      dy = target.max[1] - moving.min[1];
      if (align === 'perchOn') {
        dx = 0;
        dz = 0;
      }
      break;
    case 'under':
      dy = target.min[1] - moving.max[1];
      break;
    case 'insideCenter':
      break;
    case 'flushFront':
      dz = target.max[2] - moving.max[2];
      break;
    case 'flushBack':
      dz = target.min[2] - moving.min[2];
      break;
    case 'flushLeft':
      dx = target.min[0] - moving.max[0];
      break;
    case 'flushRight':
      dx = target.max[0] - moving.min[0];
      break;
  }
  return [dx + (offsetM[0] ?? 0), dy + (offsetM[1] ?? 0), dz + (offsetM[2] ?? 0)];
}

/** Inverse of the layer world transform (yaw about Y + uniform scale),
 *  for converting a world delta into a part-local position delta. */
function worldDeltaToLayerLocal(layer: StageLayer, delta: readonly number[], localBox: WorldAabb | null): [number, number, number] {
  const scale = localBox ? authoredLayerWorldScale(layer, localBox) : 1;
  const yaw = ((layer.rot3dY ?? 0) * Math.PI) / 180;
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const safeScale = scale > 1e-9 ? scale : 1;
  return [
    (delta[0] * cosY - delta[2] * sinY) / safeScale,
    (delta[1] ?? 0) / safeScale,
    (delta[0] * sinY + delta[2] * cosY) / safeScale,
  ];
}

interface AnchorNode {
  key: string;
  layerId: string;
  partId?: string;
  anchor: SpatialAnchor;
}

function nodeLabel(node: AnchorNode): string {
  return node.partId ? `${node.layerId}/${node.partId}` : node.layerId;
}

/**
 * Resolve every spatial anchor in the visible resolved set. Returns the
 * rendered layers (anchored layers cloned with adjusted positions; authored
 * entries never mutated) plus structured anchor diagnostics. Cycles and
 * missing targets leave authored positions untouched — never hangs, never
 * throws.
 */
function applySpatialAnchors(
  beat: BeatNode,
  entries: StageEntry[],
): { layers: StageLayer[]; issues: SpatialPreflightIssue[] } {
  const visibleEntries = entries.filter((e) => e.layer.visible !== false);
  const working = new Map<string, StageLayer>();
  for (const e of visibleEntries) working.set(e.layer.id, e.layer);

  const issues: SpatialPreflightIssue[] = [];
  const nodes: AnchorNode[] = [];
  const nodeByKey = new Map<string, AnchorNode>();
  const addNode = (node: AnchorNode) => {
    nodes.push(node);
    nodeByKey.set(node.key, node);
  };
  for (const entry of visibleEntries) {
    const layer = entry.layer;
    if (layer.spatialAnchor) {
      addNode({ key: `L:${layer.id}`, layerId: layer.id, anchor: layer.spatialAnchor });
    }
    if (layer.parts3d && layer.parts3d.length > 0) {
      const hidden = hiddenGroup3dPartIds(layer.parts3d);
      for (const part of layer.parts3d) {
        if (part.spatialAnchor && !hidden.has(part.id)) {
          addNode({ key: `P:${layer.id}/${part.id}`, layerId: layer.id, partId: part.id, anchor: part.spatialAnchor });
        }
      }
    }
  }
  if (nodes.length === 0) {
    return { layers: visibleEntries.map((e) => e.layer), issues };
  }

  const clonedLayer = (layerId: string): StageLayer | null => {
    const current = working.get(layerId);
    if (!current) return null;
    // Clone-on-write: only spend a clone when a node on this layer adjusts.
    return current;
  };
  const ensureLayerClone = (layerId: string): StageLayer | null => {
    const current = working.get(layerId);
    if (!current) return null;
    const entry = visibleEntries.find((e) => e.layer.id === layerId);
    if (entry && entry.layer === current) {
      const clone: StageLayer = { ...current };
      working.set(layerId, clone);
      return clone;
    }
    return current;
  };

  const targetNodeKey = (anchor: SpatialAnchor): string | null => {
    const targetLayer = working.get(anchor.targetId);
    if (!targetLayer) return null;
    const partId =
      anchor.targetPartId ??
      (anchor.socketId && targetLayer.parts3d?.some((p) => p.id === anchor.socketId) ? anchor.socketId : undefined);
    if (partId) return `P:${anchor.targetId}/${partId}`;
    return `L:${anchor.targetId}`;
  };

  const resolveTargetBox = (anchor: SpatialAnchor): WorldAabb | null => {
    const targetLayer = working.get(anchor.targetId);
    if (!targetLayer) return null;
    if (anchor.targetPartId) return partWorldBox(targetLayer, anchor.targetPartId);
    if (anchor.socketId && targetLayer.parts3d?.some((p) => p.id === anchor.socketId)) {
      return partWorldBox(targetLayer, anchor.socketId);
    }
    return layerWorldBox(targetLayer);
  };

  const state = new Map<string, 'visiting' | 'done' | 'failed'>();
  const stack: AnchorNode[] = [];
  const reportedCycles = new Set<string>();

  const resolveNode = (node: AnchorNode): boolean => {
    const nodeState = state.get(node.key);
    if (nodeState === 'done') return true;
    if (nodeState === 'failed') return false;
    if (nodeState === 'visiting') {
      const cycleNodes = stack.slice(stack.findIndex((n) => n.key === node.key));
      const signature = cycleNodes.map((n) => n.key).sort().join('|');
      if (!reportedCycles.has(signature)) {
        reportedCycles.add(signature);
        const path = [...cycleNodes.map(nodeLabel), nodeLabel(node)].join(' -> ');
        issues.push({
          beatId: beat.id,
          layerId: node.layerId,
          ...(node.partId ? { partId: node.partId } : {}),
          kind: 'anchor_cycle',
          message: `spatial anchor cycle detected (${path}); positions left as authored`,
        });
      }
      for (const n of cycleNodes) state.set(n.key, 'failed');
      return false;
    }

    state.set(node.key, 'visiting');
    stack.push(node);
    const anchor = node.anchor;

    const depKey = targetNodeKey(anchor);
    const depNode = depKey ? nodeByKey.get(depKey) : undefined;
    if (depNode && depNode.key !== node.key) {
      const depOk = resolveNode(depNode);
      if (!depOk) {
        stack.pop();
        if (state.get(node.key) === 'visiting') state.set(node.key, 'failed');
        return false;
      }
    }

    const movingLayer = working.get(node.layerId);
    const targetLayer = working.get(anchor.targetId);
    const movingBox = movingLayer
      ? node.partId
        ? partWorldBox(movingLayer, node.partId)
        : layerWorldBox(movingLayer)
      : null;
    const targetBox = targetLayer ? resolveTargetBox(anchor) : null;

    if (!movingLayer || !targetLayer || !movingBox || !targetBox) {
      issues.push({
        beatId: beat.id,
        layerId: node.layerId,
        ...(node.partId ? { partId: node.partId } : {}),
        kind: 'anchor_missing',
        message: !targetLayer
          ? `spatial anchor target '${anchor.targetId}' not found in beat '${beat.id}'; position left as authored`
          : `spatial anchor on '${nodeLabel(node)}' has no measurable 3D bounds (target '${anchor.targetId}'); position left as authored`,
      });
      stack.pop();
      state.set(node.key, 'failed');
      return false;
    }

    const delta = alignDeltaWorld(anchor.align ?? 'onTopOf', movingBox, targetBox, anchor.offsetM ?? [0, 0, 0]);
    if (delta[0] !== 0 || delta[1] !== 0 || delta[2] !== 0) {
      if (node.partId) {
        const layerClone = ensureLayerClone(node.layerId);
        if (layerClone && layerClone.parts3d) {
          const localBox = authoredLayerLocalBox(layerClone);
          const localDelta = worldDeltaToLayerLocal(layerClone, delta, localBox);
          layerClone.parts3d = layerClone.parts3d.map((p) => {
            if (p.id !== node.partId) return p;
            const pos = p.position ?? [0, 0, 0];
            return {
              ...p,
              position: [
                pos[0] + localDelta[0],
                pos[1] + localDelta[1],
                pos[2] + localDelta[2],
              ] as [number, number, number],
            };
          });
        }
      } else {
        const layerClone = ensureLayerClone(node.layerId);
        if (layerClone) {
          const origin = layerClone.worldPosition ?? [0, 0, 0];
          layerClone.worldPosition = [
            origin[0] + delta[0],
            origin[1] + delta[1],
            origin[2] + delta[2],
          ] as [number, number, number];
        }
      }
    }

    stack.pop();
    state.set(node.key, 'done');
    return true;
  };

  for (const node of nodes) resolveNode(node);

  const layers = visibleEntries.map((e) => working.get(e.layer.id) ?? e.layer);
  // `clonedLayer` retained for clone-on-write clarity in future resolvers.
  void clonedLayer;
  return { layers, issues };
}

// ---------------------------------------------------------------------------
// Beat resolution fold
// ---------------------------------------------------------------------------

function computeBeatResolution(
  doc: MotionDoc,
  beatIndex: number,
  prevEntries: StageEntry[] | null,
  entityById: Map<string, StageEntity>,
): BeatResolution {
  const beat = doc.beats[beatIndex];
  const entries = new Map<string, StageEntry>();

  if (beat.inheritStage === 'previous' && beatIndex > 0 && prevEntries) {
    for (const prev of prevEntries) {
      if (prev.entityId) {
        const entity = entityById.get(prev.entityId);
        if (!entity || !beatRangeCovers(entity, beatIndex)) continue;
      }
      entries.set(prev.layer.id, prev);
    }
  }

  for (const entity of doc.stageEntities ?? []) {
    if (!beatRangeCovers(entity, beatIndex)) continue;
    if (!entries.has(entity.layer.id)) {
      entries.set(entity.layer.id, { layer: entity.layer, entityId: entity.id });
    }
  }

  for (const op of beat.stageDeltas ?? []) applyStageDelta(entries, op);

  for (const layer of beat.layers) {
    const existing = entries.get(layer.id);
    entries.set(layer.id, { layer, entityId: existing?.entityId });
  }

  const entryList = [...entries.values()];
  const { layers: anchoredLayers, issues } = applySpatialAnchors(beat, entryList);

  // Identity fast path: nothing cloned, filtered, or reordered vs authored.
  let layers = anchoredLayers;
  if (
    anchoredLayers.length === beat.layers.length &&
    anchoredLayers.every((layer, idx) => layer === beat.layers[idx])
  ) {
    layers = beat.layers;
  }

  return {
    entries: entryList,
    layers,
    beat: layers === beat.layers ? beat : { ...beat, layers },
    anchorIssues: issues,
  };
}

function resolveBeatResolution(doc: MotionDoc, beatIndex: number): BeatResolution | null {
  if (beatIndex < 0 || beatIndex >= doc.beats.length) return null;
  let perDoc = resolutionCache.get(doc);
  if (!perDoc) {
    perDoc = new Map();
    resolutionCache.set(doc, perDoc);
  }
  const cached = perDoc.get(beatIndex);
  if (cached) return cached;

  const entityById = new Map<string, StageEntity>();
  for (const entity of doc.stageEntities ?? []) entityById.set(entity.id, entity);

  let prevEntries: StageEntry[] | null = null;
  let startIndex = -1;
  for (let k = beatIndex - 1; k >= 0; k--) {
    const found = perDoc.get(k);
    if (found) {
      prevEntries = found.entries;
      startIndex = k;
      break;
    }
  }
  let resolution: BeatResolution | null = null;
  for (let i = startIndex + 1; i <= beatIndex; i++) {
    resolution = computeBeatResolution(doc, i, prevEntries, entityById);
    perDoc.set(i, resolution);
    prevEntries = resolution.entries;
  }
  return resolution;
}

/**
 * The resolved, rendered layer list for a beat (anchors applied, invisible
 * layers dropped). Identity-equal to `beat.layers` when the doc uses no
 * stage features at that beat. Pure + memoized per doc object.
 */
export function resolveBeatStageLayers(doc: MotionDoc, beatIndex: number): StageLayer[] {
  const beat = doc.beats[beatIndex];
  if (!beat) return [];
  if (!docUsesStageComposition(doc)) return beat.layers;
  const resolution = resolveBeatResolution(doc, beatIndex);
  return resolution ? resolution.layers : beat.layers;
}

/** Anchor diagnostics for one beat (empty for docs without anchors). */
export function resolveBeatStageIssues(doc: MotionDoc, beatIndex: number): SpatialPreflightIssue[] {
  if (!docUsesStageComposition(doc)) return [];
  const resolution = resolveBeatResolution(doc, beatIndex);
  return resolution ? resolution.anchorIssues : [];
}

/**
 * `{...beat, layers: resolved}` for render hosts. Returns the authored beat
 * object itself when the doc uses no stage composition (zero allocation,
 * zero behavior change for legacy docs) and a cached wrapper otherwise.
 */
export function withResolvedBeatLayers(doc: MotionDoc, beat: BeatNode, beatIndex: number): BeatNode {
  if (!docUsesStageComposition(doc)) return beat;
  const resolution = resolveBeatResolution(doc, beatIndex);
  if (!resolution) return beat;
  if (resolution.layers === beat.layers) return beat;
  // The cached wrapper is built from doc.beats[beatIndex]; hand it back when
  // the caller passed that authored beat (stable identity for memo deps).
  // A foreign beat object at the same index gets a fresh wrap (defensive).
  if (doc.beats[beatIndex] === beat) return resolution.beat;
  return { ...beat, layers: resolution.layers };
}

// ---------------------------------------------------------------------------
// Spatial pre-flight linter (Pillar 6)
// ---------------------------------------------------------------------------

function pairMetric(
  a: WorldAabb,
  b: WorldAabb,
): { kind: 'near_miss' | 'overlap'; mm: number } | null {
  const gaps: number[] = [];
  const overlaps: number[] = [];
  for (let i = 0; i < 3; i++) {
    gaps.push(Math.max(0, a.min[i] - b.max[i], b.min[i] - a.max[i]));
    overlaps.push(Math.min(a.max[i], b.max[i]) - Math.max(a.min[i], b.min[i]));
  }
  if (overlaps.every((o) => o > 0)) {
    const depth = Math.min(...overlaps);
    return depth <= SPATIAL_PREFLIGHT_THRESHOLD_M ? { kind: 'overlap', mm: depth * 1000 } : null;
  }
  const dist = Math.sqrt(gaps[0] * gaps[0] + gaps[1] * gaps[1] + gaps[2] * gaps[2]);
  if (dist > 0 && dist <= SPATIAL_PREFLIGHT_THRESHOLD_M) {
    return { kind: 'near_miss', mm: dist * 1000 };
  }
  return null;
}

function roundMm(mm: number): number {
  return Math.round(mm * 10) / 10;
}

/**
 * Pre-flight spatial lint over every beat's RESOLVED stage: near-miss and
 * shallow-overlap AABB pairs (layers in world space, parts in layer-local
 * space) plus anchor graph diagnostics. Anchored pairs are exempt (their
 * contact is intentional). Diagnostics-time only — never per frame.
 */
export function lintSpatialPreflight(doc: MotionDoc): SpatialPreflightIssue[] {
  const issues: SpatialPreflightIssue[] = [];
  const usesStage = docUsesStageComposition(doc);

  for (let beatIndex = 0; beatIndex < doc.beats.length; beatIndex++) {
    const beat = doc.beats[beatIndex];
    const layers = usesStage ? resolveBeatStageLayers(doc, beatIndex) : beat.layers;
    if (usesStage) issues.push(...resolveBeatStageIssues(doc, beatIndex));

    // Layer pairs (world AABBs).
    const layerBoxes: Array<{ layer: StageLayer; box: WorldAabb }> = [];
    const anchoredLayerPairs = new Set<string>();
    for (const layer of layers) {
      const box = layerWorldBox(layer);
      if (box) layerBoxes.push({ layer, box });
      if (layer.spatialAnchor) {
        const key = [layer.id, layer.spatialAnchor.targetId].sort().join('|');
        anchoredLayerPairs.add(key);
      }
    }
    for (let i = 0; i < layerBoxes.length; i++) {
      for (let j = i + 1; j < layerBoxes.length; j++) {
        const a = layerBoxes[i];
        const b = layerBoxes[j];
        const pairKey = [a.layer.id, b.layer.id].sort().join('|');
        if (anchoredLayerPairs.has(pairKey)) continue;
        const metric = pairMetric(a.box, b.box);
        if (!metric) continue;
        const mm = roundMm(metric.mm);
        issues.push({
          beatId: beat.id,
          layerId: b.layer.id,
          kind: metric.kind,
          ...(metric.kind === 'near_miss' ? { gapMm: mm } : { overlapMm: mm }),
          message:
            metric.kind === 'near_miss'
              ? `near miss: layers '${a.layer.id}' and '${b.layer.id}' are ${mm} mm apart`
              : `overlap: layers '${a.layer.id}' and '${b.layer.id}' intersect by ${mm} mm`,
        });
      }
    }

    // Part pairs within a layer (layer-local AABBs).
    for (const layer of layers) {
      if (!layer.parts3d || layer.parts3d.length < 2) continue;
      const partBoxes = authoredPartLocalBoxes(layer);
      if (partBoxes.size < 2) continue;
      const anchoredPartPairs = new Set<string>();
      for (const part of layer.parts3d) {
        if (part.spatialAnchor && part.spatialAnchor.targetId === layer.id && part.spatialAnchor.targetPartId) {
          anchoredPartPairs.add([part.id, part.spatialAnchor.targetPartId].sort().join('|'));
        }
      }
      const entries = [...partBoxes.entries()];
      for (let i = 0; i < entries.length; i++) {
        for (let j = i + 1; j < entries.length; j++) {
          const [idA, boxA] = entries[i];
          const [idB, boxB] = entries[j];
          if (anchoredPartPairs.has([idA, idB].sort().join('|'))) continue;
          const metric = pairMetric(boxA, boxB);
          if (!metric) continue;
          const mm = roundMm(metric.mm);
          issues.push({
            beatId: beat.id,
            layerId: layer.id,
            partId: idB,
            kind: metric.kind,
            ...(metric.kind === 'near_miss' ? { gapMm: mm } : { overlapMm: mm }),
            message:
              metric.kind === 'near_miss'
                ? `near miss: parts '${idA}' and '${idB}' of layer '${layer.id}' are ${mm} mm apart`
                : `overlap: parts '${idA}' and '${idB}' of layer '${layer.id}' intersect by ${mm} mm`,
          });
        }
      }
    }
  }
  return issues;
}
