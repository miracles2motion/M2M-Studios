import { foregroundSplitZ, hasAbove3dLayers, layerIn3dPass, model3dRenderPlane } from './renderPlanes3d';
import { computePinFramePoses, findPartObject, type PinFramePose } from '../pinTo3d';
import { isWorldPlaneLayer, syncWorldPlanes } from './worldPlane3d';
import { above3dShadowPlan, composeAbove3dPass } from './above3dShadow';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { aspectRatioValue, type BeatNode, type MotionDoc } from '../../types/motionDoc';
import { clamp, evaluateLayerEasingCurve, springEval } from '../physics';
import type { AccessibleStagePalette } from '../stageContrast';
import { buildUploadedGlbGroup, evaluateUploadedGlbMotion, preloadUserGlb, uploadedGlbState } from './uploadedGlb';
import { evaluateMotionLayer } from '../motionEvaluator';
import { isLayerActiveAt, layerStartSec, resolveLayerTimeWindow } from '../layerTiming';
import { buildRigGroup3d, isChar3dRigLayer, isCutoutRigLayer, isRig3dLayer, poseRigGroup3d, rigLayerSignature } from './rigStage3d';
import { computeCutoutRigScale, createCutoutRig3d, cutoutLayerSignature, cutoutWalkPhaseAt, getCutoutFaceState, type CutoutRig3dHandle } from './cutoutRig3d';
import { char3dLayerSignature, char3dRigWidthMeters, computeChar3dRigScale, createChar3dRig3d, type Char3dHandle } from './char3d';
import { createInkAtmosphere3d, hasInkAtmosphere, type InkAtmosphere3dHandle } from './inkAtmosphere3d';
import { applyGltfHeroRig, isGltfHeroRigLayer, type GltfHeroRigHandle } from './gltfHeroRig';
import { resolveInkLookPalette } from './inkLookPresets';
import { resolveRigDefinition, withRigColors } from '../../ai/rigLibrary';
import { buildAndUpdateInstancedWorld } from './instancedWorlds3d';
import { isSettleSwarmLayer, prepareSettleBake } from './physicsSettle3d';
import { takeWasmFallbackWarnings } from './wasmFallback';
import { showAppToast } from '../../shell/appToast';
import { acquireStudioEnvRT, applyEnvironmentToGroup, disposeProceduralEnvMaps, envIntensityValue, getProceduralStudioEnvMap, layerReflectionPreset, reflectionEnvKey, releaseProceduralPbrTextures, releaseStudioEnvRTs, resolveEnvBounce, resolveReflectionEnv, resolveSilhouetteState, syncPhysicalSkyScenes, type ReflectionEnvPreset } from './materials3d';
import { ORBIT_RADIUS, computeStage3dBaseScale, createShadowCatcherFloor, filmProgressAt, fitDirectionalShadowFrustum, heroBoundingRadius, resolveCameraPose, resolveCameraTarget, resolveEffectiveFloorMode, isFlatCeramicLayer, resolveLightingRig } from './sceneRig3d';
import { focalVerticalFovDeg } from '../cameraEvaluator';
import { cameraWantsMacroFrustum, resolveCameraPlanes } from '../macroCamera3d';
import { evaluateCameraAt, snapshotFromObjects, type CameraClearanceIssue } from '../cameraRigV2';
import { releaseSurfaceTextureCache, setSurfaceTextureAnisotropy } from './surfaceDetail3d';
import { collectParametricDiagnostics } from '../../parametric/scriptDiagnostics';
import { planBeatCutRetention } from './layerRetention';
import { resolveCameraRefWorld, resolveCameraSpaceMatrix, resolveCameraStopList, resolveRefWorldData } from './cameraStops3d';
import { buildProceduralForegroundGroup, isProceduralForegroundAssembly, proceduralForegroundSignature, sharedFrameForLayer, updateProceduralForegroundGroup, withPreview3dTier } from './proceduralForeground3d';
import { evaluateActionSequence, createRestPointResolver, applyAttachPose, type ActionState } from '../actionSequence';
import { syncBeatFxAndDecals, skillFxStyleDefault } from './fx3d';
import { resolveWorldLightClockState, applyWorldLightClockToLights, syncWorldLightClockCelTint, syncWorldLightClockSky } from './worldLightClock';
import { prepareWorldBeat, resolveActorWorldPlacement } from './worldPlacement3d';
import { resolveAudioLevelForLayer } from '../../audio/audioReactiveLevels';
import { disposeSsao, renderForegroundPass } from './ssao3d';
import { beatShadingRung, resolveScreenEdgeStyle, skillShadingRung } from './shading3d';
import { ensureLocalClipping } from './cutaway3d';
import { disposeObject3dResources } from './dispose3d';
import { getChromePerfPreference, getChromeTierProfile, onChromePerfPreferenceChange, probeWebGlCapabilities, resolveChromePerfTier } from '../chromePerfTier';
import { deriveMotionFrame, posterizedPlayhead } from '../playbackFrame';
import { compileParametric, preloadParametricScripts } from '../../parametric/sceneBridge';
import { applyToneMapping } from './toneMapping3d';
import { installShaderFailureReporter } from './shaderFailures';
import { resolveAccessibleStagePalette } from '../stageContrast';

type SplatModule = typeof import('./splatBackground3d');

/** Rolling window for the p50/p95/max frame-time telemetry (W3-G3). */
const FRAME_SAMPLE_WINDOW = 120;

/** jsdom never runs WebGL — the stage keeps the React-prop frame path there. */
const isJsdomStage = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);

/** One frame of time-dependent inputs for the imperative sync/render pass. */
interface SyncFrame {
  timeSec: number;
  localSec: number;
  localProgress: number;
  isPlaying: boolean;
  camPitchDeg: number;
  camYawDeg: number;
  camRollDeg: number;
  camZoom: number;
  beat: BeatNode;
}

/**
 * v0.14.0 (Gate G3): ONE pooled WebGL context across mounts and project
 * switches. The stage remounts whenever desktop/mobile layout branches swap;
 * without pooling every swap burned a fresh context (browser cap ~8-16) and
 * re-ran the full PMREM bake. The pool keeps the renderer + its compiled
 * program cache alive while no stage is mounted.
 */
type PooledGl = { canvas: HTMLCanvasElement; renderer: THREE.WebGLRenderer };
let pooledGl: PooledGl | null = null;
/**
 * v0.14.12 (Workstream 3): project identity whose shared GPU caches are live.
 *
 * Deliberately module-scope rather than a ref: a Stage that UNMOUNTS on
 * project close and mounts again for the next project never re-runs the old
 * instance's effect body, so a per-instance ref would forget the previous key
 * and the caches would leak. A same-project remount sees the SAME key and
 * therefore keeps the v0.14.9 reopen cache warm (no release) — only a real
 * project change ever drops the caches, and never between beats.
 */
let liveProjectKey: string | undefined;

/** Wave 3A §1.2: the shared (renderer, preset + bounce) PMREM cache. */
function acquireEnvRT(
  renderer: THREE.WebGLRenderer,
  _key: string,
  env: Exclude<ReflectionEnvPreset, 'none'>,
  bounce: Parameters<typeof getProceduralStudioEnvMap>[1]
): THREE.WebGLRenderTarget {
  return acquireStudioEnvRT(renderer, env, bounce);
}

/** Context loss invalidates every cached render target + source equirect. */
function invalidatePmremCache(renderer?: THREE.WebGLRenderer, disposeSources = false): void {
  if (renderer) releaseStudioEnvRTs(renderer);
  // Source equirects are CPU-side and shared: only drop them when the whole
  // pool is going away (a bare context loss re-uploads them on restore).
  if (disposeSources) disposeProceduralEnvMaps();
}

/**
 * v0.14.11 (Fix A): per-beat cut timing handed to `webgl3d_telemetry`.
 *
 * Emitted the first time a beat activates and again if a later frame in that
 * beat blows 100 ms, so a 14.5 s Beat 1->2 stall can be attributed to a phase
 * instead of guessed at from a single wall-clock number.
 */
export interface CutBreakdownMs {
  /** Cut -> first group build (parametric worker / GLB preload scheduling gap). */
  workerWaitMs: number;
  /** Synchronous procedural / GLB / rig group construction. */
  groupBuildMs: number;
  /** PMREM bake performed at the cut (0 on an open-time pre-bake cache hit). */
  pmremBakeMs: number;
  /** Cut -> all incoming programs linked (`compileAsync` latency). */
  compileAsyncMs: number;
  /** Duration of the first rendered frame after the cut. */
  firstRenderMs: number;
  /** `renderer.info.memory.textures` delta since the previous beat. */
  textureDelta: number;
  /** Reflection env cache key active at the cut. */
  envKey: string;
}

interface CutState {
  beatId: string;
  startedAt: number;
  firstBuildAt: number | null;
  workerWaitMs: number;
  groupBuildMs: number;
  pmremBakeMs: number;
  compileAsyncMs: number;
  firstRenderMs: number | null;
  texturesAtCut: number;
  envKey: string;
  emitted: boolean;
  emittedSlow: boolean;
}

const round1 = (value: number): number => Math.round(value * 10) / 10;

function noteGroupBuild(cut: CutState | null, startedAt: number): void {
  if (!cut) return;
  cut.groupBuildMs += performance.now() - startedAt;
  if (cut.firstBuildAt === null) cut.firstBuildAt = performance.now();
}

/**
 * v0.14.11 (Fix B): park the outgoing beat's groups once the incoming ones
 * have linked. Called immediately before the draw, so a cut with nothing to
 * compile still swaps within the same frame while a cold program keeps the
 * prior frame on screen until the link lands.
 */
/** v0.15.03: park a procedural group in the content pool (bounded, FIFO-evicts). */
const PROCEDURAL_POOL_CAP = 24;
function poolParkGroup(eng: StageEngine, sig: string, group: THREE.Group): void {
  const existing = eng.proceduralPool.get(sig);
  if (existing && existing !== group) {
    existing.removeFromParent();
    disposeObject3dResources(existing);
  }
  eng.proceduralPool.delete(sig);
  eng.proceduralPool.set(sig, group);
  while (eng.proceduralPool.size > PROCEDURAL_POOL_CAP) {
    const oldest = eng.proceduralPool.keys().next().value;
    if (oldest === undefined) break;
    const evicted = eng.proceduralPool.get(oldest)!;
    eng.proceduralPool.delete(oldest);
    evicted.removeFromParent();
    disposeObject3dResources(evicted);
  }
}

/** v0.15.03: take a pooled group by signature (ownership transfer; never steals a live group). */
function poolTakeGroup(eng: StageEngine, sig: string, layersGroup: THREE.Group): THREE.Group | undefined {
  const group = eng.proceduralPool.get(sig);
  if (!group || group.parent === layersGroup) return undefined;
  eng.proceduralPool.delete(sig);
  group.removeFromParent();
  group.visible = true;
  return group;
}

function flushPendingRetention(
  eng: StageEngine,
  layerCache: Map<string, { sig: string; group: THREE.Group; poolable?: boolean }>,
  layersGroup: THREE.Group,
  dormantGroup: THREE.Group
): void {
  if (eng.uncompiled.size > 0 || eng.compileQueue.length > 0) return;
  for (const id of eng.pendingDetach) {
    const entry = layerCache.get(id);
    if (!entry) continue;
    // v0.14.19 (Part 0.3): cut-out billboard rigs are DISPOSED on park, not
    // retained dormant like compiled 3D groups. Dormant retention kept every
    // beat's canvases/geometries GPU-resident forever (geometries 15→64,
    // textures 16→69 across one playthrough); their materials are unlit, so
    // a rebuild on return is a plain re-rasterise, never a program link.
    if (eng.cutoutHandles.has(id)) {
      layersGroup.remove(entry.group);
      dormantGroup.remove(entry.group);
      eng.cutoutHandles.get(id)?.dispose();
      eng.cutoutHandles.delete(id);
      disposeObject3dResources(entry.group);
      layerCache.delete(id);
      continue;
    }
    // v0.14.20: parametric 3D characters are disposed on park for the same
    // reason (canvas faces + sculpted geometry per beat must not accumulate
    // dormant across cuts); a rebuild on return re-rasters in one frame.
    if (eng.char3dHandles.has(id)) {
      layersGroup.remove(entry.group);
      dormantGroup.remove(entry.group);
      eng.char3dHandles.get(id)?.dispose();
      eng.char3dHandles.delete(id);
      disposeObject3dResources(entry.group);
      layerCache.delete(id);
      continue;
    }
    if (entry.group.parent !== dormantGroup) {
      layersGroup.remove(entry.group);
      entry.group.visible = false;
      dormantGroup.add(entry.group);
    }
    // v0.15.03: parked procedural groups join the content pool so an
    // identical signature under any layer id can claim them at the next cut.
    if (entry.poolable) poolParkGroup(eng, entry.sig, entry.group);
  }
  eng.pendingDetach.clear();
  for (const id of eng.pendingDispose) {
    const entry = layerCache.get(id);
    if (!entry) continue;
    layersGroup.remove(entry.group);
    dormantGroup.remove(entry.group);
    const cutoutHandle = eng.cutoutHandles.get(id);
    if (cutoutHandle) {
      cutoutHandle.dispose();
      eng.cutoutHandles.delete(id);
    }
    const char3dHandle = eng.char3dHandles.get(id);
    if (char3dHandle) {
      char3dHandle.dispose();
      eng.char3dHandles.delete(id);
    }
    const gltfHeroHandle = eng.gltfHeroHandles.get(id);
    if (gltfHeroHandle) {
      gltfHeroHandle.dispose();
      eng.gltfHeroHandles.delete(id);
    }
    if (entry.poolable && eng.proceduralPool.get(entry.sig) === entry.group) {
      eng.proceduralPool.delete(entry.sig);
    }
    disposeObject3dResources(entry.group);
    layerCache.delete(id);
  }
  eng.pendingDispose.clear();
}

