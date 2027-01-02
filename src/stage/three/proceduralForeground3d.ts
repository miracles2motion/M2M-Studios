import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { applyGlbNodeOverrides } from './glbNodes';
import type { ActionState } from '../actionSequence';
import { hiddenGroup3dPartIds } from './actorCollision3d';
import { buildParametricGroupFromLayer, parametricCompileState } from '../../parametric/sceneBridge';
import { updateProceduralPbrBounds } from './proceduralPbr3d';
import {
  buildSplineArcLut,
  evaluateTangentHeading,
  evaluateWalkKinematics,
  turnRateAtTime,
  type ArcLut,
} from './worldLocomotion3d';
import type { Group3DPart, Primitive3DFaceDecal, Primitive3DShape, StageLayer } from '../../types/motionDoc';
import {
  LOW_TRANSMISSION_MAX,
  applyLowTransmissionGem,
  createStudio3DMaterial,
  usesTransmissionPass,
} from './materials3d';
// v0.14.12 (Addendum 2): these three moved to `materials3d` so the parametric
// material path can share them; re-exported here so existing importers
// (`v0149Hotfix` etc.) keep resolving the same names.
export { LOW_TRANSMISSION_MAX, applyLowTransmissionGem, usesTransmissionPass };
import {
  PROCEDURAL_GEOMETRY_BUDGET,
  applySharedFrame,
  buildProceduralGeometry,
  isProceduralGeometryAssembly,
  mirrorGeometryAcrossAxis,
  torusKnotGeometry,
  sharedFrameFor,
  withVertexBudget,
  type ProceduralGeometrySpec,
  type SharedFrame,
} from './proceduralGeometry3d';
import { applyMaterialGraphToGroup } from './materialGraph3d';
import { MIN_BATCH_PARTS, batchStaticGroupParts, type StaticBatchEntry } from './partBatching';
import { buildAsset } from '../../engine3d/buildAsset';
import { addToonOutlines } from './toon3d';
import { DEFORM_PANEL_SEGMENTS, attachDeform, deformDisplacementAt, geometryBox, isDeformActive, type DeformBox } from './deform3d';
import { buildScene } from '../../engine3d/buildScene';
import {
  applyMaterialKeyframeState,
  applyShadingToMaterial,
  buildCelMaterial,
  createEdgeHullMesh,
  edgeNeedsHull,
  evaluateMaterialKeyframes,
  hasMaterialKeyframes,
  layerHasShadingSurface,
  resolveShadingCascade,
  shadingNeedsMaterial,
  shadingSlotKey,
  type ResolvedShading,
  type ShadingCascadeInputs,
} from './shading3d';
import { attachCutawayToMaterial, cutawayEnabled, cutawayTargetsPart } from './cutaway3d';
import { disposeObject3dResources } from './dispose3d';
import { getSettleBake, sampleSettlePosition } from './physicsSettle3d';
import { buildShaderStageGroup3d, updateShaderStageGroup3d } from './shaderStage3d';
import {
  coupledRotationRad,
  explodeOffset,
  hingeAngleRad,
  partExplodePose,
  samplePartKeyframes,
  translateOffset,
  type CouplingSpec,
} from './partKinematics';
import {
  computePointCloudColors,
  createPointCloudDotMaterial,
  sampleAnalyticalLattice,
  sampleEarthContinents,
  sampleObjectSurface,
  sampleGroupSurface,
  sampleSphericalCloud,
  updatePointCloudObjectDepthUniforms,
  type PointSamplingMode,
  type SampledSurfaceCloud,
} from './pointCloud3d';
import { PRIMITIVE_PART_BASE_DIMS } from './worldGrounding3d';
import {
  applySurfaceGradientToGeometry,
  applySurfaceMapToMaterial,
  tickAnimatedSurfaceMaterials,
  getSurfaceTextureAnisotropy,
  rememberSurfaceTexture,
  attachCustomMeshShader,
  createAlphaMaskTexture,
  createProceduralReliefTexture,
} from './surfaceDetail3d';

interface PreviewTierContext {
  assetTier: 'low' | 'mid' | 'high';
  maxSwarmParticles: number;
  transmission: boolean;
  /** Vertex budget for procedural geometry under this tier (macro 3D). */
  maxVertices?: number;
}

let activePreviewTier: PreviewTierContext | null = null;

/**
 * Temporarily scopes procedural 3D builds inside live Stage preview to the active
 * Chrome device tier so low-end laptops stay fast while Export remains untouched.
 */
/** Per-assembly runtime state stashed on the root group by `updateProceduralForegroundGroup`. */
export interface Group3DMacroState {
  /** Layer explodeProgress (0 when absent) — read by the part updaters each frame. */
  explodeProgress: number;
  /** Beat-local seconds for part-keyframe sampling (deterministic per frame). */
  beatLocalSec: number;
}

export function withPreview3dTier<T>(ctx: PreviewTierContext, fn: () => T): T {
  const prev = activePreviewTier;
  activePreviewTier = ctx;
  try {
    return ctx.maxVertices !== undefined ? withVertexBudget(ctx.maxVertices, fn) : fn();
  } finally {
    activePreviewTier = prev;
  }
}

const ICON_DRAWINGS: Record<string, { paths: string[]; fill?: boolean }> = {
  'lucide:send': { paths: ['M22 2 11 13', 'M22 2 15 22 11 13 2 9 22 2'] },
  'lucide:check': { paths: ['M20 6 9 17 4 12'] },
  'lucide:trending-up': { paths: ['M3 17 9 11 13 15 21 7', 'M15 7h6v6'] },
  'lucide:sparkles': { paths: ['M12 3 13.8 9.2 20 11 13.8 12.8 12 19 10.2 12.8 4 11 10.2 9.2 12 3', 'M19 16v5', 'M16.5 18.5h5'] },
  'lucide:arrow-right': { paths: ['M5 12h14', 'm12 5 7 7-7 7'] },
  'brand:solana': { fill: true, paths: ['M5 6h14l-3 3H2z', 'M5 11h14l-3 3H2z', 'M5 16h14l-3 3H2z'] },
  'brand:ethereum': { fill: true, paths: ['M12 2 4.5 12 12 16 19.5 12z', 'M12 22 4.5 13.5 12 17.5 19.5 13.5z'] },
};

interface PrimitiveDimensions { width: number; height: number; depth: number }
interface SwarmInstanceMesh { mesh: THREE.InstancedMesh; indices: number[] }
interface VoxelSwarmData {
  count: number;
  meshes: SwarmInstanceMesh[];
  points?: THREE.Points;
  pointTargets?: SampledSurfaceCloud;
  shape: StageLayer['particleShape3d'];
  targetShape: Primitive3DShape;
  knotP: number;
  knotQ: number;
  tubeRadius: number;
  formation: StageLayer['swarmFormation'];
  seed: number;
}

function getPrimitiveDimensions(shape: Primitive3DShape): PrimitiveDimensions {
  // v0.15.02: ONE canonical table (worldGrounding3d) — the same numbers the
  // geometry constructors in this file build and the collision extractor
  // reads, so mesh, collider and decal overlay can never drift apart again.
  const [width, height, depth] = PRIMITIVE_PART_BASE_DIMS[shape];
  return { width, height, depth };
}

function getPrimitiveGeometry(shape: Primitive3DShape, bevelRadius: number, knotP = 2, knotQ = 3, tubeRadius = 0.06, geometrySegments?: number): THREE.BufferGeometry {
  switch (shape) {
    case 'roundedCube':
      // v0.15.03: lean bevel tessellation — geometrySegments maps to
      // RoundedBox segments (authored default 12 in multi-part sets -> 2,
      // hero Primitive3D layers at 32 -> 4), so 150 architectural blocks
      // stop emitting 300k+ triangles on mobile WebGL2.
      const cubeSeg = Math.max(1, Math.min(5, Math.round((geometrySegments ?? 32) / 8)));
      return new RoundedBoxGeometry(1.68, 1.68, 1.68, cubeSeg, Math.min(0.6, Math.max(0.001, bevelRadius)));
    case 'sphere': return new THREE.SphereGeometry(0.84, 40, 28);
    case 'cylinder': return new THREE.CylinderGeometry(0.78, 0.78, 1.46, 48, 1, false);
    case 'coin': {
      const geometry = new THREE.CylinderGeometry(0.86, 0.86, 0.22, 64, 1, false);
      geometry.rotateX(Math.PI / 2);
      return geometry;
    }
    case 'torus': return new THREE.TorusGeometry(0.61, 0.17, 18, 56);
    case 'torusKnot': return torusKnotGeometry(knotP, knotQ, tubeRadius);
    case 'capsule': return new THREE.CapsuleGeometry(0.52, 0.78, 8, 32);
    case 'plane': return new THREE.PlaneGeometry(1.65, 1.65, DEFORM_PANEL_SEGMENTS.x, DEFORM_PANEL_SEGMENTS.y);
    case 'phone': return new RoundedBoxGeometry(0.96, 1.76, 0.16, 6, 0.1);
  }
}

interface SurfaceMaterialInput {
  material3d: StageLayer['material3d'];
  primitiveColor: string;
  opacity: number;
  emissiveColor: string;
  emissiveIntensity: number;
  transmission: number;
  tipFade?: number;
  doubleSided?: boolean;
  alphaMaskSvgPath?: string;
  surfaceRelief?: StageLayer['surfaceRelief'];
  surfaceGradient?: StageLayer['surfaceGradient'];
  surfaceMap?: StageLayer['surfaceMap'];
  pbr?: StageLayer['pbr'];
}

function createSurfaceMaterial(input: SurfaceMaterialInput, silhouetteState: 'normal' | 'flashNegative' | 'flatSilhouette' = 'normal'): THREE.Material {
  const material = createStudio3DMaterial({
    preset: input.material3d,
    colorHex: input.primitiveColor,
    opacity: input.opacity,
    tipFade: input.tipFade,
    pbr: input.pbr,
    silhouetteState,
  });
  if (material instanceof THREE.MeshPhysicalMaterial || material instanceof THREE.MeshToonMaterial) {
    material.emissive.set(input.emissiveColor);
    material.emissiveIntensity = input.emissiveIntensity;
    if (input.surfaceGradient) {
      material.vertexColors = true;
    }
    if (input.surfaceMap) {
      applySurfaceMapToMaterial(material, input.surfaceMap, input.primitiveColor);
    }
    if (input.surfaceMap?.animated) {
      // v0.17 PR3: bounded live re-rasterization stamp. The shared funnel
      // tick (updateProceduralForegroundGroup) swaps channel textures in
      // place at min(fpsCap, docFps) inside the 64 MB texture LRU; the
      // stamp follows the material across the cel swap (shading3d).
      material.userData.m2mAnimatedSurface = {
        surfaceMap: input.surfaceMap,
        fallbackBaseHex: input.primitiveColor,
        lastFrame: -1,
      };
    }
    if (input.alphaMaskSvgPath) {
      const alphaTex = createAlphaMaskTexture(input.alphaMaskSvgPath);
      if (alphaTex) {
        material.alphaMap = alphaTex;
        material.alphaTest = 0.35;
        material.transparent = true;
      }
    }
    if (input.surfaceRelief && input.surfaceRelief.strength > 0) {
      const bumpTex = createProceduralReliefTexture(input.surfaceRelief);
      material.bumpMap = bumpTex;
      material.bumpScale = input.surfaceRelief.strength * 0.08;
    }
  }
  const clampedOpacity = Math.max(0, Math.min(1, input.opacity));
  if (clampedOpacity < 0.99) {
    material.transparent = true;
    material.opacity = clampedOpacity;
    material.depthWrite = false;
  }
  if (input.doubleSided) material.side = THREE.DoubleSide;
  // Transmission is a physical-material feature. Toon presets ignore it.
  if (material instanceof THREE.MeshPhysicalMaterial) {
    const allowTransmission = activePreviewTier ? activePreviewTier.transmission : true;
    if (input.transmission > 0 && allowTransmission) {
      if (usesTransmissionPass(input.transmission)) {
        material.transmission = input.transmission;
        material.transparent = true;
        material.opacity = clampedOpacity;
        material.thickness = 0.7;
        material.ior = 1.45;
      } else {
        // v0.14.9 (Fix 3): a low-transmission gem (the watch's 7 rubies at
        // 0.2) must NOT switch on Three.js's full-scene opaque re-render pass.
        // Beer's-Law tint + clearcoat + a high-IOR specular reads as a jewel
        // for a fraction of the cost; only true hero glass pays for refraction.
        applyLowTransmissionGem(material, input.transmission, clampedOpacity);
      }
    }
  }
  return material;
}

/**
 * v0.14.9 (Fix 3): collapse rigid, same-material Group3D parts into one
 * BatchedMesh per material (watch: screws, lugs, collars, gold rings).
 * Runs once at build time, after parenting and before normalisation, so the
 * assembly's world transforms are still the authored ones.
 */
function batchStaticGroup3dParts(assemblyGroup: THREE.Group): void {
  assemblyGroup.updateMatrixWorld(true);
  const invAssembly = assemblyGroup.matrixWorld.clone().invert();
  const candidates: THREE.Mesh[] = [];
  assemblyGroup.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.userData.staticBatchable) return;
    // Every ancestor up to the assembly must be rigid too, otherwise the
    // batch would freeze a part that rides a kinematic parent.
    let ancestor: THREE.Object3D | null = obj.parent;
    let rigid = true;
    while (ancestor && ancestor !== assemblyGroup) {
      if (ancestor.userData?.kinematic) rigid = false;
      ancestor = ancestor.parent;
    }
    if (rigid) candidates.push(obj as THREE.Mesh);
  });
  if (candidates.length < MIN_BATCH_PARTS) return;
  const byMaterial = new Map<THREE.Material, THREE.Mesh[]>();
  for (const mesh of candidates) {
    const mat = mesh.material as THREE.Material;
    const list = byMaterial.get(mat);
    if (list) list.push(mesh);
    else byMaterial.set(mat, [mesh]);
  }
  for (const [material, meshes] of byMaterial) {
    if (meshes.length < MIN_BATCH_PARTS) continue;
    const entries: StaticBatchEntry[] = [];
    for (const mesh of meshes) {
      mesh.updateWorldMatrix(true, false);
      entries.push({
        name: mesh.name,
        geometry: mesh.geometry,
        material,
        matrix: invAssembly.clone().multiply(mesh.matrixWorld),
        castShadow: mesh.castShadow,
        receiveShadow: mesh.receiveShadow,
        renderOrder: mesh.renderOrder,
        source: mesh,
      });
    }
    const batch = batchStaticGroupParts(entries);
    if (!batch) continue;
    batch.renderOrder = entries[0].renderOrder;
    assemblyGroup.add(batch);
    for (const mesh of meshes) mesh.removeFromParent();
  }
}

