import { foregroundSplitZ, hasAbove3dLayers, layerIn3dPass } from './renderPlanes3d';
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
import { buildRigGroup3d, isRig3dLayer, poseRigGroup3d, rigLayerSignature } from './rigStage3d';
import { resolveRigDefinition, withRigColors } from '../../ai/rigLibrary';
import { buildAndUpdateInstancedWorld } from './instancedWorlds3d';
import { isSettleSwarmLayer, prepareSettleBake } from './physicsSettle3d';
import { takeWasmFallbackWarnings } from './wasmFallback';
import { showAppToast } from '../../shell/appToast';
import { acquireStudioEnvRT, applyEnvironmentToGroup, disposeProceduralEnvMaps, envIntensityValue, getProceduralStudioEnvMap, layerReflectionPreset, reflectionEnvKey, releaseStudioEnvRTs, resolveEnvBounce, resolveReflectionEnv, resolveSilhouetteState, syncPhysicalSkyScenes, type ReflectionEnvPreset } from './materials3d';
import { ORBIT_RADIUS, computeStage3dBaseScale, createShadowCatcherFloor, filmProgressAt, fitDirectionalShadowFrustum, heroBoundingRadius, resolveCameraPose, resolveCameraTarget, resolveEffectiveFloorMode, isFlatCeramicLayer, resolveLightingRig } from './sceneRig3d';
import { focalVerticalFovDeg } from '../cameraEvaluator';
import { cameraWantsMacroFrustum, resolveCameraPlanes } from '../macroCamera3d';
import { evaluateCameraAt, snapshotFromObjects, type CameraClearanceIssue } from '../cameraRigV2';
import { releaseSurfaceTextureCache, setSurfaceTextureAnisotropy } from './surfaceDetail3d';
import { planBeatCutRetention } from './layerRetention';
import { resolveCameraRefWorld, resolveCameraSpaceMatrix, resolveCameraStopList, resolveRefWorldData } from './cameraStops3d';
import { buildProceduralForegroundGroup, isProceduralForegroundAssembly, proceduralForegroundSignature, sharedFrameForLayer, updateProceduralForegroundGroup, withPreview3dTier } from './proceduralForeground3d';
import { resolveAudioLevelForLayer } from '../../audio/audioReactiveLevels';
import { disposeSsao, renderForegroundPass } from './ssao3d';
import { disposeObject3dResources } from './dispose3d';
import { getChromePerfPreference, getChromeTierProfile, onChromePerfPreferenceChange, probeWebGlCapabilities, resolveChromePerfTier } from '../chromePerfTier';
import { deriveMotionFrame, posterizedPlayhead } from '../playbackFrame';
import { compileParametric, preloadParametricScripts } from '../../parametric/sceneBridge';
import { applyToneMapping } from './toneMapping3d';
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
    layerCache: Map<string, { sig: string; group: THREE.Group }>;
    /**
     * v0.14.9 (Fix 1): outgoing beat groups live HERE instead of being
     * `.dispose()`d on every cut. The group is detached from the scene (so it
     * never pollutes bounds/shadow frustums) but keeps its geometry,
     * materials and COMPILED programs — a cut is then a `visible` toggle.
     */
    dormantGroup: THREE.Group;
    /** G3: Beat N+1 pre-built groups awaiting the cut (moved into layerCache on hit). */
    prewarmCache: Map<string, { sig: string; group: THREE.Group }>;
    /** Frames that blew the 250 ms stall budget since mount (Fix 1c). */
    frameStalls: number;
    lastStallMs: number;
    /** v0.14.9 (Fix 1): groups awaiting an off-thread compileAsync slice. */
    compileQueue: THREE.Object3D[];
    compileScheduled: boolean;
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
    const done = () => scheduleCompileSlice(eng);
    try {
      if (typeof renderer.compileAsync === 'function') {
        void renderer.compileAsync(next, eng.fgCamera).catch(() => undefined).finally(done);
        return;
      }
      renderer.compile(next, eng.fgCamera);
    } catch {
      // non-fatal: the group compiles on first draw
    }
    done();
  };
  const ric = typeof requestIdleCallback === 'function' ? requestIdleCallback : null;
  if (ric) ric(run, { timeout: 500 });
  else setTimeout(run, 32);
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
    if (beat.backgroundOverride) add({ ...doc.background, ...beat.backgroundOverride });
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
    }
  ) => void;
  /** v0.12.12 Part 1.1: non-fatal WASM fallback notices (splat/physics) forwarded to diagnostics. */
  onWasmFallback?: (message: string) => void;
  /** Wave 3C (W3-G5): `clearance()` linter hits, forwarded to diagnostics. */
  onCameraCollision?: (issues: CameraClearanceIssue[]) => void;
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
  onFrameSample,
  onWasmFallback,
  onCameraCollision,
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
  const frameStatsRef = useRef<{ frame0Ms: number | null; samples: number[]; maxMs: number }>({
    frame0Ms: null,
    samples: [],
    maxMs: 0,
  });
  /** v0.14.9 (Fix 1c): last >250 ms stall, consumed by the loop for a resync. */
  const stallNoticeRef = useRef<{ frameMs: number; timeSec: number; stalls: number } | null>(null);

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
        const sig = `${tierProfile.tier}|${proceduralForegroundSignature(layer, 'normal', frame)}`;
        const built = withPreview3dTier(
          { assetTier: tierProfile.assetTier, maxSwarmParticles: tierProfile.maxPreviewSwarmParticles, transmission: tierProfile.transmission, maxVertices: tierProfile.maxVertices },
          () => buildProceduralForegroundGroup(layer, 'normal', frame)
        );
        eng.prewarmCache.set(layer.id, { sig, group: built });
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
    void preloadParametricScripts(doc).catch(() => undefined);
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
  /**
   * v0.14.9 (Fix 1b): pre-bake EVERY envPreset the document can ask for the
   * moment the project opens. Baking lazily at each cut is what produced the
   * `textures` 10 -> 14 -> 17 -> 20 jumps (and the stall that came with them).
   */
  useEffect(() => {
    if (contextLost) return;
    const eng = engineRef.current;
    if (!eng) return;
    const presets = collectDocumentEnvPresets(doc);
    if (presets.length < 2) return;
    let cancelled = false;
    const bake = () => {
      if (cancelled) return;
      for (const { preset, background } of presets) {
        try {
          acquireEnvRT(eng.renderer, reflectionEnvKey(preset, background), preset, background);
        } catch {
          // non-fatal: an unbaked preset still warms on first use
        }
      }
    };
    const ric = typeof requestIdleCallback === 'function' ? requestIdleCallback : null;
    if (ric) {
      const id = ric(bake, { timeout: 2000 });
      return () => {
        cancelled = true;
        cancelIdleCallback(id);
      };
    }
    const id = window.setTimeout(bake, 64);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [doc, contextLost, engineRevision]);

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

    const layerCache = new Map<string, { sig: string; group: THREE.Group }>();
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
      dormantGroup,
      prewarmCache: new Map<string, { sig: string; group: THREE.Group }>(),
      frameStalls: 0,
      lastStallMs: 0,
      compileQueue: [],
      compileScheduled: false,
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
      // v0.14.9 (Fix 1): retained (dormant) groups are released with the stage.
      for (const child of [...dormantGroup.children]) {
        dormantGroup.remove(child);
        disposeObject3dResources(child);
      }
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
          pooledGl = null;
        }
        // else: keep the live context + compiled programs for the next mount.
      } else {
        renderer.dispose(); // unpooled (concurrent) context
        releaseSurfaceTextureCache();
      }
    };
  }, [engineRevision]);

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
      const nextEnvRT = acquireEnvRT(eng.renderer, reflectionKey, reflectionEnv, doc.background);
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
    const planes = resolveCameraPlanes(filmStopsActive ? doc.camera3dPath : beat.camera, macroActive);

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
    keyLight.intensity = lighting.keyIntensity;
    // Phase 2c fidelity knobs (first model3d layer wins; defaults = legacy).
    const fidLayer = beat.layers.find((l) => l.kind === 'model3d' && (l.exposure3d !== undefined || l.keyLightIntensity3d !== undefined || l.shadowSoftness3d !== undefined));
    applyToneMapping(renderer, doc.background, fidLayer?.exposure3d);
    if (fidLayer?.keyLightIntensity3d !== undefined) keyLight.intensity = fidLayer.keyLightIntensity3d;
    keyLight.shadow.radius = fidLayer?.shadowSoftness3d ?? 1;
    keyLight.position.set(lighting.keyPosition[0], lighting.keyPosition[1], lighting.keyPosition[2]);
    rimLight.intensity = lighting.rimIntensity;
    rimLight.color.set(lighting.rimTint === 'accent' ? palette.fgAccent : palette.fgAccent2);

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
    const rigLayers = beat.layers.filter(isRig3dLayer);
    const activeIds = new Set([...active3DLayers.map((l) => l.id), ...rigLayers.map((l) => l.id)]);

    // v0.14.4 (G7): effective physical-sky env at document or layer level.
    let physicalSkyNeeded = reflectionEnv === 'physicalSky';

    // v0.14.9 (Fix 1): a cut must NOT dispose the outgoing beat. Telemetry
    // showed `geometries` 13 -> 6 across cuts and a 13.5 s B1->B2 stall while
    // WebAudio kept playing — every group was torn down and rebuilt (and its
    // shaders recompiled) mid-cut. Retain instead: park the group outside the
    // scene and flip it back on when its beat returns.
    const retention = planBeatCutRetention(layerCache.keys(), activeIds);
    for (const id of retention.detach) {
      const entry = layerCache.get(id);
      if (!entry) continue;
      if (entry.group.parent !== eng.dormantGroup) {
        layersGroup.remove(entry.group);
        entry.group.visible = false;
        eng.dormantGroup.add(entry.group);
      }
    }
    // `dispose` is empty for a plain cut — it only ever fills on unmount.
    for (const id of retention.dispose) {
      const entry = layerCache.get(id);
      if (!entry) continue;
      layersGroup.remove(entry.group);
      eng.dormantGroup.remove(entry.group);
      disposeObject3dResources(entry.group);
      layerCache.delete(id);
    }

    const floorMode = resolveEffectiveFloorMode(doc.background);
    shadowFloor.visible =
      floorMode !== 'none' &&
      [...active3DLayers.filter((l) => !split || !aboveIds.has(l.id)), ...rigLayers].some((l) => l.castShadow3d && l.opacity > 0.001) &&
      silState === 'normal';
    (shadowFloor.material as THREE.ShadowMaterial).opacity =
      floorMode === 'reflectiveStudio' ? (palette.isDarkStage ? 0.22 : 0.18) : palette.isDarkStage ? 0.16 : 0.13;
    let minShadowBaseY = Infinity;
    let sumShadowX = 0;
    let shadowCount = 0;

    for (const rawLayer of active3DLayers) {
      const layer = evaluateMotionLayer(rawLayer, localSec, beat.layers, new Set(), aspectRatioValue(doc.format.aspectRatio), resolveAudioLevelForLayer(doc, timeSec, rawLayer));
      const isProcedural = isProceduralForegroundAssembly(layer.assembly3d);
      const frame = isProcedural ? sharedFrameForLayer(beat.layers, layer) : undefined;
      const silhouetteSignature = isProcedural ? proceduralForegroundSignature(layer, silState, frame) : '';
      const glbState = isProcedural ? '' : uploadedGlbState(layer.glbDataUrl);
      const sig = isProcedural ? `${tierProfile.tier}|${silhouetteSignature}` : [layer.glbDataUrl ?? '', glbState, layer.castShadow3d, layer.glbClipName ?? '', layer.glbClipIndex ?? '', layer.glbClipMode ?? '', layer.glbClipSpeed ?? 1, JSON.stringify(layer.glbNodeOverrides ?? null)].join('|');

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
        // G3: the Beat N+1 lookahead may have pre-built this exact group.
        const prewarm = eng.prewarmCache.get(layer.id);
        let built: THREE.Group;
        if (prewarm && prewarm.sig === sig) {
          built = prewarm.group;
          eng.prewarmCache.delete(layer.id);
        } else {
          built = isProcedural
            ? withPreview3dTier(
                { assetTier: tierProfile.assetTier, maxSwarmParticles: tierProfile.maxPreviewSwarmParticles, transmission: tierProfile.transmission, maxVertices: tierProfile.maxVertices },
                () => buildProceduralForegroundGroup(layer, silState, frame)
              )
            : buildUploadedGlbGroup(layer.glbDataUrl, layer.castShadow3d);
        }
        layersGroup.add(built);
        entry = { sig, group: built };
        layerCache.set(layer.id, entry);
        // v0.14.9 (Fix 1): warm the new group in an idle slice so the cut
        // never blocks on a synchronous full-scene compile.
        eng.compileQueue.push(built);
        scheduleCompileSlice(eng);
      }

      const timeWindow = resolveLayerTimeWindow(layer, beat.durationSec);
      const hasExplicitLifetime = layer.inSec !== undefined || layer.outSec !== undefined;
      const activeInWindow = !hasExplicitLifetime || isLayerActiveAt(layer, localSec, beat.durationSec);
      entry.group.visible = activeInWindow && (!isProcedural || layer.opacity > 0.001);
      if (!activeInWindow) continue;

      let worldX = ((layer.x - 50) / 50) * frustumHalfW;
      let worldY = ((50 - layer.y) / 50) * frustumHalfH;
      const worldZ = (layer.z / 140) * 0.8;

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

      entry.group.position.set(worldX, worldY, worldZ);

      const baseScale = computeStage3dBaseScale(layer.widthPct, layer.scale, aspect) * entranceScaleMul;
      entry.group.scale.set(baseScale, baseScale * (layer.heightScale ?? 1), baseScale);
      if (layer.castShadow3d && layer.opacity > 0.001 && (!split || !aboveIds.has(layer.id))) {
        minShadowBaseY = Math.min(minShadowBaseY, worldY - Math.max(0.65, baseScale * 0.92));
        sumShadowX += worldX;
        shadowCount += 1;
      }

      entry.group.rotation.set(
        THREE.MathUtils.degToRad(layer.rot3dX),
        THREE.MathUtils.degToRad(layer.rot3dY),
        THREE.MathUtils.degToRad(-(layer.rotationDeg + extraRotZDeg))
      );

      const effEnv = layerReflectionPreset(layer, doc.background);
      if (effEnv === 'physicalSky') physicalSkyNeeded = true;
      applyEnvironmentToGroup(entry.group, effEnv, layer.envIntensity ?? doc.background.envIntensity, resolveEnvBounce(doc.background, layer));
      if (isProcedural) updateProceduralForegroundGroup(entry.group, layer, localSec, { filmTimeSec: timeSec, bpm: doc.audio.bpm }, localProgress);
      else evaluateUploadedGlbMotion(entry.group, localSec, layer.spinSpeed, layer);
    }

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
        const built = buildRigGroup3d(colored, layer.material3d);
        layersGroup.add(built);
        entry = { sig, group: built };
        layerCache.set(layer.id, entry);
        // v0.14.9 (Fix 1): warm the new group in an idle slice so the cut
        // never blocks on a synchronous full-scene compile.
        eng.compileQueue.push(built);
        scheduleCompileSlice(eng);
      }
      const hasExplicitLifetime = layer.inSec !== undefined || layer.outSec !== undefined;
      const activeInWindow = !hasExplicitLifetime || isLayerActiveAt(layer, localSec, beat.durationSec);
      entry.group.visible = activeInWindow;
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
        else if (above && rigLayers.some((l) => l.id === id)) entry.group.visible = false;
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
      renderForegroundPass(renderer, fgScene, fgCamera, tierProfile.ssao ? (doc.background.postFx?.ssao ?? 0) : 0, tierProfile.ssao ? (doc.background.postFx?.bloom ?? 0) : 0, doc.background.postFx?.bloomThreshold, heroBoundingRadius(layersGroup));
      if (above) shadowFloor.visible = floorVisible;
      if (split) for (const [id, wasVisible] of visibility) {
        const entry = layerCache.get(id);
        if (entry) entry.group.visible = wasVisible;
      }
    };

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
    if (frameStatsRef.current.frame0Ms === null) frameStatsRef.current.frame0Ms = frameMs;
    if (frameMs > frameStatsRef.current.maxMs) frameStatsRef.current.maxMs = frameMs;
    frameStatsRef.current.samples.push(frameMs);
    if (frameStatsRef.current.samples.length > FRAME_SAMPLE_WINDOW) {
      frameStatsRef.current.samples.shift();
    }
    if (onFrameSample && sampleCounterRef.current % 45 === 1) {
      const stats = frameStatsRef.current;
      const sorted = [...stats.samples].sort((a, b) => a - b);
      const at = (q: number) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : frameMs;
      onFrameSample(frameMs, renderer.info.render.calls, renderer.info.render.triangles, {
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        frame0Ms: stats.frame0Ms ?? frameMs,
        frameP50Ms: at(0.5),
        frameP95Ms: at(0.95),
        // Session-wide max (not the 120-frame window) so a one-off beat-cut
        // hitch is still reported after the window has scrolled past it.
        frameMaxMs: Math.max(frameStatsRef.current.maxMs, sorted.length ? sorted[sorted.length - 1] : frameMs),
      });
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
