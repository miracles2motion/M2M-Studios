/**
 * Pack v1 + Skill v3 schemas (v0.14.22 · Skills, Assets & Packs) — purely
 * additive `zod/v3`. A Pack bundles 0..1 Skill + 0..N Assets (+ optional
 * relative binaryAssets) into one portable `.pack.md`/`.zip`; MotionDoc
 * layers reference assets by `assetRef` (`<packId>/<kind>/<assetId>`) and
 * store only `assetOverrides`. Every existing Skill v2.0/v2.1 file and
 * MotionDoc parses untouched — disk format lives in `src/packs/`.
 */
import { z } from 'zod/v3';
import {
  cameraMovePresetSchema,
  char3dRigSchema,
  cutoutRigSpecSchema,
  faceExpressionSchema,
  gltfHeroRigSchema,
  group3dPartSchema,
  inkShortProfileSchema,
  celShadingConfigSchema,
  edgeStyleSchema,
  material3dPresetSchema,
  rig2dParamDefSchema,
  rig2dPartSchema,
  rig2dPhysicsChainSchema,
  rig2dPosePresetSchema,
  rig2dRotationDeformerSchema,
  rig2dWarpDeformerSchema,
  rigFaceSchema,
  sceneLighting2dPassSchema,
  fxStyleSchema,
  worldLightClockStopSchema,
  actionClipSchema,
  gaitKindSchema,
  hexColorSchema,
} from './motionDoc';

// ---------------------------------------------------------------------------
// Skill v3 additive blocks (§3.1) — optional on the skill payload; v2.0/v2.1
// skills carry none of them and validate unchanged.
// ---------------------------------------------------------------------------

export const skillLookDev3dSchema = z.object({
  toneMapping: z.enum(['agx', 'aces', 'neutral', 'none']).optional(),
  exposure: z.number().min(0.2).max(3).optional(),
  /** e.g. 'macroKeyLight' | 'softboxCyclorama' | 'neonEdge'. */
  lightingRig: z.string().max(40).optional(),
  /** e.g. 'warmEditorial' | 'studioSoftbox' | 'physicalSky'. */
  envPreset: z.string().max(40).optional(),
  floorMode: z.enum(['auto', 'none', 'shadowCatcher', 'reflectiveStudio']).optional(),
  postFxDefaults: z.object({
    ssao: z.number().min(0).max(1).optional(),
    bloom: z.number().min(0).max(1).optional(),
    vignette: z.number().min(0).max(1).optional(),
    grain: z.number().min(0).max(1).optional(),
  }).optional(),
  inkShortProfile: inkShortProfileSchema.optional(),
  // v0.17 PR2 (Pillar 2): shared shading defaults — the Skill rung of the
  // cascade (part > layer > beat > Skill > built-in). Additive + optional;
  // v3.0 skills without them validate unchanged.
  shadingMode: z.enum(['pbr', 'celQuantized', 'matteClay', 'technicalFlat']).optional(),
  celConfig: celShadingConfigSchema.optional(),
  edgeStyle: edgeStyleSchema.optional(),
  // v0.17 PR4 (Pillars 4+5B): Skill defaults for FX styling and the world
  // light clock (lowest rung under beat clocks / emitter style fields).
  fxStyleDefault: fxStyleSchema.optional(),
  worldLightClockDefaults: worldLightClockStopSchema.optional(),
  // v0.17 PR5 (Skill v3.1): callout/pin grammar — badge + leader styling for
  // pinTo3d leader lines and callout labels (domain-agnostic defaults).
  calloutGrammar: z.object({
    enabled: z.boolean(),
    badgeBgHex: hexColorSchema.optional(),
    badgeTextHex: hexColorSchema.optional(),
    borderHex: hexColorSchema.optional(),
    leaderColorHex: hexColorSchema.optional(),
    fontRole: z.enum(['display', 'body', 'mono']).optional(),
  }).optional(),
});
export type SkillLookDev3d = z.infer<typeof skillLookDev3dSchema>;