/**
 * v0.14.9 (Fix 2/3): identical Group3D part inputs share ONE material, so
 * `screw-1..5` / `lug-*` / collars stop minting a fresh material (and its
 * texture set) per part. Materials carrying the bbox-driven procedural-PBR
 * uniform are NEVER shared — that uniform is per-geometry.
 */
const group3dMaterialCache = new Map<string, THREE.Material>();
const GROUP3D_MATERIAL_CACHE_CAP = 512;

/** v0.17 PR2: max geometry extent (local units, optionally scaled) for hull sizing. */
function geometryWorldSize(geometry: THREE.BufferGeometry, scale?: readonly number[]): number {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const bb = geometry.boundingBox;
  if (!bb || bb.isEmpty()) return 1;
  const size = bb.getSize(new THREE.Vector3());
  const base = Math.max(size.x, size.y, size.z, 1e-4);
  const sMul = scale ? Math.max(Math.abs(scale[0] ?? 1), Math.abs(scale[1] ?? 1), Math.abs(scale[2] ?? 1)) : 1;
  return base * Math.max(1e-4, sMul);
}

/**
 * v0.17 PR2: apply resolved shading onto a FRESHLY created material (caller
 * owns it). Cel/matte/technical swap discards the base (disposed here);
 * emissive intent carries onto the replacement when it supports it.
 */
function applySlotShading(base: THREE.Material, resolved: ResolvedShading, input: SurfaceMaterialInput): THREE.Material {
  const applied = applyShadingToMaterial(base, resolved, (mode) => {
    const cel = buildCelMaterial(mode, {
      colorHex: input.primitiveColor,
      opacity: input.opacity,
      cel: resolved.cel,
      rimStrength: resolved.rimStrength,
      shadowTintHex: resolved.shadowTintHex,
      doubleSided: input.doubleSided,
    });
    const celStd = cel as THREE.MeshStandardMaterial;
    if ('emissive' in celStd && celStd.emissive) {
      celStd.emissive.set(input.emissiveColor);
      celStd.emissiveIntensity = input.emissiveIntensity;
    }
    return cel;
  });
  if (applied.base !== base) base.dispose();
  return applied.base;
}

function acquireGroup3dMaterial(
  input: SurfaceMaterialInput,
  silhouetteState: 'normal' | 'flashNegative' | 'flatSilhouette',
  shading?: ResolvedShading,
  forcePrivate = false
): THREE.Material {
  // v0.15.03: key on the MATERIAL fields only. Callers pass the whole
  // resolved part (id/position/scale vary per part), so stringifying the
  // input object never shared a material across parts — every part minted
  // its own, and static batching (which buckets by material) could never
  // fire in production. Deform/custom-shader parts attach per-material
  // shader state downstream, so they keep private materials.
  const partLike = input as SurfaceMaterialInput & {
    deform3d?: StageLayer['deform3d'];
    customVertexShader?: string;
    customFragmentShader?: string;
    materialKeyframes?: StageLayer['materialKeyframes'];
  };
  // v0.17 PR2: keyframed slots mutate per frame and cutaway slots carry a
  // per-material plane — both keep private materials like deform/custom.
  if (isDeformActive(partLike.deform3d) || partLike.customVertexShader || partLike.customFragmentShader || hasMaterialKeyframes(partLike.materialKeyframes) || forcePrivate) {
    const base = createSurfaceMaterial(input, silhouetteState);
    return shading && shadingNeedsMaterial(shading) ? applySlotShading(base, shading, input) : base;
  }
  const shadingKey = shading && shadingNeedsMaterial(shading) ? `|shading:${shadingSlotKey(shading)}` : '';
  const key = `${silhouetteState}|${JSON.stringify({
    material3d: input.material3d,
    primitiveColor: input.primitiveColor,
    opacity: input.opacity,
    emissiveColor: input.emissiveColor,
    emissiveIntensity: input.emissiveIntensity,
    transmission: input.transmission,
    tipFade: input.tipFade,
    doubleSided: input.doubleSided,
    alphaMaskSvgPath: input.alphaMaskSvgPath,
    surfaceRelief: input.surfaceRelief,
    surfaceGradient: input.surfaceGradient,
    surfaceMap: input.surfaceMap,
    pbr: input.pbr,
  })}${shadingKey}`;
  const hit = group3dMaterialCache.get(key);
  if (hit) return hit;
  const created = createSurfaceMaterial(input, silhouetteState);
  const mat = shading && shadingNeedsMaterial(shading) ? applySlotShading(created, shading, input) : created;
  if ((mat as THREE.MeshPhysicalMaterial).userData?.m2mProceduralPbr) return mat;
  while (group3dMaterialCache.size >= GROUP3D_MATERIAL_CACHE_CAP) {
    const oldest = group3dMaterialCache.keys().next();
    if (oldest.done) break;
    const victim = group3dMaterialCache.get(oldest.value);
    group3dMaterialCache.delete(oldest.value);
    victim?.dispose();
  }
  group3dMaterialCache.set(key, mat);
  return mat;
}

/** Zero-thickness sheets never take part in rigid batching (depth artefacts). */
function zeroThicknessSheetFor(part: ResolvedGroup3DPart): boolean {
  return part.kind === 'Sheet3D' || (part.kind === 'Extrude3D' && part.extrudeDepth <= 0.0001);
}

function createPrimitiveSurfaceMaterial(layer: StageLayer, silhouetteState: 'normal' | 'flashNegative' | 'flatSilhouette' = 'normal'): THREE.Material {
  return createSurfaceMaterial(layer, silhouetteState);
}