/**
 * v0.14.9 (Fix 1): compile newly built groups ONE per idle slice instead of
 * blocking the cut on a full-scene `compile()`. `compileAsync` runs the GLSL
 * link off the main thread where the driver supports it.
 */
/** Shared engine handle (also used by the idle compile-slice scheduler). */
interface StageEngine {
    renderer: THREE.WebGLRenderer;
    envRT: THREE.WebGLRenderTarget | null;
    lastReflectionEnv: string | null;
    bgScene: THREE.Scene;
    fgScene: THREE.Scene;
    bgCamera: THREE.PerspectiveCamera;
    fgCamera: THREE.PerspectiveCamera;
    worldBgGroup: THREE.Group;
    splatBgGroup: THREE.Group;
    layersGroup: THREE.Group;
    shadowFloor: THREE.Mesh;
    keyLight: THREE.DirectionalLight;
    rimLight: THREE.DirectionalLight;
    fillLight: THREE.HemisphereLight;
    layerCache: Map<string, { sig: string; group: THREE.Group; poolable?: boolean }>;
    /** Ink-Story-Shorts cut-out rig handles by layer id (retained with their cache entries). */
    cutoutHandles: Map<string, CutoutRig3dHandle>;
    /** v0.14.20 Layer 2 parametric 3D character handles by layer id. */
    char3dHandles: Map<string, Char3dHandle>;
    /** v0.14.20 seeded ink atmosphere (rain/motes/shafts/portal/puddles), keyed by profile JSON. */
    inkAtmosphere?: InkAtmosphere3dHandle;
    inkAtmosphereKey?: string;
    /** v0.14.21 CustomGlb hero bindings by layer id (bound at build, disposed with the group). */
    gltfHeroHandles: Map<string, GltfHeroRigHandle>;
    /**
     * v0.14.9 (Fix 1): outgoing beat groups live HERE instead of being
     * `.dispose()`d on every cut. The group is detached from the scene (so it
     * never pollutes bounds/shadow frustums) but keeps its geometry,
     * materials and COMPILED programs — a cut is then a `visible` toggle.
     */
    dormantGroup: THREE.Group;
    /**
     * v0.15.03: content-addressed pool of parked procedural groups, keyed by
     * the full pool signature (`tier|proceduralForegroundSignature(...)`,
     * which includes the coordinateSpace discriminator). The id-keyed
     * layerCache alone can never reuse a group parked under a different
     * layer id — identical Pack environments duplicated across beats (new
     * id each time) rebuilt from scratch per cut: geometries 190→382→569
     * and ~900 ms cuts on mobile. A signature hit here is a wholesale
     * group transfer (already compiled, already uploaded).
     */
    proceduralPool: Map<string, THREE.Group>;
    /** G3: Beat N+1 pre-built groups awaiting the cut (moved into layerCache on hit). */
    prewarmCache: Map<string, { sig: string; group: THREE.Group; poolable?: boolean }>;
    /** Frames that blew the 250 ms stall budget since mount (Fix 1c). */
    frameStalls: number;
    lastStallMs: number;
    /** v0.14.9 (Fix 1): groups awaiting an off-thread compileAsync slice. */
    compileQueue: THREE.Object3D[];
    compileScheduled: boolean;
    /** v0.14.11 (Fix A): PMREM keys already baked for this engine (dedupe). */
    bakedEnvKeys: Set<string>;
    /**
     * v0.14.11 (Fix B): groups whose program has NOT finished linking yet.
     * Nothing in this set is drawn and the outgoing beat is not parked until
     * it drains, so a cut renders the prior frame instead of blocking for
     * 14.5 s inside `renderPass` on a synchronous link.
     */
    uncompiled: Set<THREE.Group>;
    /** v0.14.11 (Fix B): retention parked until `uncompiled` drains. */
    pendingDetach: Set<string>;
    pendingDispose: Set<string>;
    /** Fired when `uncompiled` drains so React re-renders and the swap lands. */
    onWarmed?: () => void;
    /**
     * v0.14.11 (Fix C): groups built by the open-time warm pass. They are kept
     * ALIVE (removed from the scene, never disposed) so their programs stay in
     * the renderer's program cache for the real cut.
     */
    warmGroups: THREE.Group[];
    lastW: number;
    lastH: number;
    lastDpr: number;
}

function scheduleCompileSlice(eng: StageEngine): void {
  if (eng.compileScheduled) return;
  eng.compileScheduled = true;
  const run = () => {
    eng.compileScheduled = false;
    const next = eng.compileQueue.shift();
    if (!next) return;
    const renderer = eng.renderer as THREE.WebGLRenderer & {
      compileAsync?: (scene: THREE.Object3D, camera: THREE.Camera) => Promise<void>;
    };
    const settle = () => {
      eng.uncompiled.delete(next as THREE.Group);
      if (eng.uncompiled.size === 0) eng.onWarmed?.();
      scheduleCompileSlice(eng);
    };
    const done = settle;
    try {
      if (typeof renderer.compileAsync === 'function') {
        // Compile against the SCENE, not the bare group: the program cache key
        // includes `scene.environment` / light state, so compiling a detached
        // Group produces a key Android ANGLE will not hit at draw time.
        void renderer.compileAsync(eng.fgScene, eng.fgCamera).catch(() => undefined).finally(done);
        return;
      }
      renderer.compile(next, eng.fgCamera);
    } catch {
      // non-fatal: the group compiles on first draw
    }
    done();
  };
  // v0.14.11 (Fix B): `requestIdleCallback` starves during a short 5.5 s beat,
  // so the queue never drained and the CUT frame linked synchronously. A0 ms
  // macrotask is safe — `compileAsync` is off-thread (KHR_parallel_shader_compile).
  setTimeout(run, 0);
}

/** Every `envPreset` the document can ask for — pre-baked once on open (Fix 1b). */
export function collectDocumentEnvPresets(
  doc: MotionDoc
): Array<{ preset: Exclude<ReflectionEnvPreset, 'none'>; background: MotionDoc['background'] }> {
  const out = new Map<string, { preset: Exclude<ReflectionEnvPreset, 'none'>; background: MotionDoc['background'] }>();
  const add = (bg: MotionDoc['background']) => {
    const resolved = resolveReflectionEnv(bg.envPreset, bg.reflectionEnv);
    if (resolved === 'none') return;
    const preset: Exclude<ReflectionEnvPreset, 'none'> = resolved;
    const key = `${preset}|${reflectionEnvKey(preset, bg)}`;
    if (!out.has(key)) out.set(key, { preset, background: bg });
  };
  add(doc.background);
  for (const beat of doc.beats) {
    const override = beat.backgroundOverride;
    // Only an ENABLED override reaches `resolveBeatEffectiveDoc`, so baking a
    // disabled one is a pure unused render target on open.
    if (override && override.enabled) add({ ...doc.background, ...override });
  }
  return [...out.values()];
}

/** v0.14.9 (Fix 1c): a frame longer than this means playhead/audio drifted. */
export const FRAME_STALL_MS = 250;

interface ThreeVolumetricStageProps {
  doc: MotionDoc;
  beat: BeatNode;
  palette: AccessibleStagePalette;
  timeSec: number;
  localSec: number;
  localProgress: number;
  isPlaying: boolean;
  camPitchDeg: number;
  camYawDeg: number;
  camRollDeg: number;
  camZoom: number;
  width: number;
  height: number;
  freeOrbit?: boolean;
  /**
   * G4: external mutable playhead (studio playback). When present and
   * isPlaying, the stage renders from this clock in its own RAF loop with
   * zero React re-renders; without it (showcase player, tests) the stage
   * keeps the React-prop frame path.
   */
  externalClock?: { timeSec: number };
  aboveCanvas?: React.RefObject<HTMLCanvasElement | null>;
  /** v0.17 PR3: per-frame pinTo3d poses (frame %) for the DOM stage to apply. */
  onPinFrame?: (poses: PinFramePose[]) => void;
  onFrameSample?: (
    frameTimeMs: number,
    drawCalls: number,
    triangles: number,
    telemetry?: {
      geometries: number;
      textures: number;
      frame0Ms: number;
      frameP50Ms: number;
      frameP95Ms: number;
      frameMaxMs: number;
      /** v0.14.11 (Fix A): per-beat cut instrumentation (first activation / >100 ms). */
      cutBreakdownMs?: CutBreakdownMs;
    }
  ) => void;
  /** v0.12.12 Part 1.1: non-fatal WASM fallback notices (splat/physics) forwarded to diagnostics. */
  onWasmFallback?: (message: string) => void;
  /** Wave 3C (W3-G5): `clearance()` linter hits, forwarded to diagnostics. */
  onCameraCollision?: (issues: CameraClearanceIssue[]) => void;
  /**
   * v0.14.12 (Workstream 2): ParametricScript3D compile failures / 0-triangle
   * aborts, forwarded to `diagnostics.renderDiagnostics` as `parametric_compile`.
   */
  onParametricCompileIssue?: (warnings: string[]) => void;
  /**
   * v0.14.12 (Workstream 3): identity of the open project. A change drops the
   * PREVIOUS project's GPU resources (module texture caches + this engine's
   * built groups) so a switch away from a surfaceMap-heavy doc cannot leave
   * ~110 live textures behind an empty scene.
   */
  projectKey?: string;
}

/**
 * Single-Context Deterministic Three.js Volumetric Stage (`M3.1`):
 *  - Two-pass depth-separated rendering (`bgScene` -> `clearDepth()` -> `fgScene`) so 3D background worlds
 *    NEVER slice or clip through foreground 3D objects at any camera angle!
 *  - True full 360° spherical camera orbit (`camYawDeg` -360..+360, `camPitchDeg` -80..+80)!
 */
