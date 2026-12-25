/**
 * Macro 3D stop/target resolution (v0.13.5) — shared by Stage and MP4 export.
 *
 * Two resolution modes:
 *  - Scene mode (3D renderers): target refs resolve through the renderer's
 *    layer cache, giving LIVE world positions (part keyframes, explode and
 *    spin are already applied by the updater pass).
 *  - Data mode (2D-plane DOF consumers without a scene): refs resolve from
 *    authored layer data through the same frustum mapping `resolveCameraTarget`
 *    uses, plus the part's rest offset (documented approximation — good enough
 *    to drive the blur split, deterministic across renders).
 */
import * as THREE from 'three';
import type { BeatNode, CameraStop, CameraTargetRef, MotionDoc } from '../../types/motionDoc';
import {
  cameraWantsMacroFrustum,
  focusDistanceFromWorldDistance,
  sampleCameraStops,
  withStopDefaults,
  type ResolvedCameraStop,
  type SampledStopPose,
} from '../macroCamera3d';
import { evaluateFocusDistance } from '../cameraEvaluator';
import { ORBIT_RADIUS, resolveCameraPose } from './sceneRig3d';
import { compileInkCameraPreset } from '../inkCameraPresets';

type Vec3 = [number, number, number];

/** World position of a target ref from a renderer layer cache (LIVE: post-updater). */
export function resolveCameraRefWorld(
  layerCache: ReadonlyMap<string, { group: THREE.Object3D }>,
  ref: CameraTargetRef,
): Vec3 | null {
  const entry = layerCache.get(ref.layerId);
  if (!entry) return null;
  let obj: THREE.Object3D = entry.group;
  if (ref.partId) {
    const wanted = `group3d-part-${ref.partId}`;
    let found: THREE.Object3D | undefined;
    entry.group.traverse((child) => {
      if (!found && (child.name === wanted || child.name.startsWith(`${wanted}-`))) found = child;
    });
    // CustomGlb / raw scene nodes: partId carries the exact GLB nodeName
    // (proposal 5.2 — every named node is a valid camera target).
    if (!found) found = entry.group.getObjectByName(ref.partId);
    if (!found) return null;
    obj = found;
  }
  obj.updateWorldMatrix(true, false);
  // `offset` is authored in the target's local frame: world point = matrix * offset
  // (rotation + scale + translation), or the object origin when offset is absent.
  const world = ref.offset
    ? new THREE.Vector3(ref.offset[0], ref.offset[1], ref.offset[2]).applyMatrix4(obj.matrixWorld)
    : new THREE.Vector3().setFromMatrixPosition(obj.matrixWorld);
  return [world.x, world.y, world.z];
}

function transformStopAuthored(stop: CameraStop, matrix: THREE.Matrix4): ResolvedCameraStop {
  const pos = new THREE.Vector3(stop.position.x, stop.position.y, stop.position.z).applyMatrix4(matrix);
  const next: ResolvedCameraStop = {
    ...stop,
    position: { x: pos.x, y: pos.y, z: pos.z },
  };
  if (stop.lookAt && !stop.lookAtTarget) {
    const look = new THREE.Vector3(stop.lookAt.x, stop.lookAt.y, stop.lookAt.z).applyMatrix4(matrix);
    next.lookAt = { x: look.x, y: look.y, z: look.z };
  }
  return next;
}

export interface ResolveStopsInput {
  doc: MotionDoc;
  beat: BeatNode;
  /** Film progress 0..1 (camera3dPath stops). */
  filmProgress: number;
  /** Beat-local progress 0..1 (beat.camera.splineStops). */
  localProgress: number;
  /** Scene cache for LIVE ref resolution; omit for authored/data-only mode. */
  layerCache?: ReadonlyMap<string, { group: THREE.Object3D }>;
  /** Layer world matrix for `cameraSpace: localToLayer` (authored coords only). */
  spaceMatrix?: THREE.Matrix4 | null;
}

/**
 * The beat's ACTIVE stop list: authored `beat.camera.splineStops` always win;
 * when they are absent a `beat.camera.movePreset` is compiled into the same
 * `CameraStop[]` shape (Ink-Story-Shorts) so it flows through the one unified
 * `sampleCameraStops` pipeline. Returns undefined when neither exists, which
 * keeps the caller on the legacy orbit/spline pose — so adding `movePreset`
 * cannot change a single pre-existing render.
 *
 * Pure and cache-free on purpose: the 3D scene path and the data-only DOF
 * path must agree on the exact same positions, so the preset frames the stage
 * origin rather than resolving a live target ref here.
 */
