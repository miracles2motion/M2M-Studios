import * as THREE from 'three';
import type { BeatNode, LightingRig, MotionDoc } from '../../types/motionDoc';
import { sampleCameraStops, type ResolvedCameraStop, type SampledStopPose } from '../macroCamera3d';

/**
 * Shared 3D scene rig for Stage and MP4 export (alien-3D roadmap Phases 2 and 5).
 *
 * Both renderers call these pure functions, so the lights and camera pose cannot drift apart.
 * The two original rigs keep their exact previous numbers, so existing projects render unchanged.
 */

export const ORBIT_RADIUS = 8.5;
export const SPLINE_POINT_LIMIT = 8;

/**
 * Computes aspect-ratio-invariant 3D object base scale shared by Stage and Export.
 * Calibrated so `aspect >= 1` (e.g. 16:9, 1:1) matches historical framing while
 * portrait viewports (`aspect < 1`, e.g. 9:16) scale proportionally to `aspect`
 * so wide 3D assemblies fit inside `frustumHalfW` without horizontal clipping.
 */
export function computeStage3dBaseScale(
  widthPct: number,
  layerScale: number,
  aspect: number,
  /**
   * v0.12.12 Part 2.5: rig anchors pass `portraitFit: true` — the landscape
   * aspect guard that keeps WIDE assemblies from clipping on portrait frames
   * must not shrink tall rigged actors on 9:16 (they filled only ~56% of the
   * authored widthPct there). Rigs keep their calibrated size on every aspect.
   */
  opts?: { portraitFit?: boolean }
): number {
  const clampedLayerScale = Math.min(1.65, Math.max(0.35, Number.isFinite(layerScale) ? layerScale : 1));
  const safeAspect = Number.isFinite(aspect) && aspect > 0.1 ? aspect : 16 / 9;
  const aspectFit = opts?.portraitFit ? 1 : Math.min(1, safeAspect);
  return Math.min(1.38, (widthPct / 62) * clampedLayerScale * 0.86 * aspectFit);
}

export interface LightingRigParams {
  fillIntensity: number;
  keyIntensity: number;
  keyPosition: [number, number, number];
  rimIntensity: number;
  /** Rim tint: the accent2 palette colour (existing rigs) or the accent colour (neon edge). */
  rimTint: 'accent2' | 'accent';
  /** v0.15.0 (B.5): warm fill tint so low-roughness dielectrics never pick
   * up a flat grey cast from a pure-white hemisphere fill. */
  fillTint?: string;
}

export const LIGHTING_RIG_PARAMS: Record<LightingRig, LightingRigParams> = {
  softboxCyclorama: { fillIntensity: 1.04, keyIntensity: 2.05, keyPosition: [1.8, 6.0, 5.6], rimIntensity: 1.15, rimTint: 'accent2', fillTint: '#FFE9D2' },
  macroKeyLight: { fillIntensity: 0.38, keyIntensity: 2.85, keyPosition: [1.6, 6.4, 5.2], rimIntensity: 1.55, rimTint: 'accent2' },
  // Strong accent edge light for dark stages: a hard rim with a low fill.
  neonEdge: { fillIntensity: 0.3, keyIntensity: 1.6, keyPosition: [2.4, 5.2, 4.4], rimIntensity: 3.2, rimTint: 'accent' },
  // Even catalogue look for product shots: high fill, soft key, no rim.
  flatCatalog: { fillIntensity: 1.35, keyIntensity: 1.2, keyPosition: [0.8, 6.8, 6.2], rimIntensity: 0, rimTint: 'accent2' },
};

/**
 * v0.14.9 (Fix 5): `dimKey` eases the top key down slightly when the beat is
 * dominated by ceramic / flat dielectric plates, so white faces keep a smooth
 * roll-off under AgX instead of clipping to paper white. Authored rigs keep
 * their exact published values when no such layer is present.
 */
export const CERAMIC_KEY_DIM = 0.9;

export interface LightingRigOptions {
  /** True when an active layer is ceramic / a flat glossy dielectric plate. */
  dimKey?: boolean;
}

export function resolveLightingRig(
  rig: LightingRig | undefined,
  opts: LightingRigOptions = {}
): LightingRigParams {
  const base = LIGHTING_RIG_PARAMS[rig ?? 'softboxCyclorama'] ?? LIGHTING_RIG_PARAMS.softboxCyclorama;
  if (!opts.dimKey || CERAMIC_KEY_DIM >= 1) return base;
  return { ...base, keyIntensity: Math.round(base.keyIntensity * CERAMIC_KEY_DIM * 1000) / 1000 };
}

