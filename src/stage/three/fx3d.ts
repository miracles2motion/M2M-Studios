import * as THREE from 'three';
import type { FxEmitter3d, FxStyle, StageLayer, SurfaceDecal3d } from '../../types/motionDoc';
import { mulberry32 } from '../../engine3d/rng';
import { getSkillById } from '../../marketplace/tasteSkillsRegistry';
import { toonRamp } from './toon3d';
import { rasterizeSvgToCanvasTexture } from './surfaceDetail3d';
import { attachCutawayToMaterial, cutawayEnabled, type CutawayBinding } from './cutaway3d';

/**
 * v0.17 PR4 (Pillar 5B): instanced FX emitters + surface decals.
 *
 * Everything is a deterministic closed-form function of beat time — particle
 * parameters come from `mulberry32(seed)` at build time, per-frame positions
 * are pure math in `t` (zero Math.random, zero accumulation), so random and
 * backward seeks land bit-identical (Stage ≡ Export). One InstancedMesh per
 * emitter (bounded by the schema's count ≤ 400), zero per-frame allocation
 * beyond instanceMatrix writes into preallocated buffers. Emitter meshes are
 * removed + disposed when their definition disappears; beat park / project
 * switch disposal rides the hosts' existing group teardown (dispose3d now
 * also releases InstancedMesh buffers).
 *
 * Decals ride the target group/part with polygonOffset (-4/-4) + a 1.5 mm
 * normal bias — no z-fighting in either host — and bind the target layer's
 * cutaway through the same attachCutawayToMaterial path as regular meshes.
 */
export interface FxBeatSyncArgs {
  layers: readonly StageLayer[];
  resolveGroup: (layerId: string) => THREE.Group | undefined;
  resolveObject: (layerId: string, partId?: string) => THREE.Object3D | null;
  timeSec: number;
  progress: number;
  beatDurationSec: number;
  fxStyleDefault?: FxStyle;
}

/** Skill rung for fxStyle (lookDev3d.fxStyleDefault), mirroring the light clock. */
export function skillFxStyleDefault(doc: unknown): FxStyle | undefined {
  const id = (doc as { skillId?: unknown } | null | undefined)?.skillId;
  if (typeof id !== 'string' || !id) return undefined;
  const skill = getSkillById(id) as { lookDev3d?: { fxStyleDefault?: FxStyle } } | undefined;
  return skill?.lookDev3d?.fxStyleDefault;
}

const fract = (v: number) => v - Math.floor(v);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const TAU = Math.PI * 2;

/* ---------------- shared geometries (marked shared: dispose3d skips) ---------------- */

const geometryCache = new Map<string, THREE.BufferGeometry>();
function sharedGeometry(kind: FxEmitter3d['kind']): THREE.BufferGeometry {
  const hit = geometryCache.get(kind);
  if (hit) return hit;
  let geo: THREE.BufferGeometry;
  switch (kind) {
    case 'risingPuff':
      geo = new THREE.SphereGeometry(0.5, 7, 6);
      break;
    case 'sparkBurst':
      geo = new THREE.TetrahedronGeometry(0.5);
      break;
    case 'fallingDebris':
      geo = new THREE.BoxGeometry(0.7, 0.5, 0.7);
      break;
    case 'rain':
      geo = new THREE.BoxGeometry(0.06, 1, 0.06);
      break;
    case 'snow':
      geo = new THREE.SphereGeometry(0.5, 6, 5);
      break;
    case 'motes':
      geo = new THREE.SphereGeometry(0.5, 6, 5);
      break;
    case 'lightShafts':
      geo = new THREE.CylinderGeometry(0.03, 0.42, 1, 6, 1, true);
      geo.translate(0, -0.5, 0); // hang below the emitter origin
      break;
    case 'puddles':
      geo = new THREE.CircleGeometry(0.5, 16);
      geo.rotateX(-Math.PI / 2);
      break;
  }
  geo.userData.sharedGeometry = true;
  geometryCache.set(kind, geo);
  return geo;
}

