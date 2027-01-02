import * as THREE from 'three';
import { toonRamp } from './toon3d';
import { cssToOklab, mixOklab, oklabToSrgb, srgbToHex } from '../../vector/oklab';
import { evaluateLayerEasingCurve } from '../../stage/physics';
import { getSkillById } from '../../marketplace/tasteSkillsRegistry';
import type {
  CelShadingConfig,
  EdgeStyle,
  MaterialKeyframe,
  ShadingMode,
} from '../../types/motionDoc';

/**
 * v0.17.02 Pillar 2 — composable 3D shading (spec §2). Pure authoring-driven
 * evaluators shared by Stage and Export so scrub is deterministic: every
 * function here depends only on (layer fields, t). No clocks, no randomness.
 *
 * Cascade (most specific wins, per field): part > layer > beat > Skill
 * `lookDev3d` > built-in defaults. Beat and Skill rungs are threaded by the
 * hosts through `resolveShadingCascade` (see hosts) — never by mutating the
 * authored document.
 */

export interface ResolvedShading {
  /** Effective shading mode for a material slot. */
  mode: ShadingMode;
  /** Cel config (bands / shadow tint / rim) for `celQuantized`. */
  cel: Required<Pick<CelShadingConfig, 'bands'>>;
  /** Optional shadow tint for cel bands (hex). */
  shadowTintHex?: string;
  /** Rim strength multiplier for cel (0 = off). */
  rimStrength: number;
  /** Effective edge style for this slot. */
  edge: Required<Pick<EdgeStyle, 'mode' | 'colorHex' | 'lineWidthPx' | 'creaseAngleDeg' | 'opacity'>>;
}

export interface ShadingCascadeInputs {
  part?: {
    shadingMode?: ShadingMode;
    /** Partial: zod defaults fill parsed docs; hand-authored partials cascade per-field. */
    celConfig?: Partial<CelShadingConfig>;
    edgeStyle?: Partial<EdgeStyle>;
  } | null;
  layer?: {
    shadingMode?: ShadingMode;
    celConfig?: Partial<CelShadingConfig>;
    edgeStyle?: Partial<EdgeStyle>;
  } | null;
  beat?: {
    shadingMode?: ShadingMode;
    celConfig?: Partial<CelShadingConfig>;
    edgeStyle?: Partial<EdgeStyle>;
  } | null;
  /** Skill `lookDev3d` rung (shape-compatible subset). */
  skill?: {
    shadingMode?: ShadingMode;
    celConfig?: Partial<CelShadingConfig>;
    edgeStyle?: Partial<EdgeStyle>;
  } | null;
}

/** Built-in fallback when no rung authors a value. */
const DEFAULT_BANDS = 3;

/**
 * Resolve the effective shading for one material slot. The resolver is
 * field-wise: a part that authors only `bands` still inherits the layer's
 * mode, and a part row with no fields at all inherits everything above it.
 */
export function resolveShadingCascade(inputs: ShadingCascadeInputs): ResolvedShading {
  const rungs = [inputs.part, inputs.layer, inputs.beat, inputs.skill];
  const pickMode = (): ShadingMode =>
    (rungs.find((r) => r?.shadingMode)?.shadingMode as ShadingMode | undefined) ?? 'pbr';
  // Per-FIELD cascade: a part authoring only `bands` still inherits the
  // layer's rim strength, and a part row with no fields inherits everything.
  const pickCel = <K extends keyof CelShadingConfig>(key: K): CelShadingConfig[K] | undefined => {
    for (const rung of rungs) {
      const v = rung?.celConfig?.[key];
      if (v !== undefined) return v;
    }
    return undefined;
  };
  const pickEdge = <K extends keyof EdgeStyle>(key: K): EdgeStyle[K] | undefined => {
    for (const rung of rungs) {
      const v = rung?.edgeStyle?.[key];
      if (v !== undefined) return v;
    }
    return undefined;
  };
  return {
    mode: pickMode(),
    cel: { bands: pickCel('bands') ?? DEFAULT_BANDS },
    shadowTintHex: pickCel('shadowTintHex'),
    rimStrength: pickCel('rimStrength') ?? 0.15,
    edge: {
      mode: pickEdge('mode') ?? 'none',
      colorHex: pickEdge('colorHex') ?? '#111318',
      lineWidthPx: pickEdge('lineWidthPx') ?? 2.0,
      creaseAngleDeg: pickEdge('creaseAngleDeg') ?? 28,
      opacity: pickEdge('opacity') ?? 1,
    },
  };
}