/**
 * A layer reads as a ceramic / flat plate when it is authored as `ceramic`
 * (material or procedural-PBR preset) or as a smooth colourless dielectric
 * (metalless, gloss-smooth) — the surfaces that blow out under a hard key.
 */
export function isFlatCeramicLayer(layer: {
  material3d?: string;
  pbr?: { preset?: string; metallic?: number; roughness?: number };
}): boolean {
  if (layer.material3d === 'ceramic') return true;
  const preset = layer.pbr?.preset;
  if (preset === 'ceramic') return true;
  const metallic = layer.pbr?.metallic;
  const roughness = layer.pbr?.roughness;
  return metallic !== undefined && metallic <= 0.05 && roughness !== undefined && roughness <= 0.2;
}

export function resolveEffectiveFloorMode(
  background: MotionDoc['background'],
): 'none' | 'shadowCatcher' | 'reflectiveStudio' {
  if (background.floorMode && background.floorMode !== 'auto') {
    return background.floorMode;
  }
  if (background.floorReflection) {
    return 'reflectiveStudio';
  }
  return 'shadowCatcher';
}

/**
 * Radial-alpha-faded transparent shadow catcher so 3D contact shadows render over shader,
 * photo, or splat backdrops with zero visible plane tint or rectangular horizon edge.
 */
export function createShadowCatcherFloor(initialOpacity = 0.18): THREE.Mesh {
  const mat = new THREE.ShadowMaterial({ opacity: initialOpacity, transparent: true, depthWrite: false });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = `varying vec2 vShadowFloorUv;\n${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>\nvShadowFloorUv = uv;`,
    );
    shader.fragmentShader = `varying vec2 vShadowFloorUv;\n${shader.fragmentShader}`.replace(
      'gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) );',
      `float floorRadial = smoothstep(0.96, 0.22, length(vShadowFloorUv * 2.0 - 1.0));\ngl_FragColor = vec4( color, opacity * floorRadial * ( 1.0 - getShadowMask() ) );`,
    );
  };
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(24, 24), mat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -2.35;
  floor.receiveShadow = true;
  return floor;
}

export interface CameraPoseInput {
  camPitchDeg: number;
  camYawDeg: number;
  camRollDeg: number;
  /** Optional per-beat spline control points in world units. */
  splinePoints?: ReadonlyArray<{ x: number; y: number; z: number }>;
  localProgress: number;
  /** Optional film-wide spline (continuous camera). Takes priority over the beat spline and orbit. */
  filmSplinePoints?: ReadonlyArray<{ x: number; y: number; z: number }>;
  /** Film progress 0..1 on the nominal beat timeline (see `filmProgressAt`). */
  filmProgress?: number;
  /**
   * Macro 3D (v0.13.5): timed stops already resolved to world space (target
   * refs resolved by the caller's layer cache). Highest precedence: stops >
   * film spline > beat spline > orbit. `stopProgress` drives the sampling
   * (beat-local for beat.camera.splineStops, film progress for camera3dPath.stops).
   */
  stops?: readonly ResolvedCameraStop[];
  stopProgress?: number;
  /** Wave 3C §Body (W3-G4): stop re-parameterization. Defaults to `arcLength`. */
  splineTiming?: 'arcLength' | 'perSegment';
}

export interface CameraPose {
  position: [number, number, number];
  up: [number, number, number];
  backgroundPosition: [number, number, number];
  /** Macro 3D extras from the sampled stops (absent on legacy paths). */
  stopLookAt?: [number, number, number];
  stopLookAtIsWorld?: boolean;
  stopFocusWorld?: [number, number, number];
  focalMm?: number;
  aperture?: number;
  dof?: number;
  focusDistance?: number;
}

function sampleSpline(points: ReadonlyArray<{ x: number; y: number; z: number }>, progress: number): [number, number, number] {
  const curve = new THREE.CatmullRomCurve3(
    points.slice(0, SPLINE_POINT_LIMIT).map((p) => new THREE.Vector3(p.x, p.y, p.z)),
    false,
    'centripetal'
  );
  const t = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0));
  const point = curve.getPoint(t);
  return [point.x, point.y, point.z];
}

/** Film progress 0..1 for a time on the nominal beat timeline (sum of beat durations). */
export function filmProgressAt(beatDurationsSec: readonly number[], timeSec: number): number {
  const total = beatDurationsSec.reduce((sum, d) => sum + d, 0);
  if (!(total > 0)) return 0;
  return Math.min(1, Math.max(0, (Number.isFinite(timeSec) ? timeSec : 0) / total));
}

interface SampledStopExtras {
  lookAt?: [number, number, number];
  lookAtIsWorld: boolean;
  focusWorld?: [number, number, number];
  focalMm?: number;
  rollDeg?: number;
  aperture?: number;
  dof?: number;
  focusDistance?: number;
}