let decalPlaneGeometry: THREE.BufferGeometry | null = null;
function sharedDecalGeometry(): THREE.BufferGeometry {
  if (!decalPlaneGeometry) {
    decalPlaneGeometry = new THREE.PlaneGeometry(1, 1);
    decalPlaneGeometry.userData.sharedGeometry = true;
  }
  return decalPlaneGeometry;
}

/* ---------------- emitter build ---------------- */

interface EmitterEntry {
  mesh: THREE.InstancedMesh;
  sig: string;
  /** Per particle: r0..r3 randoms + normalized burst direction. */
  rand: Float32Array;
  dirs: Float32Array;
}

function emitterSig(e: FxEmitter3d, style: FxStyle): string {
  return [e.kind, style, e.count, e.colorHex, e.secondaryColorHex ?? '', e.sizeM, e.seed].join('|');
}

function buildEmitterMaterial(e: FxEmitter3d, style: FxStyle): THREE.Material {
  const kind = e.kind;
  if (kind === 'lightShafts') {
    return new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
  }
  const translucent = kind === 'risingPuff' || kind === 'rain' || kind === 'snow' || kind === 'motes' || kind === 'puddles';
  if (style === 'cel') {
    return new THREE.MeshToonMaterial({
      gradientMap: toonRamp(3),
      transparent: translucent,
      opacity: translucent ? 0.85 : 1,
    });
  }
  if (style === 'vectorCard') {
    return new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: kind === 'risingPuff' ? 0.55 : 0.9,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
  }
  // pbr
  return new THREE.MeshStandardMaterial({
    roughness: 0.85,
    metalness: 0,
    transparent: translucent,
    opacity: translucent ? 0.85 : 1,
  });
}

function buildEmitterEntry(e: FxEmitter3d, style: FxStyle): EmitterEntry {
  const count = e.count;
  const mesh = new THREE.InstancedMesh(sharedGeometry(e.kind), buildEmitterMaterial(e, style), count);
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = e.kind === 'lightShafts' ? 6 : e.kind === 'risingPuff' ? 4 : 0;
  mesh.name = `m2mFx-${e.id}`;
  const rng = mulberry32(e.seed);
  const rand = new Float32Array(count * 4);
  const dirs = new Float32Array(count * 3);
  const colA = new THREE.Color(e.colorHex);
  const colB = new THREE.Color(e.secondaryColorHex ?? e.colorHex);
  const col = new THREE.Color();
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 4; k++) rand[i * 4 + k] = rng();
    // Uniform sphere direction (deterministic from the same stream).
    const u = rng() * 2 - 1;
    const th = rng() * TAU;
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    dirs[i * 3] = s * Math.cos(th);
    dirs[i * 3 + 1] = u;
    dirs[i * 3 + 2] = s * Math.sin(th);
    col.copy(colA).lerp(colB, rand[i * 4 + 2]);
    mesh.setColorAt(i, col);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return { mesh, sig: emitterSig(e, style), rand, dirs };
}

function disposeEmitterEntry(entry: EmitterEntry): void {
  entry.mesh.parent?.remove(entry.mesh);
  entry.mesh.dispose();
  (entry.mesh.material as THREE.Material).dispose();
  // Geometry is shared (userData.sharedGeometry) — never disposed here.
}

/* ---------------- per-frame particle evaluation (pure in t) ---------------- */

const dummy = new THREE.Object3D();