/** True when the slot needs a non-default appearance (cel, matte clay, or any edge). */
export function shadingNeedsMaterial(resolved: ResolvedShading): boolean {
  return resolved.mode !== 'pbr' || resolved.edge.mode !== 'none';
}

/* ------------------------------------------------------------------ */
/* Material keyframes (deterministic, OKLab, scrub-exact)              */
/* ------------------------------------------------------------------ */

export interface MaterialKeyframeState {
  colorHex?: string;
  emissiveColorHex?: string;
  emissiveIntensity?: number;
  opacity?: number;
  roughness?: number;
  metalness?: number;
  transmission?: number;
}

/**
 * Evaluate authored material keyframes at beat progress 0..1 (`atPct` is a
 * beat fraction per the schema). Out-of-range progress clamps to
 * the nearest edge keyframe — never extrapolate. Colour interpolation runs
 * in OKLab (`mixOklab`, the shared vector palette evaluator) so Stage and
 * Export cannot diverge; easing runs through the shared layer easing curve.
 * Keyframes are consumed in authored order; equal-`atPct` neighbours form a
 * hard step (the later keyframe wins at and after the shared instant).
 */
export function evaluateMaterialKeyframes(
  keyframes: readonly MaterialKeyframe[] | undefined | null,
  progress01: number,
): MaterialKeyframeState {
  if (!keyframes || keyframes.length === 0) return {};
  const t = Number.isFinite(progress01) ? Math.min(1, Math.max(0, progress01)) : 0;
  const sorted = [...keyframes].sort((a, b) => a.atPct - b.atPct);
  const at = (k: MaterialKeyframe): MaterialKeyframeState => ({
    colorHex: k.colorHex,
    emissiveColorHex: k.emissiveColorHex,
    emissiveIntensity: k.emissiveIntensity,
    opacity: k.opacity,
    roughness: k.roughness,
    metalness: k.metalness,
    transmission: k.transmission,
  });
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (t <= first.atPct) return at(first);
  if (t >= last.atPct) return at(last);

  let i = 0;
  while (i < sorted.length - 2 && sorted[i + 1].atPct <= t) i++;
  const a = sorted[i];
  const b = sorted[i + 1];
  const span = Math.max(0, b.atPct - a.atPct);
  const rawU = span > 0 ? (t - a.atPct) / span : 1;
  // Easing applies over the segment using the starting keyframe's curve
  // (default linear keeps authored ramp behaviour predictable in scrub).
  const eased = evaluateLayerEasingCurve(a.easing ?? 'linear', rawU * span, span);
  const u = Number.isFinite(eased) ? Math.min(1, Math.max(0, eased)) : rawU;

  const blendHex = (ha: string | undefined, hb: string | undefined): string | undefined => {
    if (ha === undefined) return hb;
    if (hb === undefined) return ha;
    if (ha === hb) return ha;
    const oka = cssToOklab(ha);
    const okb = cssToOklab(hb);
    if (!oka || !okb) return u < 0.5 ? ha : hb;
    return srgbToHex(oklabToSrgb(mixOklab(oka, okb, u)));
  };
  const blendNum = (va: number | undefined, vb: number | undefined): number | undefined => {
    if (va === undefined) return vb;
    if (vb === undefined) return va;
    return va + (vb - va) * u;
  };
  return {
    colorHex: blendHex(a.colorHex, b.colorHex),
    emissiveColorHex: blendHex(a.emissiveColorHex, b.emissiveColorHex),
    emissiveIntensity: blendNum(a.emissiveIntensity, b.emissiveIntensity),
    opacity: blendNum(a.opacity, b.opacity),
    roughness: blendNum(a.roughness, b.roughness),
    metalness: blendNum(a.metalness, b.metalness),
    transmission: blendNum(a.transmission, b.transmission),
  };
}

