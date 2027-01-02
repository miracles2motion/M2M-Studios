import * as THREE from 'three';
import { aspectRatioValue, type MotionDoc, type StageLayer, type WorldPlane3d } from '../../types/motionDoc';
import { paintVectorCanvas } from '../../vector/vectorRendering';
import { resolveVectorSymbol } from '../../vector/vectorScene';
import { paintRig2dToCanvas } from '../../rig2d/rig2dCanvasRenderer';
import { acquireBoundedCanvasTexture } from './surfaceDetail3d';
import { attachCutawayToMaterial, cutawayEnabled, type CutawayBinding } from './cutaway3d';
import { disposeObject3dResources } from './dispose3d';

/**
 * v0.17 PR3 (Pillar 3): `worldPlane3d` — host a vector/rig2d layer's artwork
 * on a true 3D plane inside the scene. The layer is rasterized offscreen
 * (the SAME painters the flat 2D pass uses, so artwork is identical) into a
 * bounded CanvasTexture (≤1024 px, shared 64 MB LRU, fps-quantized ticks),
 * mounted on a depth-tested PlaneGeometry so foreground geometry occludes
 * it correctly. Works for inline layers and Pack `assetRef` layers alike —
 * hosts pass post-hydration layers.
 *
 * Placement units follow the beat: worldMeters beats read
 * `worldPosition`/`worldWidthMeters` as metres; stage-normalized beats read
 * them as fgScene units. The mapping is identity in both hosts.
 */
export function isWorldPlaneLayer(layer: StageLayer): boolean {
  return (layer.kind === 'vector' || layer.kind === 'rig2d') && Boolean(layer.worldPlane3d?.enabled);
}

/** Width/height aspect of the hosted artwork (viewBox-driven where authored). */
export function worldPlaneLayerAspect(layer: StageLayer, doc: MotionDoc): number {
  if (layer.kind === 'vector') {
    const vb = (resolveVectorSymbol(doc, layer).vectorViewBox ?? '').trim().split(/[ ,]+/).map(Number);
    if (vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0) return vb[2] / vb[3];
  }
  if (layer.kind === 'rig2d' && layer.meshRig2d) {
    const [w, h] = layer.meshRig2d.viewBox;
    if (w > 0 && h > 0) return w / h;
  }
  const ar = aspectRatioValue(doc.format.aspectRatio) || 16 / 9;
  const hs = Math.max(1e-3, layer.heightScale ?? 1);
  return Math.min(50, Math.max(0.02, ar / hs));
}

export function applyWorldPlaneFacing(mesh: THREE.Object3D, cfg: WorldPlane3d, camera: THREE.Camera): void {
  const rot = cfg.worldRotationDeg ?? [0, 0, 0];
  const deg = THREE.MathUtils.degToRad;
  if (cfg.facing === 'billboardFull') {
    mesh.lookAt(camera.position);
    return;
  }
  if (cfg.facing === 'billboardY') {
    const dx = camera.position.x - mesh.position.x;
    const dz = camera.position.z - mesh.position.z;
    mesh.rotation.set(deg(rot[0] ?? 0), Math.atan2(dx, dz), deg(rot[2] ?? 0));
    return;
  }
  mesh.rotation.set(deg(rot[0] ?? 0), deg(rot[1] ?? 0), deg(rot[2] ?? 0));
}

export interface WorldPlaneSyncOpts {
  doc: MotionDoc;
  camera: THREE.Camera;
  /** Film time (seconds). */
  timeSec: number;
  /** Beat-local time (seconds) — drives artwork animation, mirrors flat paint. */
  localSec: number;
  /** Beat progress 0–1 — drives vector draw-on progress, mirrors flat paint. */
  localProgress: number;
  /** Beat duration (seconds) — enables true fps-quantized paint inputs. */
  beatDurationSec?: number;
  docFps: number;
  fgAccent: string;
  audioLevelForLayer?: (layer: StageLayer) => number;
  imageResolver?: (url: string) => HTMLImageElement | null;
  /** Split-pass visibility gate (Export renderPass plane / onlyLayerIds). */
  isPassVisible?: (layer: StageLayer) => boolean;
}

interface WorldPlaneEntry {
  mesh: THREE.Mesh;
  cut?: CutawayBinding;
}

const registries = new WeakMap<THREE.Object3D, Map<string, WorldPlaneEntry>>();

function paintWorldPlaneLayer(
  ctx: CanvasRenderingContext2D,
  layer: StageLayer,
  doc: MotionDoc,
  w: number,
  h: number,
  localSec: number,
  localProgress: number,
  fgAccent: string,
  opts: WorldPlaneSyncOpts,
): void {
  ctx.clearRect(0, 0, w, h);
  if (layer.kind === 'vector') {
    paintVectorCanvas(ctx, resolveVectorSymbol(doc, layer), w, h, localProgress, fgAccent, localSec, 1);
  } else if (layer.kind === 'rig2d') {
    paintRig2dToCanvas(ctx, layer, localSec, w, h, {
      audioLevel: opts.audioLevelForLayer?.(layer) ?? 0,
      imageResolver: opts.imageResolver,
    });
  }
}