export const skillCameraGrammarSchema = z.object({
  allowedMovePresets: z.array(cameraMovePresetSchema).max(16).optional(),
  focalLengthRangeMm: z.tuple([z.number().min(12), z.number().max(150)]).optional(),
  preferredSplineTiming: z.enum(['arcLength', 'perSegment']).optional(),
  handheldIntensityMax: z.number().min(0).max(1).optional(),
});
export type SkillCameraGrammar = z.infer<typeof skillCameraGrammarSchema>;

export const skillAudioIdentitySchema = z.object({
  soundPack: z.string().max(40).optional(),
  musicBed: z.string().max(40).optional(),
  targetLufs: z.number().min(-24).max(-10).default(-16),
});
export type SkillAudioIdentity = z.infer<typeof skillAudioIdentitySchema>;

/**
 * Skill v3 payload validator for Pack `skill` blocks (the manifest keeps the
 * block as an open record so v2.0/v2.1 payloads pass untouched; this schema
 * additionally type-checks the v3 blocks when they are authored).
 */
export const skillV3PayloadSchema = z.object({
  // v0.17 PR5: Skill v3.1 — '3.1' admitted additively; 2.0/2.1/3.0 unchanged.
  skillVersion: z.enum(['2.0', '2.1', '3.0', '3.1']).optional(),
  lookDev3d: skillLookDev3dSchema.optional(),
  cameraGrammar: skillCameraGrammarSchema.optional(),
  audioIdentity: skillAudioIdentitySchema.optional(),
}).passthrough();
export type SkillV3Payload = z.infer<typeof skillV3PayloadSchema>;

// ---------------------------------------------------------------------------
// Asset definitions (§3.2) — discriminated union on `kind`.
// ---------------------------------------------------------------------------

export const colorBindingModeSchema = z.enum(['pinned', 'paletteToken']);
export type ColorBindingMode = z.infer<typeof colorBindingModeSchema>;

export const assetColorSlotSchema = z.object({
  slotId: z.string().min(1).max(40),
  label: z.string().min(1).max(60),
  mode: colorBindingModeSchema.default('pinned'),
  /** '#RRGGBB' when pinned, '{{palette.accent}}' when paletteToken. */
  value: z.string().min(1).max(40),
  /** group3d/prop3d part ids recolored by this slot. */
  targetPartIds: z.array(z.string().max(60)).max(32).optional(),
});
export type AssetColorSlot = z.infer<typeof assetColorSlotSchema>;

export const assetMetaBaseSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-_]{0,59}$/),
  name: z.string().min(1).max(80),
  description: z.string().max(320),
  tags: z.array(z.string().max(24)).max(8).default([]),
  revision: z.number().int().min(1).default(1),
  colorSlots: z.array(assetColorSlotSchema).max(16).optional(),
});

// ---- group3d: articulated assemblies (Pivot3D joints, surface variants) ---
export const group3dSurfaceVariantGroupSchema = z.object({
  variantGroupId: z.string().min(1).max(40),
  label: z.string().min(1).max(60),
  targetPartId: z.string().min(1).max(60),
  defaultVariant: z.string().min(1).max(40),
  variants: z.record(z.object({
    label: z.string().max(60).optional(),
    resolution: z.union([z.literal(256), z.literal(512), z.literal(1024)]).default(512),
    albedoSvg: z.string().max(32000).optional(),
    alphaSvg: z.string().max(32000).optional(),
    roughnessSvg: z.string().max(32000).optional(),
    bumpSvg: z.string().max(32000).optional(),
    emissiveSvg: z.string().max(32000).optional(),
  })),
});
export type Group3dSurfaceVariantGroup = z.infer<typeof group3dSurfaceVariantGroupSchema>;

export const group3dAccessoryToggleSchema = z.object({
  accessoryId: z.string().min(1).max(40),
  label: z.string().min(1).max(60),
  /** Hiding the root parts hides their entire parentPartId sub-tree. */
  rootPartIds: z.array(z.string().min(1).max(60)).min(1).max(16),
  defaultVisible: z.boolean().default(true),
});
export type Group3dAccessoryToggle = z.infer<typeof group3dAccessoryToggleSchema>;

