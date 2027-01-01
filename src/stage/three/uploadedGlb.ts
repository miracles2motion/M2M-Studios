import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { GlbNodeOverride } from '../../types/motionDoc';
import { applyGlbNodeOverrides } from './glbNodes';
import { layerHasShadingSurface, type ShadingCascadeInputs } from './shading3d';

interface CachedGlbEntry {
  wrapper: THREE.Group;
  animations: THREE.AnimationClip[];
}

const glbCache = new Map<string, CachedGlbEntry>();
const glbLoads = new Map<string, Promise<void>>();
const glbFailures = new Set<string>();

export function uploadedGlbState(url = ''): string {
  return glbCache.has(url) ? 'ready' : glbFailures.has(url) ? 'failed' : 'loading';
}

/** Loads only a human-supplied GLB; there are no procedural foreground prop fallbacks. */
export function preloadUserGlb(url: string): Promise<void> {
  if (glbCache.has(url)) return Promise.resolve();
  const pending = glbLoads.get(url);
  if (pending) return pending;

  const load = new GLTFLoader()
    .loadAsync(url)
    .then((gltf) => {
      const root = gltf.scene;
      const bounds = new THREE.Box3().setFromObject(root);
      const center = bounds.getCenter(new THREE.Vector3());
      const size = bounds.getSize(new THREE.Vector3());
      root.position.sub(center);
      const wrapper = new THREE.Group();
      wrapper.add(root);
      wrapper.scale.setScalar(1.85 / Math.max(0.001, size.x, size.y, size.z));
      glbCache.set(url, { wrapper, animations: gltf.animations ?? [] });
      glbFailures.delete(url);
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('m2m:glb-ready'));
    })
    .catch((error) => {
      glbFailures.add(url);
      throw new Error(`The uploaded GLB could not be loaded: ${error instanceof Error ? error.message : 'invalid model'}`);
    })
    .finally(() => glbLoads.delete(url));

  glbLoads.set(url, load);
  return load;
}

/** SkeletonUtils clones objects, but its material references are shared. Isolate per layer/renderer while keeping textures and geometry cache-owned. */
export function isolateUploadedGlbMaterials(model: THREE.Object3D): void {
  const materials = new Map<THREE.Material, THREE.Material>();
  const cloneMaterial = (source: THREE.Material): THREE.Material => {
    let copy = materials.get(source);
    if (!copy) {
      copy = source.clone();
      copy.userData = { ...source.userData, sharedMaterial: false };
      materials.set(source, copy);
    }
    return copy;
  };
  model.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.userData.sharedGeometry = true;
    if (Array.isArray(mesh.material)) mesh.material = mesh.material.map(cloneMaterial);
    else if (mesh.material) mesh.material = cloneMaterial(mesh.material);
  });
}

export function buildUploadedGlbGroup(glbDataUrl: string | undefined, castShadow = true): THREE.Group {
  const group = new THREE.Group();
  if (!glbDataUrl) return group;

  const cached = glbCache.get(glbDataUrl);
  if (!cached) {
    if (!glbFailures.has(glbDataUrl)) void preloadUserGlb(glbDataUrl).catch(() => undefined);
    return group;
  }

  const model = SkeletonUtils.clone(cached.wrapper) as THREE.Group;
  isolateUploadedGlbMaterials(model);
  model.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = castShadow;
  });
  group.add(model);
  group.userData.animations = cached.animations;
  group.userData.animatedModel = model;
  return group;
}

/** Phase 2 (v0.13.6) clip + node controls carried from the (evaluated) layer. */
export interface UploadedGlbLayerControls {
  glbClipName?: string;
  glbClipIndex?: number;
  glbClipProgress?: number;
  glbClipMode?: 'keyframed' | 'playOnce' | 'loop' | 'pingPong';
  glbClipSpeed?: number;
  glbNodeOverrides?: readonly GlbNodeOverride[];
  explodeProgress?: number;
  // v0.17 PR2: layer shading rung (full StageLayer satisfies this structurally).
  shadingMode?: import('../../types/motionDoc').ShadingMode;
  celConfig?: import('../../types/motionDoc').CelShadingConfig;
  edgeStyle?: import('../../types/motionDoc').EdgeStyle;
  materialKeyframes?: readonly import('../../types/motionDoc').MaterialKeyframe[];
  cutaway3d?: import('../../types/motionDoc').Cutaway3d;
}