export function resolveBeatCameraStops(beat: BeatNode): readonly CameraStop[] | undefined {
  const authored = beat.camera?.splineStops;
  if (authored && authored.length >= 2) return authored;
  const preset = beat.camera?.movePreset;
  if (!preset) return undefined;
  const compiled = compileInkCameraPreset(preset, {
    durationSec: beat.durationSec,
    focalMm: beat.camera?.focalLengthMm,
  });
  return compiled.length >= 2 ? compiled : undefined;
}

/**
 * Resolves the ACTIVE stop list to world space, applying precedence:
 * doc.camera3dPath.stops (film time) > beat.camera.splineStops (beat time).
 * Returns null when neither list has ≥ 2 stops, so callers keep the legacy path.
 */
export function resolveCameraStopList(input: ResolveStopsInput): { stops: ResolvedCameraStop[]; progress: number } | null {
  const { doc, beat } = input;
  const defaults = {
    focalMm: beat.camera?.focalLengthMm ?? 35,
    rollDeg: 0,
    aperture: beat.camera?.aperture ?? 8,
    dof: beat.camera?.dof ?? 0.2,
    focusDistance: beat.camera?.focusDistance ?? 0.5,
  };
  const filmStops = doc.camera3dPath?.stops;
  const beatStops = resolveBeatCameraStops(beat);
  const useFilm = Boolean(filmStops && filmStops.length >= 2);
  const source = useFilm ? filmStops! : beatStops && beatStops.length >= 2 ? beatStops : null;
  if (!source) return null;

  // The caller passes the space matrix matching the ACTIVE source (film vs beat).
  const spaceMatrix = input.spaceMatrix ?? null;
  const resolved: ResolvedCameraStop[] = source.map((stop) => {
    const withSpace = spaceMatrix ? transformStopAuthored(stop, spaceMatrix) : stop;
    const out: ResolvedCameraStop = { ...withSpace };
    if (out.lookAtTarget && input.layerCache) {
      const world = resolveCameraRefWorld(input.layerCache, out.lookAtTarget);
      if (world) out.lookAtWorld = world;
    }
    if (out.focusTarget && input.layerCache) {
      const world = resolveCameraRefWorld(input.layerCache, out.focusTarget);
      if (world) out.focusWorld = world;
    }
    return out;
  });
  return {
    stops: withStopDefaults(resolved, defaults),
    progress: useFilm ? input.filmProgress : input.localProgress,
  };
}

/**
 * World matrix for `cameraSpace: 'localToLayer'` from the layer cache, with the
 * rotation optionally stripped (`spaceInheritRotation: false` keeps position +
 * scale only). Null when the space is world or the layer is missing.
 */
export function resolveCameraSpaceMatrix(
  layerCache: ReadonlyMap<string, { group: THREE.Object3D }>,
  camera: { cameraSpace?: 'world' | 'localToLayer'; spaceLayerId?: string; spaceInheritRotation?: boolean } | undefined,
): THREE.Matrix4 | null {
  if (!camera || camera.cameraSpace !== 'localToLayer' || !camera.spaceLayerId) return null;
  const entry = layerCache.get(camera.spaceLayerId);
  if (!entry) return null;
  entry.group.updateWorldMatrix(true, false);
  const matrix = entry.group.matrixWorld.clone();
  if (camera.spaceInheritRotation === false) {
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    matrix.decompose(pos, quat, scl);
    matrix.compose(pos, new THREE.Quaternion(), scl);
  }
  return matrix;
}

/** Sampled stop pose without scene refs (2D-plane DOF path). */
export function sampleStopsForFocus(
  beat: BeatNode,
  localSec: number,
  durationSec: number,
): SampledStopPose | null {
  const beatStops = resolveBeatCameraStops(beat);
  if (!beatStops) return null;
  const defaults = {
    focalMm: beat.camera.focalLengthMm,
    rollDeg: 0,
    aperture: beat.camera.aperture,
    dof: beat.camera.dof,
    focusDistance: beat.camera.focusDistance,
  };
  const progress = durationSec > 0 ? Math.min(1, Math.max(0, localSec / durationSec)) : 0;
  return sampleCameraStops(withStopDefaults(beatStops, defaults), progress);
}