/** True when a slot carries keyframes that must be evaluated per frame. */
export function hasMaterialKeyframes(
  keyframes: readonly MaterialKeyframe[] | undefined | null,
): boolean {
  return Boolean(keyframes && keyframes.length > 0);
}

/* ------------------------------------------------------------------ */
/* Shading material construction                                       */
/* ------------------------------------------------------------------ */

export interface ShadingMaterialSlots {
  /** Base material to render the mesh with. */
  base: THREE.Material;
  /** Stylesheet-like record of what was layered on, for disposal parity. */
  hasHull: boolean;
  hasCreaseRim: boolean;
}

/**
 * Apply the resolved shading to freshly-created `base` material. Cel and
 * matte clay swap the base material class; crease edges are composited as a
 * rim-style shader patch (they compose with deform/custom onBeforeCompile
 * chains because every patch appends a distinct cache key); silhouette
 * hulls are handled at the mesh level by `attachEdgeHull` (they need a
 * second mesh, not a material).
 *
 * The caller owns `base` beforehand; this function may discard it (cel clay
 * rebuild) and returns the effective base. Original options travel through
 * `buildCelBase` so the swapped material keeps colour/roughness intent.
 */
export function applyShadingToMaterial(
  base: THREE.Material,
  resolved: ResolvedShading,
  buildCelBase: (mode: 'celQuantized' | 'matteClay' | 'technicalFlat') => THREE.Material,
): { base: THREE.Material; creasePatched: boolean } {
  let material = base;
  let creasePatched = false;
  if (resolved.mode === 'celQuantized' || resolved.mode === 'matteClay' || resolved.mode === 'technicalFlat') {
    material = buildCelBase(resolved.mode);
    // v0.17 PR3 pin 1: the swap must not drop authored surface artwork.
    // map/alphaMap (vector faces, dials, labels, SVG alpha masks) and relief
    // maps carry to the replacement whenever the target supports the slot;
    // alphaTest/transparent follow the mask semantics of the base.
    const b = base as THREE.MeshStandardMaterial;
    const e = material as THREE.MeshStandardMaterial;
    if (b.map && 'map' in e) e.map = b.map;
    if (b.alphaMap && 'alphaMap' in e) {
      e.alphaMap = b.alphaMap;
      const at = (b as THREE.Material & { alphaTest?: number }).alphaTest ?? 0;
      if (at > 0) {
        (e as THREE.Material & { alphaTest?: number }).alphaTest = Math.max((e as THREE.Material & { alphaTest?: number }).alphaTest ?? 0, at);
        e.transparent = true;
      }
    }
    if (b.normalMap && 'normalMap' in e) e.normalMap = b.normalMap;
    if (b.bumpMap && 'bumpMap' in e) {
      e.bumpMap = b.bumpMap;
      e.bumpScale = b.bumpScale ?? 1;
    }
    if (b.vertexColors && 'vertexColors' in e) e.vertexColors = true;
    // v0.17 PR3: the animated-surfaceMap stamp follows the material so the
    // funnel tick keeps re-rastering albedo/alpha onto the cel replacement.
    if (base.userData?.m2mAnimatedSurface) e.userData.m2mAnimatedSurface = base.userData.m2mAnimatedSurface;
  }
  if (resolved.edge.mode === 'crease' || resolved.edge.mode === 'creaseAndHull') {
    attachCreaseEdgePatch(material as THREE.MeshStandardMaterial, resolved.edge);
    creasePatched = true;
  }
  return { base: material, creasePatched };
}

/** Mutable handle to a cel material's injected uniforms (v0.17 PR4 world
 *  light clock drives uCelShadowTint through this). Stamped on
 *  material.userData.m2mCelUniforms by buildCelMaterial. */
export interface CelUniformHandle {
  tintColor: THREE.Color;
  tintMix: { value: number };
  defaultTintHex: string;
  defaultTintMix: number;
}