export const group3dPivotControlSchema = z.object({
  partId: z.string().min(1).max(60),
  label: z.string().min(1).max(60),
  minRotDeg: z.tuple([z.number(), z.number(), z.number()]).optional(),
  maxRotDeg: z.tuple([z.number(), z.number(), z.number()]).optional(),
});
export type Group3dPivotControl = z.infer<typeof group3dPivotControlSchema>;

export const group3dPosePresetSchema = z.object({
  poseId: z.string().min(1).max(40),
  label: z.string().min(1).max(60),
  pivots: z.record(z.object({
    rotation: z.tuple([z.number(), z.number(), z.number()]).optional(),
    positionOffset: z.tuple([z.number(), z.number(), z.number()]).optional(),
    oscillate: z.record(z.unknown()).optional(),
  })),
});
export type Group3dPosePreset = z.infer<typeof group3dPosePresetSchema>;

/** v0.17 PR5 (Pack v1.2): named attachment socket on a group3d asset.
 *  Hydration materializes each socket as a `socket:<id>` Pivot3D part, so
 *  action `attachTo.socketId` resolves through the standard part lookup. */
export const attachSocketSchema = z.object({
  id: z.string().min(1).max(60),
  parentPartId: z.string().max(60).optional(),
  localPosM: z.tuple([z.number(), z.number(), z.number()]),
  localRotDeg: z.tuple([z.number().min(-360).max(360), z.number().min(-360).max(360), z.number().min(-360).max(360)]).optional(),
});
export type AttachSocket = z.infer<typeof attachSocketSchema>;

export const group3dAssetSchema = assetMetaBaseSchema.extend({
  kind: z.literal('group3d'),
  defaultMaterial3d: z.string().max(40).default('mattePaperCraft'),
  /** Forward-compatible world-meters scaling hook (v0.15.0). */
  worldScaleMeters: z.number().min(0.01).max(1000).optional(),
  /** Validated parts (geometrySegments >= 8 hard floor lives in the part schema). */
  parts3d: z.array(group3dPartSchema).min(1).max(256),
  surfaceVariants: z.array(group3dSurfaceVariantGroupSchema).max(8).default([]),
  accessoryToggles: z.array(group3dAccessoryToggleSchema).max(16).default([]),
  exposedPivots: z.array(group3dPivotControlSchema).max(16).default([]),
  posePresets: z.array(group3dPosePresetSchema).max(12).default([]),
  supportsExplode: z.boolean().default(false),
  /** Forward-compatible hook for distance-locked locomotion (v0.15.0). */
  walkJoints: z.object({
    legL: z.string().max(60),
    legR: z.string().max(60),
    armL: z.string().max(60).optional(),
    armR: z.string().max(60).optional(),
    head: z.string().max(60).optional(),
    accessoryBounce: z.string().max(60).optional(),
    strideLengthM: z.number().min(0.1).max(10).default(1.1),
  }).optional(),
  // v0.17 PR5 (Pack v1.2 director fields — additive; Lean View emits only
  // ids + gait, never keyframes/geometry; see packMarkdownIO).
  actionClips: z.array(actionClipSchema).max(24).optional(),
  gaitProfile: gaitKindSchema.optional(),
  attachSockets: z.array(attachSocketSchema).max(32).optional(),
  cutawayTargets: z.array(z.string().max(60)).max(64).optional(),
});
export type Group3dAsset = z.infer<typeof group3dAssetSchema>;

// ---- char3d: parametric procedural characters ------------------------------
export const char3dAssetSchema = assetMetaBaseSchema.extend({
  kind: z.literal('char3d'),
  rig: char3dRigSchema,
  face: rigFaceSchema.optional(),
  exposedExpressions: z.array(faceExpressionSchema).default(['neutral', 'focused', 'smirk', 'glow']),
});
export type Char3dAsset = z.infer<typeof char3dAssetSchema>;

