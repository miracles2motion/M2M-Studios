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
import { evaluateActionSequence } from '../actionSequence';

export interface WorldBeatPrep {
  // ObstacleBox[] (kind/layerId retained) so the sim can lift soleY from tread tops.
  floors: ObstacleBox[];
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
  const floors: ObstacleBox[] = [];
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
  // v0.15.03: key on id AND the authored points. Keying by id alone served
  // one layer's path to every later layer sharing the id (cross-document
  // 'pip' collisions, and stale paths after editing a spline in place).
  const cacheKey = `${layer.id}|${layer.splinePath3dPoints.map((pt) => `${pt.x},${pt.y},${pt.z}`).join(';')}`;
  const hit = lutCacheByLayer.get(cacheKey);
  if (hit) return hit;
  const lut = splineArcLutFor(layer.splinePath3dPoints);
  lutCacheByLayer.set(cacheKey, lut);
  if (lutCacheByLayer.size > 32) {
    const oldest = lutCacheByLayer.keys().next().value;
    if (oldest) lutCacheByLayer.delete(oldest);
  }
  return lut;
}

/**
 * Authored actor centre (world XZ + spline offset) at time t, local pivot
 * offset included.
 *
 * v0.15.03: on `worldMeters` beats `splinePath3dPoints` coordinates are
 * ALREADY world meters (offset by `worldPosition`) — pass `unscaled = true`
 * and they are NEVER multiplied by the layer scale. (Pre-hotfix they were
 * scaled by `s = worldScaleMeters / authoredHeight`, shrinking every walk
 * path to e.g. 43% when a 2.90-unit character declared 1.25 m.) Stride arc
 * length then also measures true world meters. Legacy beats keep the
 * scaled-local behaviour (`unscaled = false`).
 */
export function authoredActorOffsetAt(
  layer: StageLayer,
  scale: number,
  timeSec: number,
  unscaled = false,
): { offsetLocal: [number, number, number]; offsetWorld: [number, number, number] } {
  const lut = lutFor(layer);
  if (!lut) return { offsetLocal: [0, 0, 0], offsetWorld: [0, 0, 0] };
  const unit = unscaled ? 1 : scale;
  const kin = evaluateWalkKinematics({
    lut,
    durationSec: Math.max(0.5, layer.splinePath3dDurationSec ?? 4),
    timeSec,
    strideLengthM: layer.walkDriver3d?.strideLengthM ?? 1,
    metersPerUnit: unit,
  });
  const yaw = ((layer.rot3dY ?? 0) * Math.PI) / 180;
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const lx = kin.position.x * unit;
  const lz = kin.position.z * unit;
  return {
    offsetLocal: [kin.position.x, kin.position.y, kin.position.z],
    offsetWorld: [lx * cosY + lz * sinY, kin.position.y * unit, -lx * sinY + lz * cosY],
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
    // v0.15.03: worldMeters splines are unscaled world meters.
    const { offsetWorld, offsetLocal } = authoredActorOffsetAt(layer, scale, t, beat.coordinateSpace === 'worldMeters');
    const x = origin[0] + offsetWorld[0];
    const z = origin[2] + offsetWorld[2];
    const snap = resolveGroundSnapY({
      mode: layer.groundSnap ?? 'off',
      floors: prep.floors,
      x,
      z,
      // Pivot-compensated anchor (matches placement below): the pivot
      // rides the spline at offsetWorld[1], so the snap window is relative
      // to the pivot base. stepUp/stepDown keep solver defaults (0.5/1.0 m)
      // for the AUTHORED samples; the sim loop itself re-lifts soleY
      // continuously from the previous resolved sole (v0.15.03 stair climb).
      anchorY: origin[1] + offsetWorld[1],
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
    // v0.15.03: floors ride along so the sim can lift soleY tread-by-tread
    // (continuous stair climb) and treat sheer floor faces as blockers.
    obstacles: [...prep.solids, ...prep.floors],
    stepDownM: 1.0,
    groundOffsetM: layer.groundOffsetM ?? 0,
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
  // v0.15.03: worldMeters spline points are unscaled world meters.
  const { offsetWorld } = authoredActorOffsetAt(layer, scale, timeSec, beat.coordinateSpace === 'worldMeters');
  const authoredX = origin[0] + offsetWorld[0];
  const authoredZ = origin[2] + offsetWorld[2];

  // Collision-corrected actor centre (pure lookup in the cached simulation).
  let resolvedX = authoredX;
  let resolvedZ = authoredZ;
  let simSoleY: number | null = null;
  const sim = actorSim(layer, beat, prep, scale, localBox, worldFloorY);
  if (sim && sim.resolved.length > 1) {
    const durationSec = Math.max(0.05, beat.durationSec ?? 4);
    const idx = Math.min(sim.resolved.length - 1, Math.max(0, Math.round((timeSec / durationSec) * (sim.resolved.length - 1))));
    resolvedX = sim.resolved[idx].x;
    resolvedZ = sim.resolved[idx].z;
    simSoleY = sim.resolved[idx].minY;
  }

  // v0.15.03: when the collision sim ran, IT owns soleY — it lifts tread by
  // tread from the previous resolved sole, so a flat authored path climbs a
  // whole staircase (the authored-anchor snap window only reaches +0.5 m
  // and fell back to the floor plane mid-stairs). Snap-only actors (no
  // actorCollision) keep the authored-anchor snap below.
  let originY: number;
  if (simSoleY !== null) {
    originY = simSoleY - restMinY * scale - offsetWorld[1];
  } else {
    const snap = resolveGroundSnapY({
      mode: layer.groundSnap ?? 'off',
      floors: prep.floors,
      x: resolvedX,
      z: resolvedZ,
      // The pivot rides the spline at offsetWorld[1]; its anchor base sits
      // at authored Y + that offset, so step windows compare against the
      // right world Y (pivot-compensated group origin uses the same base).
      anchorY: origin[1] + offsetWorld[1],
      restMinYLocal: restMinY,
      scale,
      worldFloorY,
      groundOffsetM: layer.groundOffsetM ?? 0,
    });
    // Group origin: actor centre minus the pivot's world offset; Y accounts
    // for the pivot's local spline height so soles sit flush on the surface.
    originY = snap.originY - offsetWorld[1];
  }
  // v0.17 PR4: pure actionSequence offsets apply ABOVE the resolved surface
  // height — the parabolic moveTo arc lift (arcHeightM) raises the actor
  // over the groundSnap/actorCollision sole so hops never flatten mid-air,
  // and the horizontal travel lands on the snapped surface at each instant.
  let actX = 0;
  let actY = 0;
  let actZ = 0;
  if (layer.actionSequence?.length) {
    const act = evaluateActionSequence(layer.actionSequence, layer.actionClips ?? [], timeSec, {});
    actX = act.offsetM[0];
    actY = act.arcLiftM;
    actZ = act.offsetM[2];
  }
  return {
    position: [
      resolvedX - offsetWorld[0] + actX,
      originY + actY,
      resolvedZ - offsetWorld[2] + actZ,
    ],
    scale,
  };
}
