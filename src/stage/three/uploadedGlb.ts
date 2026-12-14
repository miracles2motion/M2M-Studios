import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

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

export function evaluateUploadedGlbMotion(group: THREE.Group, localTimeSec: number, spinSpeed = 0): void {
  if (group.userData.baseRotY === undefined) {
    group.userData.baseRotY = group.rotation.y;
  }
  const baseRotY = group.userData.baseRotY as number;
  group.rotation.y = Math.abs(spinSpeed) > 0.01 ? baseRotY + localTimeSec * spinSpeed : baseRotY;

  const animations = group.userData.animations as THREE.AnimationClip[] | undefined;
  const model = (group.userData.animatedModel as THREE.Object3D | undefined) ?? group;
  if (animations && animations.length > 0) {
    let mixer = group.userData.mixer as THREE.AnimationMixer | undefined;
    if (!mixer) {
      mixer = new THREE.AnimationMixer(model);
      const clip = animations[0];
      mixer.clipAction(clip).play();
      group.userData.mixer = mixer;
      group.userData.clipDuration = Math.max(0.01, clip.duration || 1);
    }
    const dur = (group.userData.clipDuration as number) || 1;
    mixer.setTime(((localTimeSec % dur) + dur) % dur);
  }
}