/** Clip selection: authored name → authored index → legacy animations[0]. */
function selectGlbClip(animations: THREE.AnimationClip[], name?: string, index?: number): THREE.AnimationClip {
  if (name) {
    const byName = animations.find((clip) => clip.name === name);
    if (byName) return byName;
  }
  if (index !== undefined && index >= 0 && index < animations.length) return animations[index];
  return animations[0];
}

function positiveMod(x: number, m: number): number {
  return ((x % m) + m) % m;
}

/**
 * Deterministic GLB evaluation (proposal 5.1 + 5.2). The mixer is seeked with
 * ABSOLUTE time (`mixer.setTime`) — never delta-accumulated — and node
 * overrides are recomputed from cached rest transforms, so forward scrub,
 * reverse recoupling (progress 1 → 0), Storyboard PNG and MP4 export produce
 * frame-exact identical poses. Legacy docs (no controls) evaluate exactly the
 * pre-Phase-2 behavior: loop over animations[0].
 */
export function evaluateUploadedGlbMotion(
  group: THREE.Group,
  localTimeSec: number,
  spinSpeed = 0,
  controls?: UploadedGlbLayerControls,
  /** v0.17 PR2: beat progress 0..1 for material keyframes / cutaway sweeps. */
  beatProgress01 = 0,
  shadingCascade?: { beat?: ShadingCascadeInputs['beat']; skill?: ShadingCascadeInputs['skill'] } | null,
): void {
  if (group.userData.baseRotY === undefined) {
    group.userData.baseRotY = group.rotation.y;
  }
  const baseRotY = group.userData.baseRotY as number;
  group.rotation.y = Math.abs(spinSpeed) > 0.01 ? baseRotY + localTimeSec * spinSpeed : baseRotY;

  const animations = group.userData.animations as THREE.AnimationClip[] | undefined;
  const model = (group.userData.animatedModel as THREE.Object3D | undefined) ?? group;
  if (animations && animations.length > 0) {
    const clip = selectGlbClip(animations, controls?.glbClipName, controls?.glbClipIndex);
    let mixer = group.userData.mixer as THREE.AnimationMixer | undefined;
    if (!mixer || group.userData.mixerClip !== clip) {
      mixer = new THREE.AnimationMixer(model);
      mixer.clipAction(clip).play();
      group.userData.mixer = mixer;
      group.userData.mixerClip = clip;
      group.userData.clipDuration = Math.max(0.01, clip.duration || 1);
    }
    const dur = (group.userData.clipDuration as number) || 1;
    // Mode default: keyframed when a progress value exists (authored static or
    // keyframed through motionKeyframes), else loop — the legacy behavior.
    const mode = controls?.glbClipMode ?? (controls?.glbClipProgress !== undefined ? 'keyframed' : 'loop');
    const speed = controls?.glbClipSpeed ?? 1;
    let clipTime: number;
    if (mode === 'keyframed') {
      // Progress is authoritative in keyframed mode; glbClipSpeed drives the
      // time-based modes (playOnce/loop/pingPong).
      clipTime = Math.min(1, Math.max(0, controls?.glbClipProgress ?? 0)) * dur;
    } else if (mode === 'playOnce') {
      clipTime = Math.min(dur, Math.max(0, localTimeSec * speed));
    } else if (mode === 'pingPong') {
      const cycle = positiveMod(localTimeSec * speed, 2 * dur);
      clipTime = cycle <= dur ? cycle : 2 * dur - cycle;
    } else {
      clipTime = positiveMod(localTimeSec * speed, dur);
    }
    mixer.setTime(clipTime);
  }
  if (controls?.glbNodeOverrides?.length || layerHasShadingSurface(controls)) {
    applyGlbNodeOverrides(
      model,
      shadingCascade
        ? { ...(controls ?? {}), beatShading: shadingCascade.beat ?? null, skillShading: shadingCascade.skill ?? null }
        : (controls ?? {}),
      localTimeSec,
      beatProgress01,
    );
  }
}