/**
 * Reconcile the world-plane meshes under `parent` with the current beat's
 * hosted layers: add new planes, texture-swap on tick change, remove and
 * dispose planes whose layer left the beat. Returns meshes by layer id.
 * Textures live in the shared bounded LRU and are never disposed here.
 */
export function syncWorldPlanes(
  parent: THREE.Object3D,
  layers: readonly StageLayer[],
  opts: WorldPlaneSyncOpts,
): Map<string, THREE.Mesh> {
  let reg = registries.get(parent);
  if (!reg) {
    reg = new Map();
    registries.set(parent, reg);
  }
  const wanted = new Set(layers.map((l) => l.id));
  for (const [id, entry] of [...reg]) {
    if (wanted.has(id)) continue;
    parent.remove(entry.mesh);
    entry.cut?.dispose();
    disposeObject3dResources(entry.mesh);
    reg.delete(id);
  }

  const out = new Map<string, THREE.Mesh>();
  const fps = Math.max(1, opts.docFps || 24);
  // Artwork content is a pure function of (localSec, localProgress): quantize
  // BOTH inputs to the document-frame bucket (floor — the same grid the
  // Export posterizer uses) so a scrub inside one frame is a cache hit and
  // playback rasters at most once per authored frame, identically on Stage
  // (continuous playhead) and Export (posterized clock).
  const frame = Math.max(0, Math.floor(Math.max(0, opts.localSec) * fps));
  const quantized = (opts.beatDurationSec ?? 0) > 0;
  const paintSec = quantized ? frame / fps : opts.localSec;
  const paintProgress = quantized
    ? Math.min(1, Math.max(0, paintSec / (opts.beatDurationSec as number)))
    : opts.localProgress;

  for (const layer of layers) {
    const cfg = layer.worldPlane3d;
    if (!cfg?.enabled) continue;
    const res = Math.min(1024, Math.max(128, Math.round(cfg.renderResolutionPx ?? 512)));
    const aspect = worldPlaneLayerAspect(layer, opts.doc);
    const texW = res;
    const texH = Math.min(1024, Math.max(1, Math.round(res / Math.max(0.02, aspect))));
    const key = quantized
      ? `wplane:${layer.id}:${frame}:${texW}x${texH}`
      : `wplane:${layer.id}:${frame}:${texW}x${texH}:${opts.localProgress.toFixed(4)}`;
    const tex = acquireBoundedCanvasTexture(key, texW, texH, (ctx, w, h) =>
      paintWorldPlaneLayer(ctx, layer, opts.doc, w, h, paintSec, paintProgress, opts.fgAccent, opts),
    );

    let entry = reg.get(layer.id);
    if (!entry) {
      const geo = new THREE.PlaneGeometry(1, 1);
      const mat = new THREE.MeshStandardMaterial({
        transparent: true,
        alphaTest: 0.01,
        side: THREE.DoubleSide,
        roughness: 1,
        metalness: 0,
        depthWrite: true,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = `m2m-world-plane:${layer.id}`;
      mesh.userData.m2mWorldPlaneLayerId = layer.id;
      parent.add(mesh);
      // v0.17 PR3: an authored cutaway3d on the hosted layer cuts the plane
      // with the same plane-sweep renderer part materials use.
      const cut = cutawayEnabled(layer.cutaway3d) ? attachCutawayToMaterial(mat, layer.cutaway3d!) : undefined;
      entry = { mesh, cut };
      reg.set(layer.id, entry);
    }

    const mesh = entry.mesh;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    const widthM = Math.max(0.02, cfg.worldWidthMeters ?? 1);
    mesh.scale.set(widthM, widthM / Math.max(0.02, aspect), 1);
    const wp = cfg.worldPosition ?? [0, 0, 0];
    mesh.position.set(wp[0] ?? 0, wp[1] ?? 0, wp[2] ?? 0);
    if (tex && mat.map !== tex) {
      mat.map = tex;
      mat.needsUpdate = true;
    }
    mat.opacity = Math.min(1, Math.max(0, layer.opacity ?? 1));
    entry.cut?.setProgress(paintProgress);
    applyWorldPlaneFacing(mesh, cfg, opts.camera);
    mesh.castShadow = Boolean(cfg.castShadow);
    mesh.receiveShadow = Boolean(cfg.receiveShadow);
    mesh.visible = (opts.isPassVisible?.(layer) ?? true) && (layer.opacity ?? 1) > 0.005;
    out.set(layer.id, mesh);
  }
  return out;
}

/** Dispose every world plane under `parent` (host teardown / beat switch). */
export function disposeWorldPlanes(parent: THREE.Object3D): void {
  const reg = registries.get(parent);
  if (!reg) return;
  for (const entry of reg.values()) {
    parent.remove(entry.mesh);
    entry.cut?.dispose();
    disposeObject3dResources(entry.mesh);
  }
  reg.clear();
}