export const ThreeVolumetricStage: React.FC<ThreeVolumetricStageProps> = ({
  doc,
  beat,
  timeSec,
  localSec,
  localProgress,
  isPlaying,
  camPitchDeg,
  camYawDeg,
  camRollDeg,
  camZoom,
  width,
  height,
  freeOrbit = false,
  externalClock,
  aboveCanvas,
  onPinFrame,
  onFrameSample,
  onWasmFallback,
  onCameraCollision,
  onParametricCompileIssue,
  projectKey,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  /** React-owned mount point for the pooled (imperatively managed) canvas. */
  const hostRef = useRef<HTMLDivElement | null>(null);
  const orbitControlsRef = useRef<OrbitControls | null>(null);
  const freeOrbitRef = useRef(freeOrbit);
  freeOrbitRef.current = freeOrbit;
  const [orbitTick, setOrbitTick] = useState(0);
  const [assetRevision, setAssetRevision] = useState(0);
  /** Wave 3B: frame-time ring buffer for p50/p95/max telemetry. */
  const frameStatsRef = useRef<{ frame0Ms: number | null; samples: number[]; maxMs: number; beatId: string | null }>({
    frame0Ms: null,
    samples: [],
    maxMs: 0,
    beatId: null,
  });
  /** v0.14.11 (Fix A): PMREM bake ms accumulated since the last cut. */
  const pmremMsRef = useRef(0);
  /** v0.14.11 (Fix A): timing of the beat currently being cut into. */
  const cutStateRef = useRef<CutState | null>(null);
  /** v0.14.11 (Fix C): the open-time warm pass runs once per document. */
  const warmKeyRef = useRef<string | null>(null);
  /** v0.14.9 (Fix 1c): last >250 ms stall, consumed by the loop for a resync. */
  const stallNoticeRef = useRef<{ frameMs: number; timeSec: number; stalls: number } | null>(null);
  /** v0.14.12 (Workstream 2): latest `onParametricCompileIssue` without re-running the compile effect. */
  const parametricIssueRef = useRef<((warnings: string[]) => void) | undefined>(undefined);
  parametricIssueRef.current = onParametricCompileIssue;

  const [engineRevision, setEngineRevision] = useState(0);
  const [contextLost, setContextLost] = useState(false);
  const [perfTick, setPerfTick] = useState(0);
  useEffect(() => onChromePerfPreferenceChange(() => setPerfTick((v) => v + 1)), []);
  /**
   * v0.12.12 Part 1.1: surface a non-fatal WASM fallback (warning toast +
   * diagnostics callback) and drain any shared fallback reports so exports
   * still see them in `diagnostics.renderDiagnostics`.
   */
  const surfaceWasmFallback = (notice: string) => {
    showAppToast(notice, 'info');
    const drained = takeWasmFallbackWarnings();
    if (drained.length > 0) for (const message of drained) onWasmFallback?.(message);
    else onWasmFallback?.(notice);
  };
  useEffect(() => { const ready = () => setAssetRevision((value) => value + 1); window.addEventListener('m2m:glb-ready', ready); return () => window.removeEventListener('m2m:glb-ready', ready); }, []);

  /**
   * v0.14.0 (Gate G3): Beat N+1 lookahead. The transport dispatches
   * `m2m:prewarm-beat` 250 ms before a cut; we pre-build the next beat's
   * procedural groups into the prewarm cache, kick off its GLB loads, and
   * `renderer.compile` the parked groups so the cut frame only swaps objects
   * instead of compiling shaders. (Rig layers and silhouette-flash signature
   * flips fall back to a normal build at the cut — cache miss is harmless.)
   */
  useEffect(() => {
    const onPrewarm = (ev: Event) => {
      const beatId = (ev as CustomEvent<{ beatId?: string }>).detail?.beatId;
      const eng = engineRef.current;
      if (!beatId || !eng || contextLost) return;
      const target = doc.beats.find((b) => b.id === beatId);
      if (!target) return;
      for (const pre of eng.prewarmCache.values()) disposeObject3dResources(pre.group);
      eng.prewarmCache.clear();
      let startSec = 0;
      for (const b of doc.beats) {
        if (b.id === target.id) break;
        startSec += b.durationSec;
      }
      const nextActive = target.layers.filter(
        (l) => l.kind === 'model3d' && (l.assembly3d !== 'CustomGlb' || Boolean(l.glbDataUrl))
      );
      // Part 0.5: queue the lookahead beat's parametric scripts immediately so
      // the build below (and the cut itself) is a worker-cache hit.
      for (const l of nextActive) {
        if (l.assembly3d === 'ParametricScript3D' && l.parametricScript3d) {
          void compileParametric(l.parametricScript3d).catch(() => undefined);
        }
      }
      const prewarmCascade = { beat: beatShadingRung(target), skill: skillShadingRung(doc) };
      for (const rawLayer of nextActive) {
        if (rawLayer.assembly3d === 'CustomGlb') {
          if (rawLayer.glbDataUrl) void preloadUserGlb(rawLayer.glbDataUrl).catch(() => undefined);
          continue;
        }
        if (!isProceduralForegroundAssembly(rawLayer.assembly3d)) continue;
        const layer = evaluateMotionLayer(
          rawLayer,
          0.001,
          target.layers,
          new Set(),
          aspectRatioValue(doc.format.aspectRatio),
          resolveAudioLevelForLayer(doc, startSec + 0.001, rawLayer)
        );
        const frame = sharedFrameForLayer(target.layers, layer);
        const sig = `${tierProfile.tier}|${proceduralForegroundSignature(layer, 'normal', frame, target.coordinateSpace, prewarmCascade)}`;
        // v0.15.03: an identical group parked by an earlier beat (any layer
        // id) is reused wholesale instead of rebuilt for the lookahead.
        const pooled = poolTakeGroup(eng, sig, eng.layersGroup);
        const built = pooled ?? withPreview3dTier(
          { assetTier: tierProfile.assetTier, maxSwarmParticles: tierProfile.maxPreviewSwarmParticles, transmission: tierProfile.transmission, maxVertices: tierProfile.maxVertices },
          () => buildProceduralForegroundGroup(layer, 'normal', frame, { coordinateSpace: target.coordinateSpace, beatShading: prewarmCascade.beat, skillShading: prewarmCascade.skill })
        );
        eng.prewarmCache.set(layer.id, { sig, group: built, poolable: true });
      }
      if (eng.prewarmCache.size > 0) {
        const parked: THREE.Group[] = [];
        for (const { group } of eng.prewarmCache.values()) {
          eng.fgScene.add(group);
          parked.push(group);
        }
        // W3-G3: off-main-thread shader compile. `compileAsync` is preferred
        // (it does not block the frame); contexts without it fall back to the
        // synchronous compile below.
        try {
          const maybeAsync = eng.renderer as THREE.WebGLRenderer & {
            compileAsync?: (scene: THREE.Object3D, camera: THREE.Camera) => Promise<void>;
          };
          if (typeof maybeAsync.compileAsync === 'function') {
            void maybeAsync
              .compileAsync(eng.fgScene, eng.fgCamera)
              .catch(() => undefined)
              .finally(() => {
                for (const group of parked) eng.fgScene.remove(group);
              });
            return;
          }
        } catch {
          // fall through to the synchronous compile
        }
        try {
          eng.renderer.compile(eng.fgScene, eng.fgCamera);
        } catch {
          // non-fatal: the cut falls back to an on-demand compile
        }
        for (const group of parked) eng.fgScene.remove(group);
      }
    };
    window.addEventListener('m2m:prewarm-beat', onPrewarm);
    return () => window.removeEventListener('m2m:prewarm-beat', onPrewarm);
    // tierProfile is derived from the chrome perf preference (stable per session).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, contextLost]);
  /**
   * Part 0.5 (W3-G0): eager worker pre-compile. Every ParametricScript3D
   * script in the document is queued to the compile worker the moment the
   * stage mounts (project open), so Beat N+1 is a cache hit at the cut instead
   * of a pending empty group — the live audit saw `triangles: 10` for ~2 s on
   * Beat 2's first pass. Safe to call repeatedly: the compile cache is keyed
   * by source.
   */
  useEffect(() => {
    if (contextLost) return;
    void preloadParametricScripts(doc)
      .then(() => {
        // v0.14.12 (Workstream 2): the compile is settled, so the registry now
        // knows whether these layers produced anything. Surface failures as a
        // `parametric_compile` render diagnostic — a 0-triangle abort used to
        // leave `renderDiagnostics` empty and the export as `warnings: []`.
        const report = collectParametricDiagnostics(doc);
        const warnings = [
          ...report.scriptErrors.map(
            (e) =>
              `ParametricScript3D ${e.layerId} (beat ${e.beatId}) failed to compile` +
              (e.line !== undefined ? ` at line ${e.line}` : '') +
              `: ${e.message}`
          ),
          ...report.zeroTriangleLayers.map(
            (e) =>
              `ParametricScript3D ${e.layerId} (beat ${e.beatId}) compiled to 0 triangles — layer aborts`
          ),
        ];
        if (warnings.length > 0) parametricIssueRef.current?.(warnings);
      })
      .catch(() => undefined);
    // W3-G3: non-blocking shader pre-compile on project mount (the lookahead
    // path pre-compiles Beat N+1 separately).
    const eng = engineRef.current;
    const maybeAsync = eng?.renderer as (THREE.WebGLRenderer & {
      compileAsync?: (scene: THREE.Object3D, camera: THREE.Camera) => Promise<void>;
    }) | undefined;
    if (maybeAsync && typeof maybeAsync.compileAsync === 'function') {
      void maybeAsync.compileAsync(eng!.fgScene, eng!.fgCamera).catch(() => undefined);
    }
  }, [doc, contextLost]);
  // Warm the Rapier pre-bake for physicsSettle swarms in this beat; a re-render picks up the settled positions.
  const settleKey = beat.layers.filter(isSettleSwarmLayer).map((l) => `${l.particleCount}:${l.vectorSeed || 1}`).join('|');
  useEffect(() => {
    let cancelled = false;
    const layers = beat.layers.filter(isSettleSwarmLayer);
    if (layers.length === 0) return;
    void Promise.all(layers.map((l) => prepareSettleBake(l.particleCount, l.vectorSeed || 1)))
      .then((bakes) => {
        if (cancelled) return;
        if (bakes.some((bake) => bake === null)) {
          surfaceWasmFallback('Rapier physicsSettle bake skipped — falling back to the deterministic wave formation.');
        }
        setAssetRevision((value) => value + 1);
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [settleKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const engineRef = useRef<StageEngine | null>(null);
  // v0.17 PR3: ref-forwarded so the frame loop never re-subscribes on render.
  const pinFrameCbRef = useRef(onPinFrame);
  pinFrameCbRef.current = onPinFrame;

  const sampleCounterRef = useRef(0);
  const splatModRef = useRef<SplatModule | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
      return;
    }

    // v0.14.0 (G3): adopt the pooled context when it is idle (previous stage
    // unmounted); otherwise create one and publish it to the pool. A
    // concurrently mounted stage keeps its own context (pool entry stays put).
    let canvas: HTMLCanvasElement;
    let renderer: THREE.WebGLRenderer;
    const idlePooled =
      pooledGl && !pooledGl.renderer.getContext().isContextLost() && !pooledGl.canvas.isConnected
        ? pooledGl
        : null;
    if (idlePooled) {
      canvas = idlePooled.canvas;
      renderer = idlePooled.renderer;
    } else {
      canvas = document.createElement('canvas');
      try {
        renderer = new THREE.WebGLRenderer({
          canvas,
          alpha: true,
          antialias: true,
          powerPreference: 'high-performance',
          // v0.14.6: kept true so the Playwright E2E gate can read back real
          // WebGL pixels (drawImage/toDataURL of the live stage canvas).
          preserveDrawingBuffer: true,
        });
        ensureLocalClipping(renderer);
      } catch {
        return;
      }
      if (!pooledGl) {
        pooledGl = { canvas, renderer };
      } else if (!pooledGl.canvas.isConnected) {
        // Idle but dead (context lost without restore) — replace the pool.
        invalidatePmremCache(pooledGl.renderer, true);
        pooledGl.renderer.dispose();
        pooledGl = { canvas, renderer };
      }
      // else: pool owned by a live concurrent stage — run unpooled (disposed on cleanup).
    }
    // v0.14.15: surface compile/link failures (they otherwise leave the mesh
    // silently invisible) for the live diagnostics panel and console.
    if (renderer) installShaderFailureReporter(renderer);
    canvas.style.position = 'absolute';
    canvas.style.inset = '0';
    canvas.style.zIndex = '2';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.pointerEvents = freeOrbitRef.current ? 'auto' : 'none';
    canvas.style.cursor = freeOrbitRef.current ? 'grab' : '';
    host.appendChild(canvas);
    canvasRef.current = canvas;

    const onContextLost = (e: Event) => {
      e.preventDefault();
      invalidatePmremCache(renderer); // GPU render targets die with the context
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
      setEngineRevision((v) => v + 1);
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    probeWebGlCapabilities(renderer.getContext());
    const initialTier = getChromeTierProfile(resolveChromePerfTier(getChromePerfPreference()));
    const initDpr = Math.min(initialTier.maxDpr, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    renderer.setPixelRatio(initDpr);
    renderer.shadowMap.enabled = initialTier.shadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Wave 3A §1.1 (W3-G1): AgX by default, `aces`/`neutral`/`none` on request.
    applyToneMapping(renderer, doc.background);
    renderer.autoClear = false;
    // v0.12.12 Part 2.8: accumulate draw-call/triangle stats across every pass
    // of a frame (bg world, foreground, above-3d composite). autoReset's
    // per-render() clear always reported only the last composite (1 call / 2 tris).
    renderer.info.autoReset = false;
    renderer.info.reset();
    // v0.14.9 (Fix 6a): every generated surface/decal texture mipmaps with the
    // device's max anisotropy so macro bevels stop stair-stepping.
    setSurfaceTextureAnisotropy(renderer.capabilities.getMaxAnisotropy());

    // Pass 1: Background 3D Worlds (rendered first, then depth buffer cleared so ZERO foreground clipping!)
    const bgScene = new THREE.Scene();
    const bgCamera = new THREE.PerspectiveCamera(38, Math.max(0.2, width / Math.max(1, height)), 0.1, 60);
    bgCamera.position.set(0, 0, 8.5);
    bgScene.add(new THREE.HemisphereLight('#FFFFFF', '#181B2C', 1.1));
    const worldBgGroup = new THREE.Group();
    bgScene.add(worldBgGroup);
    // Blueprint R7 / Pillar 5: procedural splat background. Its group is filled by the splat effect below.
    const splatBgGroup = new THREE.Group();
    bgScene.add(splatBgGroup);

    // Pass 2: User-uploaded GLB models and procedural 3D rig instances
    const fgScene = new THREE.Scene();
    const initialEnv: ReflectionEnvPreset = resolveReflectionEnv(doc.background.envPreset, doc.background.reflectionEnv);
    let envRT: THREE.WebGLRenderTarget | null = null;
    if (initialEnv !== 'none') {
      // G3: PMREM bake comes from the reflectionKey cache (survives remounts).
      envRT = acquireEnvRT(renderer, reflectionEnvKey(initialEnv, doc.background), initialEnv, doc.background);
      fgScene.environment = envRT.texture;
      bgScene.environment = envRT.texture;
    } else {
      fgScene.environment = null;
      bgScene.environment = null;
    }

    const fgCamera = new THREE.PerspectiveCamera(38, Math.max(0.2, width / Math.max(1, height)), 0.1, 60);
    fgCamera.position.set(0, 0, 8.5);
    const orbitControls = new OrbitControls(fgCamera, canvas);
    orbitControls.enableDamping = true;
    orbitControls.dampingFactor = 0.08;
    orbitControls.enabled = freeOrbitRef.current;
    orbitControls.target.set(0, 0, 0);
    orbitControls.addEventListener('change', () => {
      if (freeOrbitRef.current) setOrbitTick((t) => (t + 1) % 100000);
    });
    orbitControlsRef.current = orbitControls;

    const fillLight = new THREE.HemisphereLight('#FFFFFF', '#22263A', 0.95);
    fgScene.add(fillLight);

    const keyLight = new THREE.DirectionalLight('#FFF9F0', 2.15);
    keyLight.position.set(4.2, 6.2, 5.8);
    keyLight.castShadow = initialTier.shadows;
    keyLight.shadow.mapSize.set(initialTier.shadowMapSize, initialTier.shadowMapSize);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 24;
    keyLight.shadow.bias = -0.0006;
    keyLight.shadow.normalBias = 0.025;
    fgScene.add(keyLight);
    fgScene.add(keyLight.target);

    const rimLight = new THREE.DirectionalLight('#8FD7EF', 1.2);
    rimLight.position.set(-4.8, 2.8, -4.2);
    fgScene.add(rimLight);

    const shadowFloor = createShadowCatcherFloor(0.18);
    fgScene.add(shadowFloor);

    const layersGroup = new THREE.Group();
    fgScene.add(layersGroup);

    const layerCache = new Map<string, { sig: string; group: THREE.Group; poolable?: boolean }>();
    // Not added to any scene: dormant groups are detached but retained.
    const dormantGroup = new THREE.Group();
    dormantGroup.name = 'm2m-layer-cache-dormant';
    engineRef.current = {
      renderer,
      envRT,
      lastReflectionEnv: reflectionEnvKey(initialEnv, doc.background),
      bgScene,
      fgScene,
      bgCamera,
      fgCamera,
      worldBgGroup,
      splatBgGroup,
      layersGroup,
      shadowFloor,
      keyLight,
      rimLight,
      fillLight,
      layerCache,
      cutoutHandles: new Map<string, CutoutRig3dHandle>(),
      char3dHandles: new Map<string, Char3dHandle>(),
      gltfHeroHandles: new Map<string, GltfHeroRigHandle>(),
      dormantGroup,
      proceduralPool: new Map<string, THREE.Group>(),
      prewarmCache: new Map<string, { sig: string; group: THREE.Group; poolable?: boolean }>(),
      frameStalls: 0,
      lastStallMs: 0,
      compileQueue: [],
      compileScheduled: false,
      bakedEnvKeys: new Set<string>(),
      uncompiled: new Set<THREE.Group>(),
      pendingDetach: new Set<string>(),
      pendingDispose: new Set<string>(),
      onWarmed: () => {
        const cut = cutStateRef.current;
        if (cut) cut.compileAsyncMs = performance.now() - cut.startedAt;
        setAssetRevision((value) => value + 1);
      },
      warmGroups: [],
      lastW: 0,
      lastH: 0,
      lastDpr: initDpr,
    };

    return () => {
      orbitControls.dispose();
      orbitControlsRef.current = null;
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      for (const entry of layerCache.values()) {
        disposeObject3dResources(entry.group);
      }
      layerCache.clear();
      engineRef.current?.proceduralPool.clear();
      for (const handle of engineRef.current?.cutoutHandles.values() ?? []) handle.dispose();
      engineRef.current?.cutoutHandles.clear();
      for (const handle of engineRef.current?.char3dHandles.values() ?? []) handle.dispose();
      engineRef.current?.char3dHandles.clear();
      for (const handle of engineRef.current?.gltfHeroHandles.values() ?? []) handle.dispose();
      engineRef.current?.gltfHeroHandles.clear();
      engineRef.current?.inkAtmosphere?.dispose();
      if (engineRef.current) engineRef.current.inkAtmosphere = undefined;
      // v0.14.9 (Fix 1): retained (dormant) groups are released with the stage.
      for (const child of [...dormantGroup.children]) {
        dormantGroup.remove(child);
        disposeObject3dResources(child);
      }
      // v0.14.11 (Fix C): warm-pass groups are released with the stage.
      for (const child of engineRef.current?.warmGroups ?? []) disposeObject3dResources(child);
      if (engineRef.current) engineRef.current.warmGroups.length = 0;
      for (const pre of (engineRef.current?.prewarmCache ?? new Map()).values()) {
        disposeObject3dResources(pre.group);
      }
      engineRef.current?.prewarmCache?.clear();
      for (const child of [...splatBgGroup.children]) {
        splatBgGroup.remove(child);
        splatModRef.current?.disposeSplatMesh(child);
      }
      splatModRef.current?.disposeSplatRenderer(renderer);
      disposeSsao(renderer);
      disposeObject3dResources(worldBgGroup);
      disposeObject3dResources(shadowFloor);
      // G3: envRT is PMREM-cache-owned (shared with the pooled renderer) — not
      // disposed here; the renderer itself stays pooled with its programs.
      engineRef.current = null;
      if (canvas.parentElement === host) host.removeChild(canvas);
      if (canvasRef.current === canvas) canvasRef.current = null;
      if (pooledGl?.renderer === renderer) {
        if (renderer.getContext().isContextLost()) {
          invalidatePmremCache(renderer, true);
          renderer.dispose();
          releaseSurfaceTextureCache();
          releaseProceduralPbrTextures();
          pooledGl = null;
        }
        // else: keep the live context + compiled programs for the next mount.
      } else {
        renderer.dispose(); // unpooled (concurrent) context
        releaseSurfaceTextureCache();
        releaseProceduralPbrTextures();
      }
    };
  }, [engineRevision]);

  /**
   * v0.14.12 (Workstream 3): tear down the PREVIOUS project's GPU resources.
   *
   * The engine effect above is keyed on `[engineRevision]`, so a project
   * switch that reuses the Stage instance never runs its cleanup — the old
   * beat groups, dormant groups, prewarm/warm groups and the module-level
   * surface-detail / procedural-PBR texture caches all stayed alive behind the
   * new (possibly empty) scene. The live report was `textures: 110` with
   * `geometries: 2`.
   *
   * Runs only when the project identity actually changes: a same-project
   * remount keeps the v0.14.9 reopen cache, and nothing here fires between
   * beats, so in-session dormant beat retention is untouched.
   */
  useEffect(() => {
    const previous = liveProjectKey;
    liveProjectKey = projectKey;
    if (previous === undefined || previous === projectKey) return;
    const eng = engineRef.current;
    if (eng) {
      for (const { group } of eng.layerCache.values()) disposeObject3dResources(group);
      eng.layerCache.clear();
      for (const handle of eng.cutoutHandles.values()) handle.dispose();
      eng.cutoutHandles.clear();
      for (const handle of eng.char3dHandles.values()) handle.dispose();
      eng.char3dHandles.clear();
      for (const handle of eng.gltfHeroHandles.values()) handle.dispose();
      eng.gltfHeroHandles.clear();
      eng.inkAtmosphere?.dispose();
      eng.inkAtmosphere = undefined;
      eng.inkAtmosphereKey = undefined;
      for (const child of [...eng.dormantGroup.children]) {
        eng.dormantGroup.remove(child);
        disposeObject3dResources(child);
      }
      for (const { group } of eng.prewarmCache.values()) disposeObject3dResources(group);
      eng.prewarmCache.clear();
      for (const child of eng.warmGroups) disposeObject3dResources(child);
      eng.warmGroups.length = 0;
      eng.uncompiled.clear();
      eng.compileQueue.length = 0;
      eng.compileScheduled = false;
      eng.pendingDetach.clear();
      eng.pendingDispose.clear();
      eng.bakedEnvKeys.clear();
    }
    // Shared module caches: PMREM/pooled env targets stay (they are global and
    // renderer-keyed); these two are per-project content caches.
    releaseSurfaceTextureCache();
    releaseProceduralPbrTextures();
    setAssetRevision((value) => value + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectKey]);

  /**
   * v0.14.11 (Fix A): open-time PMREM pre-bake.
   *
   * v0.14.9 declared its copy of this effect BEFORE the effect that creates
   * the engine, so on a fresh open `engineRef.current` was still `null` and
   * the whole pre-bake silently no-op'd. It only ever ran again once
   * `resolveBeatEffectiveDoc` handed back a NEW object — i.e. at the first
   * cut of a beat with `backgroundOverride.enabled`, which is exactly the
   * `textures 53 -> 61` + 23 s Beat 1->2 stall the live Android test saw.
   *
   * It now runs after the engine exists, dedupes on the canonical
   * `reflectionEnvKey` (which already carries beat-level `envBounceColor` /
   * `envBounceIntensity`, e.g. Beat 2's `#E5B95C`), and bakes once so every
   * later cut is a cache hit with `textureDelta === 0`.
   */
  useEffect(() => {
    if (contextLost) return;
    const eng = engineRef.current;
    if (!eng) return;
    const presets = collectDocumentEnvPresets(doc);
    if (presets.length < 2) return;
    for (const { preset, background } of presets) {
      const key = reflectionEnvKey(preset, background);
      if (eng.bakedEnvKeys.has(key)) continue;
      try {
        const t0 = performance.now();
        acquireEnvRT(eng.renderer, key, preset, background);
        eng.bakedEnvKeys.add(key);
        pmremMsRef.current += performance.now() - t0;
      } catch {
        // non-fatal: an unbaked preset still warms on first use (retry later)
      }
    }
  }, [doc, contextLost, engineRevision]);

  /**
   * v0.14.11 (Fix C): open-time shader warm pass — ONE beat per macrotask.
   *
   * v0.14.9 only compiled the FIRST beat's scene on mount (and did it from a
   * `requestIdleCallback` that a short 5.5 s Beat 1 starves), so Beats 2–4
   * linked their opaque + transmission-glass programs synchronously inside the
   * cut frame — the 14.5 s / 12.1 s stalls the live Android test measured.
   *
   * This walks every beat of the document with its REAL `envPreset` /
   * `envBounce*` / transmission tier, parks each built group off-frustum
   * (visible, so `compileAsync` includes it, but never rasterised so
   * `renderer.info.memory.{geometries,textures}` stay honest), and keeps the
   * groups alive so `program.usedTimes` holds the warm program in the cache.
   *
   * Gate: the first frame must already have painted — frame0 never queues
   * behind the warm pass.
   */
  useEffect(() => {
    if (contextLost || isJsdomStage) return;
    const source = doc;
    const key = source.beats.map((b) => b.id).join('|');
    if (!key || warmKeyRef.current === key) return;
    const eng = engineRef.current;
    if (!eng) return;
    const renderer = eng.renderer as THREE.WebGLRenderer & {
      compileAsync?: (scene: THREE.Object3D, camera: THREE.Camera) => Promise<void>;
    };
    if (typeof renderer.compileAsync !== 'function') return;
    warmKeyRef.current = key;
    let cancelled = false;
    let index = 0;
    let waits = 0;
    const warmNext = () => {
      if (cancelled) return;
      if (frameStatsRef.current.frame0Ms === null) {
        // Wait for frame0 (bounded so a headless run can never spin forever).
        if (++waits > 300) return;
        window.setTimeout(warmNext, 32);
        return;
      }
      const target = source.beats[index++];
      if (!target) return;
      const override = target.backgroundOverride;
      const bg = override && override.enabled ? { ...source.background, ...override } : source.background;
      const preset = resolveReflectionEnv(bg.envPreset, bg.reflectionEnv);
      const built: THREE.Group[] = [];
      for (const raw of target.layers) {
        if (raw.kind !== 'model3d' || raw.assembly3d === 'CustomGlb') continue;
        if (!isProceduralForegroundAssembly(raw.assembly3d)) continue;
        // The active beat is already live in `layerCache` — don't duplicate it.
        if (eng.layerCache.has(raw.id)) continue;
        const layer = evaluateMotionLayer(
          raw,
          0.001,
          target.layers,
          new Set(),
          aspectRatioValue(source.format.aspectRatio),
          resolveAudioLevelForLayer(source, 0.001, raw)
        );
        const frame = sharedFrameForLayer(target.layers, layer);
        const group = withPreview3dTier(
          { assetTier: tierProfile.assetTier, maxSwarmParticles: tierProfile.maxPreviewSwarmParticles, transmission: tierProfile.transmission, maxVertices: tierProfile.maxVertices },
          () => buildProceduralForegroundGroup(layer, 'normal', frame, { coordinateSpace: target.coordinateSpace, beatShading: beatShadingRung(target), skillShading: skillShadingRung(source) })
        );
        // Visible (so `compileAsync` traverses it) but far outside the frustum
        // so it is never rasterised and never uploaded into `renderer.info`.
        group.position.set(0, -500, 0);
        applyEnvironmentToGroup(group, preset, bg.envIntensity, resolveEnvBounce(bg));
        built.push(group);
      }
      if (built.length === 0) {
        window.setTimeout(warmNext, 0);
        return;
      }
      for (const group of built) eng.fgScene.add(group);
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        for (const group of built) {
          eng.fgScene.remove(group);
          // Kept ALIVE on purpose: disposing the material would
          // `releaseProgram()` and throw the warm cache entry away.
          eng.warmGroups.push(group);
        }
        if (!cancelled) window.setTimeout(warmNext, 0);
      };
      try {
        void renderer.compileAsync!(eng.fgScene, eng.fgCamera).catch(() => undefined).finally(finish);
      } catch {
        finish();
        return;
      }
      // Never let a driver that fails to report `isReady` stall the pass.
      window.setTimeout(finish, 4000);
    };
    const boot = window.setTimeout(warmNext, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(boot);
    };
    // Warm once per document identity; `warmKeyRef` is the guard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contextLost, engineRevision]);

  // Decoupled 3D Reflection Environment (IBL): swap PMREM texture independently of 2D stage background.
  const reflectionEnv: ReflectionEnvPreset = resolveReflectionEnv(doc.background.envPreset, doc.background.reflectionEnv);
  const reflectionKey = reflectionEnvKey(reflectionEnv, doc.background);
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng || eng.lastReflectionEnv === reflectionKey) return;
    if (reflectionEnv === 'none') {
      eng.envRT = null;
      eng.fgScene.environment = null;
      eng.bgScene.environment = null;
    } else {
      // G3: bake (or fetch) the PMREM from the shared reflectionKey cache.
      // v0.14.11 (Fix A): attribute the bake to the cut it happens on.
      const bakeStartedAt = performance.now();
      const nextEnvRT = acquireEnvRT(eng.renderer, reflectionKey, reflectionEnv, doc.background);
      pmremMsRef.current += performance.now() - bakeStartedAt;
      if (cutStateRef.current) cutStateRef.current.pmremBakeMs += performance.now() - bakeStartedAt;
      eng.envRT = nextEnvRT;
      eng.fgScene.environment = nextEnvRT.texture;
      eng.bgScene.environment = nextEnvRT.texture;
    }
    eng.lastReflectionEnv = reflectionKey;
    setAssetRevision((v) => v + 1);
  }, [reflectionEnv, reflectionKey, engineRevision]);

  // Blueprint R7 / Pillar 5: rebuild the procedural splat background when its config changes (same specs as export).
  const splatKey = JSON.stringify(doc.background.splatBackground ?? null);
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    let cancelled = false;
    for (const child of [...eng.splatBgGroup.children]) {
      eng.splatBgGroup.remove(child);
      splatModRef.current?.disposeSplatMesh(child);
    }
    const cfg = doc.background.splatBackground;
    if (!cfg) return;
    void import('./splatBackground3d').then(async (mod) => {
      if (cancelled || engineRef.current !== eng) return;
      splatModRef.current = mod;
      // v0.12.12 Part 1.1: shared safe boundary — blocked WASM resolves null
      // (warning recorded) instead of an unhandled rejection.
      const mesh = await mod.initSplatBackgroundPass(eng.renderer, eng.bgScene, eng.splatBgGroup, cfg);
      if (cancelled || engineRef.current !== eng) return;
      if (!mesh) {
        surfaceWasmFallback('Gaussian splat background skipped — WebAssembly blocked in this environment.');
        return;
      }
      setAssetRevision((v) => v + 1);
    }).catch((err) => {
      surfaceWasmFallback(`Gaussian splat background skipped — ${err instanceof Error ? err.message : String(err)}`);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the serialised config
  }, [splatKey, engineRevision]);

  const tierProfile = getChromeTierProfile(resolveChromePerfTier(getChromePerfPreference()));

  const runSync = useCallback((frame: SyncFrame) => {
    // G4: time-dependent inputs arrive per frame (props when paused, the
    // external clock's derived frame during playback) — never from a 60 Hz
    // React render.
    const { timeSec, localSec, localProgress, isPlaying, camPitchDeg, camYawDeg, camRollDeg, camZoom, beat } = frame;
    // Palette follows the FRAME's beat so playback cuts never paint stale colors.
    const palette = resolveAccessibleStagePalette(doc, beat);
    const eng = engineRef.current;
    if (!eng || width < 16 || height < 16 || contextLost) return;

    // v0.14.11 (Fix A): detect a cut before anything else so every phase below
    // attributes its milliseconds to the beat that caused them.
    if (!cutStateRef.current || cutStateRef.current.beatId !== beat.id) {
      cutStateRef.current = {
        beatId: beat.id,
        startedAt: performance.now(),
        firstBuildAt: null,
        workerWaitMs: 0,
        groupBuildMs: 0,
        pmremBakeMs: pmremMsRef.current,
        compileAsyncMs: 0,
        firstRenderMs: null,
        texturesAtCut: eng.renderer.info.memory.textures,
        envKey: reflectionKey,
        emitted: false,
        emittedSlow: false,
      };
      pmremMsRef.current = 0;
    }

    const t0 = performance.now();
    const {
      renderer,
      bgScene,
      fgScene,
      bgCamera,
      fgCamera,
      worldBgGroup,
      splatBgGroup,
      layersGroup,
      shadowFloor,
      keyLight,
      rimLight,
      fillLight,
      layerCache,
    } = eng;
    renderer.info.reset(); // v0.12.12 Part 2.8: per-frame accumulator restart.

    const targetDpr = Math.min(tierProfile.maxDpr, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    if (eng.lastDpr !== targetDpr) {
      renderer.setPixelRatio(targetDpr);
      eng.lastDpr = targetDpr;
      eng.lastW = 0;
    }
    if (eng.lastW !== width || eng.lastH !== height) {
      renderer.setSize(width, height, false);
      eng.lastW = width;
      eng.lastH = height;
    }
    renderer.shadowMap.enabled = tierProfile.shadows;
    keyLight.castShadow = tierProfile.shadows;
    const aspect = width / height;
    const filmProgress = filmProgressAt(doc.beats.map((b) => b.durationSec), timeSec);
    // Macro 3D (v0.13.5): active stop list (film stops > beat stops), cameraSpace
    // matrix and adaptive near/far — Stage and MP4 export run the same resolve.
    const filmStopsActive = (doc.camera3dPath?.stops?.length ?? 0) >= 2;
    const spaceSource = filmStopsActive ? doc.camera3dPath : beat.camera;
    const spaceMatrix = resolveCameraSpaceMatrix(layerCache, spaceSource);
    const stopList = resolveCameraStopList({ doc, beat, filmProgress, localProgress, layerCache, spaceMatrix });
    const macroActive = cameraWantsMacroFrustum(beat.camera)
      || (doc.camera3dPath?.stops?.some((stop) => stop.lookAtTarget || stop.focusTarget) ?? false)
      || (doc.camera3dPath?.nearPlane !== undefined && doc.camera3dPath.nearPlane < 0.05);

    // Shared with MP4 export (sceneRig3d): orbit pose, spline path, or macro stops.
    const pose = resolveCameraPose({
      camPitchDeg, camYawDeg, camRollDeg, splinePoints: beat.camera?.splinePoints, localProgress,
      filmSplinePoints: doc.camera3dPath?.points,
      filmProgress,
      stops: stopList?.stops,
      stopProgress: stopList?.progress,
    });
    // Stops carry per-stop focal length (24mm-tall sensor FOV); legacy keeps 38/zoom.
    const fov = pose.focalMm !== undefined ? focalVerticalFovDeg(pose.focalMm) : 38 / Math.max(0.65, camZoom);
    // Adaptive near/far: absent = legacy 0.1/60 (bit-identical docs); macro auto-tightens.
    const planes = resolveCameraPlanes(filmStopsActive ? doc.camera3dPath : beat.camera, macroActive, doc.beats.some((b) => b.coordinateSpace === 'worldMeters'));

    bgCamera.aspect = aspect;
    bgCamera.fov = fov;
    bgCamera.updateProjectionMatrix();

    fgCamera.aspect = aspect;
    fgCamera.fov = fov;
    fgCamera.near = planes.near;
    fgCamera.far = planes.far;
    fgCamera.updateProjectionMatrix();

    const macroFrustumHalfH = Math.tan(THREE.MathUtils.degToRad(fov * 0.5)) * ORBIT_RADIUS;
    const macroFrustumHalfW = macroFrustumHalfH * aspect;
    let lookAtTargetLive: { live: [number, number, number]; rest: [number, number, number]; lagSec?: number } | undefined;
    if (beat.camera?.lookAtTarget) {
      const livePt = resolveCameraRefWorld(layerCache, beat.camera.lookAtTarget);
      const restPt = resolveRefWorldData(beat, beat.camera.lookAtTarget, macroFrustumHalfW, macroFrustumHalfH);
      if (livePt) lookAtTargetLive = { live: livePt, rest: restPt ?? livePt, lagSec: beat.camera.lookAtTarget.lagSec };
    }
    const target = resolveCameraTarget(beat, fov, aspect, localSec, {
      stopLookAt: pose.stopLookAt,
      stopLookAtIsWorld: pose.stopLookAtIsWorld,
      lookAtTarget: lookAtTargetLive,
      spaceMatrix,
    });
    // Wave 3C: the ONE pure CameraRig v2 evaluator (frameTarget aim, causal
    // lag, handheld drift, auto planes, Rule-of-Thirds offset, clearance).
    // Built only when a CameraRig v2 feature is authored, so legacy beats keep
    // the exact legacy pose path.
    const camRig = beat.camera;
    const needsRigV2 = Boolean(
      camRig?.frameTarget ||
        camRig?.handheldRig ||
        camRig?.screenOffset ||
        camRig?.collisionAvoidance ||
        camRig?.lookAtTarget?.lagSec ||
        camRig?.focusTarget?.lagSec
    );
    const rigV2 = needsRigV2
      ? evaluateCameraAt({
          doc,
          beatIndex: Math.max(0, doc.beats.findIndex((b) => b.id === beat.id)),
          localTimeSec: localSec,
          snapshot: snapshotFromObjects([...layersGroup.children]),
          aspect,
          body: {
            position: pose.position,
            rollDeg: camRollDeg,
            focalMm: pose.focalMm,
            dof: pose.dof,
            aperture: pose.aperture,
          },
          aim: target,
        })
      : null;
    if (rigV2 && rigV2.clearance.length > 0) onCameraCollision?.(rigV2.clearance);
    const camPosition = rigV2 ? rigV2.position : pose.position;
    const camTarget = rigV2 ? rigV2.target : target;
    if (!freeOrbit) {
      fgCamera.position.set(camPosition[0], camPosition[1], camPosition[2]);
      fgCamera.up.set(pose.up[0], pose.up[1], pose.up[2]);
      fgCamera.lookAt(camTarget[0], camTarget[1], camTarget[2]);
      // Rule-of-Thirds composition offset (stage percent -> view offset px).
      if (rigV2?.screenOffset) {
        const [sx, sy] = rigV2.screenOffset;
        const w = fgCamera.aspect >= 1 ? 1000 : Math.round(1000 * fgCamera.aspect);
        const h = fgCamera.aspect >= 1 ? Math.round(1000 / fgCamera.aspect) : 1000;
        fgCamera.setViewOffset(w, h, (sx / 100) * w, (sy / 100) * h, w, h);
      } else {
        fgCamera.clearViewOffset();
      }
    } else {
      orbitControlsRef.current?.update();
    }

    bgCamera.position.set(pose.backgroundPosition[0], pose.backgroundPosition[1], pose.backgroundPosition[2]);
    bgCamera.lookAt(0, 0, -2.5);

    fgScene.environmentIntensity = envIntensityValue(doc.background.envIntensity);
    bgScene.environmentIntensity = envIntensityValue(doc.background.envIntensity);
    // v0.14.9 (Fix 5): ceramic / flat plates get a slightly eased top key so
    // white faces roll off smoothly under AgX.
    const lighting = resolveLightingRig(doc.background.lightingRig, {
      dimKey: beat.layers.some(isFlatCeramicLayer),
    });
    fillLight.intensity = lighting.fillIntensity;
    fillLight.color.set(lighting.fillTint ?? '#FFFFFF'); // reset per rig: no tint leak from a previous preset
    keyLight.intensity = lighting.keyIntensity;
    // Phase 2c fidelity knobs (first model3d layer wins; defaults = legacy).
    const fidLayer = beat.layers.find((l) => l.kind === 'model3d' && (l.exposure3d !== undefined || l.keyLightIntensity3d !== undefined || l.shadowSoftness3d !== undefined));
    applyToneMapping(renderer, doc.background, fidLayer?.exposure3d);
    if (fidLayer?.keyLightIntensity3d !== undefined) keyLight.intensity = fidLayer.keyLightIntensity3d;
    keyLight.shadow.radius = fidLayer?.shadowSoftness3d ?? 1;
    keyLight.position.set(lighting.keyPosition[0], lighting.keyPosition[1], lighting.keyPosition[2]);
    rimLight.intensity = lighting.rimIntensity;
    rimLight.color.set(lighting.rimTint === 'accent' ? palette.fgAccent : palette.fgAccent2);
    // v0.17 PR4: world light clock — authored sun/key/ambient overrides the
    // rig for PBR lights AND cel uniforms AND the physical-sky ramp.
    const lightClockState = resolveWorldLightClockState(doc, beat, localProgress);
    if (lightClockState) applyWorldLightClockToLights(lightClockState, { key: keyLight, fill: fillLight });
    syncWorldLightClockCelTint(layersGroup, lightClockState?.shadowTintHex ?? null);
    syncWorldLightClockSky(bgScene, lightClockState);

    const silState = resolveSilhouetteState(
      doc.background.flatSilhouetteMode,
      doc.background.silhouetteFlashAtPct ?? 0,
      localProgress
    );
    if (silState === 'flashNegative') {
      renderer.setClearColor('#FFFFFF', 0.94);
    } else if (silState === 'flatSilhouette') {
      renderer.setClearColor('#05060A', 0.92);
    } else {
      renderer.setClearColor('#000000', 0);
    }

    const frustumHalfH = Math.tan(THREE.MathUtils.degToRad(fov * 0.5)) * ORBIT_RADIUS;
    const frustumHalfW = frustumHalfH * aspect;

    const active3DLayers = beat.layers.filter((l) => l.kind === 'model3d' && (l.assembly3d !== 'CustomGlb' || Boolean(l.glbDataUrl)));
    const splitZ = foregroundSplitZ(doc, beat);
    const split = hasAbove3dLayers(doc, beat);
    const aboveIds = new Set(active3DLayers.filter((l) => !layerIn3dPass(l, 'behind2d', splitZ)).map((l) => l.id));
    // Phase 8: procedural rig instances share this stage (same evaluator as export).
    // Ink-Story-Shorts: a layer carrying `cutoutRig` renders as the 2D billboard
    // rig instead, so it is excluded here (one cache slot per layer id).
    // v0.14.20: precedence char3d > cutout > procedural rig (one cache slot
    // per layer id — a layer is never built twice), exactly as in export.
    const char3dLayers = beat.layers.filter(isChar3dRigLayer);
    const cutoutLayers = beat.layers.filter((l) => isCutoutRigLayer(l) && !isChar3dRigLayer(l));
    const rigLayers = beat.layers.filter((l) => isRig3dLayer(l) && !isCutoutRigLayer(l) && !isChar3dRigLayer(l));
    const activeIds = new Set([...active3DLayers.map((l) => l.id), ...rigLayers.map((l) => l.id), ...cutoutLayers.map((l) => l.id), ...char3dLayers.map((l) => l.id)]);

    // v0.14.4 (G7): effective physical-sky env at document or layer level.
    let physicalSkyNeeded = reflectionEnv === 'physicalSky';

    // v0.14.9 (Fix 1): a cut must NOT dispose the outgoing beat. Telemetry
    // showed `geometries` 13 -> 6 across cuts and a 13.5 s B1->B2 stall while
    // WebAudio kept playing — every group was torn down and rebuilt (and its
    // shaders recompiled) mid-cut. Retain instead: park the group outside the
    // scene and flip it back on when its beat returns.
    const retention = planBeatCutRetention(layerCache.keys(), activeIds);
    // v0.14.11 (Fix B): park the OUTGOING beat only once the INCOMING beat has
    // finished linking (`flushPendingRetention` runs just before the draw).
    // Detaching first and then drawing an uncompiled group is what turned the
    // Beat 1->2 cut into a 14.5 s synchronous link.
    eng.pendingDetach.clear();
    eng.pendingDispose.clear();
    for (const id of retention.detach) eng.pendingDetach.add(id);
    // `dispose` is empty for a plain cut — it only ever fills on unmount.
    for (const id of retention.dispose) eng.pendingDispose.add(id);

    const floorMode = resolveEffectiveFloorMode(doc.background);
    shadowFloor.visible =
      floorMode !== 'none' &&
      [...active3DLayers.filter((l) => !split || !aboveIds.has(l.id)), ...rigLayers, ...char3dLayers].some((l) => l.castShadow3d && l.opacity > 0.001) &&
      silState === 'normal';
    (shadowFloor.material as THREE.ShadowMaterial).opacity =
      floorMode === 'reflectiveStudio' ? (palette.isDarkStage ? 0.22 : 0.18) : palette.isDarkStage ? 0.16 : 0.13;
    // v0.14.19 (Part 0.4): wire the ligne-claire palette into the live Stage —
    // when a document carries `inkShortProfile`, its shadow hex tints the
    // shared shadow floor (the cut-out rig resolves the same palette for its
    // own graphic shadow). Absent profile → untouched legacy floor.
    if (doc.inkShortProfile) {
      (shadowFloor.material as THREE.ShadowMaterial).color.set(resolveInkLookPalette(doc.inkShortProfile).shadowHex);
    }
    let minShadowBaseY = Infinity;
    let sumShadowX = 0;
    let shadowCount = 0;

    // v0.15.0 (\u00a7B.1): shared world-space prep from authored AABBs (floors/solids).
    const worldPrep = beat.coordinateSpace === 'worldMeters' ? prepareWorldBeat(beat) : null;

    const shadingCascade = { beat: beatShadingRung(beat), skill: skillShadingRung(doc) };
    // v0.17 PR4: pure action states for this frame (shared evaluator; the
    // rest-point resolver feeds lookAt/attach context). Zero cost on beats
    // without actionSequence layers.
    const hasActionLayers = active3DLayers.some((l) => l.actionSequence?.length);
    const restPointResolver = hasActionLayers ? createRestPointResolver({ layers: beat.layers, timeSec: localSec }) : null;
    const actionStates = new Map<string, ActionState>();
    for (const rawLayer of active3DLayers) {
      const layer = evaluateMotionLayer(rawLayer, localSec, beat.layers, new Set(), aspectRatioValue(doc.format.aspectRatio), resolveAudioLevelForLayer(doc, timeSec, rawLayer));
      const actState = restPointResolver && layer.actionSequence?.length
        ? evaluateActionSequence(layer.actionSequence, layer.actionClips ?? [], localSec, {
            anchorM: layer.worldPosition,
            resolveTargetPointM: restPointResolver,
            resolvePivotPointM: (pivotId) => restPointResolver(layer.id, pivotId),
          })
        : null;
      if (actState) actionStates.set(layer.id, actState);
      const isProcedural = isProceduralForegroundAssembly(layer.assembly3d);
      const frame = isProcedural ? sharedFrameForLayer(beat.layers, layer) : undefined;
      const silhouetteSignature = isProcedural ? proceduralForegroundSignature(layer, silState, frame, beat.coordinateSpace, shadingCascade) : '';
      const glbState = isProcedural ? '' : uploadedGlbState(layer.glbDataUrl);
      const sig = isProcedural ? `${tierProfile.tier}|${silhouetteSignature}` : [layer.glbDataUrl ?? '', glbState, layer.castShadow3d, layer.glbClipName ?? '', layer.glbClipIndex ?? '', layer.glbClipMode ?? '', layer.glbClipSpeed ?? 1, JSON.stringify(layer.glbNodeOverrides ?? null), JSON.stringify(layer.gltfHeroRig ?? null), JSON.stringify(layer.shadingMode ?? null), JSON.stringify(layer.celConfig ?? null), JSON.stringify(layer.edgeStyle ?? null), JSON.stringify(layer.materialKeyframes ?? null), JSON.stringify(layer.cutaway3d ?? null), JSON.stringify(shadingCascade)].join('|');

      let entry = layerCache.get(layer.id);
      // v0.14.9 (Fix 1): a retained group returns to the scene without a rebuild.
      if (entry && entry.sig === sig && entry.group.parent !== layersGroup) {
        eng.dormantGroup.remove(entry.group);
        layersGroup.add(entry.group);
        if (eng.proceduralPool.get(sig) === entry.group) eng.proceduralPool.delete(sig);
      }
      if (!entry || entry.sig !== sig) {
        if (entry) {
          layersGroup.remove(entry.group);
          eng.gltfHeroHandles.get(layer.id)?.dispose();
          eng.gltfHeroHandles.delete(layer.id);
          // v0.15.03: a superseded procedural group parks in the content
          // pool (its signature may recur under another layer id/beat)
          // instead of being disposed and rebuilt at the next cut.
          if (entry.poolable) {
            entry.group.visible = false;
            eng.dormantGroup.add(entry.group);
            poolParkGroup(eng, entry.sig, entry.group);
          } else {
            disposeObject3dResources(entry.group);
          }
        }
        // G3: the Beat N+1 lookahead may have pre-built this exact group.
        const prewarm = eng.prewarmCache.get(layer.id);
        let built: THREE.Group;
        if (prewarm && prewarm.sig === sig) {
          built = prewarm.group;
          eng.prewarmCache.delete(layer.id);
        } else {
          // v0.15.03: content-addressed pool — an identical procedural group
          // parked by an earlier beat under a different layer id transfers
          // wholesale (compiled + uploaded) instead of a full rebuild.
          const pooled = isProcedural ? poolTakeGroup(eng, sig, layersGroup) : undefined;
          if (pooled) {
            built = pooled;
          } else {
            const buildStartedAt = performance.now();
            built = isProcedural
              ? withPreview3dTier(
                  { assetTier: tierProfile.assetTier, maxSwarmParticles: tierProfile.maxPreviewSwarmParticles, transmission: tierProfile.transmission, maxVertices: tierProfile.maxVertices },
                  () => buildProceduralForegroundGroup(layer, silState, frame, { coordinateSpace: beat.coordinateSpace, beatShading: shadingCascade.beat, skillShading: shadingCascade.skill })
                )
              : buildUploadedGlbGroup(layer.glbDataUrl, layer.castShadow3d);
            noteGroupBuild(cutStateRef.current, buildStartedAt);
          }
        }
        layersGroup.add(built);
        entry = { sig, group: built, poolable: isProcedural };
        layerCache.set(layer.id, entry);
        // v0.14.21: bind the CustomGlb hero rig once at build (boneMap →
        // rigMath, optional toon restyle + face3d); update runs per frame
        // after evaluateUploadedGlbMotion below.
        if (!isProcedural && isGltfHeroRigLayer(layer) && layer.gltfHeroRig) {
          const heroHandle = applyGltfHeroRig(built, layer.gltfHeroRig, {
            faceRig: layer.faceRig ?? rawLayer.faceRig,
            inkShortProfile: doc.inkShortProfile,
          });
          eng.gltfHeroHandles.set(layer.id, heroHandle);
        }
        // v0.14.11 (Fix B): hold the group out of the draw until its program
        // has linked — the outgoing beat keeps the frame until it does.
        eng.uncompiled.add(built);
        eng.compileQueue.push(built);
        scheduleCompileSlice(eng);
      }

      const timeWindow = resolveLayerTimeWindow(layer, beat.durationSec);
      const hasExplicitLifetime = layer.inSec !== undefined || layer.outSec !== undefined;
      const activeInWindow = !hasExplicitLifetime || isLayerActiveAt(layer, localSec, beat.durationSec);
      entry.group.visible = activeInWindow && (!isProcedural || layer.opacity > 0.001) && !eng.uncompiled.has(entry.group);
      if (!activeInWindow) continue;

      let worldX = ((layer.x - 50) / 50) * frustumHalfW;
      let worldY = ((50 - layer.y) / 50) * frustumHalfH;
      let worldZ = (layer.z / 140) * 0.8; // let: v0.17 PR4 action travel adds here

      let entranceScaleMul = 1;
      let extraRotZDeg = 0;
      const dur = Math.max(0.12, layer.entranceDurationSec ?? 0.55);
      if (isPlaying && layer.entrance !== 'none' && layer.entrance !== 'marqueeScroll') {
        const tRel = localSec - layerStartSec(layer);
        if (tRel <= 0) {
          entranceScaleMul = 0.001;
        } else {
          const hasCustomEasing = Boolean((layer.easing && layer.easing !== 'auto') || layer.easingBezier);
          const sp = hasCustomEasing
            ? evaluateLayerEasingCurve(layer.easing, tRel, dur, true, layer.easingBezier)
            : springEval(tRel * (0.55 / dur), {
                stiffness: layer.entrance === 'dropBounce' ? 185 : 225,
                damping: layer.entrance === 'dropBounce' ? 13.2 : 19,
              });
          if (layer.entrance === 'dropBounce') {
            worldY += (1 - sp) * (frustumHalfH * 1.25);
            entranceScaleMul = Math.max(0.15, 0.88 + 0.12 * sp);
          } else if (layer.entrance === 'slideDown') {
            worldY += (1 - sp) * (frustumHalfH * 0.95);
          } else if (layer.entrance === 'slideUp' || layer.entrance === 'wordBlurRise' || layer.entrance === 'editorialMaskSlide') {
            worldY -= (1 - sp) * (frustumHalfH * 0.85);
          } else if (layer.entrance === 'slideLeft') {
            worldX -= (1 - sp) * (frustumHalfW * 0.9);
          } else if (layer.entrance === 'slideRight') {
            worldX += (1 - sp) * (frustumHalfW * 0.9);
          } else if (layer.entrance === 'popSpring' || layer.entrance === 'scaleSnapLock' || layer.entrance === 'elasticPop') {
            const el =
              layer.entrance === 'elasticPop' && !hasCustomEasing
                ? evaluateLayerEasingCurve('elasticBounce', tRel, dur, true)
                : sp;
            entranceScaleMul = Math.max(0.05, 0.28 + 0.72 * el);
          }
        }
      }

      if (isPlaying) {
        const loopKind = layer.loopMotion ?? 'none';
        const loopSpd = layer.loopSpeed ?? 1.0;
        if (loopKind === 'floatIdle') {
          worldY += Math.sin(localSec * 2.4 * loopSpd) * 0.11;
        } else if (loopKind === 'pulseBreath') {
          entranceScaleMul *= 1 + Math.sin(localSec * 2.8 * loopSpd) * 0.045;
        } else if (loopKind === 'pendulumSway') {
          extraRotZDeg += Math.sin(localSec * 2.2 * loopSpd) * 4.0;
        }

        const exitKind =
          layer.exitAnimation && layer.exitAnimation !== 'none'
            ? layer.exitAnimation
            : beat.childExit ?? 'none';
        const exitEndSec = layer.outSec ?? beat.durationSec;
        const exitDur = hasExplicitLifetime
          ? timeWindow.exitDurationSec
          : Math.min(beat.durationSec * 0.48, Math.max(0.12, layer.exitDurationSec ?? 0.42));
        if (exitKind !== 'none' && exitEndSec > exitDur + 0.15 && localSec > exitEndSec - exitDur) {
          const eu = clamp((localSec - (exitEndSec - exitDur)) / exitDur, 0, 1);
          const eCurve = eu * eu * (3 - 2 * eu);
          if (exitKind === 'slideUpOut') {
            worldY += eCurve * frustumHalfH * 0.9;
          } else if (exitKind === 'slideDownOut') {
            worldY -= eCurve * frustumHalfH * 0.9;
          } else if (exitKind === 'zoomPopOut') {
            entranceScaleMul *= 1 + 0.32 * eCurve;
          }
          if (exitKind !== 'zoomPopOut') {
            entranceScaleMul *= Math.max(0.001, 1 - eCurve);
          }
        }
      }

      const baseScale = computeStage3dBaseScale(layer.widthPct, layer.scale, aspect) * entranceScaleMul;
      // v0.15.0 (\u00a7B.1/B.3): worldMeters layers place by authored meters via
      // the shared solver (identical in Stage and Export).
      const worldPlace = worldPrep ? resolveActorWorldPlacement(layer, beat, worldPrep, localSec) : null;
      // v0.17 PR4: pure actionSequence travel on the legacy path (the
      // worldMeters solver already carries offset + parabolic arc lift).
      if (!worldPlace && actState) {
        worldX += actState.offsetM[0];
        worldY += actState.offsetM[1] + actState.arcLiftM;
        worldZ += actState.offsetM[2];
      }
      if (worldPlace) {
        entry.group.position.set(worldPlace.position[0], worldPlace.position[1], worldPlace.position[2]);
        const ws = worldPlace.scale * entranceScaleMul;
        entry.group.scale.set(ws, ws * (layer.heightScale ?? 1), ws);
      } else {
        entry.group.position.set(worldX, worldY, worldZ);
        entry.group.scale.set(baseScale, baseScale * (layer.heightScale ?? 1), baseScale);
      }
      if (layer.castShadow3d && layer.opacity > 0.001 && (!split || !aboveIds.has(layer.id))) {
        minShadowBaseY = Math.min(minShadowBaseY, worldY - Math.max(0.65, baseScale * 0.92));
        sumShadowX += worldX;
        shadowCount += 1;
      }

      entry.group.rotation.set(
        THREE.MathUtils.degToRad(layer.rot3dX),
        THREE.MathUtils.degToRad(layer.rot3dY) + (actState?.yawRad ?? 0),
        THREE.MathUtils.degToRad(-(layer.rotationDeg + extraRotZDeg))
      );

      const effEnv = layerReflectionPreset(layer, doc.background);
      if (effEnv === 'physicalSky') physicalSkyNeeded = true;
      applyEnvironmentToGroup(entry.group, effEnv, layer.envIntensity ?? doc.background.envIntensity, resolveEnvBounce(doc.background, layer));
      if (isProcedural) updateProceduralForegroundGroup(entry.group, layer, localSec, { filmTimeSec: timeSec, bpm: doc.audio.bpm }, localProgress, doc.format.fps, actState);
      else {
        evaluateUploadedGlbMotion(entry.group, localSec, layer.spinSpeed, layer, localProgress, shadingCascade);
        // v0.14.21: hero-rig deltas compose over the mixer/clip pose (§4.8).
        const heroHandle = eng.gltfHeroHandles.get(layer.id);
        if (heroHandle) {
          const face = getCutoutFaceState(layer.faceRig ?? rawLayer.faceRig, localSec, resolveAudioLevelForLayer(doc, timeSec, rawLayer));
          heroHandle.update(localSec, { mouthShape: face.mouthShape, blink: face.blink });
        }
      }
    }


    // v0.17 PR4: live attachTo — targets ride their CURRENT matrices
    // (Pivot3D chains, explodeProgress, parent moveTo included). Runs after
    // every layer's placement/update so matrices are this-frame fresh.
    if (actionStates.size) {
      for (const [layerId, actState] of actionStates) {
        if (!actState.attach) continue;
        const entry = layerCache.get(layerId);
        const targetEntry = layerCache.get(actState.attach.targetId);
        if (!entry || !targetEntry) continue;
        const partId = actState.attach.partId ?? actState.attach.socketId;
        const targetObj = partId
          ? (targetEntry.group.getObjectByName(`group3d-part-${partId}`) ?? targetEntry.group.getObjectByName(`group3d-part-socket:${partId}`) ?? targetEntry.group.getObjectByName(partId) ?? targetEntry.group)
          : targetEntry.group;
        applyAttachPose(entry.group, targetObj, actState.attach.offsetM);
      }
    }
    // v0.17 PR4: FX emitters + surface decals — closed-form seeded sync
    // (one InstancedMesh per emitter; decals polygon-offset + cutaway-bound).
    syncBeatFxAndDecals({
      layers: beat.layers,
      resolveGroup: (id) => layerCache.get(id)?.group,
      resolveObject: (id, partId) => {
        const g = layerCache.get(id)?.group;
        if (!g) return null;
        return partId ? (g.getObjectByName(`group3d-part-${partId}`) ?? g.getObjectByName(`group3d-part-socket:${partId}`) ?? g.getObjectByName(partId) ?? g) : g;
      },
      timeSec: localSec,
      progress: localProgress,
      beatDurationSec: beat.durationSec ?? 4,
      fxStyleDefault: skillFxStyleDefault(doc),
    });
    layersGroup.userData.m2mScreenEdge = resolveScreenEdgeStyle(active3DLayers, shadingCascade.beat, shadingCascade.skill);

    // v0.17 PR3: worldPlane3d vector/rig2d layers host inside the scene —
    // synced every frame (texture ticks, billboards, removals on beat switch).
    const planeLayers = beat.layers.filter(isWorldPlaneLayer);
    const worldPlaneMeshes = syncWorldPlanes(layersGroup, planeLayers, {
      doc,
      camera: eng.fgCamera,
      timeSec,
      localSec,
      localProgress,
      beatDurationSec: beat.durationSec,
      docFps: doc.format.fps,
      fgAccent: palette.fgAccent,
      audioLevelForLayer: (l) => resolveAudioLevelForLayer(doc, timeSec, l),
    });
    const planeAboveIds = new Set(
      planeLayers.filter((l) => model3dRenderPlane(l, splitZ) === 'above2d').map((l) => l.id),
    );
    for (const rawLayer of rigLayers) {
      const layer = evaluateMotionLayer(rawLayer, localSec, beat.layers, new Set(), aspectRatioValue(doc.format.aspectRatio), resolveAudioLevelForLayer(doc, timeSec, rawLayer));
      const def = resolveRigDefinition(doc, layer.rig?.rigId ?? '');
      if (!def) continue;
      const colored = withRigColors(def, { body: layer.customColor && layer.colorTone === 'custom' ? layer.customColor : undefined });
      const sig = rigLayerSignature(colored, layer);
      let entry = layerCache.get(layer.id);
      // v0.14.9 (Fix 1): a retained group returns to the scene without a rebuild.
      if (entry && entry.sig === sig && entry.group.parent !== layersGroup) {
        eng.dormantGroup.remove(entry.group);
        layersGroup.add(entry.group);
      }
      if (!entry || entry.sig !== sig) {
        if (entry) {
          layersGroup.remove(entry.group);
          disposeObject3dResources(entry.group);
        }
        const rigBuildStartedAt = performance.now();
        const built = buildRigGroup3d(colored, layer.material3d);
        noteGroupBuild(cutStateRef.current, rigBuildStartedAt);
        layersGroup.add(built);
        entry = { sig, group: built };
        layerCache.set(layer.id, entry);
        // v0.14.11 (Fix B): hold the group out of the draw until its program
        // has linked — the outgoing beat keeps the frame until it does.
        eng.uncompiled.add(built);
        eng.compileQueue.push(built);
        scheduleCompileSlice(eng);
      }
      const hasExplicitLifetime = layer.inSec !== undefined || layer.outSec !== undefined;
      const activeInWindow = !hasExplicitLifetime || isLayerActiveAt(layer, localSec, beat.durationSec);
      entry.group.visible = activeInWindow && !eng.uncompiled.has(entry.group);
      if (!activeInWindow) continue;
      const worldX = ((layer.x - 50) / 50) * frustumHalfW;
      const worldY = ((50 - layer.y) / 50) * frustumHalfH;
      entry.group.position.set(worldX, worldY, (layer.z / 140) * 0.8);
      const baseScale = computeStage3dBaseScale(layer.widthPct, layer.scale, aspect, { portraitFit: true });
      entry.group.scale.set(baseScale, baseScale * (layer.heightScale ?? 1), baseScale);
      entry.group.rotation.set(THREE.MathUtils.degToRad(layer.rot3dX), THREE.MathUtils.degToRad(layer.rot3dY), THREE.MathUtils.degToRad(-layer.rotationDeg));
      const effEnv = layerReflectionPreset(layer, doc.background);
      if (effEnv === 'physicalSky') physicalSkyNeeded = true;
      applyEnvironmentToGroup(entry.group, effEnv, doc.background.envIntensity, resolveEnvBounce(doc.background));
      poseRigGroup3d(entry.group, colored, layer, isPlaying ? localSec : Math.max(0, localSec));
      if (layer.castShadow3d && layer.opacity > 0.001 && (!split || !aboveIds.has(layer.id))) {
        minShadowBaseY = Math.min(minShadowBaseY, worldY - Math.max(0.65, baseScale * 0.92));
        sumShadowX += worldX;
        shadowCount += 1;
      }
    }

    // Ink-Story-Shorts Phase 2: 2D cut-out billboard rigs. Same single module
    // as the export rig (`cutoutRig3d.ts`): build/cache here, pose per frame
    // with the Phase-1 viseme evaluator. Procedural ligne-claire parts draw
    // instantly; authored SVG/PNG parts swap in as `ready` settles. The cards
    // are unlit flat colour, so no environment is applied to them.
    for (const rawLayer of cutoutLayers) {
      const audioLevel = resolveAudioLevelForLayer(doc, timeSec, rawLayer);
      const layer = evaluateMotionLayer(rawLayer, localSec, beat.layers, new Set(), aspectRatioValue(doc.format.aspectRatio), audioLevel);
      const spec = layer.cutoutRig ?? rawLayer.cutoutRig;
      if (!spec) continue;
      const faceRig = layer.faceRig ?? rawLayer.faceRig;
      // v0.14.19 (Part 0.3): signature from the RAW layer — frame-stable, so
      // animated opacity/fades reuse the cached rig (opacity rides update()).
      const sig = cutoutLayerSignature(rawLayer, doc.inkShortProfile);
      let entry = layerCache.get(layer.id);
      if (entry && entry.sig === sig && entry.group.parent !== layersGroup) {
        eng.dormantGroup.remove(entry.group);
        layersGroup.add(entry.group);
      }
      if (!entry || entry.sig !== sig) {
        if (entry) {
          layersGroup.remove(entry.group);
          eng.cutoutHandles.get(layer.id)?.dispose();
          eng.cutoutHandles.delete(layer.id);
          disposeObject3dResources(entry.group);
        }
        const cutoutHandle = createCutoutRig3d(spec, {
          faceRig,
          inkShortProfile: doc.inkShortProfile,
          opacity: layer.opacity,
        });
        eng.cutoutHandles.set(layer.id, cutoutHandle);
        layersGroup.add(cutoutHandle.group);
        entry = { sig, group: cutoutHandle.group };
        layerCache.set(layer.id, entry);
        eng.uncompiled.add(cutoutHandle.group);
        eng.compileQueue.push(cutoutHandle.group);
        scheduleCompileSlice(eng);
      }
      const handle = eng.cutoutHandles.get(layer.id);
      if (!handle) continue;
      const hasExplicitLifetime = layer.inSec !== undefined || layer.outSec !== undefined;
      const activeInWindow = !hasExplicitLifetime || isLayerActiveAt(layer, localSec, beat.durationSec);
      entry.group.visible = activeInWindow && !eng.uncompiled.has(entry.group);
      if (!activeInWindow) continue;
      const worldX = ((layer.x - 50) / 50) * frustumHalfW;
      const worldY = ((50 - layer.y) / 50) * frustumHalfH;
      entry.group.position.set(worldX, worldY, (layer.z / 140) * 0.8);
      const baseScale = computeCutoutRigScale(layer.widthPct, layer.scale, frustumHalfW, spec.height ?? 1.75);
      entry.group.scale.set(baseScale, baseScale * (layer.heightScale ?? 1), baseScale);
      entry.group.rotation.set(THREE.MathUtils.degToRad(layer.rot3dX), THREE.MathUtils.degToRad(layer.rot3dY), THREE.MathUtils.degToRad(-layer.rotationDeg));
      const face = getCutoutFaceState(faceRig, localSec, audioLevel);
      handle.update(localSec, fgCamera, {
        mouthShape: face.mouthShape,
        blink: face.blink,
        walkPhase: cutoutWalkPhaseAt(spec, localSec),
        facing: spec.facing ? new THREE.Vector3(spec.facing[0], spec.facing[1], spec.facing[2]) : undefined,
        opacity: layer.opacity,
      });
    }

    // Layer 2 (v0.14.20): parametric 3D characters (`char3d.ts`) — the
    // identical pure builder/pose module as the export rig; lip-sync rides
    // the shared viseme evaluator, locomotion is closed-form in (spec, t).
    for (const rawLayer of char3dLayers) {
      const audioLevel = resolveAudioLevelForLayer(doc, timeSec, rawLayer);
      const layer = evaluateMotionLayer(rawLayer, localSec, beat.layers, new Set(), aspectRatioValue(doc.format.aspectRatio), audioLevel);
      const spec = layer.char3dRig ?? rawLayer.char3dRig;
      if (!spec) continue;
      const faceRig = layer.faceRig ?? rawLayer.faceRig;
      const sig = char3dLayerSignature(rawLayer, doc.inkShortProfile);
      let entry = layerCache.get(layer.id);
      if (entry && entry.sig === sig && entry.group.parent !== layersGroup) {
        eng.dormantGroup.remove(entry.group);
        layersGroup.add(entry.group);
      }
      if (!entry || entry.sig !== sig) {
        if (entry) {
          layersGroup.remove(entry.group);
          eng.char3dHandles.get(layer.id)?.dispose();
          eng.char3dHandles.delete(layer.id);
          disposeObject3dResources(entry.group);
        }
        const char3dHandle = createChar3dRig3d(spec, {
          faceRig,
          inkShortProfile: doc.inkShortProfile,
          opacity: layer.opacity,
        });
        eng.char3dHandles.set(layer.id, char3dHandle);
        layersGroup.add(char3dHandle.group);
        entry = { sig, group: char3dHandle.group };
        layerCache.set(layer.id, entry);
        eng.uncompiled.add(char3dHandle.group);
        eng.compileQueue.push(char3dHandle.group);
        scheduleCompileSlice(eng);
      }
      const handle = eng.char3dHandles.get(layer.id);
      if (!handle) continue;
      const hasExplicitLifetime = layer.inSec !== undefined || layer.outSec !== undefined;
      const activeInWindow = !hasExplicitLifetime || isLayerActiveAt(layer, localSec, beat.durationSec);
      entry.group.visible = activeInWindow && !eng.uncompiled.has(entry.group);
      if (!activeInWindow) continue;
      const worldX = ((layer.x - 50) / 50) * frustumHalfW;
      const worldY = ((50 - layer.y) / 50) * frustumHalfH;
      entry.group.position.set(worldX, worldY, (layer.z / 140) * 0.8);
      const baseScale = computeChar3dRigScale(layer.widthPct, layer.scale, frustumHalfW, char3dRigWidthMeters(spec));
      entry.group.scale.set(baseScale, baseScale * (layer.heightScale ?? 1), baseScale);
      entry.group.rotation.set(THREE.MathUtils.degToRad(layer.rot3dX), THREE.MathUtils.degToRad(layer.rot3dY), THREE.MathUtils.degToRad(-layer.rotationDeg));
      const effEnv = layerReflectionPreset(layer, doc.background);
      if (effEnv === 'physicalSky') physicalSkyNeeded = true;
      applyEnvironmentToGroup(entry.group, effEnv, doc.background.envIntensity, resolveEnvBounce(doc.background));
      const face = getCutoutFaceState(faceRig, localSec, audioLevel);
      handle.update(localSec, { mouthShape: face.mouthShape, blink: face.blink, opacity: layer.opacity });
      if (layer.castShadow3d && layer.opacity > 0.001 && (!split || !aboveIds.has(layer.id))) {
        minShadowBaseY = Math.min(minShadowBaseY, worldY - Math.max(0.65, baseScale * 0.92));
        sumShadowX += worldX;
        shadowCount += 1;
      }
    }

    // Layer 2 (v0.14.20): seeded ink atmosphere tied to the profile JSON —
    // rebuilt only when the profile changes, updated closed-form per frame.
    const inkProfile = doc.inkShortProfile;
    if (inkProfile && hasInkAtmosphere(inkProfile)) {
      const atmKey = JSON.stringify(inkProfile);
      if (!eng.inkAtmosphere || eng.inkAtmosphereKey !== atmKey) {
        eng.inkAtmosphere?.dispose();
        eng.inkAtmosphere?.group.removeFromParent();
        const atm = createInkAtmosphere3d(inkProfile, resolveInkLookPalette(inkProfile), {
          stageWidth: frustumHalfW * 2,
          stageHeight: frustumHalfH * 2,
        });
        layersGroup.add(atm.group);
        eng.inkAtmosphere = atm;
        eng.inkAtmosphereKey = atmKey;
      }
      eng.inkAtmosphere.update(localSec);
    } else if (eng.inkAtmosphere) {
      eng.inkAtmosphere.dispose();
      eng.inkAtmosphere.group.removeFromParent();
      eng.inkAtmosphere = undefined;
      eng.inkAtmosphereKey = undefined;
    }

    if (shadowCount > 0 && Number.isFinite(minShadowBaseY)) {
      shadowFloor.position.set(sumShadowX / shadowCount, minShadowBaseY, 0);
    } else {
      shadowFloor.position.set(0, -2.35, 0);
    }

    // v0.14.4 (G7): install/remove the shared physical-sky dome + studio rig.
    syncPhysicalSkyScenes({ background: bgScene, foreground: fgScene }, physicalSkyNeeded, () => {
      layersGroup.updateWorldMatrix(true, true);
      return new THREE.Box3().setFromObject(layersGroup);
    });

    const renderPass = (above: boolean, onlyIds?: ReadonlySet<string>): void => {
      const visibility = new Map<string, boolean>();
      if (split) for (const [id, entry] of layerCache) {
        visibility.set(id, entry.group.visible);
        if (active3DLayers.some((l) => l.id === id)) entry.group.visible = entry.group.visible && (above ? aboveIds.has(id) && (!onlyIds || onlyIds.has(id)) : !aboveIds.has(id));
        else if (above && (rigLayers.some((l) => l.id === id) || cutoutLayers.some((l) => l.id === id) || char3dLayers.some((l) => l.id === id))) entry.group.visible = false;
      }
      const planeVisibility = new Map<string, boolean>();
      if (split)
        for (const [id, mesh] of worldPlaneMeshes) {
          planeVisibility.set(id, mesh.visible);
          mesh.visible = mesh.visible && (above ? planeAboveIds.has(id) : !planeAboveIds.has(id));
        }
      const floorVisible = shadowFloor.visible;
      if (above) shadowFloor.visible = false;
      // Part 0.3 (W3-G0): the clear pass is explicit every frame. A stale
      // opaque silhouette clear (flashNegative / flatSilhouette) used to paint
      // an opaque wall straight over the physical-sky dome. The default clear
      // stays transparent so the dome owns the backdrop; only an explicit
      // silhouette state may go opaque.
      if (silState === 'flashNegative') renderer.setClearColor('#FFFFFF', 0.94);
      else if (silState === 'flatSilhouette') renderer.setClearColor('#05060A', 0.92);
      else renderer.setClearColor('#000000', 0);
      renderer.clear(true, true, true);
      if (!above && (worldOn || splatOn || skyOn)) { renderer.render(bgScene, bgCamera); renderer.clearDepth(); }
      fitDirectionalShadowFrustum(keyLight, layersGroup);
      renderForegroundPass(renderer, fgScene, fgCamera, tierProfile.ssao ? (doc.background.postFx?.ssao ?? 0) : 0, tierProfile.ssao ? (doc.background.postFx?.bloom ?? 0) : 0, doc.background.postFx?.bloomThreshold, heroBoundingRadius(layersGroup), layersGroup.userData.m2mScreenEdge ?? null);
      if (above) shadowFloor.visible = floorVisible;
      if (split) for (const [id, wasVisible] of visibility) {
        const entry = layerCache.get(id);
        if (entry) entry.group.visible = wasVisible;
      }
      for (const [id, wasVisible] of planeVisibility) {
        const mesh = worldPlaneMeshes.get(id);
        if (mesh) mesh.visible = wasVisible;
      }
    };

    // v0.14.11 (Fix B): swap only when nothing is still linking. Until then
    // the outgoing beat stays on screen (the prior frame) and the incoming
    // groups stay invisible, so no frame ever blocks on a synchronous compile.
    flushPendingRetention(eng, layerCache, layersGroup, eng.dormantGroup);

    // Pass 1: Render 3D Background World (if active), then clear depth buffer so it NEVER slices foreground 3D!
    // The background pass runs for a 3D world family or a splat background. Both gate on the normal silhouette state.
    const worldOn = doc.background.family === 'threeWorld' && silState === 'normal';
    const splatOn = Boolean(doc.background.splatBackground) && silState === 'normal';
    const skyOn = physicalSkyNeeded && silState === 'normal';
    splatBgGroup.visible = splatOn;
    if (worldOn) {
      worldBgGroup.visible = true;
      buildAndUpdateInstancedWorld(worldBgGroup, doc.background.preset, timeSec, palette);
    } else {
      worldBgGroup.visible = false;
    }
    if (split && aboveCanvas?.current) {
      const target = aboveCanvas.current;
      const source = renderer.domElement;
      if (target.width !== source.width || target.height !== source.height) { target.width = source.width; target.height = source.height; }
      const ctx = target.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, target.width, target.height);
        const shadowPlan = above3dShadowPlan(active3DLayers, splitZ, palette.fgAccent);
        const scale = (Math.min(width, height) / 100 / 3.8) * (source.width / Math.max(1, width));
        composeAbove3dPass(ctx, () => { renderPass(true); return source; }, (ids) => { renderPass(true, new Set(ids)); return source; }, shadowPlan, scale);
      }
      if (silState === 'flashNegative') renderer.setClearColor('#FFFFFF', 0.94); else if (silState === 'flatSilhouette') renderer.setClearColor('#05060A', 0.92); else renderer.setClearColor('#000000', 0);
    } else if (aboveCanvas?.current) { const target = aboveCanvas.current; target.getContext('2d')?.clearRect(0, 0, target.width, target.height); }
    renderPass(false);

    // v0.17 PR3: pinTo3d poses from the live animated matrices (post-update,
    // same frame the 3D pass rendered) — identical math to MP4 export.
    if (pinFrameCbRef.current && beat.layers.some((l) => l.pinTo3d)) {
      pinFrameCbRef.current(
        computePinFramePoses({
          layers: beat.layers,
          camera: eng.fgCamera,
          timeSec,
          resolveObject: (targetId, partId) => {
            const entry = layerCache.get(targetId);
            if (!entry) return null;
            return partId ? findPartObject(entry.group, partId) : entry.group;
          },
          occluders: layersGroup.children,
        }),
      );
    }

    const frameMs = Number((performance.now() - t0).toFixed(2));
    // v0.14.9 (Fix 1c): anything over 250 ms means the render fell behind the
    // transport (audio kept playing). Record it, tell the driver, and let the
    // loop re-derive from the live playhead on the very next frame.
    if (frameMs > FRAME_STALL_MS) {
      eng.frameStalls += 1;
      eng.lastStallMs = frameMs;
      stallNoticeRef.current = { frameMs, timeSec, stalls: eng.frameStalls };
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('m2m:frame-stall', { detail: { frameMs, timeSec, stalls: eng.frameStalls } })
        );
      }
    }
    sampleCounterRef.current += 1;
    // Wave 3B (W3-G3): frame-time distribution + GPU resource counters.
    // v0.14.11 (Fix A): the window is SCOPED to the active beat. v0.14.9 kept a
    // session-wide max, so one 14.5 s beat-cut hitch latched `frameMaxMs` (and
    // its `3D beat-cut hitch exceeded budget` warning) across every clean
    // 2.2 ms frame that followed for the rest of the session.
    const stats = frameStatsRef.current;
    if (stats.beatId !== beat.id) {
      stats.beatId = beat.id;
      stats.samples = [];
      stats.maxMs = 0;
    }
    const isColdOpenFrame = stats.frame0Ms === null;
    if (isColdOpenFrame) stats.frame0Ms = frameMs;
    // v0.15.01: cold-open Frame 0 (session-first frame; compile/PMREM
    // warm-up) never enters the rolling playback window or the beat max —
    // it previously poisoned `frameMaxMs` for ~120 samples, firing false
    // `3D beat-cut hitch exceeded budget` warnings on healthy frames.
    if (!isColdOpenFrame) {
      if (frameMs > stats.maxMs) stats.maxMs = frameMs;
      stats.samples.push(frameMs);
      if (stats.samples.length > FRAME_SAMPLE_WINDOW) {
        stats.samples.shift();
      }
    }
    const sampleTelemetry = (cutBreakdownMs?: CutBreakdownMs) => {
      const sorted = [...stats.samples].sort((a, b) => a - b);
      const at = (q: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : frameMs);
      onFrameSample?.(frameMs, renderer.info.render.calls, renderer.info.render.triangles, {
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        frame0Ms: stats.frame0Ms ?? frameMs,
        frameP50Ms: at(0.5),
        frameP95Ms: at(0.95),
        // Worst frame of the CURRENT beat's window — never a session latch.
        frameMaxMs: sorted.length ? sorted[sorted.length - 1] : frameMs,
        cutBreakdownMs,
      });
    };
    // v0.14.11 (Fix A): one breakdown per activation, plus one more if a later
    // frame in the same beat blows 100 ms.
    const cut = cutStateRef.current;
    let cutEmittedThisFrame = false;
    if (onFrameSample && cut && cut.beatId === beat.id) {
      if (cut.firstRenderMs === null) cut.firstRenderMs = frameMs;
      if (cut.firstBuildAt !== null) cut.workerWaitMs = Math.max(0, cut.firstBuildAt - cut.startedAt);
      const breakdown = (): CutBreakdownMs => ({
        workerWaitMs: round1(cut.workerWaitMs),
        groupBuildMs: round1(cut.groupBuildMs),
        pmremBakeMs: round1(cut.pmremBakeMs),
        compileAsyncMs: round1(cut.compileAsyncMs),
        firstRenderMs: round1(cut.firstRenderMs ?? frameMs),
        textureDelta: renderer.info.memory.textures - cut.texturesAtCut,
        envKey: cut.envKey,
      });
      if (!cut.emitted) {
        sampleTelemetry(breakdown());
        cut.emitted = true;
        cutEmittedThisFrame = true;
        if (frameMs > 100) cut.emittedSlow = true;
      } else if (!cut.emittedSlow && frameMs > 100) {
        sampleTelemetry(breakdown());
        cutEmittedThisFrame = true;
        cut.emittedSlow = true;
      }
    }
    if (!cutEmittedThisFrame && onFrameSample && sampleCounterRef.current % 45 === 1) {
      sampleTelemetry();
    }
  }, [
    assetRevision,
    doc,
    width,
    height,
    onFrameSample,
    contextLost,
    engineRevision,
    perfTick,
    freeOrbit,
    orbitTick,
    aboveCanvas,
    reflectionEnv,
    reflectionKey,
  ]);

  // G4: React-driven frames while paused/scrubbing, in jsdom tests, and for
  // players without an external clock (showcase hero keeps its own prop path).
  useEffect(() => {
    if (isPlaying && externalClock && !isJsdomStage) return;
    runSync({ timeSec, localSec, localProgress, isPlaying, camPitchDeg, camYawDeg, camRollDeg, camZoom, beat });
  }, [runSync, isPlaying, externalClock, timeSec, localSec, localProgress, camPitchDeg, camYawDeg, camRollDeg, camZoom, beat]);

  // G4: imperative 60 Hz frame loop — reads the external playhead clock and
  // renders three directly, with ZERO React setState per frame during playback.
  useEffect(() => {
    if (!isPlaying || !externalClock || isJsdomStage) return;
    let raf = 0;
    const clock = externalClock;
    const loop = () => {
      const t = posterizedPlayhead(clock.timeSec, doc.format.posterizeFps);
      const f = deriveMotionFrame(doc, t);
      runSync({
        timeSec: t,
        localSec: f.localSec,
        localProgress: f.localProgress,
        isPlaying: true,
        camPitchDeg: f.camPitch,
        camYawDeg: f.camYaw,
        camRollDeg: f.camRoll,
        camZoom: f.camZoom,
        beat: f.beat,
      });
      // v0.14.9 (Fix 1c): if that frame blew the 250 ms budget the transport
      // kept running — re-derive from the LIVE playhead right now so the
      // screen catches up to the audio instead of showing a stale frame.
      if (stallNoticeRef.current) {
        stallNoticeRef.current = null;
        const t2 = posterizedPlayhead(clock.timeSec, doc.format.posterizeFps);
        if (t2 !== t) {
          const f2 = deriveMotionFrame(doc, t2);
          runSync({
            timeSec: t2,
            localSec: f2.localSec,
            localProgress: f2.localProgress,
            isPlaying: true,
            camPitchDeg: f2.camPitch,
            camYawDeg: f2.camYaw,
            camRollDeg: f2.camRoll,
            camZoom: f2.camZoom,
            beat: f2.beat,
          });
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, externalClock, runSync, doc]);

  useEffect(() => {
    const controls = orbitControlsRef.current;
    if (!controls) return;
    controls.enabled = freeOrbit;
    if (freeOrbit) {
      controls.target.set(0, 0, 0);
      controls.update();
    }
  }, [freeOrbit]);

  // The pooled canvas is imperative — mirror the React-driven interaction styles.
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    c.style.pointerEvents = freeOrbit ? 'auto' : 'none';
    c.style.cursor = freeOrbit ? 'grab' : '';
  }, [freeOrbit]);

  return (
    <>
      <div
        ref={hostRef}
        aria-hidden
        style={{ position: 'absolute', inset: 0, zIndex: 2, width: '100%', height: '100%', pointerEvents: 'none' }}
      />
      {contextLost && (
        <div
          style={{
            position: 'absolute',
            bottom: '10px',
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '4px 10px',
            borderRadius: '999px',
            background: 'rgba(15, 23, 42, 0.85)',
            color: '#F8FAFC',
            fontSize: '11px',
            pointerEvents: 'none',
            zIndex: 1001,
          }}
        >
          Recovering WebGL 3D context…
        </div>
      )}
    </>
  );
};