// ---- vector: multi-part graphics with named animatable parts -------------
export const vectorAnimatablePartSchema = z.object({
  partId: z.string().min(1).max(40),
  label: z.string().min(1).max(60),
  animatableChannels: z.array(z.enum(['x', 'y', 'scale', 'rotationDeg', 'opacity', 'vectorTrimEnd', 'fill'])).default(['rotationDeg', 'opacity']),
});
export type VectorAnimatablePart = z.infer<typeof vectorAnimatablePartSchema>;

export const vectorAssetSchema = assetMetaBaseSchema.extend({
  kind: z.literal('vector'),
  viewBox: z.string().max(40).default('0 0 1000 1000'),
  aspectRatio: z.number().min(0.1).max(10).default(1),
  animatableParts: z.array(vectorAnimatablePartSchema).max(24).default([]),
  /** Full lossless vector layers (stripped in Lean view, kept in Full .pack.md). */
  layers: z.array(z.record(z.unknown())).min(1).max(64),
});
export type VectorAsset = z.infer<typeof vectorAssetSchema>;

// ---- rig2d: deformable 2D mesh skinning (Pack v1.1, v0.16.1 Phase 2) -------
// Payload mirrors meshRig2dSchema (motionDoc) — hydration parses the layer
// copy through meshRig2dSchema.superRefine for full param-ref validation.
// Full geometry (parts[].vectorLayers, warp controlPoints) ships only in the
// Full .pack.md; the Lean Director View strips it (packMarkdownIO).
export const rig2dAssetSchema = assetMetaBaseSchema.extend({
  kind: z.literal('rig2d'),
  viewBox: z.tuple([z.number().positive().max(100000), z.number().positive().max(100000)]).default([100, 100]),
  aspectRatio: z.number().min(0.05).max(20).default(1),
  params: z.array(rig2dParamDefSchema).min(1).max(64),
  warpDeformers: z.array(rig2dWarpDeformerSchema).max(16).optional(),
  rotationDeformers: z.array(rig2dRotationDeformerSchema).max(16).optional(),
  parts: z.array(rig2dPartSchema).min(1).max(64),
  physics2d: z.array(rig2dPhysicsChainSchema).max(8).optional(),
  posePresets: z.array(rig2dPosePresetSchema).max(32).optional(),
  expressionPresets: z.array(rig2dPosePresetSchema).max(32).optional(),
  faceRigDefaults: z.object({
    paramMap: z.object({
      mouthOpen: z.string().max(64).optional(),
      mouthForm: z.string().max(64).optional(),
      blinkL: z.string().max(64).optional(),
      blinkR: z.string().max(64).optional(),
    }).strict().optional(),
    blinkIntervalSec: z.number().min(1).max(10).default(2.6),
    blinkSeed: z.number().int().min(0).max(999999).optional(),
  }).strict().optional(),
  lighting2dDefaults: z.array(sceneLighting2dPassSchema).max(4).optional(),
});
export type Rig2dAsset = z.infer<typeof rig2dAssetSchema>;

// ---- prop3d: parametric scripts / group payloads / GLB props --------------
export const prop3dParamSchema = z.object({
  name: z.string().min(1).max(40),
  label: z.string().min(1).max(60),
  defaultValue: z.number(),
  min: z.number(),
  max: z.number(),
  step: z.number().positive().default(0.1),
});
export type Prop3dParam = z.infer<typeof prop3dParamSchema>;

export const prop3dAssetSchema = assetMetaBaseSchema.extend({
  kind: z.literal('prop3d'),
  sourceKind: z.enum(['parametricScript', 'group3d', 'customGlb']),
  parametricScript: z.string().max(16000).optional(),
  group3dPayload: z.record(z.unknown()).optional(),
  glbRelativePath: z.string().max(260).optional(),
  gltfHeroRig: gltfHeroRigSchema.optional(),
  exposedParams: z.array(prop3dParamSchema).max(16).default([]),
  /** Phase 2 PR 2 (v0.14.25): authored material preset for the Prop Studio swatch picker. */
  material3d: material3dPresetSchema.optional(),
});
export type Prop3dAsset = z.infer<typeof prop3dAssetSchema>;