/** Build the cel / matte-clay replacement material from primitive colour intent. */
export function buildCelMaterial(
  mode: 'celQuantized' | 'matteClay' | 'technicalFlat',
  opts: {
    colorHex: string;
    opacity: number;
    cel: ResolvedShading['cel'];
    rimStrength: number;
    /** Authored shadow-band tint (deepest cel band colour). */
    shadowTintHex?: string;
    doubleSided?: boolean;
  },
): THREE.MeshToonMaterial | THREE.MeshStandardMaterial | THREE.MeshBasicMaterial {
  if (mode === 'celQuantized') {
    const steps = Math.min(5, Math.max(2, Math.round(opts.cel.bands)));
    const mat = new THREE.MeshToonMaterial({
      color: new THREE.Color(opts.colorHex),
      gradientMap: toonRamp(steps),
      transparent: opts.opacity < 1,
      opacity: opts.opacity,
      side: opts.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    });
    const rimStrength = Math.max(0, opts.rimStrength);
    const tintHex = opts.shadowTintHex;
    // v0.17 PR4: the rim/tint patch is ALWAYS installed (uCelTintMix = 0
    // reproduces the legacy output exactly) so the world light clock can
    // drive uCelShadowTint at runtime via the stamped uniform handle.
    {
      const rimColor = new THREE.Color('#FFFFFF');
      const shadowTint = tintHex ? new THREE.Color(tintHex) : new THREE.Color('#000000');
      const tintMix = { value: tintHex ? 1 : 0 };
      const celUniforms = {
        uRimColor: { value: rimColor },
        uRimStrength: { value: rimStrength },
        uCelShadowTint: { value: shadowTint },
        uCelTintMix: tintMix,
      };
      const handle: CelUniformHandle = {
        tintColor: shadowTint,
        tintMix,
        defaultTintHex: tintHex ?? '#000000',
        defaultTintMix: tintMix.value,
      };
      mat.userData.m2mCelUniforms = handle;
      mat.onBeforeCompile = (shader) => {
        const decls: string[] = [
          'uniform vec3 uRimColor;',
          'uniform float uRimStrength;',
          'uniform vec3 uCelShadowTint;',
          'uniform float uCelTintMix;',
        ];
        shader.uniforms.uRimColor = celUniforms.uRimColor;
        shader.uniforms.uRimStrength = celUniforms.uRimStrength;
        shader.uniforms.uCelShadowTint = celUniforms.uCelShadowTint;
        shader.uniforms.uCelTintMix = celUniforms.uCelTintMix;
        const lines: string[] = [];
        if (rimStrength > 0) {
          lines.push('float rimFacing = 1.0 - saturate(dot(normalize(vViewPosition), normal));');
          lines.push('outgoingLight += uRimColor * smoothstep(0.5, 0.72, pow(rimFacing, 3.0)) * uRimStrength;');
        }
        // Shadow tint: near-black bands take the tint colour (the deepest
        // cel band), midtones and highlights untouched. uCelTintMix = 0
        // (clockless default when no tint authored) is an exact no-op.
        lines.push('float celLum = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));');
        lines.push('outgoingLight = mix(uCelShadowTint, outgoingLight, smoothstep(0.04, 0.4, celLum) * uCelTintMix);');
        lines.push('#include <opaque_fragment>');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\n${decls.join('\n')}`)
          .replace('#include <opaque_fragment>', lines.join('\n'));
      };
      mat.customProgramCacheKey = () => `toon-cel-${steps}-rim${rimStrength}-tint${tintHex ?? ''}-cm1`;
    }
    return mat;
  }
  if (mode === 'technicalFlat') {
    // Unlit flat colour: the technical-diagram look (no lighting response).
    return new THREE.MeshBasicMaterial({
      color: new THREE.Color(opts.colorHex),
      transparent: opts.opacity < 1,
      opacity: opts.opacity,
      side: opts.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    });
  }
  // matteClay: same studio PBR route, roughness pinned high and metalness off.
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(opts.colorHex),
    roughness: 0.92,
    metalness: 0,
    transparent: opts.opacity < 1,
    opacity: opts.opacity,
    side: opts.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
  });
  return mat;
}

/**
 * Crease edges: darken fragment output near sharp dihedral creases using
 * derivative-based flat shading (`dFdx/dFdy` of the normal) — no extra
 * geometry, and it composes with deform (chain order: this patch applied
 * after the base material's own chain is preserved by appending cache key).
 * Threshold converts authored degrees to a normal-difference magnitude.
 */
export function attachCreaseEdgePatch(material: THREE.MeshStandardMaterial, edge: ResolvedShading['edge']): void {
  const angleRad = THREE.MathUtils.degToRad(Math.min(89, Math.max(1, edge.creaseAngleDeg)));
  const threshold = 2 * Math.sin(angleRad / 2);
  const color = new THREE.Color(edge.colorHex);
  const widthBoost = Math.min(1.5, Math.max(0.25, edge.lineWidthPx / 2));
  const prevChain = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey?.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    prevChain?.call(material, shader, renderer);
    shader.uniforms.uEdgeColor = { value: color };
    shader.uniforms.uEdgeThreshold = { value: threshold };
    shader.uniforms.uEdgeStrength = { value: edge.opacity * widthBoost };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uEdgeColor;\nuniform float uEdgeThreshold;\nuniform float uEdgeStrength;')
      .replace(
        '#include <normal_fragment_maps>',
        [
          '#include <normal_fragment_maps>',
          'vec3 dNx = dFdx(normal);',
          'vec3 dNy = dFdy(normal);',
          'float creaseMag = clamp((length(dNx) + length(dNy)) * 1.6, 0.0, 1.0);',
          'float creaseLine = smoothstep(uEdgeThreshold, uEdgeThreshold * 1.9, creaseMag);',
          'normal = normalize(mix(normal, uEdgeColor, creaseLine * uEdgeStrength * 0.85));',
        ].join('\n'),
      );
  };
  material.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|crease-${threshold.toFixed(3)}-${edge.opacity}`;
}

/**
 * Silhouette hull: an inverted black shell offset along normals. The shell
 * is a second mesh sharing the source geometry; offset scales with object
 * size so `lineWidthPx` reads consistently at any zoom (distance-corrected via
 * the live camera each frame in the updater this returns).
 */
export function createEdgeHullMesh(
  geometry: THREE.BufferGeometry,
  edge: ResolvedShading['edge'],
  worldSize: number,
): THREE.Mesh {
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(edge.colorHex),
    transparent: edge.opacity < 1,
    opacity: edge.opacity,
    side: THREE.BackSide,
  });
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.name = '__m2m_edge_hull';
  const offsetFactor = Math.max(0.0001, (edge.lineWidthPx / 1000) * Math.max(0.001, worldSize));
  mesh.scale.setScalar(1 + offsetFactor * 4);
  mesh.material.userData.offsetFactor = offsetFactor;
  return mesh;
}

/** Update a hull mesh's screen-consistent width from the live camera distance. */
export function updateEdgeHull(mesh: THREE.Mesh, cameraDistance: number, worldSize: number): void {
  const mat = mesh.material as THREE.MeshBasicMaterial;
  const base = (mat.userData.offsetFactor as number) ?? 0.002;
  const distScale = Math.min(3, Math.max(0.4, cameraDistance / Math.max(0.001, worldSize)));
  mesh.scale.setScalar(1 + base * distScale * 4);
}

/**
 * Per-frame slot updater: writes evaluated material keyframes onto a live
 * material. Pure function of `(keyframes, t)` — returns whether anything
 * changed so hosts can skip redundant uploads. Colour writes go through
 * `THREE.Color.set` (no allocation).
 */
export function applyMaterialKeyframeState(
  material: THREE.Material,
  state: MaterialKeyframeState,
): boolean {
  let changed = false;
  const std = material as THREE.MeshStandardMaterial & THREE.MeshPhysicalMaterial;
  if (state.colorHex !== undefined && 'color' in std && std.color) {
    const next = new THREE.Color(state.colorHex);
    if (!std.color.equals(next)) { std.color.copy(next); changed = true; }
  }
  if (state.emissiveColorHex !== undefined && 'emissive' in std && std.emissive) {
    const next = new THREE.Color(state.emissiveColorHex);
    if (!std.emissive.equals(next)) { std.emissive.copy(next); changed = true; }
  }
  if (state.emissiveIntensity !== undefined && 'emissiveIntensity' in std && std.emissiveIntensity !== state.emissiveIntensity) {
    std.emissiveIntensity = state.emissiveIntensity; changed = true;
  }
  if (state.opacity !== undefined && 'opacity' in std && std.opacity !== state.opacity) {
    std.opacity = state.opacity;
    if (state.opacity < 1) std.transparent = true;
    changed = true;
  }
  if (state.roughness !== undefined && 'roughness' in std && std.roughness !== state.roughness) {
    std.roughness = state.roughness; changed = true;
  }
  if (state.metalness !== undefined && 'metalness' in std && std.metalness !== state.metalness) {
    std.metalness = state.metalness; changed = true;
  }
  if (state.transmission !== undefined && 'transmission' in std && std.transmission !== state.transmission) {
    std.transmission = state.transmission; changed = true;
  }
  return changed;
}

/** Half-step threshold for transition-aware blending of keyframed fields. */
const TRANSITION_BLEND_WINDOW = 0.02;

function blendFieldNum(
  va: number | undefined,
  vb: number | undefined,
  u: number,
): number | undefined {
  if (va === undefined) return vb;
  if (vb === undefined) return va;
  return va + (vb - va) * u;
}

function blendFieldHex(
  ha: string | undefined,
  hb: string | undefined,
  u: number,
): string | undefined {
  if (ha === undefined) return hb;
  if (hb === undefined) return ha;
  if (ha === hb) return ha;
  const oka = cssToOklab(ha);
  const okb = cssToOklab(hb);
  if (!oka || !okb) return u < 0.5 ? ha : hb;
  return srgbToHex(oklabToSrgb(mixOklab(oka, okb, u)));
}

/** Field-wise blend of two evaluated states (used at beat transitions). */
export function blendMaterialKeyframeStates(
  a: MaterialKeyframeState,
  b: MaterialKeyframeState,
  u: number,
): MaterialKeyframeState {
  const t = Math.min(1, Math.max(0, u));
  return {
    colorHex: blendFieldHex(a.colorHex, b.colorHex, t),
    emissiveColorHex: blendFieldHex(a.emissiveColorHex, b.emissiveColorHex, t),
    emissiveIntensity: blendFieldNum(a.emissiveIntensity, b.emissiveIntensity, t),
    opacity: blendFieldNum(a.opacity, b.opacity, t),
    roughness: blendFieldNum(a.roughness, b.roughness, t),
    metalness: blendFieldNum(a.metalness, b.metalness, t),
    transmission: blendFieldNum(a.transmission, b.transmission, t),
  };
}

/** Sample keyframes and blend across the beat boundary inside the cut window. */
export function evaluateTransitionMaterialKeyframes(
  outgoing: readonly MaterialKeyframe[] | undefined | null,
  incoming: readonly MaterialKeyframe[] | undefined | null,
  progressOut01: number,
  progressIn01: number,
  transitionU: number,
): MaterialKeyframeState {
  const a = evaluateMaterialKeyframes(outgoing, progressOut01);
  const b = evaluateMaterialKeyframes(incoming, progressIn01);
  if (transitionU <= 0) return a;
  if (transitionU >= 1) return b;
  return blendMaterialKeyframeStates(a, b, transitionU);
}

export { TRANSITION_BLEND_WINDOW };

/* ------------------------------------------------------------------ */
/* v0.17 PR2: Skill rung + slot keys + screen-edge resolution          */
/* ------------------------------------------------------------------ */

/**
 * Resolve the Skill rung for a document: `doc.skillId` → installed/built-in
 * skill → `lookDev3d` shading fields. Synchronous registry lookup (the
 * registry is already in the boot graph via the AI rail), identical on
 * Stage and Export within the same profile. Missing skill = no rung.
 */
export function skillShadingRung(doc: unknown): ShadingCascadeInputs['skill'] {
  const id = (doc as { skillId?: unknown } | null | undefined)?.skillId;
  if (typeof id !== 'string' || !id) return null;
  const skill = getSkillById(id) as { lookDev3d?: ShadingCascadeInputs['skill'] } | undefined;
  const lookDev = skill?.lookDev3d;
  if (!lookDev || (!lookDev.shadingMode && !lookDev.celConfig && !lookDev.edgeStyle)) return null;
  return lookDev;
}

/** Stable slot key for a resolved shading (cache keys, swap-once flags). */
export function shadingSlotKey(resolved: ResolvedShading): string {
  return JSON.stringify([
    resolved.mode,
    resolved.cel.bands,
    resolved.shadowTintHex ?? null,
    resolved.rimStrength,
    resolved.edge.mode,
    resolved.edge.colorHex,
    resolved.edge.lineWidthPx,
    resolved.edge.creaseAngleDeg,
    resolved.edge.opacity,
  ]);
}

/** True when an edge style needs a silhouette hull mesh. */
export function edgeNeedsHull(edge: ResolvedShading['edge']): boolean {
  return edge.mode === 'silhouetteHull' || edge.mode === 'creaseAndHull';
}

/** True when a layer carries any Pillar-2 shading surface (gate for GLB passes). */
export function layerHasShadingSurface(layer: {
  shadingMode?: ShadingMode;
  celConfig?: Partial<CelShadingConfig>;
  edgeStyle?: Partial<EdgeStyle>;
  materialKeyframes?: readonly MaterialKeyframe[];
  cutaway3d?: unknown;
} | null | undefined): boolean {
  if (!layer) return false;
  return Boolean(
    (layer.shadingMode && layer.shadingMode !== 'pbr') ||
    layer.celConfig ||
    (layer.edgeStyle && layer.edgeStyle.mode && layer.edgeStyle.mode !== 'none') ||
    (layer.materialKeyframes && layer.materialKeyframes.length > 0) ||
    layer.cutaway3d,
  );
}

export interface ScreenEdgeRequest {
  colorHex: string;
  lineWidthPx: number;
  opacity: number;
  /** Gradient threshold in [0.02, 0.6] mapped from the authored crease angle. */
  threshold: number;
}

/**
 * First authored `screenEdge` wins (scene-post is singular): scan layers in
 * authored order, resolve each through the full cascade, return the first
 * whose effective edge mode is `screenEdge`. Pure in (layers, beat, skill).
 */
export function resolveScreenEdgeStyle(
  layers: readonly { shadingMode?: ShadingMode; celConfig?: Partial<CelShadingConfig>; edgeStyle?: Partial<EdgeStyle> }[],
  beat?: ShadingCascadeInputs['beat'],
  skill?: ShadingCascadeInputs['skill'],
): ScreenEdgeRequest | null {
  for (const layer of layers) {
    const resolved = resolveShadingCascade({ layer, beat, skill });
    if (resolved.edge.mode !== 'screenEdge') continue;
    // Crease angle doubles as the screen-edge sensitivity: acute angles
    // trace faint gradients, wide angles only hard silhouettes.
    const deg = Math.min(85, Math.max(5, resolved.edge.creaseAngleDeg));
    const threshold = 0.6 - ((deg - 5) / 80) * 0.58;
    return {
      colorHex: resolved.edge.colorHex,
      lineWidthPx: resolved.edge.lineWidthPx,
      opacity: resolved.edge.opacity,
      threshold: Math.min(0.6, Math.max(0.02, threshold)),
    };
  }
  return null;
}

/** Beat rung for the cascade (null when the beat authors no shading). */
export function beatShadingRung(
  beat: { shadingMode?: ShadingMode; celConfig?: CelShadingConfig; edgeStyle?: EdgeStyle } | null | undefined,
): ShadingCascadeInputs['beat'] {
  if (!beat || (!beat.shadingMode && !beat.celConfig && !beat.edgeStyle)) return null;
  return beat;
}