function evaluateEmitter(e: FxEmitter3d, entry: EmitterEntry, t: number, progress: number): void {
  const mesh = entry.mesh;
  // Defensive defaults: hand-authored layers may bypass schema parsing.
  const startPct = e.startPct ?? 0;
  const endPct = e.endPct ?? 1;
  const active = progress >= startPct && progress <= endPct;
  mesh.count = active ? e.count : 0;
  if (!active) return;
  const [ox, oy, oz] = e.originM ?? [0, 0, 0];
  const size = e.sizeM ?? 0.08;
  const speed = Math.max(0.01, e.speedMps ?? 1.2);
  const spread = Math.max(0.01, e.spreadM ?? 0.5);
  const R = entry.rand;
  const D = entry.dirs;
  for (let i = 0; i < e.count; i++) {
    const r0 = R[i * 4];
    const r1 = R[i * 4 + 1];
    const r2 = R[i * 4 + 2];
    const r3 = R[i * 4 + 3];
    const dx = D[i * 3];
    const dy = D[i * 3 + 1];
    const dz = D[i * 3 + 2];
    let px = ox;
    let py = oy;
    let pz = oz;
    let sx = size;
    let sy = size;
    let sz = size;
    dummy.rotation.set(0, 0, 0);
    switch (e.kind) {
      case 'risingPuff': {
        const P = Math.max(0.4, 2.6 / speed);
        const cyc = fract(t / P + r0);
        py = oy + cyc * (0.5 + speed * 0.6);
        px = ox + dx * spread * cyc * 0.8 + Math.sin(t * 0.9 + r1 * TAU) * 0.05;
        pz = oz + dz * spread * cyc * 0.8 + Math.cos(t * 0.7 + r2 * TAU) * 0.05;
        const grow = Math.sin(Math.PI * Math.min(1, cyc * 1.12));
        const s = size * (0.35 + cyc * 1.6) * Math.max(0.05, grow);
        sx = sy = sz = s;
        break;
      }
      case 'sparkBurst': {
        const P = Math.max(0.25, 1.1 / (0.3 + speed * 0.8));
        const age = fract(t / P + r0) * P;
        const cyc = age / P;
        const vm = speed * (0.5 + r1) * (0.35 + spread * 0.45);
        px = ox + dx * vm * age;
        py = oy + dy * vm * age - 1.5 * age * age;
        pz = oz + dz * vm * age;
        const s = size * (1 - cyc) * (0.5 + r2 * 0.8);
        sx = sy = sz = Math.max(0.001, s);
        break;
      }
      case 'fallingDebris': {
        const fallH = 1.2 + speed * 0.8;
        const P = Math.max(0.3, fallH / speed);
        const cyc = fract(t / P + r0);
        py = oy - cyc * fallH;
        px = ox + (r1 - 0.5) * 2 * spread + Math.sin(t * 1.3 + r2 * TAU) * 0.04;
        pz = oz + (r2 - 0.5) * 2 * spread;
        dummy.rotation.set(t * (0.8 + r3 * 1.4), r0 * TAU, r1 * TAU);
        const s = size * (0.6 + r2 * 0.8);
        sx = sy = sz = s;
        break;
      }
      case 'rain': {
        const H = 3;
        const cyc = fract((t * speed) / H + r0);
        py = oy + H * (1 - cyc);
        px = ox + (r1 - 0.5) * 2 * spread + cyc * 0.35;
        pz = oz + (r2 - 0.5) * 2 * spread;
        dummy.rotation.set(0, 0, 0.12);
        sx = size;
        sy = size * (5 + speed * 2);
        sz = size;
        break;
      }
      case 'snow': {
        const H = 2.2;
        const fall = speed * 0.35;
        const cyc = fract((t * fall) / H + r0);
        py = oy + H * (1 - cyc);
        px = ox + (r1 - 0.5) * 2 * spread + Math.sin(t * (0.6 + r3 * 0.5) + r2 * TAU) * 0.14;
        pz = oz + (r2 - 0.5) * 2 * spread + Math.cos(t * (0.5 + r3 * 0.4) + r1 * TAU) * 0.1;
        const s = size * (0.5 + r1 * 0.9);
        sx = sy = sz = s;
        break;
      }
      case 'motes': {
        px = ox + (r1 - 0.5) * 2 * spread + Math.sin(t * 0.23 + r0 * TAU) * 0.16 * spread;
        py = oy + (r2 - 0.35) * spread * 0.8 + Math.sin(t * 0.31 + r1 * TAU) * 0.08 * spread;
        pz = oz + (r3 - 0.5) * 2 * spread + Math.cos(t * 0.19 + r2 * TAU) * 0.16 * spread;
        const s = size * (0.4 + r1 * 0.8) * (0.8 + 0.2 * Math.sin(t * 0.9 + r2 * TAU));
        sx = sy = sz = Math.max(0.001, s);
        break;
      }
      case 'lightShafts': {
        px = ox + dx * spread * 0.25;
        py = oy;
        pz = oz + dz * spread * 0.25;
        dummy.rotation.set(dz * (0.25 + r1 * 0.45), 0, -dx * (0.25 + r1 * 0.45));
        const pulse = 0.85 + 0.15 * Math.sin(t * 0.7 + r3 * TAU);
        sx = size * (2 + r2 * 3) * pulse;
        sy = 2.5 + speed;
        sz = sx;
        break;
      }
      case 'puddles': {
        const ang = r0 * TAU;
        const rad = spread * (0.15 + r1 * 0.85);
        px = ox + Math.cos(ang) * rad;
        py = oy + 0.002;
        pz = oz + Math.sin(ang) * rad;
        const s = size * (1.6 + r2 * 2.6) * (0.93 + 0.07 * Math.sin(t * 0.8 + r3 * TAU));
        sx = s;
        sy = 1;
        sz = s * (0.6 + r1 * 0.5);
        break;
      }
    }
    dummy.position.set(px, py, pz);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
}

function syncFxEmitters(group: THREE.Group, layer: StageLayer, args: FxBeatSyncArgs): void {
  let state = group.userData.m2mFxEmitters as Map<string, EmitterEntry> | undefined;
  if (!state) {
    state = new Map();
    group.userData.m2mFxEmitters = state;
  }
  const defs = layer.fxEmitters3d ?? [];
  const wanted = new Set(defs.map((d) => d.id));
  for (const [id, entry] of [...state.entries()]) {
    if (!wanted.has(id)) {
      disposeEmitterEntry(entry);
      state.delete(id);
    }
  }
  for (const def of defs) {
    def.count = def.count ?? 48;
    def.seed = def.seed ?? 1337;
    def.colorHex = def.colorHex ?? '#FFFFFF';
    const style: FxStyle = def.style ?? args.fxStyleDefault ?? 'pbr';
    const sig = emitterSig(def, style);
    let entry = state.get(def.id);
    if (entry && entry.sig !== sig) {
      disposeEmitterEntry(entry);
      entry = undefined;
    }
    if (!entry) {
      entry = buildEmitterEntry(def, style);
      state.set(def.id, entry);
    }
    // Parenting: follows the attach target object when authored.
    const desiredParent =
      (def.attachTargetId ? args.resolveObject(def.attachTargetId, def.attachPartId) : null) ?? group;
    if (entry.mesh.parent !== desiredParent) {
      desiredParent.add(entry.mesh);
      entry.mesh.position.set(0, 0, 0);
      entry.mesh.rotation.set(0, 0, 0);
      entry.mesh.scale.set(1, 1, 1);
    }
    evaluateEmitter(def, entry, args.timeSec, args.progress);
  }
}

/* ---------------- surface decals ---------------- */

interface DecalEntry {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  sig: string;
  svg: string;
  binding: CutawayBinding | null;
  cutSig: string;
}

const decalZ = new THREE.Vector3(0, 0, 1);

function decalSig(d: SurfaceDecal3d): string {
  return [
    d.targetPartId ?? '',
    d.localPosM.join(','),
    d.localNormal.join(','),
    d.sizeM.join(','),
    d.opacity,
    d.revealAtPct,
  ].join('|');
}

function syncDecalsOnTarget(
  targetGroup: THREE.Group,
  targetLayer: StageLayer,
  desired: readonly SurfaceDecal3d[],
  args: FxBeatSyncArgs,
): void {
  let state = targetGroup.userData.m2mDecals as Map<string, DecalEntry> | undefined;
  if (!state) {
    state = new Map();
    targetGroup.userData.m2mDecals = state;
  }
  const wanted = new Set(desired.map((d) => d.id));
  for (const [id, entry] of [...state.entries()]) {
    if (!wanted.has(id)) {
      entry.binding?.dispose();
      entry.mesh.parent?.remove(entry.mesh);
      entry.mat.dispose();
      state.delete(id);
    }
  }
  const cut = targetLayer.cutaway3d;
  const cutActive = cutawayEnabled(cut);
  const cutSig = cutActive && cut ? JSON.stringify(cut) : '';
  for (const def of desired) {
    const sig = decalSig(def);
    let entry = state.get(def.id);
    if (entry && (entry.sig !== sig || entry.svg !== def.svgMarkup)) {
      entry.binding?.dispose();
      entry.mesh.parent?.remove(entry.mesh);
      entry.mat.dispose();
      entry = undefined;
    }
    if (!entry) {
      const tex = rasterizeSvgToCanvasTexture(def.svgMarkup, 512, true, '#00000000', '#FFFFFF');
      const mat = new THREE.MeshBasicMaterial({
        map: tex ?? undefined,
        transparent: true,
        opacity: def.opacity,
        depthWrite: false,
        side: THREE.FrontSide,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      });
      const mesh = new THREE.Mesh(sharedDecalGeometry(), mat);
      mesh.name = `m2mDecal-${def.id}`;
      mesh.renderOrder = 3;
      entry = { mesh, mat, sig, svg: def.svgMarkup, binding: null, cutSig: '' };
      state.set(def.id, entry);
    }
    // Cutaway binding follows the TARGET layer's cutaway (plane + box-carve).
    if (cutActive && cut) {
      if (!entry.binding || entry.cutSig !== cutSig) {
        entry.binding?.dispose();
        entry.binding = attachCutawayToMaterial(entry.mat, cut);
        entry.cutSig = cutSig;
      }
      entry.binding.setProgress(args.progress);
    } else if (entry.binding) {
      entry.binding.dispose();
      entry.binding = null;
      entry.cutSig = '';
    }
    // Placement: target part object (or group) space, normal-aligned.
    const parent = (def.targetPartId ? args.resolveObject(def.targetId, def.targetPartId) : null) ?? targetGroup;
    if (entry.mesh.parent !== parent) parent.add(entry.mesh);
    const n = new THREE.Vector3(def.localNormal[0], def.localNormal[1], def.localNormal[2]);
    if (n.lengthSq() < 1e-9) n.set(0, 1, 0);
    n.normalize();
    entry.mesh.position.set(
      def.localPosM[0] + n.x * 0.0015,
      def.localPosM[1] + n.y * 0.0015,
      def.localPosM[2] + n.z * 0.0015,
    );
    entry.mesh.quaternion.setFromUnitVectors(decalZ, n);
    entry.mesh.scale.set(def.sizeM[0], def.sizeM[1], 1);
    // Reveal ramp over 4% of beat progress (pure in progress).
    const reveal = clamp01((args.progress - def.revealAtPct) / 0.04);
    entry.mesh.visible = reveal > 0;
    entry.mat.opacity = def.opacity * reveal;
  }
}

/* ---------------- beat-level driver ---------------- */

/** One-call post-loop sync for FX emitters + surface decals (both hosts). */
export function syncBeatFxAndDecals(args: FxBeatSyncArgs): void {
  for (const layer of args.layers) {
    const group = args.resolveGroup(layer.id);
    if (!group) continue;
    if (layer.fxEmitters3d?.length || group.userData.m2mFxEmitters) {
      syncFxEmitters(group, layer, args);
    }
  }
  const desiredByTarget = new Map<string, SurfaceDecal3d[]>();
  for (const layer of args.layers) {
    for (const d of layer.surfaceDecals3d ?? []) {
      const list = desiredByTarget.get(d.targetId) ?? [];
      list.push(d);
      desiredByTarget.set(d.targetId, list);
    }
  }
  for (const layer of args.layers) {
    const group = args.resolveGroup(layer.id);
    if (!group) continue;
    const desired = desiredByTarget.get(layer.id) ?? [];
    if (desired.length || group.userData.m2mDecals) {
      syncDecalsOnTarget(group, layer, desired, args);
    }
  }
}