function sampleStopPose(
  stops: readonly ResolvedCameraStop[] | undefined,
  progress: number,
  timing: 'arcLength' | 'perSegment' = 'arcLength',
): { position: [number, number, number]; extras: SampledStopExtras } | null {
  if (!stops || stops.length < 2) return null;
  const pose: SampledStopPose | null = sampleCameraStops(stops, progress, timing);
  if (!pose) return null;
  const targetRefResolved = stops.some((stop) => Boolean(stop.lookAtTarget && stop.lookAtWorld));
  return {
    position: pose.position,
    extras: {
      lookAt: pose.lookAt,
      lookAtIsWorld: targetRefResolved && pose.lookAt !== undefined,
      focusWorld: pose.focusWorld,
      focalMm: pose.focalMm,
      rollDeg: pose.rollDeg,
      aperture: pose.aperture,
      dof: pose.dof,
      focusDistance: pose.focusDistance,
    },
  };
}

/** Orbit pose (unchanged from the previous inline math), a centripetal spline pose, or macro stops. */
export function resolveCameraPose(input: CameraPoseInput): CameraPose {
  const stopPose = sampleStopPose(input.stops, input.stopProgress ?? input.localProgress, input.splineTiming ?? 'arcLength');
  const rollDeg = stopPose?.extras.rollDeg ?? input.camRollDeg;
  const rollRad = THREE.MathUtils.degToRad(rollDeg);
  const up: [number, number, number] = [Math.sin(rollRad), Math.cos(rollRad), 0];

  let position: [number, number, number];
  if (stopPose) {
    position = stopPose.position;
  } else if (input.filmSplinePoints && input.filmSplinePoints.length >= 2) {
    position = sampleSpline(input.filmSplinePoints, input.filmProgress ?? 0);
  } else if (input.splinePoints && input.splinePoints.length >= 2) {
    position = sampleSpline(input.splinePoints, input.localProgress);
  } else {
    const pitchRad = THREE.MathUtils.degToRad(Math.max(-80, Math.min(80, input.camPitchDeg)));
    const yawRad = THREE.MathUtils.degToRad(input.camYawDeg);
    position = [
      ORBIT_RADIUS * Math.cos(pitchRad) * Math.sin(yawRad),
      ORBIT_RADIUS * Math.sin(pitchRad),
      ORBIT_RADIUS * Math.cos(pitchRad) * Math.cos(yawRad),
    ];
  }
  const extras = stopPose?.extras;
  return {
    position,
    up,
    backgroundPosition: [position[0] * 0.45, position[1] * 0.45, ORBIT_RADIUS],
    stopLookAt: extras?.lookAt,
    stopLookAtIsWorld: extras?.lookAtIsWorld ?? false,
    stopFocusWorld: extras?.focusWorld,
    focalMm: extras?.focalMm,
    aperture: extras?.aperture,
    dof: extras?.dof,
    focusDistance: extras?.focusDistance,
  };
}

export interface CameraTargetLiveOpts {
  /** Sampled stop look-at (world coords when `stopLookAtIsWorld`). */
  stopLookAt?: [number, number, number] | undefined;
  stopLookAtIsWorld?: boolean | undefined;
  /**
   * Beat-level lookAtTarget: `live` is the scene-resolved world point, `rest`
   * the data-only rest pose (used for the deterministic lagSec acquire blend),
   * `lagSec` 0..0.5 (absent/0 = immediate live).
   */
  lookAtTarget?: { live: [number, number, number]; rest: [number, number, number]; lagSec?: number | undefined } | undefined;
  /** Authored-coordinate space transform (cameraSpace localToLayer), applied to authored points only. */
  spaceMatrix?: THREE.Matrix4 | null | undefined;
}

function applySpace(point: [number, number, number], matrix: THREE.Matrix4 | null | undefined): [number, number, number] {
  if (!matrix) return point;
  const v = new THREE.Vector3(point[0], point[1], point[2]).applyMatrix4(matrix);
  return [v.x, v.y, v.z];
}

/**
 * Resolves the 3D foreground camera lookAt target. Precedence (macro first):
 * beat-level `lookAtTarget` (lag-blended live) > sampled stop look-at >
 * explicit `camera.lookAt` > smooth focusAnchorA/B rack > `[0, 0, 0]`.
 */
