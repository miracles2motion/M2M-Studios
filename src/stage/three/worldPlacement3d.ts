/**
 * v0.15.0 Phase 0 (§B.1/B.3) — THREE-free world placement glue shared by
 * the Live Stage loop and the export rig loop.
 *
 * Obstacle/floor boxes and rest boxes come from AUTHORED part data (the
 * same extraction the diagnostics linter uses), never from scene queries —
 * so a scrubbed Stage frame, a Storyboard PNG and an MP4 frame all resolve
 * identical placements. Actor paths are simulated once per beat at fixed
 * 60 Hz micro-steps and cached by content hash; per-frame placement is a
 * pure lookup at time `t`.
 */
import type { BeatNode, StageLayer } from '../../types/motionDoc';
import {
  authoredLayerLocalBox,
  authoredLayerObstacles,
  authoredLayerWorldScale,
  simulateActorPath,
  type ObstacleBox,
  type PathSample,
} from './actorCollision3d';
import { resolveGroundSnapY, worldLayerScale, type WorldAabb } from './worldGrounding3d';
import { evaluateWalkKinematics, type ArcLut } from './worldLocomotion3d';
import { splineArcLutFor } from './proceduralForeground3d';

export interface WorldBeatPrep {
  floors: WorldAabb[];
  solids: ObstacleBox[];
  byLayer: Map<string, { scale: number; localBox: WorldAabb | null }>;
}

const prepCache = new WeakMap<BeatNode, WorldBeatPrep>();

export function prepareWorldBeat(beat: BeatNode): WorldBeatPrep {
  const cached = prepCache.get(beat);
  if (cached) return cached;
  const prep = buildWorldBeatPrep(beat);
  prepCache.set(beat, prep);
  return prep;
}

function buildWorldBeatPrep(beat: BeatNode): WorldBeatPrep {
  const floors: WorldAabb[] = [];
  const solids: ObstacleBox[] = [];
  const byLayer = new Map<string, { scale: number; localBox: WorldAabb | null }>();
  for (const layer of beat.layers) {
    const localBox = authoredLayerLocalBox(layer);
    const scale = localBox
      ? layer.worldScaleMeters !== undefined
        ? worldLayerScale(Math.max(1e-6, localBox.max[1] - localBox.min[1]), layer.worldScaleMeters)
        : authoredLayerWorldScale(layer, localBox)
      : 1;
    byLayer.set(layer.id, { scale, localBox });
    for (const ob of authoredLayerObstacles(layer)) {
      if (ob.kind === 'floor') floors.push(ob);
      else solids.push(ob);
    }
  }
  return { floors, solids, byLayer };
}

const lutCacheByLayer = new Map<string, ArcLut>();
function lutFor(layer: StageLayer): ArcLut | null {
  if (!layer.splinePath3dPoints?.length) return null;
  const hit = lutCacheByLayer.get(layer.id);
  if (hit) return hit;
  const lut = splineArcLutFor(layer.splinePath3dPoints);
  lutCacheByLayer.set(layer.id, lut);
  if (lutCacheByLayer.size > 32) {
    const oldest = lutCacheByLayer.keys().next().value;
    if (oldest) lutCacheByLayer.delete(oldest);
  }
  return lut;
}

/** Authored actor centre (world XZ + spline offset) at time t, local pivot offset included. */
export function authoredActorOffsetAt(
  layer: StageLayer,
  scale: number,
  timeSec: number,
): { offsetLocal: [number, number, number]; offsetWorld: [number, number, number] } {
  const lut = lutFor(layer);
  if (!lut) return { offsetLocal: [0, 0, 0], offsetWorld: [0, 0, 0] };
  const kin = evaluateWalkKinematics({
    lut,
    durationSec: Math.max(0.5, layer.splinePath3dDurationSec ?? 4),
    timeSec,
    strideLengthM: layer.walkDriver3d?.strideLengthM ?? 1,
    metersPerUnit: scale,
  });
  const yaw = ((layer.rot3dY ?? 0) * Math.PI) / 180;
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const lx = kin.position.x * scale;
  const lz = kin.position.z * scale;
  return {
    offsetLocal: [kin.position.x, kin.position.y, kin.position.z],
    offsetWorld: [lx * cosY + lz * sinY, kin.position.y * scale, -lx * sinY + lz * cosY],
  };
}

function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

interface CachedActorSim {
  samples: PathSample[];
  resolved: PathSample[];
}

const actorSimCache = new Map<string, CachedActorSim>();
const ACTOR_SIM_CACHE_MAX = 24;