// ---- component: 2D/2.5D UI cards & HUDs (legacy Skill components) ---------
export const componentAssetSchema = assetMetaBaseSchema.extend({
  kind: z.literal('component'),
  category: z.enum(['text', 'card', 'callout', 'hud', 'control', 'surface', '3d']),
  slots: z.array(z.string().max(40)).max(16).default([]),
  layers: z.array(z.record(z.unknown())).min(1).max(32),
});
export type ComponentAsset = z.infer<typeof componentAssetSchema>;

// ---- cutout: hosted SVG/PNG billboard sheets -------------------------------
export const cutoutAssetSchema = assetMetaBaseSchema.extend({
  kind: z.literal('cutout'),
  rig: cutoutRigSpecSchema,
  face: rigFaceSchema.optional(),
});
export type CutoutAsset = z.infer<typeof cutoutAssetSchema>;

// ---- environment: background preset + optional 3D set ----------------------
export const environmentAssetSchema = assetMetaBaseSchema.extend({
  kind: z.literal('environment'),
  background: z.record(z.unknown()).optional(),
  inkShortProfile: inkShortProfileSchema.optional(),
  backdropLayers: z.array(z.record(z.unknown())).max(24).optional(),
  /** Optional 3D courtyard/stage geometry (Group3D parts). */
  setGroup3dParts: z.array(group3dPartSchema).max(256).optional(),
});
export type EnvironmentAsset = z.infer<typeof environmentAssetSchema>;

export const assetKindSchema = z.enum(['group3d', 'char3d', 'vector', 'prop3d', 'component', 'cutout', 'environment', 'rig2d']);
export type AssetKind = z.infer<typeof assetKindSchema>;

export const assetDefinitionSchema = z.discriminatedUnion('kind', [
  group3dAssetSchema,
  char3dAssetSchema,
  vectorAssetSchema,
  prop3dAssetSchema,
  componentAssetSchema,
  cutoutAssetSchema,
  environmentAssetSchema,
  rig2dAssetSchema,
]);
export type AssetDefinition = z.infer<typeof assetDefinitionSchema>;

// ---------------------------------------------------------------------------
// Pack manifest (§3.3)
// ---------------------------------------------------------------------------

export const packManifestSchema = z.object({
  packVersion: z.literal('1.0').default('1.0'),
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,59}$/),
  name: z.string().min(1).max(80),
  description: z.string().max(320),
  revision: z.number().int().min(1).default(1),
  author: z.string().max(80).optional(),
  dimensionProfile: z.enum(['2d', '2d+3d', '3d']).default('2d+3d'),
  /** Skill payload (v2.0/v2.1/v3); validated against skillV3PayloadSchema when authored. */
  skill: z.record(z.unknown()).optional(),
  assets: z.array(assetDefinitionSchema).max(64).default([]),
  binaryAssets: z.array(z.object({
    relativePath: z.string().max(260),
    mimeType: z.string().max(80),
    sha256: z.string().max(64).optional(),
  })).max(32).optional(),
});
export type PackManifest = z.infer<typeof packManifestSchema>;

/** Canonical `assetRef` string for an asset inside a pack. */
export function packAssetRef(packId: string, asset: Pick<AssetDefinition, 'kind' | 'id'>): string {
  return `${packId}/${asset.kind}/${asset.id}`;
}

/** Parse `<packId>/<kind>/<assetId>`; null when malformed or kind unknown. */
export function parsePackAssetRef(ref: string): { packId: string; kind: AssetKind; assetId: string } | null {
  const m = /^([a-z0-9][a-z0-9-]*)\/(group3d|char3d|vector|prop3d|component|cutout|environment|rig2d)\/([a-z0-9][a-z0-9-_]*)$/.exec(ref.trim());
  if (!m) return null;
  return { packId: m[1], kind: m[2] as AssetKind, assetId: m[3] };
}