export function resolveCameraTarget(
  beat: BeatNode,
  fovDeg: number,
  aspect: number,
  localSec: number,
  live?: CameraTargetLiveOpts
): [number, number, number] {
  if (live?.lookAtTarget) {
    const { live: livePt, rest, lagSec } = live.lookAtTarget;
    if (!lagSec || lagSec <= 0) return livePt;
    const u = Math.min(1, Math.max(0, localSec / lagSec));
    const e = u * u * (3 - 2 * u);
    return [
      rest[0] + (livePt[0] - rest[0]) * e,
      rest[1] + (livePt[1] - rest[1]) * e,
      rest[2] + (livePt[2] - rest[2]) * e,
    ];
  }
  if (live?.stopLookAt) {
    return live.stopLookAtIsWorld ? live.stopLookAt : applySpace(live.stopLookAt, live.spaceMatrix);
  }
  if (beat.camera?.lookAt) {
    return applySpace([beat.camera.lookAt.x, beat.camera.lookAt.y, beat.camera.lookAt.z], live?.spaceMatrix);
  }
  const aId = beat.camera?.focusAnchorA;
  const bId = beat.camera?.focusAnchorB;
  if (aId && bId) {
    const a = beat.layers.find((l) => l.id === aId);
    const b = beat.layers.find((l) => l.id === bId);
    if (a && b) {
      const frustumH = Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5)) * ORBIT_RADIUS;
      const frustumW = frustumH * aspect;
      const toWorld = (l: typeof a): [number, number, number] => [
        ((l.x - 50) / 50) * frustumW * 0.72,
        ((50 - l.y) / 50) * frustumH * 0.72,
        (l.z ?? 0) / 100,
      ];
      const wa = toWorld(a);
      const wb = toWorld(b);
      const rackSec = Math.max(0.25, beat.camera.focusRackSec ?? beat.durationSec * 0.65);
      const u = Math.min(1, Math.max(0, localSec / rackSec));
      const e = u * u * (3 - 2 * u);
      return [
        wa[0] + (wb[0] - wa[0]) * e,
        wa[1] + (wb[1] - wa[1]) * e,
        wa[2] + (wb[2] - wa[2]) * e,
      ];
    }
  }
  return [0, 0, 0];
}

const shadowBoundsBox = new THREE.Box3();
const shadowBoundsSize = new THREE.Vector3();
const shadowBoundsCenter = new THREE.Vector3();

/** Tightly fits the key directional light's shadow frustum around active 3D foreground geometry. */
/**
 * Wave 3A §1.4 (W3-G2): hero-fitted shadow frustum.
 *
 * The light shadow camera is fitted to the hero bounding box with 15% padding
 * — tighter than the old `0.72 * extent` (and far tighter than the fixed
 * 20-unit cube) — so PCF Soft resolves at 2048² instead of smearing. Depth
 * bias follows the hero radius (`normalBias = 0.008 * r`) with a fixed
 * `bias = -0.0002`, both clamped so a tiny hero can never self-shadow.
 */
export const SHADOW_FRUSTUM_PAD = 1.15;

export function fitDirectionalShadowFrustum(keyLight: THREE.DirectionalLight, layersGroup: THREE.Group): void {
  if (!keyLight.castShadow || layersGroup.children.length === 0) return;
  shadowBoundsBox.setFromObject(layersGroup);
  if (shadowBoundsBox.isEmpty()) return;
  shadowBoundsBox.getSize(shadowBoundsSize);
  shadowBoundsBox.getCenter(shadowBoundsCenter);
  const half = Math.max(
    2.5,
    Math.min(10, (Math.max(shadowBoundsSize.x, shadowBoundsSize.y, shadowBoundsSize.z) * SHADOW_FRUSTUM_PAD) / 2)
  );
  const cam = keyLight.shadow.camera;
  cam.left = -half;
  cam.right = half;
  cam.top = half;
  cam.bottom = -half;
  cam.updateProjectionMatrix();
  keyLight.target.position.copy(shadowBoundsCenter);
  keyLight.target.updateMatrixWorld();
  const heroRadius = Math.max(shadowBoundsSize.length() * 0.5, 0.1);
  keyLight.shadow.bias = -0.0002;
  keyLight.shadow.normalBias = Math.min(0.05, Math.max(0.004, 0.008 * heroRadius));
}

const heroRadiusBox = new THREE.Box3();
const heroRadiusSize = new THREE.Vector3();

/**
 * Bounding radius of the hero assembly — the single scale every Wave 3A
 * macro effect (shadow bias, SSAO radius) is expressed in. Returns the
 * legacy-equivalent 24 when the group is empty so callers keep the old look.
 */
export function heroBoundingRadius(group: THREE.Object3D | null | undefined): number {
  if (!group) return 24;
  heroRadiusBox.setFromObject(group);
  if (heroRadiusBox.isEmpty()) return 24;
  heroRadiusBox.getSize(heroRadiusSize);
  return Math.max(heroRadiusSize.length() * 0.5, 0.1);
}