function createDecalTexture(decal: Primitive3DFaceDecal): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  if (decal.backgroundColor) {
    ctx.fillStyle = decal.backgroundColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  if (decal.kind === 'text' && decal.text) {
    const targetSize = 300 * decal.scale;
    let fontSize = Math.max(24, targetSize);
    ctx.font = `800 ${fontSize}px system-ui, sans-serif`;
    while (ctx.measureText(decal.text).width > 440 * decal.scale && fontSize > 22) {
      fontSize -= 4;
      ctx.font = `800 ${fontSize}px system-ui, sans-serif`;
    }
    ctx.fillStyle = decal.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(decal.text, 256, 256, 440 * decal.scale);
  } else if (decal.kind === 'icon' && decal.iconSlug) {
    if (decal.iconSlug === 'brand:usdc') {
      const r = 154 * decal.scale;
      ctx.strokeStyle = decal.color;
      ctx.lineWidth = Math.max(10, 24 * decal.scale);
      ctx.beginPath();
      ctx.arc(256, 256, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = decal.color;
      ctx.font = `800 ${Math.round(210 * decal.scale)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('$', 256, 260);
    } else {
      const icon = ICON_DRAWINGS[decal.iconSlug];
      if (!icon || typeof Path2D === 'undefined') return null;
      const paths = icon.paths.map((path) => new Path2D(path));
      ctx.save();
      ctx.translate(256 - 12 * 14 * decal.scale, 256 - 12 * 14 * decal.scale);
      ctx.scale(14 * decal.scale, 14 * decal.scale);
      ctx.fillStyle = decal.color;
      ctx.strokeStyle = decal.color;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const path of paths) icon.fill ? ctx.fill(path) : ctx.stroke(path);
      ctx.restore();
    }
  } else if (decal.kind === 'path' && decal.pathData && typeof Path2D !== 'undefined') {
    const path = new Path2D(decal.pathData);
    ctx.save();
    ctx.translate(256, 256);
    const unit = 4.3 * decal.scale;
    ctx.scale(unit, unit);
    ctx.translate(-50, -50);
    ctx.fillStyle = decal.color;
    ctx.fill(path);
    ctx.restore();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  // v0.14.9 (Fix 2): face decals used to mint a FRESH CanvasTexture per part
  // per build — the Caliber 01 leak (205 textures for 13 surfaceMap parts).
  // Dedupe by content so a reopen allocates zero new textures.
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = getSurfaceTextureAnisotropy();
  texture.needsUpdate = true;
  return rememberSurfaceTexture(`decal:${JSON.stringify(decal)}`, texture);
}

function addFaceDecal(pivot: THREE.Group, shape: Primitive3DShape, face: string, decal: Primitive3DFaceDecal, opacity: number): void {
  const texture = createDecalTexture(decal);
  if (!texture) return;
  const d = getPrimitiveDimensions(shape);
  const overlayMaterial = new THREE.MeshBasicMaterial({ map: texture, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  let width = d.width * 0.78;
  let height = d.height * 0.78;
  const position = new THREE.Vector3();
  const rotation = new THREE.Euler();
  const lift = 0.012;
  if (face === 'front') position.z = d.depth / 2 + lift;
  else if (face === 'back') { position.z = -d.depth / 2 - lift; rotation.y = Math.PI; }
  else if (face === 'right') { position.x = d.width / 2 + lift; rotation.y = Math.PI / 2; width = d.depth * 0.76; }
  else if (face === 'left') { position.x = -d.width / 2 - lift; rotation.y = -Math.PI / 2; width = d.depth * 0.76; }
  else if (face === 'top') { position.y = d.height / 2 + lift; rotation.x = -Math.PI / 2; height = d.depth * 0.76; }
  else if (face === 'bottom') { position.y = -d.height / 2 - lift; rotation.x = Math.PI / 2; height = d.depth * 0.76; }
  const decalMesh = new THREE.Mesh(new THREE.PlaneGeometry(Math.max(0.04, width * 0.9), Math.max(0.04, height * 0.9)), overlayMaterial);
  decalMesh.position.copy(position);
  decalMesh.rotation.copy(rotation);
  decalMesh.renderOrder = 2;
  pivot.add(decalMesh);
}

function particleGeometry(shape: StageLayer['particleShape3d']): THREE.BufferGeometry {
  if (shape === 'sphere') return new THREE.SphereGeometry(0.064, 10, 8);
  if (shape === 'coin') {
    const geometry = new THREE.CylinderGeometry(0.075, 0.075, 0.035, 12, 1, false);
    geometry.rotateX(Math.PI / 2);
    return geometry;
  }
  return new THREE.BoxGeometry(0.12, 0.12, 0.12);
}

function seededUnit(seed: number, i: number, channel: number): number {
  let value = (seed + Math.imul(i + 1, 0x9e3779b1) + Math.imul(channel + 1, 0x85ebca6b)) | 0;
  value ^= value >>> 16;
  value = Math.imul(value, 0x7feb352d);
  value ^= value >>> 15;
  value = Math.imul(value, 0x846ca68b);
  value ^= value >>> 16;
  return (value >>> 0) / 4294967296;
}

type Vec3Tuple = [number, number, number];
function sphericalPoint(i: number, count: number, radius = 0.86): Vec3Tuple {
  const y = 1 - ((i + 0.5) / count) * 2;
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const theta = Math.PI * (3 - Math.sqrt(5)) * i;
  return [Math.cos(theta) * r * radius, y * radius, Math.sin(theta) * r * radius];
}

function targetPoint(shape: Primitive3DShape, i: number, count: number, seed: number, knotP = 2, knotQ = 3, tubeRadius = 0.06): Vec3Tuple {
  if (shape === 'sphere' || shape === 'roundedCube') {
    if (shape === 'sphere') return sphericalPoint(i, count, 0.82);
    return [
      (seededUnit(seed, i, 1) - 0.5) * 1.42,
      (seededUnit(seed, i, 2) - 0.5) * 1.42,
      (seededUnit(seed, i, 3) - 0.5) * 1.42,
    ];
  }
  if (shape === 'coin' || shape === 'cylinder') {
    const p = sphericalPoint(i, count, 0.8);
    return [p[0], p[1], (seededUnit(seed, i, 4) - 0.5) * 0.12];
  }
  if (shape === 'phone') return [(seededUnit(seed, i, 1) - 0.5) * 0.76, (seededUnit(seed, i, 2) - 0.5) * 1.5, (seededUnit(seed, i, 3) - 0.5) * 0.06];
  if (shape === 'torus') {
    const angle = (i / count) * Math.PI * 2;
    const around = seededUnit(seed, i, 2) * Math.PI * 2;
    const ring = 0.58 + Math.cos(around) * 0.12;
    return [Math.cos(angle) * ring, Math.sin(around) * 0.12, Math.sin(angle) * ring];
  }
  if (shape === 'torusKnot') {
    const u = (i / Math.max(1, count)) * Math.PI * 2 * knotP;
    const q = knotQ / knotP * u; const r = 0.52 * (2 + Math.cos(q)) * 0.5;
    const a = seededUnit(seed, i, 5) * Math.PI * 2;
    return [r * Math.cos(u) + tubeRadius * Math.cos(a) * Math.cos(u), r * Math.sin(u) + tubeRadius * Math.cos(a) * Math.sin(u), 0.52 * Math.sin(q) * 0.5 + tubeRadius * Math.sin(a)];
  }
  if (shape === 'capsule') return [(seededUnit(seed, i, 1) - 0.5) * 0.7, (seededUnit(seed, i, 2) - 0.5) * 1.5, (seededUnit(seed, i, 3) - 0.5) * 0.7];
  return [(seededUnit(seed, i, 1) - 0.5) * 1.4, (seededUnit(seed, i, 2) - 0.5) * 1.4, 0];
}

/**
 * Blueprint R5 / Pillar 3: swarm extensions. Pure and index-seeded: the same index and time always give
 * the same point, so seeks and export match. Both stay inside the 1.8-unit cube the other formations use.
 */
export function spiralPoint(i: number, count: number, timeSec: number): Vec3Tuple {
  const t = count <= 1 ? 0 : i / (count - 1);
  const angle = t * Math.PI * 6 + timeSec * 0.9;
  const radius = 0.15 + 0.7 * t;
  return [Math.cos(angle) * radius, (t - 0.5) * 1.6, Math.sin(angle) * radius];
}

export function lissajousPoint(i: number, count: number, timeSec: number): Vec3Tuple {
  const t = count <= 1 ? 0 : i / (count - 1);
  const phase = t * Math.PI * 2;
  return [
    0.8 * Math.sin(3 * phase + timeSec * 0.7),
    0.8 * Math.sin(2 * phase + timeSec * 0.5),
    0.8 * Math.sin(5 * phase + timeSec * 0.3),
  ];
}

function sourcePoint(formation: StageLayer['swarmFormation'], i: number, count: number, timeSec: number, progress: number, seed: number): Vec3Tuple {
  if (formation === 'physicsSettle') {
    // Read-only lookup of the Rapier pre-bake. Without a bake yet, fall back to the wave formation.
    const bake = getSettleBake(count, seed);
    if (bake) return sampleSettlePosition(bake, i, timeSec);
    return sourcePoint('wave', i, count, timeSec, progress, seed);
  }
  if (formation === 'grid') {
    const side = Math.ceil(Math.cbrt(count));
    const a = i % side; const b = Math.floor(i / side) % side; const c = Math.floor(i / (side * side));
    const step = 1.8 / Math.max(1, side - 1);
    return [a * step - 0.9, b * step - 0.9, c * step - 0.9];
  }
  if (formation === 'sphere') return sphericalPoint(i, count, 0.88);
  if (formation === 'spiral') return spiralPoint(i, count, timeSec);
  if (formation === 'lissajous') return lissajousPoint(i, count, timeSec);
  if (formation === 'vortex') {
    const angle = i * 2.399963 + timeSec * 1.4;
    const radius = 0.22 + 0.58 * ((i % 29) / 28);
    return [Math.cos(angle) * radius, ((i % 31) / 30 - 0.5) * 1.5, Math.sin(angle) * radius];
  }
  if (formation === 'explode') {
    const p = sphericalPoint(i, count, 0.3 + progress * 1.3);
    return [p[0], p[1], p[2]];
  }
  const x = (i / Math.max(1, count - 1) - 0.5) * 2.25;
  const y = Math.sin(i * 0.43 + timeSec * 1.8) * 0.24;
  const z = Math.cos(i * 0.21 + timeSec * 0.72) * 0.42 + (seededUnit(seed, i, 9) - 0.5) * 0.16;
  return [x, y, z];
}

function sampleSwarmTargets(layer: StageLayer, count: number, seed: number): SampledSurfaceCloud | undefined {
  const mode: PointSamplingMode = layer.pointSamplingMode ?? 'auto';
  if (layer.swarmSource === 'earthContinents') {
    return sampleEarthContinents(count, seed, { silhouetteDots: layer.earthSilhouetteDots, mode });
  }
  if (layer.swarmSource === 'Group3D' && layer.parts3d?.length) {
    const { assemblyGroup } = buildGroup3dAssembly(layer, 'normal');
    const sampled = sampleGroupSurface(assemblyGroup, count, seed, mode, layer.edgeEmphasis);
    disposeObject3dResources(assemblyGroup);
    return sampled;
  }
  if (
    layer.swarmSource === 'Extrude3D' ||
    layer.swarmSource === 'Lathe3D' ||
    layer.swarmSource === 'Tube3D' ||
    layer.swarmSource === 'CSG3D' ||
    layer.swarmSource === 'Sheet3D' ||
    layer.swarmSource === 'Text3D'
  ) {
    try {
      const geo = buildProceduralGeometry({ ...geometrySpecFor(layer), assembly3d: layer.swarmSource, text3d: layer.swarmSource === 'Text3D' ? { text: layer.text3dString ?? layer.text ?? '', fontFamily: layer.text3dFontFamily ?? 'system-ui', fontSize: layer.text3dFontSize, fontWeight: layer.fontAxisWeight ?? layer.fontWeight ?? 700, letterSpacingEm: layer.letterSpacingEm, fontStyle: layer.fontStyleOverride } : undefined });
      const defaultMode: PointSamplingMode =
        layer.swarmSource === 'Lathe3D' || layer.swarmSource === 'Tube3D' ? 'lattice' : 'poisson';
      const sampled = sampleObjectSurface(geo, count, seed, mode === 'auto' ? defaultMode : mode, layer.edgeEmphasis);
      geo.dispose();
      return sampled;
    } catch {
      return undefined;
    }
  }
  if (layer.particleShape3d === 'dot' || layer.colorGradient) {
    if (layer.swarmTargetShape === 'torusKnot' || (layer.edgeEmphasis > 0 && layer.swarmTargetShape !== 'sphere')) {
      const geo = getPrimitiveGeometry(layer.swarmTargetShape, layer.bevelRadius, layer.knotP, layer.knotQ, layer.tubeRadius);
      const cloud = sampleObjectSurface(geo, count, seed, mode, layer.edgeEmphasis); geo.dispose(); return cloud;
    }
    if (layer.swarmTargetShape === 'sphere') return sampleSphericalCloud(count, seed, mode, 0.86);
    if (mode === 'auto' || mode === 'lattice') {
      return sampleAnalyticalLattice(layer.swarmTargetShape, count, seed);
    }
    const positions = new Float32Array(count * 3);
    const normals = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const p = targetPoint(layer.swarmTargetShape, i, count, seed, layer.knotP, layer.knotQ, layer.tubeRadius);
      const o = i * 3;
      positions[o] = p[0];
      positions[o + 1] = p[1];
      positions[o + 2] = p[2];
      const len = Math.hypot(p[0], p[1], p[2]) || 1;
      normals[o] = p[0] / len;
      normals[o + 1] = p[1] / len;
      normals[o + 2] = p[2] / len;
    }
    return { positions, normals };
  }
  return undefined;
}

function makeVoxelSwarm(layer: StageLayer, pivot: THREE.Group, silhouetteState: 'normal' | 'flashNegative' | 'flatSilhouette', opts?: ProceduralForegroundBuildOptions): VoxelSwarmData {
  const cap = activePreviewTier?.maxSwarmParticles ?? Infinity;
  const count = Math.min(layer.particleCount, cap);
  const palette = layer.particlePalette.length ? layer.particlePalette : ['#84CC16', '#8B5CF6'];
  const seed = layer.vectorSeed || 1;
  const pointTargets = sampleSwarmTargets(layer, count, seed);

  if (layer.particleShape3d === 'dot' && pointTargets) {
    const geo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(new Float32Array(pointTargets.positions), 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', posAttr);
    geo.setAttribute('normal', new THREE.BufferAttribute(pointTargets.normals, 3));
    const colors = computePointCloudColors(pointTargets.positions, pointTargets.normals, count, layer.colorGradient, palette);
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    const alphaScales = pointTargets.alphaScales ?? new Float32Array(count).fill(1);
    geo.setAttribute('aAlphaScale', new THREE.BufferAttribute(alphaScales, 1));
    const mat = createPointCloudDotMaterial({
      particleSize: layer.particleSize ?? 0.025,
      opacity: layer.opacity,
      pointOpacity: layer.pointOpacity ?? 1,
      depthFade: layer.depthFade ?? 0,
      backfaceOpacity: layer.backfaceOpacity ?? 1,
      fresnelBoost: layer.pointFresnelBoost ?? 0.35,
    });
    const points = new THREE.Points(geo, mat);
    points.name = 'point-cloud-dots';
    points.frustumCulled = false;
    points.onBeforeRender = (_renderer, _scene, camera) => {
      updatePointCloudObjectDepthUniforms(points, camera);
    };
    pivot.add(points);
    return { count, meshes: [], points, pointTargets, shape: layer.particleShape3d, targetShape: layer.swarmTargetShape, knotP: layer.knotP, knotQ: layer.knotQ, tubeRadius: layer.tubeRadius, formation: layer.swarmFormation, seed };
  }

  const geometry = particleGeometry(layer.particleShape3d === 'dot' ? 'sphere' : layer.particleShape3d);
  const meshes: SwarmInstanceMesh[] = [];
  for (let colorIndex = 0; colorIndex < palette.length; colorIndex++) {
    const indices = Array.from({ length: count }, (_, i) => i).filter((i) => i % palette.length === colorIndex);
    if (!indices.length) continue;
    const color = palette[colorIndex];
    let material = createStudio3DMaterial({ preset: layer.material3d, colorHex: color, opacity: layer.opacity, silhouetteState });
    if (material instanceof THREE.MeshPhysicalMaterial) {
      material.emissive.set(color);
      material.emissiveIntensity = 0.16;
    }
    // v0.17 PR2: layer shading applies per swarm colour slot.
    const swarmShading = resolveShadingCascade({ layer, beat: opts?.beatShading, skill: opts?.skillShading });
    if (shadingNeedsMaterial(swarmShading)) {
      material = applySlotShading(material, swarmShading, {
        material3d: layer.material3d,
        primitiveColor: color,
        opacity: layer.opacity,
        emissiveColor: color,
        emissiveIntensity: 0.16,
        transmission: layer.transmission ?? 0,
      }) as typeof material;
    }
    const mesh = new THREE.InstancedMesh(geometry, material, indices.length);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // Massive swarms skip shadow casting and per-frame bounding sphere rebuilds for predictable frame times.
    const massive = count > 300;
    mesh.castShadow = layer.castShadow3d && layer.opacity > 0.001 && !massive;
    mesh.receiveShadow = layer.castShadow3d && !massive;
    if (massive) mesh.frustumCulled = false;
    mesh.userData.swarmIndices = indices;
    meshes.push({ mesh, indices });
    pivot.add(mesh);
  }
  return { count, meshes, pointTargets, shape: layer.particleShape3d, targetShape: layer.swarmTargetShape, knotP: layer.knotP, knotQ: layer.knotQ, tubeRadius: layer.tubeRadius, formation: layer.swarmFormation, seed };
}

const _swarmMat = new THREE.Matrix4();
const _swarmPos = new THREE.Vector3();
const _swarmQuat = new THREE.Quaternion();
const _swarmScale = new THREE.Vector3();
const _swarmEuler = new THREE.Euler();

function updateVoxelSwarm(group: THREE.Group, layer: StageLayer, timeSec: number): void {
  const data = group.userData.voxelSwarm as VoxelSwarmData | undefined;
  if (!data) return;
  const progress = Math.max(0, Math.min(1, layer.formationProgress));
  const mixToTarget = layer.swarmFormation === 'coalesceToTarget';
  const sourceFormation = mixToTarget ? 'wave' : layer.swarmFormation;
  const mix = mixToTarget ? progress : 0;

  if (data.points && data.pointTargets) {
    const posAttr = data.points.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const targets = data.pointTargets.positions;
    if (mix >= 0.999) {
      arr.set(targets);
    } else {
      for (let i = 0; i < data.count; i++) {
        const source = sourcePoint(sourceFormation, i, data.count, timeSec, progress, data.seed);
        const o = i * 3;
        arr[o] = source[0] + (targets[o] - source[0]) * mix;
        arr[o + 1] = source[1] + (targets[o + 1] - source[1]) * mix;
        arr[o + 2] = source[2] + (targets[o + 2] - source[2]) * mix;
      }
    }
    posAttr.needsUpdate = true;
    if (mix < 0.999) data.points.geometry.boundingSphere = null;
    const mat = data.points.material;
    if (mat instanceof THREE.ShaderMaterial) {
      mat.uniforms.uOpacity.value = layer.opacity;
      mat.uniforms.uPointOpacity.value = layer.pointOpacity ?? 1;
      mat.uniforms.uDepthFade.value = layer.depthFade ?? 0;
      mat.uniforms.uBackfaceOpacity.value = layer.backfaceOpacity ?? 1;
      mat.uniforms.uFresnelBoost.value = layer.pointFresnelBoost ?? 0.35;
    }
    return;
  }

  const sizeMul = layer.particleSize ? Math.max(0.2, layer.particleSize / 0.025) : 1;
  for (const set of data.meshes) {
    const indices = set.indices;
    for (let localIndex = 0; localIndex < indices.length; localIndex++) {
      const index = indices[localIndex];
      const source = sourcePoint(sourceFormation, index, data.count, timeSec, progress, data.seed);
      let tx: number, ty: number, tz: number;
      if (data.pointTargets) {
        const o = index * 3;
        tx = data.pointTargets.positions[o];
        ty = data.pointTargets.positions[o + 1];
        tz = data.pointTargets.positions[o + 2];
      } else {
        const target = targetPoint(data.targetShape, index, data.count, data.seed, data.knotP, data.knotQ, data.tubeRadius);
        tx = target[0]; ty = target[1]; tz = target[2];
      }
      _swarmPos.set(
        source[0] + (tx - source[0]) * mix,
        source[1] + (ty - source[1]) * mix,
        source[2] + (tz - source[2]) * mix,
      );
      const baseSize = (0.65 + seededUnit(data.seed, index, 5) * 0.72) * sizeMul;
      const wobble = sourceFormation === 'wave' && !mixToTarget ? 0.84 + Math.sin(timeSec * 3.2 + index) * 0.16 : 1;
      _swarmScale.setScalar(baseSize * wobble);
      _swarmEuler.set(timeSec * 0.7 + seededUnit(data.seed, index, 6) * Math.PI, timeSec * 0.5, seededUnit(data.seed, index, 7) * Math.PI);
      _swarmQuat.setFromEuler(_swarmEuler);
      _swarmMat.compose(_swarmPos, _swarmQuat, _swarmScale);
      set.mesh.setMatrixAt(localIndex, _swarmMat);
    }
    set.mesh.instanceMatrix.needsUpdate = true;
    if (data.count <= 300) set.mesh.computeBoundingSphere();
  }
}

/** Single source of truth for which assemblies are built procedurally (Stage and export both call this). */
export function isProceduralForegroundAssembly(assembly: StageLayer['assembly3d']): boolean {
  return assembly === 'Primitive3D' || assembly === 'VoxelSwarm3D' || assembly === 'Asset3D' || assembly === 'Scene3D' || assembly === 'Group3D' || assembly === 'ShaderStage3D' || assembly === 'ParametricScript3D' || isProceduralGeometryAssembly(assembly);
}

/**
 * v0.12.13 (Bug 1): webfont readiness flag for Text3D layers. A Frame-0 build
 * that had to fall back to a generic face carries `pending`; once the authored
 * face loads the signature changes and the Stage rebuilds with real glyphs —
 * a failed/deferred font load can no longer pin an empty or fallback group
 * for the whole beat (the Stage cache key is this signature).
 */
function text3dFontReadyFlag(layer: StageLayer): string {
  if (layer.assembly3d !== 'Text3D') return 'na';
  const family = layer.text3dFontFamily ?? '';
  if (!family) return 'na';
  const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
  if (!fonts || typeof fonts.check !== 'function') return 'na';
  try {
    const weight = layer.fontAxisWeight ?? layer.fontWeight ?? 700;
    const size = Math.max(16, layer.text3dFontSize ?? 120);
    return fonts.check(`${weight} ${size}px ${family}`) ? 'ready' : 'pending';
  } catch {
    return 'na';
  }
}

/**
 * v0.15.02 — build-time coordinate-space context. In a `worldMeters` beat
 * the authored coordinates ARE metres: the legacy 1.6-unit auto-fit and
 * origin re-centring are skipped entirely (1 unit = 1 m; authored `y=0`
 * stays world `y=0`) and static part batching is disabled so per-part
 * Box3s survive for parity measurement. The shared placement solver still
 * owns the uniform `worldScaleMeters` scale — the builder never applies
 * it, so there is zero double-offset. Production callers thread
 * `beat.coordinateSpace` (Stage prewarm/main loop, export rig) and pass it
 * into the pool signature so a legacy-fit group can never be reused
 * inside a worldMeters beat (or vice versa).
 */
export interface ProceduralForegroundBuildOptions {
  coordinateSpace?: 'stageNormalized' | 'worldMeters';
  /** v0.17 PR2: beat-level shading rung (part > layer > beat > Skill > default). */
  beatShading?: ShadingCascadeInputs['beat'];
  /** v0.17 PR2: Skill lookDev3d shading rung. */
  skillShading?: ShadingCascadeInputs['skill'];
  /**
   * v0.15.03: skip static part batching (per-part meshes stay addressable
   * for Box3 measurement in tests/tooling). Production builds always batch
   * — colliders are authored-data-only, never scene queries, so merging
   * static meshes cannot desync collision from render.
   */
  disableStaticBatching?: boolean;
}

export function proceduralForegroundSignature(layer: StageLayer, silhouetteState: 'normal' | 'flashNegative' | 'flatSilhouette' = 'normal', frame?: SharedFrame, coordinateSpace?: 'stageNormalized' | 'worldMeters', shadingCascade?: { beat?: ShadingCascadeInputs['beat']; skill?: ShadingCascadeInputs['skill'] } | null): string {
  return JSON.stringify([frame ?? null,
    layer.assembly3d, layer.primitiveShape, layer.knotP, layer.knotQ, layer.envPreset, layer.envIntensity, layer.envBounceColor, layer.envBounceIntensity, layer.primitiveColor, layer.material3d, layer.bevelRadius, layer.assembly3d === 'Group3D' ? null : layer.opacity, layer.castShadow3d, silhouetteState,
    layer.emissiveColor, layer.emissiveIntensity, layer.transmission, layer.tipFade, layer.faceDecals,
    layer.particleCount, layer.particleShape3d, layer.particleSize, layer.particlePalette, layer.swarmFormation,
    layer.swarmTargetShape, layer.swarmSource, layer.pointSamplingMode, layer.pointOpacity, layer.pointFresnelBoost, layer.edgeEmphasis, layer.earthSilhouetteDots, layer.colorGradient, layer.depthFade, layer.backfaceOpacity, layer.vectorSeed,
    layer.geometryPathData, layer.extrudeDepth, layer.bevelSize, layer.bevelThickness, layer.bevelSegments, layer.subdivisions,
    layer.text3dString, layer.text, layer.text3dFontFamily, layer.text3dFontSize, layer.fontAxisWeight, layer.fontWeight, layer.letterSpacingEm, layer.fontStyleOverride,
    text3dFontReadyFlag(layer),
    layer.latheProfile, layer.tubePoints, layer.tubeRadius, layer.tubeTaper, layer.geometrySegments,
    layer.materialGraph, layer.csgOperation, layer.csgBaseShape, layer.csgToolShape, layer.csgToolOffset, layer.csgToolScale,
    layer.asset, layer.params, layer.scene, layer.thingInstance, layer.partTemplates3d, layer.parts3d, layer.deform3d, layer.explode3d,
    layer.alphaMaskSvgPath, layer.surfaceRelief, layer.surfaceGradient, layer.surfaceMap, layer.pbr,
    layer.shadingMode, layer.celConfig, layer.edgeStyle, layer.materialKeyframes, layer.cutaway3d,
    shadingCascade?.beat ?? null, shadingCascade?.skill ?? null,
    layer.shaderPreset, layer.customVertexShader, layer.customFragmentShader, layer.shaderIntensity, layer.shaderSpeed,
    layer.assembly3d === 'ParametricScript3D'
      ? [layer.parametricScript3d, parametricCompileState(layer.parametricScript3d ?? ''), layer.glbNodeOverrides ?? null]
      : null,
      ...(coordinateSpace === 'worldMeters' ? ['coordinateSpace:worldMeters'] : []),
  ]);
}

/** The geometry inputs of a procedural layer. Stage and Export build from this one shape. */
export function geometrySpecFor(layer: StageLayer): ProceduralGeometrySpec {
  // Callers pass only procedural geometry layers (see isProceduralGeometryAssembly).
  return {
    assembly3d: layer.assembly3d as ProceduralGeometrySpec['assembly3d'],
    // Phase C (R5.1): Text3D carries its own type settings; the font stack is
    // resolved by the caller so Stage and export use the same face.
    text3d: layer.assembly3d === 'Text3D'
      ? {
          text: layer.text3dString ?? layer.text ?? '',
          fontFamily: layer.text3dFontFamily ?? '"Inter Variable", "Inter", system-ui, sans-serif',
          fontSize: layer.text3dFontSize ?? 120,
          fontWeight: layer.fontAxisWeight ?? layer.fontWeight ?? 700,
          letterSpacingEm: layer.letterSpacingEm,
          fontStyle: layer.fontStyleOverride,
        }
      : undefined,
    geometryPathData: layer.geometryPathData,
    extrudeDepth: layer.extrudeDepth,
    bevelSize: layer.bevelSize,
    bevelThickness: layer.bevelThickness,
    bevelSegments: layer.bevelSegments,
    subdivisions: layer.subdivisions,
    latheProfile: layer.latheProfile,
    tubePoints: layer.tubePoints,
    tubeRadius: layer.tubeRadius,
    tubeTaper: layer.tubeTaper,
    geometrySegments: layer.geometrySegments,
    csg: layer.csgOperation ? {
      operation: layer.csgOperation,
      baseShape: layer.csgBaseShape,
      toolShape: layer.csgToolShape,
      toolOffset: layer.csgToolOffset,
      toolScale: layer.csgToolScale,
    } : undefined,
  };
}

/** The shared frame for a layer's frameId, from the other geometry layers in the same beat. Undefined when none. */
export function sharedFrameForLayer(beatLayers: readonly StageLayer[], layer: StageLayer): SharedFrame | undefined {
  if (!layer.frameId || !isProceduralGeometryAssembly(layer.assembly3d)) return undefined;
  const members = beatLayers
    .filter((l) => l.frameId === layer.frameId && isProceduralGeometryAssembly(l.assembly3d))
    .map(geometrySpecFor);
  return sharedFrameFor(members);
}

export function evaluateOscillateWave(
  phase: number,
  waveShape: 'sine' | 'easeInOut' | 'asymmetricStroke' | 'bounce' = 'sine',
  powerRatio = 0.35,
): number {
  if (waveShape === 'sine') return Math.sin(phase);
  if (waveShape === 'bounce') return Math.abs(Math.sin(phase)) * 2 - 1;
  const u = (((phase / (Math.PI * 2)) % 1) + 1) % 1;
  if (waveShape === 'easeInOut') {
    const h = u < 0.5 ? u * 2 : (1 - u) * 2;
    return (3 * h * h - 2 * h * h * h) * 2 - 1;
  }
  const p = Math.min(0.85, Math.max(0.15, powerRatio));
  const h = u < p ? u / p : 1 - (u - p) / (1 - p);
  return (3 * h * h - 2 * h * h * h) * 2 - 1;
}

const groupPartOpacityBaselines = new WeakMap<THREE.Material, { opacity: number; transparent: boolean; depthWrite: boolean }>();

/** Group opacity is a layer-wide fade; preserve each part's authored/material opacity underneath it. */
function applyGroup3dLayerOpacity(group: THREE.Group, opacity: number, partFades?: ReadonlyMap<string, number>): void {
  const layerFade = Math.max(0, Math.min(1, Number.isFinite(opacity) ? opacity : 1));
  group.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || (!mesh.userData.groupPartId && !(mesh.name === 'toon-outline' && mesh.parent?.userData.groupPartId))) return;
    const partId = (mesh.userData.groupPartId ?? mesh.parent?.userData.groupPartId) as string | undefined;
    const fade = layerFade * (partId && partFades ? partFades.get(partId) ?? 1 : 1);
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      let baseline = groupPartOpacityBaselines.get(material);
      if (!baseline) {
        baseline = { opacity: material.opacity, transparent: material.transparent, depthWrite: material.depthWrite };
        groupPartOpacityBaselines.set(material, baseline);
      }
      const transparent = baseline.transparent || fade < 0.999;
      const depthWrite = baseline.depthWrite && fade >= 0.999;
      if (material.transparent !== transparent || material.depthWrite !== depthWrite) material.needsUpdate = true;
      material.opacity = baseline.opacity * fade;
      if (material instanceof THREE.ShaderMaterial && material.uniforms.uOpacity) material.uniforms.uOpacity.value = material.opacity;
      material.transparent = transparent;
      material.depthWrite = depthWrite;
    }
  });
}

interface ResolvedGroup3DPart {
  id: string;
  parentPartId?: string;
  attachToDeformedParent?: boolean;
  kind: 'Primitive3D' | 'Extrude3D' | 'Sheet3D' | 'Lathe3D' | 'Tube3D' | 'CSG3D' | 'Text3D' | 'Pivot3D';
  pivot?: [number, number, number];
  /** Symmetry-expanded copy: geometry is flipped across this axis at build. */
  mirrorAxis?: 'x' | 'y' | 'z';
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
  primitiveShape: Primitive3DShape;
  knotP: number;
  knotQ: number;
  bevelRadius: number;
  geometryPathData?: string;
  extrudeDepth: number;
  bevelSize?: number;
  bevelThickness?: number;
  bevelSegments?: number;
  subdivisions?: number;
  latheProfile?: Group3DPart['latheProfile'];
  tubePoints?: Group3DPart['tubePoints'];
  tubeRadius: number;
  tubeTaper: number;
  geometrySegments: number;
  pointWeight?: number;
  text3d?: ProceduralGeometrySpec['text3d'];
  csgOperation?: Group3DPart['csgOperation'];
  csgBaseShape: 'box' | 'sphere' | 'cylinder' | 'torus';
  csgToolShape: 'box' | 'sphere' | 'cylinder' | 'torus';
  csgToolOffset: [number, number, number];
  csgToolScale: number;
  material3d: StageLayer['material3d'];
  primitiveColor: string;
  hasExplicitMaterial: boolean;
  emissiveColor: string;
  emissiveIntensity: number;
  transmission: number;
  opacity: number;
  tipFade: number;
  doubleSided: boolean;
  renderOrder: number;
  radialArray?: Group3DPart['radialArray'];
  oscillate?: Group3DPart['oscillate'];
  deform3d?: StageLayer['deform3d'];
  spinSpeed?: [number, number, number];
  /** Phase C (R5.8): progress-driven part channels. */
  hinge?: Group3DPart['hinge'];
  translate?: Group3DPart['translate'];
  /** Macro 3D (v0.13.5): exploded-assembly config, gear coupling and part keyframes. */
  explode?: Group3DPart['explode'];
  coupledToPartId?: string;
  gearRatio?: number;
  couplingAxis?: 'x' | 'y' | 'z';
  motionKeyframes?: Group3DPart['motionKeyframes'];
  alphaMaskSvgPath?: string;
  surfaceRelief?: StageLayer['surfaceRelief'];
  surfaceGradient?: StageLayer['surfaceGradient'];
  surfaceMap?: StageLayer['surfaceMap'];
  pbr?: StageLayer['pbr'];
  /** v0.17 PR2: per-part shading cascade inputs (template-merged). */
  shadingMode?: Group3DPart['shadingMode'];
  celConfig?: Group3DPart['celConfig'];
  edgeStyle?: Group3DPart['edgeStyle'];
  materialKeyframes?: Group3DPart['materialKeyframes'];
  customVertexShader?: string;
  customFragmentShader?: string;
}

function inferGroup3dPartKind(m: Partial<Group3DPart>): ResolvedGroup3DPart['kind'] {
  if (m.kind) return m.kind;
  if (m.latheProfile) return 'Lathe3D';
  if (m.tubePoints) return 'Tube3D';
  if (m.geometryPathData) return m.extrudeDepth === 0 ? 'Sheet3D' : 'Extrude3D';
  if (m.csgOperation) return 'CSG3D';
  if (m.text3dString) return 'Text3D';
  return 'Primitive3D';
}

function resolveGroup3dPart(
  raw: Group3DPart,
  templates?: StageLayer['partTemplates3d'],
  layerDefaults?: Pick<StageLayer, 'material3d' | 'primitiveColor' | 'tipFade' | 'deform3d' | 'pbr'>,
): ResolvedGroup3DPart {
  const tpl = raw.templateId && templates ? templates[raw.templateId] : undefined;
  const m = tpl ? { ...tpl, ...raw } : raw;
  const hasExplicitMaterial = Boolean(
    m.material3d !== undefined ||
    m.primitiveColor !== undefined ||
    m.pbr !== undefined ||
    m.surfaceMap !== undefined ||
    m.emissiveColor !== undefined
  );
  return {
    id: raw.id,
    parentPartId: m.parentPartId,
    attachToDeformedParent: m.attachToDeformedParent,
    kind: inferGroup3dPartKind(m),
    pivot: m.pivot,
    mirrorAxis: m.mirrorAxis,
    position: m.position ?? [0, 0, 0],
    rotation: m.rotation ?? [0, 0, 0],
    scale: m.scale ?? [1, 1, 1],
    primitiveShape: m.primitiveShape ?? 'sphere',
    knotP: m.knotP ?? 2,
    knotQ: m.knotQ ?? 3,
    bevelRadius: m.bevelRadius ?? 0.14,
    geometryPathData: m.geometryPathData,
    extrudeDepth: m.extrudeDepth ?? 0.25,
    bevelSize: m.bevelSize,
    bevelThickness: m.bevelThickness,
    bevelSegments: m.bevelSegments,
    subdivisions: m.subdivisions,
    latheProfile: m.latheProfile,
    tubePoints: m.tubePoints,
    tubeRadius: m.tubeRadius ?? (m.primitiveShape === 'torusKnot' ? 0.06 : 0.04),
    tubeTaper: m.tubeTaper ?? 0,
    geometrySegments: m.geometrySegments ?? (m.primitiveShape === 'roundedCube' ? 12 : 32),
    pointWeight: m.pointWeight,
    text3d: m.text3dString ? { text: m.text3dString, fontFamily: m.text3dFontFamily ?? 'system-ui', fontSize: m.text3dFontSize ?? 120, fontWeight: m.text3dFontWeight ?? 700, letterSpacingEm: m.text3dLetterSpacingEm, fontStyle: m.text3dFontStyle } : undefined,
    csgOperation: m.csgOperation,
    csgBaseShape: m.csgBaseShape ?? 'box',
    csgToolShape: m.csgToolShape ?? 'sphere',
    csgToolOffset: m.csgToolOffset ?? [0.35, 0.2, 0],
    csgToolScale: m.csgToolScale ?? 0.8,
    material3d: m.material3d ?? layerDefaults?.material3d ?? 'pixarSoftClay',
    primitiveColor: m.primitiveColor ?? layerDefaults?.primitiveColor ?? '#2E86DE',
    hasExplicitMaterial,
    emissiveColor: m.emissiveColor ?? '#000000',
    emissiveIntensity: m.emissiveIntensity ?? 0,
    transmission: m.transmission ?? 0,
    opacity: m.opacity ?? 1,
    tipFade: m.tipFade ?? layerDefaults?.tipFade ?? 0,
    doubleSided: m.doubleSided ?? (m.kind === 'Sheet3D' || m.extrudeDepth === 0),
    renderOrder: m.renderOrder ?? 0,
    radialArray: m.radialArray,
    oscillate: m.oscillate,
    deform3d: m.deform3d ?? layerDefaults?.deform3d,
    spinSpeed: m.spinSpeed,
    hinge: m.hinge,
    translate: m.translate,
    explode: m.explode,
    coupledToPartId: m.coupledToPartId,
    gearRatio: m.gearRatio,
    couplingAxis: m.couplingAxis,
    motionKeyframes: m.motionKeyframes,
    alphaMaskSvgPath: m.alphaMaskSvgPath,
    surfaceRelief: m.surfaceRelief,
    surfaceGradient: m.surfaceGradient,
    surfaceMap: m.surfaceMap,
    pbr: m.pbr ?? (hasExplicitMaterial ? undefined : layerDefaults?.pbr),
    shadingMode: m.shadingMode,
    celConfig: m.celConfig,
    edgeStyle: m.edgeStyle,
    materialKeyframes: m.materialKeyframes,
    customVertexShader: m.customVertexShader,
    customFragmentShader: m.customFragmentShader,
  };
}

function buildPartGeometry(part: ResolvedGroup3DPart): THREE.BufferGeometry | null {
  if (part.kind === 'Pivot3D') return null;
  if (part.kind === 'Primitive3D') return getPrimitiveGeometry(part.primitiveShape, part.bevelRadius, part.knotP, part.knotQ, part.tubeRadius, part.geometrySegments);
  const spec: ProceduralGeometrySpec = {
    assembly3d: part.kind,
    geometryPathData: part.geometryPathData,
    extrudeDepth: part.extrudeDepth,
    bevelSize: part.bevelSize,
    bevelThickness: part.bevelThickness,
    bevelSegments: part.bevelSegments,
    subdivisions: part.subdivisions,
    latheProfile: part.latheProfile,
    tubePoints: part.tubePoints,
    tubeRadius: part.tubeRadius,
    tubeTaper: part.tubeTaper,
    geometrySegments: part.geometrySegments,
    text3d: part.text3d,
    csg: part.csgOperation ? {
      operation: part.csgOperation,
      baseShape: part.csgBaseShape,
      toolShape: part.csgToolShape,
      toolOffset: part.csgToolOffset,
      toolScale: part.csgToolScale,
    } : undefined,
  };
  return buildProceduralGeometry(spec, {
    finish: (geo) => {
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      return geo;
    },
    capSubdivision: (part.kind === 'Extrude3D' || part.kind === 'Sheet3D') && isDeformActive(part.deform3d),
  });
}

function buildGroup3dAssembly(
  layer: StageLayer,
  silhouetteState: 'normal' | 'flashNegative' | 'flatSilhouette',
  opts?: ProceduralForegroundBuildOptions
): { assemblyGroup: THREE.Group; updaters: Array<(timeSec: number, bpm?: number, progress?: number) => void>; hasDeform: boolean; macroState: Group3DMacroState; partFades: Map<string, number> } {
  const worldMeters = opts?.coordinateSpace === 'worldMeters';
  const assemblyGroup = new THREE.Group();
  assemblyGroup.name = 'group3d-assembly';
  const rawParts = layer.parts3d ?? [];
  // v0.17 PR1: honor per-part `visible: false` (stageDeltas setVisible)
  // including template-merged values and parentPartId subtrees — the part
  // is simply not built, identically on Stage and Export (shared builder).
  const mergedForVisibility = rawParts.map((p) => {
    const tpl = p.templateId && layer.partTemplates3d ? layer.partTemplates3d[p.templateId] : undefined;
    return tpl ? { ...tpl, ...p } : p;
  });
  const hiddenBuiltParts = hiddenGroup3dPartIds(mergedForVisibility);
  const parts = rawParts
    .filter((p) => !hiddenBuiltParts.has(p.id))
    .map((p) => resolveGroup3dPart(p, layer.partTemplates3d, layer));
  const partGroups = new Map<string, THREE.Group>();
  const partDeforms = new Map<string, { box: DeformBox; deform: NonNullable<StageLayer['deform3d']> }>();
  const resolvedById = new Map<string, ResolvedGroup3DPart>();
  const updaters: Array<(timeSec: number, bpm?: number, progress?: number) => void> = [];
  let hasDeform = false;
  // Macro 3D (v0.13.5): shared per-frame state + per-part opacity fades.
  const macroState: Group3DMacroState = { explodeProgress: 0, beatLocalSec: 0 };
  const partFades = new Map<string, number>();
  // Gear coupling sources: child parts read their parent's keyframed rot* from here.
  const couplingById = new Map<string, CouplingSpec>(
    parts.map((candidate) => [
      candidate.id,
      {
        motionKeyframes: candidate.motionKeyframes,
        gearRatio: candidate.gearRatio ?? 1,
        couplingAxis: candidate.couplingAxis ?? 'z',
      },
    ]),
  );

  // Order parts so parents resolve their DeformBox before children using deformSpace: 'parent'
  const orderedParts: ResolvedGroup3DPart[] = [];
  const visitedOrder = new Set<string>();
  const byRawId = new Map(parts.map((p) => [p.id, p]));
  const visitOrder = (p: ResolvedGroup3DPart, stack = new Set<string>()) => {
    if (visitedOrder.has(p.id) || stack.has(p.id)) return;
    stack.add(p.id);
    if (p.parentPartId && byRawId.has(p.parentPartId)) {
      visitOrder(byRawId.get(p.parentPartId)!, stack);
    }
    visitedOrder.add(p.id);
    orderedParts.push(p);
  };
  for (const p of parts) visitOrder(p);

  for (const part of orderedParts) {
    resolvedById.set(part.id, part);
    // v0.17 PR2: per-part resolved shading / keyframes / cutaway (cascade).
    const partShading = resolveShadingCascade({ part, layer, beat: opts?.beatShading, skill: opts?.skillShading });
    const partKeyframes = part.materialKeyframes ?? layer.materialKeyframes;
    const partCutaway = cutawayTargetsPart(layer.cutaway3d, part.id) ? layer.cutaway3d! : null;
    const partGroup = new THREE.Group();
    partGroup.name = `group3d-part-${part.id}`;
    const piv = part.pivot ?? [0, 0, 0];
    const baseRx = THREE.MathUtils.degToRad(part.rotation[0]);
    const baseRy = THREE.MathUtils.degToRad(part.rotation[1]);
    const baseRz = THREE.MathUtils.degToRad(part.rotation[2]);
    if (part.radialArray) {
      // Keep radial container unscaled so radialArray.radius is evaluated in true assembly coordinates (never shrunk by part.scale!)
      partGroup.position.set(part.position[0], part.position[1], part.position[2]);
      partGroup.rotation.set(0, 0, 0);
      partGroup.scale.set(1, 1, 1);
    } else {
      partGroup.position.set(part.position[0] + piv[0], part.position[1] + piv[1], part.position[2] + piv[2]);
      partGroup.rotation.set(baseRx, baseRy, baseRz);
      partGroup.scale.set(part.scale[0], part.scale[1], part.scale[2]);
    }
    partGroup.userData.m2mPartId = part.id; partGroups.set(part.id, partGroup);

    let geometry: THREE.BufferGeometry | null = null;
    if (part.kind !== 'Pivot3D') {
      try {
        geometry = buildPartGeometry(part);
      } catch {
        continue;
      }
      // Symmetry mirror copy: flip the built geometry across the authored axis
      // (positions + winding + normals) so it mirrors instead of overlapping
      // the original as a translated duplicate (coplanar Z-fighting, flipped
      // normal reflections, half-width framing). Bake before surface shading.
      if (geometry && part.mirrorAxis) {
        mirrorGeometryAcrossAxis(geometry, part.mirrorAxis);
      }
      if (geometry && part.surfaceGradient) {
        applySurfaceGradientToGeometry(geometry, part.surfaceGradient);
      }
    }

    const bindKinematics = (
      targetGroup: THREE.Group,
      instancePhaseOffset: number,
      basePos: [number, number, number],
      baseRot: [number, number, number],
      baseScale: [number, number, number],
    ) => {
      const spin = part.spinSpeed;
      const osc = part.oscillate;
      const hasOsc = Boolean(
        osc &&
        ((osc.ampX ?? 0) !== 0 || osc.ampY !== 0 || (osc.ampZ ?? 0) !== 0 || (osc.ampRotX ?? 0) !== 0 || (osc.ampRotY ?? 0) !== 0 || (osc.ampRotZ ?? 0) !== 0 || osc.ampScale !== 0)
      );
      // Phase C (R5.8): hinge, slide and explode. Progress-driven, so they are
      // evaluated from the beat clock rather than accumulated per frame.
      const hinge = part.hinge;
      const slide = part.translate;
      const explode = layer.explode3d;
      const hasKinematics = Boolean(hinge || slide || explode);
      // Macro 3D (v0.13.5): per-part explode config, keyframes and gear coupling.
      const explodeCfg = part.explode;
      const partKeys = part.motionKeyframes;
      const coupledSpec = part.coupledToPartId ? couplingById.get(part.coupledToPartId) : undefined;
      const hasMacro = Boolean(explodeCfg || partKeys?.length || (part.coupledToPartId && (part.gearRatio ?? 1) !== 0));
      if (spin || hasOsc || hasKinematics || hasMacro) {
        const totalPhase = (osc?.phaseOffset ?? 0) + instancePhaseOffset;
        updaters.push((timeSec, _bpm, progress = 0) => {
          const w = hasOsc && osc ? evaluateOscillateWave(timeSec * osc.speed + totalPhase, osc.waveShape ?? 'sine', osc.powerRatio ?? 0.35) : 0;
          const slideOffset = translateOffset(slide, progress);
          const explodeDelta = explodeOffset(explode, progress, basePos);
          const ex = hasMacro ? partExplodePose(explodeCfg, macroState.explodeProgress) : null;
          const kf = hasMacro ? samplePartKeyframes(partKeys, macroState.beatLocalSec) : undefined;
          const macroDx = ex ? ex.offset[0] + (kf?.posX ?? 0) : 0;
          const macroDy = ex ? ex.offset[1] + (kf?.posY ?? 0) : 0;
          const macroDz = ex ? ex.offset[2] + (kf?.posZ ?? 0) : 0;
          if (hasOsc && osc) {
            targetGroup.position.set(
              basePos[0] + w * (osc.ampX ?? 0) + slideOffset[0] + explodeDelta[0] + macroDx,
              basePos[1] + w * (osc.ampY ?? 0) + slideOffset[1] + explodeDelta[1] + macroDy,
              basePos[2] + w * (osc.ampZ ?? 0) + slideOffset[2] + explodeDelta[2] + macroDz,
            );
            const sMul = 1 + w * (osc.ampScale ?? 0);
            const kfScale = ex ? sMul * (kf?.scale ?? 1) * ex.scale : sMul;
            targetGroup.scale.set(baseScale[0] * kfScale, baseScale[1] * kfScale, baseScale[2] * kfScale);
          } else if (slide || explode || hasMacro) {
            targetGroup.position.set(
              basePos[0] + slideOffset[0] + explodeDelta[0] + macroDx,
              basePos[1] + slideOffset[1] + explodeDelta[1] + macroDy,
              basePos[2] + slideOffset[2] + explodeDelta[2] + macroDz,
            );
            if (ex && ((kf?.scale ?? 1) !== 1 || ex.scale !== 1)) {
              const sMul = (kf?.scale ?? 1) * ex.scale;
              targetGroup.scale.set(baseScale[0] * sMul, baseScale[1] * sMul, baseScale[2] * sMul);
            }
          }
          const hingeRad = hingeAngleRad(hinge, progress);
          const kfRotX = kf?.rotX ?? 0;
          const kfRotY = kf?.rotY ?? 0;
          const kfRotZ = kf?.rotZ ?? 0;
          const kfSpinY = (kf?.spinSpeed ?? 0) * macroState.beatLocalSec;
          const rx = baseRot[0] + (spin ? timeSec * spin[0] : 0) + (hasOsc && osc ? THREE.MathUtils.degToRad(w * (osc.ampRotX ?? 0)) : 0) + (hinge?.axis === 'x' ? hingeRad : 0) + THREE.MathUtils.degToRad(kfRotX);
          const ry = baseRot[1] + (spin ? timeSec * spin[1] : 0) + (hasOsc && osc ? THREE.MathUtils.degToRad(w * (osc.ampRotY ?? 0)) : 0) + (hinge?.axis === 'y' ? hingeRad : 0) + THREE.MathUtils.degToRad(kfRotY) + kfSpinY;
          const rz = baseRot[2] + (spin ? timeSec * spin[2] : 0) + (hasOsc && osc ? THREE.MathUtils.degToRad(w * (osc.ampRotZ ?? 0)) : 0) + (hinge?.axis === 'z' ? hingeRad : 0) + THREE.MathUtils.degToRad(kfRotZ);
          targetGroup.rotation.set(rx, ry, rz);
          if (hasMacro) {
            // Post-rotate in local space: explode tumble about the flight axis,
            // then gear coupling from the parent's keyframed rotation.
            const q = new THREE.Quaternion().setFromEuler(targetGroup.rotation);
            if (ex && ex.rotRad !== 0) {
              q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(ex.rotAxis[0], ex.rotAxis[1], ex.rotAxis[2]), ex.rotRad));
            }
            if (coupledSpec) {
              const [cx, cy, cz] = coupledRotationRad(coupledSpec, macroState.beatLocalSec);
              if (cx !== 0 || cy !== 0 || cz !== 0) {
                q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(cx, cy, cz)));
              }
            }
            targetGroup.quaternion.copy(q);
          }
          if (kf?.opacity !== undefined) partFades.set(part.id, kf.opacity);
          else if (partKeys?.length) partFades.delete(part.id);
        });
      }
    };

    const attachPartInstance = (
      targetGroup: THREE.Group,
      instancePhaseOffset: number,
      basePos: [number, number, number],
      baseRot: [number, number, number],
      baseScale: [number, number, number],
      meshPivotOffset: [number, number, number],
    ) => {
      const updatersBefore = updaters.length;
      bindKinematics(targetGroup, instancePhaseOffset, basePos, baseRot, baseScale);
      // v0.14.9 (Fix 3): a group that received a per-frame updater can never be
      // collapsed into the static batch — the batch would freeze its motion.
      if (updaters.length > updatersBefore) targetGroup.userData.kinematic = true;
      if (!geometry) return;
      const material = acquireGroup3dMaterial(part, silhouetteState, partShading, Boolean(partCutaway));
      if (isDeformActive(part.deform3d)) {
        const useParentSpace = part.deform3d!.deformSpace === 'parent' && Boolean(part.parentPartId && partDeforms.has(part.parentPartId));
        const parentDef = useParentSpace && part.parentPartId ? partDeforms.get(part.parentPartId) : undefined;
        let box = geometryBox(geometry);
        let basePhase = part.deform3d!.phaseOffset ?? 0;
        if (parentDef) {
          const sx = Math.max(1e-4, Math.abs(baseScale[0]));
          const sy = Math.max(1e-4, Math.abs(baseScale[1]));
          const sz = Math.max(1e-4, Math.abs(baseScale[2]));
          box = {
            min: [
              (parentDef.box.min[0] - part.position[0]) / sx,
              (parentDef.box.min[1] - part.position[1]) / sy,
              (parentDef.box.min[2] - part.position[2]) / sz,
            ],
            size: [parentDef.box.size[0] / sx, parentDef.box.size[1] / sy, parentDef.box.size[2] / sz],
          };
          if (part.deform3d!.phaseOffset === undefined) {
            basePhase = parentDef.deform.phaseOffset ?? 0;
          }
        }
        const deformCfg = { ...part.deform3d!, phaseOffset: basePhase + instancePhaseOffset };
        const deform = attachDeform(material, box, deformCfg);
        updaters.push((timeSec) => deform.update(timeSec));
        if (instancePhaseOffset === 0) partDeforms.set(part.id, { box: geometryBox(geometry), deform: deformCfg });
        hasDeform = true;
      }
      const customShader = attachCustomMeshShader(material, {
        customVertexShader: part.customVertexShader,
        customFragmentShader: part.customFragmentShader,
      });
      if (customShader) {
        updaters.push((timeSec) => customShader.update(timeSec));
      }
      // v0.17 PR2: material keyframes compose through partFades for opacity
      // (applyGroup3dLayerOpacity owns the final write) and direct writes
      // for colour/roughness/etc.; the cutaway binding advances per frame.
      if (hasMaterialKeyframes(partKeyframes)) {
        const kfs = partKeyframes!;
        updaters.push((_timeSec, _bpm, progress) => {
          const state = evaluateMaterialKeyframes(kfs, progress ?? 0);
          const kfOpacity = state.opacity;
          const restState = { ...state, opacity: undefined };
          if (kfOpacity !== undefined) partFades.set(part.id, kfOpacity);
          applyMaterialKeyframeState(material, restState);
        });
        targetGroup.userData.kinematic = true;
      }
      if (partCutaway) {
        const binding = attachCutawayToMaterial(material, partCutaway);
        updaters.push((_timeSec, _bpm, progress) => binding.setProgress(progress ?? 0));
        targetGroup.userData.kinematic = true;
      }
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(-meshPivotOffset[0], -meshPivotOffset[1], -meshPivotOffset[2]);
      mesh.userData.isolatedMaterial = part.hasExplicitMaterial;
      mesh.userData.groupPartId = part.id;
      mesh.userData.pointWeight = part.pointWeight ?? 0;
      mesh.renderOrder = part.renderOrder;
      // v0.14.9 (Fix 3): only rigid, opaque, undeformed parts with a SHARED
      // (non-bbox-dependent) material may collapse into a BatchedMesh later.
      mesh.userData.staticBatchable =
        !zeroThicknessSheetFor(part) &&
        !isDeformActive(part.deform3d) &&
        !part.customVertexShader &&
        !part.customFragmentShader &&
        !part.motionKeyframes?.length &&
        !hasMaterialKeyframes(partKeyframes) &&
        !partCutaway &&
        !edgeNeedsHull(partShading.edge) &&
        part.opacity > 0.999 &&
        !part.radialArray &&
        !(material as THREE.MeshPhysicalMaterial).userData?.m2mProceduralPbr;
      const zeroThicknessSheet =
        part.kind === 'Sheet3D' || (part.kind === 'Extrude3D' && part.extrudeDepth <= 0.0001);
      mesh.castShadow = layer.castShadow3d && part.opacity > 0.001;
      // Zero-thickness sheets receive no shadow maps: a plane with no depth
      // self-shadows into acne bands under direct light. (castShadow stays on
      // so the sheet still casts.)
      mesh.receiveShadow = layer.castShadow3d && !zeroThicknessSheet;
      targetGroup.add(mesh);
      // v0.17 PR2: silhouette hull rides beside the part mesh in the same
      // instance group; it carries no staticBatchable flag, never collapses.
      if (edgeNeedsHull(partShading.edge)) {
        const hull = createEdgeHullMesh(geometry, partShading.edge, geometryWorldSize(geometry, baseScale));
        hull.position.copy(mesh.position);
        hull.renderOrder = mesh.renderOrder;
        targetGroup.add(hull);
      }
    };

    if (part.radialArray) {
      const { count, radius, phaseStep, yOffset, tiltOutDeg, jitterSeed } = part.radialArray;
      // v0.14.9 (Fix 3): a rigid radial set (dial-hour-markers x12) is ONE
      // draw call instead of N. Kinematic/deformed/faded parts keep the
      // per-instance Groups so their animation still resolves per instance.
      const rigidRadial =
        geometry !== null &&
        !isDeformActive(part.deform3d) &&
        !part.customVertexShader &&
        !part.customFragmentShader &&
        !part.motionKeyframes?.length &&
        !part.spinSpeed &&
        !part.oscillate &&
        !part.hinge &&
        !part.translate &&
        !part.explode &&
        !layer.explode3d &&
        !hasMaterialKeyframes(partKeyframes) &&
        !partCutaway &&
        !edgeNeedsHull(partShading.edge) &&
        part.opacity > 0.999;
      if (rigidRadial) {
        const material = acquireGroup3dMaterial(part, silhouetteState, partShading);
        const inst = new THREE.InstancedMesh(geometry!, material, count);
        inst.name = `group3d-part-${part.id}-instances`;
        inst.userData.groupPartId = part.id;
        inst.userData.pointWeight = part.pointWeight ?? 0;
        inst.renderOrder = part.renderOrder;
        inst.castShadow = layer.castShadow3d && part.opacity > 0.001;
        inst.receiveShadow = layer.castShadow3d;
        const local = new THREE.Matrix4();
        const compose = new THREE.Matrix4();
        const quat = new THREE.Quaternion();
        const euler = new THREE.Euler();
        const pos = new THREE.Vector3();
        const scl = new THREE.Vector3(part.scale[0], part.scale[1], part.scale[2]);
        for (let i = 0; i < count; i++) {
          const jitter = jitterSeed > 0 ? ((((jitterSeed * 9301 + i * 49297 + 233280) % 233280) / 233280) - 0.5) * 0.14 : 0;
          const angle = (i / count) * Math.PI * 2 + jitter;
          pos.set(Math.cos(angle) * radius + piv[0], yOffset + piv[1], Math.sin(angle) * radius + piv[2]);
          euler.set(
            baseRx,
            -angle + baseRy + THREE.MathUtils.degToRad(phaseStep * i),
            THREE.MathUtils.degToRad(-tiltOutDeg) + baseRz
          );
          quat.setFromEuler(euler);
          compose.compose(pos, quat, scl);
          // mesh sits at -pivot inside its instance group (same as a Group).
          local.makeTranslation(-piv[0], -piv[1], -piv[2]);
          inst.setMatrixAt(i, compose.multiply(local));
        }
        inst.instanceMatrix.needsUpdate = true;
        inst.computeBoundingSphere();
        inst.computeBoundingBox();
        partGroup.add(inst);
        partGroup.userData.m2mPartId = part.id; partGroups.set(part.id, partGroup);
      } else {
      for (let i = 0; i < count; i++) {
        const instGroup = new THREE.Group();
        instGroup.name = `group3d-part-${part.id}-${i}`;
        const jitter = jitterSeed > 0 ? ((((jitterSeed * 9301 + i * 49297 + 233280) % 233280) / 233280) - 0.5) * 0.14 : 0;
        const angle = (i / count) * Math.PI * 2 + jitter;
        const ix = Math.cos(angle) * radius + piv[0];
        const iy = yOffset + piv[1];
        const iz = Math.sin(angle) * radius + piv[2];
        const iRotX = baseRx;
        const iRotY = -angle + baseRy;
        const iRotZ = THREE.MathUtils.degToRad(-tiltOutDeg) + baseRz;
        instGroup.position.set(ix, iy, iz);
        instGroup.rotation.set(iRotX, iRotY, iRotZ);
        instGroup.scale.set(part.scale[0], part.scale[1], part.scale[2]);
        attachPartInstance(instGroup, i * phaseStep, [ix, iy, iz], [iRotX, iRotY, iRotZ], part.scale, piv);
        partGroup.add(instGroup);
      }
      }
    } else {
      attachPartInstance(
        partGroup,
        0,
        [part.position[0] + piv[0], part.position[1] + piv[1], part.position[2] + piv[2]],
        [baseRx, baseRy, baseRz],
        part.scale,
        [piv[0] / Math.max(1e-4, part.scale[0]), piv[1] / Math.max(1e-4, part.scale[1]), piv[2] / Math.max(1e-4, part.scale[2])],
      );
    }
  }

  for (const part of parts) {
    const child = partGroups.get(part.id);
    if (!child) continue;
    const parent = part.parentPartId && part.parentPartId !== part.id ? partGroups.get(part.parentPartId) : undefined;
    // Guard against parent-child cycles before attaching.
    let safeParent: THREE.Group | undefined = parent;
    let cursor = parent;
    const seen = new Set<THREE.Object3D>([child]);
    while (cursor) {
      if (seen.has(cursor)) { safeParent = undefined; break; }
      seen.add(cursor);
      cursor = cursor.parent instanceof THREE.Group ? cursor.parent : undefined;
    }
    (safeParent ?? assemblyGroup).add(child);
    if (safeParent && part.attachToDeformedParent && part.parentPartId) {
      const parentDef = partDeforms.get(part.parentPartId);
      const childSpec = resolvedById.get(part.id);
      if (parentDef && childSpec) {
        const base = childSpec.position;
        updaters.push((timeSec) => {
          const disp = deformDisplacementAt(base, parentDef.box, parentDef.deform, timeSec);
          child.position.set(base[0] + disp[0], base[1] + disp[1], base[2] + disp[2]);
        });
      }
    }
  }

  // v0.15.02: worldMeters keeps authored metres verbatim — no 1.6-unit
  // auto-fit / origin re-centring wrapper below. The placement solver owns
  // the uniform worldScaleMeters scale; nothing here double-applies it.
  // v0.15.03: static batching is back ON for worldMeters too (colliders
  // derive from authored parts + canonical dims, never scene queries, so
  // merged meshes cannot desync collision). A 150-part courtyard batched
  // is ~10-20 draw calls, not 150; measurement builds opt out explicitly.
  if (!opts?.disableStaticBatching) batchStaticGroup3dParts(assemblyGroup);
  assemblyGroup.updateMatrixWorld(true);
  if (worldMeters) {
    assemblyGroup.userData.m2mWorldMeters = true;
    return { assemblyGroup, updaters, hasDeform, macroState, partFades };
  }
  const box = new THREE.Box3().setFromObject(assemblyGroup);
  // v0.12.13 (Bug 2): a non-finite union (NaN vertex slipped past a part) must
  // never reach the normalisation below — `isEmpty()` is false for NaN bounds,
  // which used to scale the whole assembly by NaN (invisible speck). Treat it
  // like an empty build so the caller's geometryError path reports it instead.
  const unionFinite =
    Number.isFinite(box.min.x) && Number.isFinite(box.min.y) && Number.isFinite(box.min.z) &&
    Number.isFinite(box.max.x) && Number.isFinite(box.max.y) && Number.isFinite(box.max.z);
  if (!box.isEmpty() && unionFinite) {
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const longest = Math.max(size.x, size.y, size.z);
    const normScale = longest > 1e-6 ? PROCEDURAL_GEOMETRY_BUDGET.fitSize / longest : 1;
    const wrapper = new THREE.Group();
    wrapper.name = 'group3d-normalized';
    assemblyGroup.position.set(-center.x * normScale, -center.y * normScale, -center.z * normScale);
    assemblyGroup.scale.setScalar(normScale);
    wrapper.add(assemblyGroup);
    return { assemblyGroup: wrapper, updaters, hasDeform, macroState, partFades };
  }
  return { assemblyGroup, updaters, hasDeform, macroState, partFades };
}

/** Creates a stage/export-identical local group. The caller owns position, scale and camera transform. */
export function buildProceduralForegroundGroup(layer: StageLayer, silhouetteState: 'normal' | 'flashNegative' | 'flatSilhouette' = 'normal', frame?: SharedFrame, opts?: ProceduralForegroundBuildOptions): THREE.Group {
  const root = new THREE.Group();
  // v0.15.03: the update pass reads this to keep spline offsets in
  // unscaled world meters on worldMeters beats (see below).
  if (opts?.coordinateSpace === 'worldMeters') root.userData.m2mCoordinateSpace = 'worldMeters';
  // v0.17 PR2: stash cascade rungs so the shared updater (layer + progress
  // only) resolves GLB/parametric node shading identically to the build.
  if (opts?.beatShading || opts?.skillShading) {
    root.userData.m2mShadingCascade = { beat: opts.beatShading ?? null, skill: opts.skillShading ?? null };
  }
  const pivot = new THREE.Group();
  pivot.name = 'procedural-foreground-pivot';
  root.add(pivot);
  // Deform applies to plane panels and Extrude3D layers. When it is on, toon ink is skipped: the ink hull is a
  // separate ShaderMaterial that the bend does not reach, so it would sit in the wrong place.
  let deformApplied = false;
  if (layer.assembly3d === 'Primitive3D') {
    const geometry = getPrimitiveGeometry(layer.primitiveShape, layer.bevelRadius, layer.knotP, layer.knotQ, layer.tubeRadius, layer.geometrySegments);
    if (layer.surfaceGradient) applySurfaceGradientToGeometry(geometry, layer.surfaceGradient);
    let material = createPrimitiveSurfaceMaterial(layer, silhouetteState);
    const layerShading = resolveShadingCascade({ layer, beat: opts?.beatShading, skill: opts?.skillShading });
    if (shadingNeedsMaterial(layerShading)) material = applySlotShading(material, layerShading, layer);
    const cutBinding = cutawayEnabled(layer.cutaway3d) ? attachCutawayToMaterial(material, layer.cutaway3d!) : null;
    // World engine Phase H + V2: deform3d applies across all Primitive3D shapes, Lathe3D, Tube3D, CSG3D, and Extrude3D.
    const deform = isDeformActive(layer.deform3d)
      ? attachDeform(material, geometryBox(geometry), layer.deform3d!)
      : null;
    const customShader = attachCustomMeshShader(material, {
      customVertexShader: layer.customVertexShader,
      customFragmentShader: layer.customFragmentShader,
    });
    const pr2Updaters: Array<(timeSec: number, bpm?: number, progress?: number) => void> = [];
    if (hasMaterialKeyframes(layer.materialKeyframes)) {
      const kfs = layer.materialKeyframes!;
      pr2Updaters.push((_t, _b, progress) => { applyMaterialKeyframeState(material, evaluateMaterialKeyframes(kfs, progress ?? 0)); });
    }
    if (cutBinding) pr2Updaters.push((_t, _b, progress) => cutBinding.setProgress(progress ?? 0));
    if (deform || customShader || pr2Updaters.length > 0) {
      root.userData.update = (timeSec: number, bpm?: number, progress?: number) => {
        deform?.update(timeSec);
        customShader?.update(timeSec);
        for (const u of pr2Updaters) u(timeSec, bpm, progress);
      };
    }
    deformApplied = deform !== null;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = layer.castShadow3d && layer.opacity > 0.001;
    mesh.receiveShadow = layer.castShadow3d;
    updateProceduralPbrBounds(material as THREE.MeshPhysicalMaterial, geometry); // spec 2.4 q-space
    pivot.add(mesh);
    if (edgeNeedsHull(layerShading.edge)) {
      pivot.add(createEdgeHullMesh(geometry, layerShading.edge, geometryWorldSize(geometry)));
    }
    for (const [face, decal] of Object.entries(layer.faceDecals ?? {})) addFaceDecal(pivot, layer.primitiveShape, face, decal, layer.opacity);
    root.userData.proceduralKind = 'Primitive3D';
  } else if (layer.assembly3d === 'VoxelSwarm3D') {
    root.userData.voxelSwarm = makeVoxelSwarm(layer, pivot, silhouetteState, opts);
    root.userData.proceduralKind = 'VoxelSwarm3D';
    // v0.17 PR2: swarm material keyframes + cutaway ride a composed update
    // (positions still advance via updateVoxelSwarm in the shared updater).
    const swarmMaterials: THREE.Material[] = [];
    pivot.traverse((obj) => {
      const m = obj as THREE.InstancedMesh;
      if (m.isInstancedMesh && m.material) swarmMaterials.push(m.material as THREE.Material);
    });
    const swarmUpdaters: Array<(timeSec: number, bpm?: number, progress?: number) => void> = [];
    if (hasMaterialKeyframes(layer.materialKeyframes)) {
      const kfs = layer.materialKeyframes!;
      swarmUpdaters.push((_t, _b, progress) => {
        const st = evaluateMaterialKeyframes(kfs, progress ?? 0);
        for (const m of swarmMaterials) applyMaterialKeyframeState(m, st);
      });
    }
    if (cutawayEnabled(layer.cutaway3d)) {
      const bindings = swarmMaterials.map((m) => attachCutawayToMaterial(m, layer.cutaway3d!));
      swarmUpdaters.push((_t, _b, progress) => { for (const b of bindings) b.setProgress(progress ?? 0); });
    }
    if (swarmUpdaters.length > 0) {
      root.userData.update = (timeSec: number, bpm?: number, progress?: number) => {
        for (const u of swarmUpdaters) u(timeSec, bpm, progress);
      };
    }
  } else if (layer.assembly3d === 'Asset3D') {
    // World engine (Phase A). buildAsset never throws; its lints and budget ride on userData for QA.
    const built = buildAsset({ asset: layer.asset, params: layer.params, material3d: layer.material3d, tier: activePreviewTier?.assetTier ?? 'mid' });
    pivot.add(built.object);
    root.userData.proceduralKind = 'Asset3D';
    root.userData.assetLints = built.lints;
    root.userData.assetBudget = built.budget;
    if (built.object.userData.update) root.userData.update = built.object.userData.update;
  } else if (layer.assembly3d === 'Scene3D') {
    // World engine Phase B: scene presets. The build is seeded; time drives wind through root.userData.update.
    const built = buildScene({ scene: layer.scene, params: layer.params, tier: activePreviewTier?.assetTier ?? 'mid' });
    pivot.add(built.object);
    root.userData.proceduralKind = 'Scene3D';
    root.userData.assetLints = built.lints;
    root.userData.assetBudget = built.budget;
    root.userData.update = built.update;
  } else if (isProceduralGeometryAssembly(layer.assembly3d)) {
    // Invalid geometry input must not abort the frame loop (Stage and export share this path).
    // The schema rejects bad input at parse time; this guard covers direct API callers only.
    let geometry: THREE.BufferGeometry;
    try {
      const deformExtrude = layer.assembly3d === 'Extrude3D' && isDeformActive(layer.deform3d);
      geometry = buildProceduralGeometry(geometrySpecFor(layer), { finish: frame ? applySharedFrame(frame) : undefined, capSubdivision: deformExtrude });
    } catch (error) {
      root.userData.geometryError = error instanceof Error ? error.message : String(error);
      return root;
    }
    if (layer.surfaceGradient) applySurfaceGradientToGeometry(geometry, layer.surfaceGradient);
    let material = createPrimitiveSurfaceMaterial(layer, silhouetteState);
    const geoLayerShading = resolveShadingCascade({ layer, beat: opts?.beatShading, skill: opts?.skillShading });
    if (shadingNeedsMaterial(geoLayerShading)) material = applySlotShading(material, geoLayerShading, layer);
    const geoCutBinding = cutawayEnabled(layer.cutaway3d) ? attachCutawayToMaterial(material, layer.cutaway3d!) : null;
    const deform = isDeformActive(layer.deform3d)
      ? attachDeform(material, geometryBox(geometry), layer.deform3d!)
      : null;
    const customShader = attachCustomMeshShader(material, {
      customVertexShader: layer.customVertexShader,
      customFragmentShader: layer.customFragmentShader,
    });
    const geoPr2Updaters: Array<(timeSec: number, bpm?: number, progress?: number) => void> = [];
    if (hasMaterialKeyframes(layer.materialKeyframes)) {
      const kfs = layer.materialKeyframes!;
      geoPr2Updaters.push((_t, _b, progress) => { applyMaterialKeyframeState(material, evaluateMaterialKeyframes(kfs, progress ?? 0)); });
    }
    if (geoCutBinding) geoPr2Updaters.push((_t, _b, progress) => geoCutBinding.setProgress(progress ?? 0));
    if (deform || customShader || geoPr2Updaters.length > 0) {
      root.userData.update = (timeSec: number, bpm?: number, progress?: number) => {
        deform?.update(timeSec);
        customShader?.update(timeSec);
        for (const u of geoPr2Updaters) u(timeSec, bpm, progress);
      };
    }
    deformApplied = deform !== null;
    const mesh = new THREE.Mesh(geometry, material);
    const zeroThicknessSheet =
      layer.assembly3d === 'Sheet3D' ||
      (layer.assembly3d === 'Extrude3D' && (layer.extrudeDepth ?? 0.25) <= 0.0001);
    mesh.castShadow = layer.castShadow3d && layer.opacity > 0.001;
    // Zero-thickness sheets receive no shadow maps (acne on coplanar planes);
    // casting stays enabled. See the Group3D part path for the same rule.
    mesh.receiveShadow = layer.castShadow3d && !zeroThicknessSheet;
    updateProceduralPbrBounds(material as THREE.MeshPhysicalMaterial, geometry); // spec 2.4 q-space
    pivot.add(mesh);
    if (edgeNeedsHull(geoLayerShading.edge)) {
      pivot.add(createEdgeHullMesh(geometry, geoLayerShading.edge, geometryWorldSize(geometry)));
    }
    root.userData.proceduralKind = layer.assembly3d;
  } else if (layer.assembly3d === 'Group3D') {
    const { assemblyGroup, updaters, hasDeform, macroState, partFades } = buildGroup3dAssembly(layer, silhouetteState, opts);
    pivot.add(assemblyGroup);
    root.userData.proceduralKind = 'Group3D';
    deformApplied = hasDeform;
    root.userData.macroState = macroState;
    root.userData.partFades = partFades;
    if (updaters.length > 0) {
      // Forward bpm + beat progress: progress-driven channels (hinge/slide/explode)
      // read the third argument (dropped here previously, freezing them at t=0).
      root.userData.update = (timeSec: number, bpm?: number, progress?: number) => {
        for (const fn of updaters) fn(timeSec, bpm, progress);
      };
    }
  } else if (layer.assembly3d === 'ShaderStage3D') {
    const shaderGroup = buildShaderStageGroup3d(layer, activePreviewTier?.assetTier === 'low');
    pivot.add(shaderGroup);
    root.userData.proceduralKind = 'ShaderStage3D';
  } else if (layer.assembly3d === 'ParametricScript3D') {
    // Wave 2 (spec 2.1/2.5): named-node part graph from the pipe DSL. The
    // group is built from the lazy compile cache; a miss returns a pending
    // group and the signature flip rebuilds once the Worker answers.
    pivot.add(buildParametricGroupFromLayer(layer, opts));
    root.userData.proceduralKind = 'ParametricScript3D';
  }
  // Phase C: toonInk and anime add an ink outline to every toon-shaded mesh in the pivot (both Stage and Export).
  if ((layer.material3d === 'toonInk' || layer.material3d === 'anime') && !deformApplied) addToonOutlines(pivot);
  if (layer.assembly3d === 'Group3D') applyGroup3dLayerOpacity(root, layer.opacity, root.userData.partFades as ReadonlyMap<string, number> | undefined);
  return root;
}

/** Dispose only resources owned by a procedural foreground group (never shared env maps). */
export function disposeProceduralForegroundGroup(group: THREE.Group): void {
  disposeObject3dResources(group);
}

/**
 * Object position on a centripetal Catmull-Rom curve (Alien-3D SplinePath3D). Progress is clamped to
 * [0, 1] and uses arc length, so equal progress steps cover equal distance. Pure and deterministic.
 */
export function sampleSplinePath3d(points: Array<{ x: number; y: number; z: number }>, progress: number): THREE.Vector3 {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p.x, p.y, p.z)), false, 'centripetal');
  return curve.getPointAt(Math.min(1, Math.max(0, progress)));
}

// v0.15.0 (§B.2): arc-length LUT cache keyed by authored points JSON.
const splineLutCache = new Map<string, ArcLut>();
export function splineArcLutFor(points: Array<{ x: number; y: number; z: number }>): ArcLut {
  const key = points.map((p) => `${p.x},${p.y},${p.z}`).join(';');
  const hit = splineLutCache.get(key);
  if (hit) return hit;
  const lut = buildSplineArcLut(points);
  splineLutCache.set(key, lut);
  if (splineLutCache.size > 16) {
    const oldest = splineLutCache.keys().next().value;
    if (oldest) splineLutCache.delete(oldest);
  }
  return lut;
}

interface WalkDeltaState {
  rotX: Map<string, number>;
  posY: Map<string, number>;
}

/**
 * v0.15.0 (§B.2): apply distance-locked gait deltas to named Group3D parts.
 * Deltas are tracked and subtracted before re-application, so the result is
 * a pure function of (layer, t) regardless of seek direction or whether the
 * part also carries oscillate/keyframe updaters (those reset the base each
 * frame before this runs).
 */
function applyWalkDriverToParts(
  group: THREE.Group,
  joints: {
    legL: string;
    legR: string;
    armL?: string;
    armR?: string;
    head?: string;
    accessoryBounce?: string;
    gait?: 'biped' | 'quadruped' | 'avianHop' | 'wheelTrack';
    rearLegL?: string;
    rearLegR?: string;
    wheelIds?: string[];
  },
  phaseRad: number,
  moveWeight: number,
  legSwingDeg: number,
  armSwingDeg: number,
  metersPerUnit: number,
): void {
  if (!group.userData.walkDeltas) {
    group.userData.walkDeltas = { rotX: new Map(), posY: new Map() } satisfies WalkDeltaState;
  }
  const state = group.userData.walkDeltas as WalkDeltaState;
  const applyRotX = (partId: string | undefined, deltaRad: number) => {
    if (!partId) return;
    const obj = group.getObjectByName(`group3d-part-${partId}`);
    if (!obj) return;
    const prev = state.rotX.get(partId) ?? 0;
    obj.rotation.x = obj.rotation.x - prev + deltaRad;
    state.rotX.set(partId, deltaRad);
  };
  const applyPosY = (partId: string | undefined, delta: number) => {
    if (!partId) return;
    const obj = group.getObjectByName(`group3d-part-${partId}`);
    if (!obj) return;
    const prev = state.posY.get(partId) ?? 0;
    obj.position.y = obj.position.y - prev + delta;
    state.posY.set(partId, delta);
  };
  const sin = Math.sin(phaseRad);
  const legRad = THREE.MathUtils.degToRad(legSwingDeg) * sin * moveWeight;
  const armRad = THREE.MathUtils.degToRad(armSwingDeg) * sin * moveWeight;
  // v0.17 PR4: gait branches — all phase-locked to the same arc-length LUT
  // phaseRad as the root translation (zero foot skate by construction). The
  // biped path below is untouched when gait is omitted/'biped'.
  const gait = joints.gait ?? 'biped';
  if (gait === 'biped') {
    applyRotX(joints.legL, legRad);
    applyRotX(joints.legR, -legRad);
    applyRotX(joints.armL, -armRad);
    applyRotX(joints.armR, armRad);
    // Head stabilization: counter the double-frequency pelvis bob pitch.
    applyRotX(joints.head, -0.5 * Math.sin(2 * phaseRad) * 0.12 * moveWeight);
  } else if (gait === 'quadruped') {
    // Diagonal pairs: front-left + rear-right in phase, front-right +
    // rear-left anti-phase (trot). Arms (front swinging limbs) follow legs.
    applyRotX(joints.legL, legRad);
    applyRotX(joints.legR, -legRad);
    applyRotX(joints.armL, -legRad);
    applyRotX(joints.armR, legRad);
    applyRotX(joints.rearLegL, -legRad);
    applyRotX(joints.rearLegR, legRad);
    applyRotX(joints.head, -0.5 * Math.cos(2 * phaseRad) * 0.12 * moveWeight);
  } else if (gait === 'avianHop') {
    // Both legs tuck/lift together; wings flap at hop frequency; the hop
    // frequency phase is 2× the stride phase (two hops per stride cycle).
    applyRotX(joints.legL, legRad);
    applyRotX(joints.legR, legRad);
    const flap = THREE.MathUtils.degToRad(armSwingDeg) * Math.sin(2 * phaseRad) * moveWeight;
    applyRotX(joints.armL, flap);
    applyRotX(joints.armR, -flap);
    applyRotX(joints.head, -0.4 * Math.sin(2 * phaseRad) * 0.12 * moveWeight);
  } else {
    // wheelTrack: legs stay parked; wheels spin at v/r — linear distance /
    // authored wheel radius proxy (strideLengthM = one revolution of travel).
    const wheelRad = THREE.MathUtils.degToRad(legSwingDeg) * sin * moveWeight;
    for (const wheelId of joints.wheelIds ?? []) {
      applyRotX(wheelId, wheelRad);
    }
    applyRotX(joints.head, -0.5 * Math.sin(2 * phaseRad) * 0.12 * moveWeight);
  }
  // Trailing accessory bounce (scarf tails etc.) lags the gait phase.
  const mpu = Math.max(1e-4, metersPerUnit);
  applyPosY(joints.accessoryBounce, (0.03 * Math.sin(phaseRad - 1.1) * moveWeight) / mpu);
}

/** Deterministic local-time update; safe for random seeks and offscreen export. */
export function updateProceduralForegroundGroup(
  group: THREE.Group,
  layer: StageLayer,
  localTimeSec: number,
  musical?: { filmTimeSec: number; bpm: number },
  /** Beat progress in [0, 1]; drives the progress-based part channels (R5.8). */
  beatProgress = 0,
  /** v0.17 PR3: document fps — animated surfaceMap ticks quantize to min(fpsCap, docFps). */
  docFps = 0,
  /** v0.17 PR4: pure action state for this layer at localTimeSec (hosts). */
  actionState: ActionState | null = null
): void {
  // Macro 3D (v0.13.5): stash the layer's current explodeProgress + beat-local
  // time BEFORE the updater pass so part keyframes/explode evaluate from the
  // evaluated layer (Stage and Export feed the same values).
  const macroState = group.userData.macroState as Group3DMacroState | undefined;
  if (macroState) {
    macroState.explodeProgress = layer.explodeProgress ?? 0;
    macroState.beatLocalSec = localTimeSec;
  }
  // Engine-driven time (wind, poses, pulses) is film time and BPM, so Stage and Export agree and clips stay in sync
  // with the score. Falls back to local time only when no musical context is passed.
  group.userData.update?.(musical?.filmTimeSec ?? localTimeSec, musical?.bpm ?? 120, beatProgress);
  // v0.17 PR3: animated surfaceMap tick on film time (same clock Stage and
  // Export feed the group updater). Static surfaces are a stamped no-op.
  tickAnimatedSurfaceMaterials(group, musical?.filmTimeSec ?? localTimeSec, docFps);
  const pivot = group.getObjectByName('procedural-foreground-pivot');
  if (!pivot) return;
  pivot.rotation.y = localTimeSec * layer.spinSpeed;
  // SplinePath3D: the object rides its curve in the group frame. Rotation stays about the pivot's own
  // origin, so it spins in place while it travels.
  // v0.15.0 (§B.2): with a walk driver enabled, placement comes from the
  // arc-length LUT so gait phase, heading and position are all locked to
  // the SAME cumulative distance — zero foot-skating by construction.
  const walkDriver = layer.walkDriver3d;
  const walkActive = Boolean(walkDriver?.enabled && walkDriver.joints && layer.splinePath3dPoints && layer.splinePath3dPoints.length >= 2);
  if (layer.splinePath3dPoints && layer.splinePath3dPoints.length >= 2) {
    // v0.15.03: on worldMeters beats spline points are unscaled world
    // meters — stride arc length measures true meters (metersPerUnit 1)
    // and the pivot offset is divided by the group scale so the WORLD
    // contribution equals the authored metres (pre-hotfix the pivot rode
    // the curve in local units inside the scaled group, shrinking every
    // path by the layer scale: (-1, 3.1) m rendered as (-0.431, 1.337)).
    const worldMeters = group.userData.m2mCoordinateSpace === 'worldMeters';
    const groupScaleX = Math.max(1e-4, group.scale.x || 1);
    const groupScaleY = Math.max(1e-4, group.scale.y || 1);
    const dividePivotToWorldMeters = (v: THREE.Vector3): THREE.Vector3 => {
      if (!worldMeters) return v;
      return v.set(v.x / groupScaleX, v.y / groupScaleY, v.z / groupScaleX);
    };
    if (walkActive && walkDriver) {
      const lut = splineArcLutFor(layer.splinePath3dPoints);
      const metersPerUnit = worldMeters ? 1 : groupScaleX;
      const durationSec = Math.max(0.5, layer.splinePath3dDurationSec);
      const kin = evaluateWalkKinematics({
        lut,
        durationSec,
        timeSec: localTimeSec,
        strideLengthM: walkDriver.strideLengthM ?? 1,
        metersPerUnit,
        settleIdleSec: walkDriver.settleIdleSec ?? 0.25,
        smoothingM: 0.05,
      });
      pivot.position.copy(dividePivotToWorldMeters(kin.position.clone()));
      // Pelvis bob at double frequency, in local units (metres -> local).
      pivot.position.y += ((walkDriver.pelvisBobM ?? 0.03) * Math.abs(Math.sin(kin.phaseRad)) * kin.moveWeight) / (worldMeters ? groupScaleY : metersPerUnit);
      const orient = layer.splinePath3dOrient;
      if (orient && orient.mode !== 'none') {
        const heading = evaluateTangentHeading({
          tangent: kin.tangent,
          yawOffsetDeg: orient.yawOffsetDeg ?? 0,
          bankGain: orient.bankGain ?? 0,
          turnRateRadPerSec: turnRateAtTime(lut, durationSec, localTimeSec, metersPerUnit),
        });
        pivot.rotation.y = heading.yawRad;
        pivot.rotation.z = heading.bankRad;
        pivot.rotation.x = orient.mode === 'tangentFull' ? heading.pitchRad : 0;
      } else {
        // Pooled groups must not leak a previous film's bank/pitch.
        pivot.rotation.x = 0;
        pivot.rotation.z = 0;
      }
      applyWalkDriverToParts(
        group,
        walkDriver.joints!,
        kin.phaseRad,
        kin.moveWeight,
        walkDriver.legSwingDeg ?? 28,
        walkDriver.armSwingDeg ?? 20,
        // metres->local divisor for accessory bounce (stride metersPerUnit
        // on legacy; group Y scale on worldMeters so bounce stays in metres)
        worldMeters ? groupScaleY : metersPerUnit,
      );
    } else {
      const progress = localTimeSec / Math.max(0.5, layer.splinePath3dDurationSec);
      pivot.position.copy(dividePivotToWorldMeters(sampleSplinePath3d(layer.splinePath3dPoints, progress)));
    }
  } else {
    pivot.position.set(0, 0, 0);
  }
  if (layer.assembly3d === 'Group3D') applyGroup3dLayerOpacity(group, layer.opacity, group.userData.partFades as ReadonlyMap<string, number> | undefined);
  if (layer.assembly3d === 'ParametricScript3D' && (layer.glbNodeOverrides?.length || layer.explodeProgress || layerHasShadingSurface(layer))) {
    // G5: explode/spin/keyframes on the script's named nodes — the same
    // deterministic rest-pose applier CustomGlb uses. v0.17 PR2: the layer's
    // shading surface (mode/edge/keyframes/cutaway) rides the same pass.
    const cascade = group.userData.m2mShadingCascade as { beat?: ShadingCascadeInputs['beat']; skill?: ShadingCascadeInputs['skill'] } | undefined;
    applyGlbNodeOverrides(
      group,
      {
        explodeProgress: layer.explodeProgress,
        glbNodeOverrides: layer.glbNodeOverrides,
        shadingMode: layer.shadingMode,
        celConfig: layer.celConfig,
        edgeStyle: layer.edgeStyle,
        materialKeyframes: layer.materialKeyframes,
        cutaway3d: layer.cutaway3d,
        beatShading: cascade?.beat ?? null,
        skillShading: cascade?.skill ?? null,
      },
      localTimeSec,
      beatProgress
    );
  }
  if (layer.assembly3d === 'VoxelSwarm3D') updateVoxelSwarm(group, layer, localTimeSec);
  if (layer.assembly3d === 'ShaderStage3D') {
    updateShaderStageGroup3d(group, localTimeSec, musical ? 0.35 : 0);
  }
  // Material graph pulses follow film time on the musical grid, so they stay locked to the score.
  if (layer.materialGraph && musical) applyMaterialGraphToGroup(group, layer.materialGraph, musical.filmTimeSec, musical.bpm);
  // v0.17 PR4: action clip pivot poses last (absolute-set over updaters/walk).
  applyActionClipPoses(group, layer, actionState);
}
/** v0.17 PR4: clip pivot-pose application (delta-tracked, scrub-exact).
 *  Runs LAST in updateProceduralForegroundGroup (after the absolute-setting
 *  part updaters and the walk driver). Active pivots are set absolutely from
 *  authored rest blended toward the pure clip pose; on deactivation the
 *  authored rest (+ live walk deltas) is restored so walk/hinge systems
 *  continue seamlessly. All inputs are pure functions of local time. */
interface ClipPoseState {
  layerId: string;
  active: Set<string>;
  restByPivot: Map<string, { pos: [number, number, number]; rotDeg: [number, number, number]; scale: [number, number, number] }>;
}

function slerpEulerDeg(a: readonly [number, number, number], b: readonly [number, number, number], w: number): [number, number, number] {
  if (w <= 0) return [a[0], a[1], a[2]];
  if (w >= 1) return [b[0], b[1], b[2]];
  const qa = new THREE.Quaternion().setFromEuler(new THREE.Euler(
    THREE.MathUtils.degToRad(a[0]), THREE.MathUtils.degToRad(a[1]), THREE.MathUtils.degToRad(a[2]), 'XYZ',
  ));
  const qb = new THREE.Quaternion().setFromEuler(new THREE.Euler(
    THREE.MathUtils.degToRad(b[0]), THREE.MathUtils.degToRad(b[1]), THREE.MathUtils.degToRad(b[2]), 'XYZ',
  ));
  qa.slerp(qb, w);
  const e = new THREE.Euler().setFromQuaternion(qa, 'XYZ');
  return [THREE.MathUtils.radToDeg(e.x), THREE.MathUtils.radToDeg(e.y), THREE.MathUtils.radToDeg(e.z)];
}

function applyActionClipPoses(group: THREE.Group, layer: StageLayer, state: ActionState | null): void {
  let cs = group.userData.clipPoseState as ClipPoseState | undefined;
  if (!cs || cs.layerId !== layer.id) {
    cs = { layerId: layer.id, active: new Set(), restByPivot: new Map() };
    group.userData.clipPoseState = cs;
  }
  const wanted = state?.pivotPose;
  if (!wanted?.size && cs.active.size === 0) return;
  const partsById = new Map((layer.parts3d ?? []).map((p) => [p.id, p]));
  const walk = group.userData.walkDeltas as WalkDeltaState | undefined;
  const ids = new Set<string>([...cs.active, ...(wanted ? wanted.keys() : [])]);
  for (const pivotId of ids) {
    const obj = group.getObjectByName(`group3d-part-${pivotId}`) ?? group.getObjectByName(pivotId);
    if (!obj) {
      cs.active.delete(pivotId);
      continue;
    }
    let rest = cs.restByPivot.get(pivotId);
    if (!rest) {
      const part = partsById.get(pivotId);
      rest = part
        ? {
            pos: [...(part.position ?? [0, 0, 0])] as [number, number, number],
            rotDeg: [...(part.rotation ?? [0, 0, 0])] as [number, number, number],
            scale: [...(part.scale ?? [1, 1, 1])] as [number, number, number],
          }
        : {
            pos: [obj.position.x, obj.position.y, obj.position.z],
            rotDeg: [
              THREE.MathUtils.radToDeg(obj.rotation.x),
              THREE.MathUtils.radToDeg(obj.rotation.y),
              THREE.MathUtils.radToDeg(obj.rotation.z),
            ],
            scale: [obj.scale.x, obj.scale.y, obj.scale.z],
          };
      cs.restByPivot.set(pivotId, rest);
    }
    const pose = wanted?.get(pivotId);
    if (pose && pose.weight > 0) {
      const w = pose.weight;
      if (pose.pos) {
        obj.position.set(
          rest.pos[0] + (pose.pos[0] - rest.pos[0]) * w,
          rest.pos[1] + (pose.pos[1] - rest.pos[1]) * w,
          rest.pos[2] + (pose.pos[2] - rest.pos[2]) * w,
        );
      }
      if (pose.scale) {
        obj.scale.set(
          rest.scale[0] + (pose.scale[0] - rest.scale[0]) * w,
          rest.scale[1] + (pose.scale[1] - rest.scale[1]) * w,
          rest.scale[2] + (pose.scale[2] - rest.scale[2]) * w,
        );
      }
      if (pose.rotDeg) {
        const r = slerpEulerDeg(rest.rotDeg, pose.rotDeg, w);
        obj.rotation.set(THREE.MathUtils.degToRad(r[0]), THREE.MathUtils.degToRad(r[1]), THREE.MathUtils.degToRad(r[2]));
      }
      cs.active.add(pivotId);
    } else if (cs.active.has(pivotId)) {
      obj.position.set(rest.pos[0], rest.pos[1], rest.pos[2]);
      const wy = walk?.posY.get(pivotId);
      if (wy) obj.position.y += wy;
      obj.rotation.set(
        THREE.MathUtils.degToRad(rest.rotDeg[0]),
        THREE.MathUtils.degToRad(rest.rotDeg[1]),
        THREE.MathUtils.degToRad(rest.rotDeg[2]),
      );
      const wr = walk?.rotX.get(pivotId);
      if (wr) obj.rotation.x += wr;
      obj.scale.set(rest.scale[0], rest.scale[1], rest.scale[2]);
      cs.active.delete(pivotId);
    }
  }
}