function actorSim(
  layer: StageLayer,
  beat: BeatNode,
  prep: WorldBeatPrep,
  scale: number,
  localBox: WorldAabb | null,
  worldFloorY: number,
): CachedActorSim | null {
  const actor = layer.actorCollision;
  if (!actor || actor.mode === 'off') return null;
  const origin = layer.worldPosition ?? [0, 0, 0];
  const radiusM = actor.radiusM ?? (localBox ? ((localBox.max[0] - localBox.min[0]) / 2) * scale : 0.3);
  const heightM = actor.heightM ?? (localBox ? (localBox.max[1] - localBox.min[1]) * scale : 1.7);
  const key = fnv1a(
    JSON.stringify([
      beat.id, layer.id, layer.splinePath3dPoints ?? null, layer.splinePath3dDurationSec ?? 4,
      origin, scale, layer.rot3dY ?? 0, actor.mode, radiusM, heightM, actor.stepHeightM ?? 0.28,
      layer.groundSnap ?? 'off', layer.groundOffsetM ?? 0, worldFloorY, prep.solids, prep.floors,
    ]),
  );
  const hit = actorSimCache.get(key);
  if (hit) return hit;
  const restMinY = localBox?.min[1] ?? 0;
  const sampleAt = (t: number) => {
    const { offsetWorld, offsetLocal } = authoredActorOffsetAt(layer, scale, t);
    const x = origin[0] + offsetWorld[0];
    const z = origin[2] + offsetWorld[2];
    const snap = resolveGroundSnapY({
      mode: layer.groundSnap ?? 'off',
      floors: prep.floors,
      x,
      z,
      // Pivot-compensated anchor (matches placement below): the pivot
      // rides the spline at offsetLocal[1], so the snap window is relative
      // to the pivot base. stepUp/stepDown keep solver defaults (0.5/1.0 m);
      // actorCollision.stepHeightM governs capsule climb-over instead.
      anchorY: origin[1] + offsetLocal[1] * scale,
      restMinYLocal: restMinY,
      scale,
      worldFloorY,
      groundOffsetM: layer.groundOffsetM ?? 0,
    });
    return { x, z, minY: snap.surfaceY, soleOffsetLocalY: offsetLocal[1] };
  };
  const durationSec = beat.durationSec ?? 4;
  const steps = Math.max(1, Math.round(durationSec * 60));
  const samples: PathSample[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = (durationSec * i) / steps;
    const p = sampleAt(t);
    samples.push({ t, x: p.x, z: p.z, minY: p.minY });
  }
  const { resolved } = simulateActorPath(samples, {
    beatId: beat.id,
    layerId: layer.id,
    mode: actor.mode,
    radiusM,
    heightM,
    stepHeightM: actor.stepHeightM ?? 0.28,
    obstacles: prep.solids,
  });
  const sim: CachedActorSim = { samples, resolved };
  actorSimCache.set(key, sim);
  if (actorSimCache.size > ACTOR_SIM_CACHE_MAX) {
    const oldest = actorSimCache.keys().next().value;
    if (oldest) actorSimCache.delete(oldest);
  }
  return sim;
}

export interface WorldPlacement {
  position: [number, number, number];
  scale: number;
}

/**
 * Resolve the group origin + uniform scale for one layer in a worldMeters
 * beat at time `timeSec`. Returns null when the layer does not participate
 * (non-model3d, or no worldPosition authored) — callers keep legacy
 * stage-normalized placement untouched.
 */
export function resolveActorWorldPlacement(
  layer: StageLayer,
  beat: BeatNode,
  prep: WorldBeatPrep,
  timeSec: number,
): WorldPlacement | null {
  if (beat.coordinateSpace !== 'worldMeters') return null;
  if (layer.kind !== 'model3d' || !layer.worldPosition) return null;
  const info = prep.byLayer.get(layer.id);
  const scale = info?.scale ?? 1;
  const localBox = info?.localBox ?? null;
  const restMinY = localBox?.min[1] ?? 0;
  const origin = layer.worldPosition;
  const worldFloorY = beat.worldFloorY ?? 0;
  const { offsetWorld, offsetLocal } = authoredActorOffsetAt(layer, scale, timeSec);
  const authoredX = origin[0] + offsetWorld[0];
  const authoredZ = origin[2] + offsetWorld[2];

  // Collision-corrected actor centre (pure lookup in the cached simulation).
  let resolvedX = authoredX;
  let resolvedZ = authoredZ;
  const sim = actorSim(layer, beat, prep, scale, localBox, worldFloorY);
  if (sim && sim.resolved.length > 1) {
    const durationSec = Math.max(0.05, beat.durationSec ?? 4);
    const idx = Math.min(sim.resolved.length - 1, Math.max(0, Math.round((timeSec / durationSec) * (sim.resolved.length - 1))));
    resolvedX = sim.resolved[idx].x;
    resolvedZ = sim.resolved[idx].z;
  }

  const snap = resolveGroundSnapY({
    mode: layer.groundSnap ?? 'off',
    floors: prep.floors,
    x: resolvedX,
    z: resolvedZ,
    // The pivot rides the spline at offsetLocal[0]; its anchor base sits at
    // authored Y + that offset, so step windows compare against the right
    // world Y (pivot-compensated group origin uses the same base).
    anchorY: origin[1] + offsetLocal[1] * scale,
    restMinYLocal: restMinY,
    scale,
    worldFloorY,
    groundOffsetM: layer.groundOffsetM ?? 0,
  });
  // Group origin: actor centre minus the pivot's world offset; Y accounts
  // for the pivot's local spline height so soles sit flush on the surface.
  const originY = snap.originY - offsetLocal[1] * scale;
  return {
    position: [resolvedX - offsetWorld[0], originY, resolvedZ - offsetWorld[2]],
    scale,
  };
}