/** Data-only rest/live world point for a target ref (2D-plane DOF path, no scene graph). */
export function resolveRefWorldData(
  beat: BeatNode,
  ref: CameraTargetRef,
  frustumHalfW: number,
  frustumHalfH: number,
): Vec3 | null {
  const layer = beat.layers.find((l) => l.id === ref.layerId);
  if (!layer) return null;
  const toWorld = (x: number, y: number, z: number): Vec3 => [
    ((x - 50) / 50) * frustumHalfW * 0.72,
    ((50 - y) / 50) * frustumHalfH * 0.72,
    z / 100,
  ];
  const base = toWorld(layer.x, layer.y, layer.z ?? 0);
  if (!ref.partId) return applyRefOffset(base, ref, 1);
  const part = layer.parts3d?.find((p) => p.id === ref.partId);
  if (!part) return applyRefOffset(base, ref, 1);
  // Rest-pose part offset scaled by the documented assembly unit (fitSize/2).
  const local = part.position ?? [0, 0, 0];
  const withPart: Vec3 = [base[0] + local[0] * 0.8, base[1] + local[1] * 0.8, base[2] + local[2] * 0.8];
  return applyRefOffset(withPart, ref, 0.8);
}

function applyRefOffset(base: Vec3, ref: CameraTargetRef, scale: number): Vec3 {
  if (!ref.offset) return base;
  return [base[0] + ref.offset[0] * scale, base[1] + ref.offset[1] * scale, base[2] + ref.offset[2] * scale];
}

/** Data-only camera world position (orbit / beat spline / stops positions) for the DOF distance. */
export function resolveCameraWorldData(
  beat: BeatNode,
  localProgress: number,
): Vec3 {
  const dataStops = resolveBeatCameraStops(beat);
  const pose = resolveCameraPose({
    camPitchDeg: beat.camera?.pitchX ?? 0,
    camYawDeg: beat.camera?.yawY ?? 0,
    camRollDeg: beat.camera?.rollZ ?? 0,
    splinePoints: beat.camera?.splinePoints,
    localProgress,
    stops: dataStops
      ? withStopDefaults(dataStops, {
          focalMm: beat.camera.focalLengthMm,
          rollDeg: 0,
          aperture: beat.camera.aperture,
          dof: beat.camera.dof,
          focusDistance: beat.camera.focusDistance,
        })
      : undefined,
    stopProgress: localProgress,
  });
  return pose.position;
}

export interface DynamicFocus {
  focusDistance: number;
  aperture: number;
  dof: number;
}

/**
 * Dynamic bokeh input for `cameraFocusBlur`: follows beat.camera.focusTarget
 * live (data-resolved world distance), else the sampled stops' focus/aperture/
 * dof, else the legacy rack-focus evaluator. Deterministic — no scene state.
 */
export function evaluateDynamicFocus(
  beat: BeatNode,
  localSec: number,
  ctx: { fovDeg: number; aspect: number; localProgress: number },
): DynamicFocus {
  const camera = beat.camera;
  const stopPose = sampleStopsForFocus(beat, localSec, beat.durationSec);
  const aperture = stopPose?.aperture ?? camera?.aperture ?? 8;
  const dof = stopPose?.dof ?? camera?.dof ?? 0.2;
  if (camera?.focusTarget) {
    const frustumHalfH = Math.tan((ctx.fovDeg * Math.PI) / 360) * ORBIT_RADIUS;
    const frustumHalfW = frustumHalfH * ctx.aspect;
    const target = resolveRefWorldData(beat, camera.focusTarget, frustumHalfW, frustumHalfH);
    const cam = resolveCameraWorldData(beat, ctx.localProgress);
    if (target) {
      const d = Math.hypot(target[0] - cam[0], target[1] - cam[1], target[2] - cam[2]);
      return { focusDistance: focusDistanceFromWorldDistance(d), aperture, dof };
    }
  }
  const focusDistance = stopPose?.focusDistance ?? evaluateFocusDistance(beat, localSec);
  return { focusDistance, aperture, dof };
}

/** True when the active camera needs the macro frustum (shared helper re-export). */
export { cameraWantsMacroFrustum };
