import { z } from 'zod/v3';
import { isSafeVectorColor, vectorPathError, geometryPathError } from '../vector/pathValidation';
import { VECTOR_MACROS, expandVectorMacro } from '../vector/proceduralMacros';
import { estimateLayoutHeightPct, layoutItemsInBox, resolveLayoutPadding, type LayoutOptions } from './layoutContainers';
import type { TextBoxTypography } from './layerBoxModel';
import { expandComponentInstances } from './componentInstances';
import { layerAllowsWideBounds, LAYER_CONTENT_WIDTH_MAX, LAYER_WIDE_WIDTH_MAX, motionChannelValueIssue } from './layerBounds';

/* ==========================================================================
   1. Aspect Ratios, Resolutions & Frame Rates (Even-Pixel H.264 Matrix)
   ========================================================================== */
export const aspectRatioSchema = z.enum(['9:16', '4:5', '1:1', '5:4', '4:3', '16:9']);
export type AspectRatio = z.infer<typeof aspectRatioSchema>;

export const resolutionTierSchema = z.enum(['240p', '480p', '720p', '1080p', '1440p', '2160p']);
export type ResolutionTier = z.infer<typeof resolutionTierSchema>;

export const fpsSchema = z.union([z.literal(24), z.literal(30), z.literal(60)]);
export type FrameRate = z.infer<typeof fpsSchema>;

/** The tier names the shorter axis; long-axis dimensions are rounded to even pixels for H.264. */
export const PIXEL_MATRIX: Record<AspectRatio, Record<ResolutionTier, { width: number; height: number }>> = {
  '9:16': {
    '240p': { width: 240, height: 426 },
    '480p': { width: 480, height: 854 },
    '720p': { width: 720, height: 1280 },
    '1080p': { width: 1080, height: 1920 },
    '1440p': { width: 1440, height: 2560 },
    '2160p': { width: 2160, height: 3840 },
  },
  '4:5': {
    '240p': { width: 240, height: 300 },
    '480p': { width: 480, height: 600 },
    '720p': { width: 720, height: 900 },
    '1080p': { width: 1080, height: 1350 },
    '1440p': { width: 1440, height: 1800 },
    '2160p': { width: 2160, height: 2700 },
  },
  '1:1': {
    '240p': { width: 240, height: 240 },
    '480p': { width: 480, height: 480 },
    '720p': { width: 720, height: 720 },
    '1080p': { width: 1080, height: 1080 },
    '1440p': { width: 1440, height: 1440 },
    '2160p': { width: 2160, height: 2160 },
  },
  '5:4': {
    '240p': { width: 300, height: 240 },
    '480p': { width: 600, height: 480 },
    '720p': { width: 900, height: 720 },
    '1080p': { width: 1350, height: 1080 },
    '1440p': { width: 1800, height: 1440 },
    '2160p': { width: 2700, height: 2160 },
  },
  '4:3': {
    '240p': { width: 320, height: 240 },
    '480p': { width: 640, height: 480 },
    '720p': { width: 960, height: 720 },
    '1080p': { width: 1440, height: 1080 },
    '1440p': { width: 1920, height: 1440 },
    '2160p': { width: 2880, height: 2160 },
  },
  '16:9': {
    '240p': { width: 426, height: 240 },
    '480p': { width: 854, height: 480 },
    '720p': { width: 1280, height: 720 },
    '1080p': { width: 1920, height: 1080 },
    '1440p': { width: 2560, height: 1440 },
    '2160p': { width: 3840, height: 2160 },
  },
};

export function resolvePixelDimensions(aspect: AspectRatio, tier: ResolutionTier): { width: number; height: number } {
  return PIXEL_MATRIX[aspect][tier];
}

/** Width/height ratio used by spatial transforms that must remain isotropic in pixels. */
export function aspectRatioValue(aspect: AspectRatio): number {
  const { width, height } = resolvePixelDimensions(aspect, '1080p');
  return width / height;
}

/* ==========================================================================
   2. Render Spectrum, Grounds, Camera, Transitions, Typography & Sound
   ========================================================================== */
export const renderModeSchema = z.enum(['2dMinimal', '2.5dSpatial', '3dTactileClay', 'hybridCinema']);
export type RenderMode = z.infer<typeof renderModeSchema>;

export const backgroundFamilySchema = z.enum([
  'solid',
  'grid',
  'materialStock',
  'shader',
  'threeWorld',
  'morphIllustration',
  'photo',
]);
export type BackgroundFamily = z.infer<typeof backgroundFamilySchema>;

export const backgroundPresetSchema = z.enum([
  // Family 0: Flat solid ground (Phase 2b) — pure color, zero texture bleed
  'solidColor',
  // Family A: Architectural Grids
  'swissHairlineGrid',
  'crosshairLedger',
  'dotMatrixMargin',
  'isometricBlueprint',
  'perspectiveHorizonGrid',
  'gridPulseBeams',
  'concentricArcs',
  // Family B: Tactile Physical Material Stocks
  'warmPaperClassic',
  'corrugatedCardboard',
  'cottonRagWatercolor',
  'japaneseWashiBacklit',
  'risographPrint',
  'wovenBookcloth',
  'obsidianAnodized',
  'brushedTitanium',
  // Family C: Single-Pass Procedural / GLSL Shaders
  'silkFolds',
  'auroraCurtains',
  'softAuroraEdge',
  'topographicSeismic',
  'flutedGlassRefraction',
  'volumetricGodRays',
  'waterCaustics',
  'bayerOrderedDither',
  'halftoneScreen',
  'lineEngraving',
  // Family D: Spatial Projected 3D Worlds
  'dotTerrainWave',
  'dottedGlobe3D',
  'architecturalSunlitBlinds',
  'painterlyRidgelines',
  'kineticMonoliths3D',
  'orbitalRings3D',
  'voxelSteps',
  // Family E: Morphing Horizons & Custom Scrim Photos
  'morphStoryHorizon',
  'customPhoto',
  'aiGeneratedPhoto',
]);
export type BackgroundPreset = z.infer<typeof backgroundPresetSchema>;

/** Solid is a flat ground even when a legacy document retained another family's preset. */
export function isSolidBackground(background: { family?: BackgroundFamily; preset?: BackgroundPreset }): boolean {
  return background.family === 'solid' || background.preset === 'solidColor';
}

export function effectiveBackgroundPreset(background: { family: BackgroundFamily; preset: BackgroundPreset }): BackgroundPreset {
  return isSolidBackground(background) ? 'solidColor' : background.preset;
}

/** Keep explicit family/preset precedence; a color-only patch is shorthand for solid. */
export function normalizeSolidGroundInput(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const bg = value as Record<string, unknown>;
  const hasFamily = typeof bg.family === 'string';
  const hasPreset = typeof bg.preset === 'string';
  if (bg.family === 'solid' && !hasPreset) return { ...bg, preset: 'solidColor' };
  if (bg.preset === 'solidColor' && !hasFamily) return { ...bg, family: 'solid' };
  if (typeof bg.customBgColor === 'string' && !hasFamily && !hasPreset) return { ...bg, family: 'solid', preset: 'solidColor' };
  return value;
}

export const stageMoodSchema = z.enum([
  'warmPaper',
  'alabasterGrid',
  'obsidianInk',
  'editorialIvory',
  'mineralSlate',
  'brandWash',
  'studioCyclorama',
  'studioCycloramaWhite',
  'studioCycloramaDark',
  'midnightNavy',
  'emeraldNocturne',
  'espressoVelvet',
  'cyberViolet',
  'crimsonNoir',
]);
export type StageMood = z.infer<typeof stageMoodSchema>;

export function isDarkStageMood(mood: StageMood): boolean {
  return (
    mood === 'obsidianInk' ||
    mood === 'mineralSlate' ||
    mood === 'studioCycloramaDark' ||
    mood === 'midnightNavy' ||
    mood === 'emeraldNocturne' ||
    mood === 'espressoVelvet' ||
    mood === 'cyberViolet' ||
    mood === 'crimsonNoir'
  );
}

export const typographyArchetypeSchema = z.enum([
  'precisionGrotesk',
  'geometricModern',
  'editorialAuthority',
  'swissKinetic',
  'humanistCreator',
  'systemsMono',
]);
export type TypographyArchetype = z.infer<typeof typographyArchetypeSchema>;

export const cameraAnglePresetSchema = z.enum([
  'frontClean',
  'gentleDrift',
  'isometricLeft',
  'isometricRight',
  'heroTiltReveal',
  'dutchEditorial',
  'macroCursorZoom',
  'topDownTabletop',
  'orbitSweep',
]);
export type CameraAnglePreset = z.infer<typeof cameraAnglePresetSchema>;

export const transitionPresetSchema = z.enum([
  'blurCrossfade',
  'floodShapeMorph',
  'magicMoveMorph',
  'zPortalFlyThrough',
  'whipPanDirectional',
  'edgeOnOrbitSwap',
  'hingedDepthSwing',
  'verticalEditorialPush',
  'softScaleThrough',
  'splitColumnShutter',
  'baselineMaskWipe',
  'focusRackDissolve',
  'worldCameraContinuous',
]);
export type TransitionPreset = z.infer<typeof transitionPresetSchema>;

export const soundPackSchema = z.enum(['warmTactile', 'cleanGlass', 'editorialAnalog', 'silent']);
export type SoundPack = z.infer<typeof soundPackSchema>;

export const cardWidgetKindSchema = z.enum([
  'none',
  'TimelineKeyframes',
  'DualRailEasing',
  'StaggerBars',
  'JitterGrid',
  'OdometerStat',
  'CountdownTimer',
  'BeforeAfterWipe',
  'ProcessFlow',
  'LockSecurity',
  'ChatSequence',
  'FocusSpotlight',
  'ToggleChoice',
  'BarGrowth',
  'SparklineTrend',
  'CodeDiffWindow',
  'BentoRevealGrid',
  'LayeredStackFan',
  'DeviceFrameCard',
  'DonutRingChart',
  'CandlestickChart',
  'TabIndicator',
  'NotificationToast',
  'PromptSearchBar',
  'CodeCollabWindow',
  'BrowserFrame',
  'ComposerPromptCard',
]);
export type CardWidgetKind = z.infer<typeof cardWidgetKindSchema>;

/* ==========================================================================
   3. Freeform 2D / 2.5D Spatial Scene-Graph Layer Schema (StageLayer)
      100% Spatial Autonomy for BOTH Direct User Dragging & AI Co-Director
   ========================================================================== */
export const layerKindSchema = z.enum(['text', 'metric', 'widget', 'shape', 'vector', 'logo', 'media', 'model3d', 'rig_anchor', 'rig_joint', 'rig_part', 'icon', 'duplicator', 'cursor', 'connector', 'adjustment', 'rig2d']);
export type LayerKind = z.infer<typeof layerKindSchema>;

export const mediaKindSchema = z.enum(['placeholder', 'image', 'gif', 'video']);
export type MediaKind = z.infer<typeof mediaKindSchema>;

export const mediaShapeSchema = z.enum(['rect', 'rounded', 'circle', 'pill', 'squircle', 'hexagon', 'diamond', 'star', 'arch', 'customPath']);
export type MediaShape = z.infer<typeof mediaShapeSchema>;

export const mediaAspectRatioSchema = z.enum(['auto', '1:1', '16:9', '9:16', '4:3', '4:5']);
export type MediaAspectRatio = z.infer<typeof mediaAspectRatioSchema>;

export const mediaFitSchema = z.enum(['cover', 'contain', 'fill']);
export type MediaFit = z.infer<typeof mediaFitSchema>;

export const material3dPresetSchema = z.enum([
  'pixarSoftClay',
  'glossyVinylToy',
  'brushedMetal',
  'frostedGlass',
  'fresnelGlass',
  'mattePaperCraft',
  // World engine Phase H: backlit foliage (leaves, petals, flags). An approximation, not subsurface scattering.
  'foliageSSS',
  // World engine Phase C: toon look. toonInk adds outlines, anime adds outlines and rim light.
  'toonCel',
  'toonInk',
  'anime',
  // Milestone C Slice C2b: deterministic procedural PBR presets (engine3d/proceduralMaterials).
  // Albedo/roughness/bump are generated + cached per (preset, seed, size); brushedMetal
  // (above) is upgraded in place to use the same generator — existing values unchanged.
  'marble',
  'woodGrain',
  'concrete',
  'wovenFabric',
  'frostedCeramic',
  'anodizedNoise',
]);
export type Material3DPreset = z.infer<typeof material3dPresetSchema>;

export const primitive3dShapeSchema = z.enum([
  'roundedCube', 'sphere', 'cylinder', 'coin', 'torus', 'torusKnot', 'capsule', 'plane', 'phone',
]);
export type Primitive3DShape = z.infer<typeof primitive3dShapeSchema>;
// physicalSky (v0.14, spec §3.2/§3.2b): Rayleigh/Mie sky + studio rig — promised by the
// guide since Wave 2, so the validator must accept it at background, beat override and layer.
export const envPresetSchema = z.enum(['studioSoftbox', 'highContrastChrome', 'warmEditorial', 'darkNeon', 'luxuryStripStudio', 'physicalSky']);
export type EnvPreset = z.infer<typeof envPresetSchema>;

// v0.15.0 Phase 0 (§B) additive enums — every consumer defaults to the
// legacy behaviour when the field is absent, so v0.14.x films parse and
// render byte-identically.
export const coordinateSpaceSchema = z.enum(['stageNormalized', 'worldMeters']);
export type CoordinateSpace = z.infer<typeof coordinateSpaceSchema>;
export const groundSnapModeSchema = z.enum(['off', 'floorPlane', 'surfaceRaycast']);
export type GroundSnapMode = z.infer<typeof groundSnapModeSchema>;
export const splinePath3dOrientModeSchema = z.enum(['none', 'tangentY', 'tangentFull']);
export type SplinePath3dOrientMode = z.infer<typeof splinePath3dOrientModeSchema>;
export const colliderKindSchema = z.enum(['none', 'solid', 'floor']);
export type ColliderKind = z.infer<typeof colliderKindSchema>;
export const actorCollisionModeSchema = z.enum(['off', 'warn', 'stop', 'slide']);
export type ActorCollisionMode = z.infer<typeof actorCollisionModeSchema>;
export const toneMappingLookSchema = z.enum(['base', 'punchy']);
export type ToneMappingLook = z.infer<typeof toneMappingLookSchema>;

export const primitive3dFaceSchema = z.enum(['front', 'back', 'left', 'right', 'top', 'bottom']);
export const primitive3dIconSlugSchema = z.enum([
  'lucide:send', 'lucide:check', 'lucide:trending-up', 'lucide:sparkles', 'lucide:arrow-right',
  'brand:solana', 'brand:ethereum', 'brand:usdc',
]);
export const DEFAULT_PRIMITIVE_3D_COLOR = '#6C4CF1';

/**
 * v0.14.29: the `material3d` value `stageLayerSchema` stamps on EVERY layer
 * at parse time. Pack hydration treats this exact value as "unset" (the
 * Zod default, not an authored pin) so a pack's `defaultMaterial3d` /
 * `material3d` can actually win — see `applyPackMaterial` in hydrateAssetRef.
 */
export const DEFAULT_MATERIAL3D_PRESET = 'pixarSoftClay';
export const DEFAULT_VOXEL_PARTICLE_PALETTE = ['#84CC16', '#8B5CF6'] as const;
export const DEFAULT_FACE_DECAL_COLOR = '#FFFFFF';
/** Macro 3D Phase 3 (v0.13.7): UI defaults for PBR attenuation + machined surface patterns. */
export const DEFAULT_ATTENUATION_COLOR = '#FFFFFF';
export const DEFAULT_PATTERN_PRIMARY_COLOR = '#8A93A5';
export const DEFAULT_PATTERN_SECONDARY_COLOR = '#4B5261';
export const DEFAULT_FACE_DECAL_BACKGROUND_COLOR = '#241C3D';
export const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a six-digit hex color.');

export const primitive3dFaceDecalSchema = z.object({
  kind: z.enum(['text', 'icon', 'path']).default('text'),
  text: z.string().max(40).optional(),
  iconSlug: primitive3dIconSlugSchema.optional(),
  pathData: z.string().max(24000).refine((value) => !vectorPathError(value), 'Invalid SVG decal path.').optional(),
  color: hexColorSchema.default(DEFAULT_FACE_DECAL_COLOR),
  backgroundColor: hexColorSchema.optional(),
  scale: z.number().min(0.1).max(0.9).default(0.58),
}).superRefine((decal, ctx) => {
  if (decal.kind === 'text' && !decal.text?.trim()) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['text'], message: 'Text decals need non-empty text.' });
  if (decal.kind === 'icon' && !decal.iconSlug) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['iconSlug'], message: 'Icon decals need a registered iconSlug.' });
  if (decal.kind === 'path' && !decal.pathData) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['pathData'], message: 'Path decals need validated SVG path data.' });
});
export type Primitive3DFaceDecal = z.infer<typeof primitive3dFaceDecalSchema>;

export const lightingRigSchema = z.enum(['softboxCyclorama', 'macroKeyLight', 'neonEdge', 'flatCatalog']);
export type LightingRig = z.infer<typeof lightingRigSchema>;

/* Phase 8 — Rigged Characters & Objects: a rig is DATA (skeleton of joints,
   parts bound to joints, named poses, animation clips), authored once and
   incarnated as grouped 2D vector layers or a procedural Three.js hierarchy.
   "Mascot" therefore covers characters AND movable objects (desk lamp, robot
   arm). See "PHASE 8, 9, 10 PROPOSAL - RIGGED CHARACTERS, PROP CINEMA,
   RELIABLE BUILDS.md". */
export const rigJointSchema = z.object({
  id: z.string().min(1).max(60),
  parentId: z.string().min(1).max(60).optional(),
  restX: z.number().min(-100).max(100).default(0),
  restY: z.number().min(-100).max(100).default(0),
  restRotDeg: z.number().min(-360).max(360).default(0),
  restRot3dDeg: z.tuple([z.number().min(-360).max(360), z.number().min(-360).max(360), z.number().min(-360).max(360)]).optional(),
  minDeg: z.number().min(-360).max(360).optional(),
  maxDeg: z.number().min(-360).max(360).optional(),
});
export type RigJoint = z.infer<typeof rigJointSchema>;

export const rigPartSchema = z.object({
  id: z.string().min(1).max(60),
  jointId: z.string().min(1).max(60),
  shape2d: z.enum(['ellipse', 'circle', 'blob', 'roundedRectangle', 'capsule', 'path', 'heart', 'triangle', 'cloud']).default('ellipse'),
  pathData2d: z.string().max(1600).optional(),
  primitive3d: z.enum(['sphere', 'box', 'capsule', 'cylinder', 'cone', 'torus', 'lathe', 'tube', 'extrude', 'none']).default('sphere'),
  geometryPathData: z.string().max(16000).optional(),
  extrudeDepth: z.number().min(0.02).max(2).optional(),
  latheProfile: z.array(z.object({ r: z.number().min(0).max(2), y: z.number().min(-2).max(2) })).min(2).max(64).optional(),
  tubePoints: z.array(z.object({ x: z.number().min(-3).max(3), y: z.number().min(-3).max(3), z: z.number().min(-3).max(3) })).min(2).max(128).optional(),
  tubeRadius: z.number().min(0.005).max(0.5).optional(),
  colorSlot: z.enum(['body', 'belly', 'accent', 'ink', 'paper', 'metal']).default('body'),
  offsetX: z.number().min(-100).max(100).default(0),
  offsetY: z.number().min(-100).max(100).default(0),
  offsetZ: z.number().min(-100).max(100).default(0),
  sizePct: z.number().min(2).max(200).default(40),
  heightScale: z.number().min(0.1).max(4).default(1),
  restRotDeg: z.number().min(-360).max(360).default(0),
});
export type RigPart = z.infer<typeof rigPartSchema>;

export const rigPoseSchema = z.object({
  id: z.string().min(1).max(60),
  name: z.string().min(1).max(60),
  jointAngles: z.record(z.number().min(-360).max(360)).default({}),
  jointAngles3d: z.record(z.tuple([z.number().min(-360).max(360), z.number().min(-360).max(360), z.number().min(-360).max(360)])).optional(),
  jointScales3d: z.record(z.tuple([z.number().min(0.1).max(4), z.number().min(0.1).max(4), z.number().min(0.1).max(4)])).optional(),
});
export type RigPose = z.infer<typeof rigPoseSchema>;

export const rigClipTrackSchema = z.object({
  jointId: z.string().min(1).max(60),
  keys: z.array(z.object({
    timeSec: z.number().min(0).max(30),
    deg: z.number().min(-360).max(360),
    deg3d: z.tuple([z.number().min(-360).max(360), z.number().min(-360).max(360), z.number().min(-360).max(360)]).optional(),
    scale3d: z.tuple([z.number().min(0.1).max(4), z.number().min(0.1).max(4), z.number().min(0.1).max(4)]).optional(),
    easing: z.enum(['linear', 'easeIn', 'easeOut', 'easeInOut', 'springGentle', 'springBouncy', 'overshootSnap', 'elasticBounce', 'hold']).default('easeInOut'),
  })).min(1).max(64),
});
export const rigClipSchema = z.object({
  id: z.string().min(1).max(60),
  name: z.string().min(1).max(60),
  durationSec: z.number().min(0.2).max(30).default(2),
  loop: z.boolean().default(false),
  tracks: z.array(rigClipTrackSchema).max(32).default([]),
});
export type RigClip = z.infer<typeof rigClipSchema>;

export const rigIkChainSchema = z.object({
  id: z.string().min(1).max(40),
  rootJointId: z.string().min(1).max(40),
  midJointId: z.string().min(1).max(40),
  effectorJointId: z.string().min(1).max(40).optional(),
  targetX: z.number().min(-200).max(200),
  targetY: z.number().min(-200).max(200),
  bendSign: z.union([z.literal(1), z.literal(-1)]).default(1),
});

export const rigSpringBoneSchema = z.object({
  jointId: z.string().min(1).max(40),
  stiffness: z.number().min(0.05).max(1).default(0.45),
  damping: z.number().min(0.05).max(1).default(0.35),
  gravity: z.number().min(-1).max(1).default(0.2),
  ampDeg: z.number().min(1).max(45).default(14),
});

// ---- Ink-Story-Shorts (v0.14.16) · word-timed lip-sync & blink ----
// Additive + optional: every pre-existing MotionDoc parses byte-identically.
export const visemeShapeSchema = z.enum(['rest', 'closed', 'open', 'wide', 'round']);
export type VisemeShape = z.infer<typeof visemeShapeSchema>;

export const wordTimingEntrySchema = z.object({
  word: z.string().min(1).max(64),
  start: z.number().min(0),
  end: z.number().min(0),
});
export type WordTimingEntry = z.infer<typeof wordTimingEntrySchema>;

// v0.14.19 · Layer 2: face3d expression track (additive; absent = neutral drive).
export const faceExpressionSchema = z.enum(['neutral', 'smirk', 'focused', 'glow']);
export type FaceExpression = z.infer<typeof faceExpressionSchema>;

export const mouthTrackCueSchema = z.object({
  start: z.number().min(0),
  end: z.number().min(0),
  shape: visemeShapeSchema,
  // v0.14.19 · optional face3d expression/gaze cues riding the same window.
  expression: faceExpressionSchema.optional(),
  blink: z.boolean().optional(),
  lookX: z.number().min(-1).max(1).optional(),
  lookY: z.number().min(-1).max(1).optional(),
});
export type MouthTrackCue = z.infer<typeof mouthTrackCueSchema>;

export const rigFaceSchema = z.object({
  eyePartId: z.string().max(40).default('eyesPart'),
  mouthPartId: z.string().max(40).default('mouthPart'),
  blinkIntervalSec: z.number().min(1).max(10).default(2.6),
  audioLipSync: z.boolean().default(true),
  // v0.14.16 · Ink-Story-Shorts: deterministic word-timed mouth/blink tracks.
  // `amplitude` (default when absent) keeps the legacy audio-envelope drive.
  visemeMode: z.enum(['amplitude', 'wordTimed']).optional(),
  wordTimings: z.array(wordTimingEntrySchema).max(2000).optional(),
  mouthCues: z.array(mouthTrackCueSchema).max(4000).optional(),
  blinkSeed: z.number().int().min(0).max(999999).optional(),
  // v0.14.19 · Layer 2 face3d styling: painter style + authored paint + toggles.
  // Absent = the rig's legacy part-swap face path drives colour, untouched.
  style: z.enum(['animeSharp', 'ligneClaire']).optional(),
  skinColor: hexColorSchema.optional(),
  skinShadow: hexColorSchema.optional(),
  eyeColor: hexColorSchema.optional(),
  browColor: hexColorSchema.optional(),
  scleraColor: hexColorSchema.optional(),
  blush: z.boolean().optional(),
  freckles: z.boolean().optional(),
  hatching: z.boolean().optional(),
  defaultExpression: faceExpressionSchema.optional(),
});
export type RigFaceConfig = z.infer<typeof rigFaceSchema>;

export const rigSquashStretchSchema = z.object({
  enabled: z.boolean().default(false),
  intensity: z.number().min(0).max(0.8).default(0.16),
  freqHz: z.number().min(0.2).max(6).default(1.2),
});

export const rigDefinitionSchema = z.object({
  id: z.string().min(1).max(60),
  name: z.string().min(1).max(80),
  kind: z.enum(['character', 'object']).default('character'),
  joints: z.array(rigJointSchema).min(1).max(48),
  parts: z.array(rigPartSchema).min(1).max(64),
  poses: z.array(rigPoseSchema).max(32).default([]),
  clips: z.array(rigClipSchema).max(32).default([]),
  ikChains: z.array(rigIkChainSchema).max(8).default([]),
  springBones: z.array(rigSpringBoneSchema).max(12).default([]),
  faceRig: rigFaceSchema.optional(),
  squashStretch: rigSquashStretchSchema.optional(),
  body: z.string().max(16).default('#B7A6F5'),
  belly: z.string().max(16).default('#EFE9FF'),
  accent: z.string().max(16).default('#FF9FB2'),
  ink: z.string().max(16).default('#262040'),
  /** Stamp size (stage width %) when the author does not specify one. Tall
   * articulated rigs should be sized for the target aspect and export, rather
   * than relying on the small 0.5% layer minimum to remain legible. */
  defaultWidthPct: z.number().min(0.5).max(96).optional(),
});
export type RigDefinition = z.infer<typeof rigDefinitionSchema>;

// ---- Ink-Story-Shorts (v0.14.16) · 2D cut-out billboard rig (opt-in) ----
export const cutoutViewNameSchema = z.enum(['front', 'threeQuarter', 'profile']);
export type CutoutViewName = z.infer<typeof cutoutViewNameSchema>;

export const cutoutPartMapSchema = z.object({
  torso: z.string().max(512).optional(),
  head: z.string().max(512).optional(),
  eyesOpen: z.string().max(512).optional(),
  eyesBlink: z.string().max(512).optional(),
  mouthRest: z.string().max(512).optional(),
  mouthClosed: z.string().max(512).optional(),
  mouthOpen: z.string().max(512).optional(),
  mouthWide: z.string().max(512).optional(),
  mouthRound: z.string().max(512).optional(),
  armLeft: z.string().max(512).optional(),
  armRight: z.string().max(512).optional(),
  legLeft: z.string().max(512).optional(),
  legRight: z.string().max(512).optional(),
  overheadCard: z.string().max(512).optional(),
});
export type CutoutPartMap = z.infer<typeof cutoutPartMapSchema>;

// v0.14.19 · Layer 2 canonical rig bones (shared by the procedural char3d rig
// and GLB boneMap bindings) + distance-locked actor locomotion. Pure data:
// rigMath.ts turns (spec, t) into a deterministic pose.
export const canonicalBoneNameSchema = z.enum([
  'root', 'pelvis', 'spine', 'chest', 'neck', 'head', 'hat',
  'leftShoulder', 'leftUpperArm', 'leftElbow', 'leftForearm', 'leftWrist', 'leftHand',
  'rightShoulder', 'rightUpperArm', 'rightElbow', 'rightForearm', 'rightWrist', 'rightHand',
  'leftHip', 'leftThigh', 'leftKnee', 'leftShin', 'leftAnkle', 'leftFoot',
  'rightHip', 'rightThigh', 'rightKnee', 'rightShin', 'rightAnkle', 'rightFoot',
  'coatTailBack', 'coatTailL', 'coatTailR',
]);
export type CanonicalBoneName = z.infer<typeof canonicalBoneNameSchema>;

export const actorLocomotionSchema = z.object({
  startPos: z.tuple([z.number(), z.number(), z.number()]).default([0, 0, 0]),
  endPos: z.tuple([z.number(), z.number(), z.number()]).default([0, 0, 0]),
  speedMps: z.number().min(0).max(10).default(0.7),
  walkUntilSec: z.number().min(0).max(600).optional(),
  facing: z.tuple([z.number(), z.number(), z.number()]).default([1, 0, 0]),
  strideLengthRatio: z.number().min(0.2).max(1.2).default(0.58),
  pelvisBobAmp: z.number().min(0).max(0.08).default(0.034),
  headLagRad: z.number().min(-2).max(2).default(-0.55),
  coatBillowGain: z.number().min(0).max(3).default(1.0),
  idleBreathHz: z.number().min(0.1).max(2).default(0.25),
});
export type ActorLocomotion = z.infer<typeof actorLocomotionSchema>;

// v0.14.20 · Layer 2 parametric 3D character rig (char3d.ts). Pure JSON, zero
// external assets; face/lip-sync ride the existing `layer.faceRig`.
export const char3dRigSchema = z.object({
  seed: z.number().int().min(0).max(2_147_483_647).default(42),
  proportions: z.object({
    height: z.number().min(0.6).max(3.5).default(1.88),
    heads: z.number().min(2.5).max(9.5).default(7.5),
    shoulderWidth: z.number().min(0.15).max(1.2).default(0.44),
    chestDepth: z.number().min(0.1).max(0.8).default(0.23),
    waistWidth: z.number().min(0.15).max(1.2).default(0.29),
    hipWidth: z.number().min(0.15).max(1.2).default(0.30),
    torsoLen: z.number().min(0.2).max(1.5).default(0.56),
    legLen: z.number().min(0.2).max(1.8).default(0.96),
    armLen: z.number().min(0.2).max(1.5).default(0.72),
    headSize: z.number().min(0.12).max(0.7).default(0.23),
  }).default({}),
  hair: z.object({
    style: z.enum(['spikyAnime', 'brimmedCap', 'bob', 'shortCrop', 'bald']).default('spikyAnime'),
    colorHex: hexColorSchema.default('#151A26'),
    highlightHex: hexColorSchema.optional(),
    spikes: z.number().int().min(4).max(36).default(18),
    capColorHex: hexColorSchema.optional(),
    brimColorHex: hexColorSchema.optional(),
  }).default({}),
  outfit: z.object({
    style: z.enum(['trenchCoat', 'apronShirt', 'jacket', 'tunic']).default('trenchCoat'),
    coatColorHex: hexColorSchema.optional(),
    shirtColorHex: hexColorSchema.default('#F5E6D3'),
    apronColorHex: hexColorSchema.optional(),
    pantsColorHex: hexColorSchema.default('#1A1F2B'),
    bootColorHex: hexColorSchema.default('#0C0F14'),
    trimColorHex: hexColorSchema.optional(),
    highCollar: z.boolean().default(false),
    coatTails: z.boolean().default(false),
  }).default({}),
  accessories: z.array(z.object({
    kind: z.enum(['belt', 'scarf', 'badge', 'satchel', 'sheath', 'glasses', 'hat']),
    attachBone: canonicalBoneNameSchema.default('chest'),
    colorHex: hexColorSchema.default('#22D3EE'),
    scale: z.number().min(0.2).max(3).default(1),
    offset: z.tuple([z.number(), z.number(), z.number()]).default([0, 0, 0]),
  })).max(12).optional(),
  locomotion: actorLocomotionSchema.optional(),
});
export type Char3dRigSpec = z.infer<typeof char3dRigSchema>;

// v0.14.21 · Layer 2 GLB hero binding: map a CustomGlb armature's named bones
// onto the canonical rigMath motion, optionally restyle materials as styled
// toon and mount a face3d shell. Gated on `kind === 'model3d'` with
// `assembly3d === 'CustomGlb'` in both hosts (no second GLB loader).
export const gltfHeroRigSchema = z.object({
  facingOffsetRad: z.number().min(-Math.PI).max(Math.PI).default(0),
  boneMap: z.record(canonicalBoneNameSchema, z.string().min(1).max(120)).default({}),
  overrideMaterialWithToon: z.boolean().default(true),
  attachFace3d: z.boolean().default(false),
  faceAnchorOffset: z.tuple([z.number(), z.number(), z.number()]).optional(),
  locomotion: actorLocomotionSchema.optional(),
});
export type GltfHeroRigSpec = z.infer<typeof gltfHeroRigSchema>;

export const cutoutRigSpecSchema = z.object({
  manifestUrl: z.string().max(512).optional(),
  height: z.number().min(0.2).max(10).default(1.75),
  facing: z.tuple([z.number(), z.number(), z.number()]).default([1, 0, 0]),
  walkRange: z.object({
    startPos: z.tuple([z.number(), z.number(), z.number()]),
    endPos: z.tuple([z.number(), z.number(), z.number()]),
    speedMps: z.number().min(0).max(10).default(0.75),
  }).optional(),
  overheadSwapDeg: z.number().min(30).max(85).default(52),
  tiltStartDeg: z.number().min(10).max(70).default(28),
  shadowColorHex: z.string().max(16).default('#263A7A'),
  rimTintHex: z.string().max(16).default('#F5D0B5'),
  svgRasterSizePx: z.number().int().min(128).max(1024).default(512),
  views: z.record(cutoutViewNameSchema, cutoutPartMapSchema.optional()).optional(),
  proceduralFallback: z.boolean().default(true),
});
export type CutoutRigSpec = z.infer<typeof cutoutRigSpecSchema>;

/** Per-layer rig instance: which rig, which dimension, pose/clip, joint overrides. */
export const rigInstanceSchema = z.object({
  rigId: z.string().min(1).max(60),
  dimension: z.enum(['2d', '3d']).default('2d'),
  poseId: z.string().max(60).optional(),
  clipId: z.string().max(60).optional(),
  jointAngles: z.record(z.number().min(-360).max(360)).default({}),
  squashStretch: rigSquashStretchSchema.optional(),
  jointAngles3d: z.record(z.object({
    x: z.number().min(-360).max(360).default(0),
    y: z.number().min(-360).max(360).default(0),
    z: z.number().min(-360).max(360).default(0),
  })).optional(),
  ikTargets: z.array(z.object({
    rootJointId: z.string().min(1).max(60),
    midJointId: z.string().min(1).max(60),
    endJointId: z.string().min(1).max(60),
    targetX: z.number().min(-100).max(100),
    targetY: z.number().min(-100).max(100),
    poleDir: z.union([z.literal(1), z.literal(-1)]).default(1).optional(),
  })).max(8).optional(),
});
export type RigInstance = z.infer<typeof rigInstanceSchema>;

export const layerEntranceSchema = z.enum([
  'wordBlurRise',
  'wordFocusDim',
  'editorialMaskSlide',
  'scaleSnapLock',
  'focusPull',
  'typewriter',
  'typewriterCursor',
  'wordStagger',
  'letterWave',
  'scrambleDecode',
  'highlightSweep',
  'slideLeft',
  'slideRight',
  'slideUp',
  'slideDown',
  'dropBounce',
  'popSpring',
  'elasticPop',
  'marqueeScroll',
  'none',
]);
export type LayerEntrance = z.infer<typeof layerEntranceSchema>;

export const layerEasingSchema = z.enum([
  'auto',
  'expoOut',
  'expoInOut',
  'quintOut',
  'quintInOut',
  'linear',
  'easeIn',
  'easeOut',
  'easeInOut',
  'springGentle',
  'springBouncy',
  'overshootSnap',
  'elasticBounce',
  'step',
  'stepEnd',
]);
export type LayerEasing = z.infer<typeof layerEasingSchema>;

export const layerExitSchema = z.enum([
  'none',
  'fadeOut',
  'slideUpOut',
  'slideDownOut',
  'scaleShrinkOut',
  'blurDissolveOut',
  'zoomPopOut',
]);
export type LayerExit = z.infer<typeof layerExitSchema>;

/* Milestone B (Phase 5 item 6): unified kinetic-type range animator. Optional on
   text layers; absent = legacy entrance behavior unchanged. `preset` selects a
   curated parameter set; any explicit field overrides the preset. `unit`
   accepts the canonical 'character' | 'word' | 'line' values (legacy aliases
   'chars' / 'words' / 'lines' normalize to the same units in the evaluator). */
export const textRangeUnitSchema = z.enum(['character', 'word', 'line']);
export type TextRangeUnit = z.infer<typeof textRangeUnitSchema>;

export const textRangeOriginSchema = z.enum(['leading', 'center', 'edges', 'randomSeeded']);
export type TextRangeOrigin = z.infer<typeof textRangeOriginSchema>;

export const textRangeShapeSchema = z.enum(['rampUp', 'triangle', 'smooth']);
export type TextRangeShape = z.infer<typeof textRangeShapeSchema>;

export const textRangePresetSchema = z.enum(['baselineMaskRise', 'trackingPull', 'wordStagger', 'charWave']);
export type TextRangePreset = z.infer<typeof textRangePresetSchema>;

export const textRangeAnimatorSchema = z.object({
  startPct: z.number().min(0).max(1).optional(),
  endPct: z.number().min(0).max(1).optional(),
  offsetPct: z.number().min(-1).max(1).optional(),
  unit: textRangeUnitSchema.optional(),
  origin: textRangeOriginSchema.optional(),
  shape: textRangeShapeSchema.optional(),
  letterSpacingEm: z.number().min(-0.2).max(0.5).optional(),
  seed: z.number().int().min(0).max(999999).optional(),
  preset: textRangePresetSchema.optional(),
});
export type TextRangeAnimator = z.infer<typeof textRangeAnimatorSchema>;

export const beatStaggerModeSchema = z.enum([
  'manual',
  'simultaneous',
  'staggerCascade',
  'sequentialHold',
]);
export type BeatStaggerMode = z.infer<typeof beatStaggerModeSchema>;

export const beatBackgroundOverrideSchema = z.preprocess(normalizeSolidGroundInput, z.object({
  enabled: z.boolean().default(false),
  stageMood: stageMoodSchema.default('obsidianInk'),
  family: backgroundFamilySchema.default('shader'),
  preset: backgroundPresetSchema.default('volumetricGodRays'),
  customBgColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  envPreset: envPresetSchema.optional(),
  envIntensity: z.number().min(0).max(2).optional(),
  envBounceColor: hexColorSchema.optional(),
  envBounceIntensity: z.number().min(0).max(2).optional(),
}));
export type BeatBackgroundOverride = z.infer<typeof beatBackgroundOverrideSchema>;

export const layerLoopMotionSchema = z.enum([
  'none',
  'floatIdle',
  'pulseBreath',
  'pendulumSway',
  'marqueeLeft',
  'marqueeRight',
]);
export type LayerLoopMotion = z.infer<typeof layerLoopMotionSchema>;

export const musicBedSchema = z.enum([
  'none',
  'warmPulse',
  'minimalPluck',
  'editorialDrone',
  'lofiChord',
  'pianoChord',
  'analogGroove',
  'acousticMarimba',
  'electricChill',
]);
export type MusicBedPreset = z.infer<typeof musicBedSchema>;

export const textRoleSchema = z.enum(['hero', 'title', 'subtitle', 'caption', 'monoLabel']);
export type TextRole = z.infer<typeof textRoleSchema>;

export const shapeKindSchema = z.enum([
  'pillLine',
  'circleOrb',
  'frameBox',
  'arrowRight',
  'crosshair',
  'highlightBlock',
  'particleBurst',
]);
export type ShapeKind = z.infer<typeof shapeKindSchema>;

export const vectorPrimitiveSchema = z.enum([
  'path', 'line', 'rectangle', 'roundedRectangle', 'circle', 'ellipse', 'triangle',
  'polygon', 'star', 'arc', 'ring', 'spiral', 'wave', 'blob', 'heart', 'speechBubble',
  'pie', 'capsule', 'diamond', 'trapezoid', 'parallelogram', 'chevron', 'cross', 'cloud', 'superellipse', 'arrow',
]);
export type VectorPrimitive = z.infer<typeof vectorPrimitiveSchema>;

const vectorColorSchema = z.string().refine(isSafeVectorColor, 'Use a CSS color, not an external paint URL.');
/** Alien-3D Phase 1: allow-listed material graph. Only these named nodes exist; any other key is rejected. Pulses lock to the musical grid (audio.bpm). */
export const materialGraphSchema = z.object({
  emissive: z.object({
    color: hexColorSchema,
    peak: z.number().min(0).max(2),
    rate: z.enum(['half', 'beat', 'bar']).default('beat'),
  }).strict().optional(),
  roughness: z.object({
    base: z.number().min(0).max(1),
    depth: z.number().min(0).max(0.5).default(0.2),
    rate: z.enum(['half', 'beat', 'bar']).default('beat'),
  }).strict().optional(),
}).strict();
export type MaterialGraphSpec = z.infer<typeof materialGraphSchema>;
export type MaterialGraphRate = 'half' | 'beat' | 'bar';

const vectorPathDataSchema = z.string().max(24000).refine((value) => !vectorPathError(value), 'Invalid or over-budget SVG path.');
const geometryPathDataSchema = z.string().max(24000).refine((value) => !geometryPathError(value), 'Invalid or unsafe geometry SVG path.');
export const vectorGradientStopSchema = z.object({
  offset: z.number().min(0).max(1),
  color: vectorColorSchema,
  opacity: z.number().min(0).max(1).default(1),
  /* Phase B (R3.5): per-stop animation. `offsetTo` sweeps the stop across the
     gradient and `opacityTo` fades it, both eased over the beat. Absent means
     the stop is static, so every existing gradient decodes unchanged. */
  offsetTo: z.number().min(0).max(1).optional(),
  opacityTo: z.number().min(0).max(1).optional(),
});

/* v0.16.0 (Living 2.5D Phase 1): variable-width tapered stroke profile.
   Absent (or kind 'uniform') = legacy constant-width stroke. `t` is
   normalized arc length; widths are multipliers on vectorStrokeWidth. */
export const vectorStrokePressureStopSchema = z.object({
  t: z.number().min(0).max(1),
  widthRatio: z.number().min(0).max(4),
}).strict();
export type VectorStrokePressureStop = z.infer<typeof vectorStrokePressureStopSchema>;

export const vectorStrokeProfileSchema = z.object({
  kind: z.enum(['uniform', 'taperBoth', 'taperStart', 'taperEnd', 'calligraphic', 'pressureCurve']).default('uniform'),
  minWidthRatio: z.number().min(0).max(1).default(0.08),
  maxWidthRatio: z.number().min(0.1).max(4).default(1.0),
  taperPower: z.number().min(0.3).max(4).default(1.2),
  nibAngleDeg: z.number().min(-180).max(180).default(35),
  pressureStops: z.array(vectorStrokePressureStopSchema).min(2).max(24).optional(),
  samplesPerSegment: z.number().int().min(4).max(32).default(12),
  miterLimitRatio: z.number().min(1).max(6).default(2.5),
  trimRemapPressure: z.boolean().default(true),
}).strict();
export type VectorStrokeProfile = z.infer<typeof vectorStrokeProfileSchema>;

/* v0.16.0: deterministic procedural brush grain over vector fills/strokes.
   'cleanInk' (or absent) = no pass, byte-identical legacy rendering. */
export const vectorBrushSchema = z.object({
  kind: z.enum(['cleanInk', 'dryCharcoal', 'softAirbrush', 'risographEdge']).default('cleanInk'),
  grainAmount: z.number().min(0).max(1).default(0.35),
  grainScale: z.number().min(0.5).max(8).default(2.0),
  edgeFeatherPx: z.number().min(0).max(12).default(0),
  grainSeed: z.number().int().min(0).max(999999).default(1),
  boilFps: z.number().min(0).max(24).default(0),
}).strict();
export type VectorBrush = z.infer<typeof vectorBrushSchema>;

/* v0.16.0: multi-point Coons mesh gradient paint. Node u/v are normalized
   layer-bbox coordinates (slight bleed allowed). nodes.length MUST equal
   cols*rows (enforced on the paint refine below). */
export const meshGradientNodeSchema = z.object({
  u: z.number().min(-0.25).max(1.25),
  v: z.number().min(-0.25).max(1.25),
  color: vectorColorSchema,
  opacity: z.number().min(0).max(1).default(1),
}).strict();
export type MeshGradientNode = z.infer<typeof meshGradientNodeSchema>;

export const meshGradientSpecSchema = z.object({
  cols: z.number().int().min(2).max(6),
  rows: z.number().int().min(2).max(6),
  nodes: z.array(meshGradientNodeSchema).min(4).max(36),
  colorSpace: z.enum(['oklab', 'srgb']).default('oklab'),
  interpolation: z.enum(['bicubic', 'bilinear']).default('bicubic'),
}).strict();
export type MeshGradientSpec = z.infer<typeof meshGradientSpecSchema>;

export const vectorPaintObjectSchema = z.object({
  kind: z.enum(['none', 'solid', 'linearGradient', 'radialGradient', 'conicGradient', 'meshGradient']).default('solid'),
  color: vectorColorSchema.default('#FFFFFF'),
  secondaryColor: vectorColorSchema.default('#7BC5D8'),
  angleDeg: z.number().min(-360).max(360).default(0),
  opacity: z.number().min(0).max(1).default(1),
  stops: z.array(vectorGradientStopSchema).max(16).optional(),
  startX: z.number().min(-4).max(4).optional(),
  startY: z.number().min(-4).max(4).optional(),
  endX: z.number().min(-4).max(4).optional(),
  endY: z.number().min(-4).max(4).optional(),
  /* Milestone B (Phase 5 item 10): perceptual interpolation. `undefined`
     behaves exactly like `srgb` (legacy); `oklab` interpolates stops in
     OKLab and materializes sRGB stops for SVG/Canvas. */
  colorSpace: z.enum(['srgb', 'oklab']).optional(),
  /* Phase 6 (C1b): variable-width stroke profile. Absent behaves exactly
     like `none` (legacy constant-width stroke); `taperBoth`/`taperEnd`
     narrow the ends, `calligraphy` varies width with tangent angle. Only
     read from stroke paints (fill ignores it); `conicGradient` reuses
     `angleDeg` as the conic start angle. */
  strokeTaper: z.enum(['none', 'taperBoth', 'taperEnd', 'calligraphy']).optional(),
  /* v0.16.0: Coons mesh-gradient control grid. Required (with the exact
     cols*rows node count) iff kind === 'meshGradient'; ignored otherwise. */
  meshGradient: meshGradientSpecSchema.optional(),
});
/* v0.16.0: meshGradient paints must carry a complete cols*rows node grid.
   The object schema above stays effects-free so `.partial()` patch schemas
   (vectorCommands) keep working; full documents parse through this refine. */
export const vectorPaintSchema = vectorPaintObjectSchema.superRefine((paint, ctx) => {
  if (paint.kind !== 'meshGradient') return;
  if (!paint.meshGradient) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['meshGradient'], message: 'meshGradient paint requires a meshGradient spec.' });
  } else if (paint.meshGradient.nodes.length !== paint.meshGradient.cols * paint.meshGradient.rows) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['meshGradient', 'nodes'], message: `meshGradient.nodes.length (${paint.meshGradient.nodes.length}) must equal cols * rows (${paint.meshGradient.cols} * ${paint.meshGradient.rows}).` });
  }
});
export type VectorPaint = z.infer<typeof vectorPaintSchema>;

/* Milestone B (Phase 5 item 10): non-destructive ordered vector modifiers.
   Evaluated at frame time from the untouched base path (`vectorPrimitive` /
   `vectorPathData`); modifiers never mutate authored geometry. */
export const vectorModifierSchema = z.object({
  id: z.string().min(1).max(120),
  kind: z.enum(['liveBoolean', 'mirror', 'roundCorners', 'offsetPath', 'sketchBoil', 'liveBlend', 'copyToPoints', 'envelopeWarp']),
  enabled: z.boolean().default(true),
  /* liveBoolean: CSG op + operand path (operand transform hashed for cache). */
  operation: z.enum(['union', 'subtract', 'intersect', 'exclude']).default('union'),
  operandPathData: vectorPathDataSchema.optional(),
  operandX: z.number().min(-100).max(200).default(50),
  operandY: z.number().min(-100).max(200).default(50),
  operandScale: z.number().min(0.05).max(8).default(1),
  /* mirror: axis flip about the viewBox centre (`radial` doubles with a 180° turn). */
  axis: z.enum(['x', 'y', 'radial']).default('x'),
  /* roundCorners / offsetPath distances in viewBox units. */
  radius: z.number().min(0).max(50).default(4),
  distance: z.number().min(-100).max(100).default(3),
  /* sketchBoil: deterministic stepped displacement (anidoodle-style). */
  boilFps: z.number().min(1).max(24).default(8),
  amount: z.number().min(0).max(20).default(1.2),
  seed: z.number().int().min(0).max(999999).default(1),
  /* liveBlend (Phase 6 C1a): smooth spline-ribbon interpolation between the
     base path and a target path — `steps` ghost paths with an OKLab fill ramp
     from the layer fill to `targetFill`. Over-budget step counts clamp down to
     the 24k-char/2048-node pathValidation caps (see liveBlendGhosts). */
  targetPathData: vectorPathDataSchema.optional(),
  targetFill: z.union([vectorColorSchema, vectorPaintSchema]).optional(),
  steps: z.number().int().min(4).max(80).default(12),
  /* copyToPoints (Phase 6 C1a): scatter a stamp shape along the base curve
     (tangent-aligned) or a viewBox grid. Deterministic seeded jitter only —
     never Math.random. Over-budget counts clamp to the pathValidation caps. */
  stamp: z.enum(['tick', 'arrow', 'dot', 'diamond']).default('tick'),
  copyMode: z.enum(['curve', 'grid']).default('curve'),
  count: z.number().int().min(2).max(256).default(12),
  spacing: z.number().min(0.25).max(4).default(1),
  jitter: z.number().min(0).max(1).default(0.2),
  /* envelopeWarp (Phase 6 C1b): warp resampled path points through a
     deterministic envelope — `arc` (single bow), `flag` (growing ripple),
     `wave` (even ripple), `perspectiveQuad` (top-narrow trapezoid).
     `warpAmplitude` 0..1 scales the deflection; `warpPeriods` counts
     ripples for flag/wave. Non-destructive, hash-cached like the rest. */
  warpMode: z.enum(['arc', 'flag', 'wave', 'perspectiveQuad']).default('arc'),
  warpAmplitude: z.number().min(0).max(1).default(0.3),
  warpPeriods: z.number().int().min(1).max(8).default(2),
});
export type VectorModifier = z.infer<typeof vectorModifierSchema>;

export const widgetDataSchema = z.object({
  primaryText: z.string().max(180).optional(),
  secondaryText: z.string().max(180).optional(),
  items: z.array(z.string().max(160)).max(12).optional(),
  values: z.array(z.number()).max(64).optional(),
  itemColors: z.array(z.string().max(40)).max(12).optional(),
  revealStartSec: z.number().min(0).max(30).optional(),
  revealDurationSec: z.number().min(0.1).max(15).optional(),
  itemStaggerSec: z.number().min(0).max(2).optional(),
  // Milestone B (Phase 5 item 4): live-asset reference for BrowserFrame /
  // DeviceFrameCard. `frameAssetLayerId` names a sibling media/logo layer in
  // the same beat (single source of truth, stays listed in Slots); direct
  // `frameMediaUrl` is user-upload bytes only (agents must never invent URLs).
  frameAssetLayerId: z.string().min(1).max(120).optional(),
  frameMediaUrl: z.string().max(12000000).optional(),
  frameMediaKind: mediaKindSchema.optional(),
  frameMediaFit: mediaFitSchema.optional(),
});
export type WidgetData = z.infer<typeof widgetDataSchema>;

/* Milestone B (Phase 5 item 4): deterministic cursor choreography waypoints.
   [tSec, xPct, yPct] with optional click ripple, floating label, keystroke
   HUD hint (`keys`, e.g. "Enter") and per-waypoint camera zoom override. */
export const cursorWaypointSchema = z.object({
  tSec: z.number().min(0).max(30),
  xPct: z.number().min(-30).max(130),
  yPct: z.number().min(-30).max(130),
  click: z.boolean().default(false),
  label: z.string().max(40).optional(),
  keys: z.string().max(24).optional(),
  zoom: z.boolean().optional(),
});
export type CursorWaypoint = z.infer<typeof cursorWaypointSchema>;

export const cursorChoreographySchema = z.object({
  waypoints: z.array(cursorWaypointSchema).min(1).max(32),
  style: z.enum(['arrow', 'dot', 'hand']).default('arrow'),
  autoZoom: z.boolean().default(false),
  labelVisible: z.boolean().default(true),
  // Phase B: optional cursor-label pill colors. Absent = brand-accent fill with
  // WCAG-checked ink (pickReadableInk). Six-digit hex only.
  labelBgColor: hexColorSchema.optional(),
  labelTextColor: hexColorSchema.optional(),
});
export type CursorChoreography = z.infer<typeof cursorChoreographySchema>;

export const layerSoundCueSchema = z.enum([
  'auto',
  'none',
  'tactileTap',
  'glassSelect',
  'mechanicalClick',
  'counterTicks',
  'softWhoosh',
  'riserUp',
  'dropDown',
  'successChime',
  'warningPulse',
  'notifyBell',
]);
export type LayerSoundCue = z.infer<typeof layerSoundCueSchema>;

/* Phase 5 — Motion Systems: explicit, independently timed property keyframes (not entrance presets). */
export const motionChannelSchema = z.enum(['x', 'y', 'scale', 'rotationDeg', 'opacity', 'widthPct', 'blurPx', 'vectorTrimStart', 'vectorTrimEnd', 'vectorRepeaterCopies', 'vectorStrokeWidth', 'morphProgress', 'rot3dX', 'rot3dY', 'rot3dZ', 'zDepth', 'perspectivePx', 'formationProgress', 'letterSpacingEm', 'scrollX', 'scrollY', 'heightPct', 'cornerRadiusPx', 'explodeProgress', 'glbClipProgress']);
export type MotionChannel = z.infer<typeof motionChannelSchema>;

export const motionEasingSchema = z.enum(['linear', 'easeIn', 'easeOut', 'easeInOut', 'springGentle', 'springBouncy', 'overshootSnap', 'elasticBounce', 'hold', 'expoOut', 'expoInOut', 'quintOut', 'quintInOut', 'step', 'stepEnd']);
export type MotionEasing = z.infer<typeof motionEasingSchema>;

export const springSpecSchema = z.object({
  stiffness: z.number().min(1).max(2000).default(220),
  damping: z.number().min(0).max(200).default(21),
  mass: z.number().min(0.05).max(50).default(1),
  initialVelocity: z.number().min(-50).max(50).optional(),
});
export type SpringSpec = z.infer<typeof springSpecSchema>;

export const easingBezierSchema = z.tuple([z.number().min(0).max(1), z.number().min(-2).max(3), z.number().min(0).max(1), z.number().min(-2).max(3)]);
export type EasingBezier = z.infer<typeof easingBezierSchema>;

export const motionKeyframeSchema = z.object({
  id: z.string().min(1).max(120),
  timeSec: z.number().min(0).max(30),
  channel: motionChannelSchema,
  value: z.number().min(-10000).max(1000000),
  easing: motionEasingSchema.default('easeInOut'),
  bezier: easingBezierSchema.optional(),
  spring: springSpecSchema.optional(),
}).superRefine((key, ctx) => {
  const issue = motionChannelValueIssue(key.channel, key.value);
  if (issue) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['value'], message: issue });
});
export type MotionKeyframe = z.infer<typeof motionKeyframeSchema>;

export const motionModifierSchema = z.object({
  id: z.string().min(1).max(120),
  kind: z.enum(['oscillate', 'pulse', 'spin', 'drift', 'bounce']),
  channel: z.enum(['x', 'y', 'scale', 'rotationDeg', 'opacity']),
  amplitude: z.number().min(-1000).max(1000).default(0),
  frequencyHz: z.number().min(0.01).max(8).default(0.5),
  phaseDeg: z.number().min(-360).max(360).default(0),
  seed: z.number().int().min(0).max(999999).default(1),
});
export type MotionModifier = z.infer<typeof motionModifierSchema>;

/* ==========================================================================
   Next-gen layer primitives (blueprint Pillars 1, 4, 6, 7, 8, 9):
   - layer effects (shadow / blur / backdrop blur / blend mode)
   - sub-beat states (timed fill/text/scale/opacity morphs)
   - icon, duplicator, cursor and connector kinds (bounded, deterministic)
   ========================================================================== */
export const layerBlendModeSchema = z.enum(['normal', 'multiply', 'screen', 'overlay', 'add']);
export type LayerBlendMode = z.infer<typeof layerBlendModeSchema>;

export const layerShadowPresetSchema = z.enum(['none', 'softCard', 'elevated', 'glowAccent']);
export const layerShadowSchema = z.union([
  layerShadowPresetSchema,
  z.object({
    x: z.number().min(-60).max(60).default(0),
    y: z.number().min(-60).max(60).default(8),
    blur: z.number().min(0).max(120).default(24),
    color: z.union([hexColorSchema, z.literal('accent')]).default('#000000'),
    opacity: z.number().min(0).max(1).default(0.25),
  }),
]);
export type LayerShadow = z.infer<typeof layerShadowSchema>;

/* Phase 6 (C2a): track mattes + adjustment layers (EffectCraft).
   - `trackMatte` gates a layer's visibility through a same-beat source layer's
     alpha/luma. Invalid source ids are ignored at render (plus a lint warn).
   - `kind: 'adjustment'` layers paint nothing; their `adjustment` params grade
     the composite of layers below them in z (full-frame snapshot). */
export const trackMatteModeSchema = z.enum(['alpha', 'alphaInverted', 'luma', 'lumaInverted']);
export type TrackMatteMode = z.infer<typeof trackMatteModeSchema>;

export const trackMatteSchema = z.object({
  sourceLayerId: z.string().min(1).max(120),
  mode: trackMatteModeSchema.default('alpha'),
});
export type TrackMatte = z.infer<typeof trackMatteSchema>;

export const adjustmentParamsSchema = z.object({
  blurPx: z.number().min(0).max(20).default(0),
  glow: z.number().min(0).max(1).default(0),
  brightness: z.number().min(0).max(3).default(1),
  contrast: z.number().min(0).max(3).default(1),
  saturation: z.number().min(0).max(3).default(1),
});
export type AdjustmentParams = z.infer<typeof adjustmentParamsSchema>;

/**
 * One sub-beat state. Numeric fields interpolate from the previous state over
 * `durationSec` with `easing`; `text` and `customColor` swap discretely when the
 * state starts (colour interpolates only between two six-digit hex values).
 * `scaleMul` multiplies the evaluated scale; `rotateDeg` adds to rotation;
 * `opacity` is absolute.
 */
export const layerStateSchema = z.object({
  atSec: z.number().min(0).max(30),
  durationSec: z.number().min(0).max(4).default(0.4),
  easing: layerEasingSchema.default('easeOut'),
  bezier: easingBezierSchema.optional(),
  spring: springSpecSchema.optional(),
  text: z.string().max(360).optional(),
  customColor: hexColorSchema.optional(),
  scaleMul: z.number().min(0.25).max(3.5).optional(),
  opacity: z.number().min(0).max(1).optional(),
  rotateDeg: z.number().min(-180).max(180).optional(),
  // Phase A (A1): font axes are keyframeable through the same sub-beat state machine
  // as scale/opacity/rotation, so weight can punch on a stressed syllable.
  fontAxisWeight: z.number().min(100).max(900).optional(),
  fontAxisWidth: z.number().min(50).max(200).optional(),
  fontAxisSlant: z.number().min(-15).max(15).optional(),
});
export type LayerState = z.infer<typeof layerStateSchema>;

export const duplicatorItemSchema = z.object({
  label: z.string().max(24).default(''),
  icon: z.string().max(60).optional(),
  imageUrl: z.string().max(4000).optional(),
  bg: hexColorSchema.optional(),
  color: hexColorSchema.optional(),
});
export type DuplicatorItem = z.infer<typeof duplicatorItemSchema>;

/** World engine Phase H: bounded deform for plane panels (flags, banners). All zero means no motion. */
export const deform3dSchema = z.object({
  bend: z.number().min(0).max(1).default(0),
  cup: z.number().min(0).max(1).default(0),
  twist: z.number().min(0).max(1).default(0),
  windStrength: z.number().min(0).max(1).default(0),
  windSpeed: z.number().min(0.2).max(3).default(1),
  radialPulse: z.number().min(0).max(1).optional(),
  travelingWave: z.number().min(0).max(1).optional(),
  phaseOffset: z.number().min(-6.2832).max(6.2832).optional(),
  anchor: z.enum(['bottom', 'top', 'left', 'right']).default('bottom'),
  deformSpace: z.enum(['local', 'parent']).optional(),
});
export type Deform3D = z.infer<typeof deform3dSchema>;

export const swarmColorGradientSchema = z.object({
  stops: z.array(hexColorSchema).min(2).max(5),
  axis: z.enum(['y', 'x', 'z', 'diagonal', 'normal']).default('diagonal'),
});
export type SwarmColorGradient = z.infer<typeof swarmColorGradientSchema>;

export const group3dRadialArraySchema = z.object({
  count: z.number().int().min(2).max(48),
  radius: z.number().min(0).max(3).default(0.45),
  phaseStep: z.number().min(-6.2832).max(6.2832).default(0.35),
  yOffset: z.number().min(-2).max(2).default(0),
  tiltOutDeg: z.number().min(-90).max(90).default(0),
  jitterSeed: z.number().int().min(0).max(9999).default(0),
});
export type Group3DRadialArray = z.infer<typeof group3dRadialArraySchema>;

export const group3dOscillateSchema = z.object({
  ampX: z.number().min(-2).max(2).optional(),
  ampY: z.number().min(-2).max(2).default(0),
  ampZ: z.number().min(-2).max(2).optional(),
  ampRotX: z.number().min(-180).max(180).optional(),
  ampRotY: z.number().min(-180).max(180).optional(),
  ampRotZ: z.number().min(-180).max(180).optional(),
  ampScale: z.number().min(0).max(0.8).default(0),
  speed: z.number().min(0.1).max(8).default(1.2),
  phaseOffset: z.number().min(-6.2832).max(6.2832).default(0),
  waveShape: z.enum(['sine', 'easeInOut', 'asymmetricStroke', 'bounce']).optional(),
  powerRatio: z.number().min(0.15).max(0.85).optional(),
});
export type Group3DOscillate = z.infer<typeof group3dOscillateSchema>;

export const surfaceReliefSchema = z.object({
  kind: z.enum(['noise', 'ribbed', 'stipple']),
  strength: z.number().min(0).max(2).default(0.35),
  scale: z.number().min(1).max(64).default(12),
});
export type SurfaceRelief = z.infer<typeof surfaceReliefSchema>;

export const surfaceGradientSchema = z.object({
  stops: z.array(hexColorSchema).min(2).max(5),
  axis: z.enum(['x', 'y', 'z', 'radial']).default('y'),
});
export type SurfaceGradient = z.infer<typeof surfaceGradientSchema>;

export const pbrOverridesSchema = z.object({
  roughness: z.number().min(0).max(1).optional(),
  metalness: z.number().min(0).max(1).optional(),
  clearcoat: z.number().min(0).max(1).optional(),
  clearcoatRoughness: z.number().min(0).max(1).optional(),
  sheen: z.number().min(0).max(1).optional(),
  sheenColor: hexColorSchema.optional(),
  sheenRoughness: z.number().min(0).max(1).optional(),
  iridescence: z.number().min(0).max(1).optional(),
  iridescenceIOR: z.number().min(1).max(2.33).optional(),
  envMapIntensity: z.number().min(0).max(2).optional(),
  specularIntensity: z.number().min(0).max(1).optional(),
  // Zero-UV procedural PBR (Wave 2 / spec 2.4 G7): bob preset + 12
  // analytic patterns + wear/dirt/roughVar/brush realism + Beer's law depth.
  preset: z
    .enum([
      'steel', 'brushed_steel', 'chrome', 'aluminum', 'gold', 'brass', 'copper',
      'glass', 'water', 'plastic', 'rubber', 'ceramic', 'wood', 'oak', 'walnut',
      'marble', 'concrete', 'fabric', 'alpine', 'windows', 'neon',
      // Wave 3A §1.4: faceted-gem optical preset (ior 1.77 / clearcoat / transmission).
      'gemstone', 'ruby', 'sapphire',
    ])
    .optional(),
  pattern: z
    .enum([
      'checker', 'noise', 'marble', 'wood', 'gradient', 'brick', 'voronoi',
      'wave', 'stripes', 'alpine', 'windows', 'ripple',
    ])
    .optional(),
  patternScale: z.number().min(0.01).max(100).optional(),
  color2: hexColorSchema.optional(),
  wear: z.number().min(0).max(1).optional(),
  dirt: z.number().min(0).max(1).optional(),
  roughVar: z.number().min(0).max(1).optional(),
  brush: z.enum(['straight', 'spun', 'sunburst']).optional(),
  plank: z.number().min(0).max(4).optional(),
  bump: z.number().min(0).max(4).optional(),
  depth: z.number().min(0).max(100).optional(),
  // Macro 3D (v0.13.5): advanced PBR (three MeshPhysicalMaterial).
  anisotropy: z.number().min(0).max(1).optional(),
  anisotropyRotation: z.number().min(0).max(6.283).optional(),
  ior: z.number().min(1).max(2.5).optional(),
  thickness: z.number().min(0).max(5).optional(),
  attenuationColor: hexColorSchema.optional(),
  attenuationDistance: z.number().min(0.01).max(10).optional(),
  dispersion: z.number().min(0).max(1).optional(),
  /**
   * v0.14.12 (Addendum 2): this was missing, so Zod's strip-unknown-keys
   * normalizer silently DROPPED `transmission` on every import/export and a
   * node override could never make a part glassy. `<= 0.25` routes to the gem
   * fast-path, `> 0.25` opts into the refractive hero-glass pass.
   */
  transmission: z.number().min(0).max(1).optional(),
});
export type PbrOverrides = z.infer<typeof pbrOverridesSchema>;

export const proceduralSurfacePatternSchema = z.object({
  kind: z.enum(['veins', 'stripes', 'scales', 'cells', 'brushedLinear', 'brushedRadial', 'wovenCarbon', 'knurledDiamond', 'machinedStripes']),
  primaryColor: hexColorSchema,
  secondaryColor: hexColorSchema,
  scale: z.number().min(1).max(32).default(6),
  seed: z.number().int().min(0).max(9999).default(1),
  lineWidth: z.number().min(0.5).max(16).default(2.5),
});
export type ProceduralSurfacePattern = z.infer<typeof proceduralSurfacePatternSchema>;

export const surfaceMapSchema = z.object({
  resolution: z.union([z.literal(256), z.literal(512), z.literal(1024)]).default(512),
  // v0.17 PR3 (Pillar 3): bounded live re-rasterization. Default false keeps
  // the Frame-0 static texture cache at zero re-raster overhead; when true,
  // ticks quantize to min(fpsCap, doc fps) inside the shared 64 MB LRU.
  animated: z.boolean().default(false),
  fpsCap: z.number().int().min(1).max(30).default(15),
  albedoSvg: z.string().max(32000).optional(),
  alphaSvg: z.string().max(32000).optional(),
  roughnessSvg: z.string().max(32000).optional(),
  metalnessSvg: z.string().max(32000).optional(),
  bumpSvg: z.string().max(32000).optional(),
  bumpScale: z.number().min(0).max(0.5).default(0.04),
  emissiveSvg: z.string().max(32000).optional(),
  proceduralPattern: proceduralSurfacePatternSchema.optional(),
});
export type SurfaceMap = z.infer<typeof surfaceMapSchema>;

/** Macro 3D (v0.13.5): per-part exploded-assembly transform, gated by layer.explodeProgress. */
export const partExplodeConfigSchema = z.object({
  offset: z.tuple([z.number().min(-6).max(6), z.number().min(-6).max(6), z.number().min(-6).max(6)]),
  rotDeg: z.number().min(-360).max(360).optional(),
  scaleMul: z.number().min(0.1).max(3).optional(),
  startPct: z.number().min(0).max(0.95).optional(),
  endPct: z.number().min(0.05).max(1).optional(),
  easing: layerEasingSchema.optional(),
  bezier: easingBezierSchema.optional(),
}).superRefine((cfg, ctx) => {
  if ((cfg.startPct ?? 0) >= (cfg.endPct ?? 1)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['endPct'], message: 'explode endPct must be greater than startPct.' });
});
export type PartExplodeConfig = z.infer<typeof partExplodeConfigSchema>;

export const partMotionChannelSchema = z.enum(['posX', 'posY', 'posZ', 'rotX', 'rotY', 'rotZ', 'scale', 'opacity', 'spinSpeed']);
export type PartMotionChannel = z.infer<typeof partMotionChannelSchema>;

const PART_CHANNEL_BOUNDS: Record<PartMotionChannel, { min: number; max: number }> = {
  posX: { min: -12, max: 12 }, posY: { min: -12, max: 12 }, posZ: { min: -12, max: 12 },
  rotX: { min: -720, max: 720 }, rotY: { min: -720, max: 720 }, rotZ: { min: -720, max: 720 },
  scale: { min: 0.01, max: 10 }, opacity: { min: 0, max: 1 }, spinSpeed: { min: -8, max: 8 },
};

export const partMotionKeyframeSchema = z.object({
  id: z.string().min(1).max(120),
  timeSec: z.number().min(0).max(30),
  channel: partMotionChannelSchema,
  value: z.number().min(-10000).max(1000000),
  easing: layerEasingSchema.optional(),
  bezier: easingBezierSchema.optional(),
}).superRefine((key, ctx) => {
  const bounds = PART_CHANNEL_BOUNDS[key.channel];
  if (key.value < bounds.min || key.value > bounds.max) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['value'], message: `${key.channel} must be between ${bounds.min} and ${bounds.max}.` });
  }
});
export type PartMotionKeyframe = z.infer<typeof partMotionKeyframeSchema>;

/* v0.17 PR2 (Pillar 2): composable 3D shading modes, edge outlines and
   OKLab material keyframes. Cascade for shading/edge (per field):
   part > layer > beat > Skill lookDev3d (PR5) > defaults ('pbr' / 'none').
   All additive + optional; absent = legacy PBR with no outlines. */
export const shadingModeSchema = z.enum(['pbr', 'celQuantized', 'matteClay', 'technicalFlat']);
export type ShadingMode = z.infer<typeof shadingModeSchema>;

export const edgeStyleModeSchema = z.enum(['none', 'crease', 'silhouetteHull', 'creaseAndHull', 'screenEdge']);
export type EdgeStyleMode = z.infer<typeof edgeStyleModeSchema>;

export const edgeStyleSchema = z.object({
  mode: edgeStyleModeSchema.default('none'),
  colorHex: hexColorSchema.default('#111318'),
  lineWidthPx: z.number().min(0.5).max(8).default(2.0),
  creaseAngleDeg: z.number().min(5).max(85).default(28),
  opacity: z.number().min(0).max(1).default(1),
});
export type EdgeStyle = z.infer<typeof edgeStyleSchema>;

export const celShadingConfigSchema = z.object({
  bands: z.number().int().min(2).max(5).default(3),
  shadowTintHex: hexColorSchema.optional(),
  rimStrength: z.number().min(0).max(1).default(0.15),
});
export type CelShadingConfig = z.infer<typeof celShadingConfigSchema>;

export const materialKeyframeSchema = z.object({
  atPct: z.number().min(0).max(1),
  colorHex: hexColorSchema.optional(),
  emissiveColorHex: hexColorSchema.optional(),
  emissiveIntensity: z.number().min(0).max(10).optional(),
  opacity: z.number().min(0).max(1).optional(),
  roughness: z.number().min(0).max(1).optional(),
  metalness: z.number().min(0).max(1).optional(),
  transmission: z.number().min(0).max(1).optional(),
  easing: layerEasingSchema.optional(),
});
export type MaterialKeyframe = z.infer<typeof materialKeyframeSchema>;

/* Macro 3D Phase 2 (v0.13.6): declarative named sub-mesh control for uploaded
   CustomGlb models (proposal 5.2). `explode` reuses the Group3D PartExplode
   config (driven by the layer's explodeProgress); `oscillate` reuses the
   Group3D 6-DOF oscillate schema; `coupledToPartId` names a sibling override. */
export const glbNodeOverrideSchema = z.object({
  nodeName: z.string().min(1).max(120),
  explode: partExplodeConfigSchema.optional(),
  spinAxis: z.enum(['x', 'y', 'z']).optional(),
  spinSpeed: z.number().min(-8).max(8).optional(),
  coupledToPartId: z.string().min(1).max(120).optional(),
  gearRatio: z.number().min(-32).max(32).optional(),
  oscillate: group3dOscillateSchema.optional(),
  motionKeyframes: z.array(partMotionKeyframeSchema).max(64).optional(),
  visible: z.boolean().optional(),
  opacity: z.number().min(0).max(1).optional(),
  pbr: pbrOverridesSchema.optional(),
  // v0.17 PR2 (Pillar 2): per-node shading/edge/material animation.
  shadingMode: shadingModeSchema.optional(),
  celConfig: celShadingConfigSchema.optional(),
  edgeStyle: edgeStyleSchema.optional(),
  materialKeyframes: z.array(materialKeyframeSchema).max(16).optional(),
});
export type GlbNodeOverride = z.infer<typeof glbNodeOverrideSchema>;

/* v0.17 PR1 (Pillar 6): declarative spatial anchoring. A layer or Group3D
   part names a target layer/part/socket and an alignment; the pure stage
   compiler (src/stage/stageEntities.ts) resolves it against the canonical
   authored AABBs on BOTH hosts identically, so authors stop guessing
   floating-point y/z alignments. Additive + optional everywhere. */
export const spatialAlignSchema = z.enum([
  'onTopOf', 'under', 'insideCenter', 'flushFront', 'flushBack', 'flushLeft', 'flushRight', 'perchOn',
]);
export type SpatialAlign = z.infer<typeof spatialAlignSchema>;

export const spatialAnchorSchema = z.object({
  targetId: z.string().min(1).max(80),
  targetPartId: z.string().max(60).optional(),
  socketId: z.string().max(60).optional(),
  align: spatialAlignSchema.default('onTopOf'),
  offsetM: z.tuple([z.number(), z.number(), z.number()]).default([0, 0, 0]),
});
export type SpatialAnchor = z.infer<typeof spatialAnchorSchema>;

/* v0.17 PR1 (Pillar 5A schema; animated clipping renderer lands PR2):
   deterministic cutaway volume. `plane` sweeps a clipping plane along
   `normal` from offsetStartM to offsetEndM across [startPct, endPct] of the
   beat; `boxCarve` discards a fragment-space box volume travelling along
   `boxPath`. Targeted via per-material clipping planes / discard — source
   BufferGeometry is never mutated. */
export const cutaway3dSchema = z.object({
  enabled: z.boolean().default(true),
  mode: z.enum(['plane', 'boxCarve']).default('plane'),
  normal: z.tuple([z.number(), z.number(), z.number()]).default([0, 0, 1]),
  offsetStartM: z.number().min(-100).max(100).default(2),
  offsetEndM: z.number().min(-100).max(100).default(0),
  startPct: z.number().min(0).max(1).default(0),
  endPct: z.number().min(0).max(1).default(1),
  capColorHex: hexColorSchema.optional(),
  boxSizeM: z.tuple([z.number(), z.number(), z.number()]).optional(),
  boxPath: z.array(z.tuple([z.number(), z.number(), z.number()])).max(16).optional(),
  targetPartIds: z.array(z.string()).max(64).optional(),
});
export type Cutaway3d = z.infer<typeof cutaway3dSchema>;

/* v0.17 PR3 (Pillar 3): pin a 2D layer badge onto a live 3D part. The shared
   resolver (src/stage/pinTo3d.ts) projects the target's world point through
   the active camera every frame; identical on Stage, Storyboard and MP4. */
export const pinTo3dSchema = z.object({
  targetId: z.string().min(1).max(80),
  partId: z.string().max(80).optional(),
  localOffsetM: z.tuple([z.number(), z.number(), z.number()]).default([0, 0, 0]),
  screenOffsetPct: z.tuple([z.number().min(-50).max(50), z.number().min(-50).max(50)]).default([0, 0]),
  hideWhenOccluded: z.boolean().default(false),
  clampToViewport: z.boolean().default(true),
  leaderLine: z.object({
    enabled: z.boolean().default(true),
    colorHex: hexColorSchema.default('#111318'),
    widthPx: z.number().min(0.5).max(8).default(2),
    dotRadiusPx: z.number().min(0).max(12).default(4),
    animatedTrim: z.boolean().default(false),
  }).optional(),
});
export type PinTo3d = z.infer<typeof pinTo3dSchema>;

/* v0.17 PR3 (Pillar 3): host a vector/rig2d layer on a true 3D plane inside
   the scene (bounded CanvasTexture, real depth occlusion). In worldMeters
   beats worldPosition/worldWidthMeters are world metres; in stage-normalized
   beats they are fgScene units (identity mapping, same on both hosts). */
export const worldPlane3dSchema = z.object({
  enabled: z.boolean().default(true),
  worldPosition: z.tuple([z.number().min(-500).max(500), z.number().min(-100).max(100), z.number().min(-500).max(500)]),
  worldRotationDeg: z.tuple([z.number(), z.number(), z.number()]).default([0, 0, 0]),
  worldWidthMeters: z.number().min(0.02).max(200).default(1.0),
  facing: z.enum(['fixed', 'billboardY', 'billboardFull']).default('fixed'),
  castShadow: z.boolean().default(false),
  receiveShadow: z.boolean().default(false),
  renderResolutionPx: z.number().int().min(128).max(1024).default(512),
});
export type WorldPlane3d = z.infer<typeof worldPlane3dSchema>;

/* v0.17 PR1 (Pillar 4 schemas; deterministic evaluator lands PR4):
   reusable pivot animation clips + sequenced action steps. Defined here in
   PR1 because the Pillar 1 `queueActions` stage delta references them; the
   pure evaluator (`evaluateActionSequence`) is PR4 scope. */
export const actionClipSchema = z.object({
  id: z.string().min(1).max(60),
  durationSec: z.number().min(0.05).max(30),
  loop: z.boolean().default(true),
  pivotTracks: z.record(
    z.array(z.object({
      atPct: z.number().min(0).max(1),
      pos: z.tuple([z.number(), z.number(), z.number()]).optional(),
      rotDeg: z.tuple([z.number(), z.number(), z.number()]).optional(),
      scale: z.tuple([z.number(), z.number(), z.number()]).optional(),
      easing: layerEasingSchema.optional(),
    })).min(1).max(16)
  ),
  surfaceVariant: z.string().max(60).optional(),
});
export type ActionClip = z.infer<typeof actionClipSchema>;

export const actionStepSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('moveTo'),
    startSec: z.number().min(0),
    durationSec: z.number().min(0.05),
    waypoints: z.array(z.tuple([z.number(), z.number(), z.number()])).min(1).max(16),
    arcHeightM: z.number().min(0).max(20).default(0),
    clipId: z.string().max(60).optional(),
    orientToPath: z.boolean().default(true),
    easing: layerEasingSchema.optional(),
  }),
  z.object({
    kind: z.literal('playClip'),
    startSec: z.number().min(0),
    durationSec: z.number().min(0.05),
    clipId: z.string().min(1).max(60),
    speed: z.number().min(0.1).max(5).default(1),
    blendSec: z.number().min(0).max(2).default(0.15),
    surfaceVariant: z.string().max(60).optional(),
  }),
  z.object({
    kind: z.literal('lookAt'),
    startSec: z.number().min(0),
    durationSec: z.number().min(0.05),
    pivotId: z.string().min(1).max(60),
    targetId: z.string().optional(),
    targetPartId: z.string().optional(),
    worldPoint: z.tuple([z.number(), z.number(), z.number()]).optional(),
    maxAngleDeg: z.number().min(5).max(180).default(75),
    blendSec: z.number().min(0).max(2).default(0.15),
  }),
  z.object({
    kind: z.literal('attachTo'),
    startSec: z.number().min(0),
    targetId: z.string().min(1).max(80),
    socketId: z.string().max(60).optional(),
    partId: z.string().max(60).optional(),
    offsetM: z.tuple([z.number(), z.number(), z.number()]).default([0, 0, 0]),
  }),
  z.object({
    kind: z.literal('detach'),
    startSec: z.number().min(0),
  }),
]);
export type ActionStep = z.infer<typeof actionStepSchema>;

/* v0.17 PR4 (Pillar 4): locomotion gait kinds. Omitted gait = 'biped' with
   byte-identical legacy kinematics (the biped evaluator path is untouched). */
export const gaitKindSchema = z.enum(['biped', 'quadruped', 'avianHop', 'wheelTrack']);
export type GaitKind = z.infer<typeof gaitKindSchema>;

/* v0.17 PR4 (Pillar 5B): keyframeable world sun clock. Stops interpolate by
   beat progress (OKLab for colours); absent beats inherit across cuts when
   inheritStage is 'previous' (see worldLightClock.ts). */
export const worldLightClockStopSchema = z.object({
  atPct: z.number().min(0).max(1),
  sunAzimuthDeg: z.number().min(-360).max(360),
  sunElevationDeg: z.number().min(-30).max(90),
  keyColorHex: hexColorSchema.optional(),
  keyIntensity: z.number().min(0).max(8).optional(),
  ambientIntensity: z.number().min(0).max(4).optional(),
  shadowTintHex: hexColorSchema.optional(),
  skyTopHex: hexColorSchema.optional(),
  skyHorizonHex: hexColorSchema.optional(),
});
export type WorldLightClockStop = z.infer<typeof worldLightClockStopSchema>;

/* v0.17 PR4 (Pillar 5B): deterministic seeded 3D particle emitters, rendered
   as one InstancedMesh per emitter (mulberry32 closed-form in beat time). */
export const fxEmitter3dKindSchema = z.enum([
  'risingPuff', 'sparkBurst', 'fallingDebris', 'rain', 'snow', 'motes', 'lightShafts', 'puddles',
]);
export type FxEmitter3dKind = z.infer<typeof fxEmitter3dKindSchema>;
export const fxStyleSchema = z.enum(['pbr', 'cel', 'vectorCard']);
export type FxStyle = z.infer<typeof fxStyleSchema>;
export const fxEmitter3dSchema = z.object({
  id: z.string().min(1).max(60),
  kind: fxEmitter3dKindSchema,
  style: fxStyleSchema.optional(), // inherits Skill lookDev3d.fxStyleDefault
  originM: z.tuple([z.number(), z.number(), z.number()]).default([0, 0, 0]),
  attachTargetId: z.string().optional(),
  attachPartId: z.string().optional(),
  count: z.number().int().min(1).max(400).default(48),
  colorHex: hexColorSchema.default('#FFFFFF'),
  secondaryColorHex: hexColorSchema.optional(),
  sizeM: z.number().min(0.005).max(5).default(0.08),
  speedMps: z.number().min(0.01).max(30).default(1.2),
  spreadM: z.number().min(0.01).max(30).default(0.5),
  seed: z.number().int().min(1).max(999999).default(1337),
  startPct: z.number().min(0).max(1).default(0),
  endPct: z.number().min(0).max(1).default(1),
});
export type FxEmitter3d = z.infer<typeof fxEmitter3dSchema>;

/* v0.17 PR4 (Pillar 5B): surface-projected decal quad (polygon-offset +
   normal-bias mounted, cutaway-clipping honored when the target is cut). */
export const surfaceDecal3dSchema = z.object({
  id: z.string().min(1).max(60),
  targetId: z.string().min(1).max(80),
  targetPartId: z.string().max(60).optional(),
  localPosM: z.tuple([z.number(), z.number(), z.number()]),
  localNormal: z.tuple([z.number(), z.number(), z.number()]).default([0, 1, 0]),
  sizeM: z.tuple([z.number().min(0.01).max(20), z.number().min(0.01).max(20)]),
  svgMarkup: z.string().max(12000),
  opacity: z.number().min(0).max(1).default(1),
  revealAtPct: z.number().min(0).max(1).default(0),
});
export type SurfaceDecal3d = z.infer<typeof surfaceDecal3dSchema>;


export const group3dPartSchema = z.object({
  id: z.string().min(1).max(60),
  templateId: z.string().min(1).max(60).optional(),
  parentPartId: z.string().min(1).max(60).optional(),
  attachToDeformedParent: z.boolean().optional(),
  kind: z.enum(['Primitive3D', 'Extrude3D', 'Sheet3D', 'Lathe3D', 'Tube3D', 'CSG3D', 'Text3D', 'Pivot3D']).optional(),
  pivot: z.tuple([z.number().min(-5).max(5), z.number().min(-5).max(5), z.number().min(-5).max(5)]).optional(),
  /** Set by expandThingDefinitionParts on mirror-symmetry copies: the builder
   *  flips the built geometry across this axis (with winding restored) so the
   *  copy is a true mirror instead of an overlapping translated duplicate. */
  mirrorAxis: z.enum(['x', 'y', 'z']).optional(),
  // v0.15.02: part positions are authored metres on worldMeters beats (±500 m x/z, ±100 m y, matching worldPosition).
  position: z.tuple([z.number().min(-500).max(500), z.number().min(-100).max(100), z.number().min(-500).max(500)]).optional(),
  rotation: z.tuple([z.number().min(-360).max(360), z.number().min(-360).max(360), z.number().min(-360).max(360)]).optional(),
  // v0.15.02: scale is a multiplier on the canonical base dims — a 20 m plaza slab is scale ≈11.9, so the legacy ≤10 cap goes.
  scale: z.tuple([z.number().min(0.01).max(1000), z.number().min(0.01).max(1000), z.number().min(0.01).max(1000)]).optional(),
  // v0.15.0 Phase 0 (§B.3): deterministic actor-vs-environment collision.
  collider: colliderKindSchema.optional(),
  colliderPaddingM: z.number().min(0).max(2).optional(),
  primitiveShape: primitive3dShapeSchema.optional(),
  knotP: z.number().int().min(1).max(12).optional(),
  knotQ: z.number().int().min(1).max(12).optional(),
  bevelRadius: z.number().min(0).max(0.6).optional(),
  geometryPathData: geometryPathDataSchema.optional(),
  extrudeDepth: z.number().min(0).max(2).optional(),
  bevelSize: z.number().min(0).max(0.4).optional(),
  bevelThickness: z.number().min(0).max(0.4).optional(),
  bevelSegments: z.number().int().min(1).max(12).optional(),
  subdivisions: z.number().int().min(0).max(4).optional(),
  latheProfile: z.array(z.object({ r: z.number().min(0).max(2), y: z.number().min(-2).max(2) })).min(2).max(64).optional(),
  tubePoints: z.array(z.object({ x: z.number().min(-3).max(3), y: z.number().min(-3).max(3), z: z.number().min(-3).max(3) })).min(2).max(128).optional(),
  tubeRadius: z.number().min(0.005).max(0.5).optional(),
  tubeTaper: z.number().min(0).max(1).optional(),
  geometrySegments: z.number().int().min(8).max(128).optional(),
  pointWeight: z.number().min(0).max(1).optional(),
  text3dString: z.string().max(48).optional(),
  text3dFontFamily: z.string().max(120).optional(),
  text3dFontSize: z.number().min(16).max(400).optional(),
  text3dFontWeight: z.number().min(100).max(900).optional(),
  text3dLetterSpacingEm: z.number().min(-0.2).max(0.5).optional(),
  text3dFontStyle: z.enum(['normal', 'italic']).optional(),
  csgOperation: z.enum(['union', 'subtract', 'intersect']).optional(),
  csgBaseShape: z.enum(['box', 'sphere', 'cylinder', 'torus']).optional(),
  csgToolShape: z.enum(['box', 'sphere', 'cylinder', 'torus']).optional(),
  csgToolOffset: z.tuple([z.number().min(-0.6).max(0.6), z.number().min(-0.6).max(0.6), z.number().min(-0.6).max(0.6)]).optional(),
  csgToolScale: z.number().min(0.2).max(1.2).optional(),
  material3d: material3dPresetSchema.optional(),
  primitiveColor: hexColorSchema.optional(),
  emissiveColor: hexColorSchema.optional(),
  emissiveIntensity: z.number().min(0).max(2).optional(),
  transmission: z.number().min(0).max(1).optional(),
  opacity: z.number().min(0).max(1).optional(),
  tipFade: z.number().min(0).max(1).optional(),
  doubleSided: z.boolean().optional(),
  renderOrder: z.number().int().min(-10).max(50).optional(),
  radialArray: group3dRadialArraySchema.optional(),
  oscillate: group3dOscillateSchema.optional(),
  deform3d: deform3dSchema.optional(),
  spinSpeed: z.tuple([z.number().min(-5).max(5), z.number().min(-5).max(5), z.number().min(-5).max(5)]).optional(),
  // Macro 3D (v0.13.5): exploded-assembly config (gated by layer.explodeProgress).
  explode: partExplodeConfigSchema.optional(),
  // Gear coupling: this part spins with its parent's motionKeyframes.rot* about couplingAxis.
  coupledToPartId: z.string().min(1).max(60).optional(),
  gearRatio: z.number().min(-32).max(32).optional(),
  couplingAxis: z.enum(['x', 'y', 'z']).optional(),
  // Per-part keyframes (pos/rot/scale/opacity/spin), beat-local time like layer keyframes.
  motionKeyframes: z.array(partMotionKeyframeSchema).max(64).optional(),
  /* Phase C (R5.8): GLB intelligence. A hinge swings a part about its own pivot
     by an angle that eases in over the beat; a translate slides it along an
     axis. Both are pure functions of beat progress, so Stage and export agree. */
  hinge: z
    .object({
      axis: z.enum(['x', 'y', 'z']).default('y'),
      angleDeg: z.number().min(-360).max(360).default(90),
      startProgress: z.number().min(0).max(1).default(0),
      endProgress: z.number().min(0).max(1).default(1),
    })
    .optional(),
  translate: z
    .object({
      axis: z.enum(['x', 'y', 'z']).default('y'),
      distance: z.number().min(-5).max(5).default(0.5),
      startProgress: z.number().min(0).max(1).default(0),
      endProgress: z.number().min(0).max(1).default(1),
    })
    .optional(),
  alphaMaskSvgPath: z.string().max(4000).optional(),
  surfaceRelief: surfaceReliefSchema.optional(),
  surfaceGradient: surfaceGradientSchema.optional(),
  surfaceMap: surfaceMapSchema.optional(),
  pbr: pbrOverridesSchema.optional(),
  customVertexShader: z.string().max(4000).optional(),
  customFragmentShader: z.string().max(4000).optional(),
  // v0.17 PR1: per-part visibility (stageDeltas setVisible targets a part;
  // the builder hides the part AND its parentPartId subtree) + declarative
  // spatial anchoring (Pillar 6) against a sibling part or another layer.
  visible: z.boolean().optional(),
  spatialAnchor: spatialAnchorSchema.optional(),
  // v0.17 PR2 (Pillar 2): per-part shading mode / cel config / edge outline /
  // OKLab material keyframes (cascade: part > layer > beat > Skill > pbr).
  shadingMode: shadingModeSchema.optional(),
  celConfig: celShadingConfigSchema.optional(),
  edgeStyle: edgeStyleSchema.optional(),
  materialKeyframes: z.array(materialKeyframeSchema).max(16).optional(),
});
export type Group3DPart = z.infer<typeof group3dPartSchema>;
export const group3dPartTemplateSchema = group3dPartSchema.omit({ id: true, templateId: true });
export type Group3DPartTemplate = z.infer<typeof group3dPartTemplateSchema>;

export const thingSymmetrySchema = z.object({
  kind: z.enum(['mirror', 'radial', 'grid']),
  axis: z.enum(['x', 'y', 'z']).default('x'),
  count: z.number().int().min(2).max(24).optional(),
  radius: z.number().min(0).max(3).optional(),
  cols: z.number().int().min(1).max(8).optional(),
  rows: z.number().int().min(1).max(8).optional(),
  spacing: z.number().min(0.05).max(3).optional(),
});
export type ThingSymmetry = z.infer<typeof thingSymmetrySchema>;

export const thingPartDefinitionSchema = group3dPartSchema.extend({
  symmetry: thingSymmetrySchema.optional(),
  colorSlot: z.string().max(40).optional(),
});
export type ThingPartDefinition = z.infer<typeof thingPartDefinitionSchema>;

export const thingDefinitionSchema = z.object({
  id: z.string().min(1).max(60),
  name: z.string().max(80).default('Thing'),
  defaultSlots: z.record(z.string(), z.string()).default({}),
  parts: z.array(thingPartDefinitionSchema).min(1).max(32),
});
export type ThingDefinition = z.infer<typeof thingDefinitionSchema>;

export const thingInstanceSchema = z.object({
  thingId: z.string().min(1).max(60),
  slots: z.record(z.string(), z.string()).optional(),
});
export type ThingInstance = z.infer<typeof thingInstanceSchema>;

export const glassmorphicSchema = z.object({
  enabled: z.boolean().default(false),
  blurPx: z.number().min(0).max(40).default(16),
  tintOpacity: z.number().min(0).max(0.8).default(0.18),
  borderOpacity: z.number().min(0).max(1).default(0.35),
  cornerRadius: z.number().min(0).max(64).default(18),
});
export type GlassmorphicSurface = z.infer<typeof glassmorphicSchema>;

/**
 * Approved model3d foreground assemblies (Appendix A validator truth).
 * Single source of truth for the stage-layer validator AND the import/authoring
 * policy guards (creationPolicy.isRetiredAsset), so a new assembly can never
 * fail import while the schema accepts it (v0.14.5).
 */
export const assembly3dSchema = z.enum(['CustomGlb', 'Primitive3D', 'VoxelSwarm3D', 'Extrude3D', 'Sheet3D', 'Lathe3D', 'Tube3D', 'CSG3D', 'Text3D', 'Asset3D', 'Scene3D', 'Group3D', 'ShaderStage3D', 'ParametricScript3D']);

// Pack v1 (v0.14.22): per-layer asset overrides — the ONLY beat-specific
// data stored next to an `assetRef` (zero duplicated geometry). Hydration
// merges these over the Pack asset's authored defaults.
export const assetOverridesSchema = z.object({
  colorMode: z.enum(['auto', 'light', 'dark']).default('auto'),
  surfaceVariants: z.record(z.string().max(40)).optional(),
  colorSlots: z.record(hexColorSchema).optional(),
  accessories: z.record(z.boolean()).optional(),
  pose: z.string().max(40).optional(),
  pivots: z.record(z.tuple([z.number().min(-360).max(360), z.number().min(-360).max(360), z.number().min(-360).max(360)])).optional(),
  explodeProgress: z.number().min(0).max(1).optional(),
  expression: faceExpressionSchema.optional(),
  locomotion: actorLocomotionSchema.optional(),
  wordTimings: z.array(wordTimingEntrySchema).max(2000).optional(),
  slots: z.record(z.string().max(400)).optional(),
  paramValues: z.record(z.number()).optional(),
  /* v0.16.1 (Pack v1.1): rig2d parameter overrides merged over the asset's
     pose preset at hydration (see hydrateAssetRef.materializeRig2dCarrier). */
  rig2dParamValues: z.record(z.string(), z.number()).optional(),
  partOverrides: z.record(z.object({
    x: z.number().optional(),
    y: z.number().optional(),
    scale: z.number().optional(),
    rotationDeg: z.number().optional(),
    opacity: z.number().min(0).max(1).optional(),
    vectorTrimEnd: z.number().min(0).max(1).optional(),
    fillHex: hexColorSchema.optional(),
  })).optional(),
  // v0.17 PR5 (Pack v1.2): unified per-instance action/material/cutaway/edge
  // overrides. `actions` appends playClip steps at hydration against the
  // asset's actionClips; `materialOverrides` recolors/fades named parts;
  // `cutaway` becomes the carrier's cutaway3d (targetPartIds default to the
  // asset's cutawayTargets); `edgeStyleOverride` wins over the layer edge.
  actions: z.array(z.object({
    clipId: z.string().max(60),
    startSec: z.number().min(0).max(3600).default(0),
    durationSec: z.number().min(0.05).max(30).optional(),
    blendSec: z.number().min(0).max(5).optional(),
    speed: z.number().min(0.05).max(4).optional(),
    surfaceVariant: z.string().max(60).optional(),
  })).max(32).optional(),
  materialOverrides: z.record(z.object({
    colorHex: hexColorSchema.optional(),
    opacity: z.number().min(0).max(1).optional(),
  })).optional(),
  cutaway: cutaway3dSchema.optional(),
  edgeStyleOverride: edgeStyleSchema.optional(),
});
export type AssetOverrides = z.infer<typeof assetOverridesSchema>;

// Pack v1 (v0.14.22): a project's declared Pack dependencies. Missing packs
// never block import — they hydrate Smart Placeholders until installed.
export const packDependencySchema = z.object({
  packId: z.string().min(1).max(60),
  minRevision: z.number().int().min(1).optional(),
  packName: z.string().max(80).optional(),
});
export type PackDependency = z.infer<typeof packDependencySchema>;

/* ------------------------------------------------------------------ */
/* v0.16.1 (Living 2.5D Phase 2): meshRig2d deformable 2D skinning.   */
/* Pure additive schema — absent = no rig, legacy layers untouched.   */
/* ------------------------------------------------------------------ */

export const rig2dParamDefSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().max(60).optional(),
  min: z.number().min(-1000).max(1000),
  defaultValue: z.number().min(-1000).max(1000),
  max: z.number().min(-1000).max(1000),
}).strict();
export type Rig2dParamDef = z.infer<typeof rig2dParamDefSchema>;

export const rig2dWarpKeyformSchema = z.object({
  paramValues: z.record(z.string(), z.number()),
  controlPoints: z.array(z.number()).min(8).max(72),
  opacityMul: z.number().min(0).max(1).optional(),
  drawOrderOffset: z.number().int().min(-50).max(50).optional(),
}).strict();
export type Rig2dWarpKeyform = z.infer<typeof rig2dWarpKeyformSchema>;

export const rig2dWarpDeformerSchema = z.object({
  id: z.string().min(1).max(64),
  parentDeformerId: z.string().max(64).optional(),
  cols: z.number().int().min(2).max(6).default(3),
  rows: z.number().int().min(2).max(6).default(3),
  bounds: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  paramIds: z.array(z.string()).min(1).max(3),
  keyforms: z.array(rig2dWarpKeyformSchema).min(2).max(27),
}).strict();
export type Rig2dWarpDeformer = z.infer<typeof rig2dWarpDeformerSchema>;

export const rig2dRotationKeyformSchema = z.object({
  paramValues: z.record(z.string(), z.number()),
  angleDeg: z.number().min(-360).max(360).default(0),
  dx: z.number().min(-1000).max(1000).default(0),
  dy: z.number().min(-1000).max(1000).default(0),
  scaleX: z.number().min(0.05).max(4).default(1),
  scaleY: z.number().min(0.05).max(4).default(1),
}).strict();
export type Rig2dRotationKeyform = z.infer<typeof rig2dRotationKeyformSchema>;

export const rig2dRotationDeformerSchema = z.object({
  id: z.string().min(1).max(64),
  parentDeformerId: z.string().max(64).optional(),
  pivot: z.tuple([z.number(), z.number()]),
  paramIds: z.array(z.string()).min(1).max(2),
  keyforms: z.array(rig2dRotationKeyformSchema).min(2).max(9),
}).strict();
export type Rig2dRotationDeformer = z.infer<typeof rig2dRotationDeformerSchema>;

export const rig2dVisibilityRangeSchema = z.object({
  paramId: z.string().min(1).max(64),
  min: z.number().optional(),
  max: z.number().optional(),
  maxInclusive: z.boolean().default(true),
  feather: z.number().min(0).max(0.5).default(0),
}).strict();
export type Rig2dVisibilityRange = z.infer<typeof rig2dVisibilityRangeSchema>;

export const rig2dVectorPartLayerSchema = z.object({
  pathData: z.string().max(24000),
  fill: vectorPaintSchema,
  stroke: vectorPaintSchema.optional(),
  strokeWidth: z.number().min(0).max(24).default(0),
  strokeProfile: vectorStrokeProfileSchema.optional(),
  brush: vectorBrushSchema.optional(),
  fillRule: z.enum(['evenodd', 'nonzero']).default('evenodd'),
  blurPx: z.number().min(0).max(60).default(0),
  opacity: z.number().min(0).max(1).default(1),
}).strict();
export type Rig2dVectorPartLayer = z.infer<typeof rig2dVectorPartLayerSchema>;

export const rig2dPartSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().max(60).optional(),
  sourceKind: z.enum(['vectorPaths', 'imageUrl']),
  vectorLayers: z.array(rig2dVectorPartLayerSchema).max(16).optional(),
  imageUrl: z.string().max(512).optional(),
  bounds: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  drawOrder: z.number().int().min(-240).max(240),
  zOffset: z.number().min(-40).max(40).default(0),
  deformerId: z.string().max(64).optional(),
  clipMaskPartIds: z.array(z.string()).max(4).optional(),
  invertClipMask: z.boolean().default(false),
  visibilityRanges: z.array(rig2dVisibilityRangeSchema).max(4).optional(),
  meshSubdivision: z.number().int().min(2).max(16).default(6),
  blendMode: z.enum(['normal', 'multiply', 'screen', 'overlay', 'add']).default('normal'),
  opacity: z.number().min(0).max(1).default(1),
  colorSlot: z.string().max(64).optional(),
  textureSizePx: z.number().int().min(64).max(2048).default(512),
}).strict();
export type Rig2dPart = z.infer<typeof rig2dPartSchema>;

export const rig2dPhysicsInputSchema = z.object({
  paramId: z.string(),
  weight: z.number().min(-2).max(2),
  kind: z.enum(['position', 'angle']),
}).strict();
export type Rig2dPhysicsInput = z.infer<typeof rig2dPhysicsInputSchema>;

export const rig2dPendulumSchema = z.object({
  length: z.number().min(0.1).max(10).default(1.0),
  stiffness: z.number().min(1).max(200).default(36),
  damping: z.number().min(0.05).max(0.99).default(0.84),
  mass: z.number().min(0.1).max(10).default(1.0),
  maxAngleDeg: z.number().min(1).max(90).default(24),
}).strict();
export type Rig2dPendulum = z.infer<typeof rig2dPendulumSchema>;

export const rig2dPhysicsOutputSchema = z.object({
  pendulumIndex: z.number().int().min(0).max(3),
  targetParamId: z.string(),
  scale: z.number().min(-4).max(4).default(1.0),
}).strict();
export type Rig2dPhysicsOutput = z.infer<typeof rig2dPhysicsOutputSchema>;

export const rig2dPhysicsChainSchema = z.object({
  id: z.string().min(1).max(64),
  preRollSec: z.number().min(0).max(3).default(0.5),
  inputs: z.array(rig2dPhysicsInputSchema).min(1).max(4),
  pendulums: z.array(rig2dPendulumSchema).min(1).max(4),
  wind: z.object({
    amplitude: z.number().min(0).max(2).default(0),
    frequencyHz: z.number().min(0.05).max(5).default(0.4),
    gustSeed: z.number().int().min(0).max(999999).default(1),
  }).strict().optional(),
  outputs: z.array(rig2dPhysicsOutputSchema).min(1).max(4),
}).strict();
export type Rig2dPhysicsChain = z.infer<typeof rig2dPhysicsChainSchema>;

export const rig2dParamKeyframeSchema = z.object({
  id: z.string().min(1).max(64),
  timeSec: z.number().min(0).max(3600),
  paramId: z.string().min(1).max(64),
  value: z.number().min(-1000).max(1000),
  easing: layerEasingSchema.default('easeInOut'),
}).strict();
export type Rig2dParamKeyframe = z.infer<typeof rig2dParamKeyframeSchema>;

export const rig2dParamModifierSchema = z.object({
  id: z.string().min(1).max(64),
  kind: z.enum(['oscillate', 'pulse', 'drift']),
  paramId: z.string().min(1).max(64),
  amplitude: z.number().min(0).max(1000).default(1),
  frequencyHz: z.number().min(0).max(10).default(0.5),
  phaseDeg: z.number().min(-360).max(360).default(0),
  seed: z.number().int().min(0).max(999999).default(1),
}).strict();
export type Rig2dParamModifier = z.infer<typeof rig2dParamModifierSchema>;

export const rig2dPosePresetSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().max(60).optional(),
  values: z.record(z.string(), z.number()),
}).strict();
export type Rig2dPosePreset = z.infer<typeof rig2dPosePresetSchema>;

export const meshRig2dSchema = z.object({
  viewBox: z.tuple([z.number().positive().max(100000), z.number().positive().max(100000)]).default([100, 100]),
  params: z.array(rig2dParamDefSchema).min(1).max(64),
  warpDeformers: z.array(rig2dWarpDeformerSchema).max(16).optional(),
  rotationDeformers: z.array(rig2dRotationDeformerSchema).max(16).optional(),
  parts: z.array(rig2dPartSchema).min(1).max(64),
  physics2d: z.array(rig2dPhysicsChainSchema).max(8).optional(),
  faceRig: z.object({
    paramMap: z.object({
      mouthOpen: z.string().max(64).optional(),
      mouthForm: z.string().max(64).optional(),
      blinkL: z.string().max(64).optional(),
      blinkR: z.string().max(64).optional(),
    }).strict().optional(),
    blinkIntervalSec: z.number().min(1).max(10).default(2.6),
    blinkSeed: z.number().int().min(0).max(999999).optional(),
  }).strict().optional(),
  posePresets: z.array(rig2dPosePresetSchema).max(32).optional(),
}).strict().superRefine((rig, ctx) => {
  const fail = (message: string, path: Array<string | number>) =>
    ctx.addIssue({ code: z.ZodIssueCode.custom, message, path });
  const paramIds = new Set<string>();
  rig.params.forEach((p, i) => {
    if (paramIds.has(p.id)) fail(`duplicate rig2d param id "${p.id}"`, ['params', i, 'id']);
    paramIds.add(p.id);
    if (p.defaultValue < p.min || p.defaultValue > p.max) fail(`param "${p.id}" defaultValue outside [min, max]`, ['params', i, 'defaultValue']);
  });
  const deformers = new Map<string, { parentId?: string; paramIds: string[]; at: string }>();
  (rig.warpDeformers ?? []).forEach((d, di) => {
    if (deformers.has(d.id)) fail(`duplicate deformer id "${d.id}"`, ['warpDeformers', di, 'id']);
    deformers.set(d.id, { parentId: d.parentDeformerId, paramIds: d.paramIds, at: `warpDeformers.${di}` });
    d.paramIds.forEach((pid, pi) => {
      if (!paramIds.has(pid)) fail(`warp deformer "${d.id}" references unknown param "${pid}"`, ['warpDeformers', di, 'paramIds', pi]);
    });
    d.keyforms.forEach((k, ki) => {
      if (k.controlPoints.length !== d.cols * d.rows * 2)
        fail(`warp keyform controlPoints length ${k.controlPoints.length} !== cols*rows*2 (${d.cols * d.rows * 2})`, ['warpDeformers', di, 'keyforms', ki, 'controlPoints']);
      Object.keys(k.paramValues).forEach((pid) => {
        if (!d.paramIds.includes(pid)) fail(`warp keyform params must be a subset of deformer paramIds (saw "${pid}")`, ['warpDeformers', di, 'keyforms', ki, 'paramValues']);
      });
    });
  });
  (rig.rotationDeformers ?? []).forEach((d, di) => {
    if (deformers.has(d.id)) fail(`duplicate deformer id "${d.id}"`, ['rotationDeformers', di, 'id']);
    deformers.set(d.id, { parentId: d.parentDeformerId, paramIds: d.paramIds, at: `rotationDeformers.${di}` });
    d.paramIds.forEach((pid, pi) => {
      if (!paramIds.has(pid)) fail(`rotation deformer "${d.id}" references unknown param "${pid}"`, ['rotationDeformers', di, 'paramIds', pi]);
    });
    d.keyforms.forEach((k, ki) => {
      Object.keys(k.paramValues).forEach((pid) => {
        if (!d.paramIds.includes(pid)) fail(`rotation keyform params must be a subset of deformer paramIds (saw "${pid}")`, ['rotationDeformers', di, 'keyforms', ki, 'paramValues']);
      });
    });
  });
  for (const [id, d] of deformers) {
    if (d.parentId && !deformers.has(d.parentId)) fail(`deformer "${id}" has unknown parentDeformerId "${d.parentId}"`, [d.at, 'parentDeformerId']);
    const seen = new Set<string>([id]);
    let cursor = d.parentId;
    while (cursor) {
      if (seen.has(cursor)) { fail(`deformer parent cycle detected at "${cursor}"`, [d.at, 'parentDeformerId']); break; }
      seen.add(cursor);
      cursor = deformers.get(cursor)?.parentId;
    }
  }
  const partIds = new Set<string>();
  rig.parts.forEach((part, pi) => {
    if (partIds.has(part.id)) fail(`duplicate rig2d part id "${part.id}"`, ['parts', pi, 'id']);
    partIds.add(part.id);
    if (part.deformerId && !deformers.has(part.deformerId)) fail(`part "${part.id}" references unknown deformerId "${part.deformerId}"`, ['parts', pi, 'deformerId']);
    if (part.sourceKind === 'vectorPaths' && !(part.vectorLayers && part.vectorLayers.length > 0))
      fail(`part "${part.id}" is vectorPaths but carries no vectorLayers`, ['parts', pi, 'vectorLayers']);
    if (part.sourceKind === 'imageUrl' && !part.imageUrl)
      fail(`part "${part.id}" is imageUrl but carries no imageUrl`, ['parts', pi, 'imageUrl']);
    (part.clipMaskPartIds ?? []).forEach((mid, mi) => {
      if (mid === part.id) fail(`part "${part.id}" cannot clip-mask itself`, ['parts', pi, 'clipMaskPartIds', mi]);
    });
    (part.visibilityRanges ?? []).forEach((range, ri) => {
      if (!paramIds.has(range.paramId)) fail(`part "${part.id}" visibility range references unknown param "${range.paramId}"`, ['parts', pi, 'visibilityRanges', ri, 'paramId']);
    });
  });
  rig.parts.forEach((part, pi) => {
    (part.clipMaskPartIds ?? []).forEach((mid, mi) => {
      if (!partIds.has(mid)) fail(`part "${part.id}" clip mask references unknown part "${mid}"`, ['parts', pi, 'clipMaskPartIds', mi]);
    });
  });
  (rig.physics2d ?? []).forEach((chain, ci) => {
    chain.inputs.forEach((input, ii) => {
      if (!paramIds.has(input.paramId)) fail(`physics chain "${chain.id}" input references unknown param "${input.paramId}"`, ['physics2d', ci, 'inputs', ii, 'paramId']);
    });
    chain.outputs.forEach((output, oi) => {
      if (!paramIds.has(output.targetParamId)) fail(`physics chain "${chain.id}" output references unknown param "${output.targetParamId}"`, ['physics2d', ci, 'outputs', oi, 'targetParamId']);
      if (output.pendulumIndex >= chain.pendulums.length) fail(`physics chain "${chain.id}" output pendulumIndex out of range`, ['physics2d', ci, 'outputs', oi, 'pendulumIndex']);
    });
  });
  (rig.posePresets ?? []).forEach((preset, pi) => {
    Object.keys(preset.values).forEach((pid) => {
      if (!paramIds.has(pid)) fail(`pose preset "${preset.id}" references unknown param "${pid}"`, ['posePresets', pi, 'values']);
    });
  });
});
export type MeshRig2d = z.infer<typeof meshRig2dSchema>;

/* ------------------------------------------------------------------ */
/* v0.16.2 (Living 2.5D Phase 3): group-level cel lighting gobos.     */
/* ------------------------------------------------------------------ */

export const light2dKeyframeSchema = z.object({
  id: z.string(),
  timeSec: z.number().min(0).max(30),
  channel: z.enum(['posX', 'posY', 'angleDeg', 'widthPct', 'intensity', 'featherPx']),
  value: z.number(),
  easing: layerEasingSchema.default('easeInOut'),
}).strict();
export type Light2dKeyframe = z.infer<typeof light2dKeyframeSchema>;

export const light2dGoboSchema = z.object({
  id: z.string().min(1).max(64),
  kind: z.enum(['windowBeam', 'directionalHalfPlane', 'spotCone', 'pathGobo']),
  angleDeg: z.number().min(-180).max(180).default(-38),
  positionPct: z.tuple([z.number(), z.number()]).default([64, 52]),
  widthPct: z.number().min(2).max(200).default(38),
  featherPx: z.number().min(0).max(80).default(4),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#FFE8DC'),
  intensity: z.number().min(0).max(2).default(1.0),
  shadowPunch: z.number().min(0).max(1).default(0.95),
  blendMode: z.enum(['screen', 'overlay', 'add', 'normal']).default('screen'),
  goboPathData: z.string().max(24000).optional(),
  parallaxDepth: z.number().min(-2).max(2).default(0.25),
  keyframes: z.array(light2dKeyframeSchema).max(32).optional(),
}).strict();
export type Light2dGobo = z.infer<typeof light2dGoboSchema>;

export const sceneLighting2dPassSchema = z.object({
  id: z.string().min(1).max(64),
  enabled: z.boolean().default(true),
  targetGroupIds: z.array(z.string()).max(8).optional(),
  targetLayerIds: z.array(z.string()).max(32).optional(),
  compositeZ: z.number().int().min(-240).max(240).optional(),
  ambientShadow: z.object({
    color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#2D1E4A'),
    opacity: z.number().min(0).max(1).default(0.45),
    blendMode: z.enum(['multiply', 'normal']).default('multiply'),
  }).strict().optional(),
  keyLights: z.array(light2dGoboSchema).max(4).default([]),
  rimLight: z.object({
    enabled: z.boolean().default(false),
    angleDeg: z.number().min(-180).max(180).default(-40),
    widthPx: z.number().min(0.5).max(24).default(3.0),
    blurPx: z.number().min(0).max(16).default(1.5),
    color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#FFF0E6'),
    opacity: z.number().min(0).max(1).default(0.75),
    blendMode: z.enum(['screen', 'add', 'normal']).default('screen'),
  }).strict().optional(),
  innerOcclusion: z.object({
    enabled: z.boolean().default(false),
    radiusPx: z.number().min(1).max(40).default(8),
    color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#140B26'),
    opacity: z.number().min(0).max(0.8).default(0.32),
  }).strict().optional(),
  excludeDarkInkLuma: z.number().min(0).max(0.25).default(0.06),
}).strict();
export type SceneLighting2dPass = z.infer<typeof sceneLighting2dPassSchema>;

export const stageLayerSchema = z.object({
  layerRole: z.enum(['content', 'background', 'decoration', 'component']).optional(),
  id: z.string().min(1),
  kind: layerKindSchema,
  name: z.string().max(60).default('Layer'),
  // Normalized freeform stage coordinates: (50, 50) = dead center of frame
  x: z.number().min(-500).max(600).default(50),
  y: z.number().min(-500).max(600).default(50),
  z: z.number().min(-240).max(240).default(0),
  /* v0.16.0 (Living 2.5D): custom 2D pivot, normalized layer-box coords
     (0 = left/top edge, 0.5 = centre = legacy, 1 = right/bottom edge).
     Absent = (0.5, 0.5) exactly, so legacy docs keep their centre pivot
     byte-for-byte. rotation/scale/rot3d pivot around the anchor. */
  anchorX: z.number().min(-1).max(2).optional(),
  anchorY: z.number().min(-1).max(2).optional(),
  /* v0.16.0: per-layer 2.5D camera overrides. parallaxWeight replaces the
     auto depth factor (0 = pinned HUD); dofExempt keeps the layer sharp
     during camera.dof2d rack focus. */
  parallaxWeight: z.number().min(0).max(3).optional(),
  dofExempt: z.boolean().optional(),
  renderPlane: z.enum(['behind2d', 'above2d']).optional(),
  widthPct: z.number().min(0.5).max(LAYER_WIDE_WIDTH_MAX).default(82),
  heightScale: z.number().min(0.1).max(3.0).default(1),
  scale: z.number().min(0.25).max(3.5).default(1),
  rotationDeg: z.number().min(-180).max(180).default(0),
  opacity: z.number().min(0).max(1).default(1),
  cardChrome: z.enum(['glass', 'solid', 'minimal', 'none']).default('glass'),
  entrance: layerEntranceSchema.default('wordBlurRise'),
  easing: layerEasingSchema.default('auto'),
  entranceDurationSec: z.number().min(0.1).max(3.5).default(0.55),
  exitAnimation: layerExitSchema.default('none'),
  exitDurationSec: z.number().min(0.1).max(2.5).default(0.42),
  loopMotion: layerLoopMotionSchema.default('none'),
  loopSpeed: z.number().min(0.1).max(4.0).default(1.0),
  // Explicit beat-local visible window. `delaySec` remains the legacy start alias.
  inSec: z.number().min(0).max(30).optional(),
  outSec: z.number().min(0).max(30).optional(),
  delaySec: z.number().min(0.0).max(8).default(0),
  // Individual per-element / per-widget sound FX
  soundCue: layerSoundCueSchema.default('auto'),
  soundVolume: z.number().min(0).max(1.5).default(1),
  soundPitch: z.number().min(0.65).max(1.45).default(1),
  morphId: z.string().max(40).optional(),
  groupId: z.string().max(64).optional(),
  // Blueprint Pillar 2 / R1: auto-layout. A container layer carries `autoLayout`; its children name it
  // in `layoutParentId`. Normalization places the children (see resolveAutoLayoutDoc).
  autoLayout: z.object({
    mode: z.enum(['row', 'column', 'stack', 'grid']),
    gapPct: z.number().min(0).max(20).default(2),
    paddingPct: z.number().min(0).max(25).default(0),
    paddingXPct: z.number().min(0).max(25).optional(),
    paddingYPct: z.number().min(0).max(25).optional(),
    padding: z.object({ top: z.number().min(0).max(25).optional(), right: z.number().min(0).max(25).optional(), bottom: z.number().min(0).max(25).optional(), left: z.number().min(0).max(25).optional(), unit: z.enum(['pct', 'mu']).optional() }).optional(),
    justify: z.enum(['start', 'center', 'end', 'between']).default('start'),
    align: z.enum(['start', 'center', 'end', 'stretch']).default('center'),
    columns: z.number().int().min(1).max(6).default(2),
    fillWidth: z.boolean().default(false),
    sizing: z.enum(['fixed', 'hug']).default('fixed').optional(),
    /* Milestone B (Phase 5 item 10): per-axis sizing. Absent = legacy behavior
       (`sizing` applies to both axes). `fixed` keeps container bounds, `hug`
       wraps content, `fill` stretches to the 96% stage cap. */
    widthMode: z.enum(['fixed', 'hug', 'fill']).optional(),
    heightMode: z.enum(['fixed', 'hug', 'fill']).optional(),
  }).optional(),
  layoutParentId: z.string().min(1).max(120).optional(),
  layoutWeight: z.number().min(0.1).max(12).optional(),
  alignSelf: z.enum(['auto', 'start', 'center', 'end', 'stretch']).optional(),
  margin: z.object({ top: z.number().min(0).max(50).optional(), right: z.number().min(0).max(50).optional(), bottom: z.number().min(0).max(50).optional(), left: z.number().min(0).max(50).optional(), unit: z.enum(['pct', 'mu']).optional() }).optional(),
  /** Derived, not authored: set by normalisation on a container whose children were shrunk to fit. */
  layoutShrunk: z.boolean().optional(),
  // Blueprint Pillar 9 + Milestone 4: audio-reactive channel modulation (`scale | y | opacity | rotationDeg | vectorStrokeWidth`).
  audioReactive: z.object({
    amount: z.number().min(0).max(0.5),
    band: z.enum(['full', 'bass', 'transient']).default('full').optional(),
    targetChannel: z.enum(['scale', 'y', 'opacity', 'rotationDeg', 'vectorStrokeWidth']).default('scale').optional(),
  }).optional(),
  locked: z.boolean().default(false),
  // Optional continuous motion drift / keyframe target across the beat
  motionTarget: z
    .object({
      dxPct: z.number().default(0),
      dyPct: z.number().default(0),
      dx: z.number().optional(),
      dy: z.number().optional(),
      dScale: z.number().default(0),
      dRotDeg: z.number().default(0),
      dRot: z.number().optional(),
    })
    .transform((value) => ({ ...value, dxPct: value.dx ?? value.dxPct, dyPct: value.dy ?? value.dyPct, dRotDeg: value.dRot ?? value.dRotDeg }))
    .optional(),
  // Phase 5 explicit motion authoring: persisted, validated, seek-deterministic.
  motionKeyframes: z
    .array(motionKeyframeSchema)
    .max(256)
    .refine((keys) => new Set(keys.map((key) => key.id)).size === keys.length, 'Keyframe IDs must be unique per layer.')
    .default([]),
  parentLayerId: z.string().min(1).max(120).optional(),
  containerCoordinates: z.enum(['global', 'local']).optional(),
  // Phase 2b frame-container controls (composited in Stage & Export):
  clipContent: z.boolean().default(false),
  cornerRadiusPx: z.number().min(0).max(256).optional(),
  scrollX: z.number().min(-10000).max(10000).default(0),
  scrollY: z.number().min(-10000).max(10000).default(0),
  stickyEdge: z.enum(['none', 'top', 'left']).default('none'),
  parentFollow: z
    .object({
      rotation: z.boolean().default(true),
      scale: z.boolean().default(true),
      lagSec: z.number().min(0).max(0.6).default(0).optional(),
    })
    .optional(),
  motionConstraints: z
    .object({
      minX: z.number().min(-30).max(130).optional(),
      maxX: z.number().min(-30).max(130).optional(),
      minY: z.number().min(-30).max(130).optional(),
      maxY: z.number().min(-30).max(130).optional(),
      minScale: z.number().min(0.05).max(3.5).optional(),
      maxScale: z.number().min(0.05).max(3.5).optional(),
    })
    .optional(),
  pathMotion: z
    .object({
      pathLayerId: z.string().min(1).max(120),
      startSec: z.number().min(0).max(30).default(0),
      durationSec: z.number().min(0.1).max(30).default(1),
      startProgress: z.number().min(0).max(1).default(0),
      endProgress: z.number().min(0).max(1).default(1),
      orientToPath: z.boolean().default(false),
      easing: motionEasingSchema.default('linear'),
    })
    .optional(),
  motionModifiers: z
    .array(motionModifierSchema)
    .max(16)
    .refine((items) => new Set(items.map((item) => item.id)).size === items.length, 'Modifier IDs must be unique per layer.')
    .default([]),
  pathMorph: z
    .object({
      targetPathData: vectorPathDataSchema,
      progress: z.number().min(0).max(1).default(0),
      samplePoints: z.number().int().min(4).max(256).default(48),
    })
    .optional(),

  // Phase 7 (Launch Film): narration-timed word reveals. Timings are seconds from this
  // layer's entrance start; source is always disclosed ('estimated' unless a provider
  // supplied measured word timestamps). Never present estimated timing as measured.
  wordTimingsSec: z.array(z.number().min(0).max(30)).max(160).optional(),
  wordTimingSource: z.enum(['estimated', 'provider']).optional(),
  // Milestone B (Phase 5 item 6): keyframeable extra tracking (em) added on top
  // of the archetype letter-spacing in Stage and export. Undefined = archetype.
  letterSpacingEm: z.number().min(-0.2).max(0.5).optional(),
  /* Phase B (R2.4): text on a path. When `textPathData` is set the string is
     laid out along that path, one positioned glyph per character, and the
     layer's own box is ignored. Absent = ordinary flat text (legacy). */
  textPathData: vectorPathDataSchema.optional(),
  textPathStart: z.number().min(-10000).max(10000).default(0),
  textPathTracking: z.number().min(-20).max(200).default(0),
  textPathAlign: z.enum(['start', 'center', 'end']).default('start'),
  textPathFlip: z.boolean().default(true),
  /* Phase B (R2.4): optical kerning. `auto` tightens the pairs that read loose
     at display sizes; `manual` applies `kerningPairs` (character-pair -> em
     delta) on top of the archetype tracking. */
  kerningMode: z.enum(['none', 'auto', 'manual']).default('none'),
  kerningPairs: z
    .record(z.number().min(-0.2).max(0.2))
    .refine((pairs) => Object.keys(pairs).length <= 256, 'Too many kerning pairs.')
    .default({}),
  /* Phase B (R2.4): text mask. The glyphs become a mask over the layer's fill
     instead of painted text, so a gradient or image shows through the letters. */
  textMaskMode: z.enum(['none', 'fill', 'outline']).default('none'),
  textMaskPaint: vectorPaintSchema.optional(),
  // Phase 2c per-layer typography overrides (absent = archetype/doc defaults):
  fontFamilyOverride: z.string().max(80).optional(),
  lineHeightOverride: z.number().min(0.8).max(2.5).optional(),
  fontStyleOverride: z.enum(['normal', 'italic']).optional(),
  textCaseOverride: z.enum(['none', 'uppercase', 'lowercase', 'capitalize']).optional(),
  // Phase 4 seeded generative system: deterministic scatter offsets applied in the evaluator.
  generative: z.object({
    seed: z.number().int().min(0).max(999999).default(1),
    instanceIndex: z.number().int().min(0).max(512).default(0),
    spreadPct: z.number().min(0).max(120).default(12),
    mode: z.enum(['scatter', 'ring', 'grid']).default('scatter'),
    gridCols: z.number().int().min(1).max(32).default(4),
  }).optional(),
  // Phase 2c deterministic 2D physics (analytic semi-implicit integration; same code both renderers):
  physics2d: z.object({
    gravityPctPerSec2: z.number().min(-300).max(300).default(60),
    bounce: z.number().min(0).max(0.95).default(0.45),
    friction: z.number().min(0).max(0.99).default(0.02),
    floorYPct: z.number().min(0).max(100).default(92),
    initialVxPctPerSec: z.number().min(-200).max(200).default(0),
    initialVyPctPerSec: z.number().min(-200).max(200).default(0),
    collideFloor: z.boolean().default(true),
    settleEpsilonPctPerSec: z.number().min(0.1).max(50).default(2),
  }).optional(),
  // Milestone B (Phase 5 item 6): unified per-unit kinetic type animation.
  // Absent = legacy entrance behavior unchanged.
  textRangeAnimator: textRangeAnimatorSchema.optional(),
  // Phase 7: deterministic seeded particle burst anchored to this layer (confetti/sparkle).
  particleBurst: z
    .object({
      kind: z.enum(['confetti', 'sparkle']).default('confetti'),
      count: z.number().int().min(1).max(160).default(64),
      startSec: z.number().min(0).max(30).default(0),
      durationSec: z.number().min(0.3).max(6).default(1.8),
      spreadPct: z.number().min(4).max(90).default(32),
      seed: z.number().int().min(0).max(999999).default(1),
    })
    .optional(),
  // Phase 8: rig instance carried by rig_anchor (root), rig_joint (invisible
  // joint anchors) and rig_part layers stamped from a RigDefinition.
  rig: rigInstanceSchema.optional(),
  rigJointId: z.string().max(60).optional(),
  rigPartId: z.string().max(60).optional(),
  rigClipTimeSec: z.number().min(0).max(30).optional(),
  // v0.14.16 · Ink-Story-Shorts: opt-in 2D cut-out billboard rig + per-layer
  // face track. Absent on every existing rig/3D layer => legacy path untouched.
  cutoutRig: cutoutRigSpecSchema.optional(),
  faceRig: rigFaceSchema.optional(),
  // v0.14.20 · Layer 2 parametric 3D character (char3d.ts). Sibling of
  // cutoutRig on rig_anchor layers; absent = legacy paths untouched.
  char3dRig: char3dRigSchema.optional(),
  // v0.14.21 · Layer 2 CustomGlb hero binding (`gltfHeroRig.ts`); honoured
  // only on `kind:'model3d'` + `assembly3d:'CustomGlb'` layers.
  gltfHeroRig: gltfHeroRigSchema.optional(),
  // Pack v1 (v0.14.22 · Skills/Assets/Packs): a layer may reference a Pack
  // asset by `<packId>/<kind>/<assetId>` and store only beat overrides. The
  // hydration pass (`src/packs/hydrateAssetRef.ts`) materializes the asset
  // into native layer fields at render time; absent packs render Smart
  // Placeholders (never a validation failure).
  assetRef: z.string().regex(/^[a-z0-9][a-z0-9-]*\/(group3d|char3d|vector|prop3d|component|cutout|environment|rig2d)\/[a-z0-9][a-z0-9-_]*$/).optional(),
  assetOverrides: assetOverridesSchema.optional(),
  // Phase 10: component instance membership (definition id + source layer id).
  componentId: z.string().max(60).optional(),
  componentSourceId: z.string().max(120).optional(),

  // Kind === 'text'
  text: z.string().max(360).optional(),
  textRole: textRoleSchema.optional(),
  lineHeight: z.number().min(0.7).max(2.4).optional(),
  align: z.enum(['left', 'center', 'right']).default('left'),
  fontSizeMu: z.number().min(1.4).max(18).default(5.4),
  fontWeight: z.number().min(300).max(900).default(700),
  // Ink-Story-Shorts (v0.14.18) · optional glyph outline (caption ink stroke).
  // Absent = no stroke, so every existing text layer renders byte-identically.
  // `textStrokePx` is authored at the 1080-wide master and scales with `mu`.
  textStrokeHex: z.string().max(16).optional(),
  textStrokePx: z.number().min(0).max(20).optional(),
  // Phase A (A1): variable font axis channels. Unset means "use fontWeight / static
  // instance", so every project authored before this shipped decodes unchanged.
  // Resolved by src/fonts/fontAxes.ts into CSS on Stage and the canvas shorthand on export.
  fontAxisWeight: z.number().min(100).max(900).optional(),
  fontAxisWidth: z.number().min(50).max(200).optional(),
  fontAxisSlant: z.number().min(-15).max(15).optional(),
  colorTone: z.enum(['primary', 'secondary', 'accent', 'custom']).default('primary'),
  customColor: z.string().optional(),
  autoContrastOnBeatGround: z.boolean().optional(),
  boxStyle: z.object({
    fill: z.string().max(40).optional(),
    borderColor: z.string().max(40).optional(),
    borderWidthPx: z.number().min(0).max(16).default(1).optional(),
    radiusPx: z.number().min(0).max(999).default(12).optional(),
    paddingXMu: z.number().min(0).max(10).default(1.8).optional(),
    paddingYMu: z.number().min(0).max(10).default(0.9).optional(),
    backdropBlurPx: z.number().min(0).max(32).default(0).optional(),
    hugContent: z.boolean().default(true).optional(),
  }).optional(),

  // Kind === 'metric'
  metricValue: z.string().max(32).optional(),
  metricLabel: z.string().max(80).optional(),
  countUp: z.boolean().default(true),

  // Kind === 'widget'
  widgetKind: cardWidgetKindSchema.optional(),
  widgetTitle: z.string().max(80).optional(),
  widgetData: widgetDataSchema.optional(),
  widgetCornerRadius: z.number().min(0).max(48).optional(),
  widgetPadding: z.number().min(4).max(32).optional(),
  widgetBgColor: z.string().max(40).optional(),
  widgetBorderColor: z.string().max(40).optional(),
  widgetBorderOpacity: z.number().min(0).max(1).optional(),
  widgetAreaFill: z.boolean().optional(),
  widgetArcSpanDeg: z.number().min(90).max(360).optional(),

  // Kind === 'shape'
  shapeKind: shapeKindSchema.optional(),
  fillMode: z.enum(['solid', 'outline', 'glass']).default('solid'),

  // Kind === 'vector' — editable SVG-compatible geometry & live motion modifiers
  vectorPrimitive: vectorPrimitiveSchema.optional(),
  vectorPathData: vectorPathDataSchema.optional(),
  vectorClipPathData: vectorPathDataSchema.optional(),
  vectorFillRule: z.enum(['evenodd', 'nonzero']).default('evenodd'),
  vectorNodeTypes: z.record(z.enum(['corner', 'smooth', 'symmetric'])).refine((nodes) => Object.keys(nodes).length <= 2048 && Object.keys(nodes).every((key) => /^\d+$/.test(key) && Number(key) < 2048), 'Invalid vector node indexes.').default({}),
  /* Phase B (R3.5): per-node keyframes. Each entry nudges one path node by a
     delta that eases in over the beat, so a single corner can lift, sag or
     breathe while the rest of the path holds. Keyed by node index (same
     numbering as `vectorNodeTypes`). Absent = static geometry (legacy). */
  vectorNodeKeys: z
    .record(
      z.object({
        dx: z.number().min(-200).max(200).default(0),
        dy: z.number().min(-200).max(200).default(0),
        dxTo: z.number().min(-200).max(200).optional(),
        dyTo: z.number().min(-200).max(200).optional(),
      })
    )
    .refine(
      (keys) => Object.keys(keys).length <= 256 && Object.keys(keys).every((key) => /^\d+$/.test(key) && Number(key) < 2048),
      'Invalid vector node key indexes.'
    )
    .default({}),
  vectorMaskMode: z.enum(['none', 'clip', 'alpha', 'luminance', 'inverted']).default('none'),
  vectorMaskOpacity: z.number().min(0).max(1).default(1),
  vectorMaskPaint: vectorPaintSchema.default({ color: '#FFFFFF' }),
  vectorSymbolId: z.string().max(120).optional(),
  vectorSymbolSourceId: z.string().max(120).optional(),
  vectorSourceIds: z.array(z.string().max(120)).max(32).default([]),
  vectorViewBox: z.string().max(80).refine((value) => { const n = value.trim().split(/[\s,]+/).map(Number); return n.length === 4 && n.every((v) => Number.isFinite(v) && Math.abs(v) <= 1e6) && n[2] > 0 && n[3] > 0; }, 'Use minX minY width height with positive dimensions.').default('0 0 100 100'),
  vectorFill: vectorPaintSchema.default({}),
  vectorStroke: vectorPaintSchema.default({ kind: 'none' }),
  vectorStrokeWidth: z.number().min(0).max(1000000).default(2),
  vectorNonScalingStroke: z.boolean().optional(),
  vectorStrokeLinecap: z.enum(['butt', 'round', 'square']).default('round'),
  vectorStrokeLinejoin: z.enum(['miter', 'round', 'bevel']).default('round'),
  vectorMiterLimit: z.number().min(1).max(100).default(10),
  vectorDashOffset: z.number().min(-10000).max(10000).default(0),
  vectorDashArray: z.string().max(80).default(''),
  /* Phase B (R3.5): animate the dash offset across the beat, so a dashed path
     can march, flow or draw itself. Absent = static offset (legacy). */
  vectorDashOffsetTo: z.number().min(-10000).max(10000).optional(),
  /* Phase B (R3.5): mask-reveal. The clip path is revealed by a moving edge
     instead of appearing whole. `none` = legacy behaviour. */
  vectorMaskReveal: z.enum(['none', 'left', 'right', 'up', 'down', 'wipe']).default('none'),
  vectorMaskRevealStart: z.number().min(0).max(1).default(0),
  vectorMaskRevealEnd: z.number().min(0).max(1).default(1),
  vectorTrimStart: z.number().min(0).max(1).default(0),
  vectorTrimEnd: z.number().min(0).max(1).default(1),
  vectorTrimAnimated: z.boolean().default(false),
  vectorPoints: z.number().min(3).max(64).default(5),
  vectorInnerRadius: z.number().min(0).max(1).default(0.48),
  vectorCornerRadius: z.number().min(0).max(50).default(0),
  vectorOuterRadius: z.number().min(1).max(49).default(43),
  vectorArcStart: z.number().min(-360).max(360).default(0),
  vectorArcEnd: z.number().min(-360).max(720).default(270),
  vectorTurns: z.number().min(0.25).max(12).default(3),
  vectorWaves: z.number().min(0.25).max(12).default(2),
  vectorAmplitude: z.number().min(0).max(45).default(25),
  vectorRepeaterCopies: z.number().int().min(1).max(128).default(1),
  vectorRepeaterRotation: z.number().min(-360).max(360).default(0),
  vectorRepeaterScale: z.number().min(0.1).max(2).default(1),
  vectorRepeaterOpacityEnd: z.number().min(0).max(1).default(1),
  vectorRoughness: z.number().min(0).max(1).default(0),
  vectorSeed: z.number().int().min(0).max(999999).default(1),
  vectorSemanticParts: z.array(z.string().max(60)).max(80).default([]),
  /* Milestone B (Phase 5 item 10): ordered non-destructive modifier stack. */
  vectorModifiers: z
    .array(vectorModifierSchema)
    .max(8)
    .refine((items) => new Set(items.map((item) => item.id)).size === items.length, 'Modifier IDs must be unique per layer.')
    .default([]),
  /* Phase 6 (C1b): squircle corner smoothing for rect/superellipse-ish
     primitives (`0` = legacy sharp path, byte-identical; `1` = full
     superellipse). Only rect/roundedRectangle/superellipse read it. */
  vectorCornerSmoothing: z.number().min(0).max(1).default(0),
  /* v0.16.0: variable-width stroke profile + deterministic brush grain.
     Absent = legacy uniform stroke (and any legacy strokeTaper on the
     stroke paint still applies). Only read for vector/rig_part layers. */
  vectorStrokeProfile: vectorStrokeProfileSchema.optional(),
  vectorBrush: vectorBrushSchema.optional(),
  /* v0.16.1 (Living 2.5D Phase 2): deformable 2D mesh skinning rig. Only
     meaningful on kind 'rig2d' (consumers gate on the kind); absent = no rig. */
  meshRig2d: meshRig2dSchema.optional(),
  rig2dParamValues: z.record(z.string(), z.number()).optional(),
  rig2dParamKeyframes: z.array(rig2dParamKeyframeSchema).max(512).optional(),
  rig2dParamModifiers: z.array(rig2dParamModifierSchema).max(32).optional(),
  /* Phase 6 (C1b): appearance stacks. Absent/empty = legacy single
     `vectorFill`/`vectorStroke` rendering, byte-identical. When present,
     entries render bottom-to-top (index 0 first) with per-entry opacity. */
  vectorFills: z.array(vectorPaintSchema).max(8).optional(),
  vectorStrokes: z.array(vectorPaintSchema).max(8).optional(),
  /* Phase 6 (C1b): live paint effects. Absent = no filter, legacy markup.
     Bounded params; SVG filter + canvas shadowBlur equivalents. */
  vectorOuterGlow: z
    .object({
      color: vectorColorSchema.default('#FFFFFF'),
      blur: z.number().min(0).max(24).default(8),
      opacity: z.number().min(0).max(1).default(0.5),
    })
    .optional(),
  vectorInnerShadow: z
    .object({
      color: vectorColorSchema.default('#000000'),
      blur: z.number().min(0).max(24).default(6),
      opacity: z.number().min(0).max(1).default(0.5),
      offsetX: z.number().min(-24).max(24).default(0),
      offsetY: z.number().min(-24).max(24).default(2),
    })
    .optional(),

  // Kind === 'logo'
  logoDataUrl: z.string().optional(),
  logoAspectRatio: z.number().min(0.05).max(20).optional(),
  logoCaption: z.string().max(80).optional(),

  // Kind === 'media' (placeholders, uploaded or URL-loaded pictures, GIFs & videos)
  mediaKind: mediaKindSchema.default('placeholder'),
  mediaUrl: z.string().max(12000000).optional(),
  placeholderLabel: z.string().max(80).default('Media Slot'),
  description: z.string().max(400).optional(),
  mediaShape: mediaShapeSchema.default('rounded'),
  mediaCornerRadius: z.number().min(0).max(120).default(16),
  mediaFit: mediaFitSchema.default('cover'),
  mediaAspectRatio: mediaAspectRatioSchema.default('auto'),
  mediaZoom: z.number().min(0.5).max(3).default(1),
  mediaOffsetX: z.number().min(-50).max(50).default(0),
  mediaOffsetY: z.number().min(-50).max(50).default(0),
  mediaLoop: z.boolean().default(true),
  mediaMuted: z.boolean().default(true),
  mediaTrimStartSec: z.number().min(0).max(600).default(0),
  mediaPlaybackRate: z.number().min(0.25).max(4).default(1),
  mediaClipPathData: z.string().max(4000).optional(),

  // Foreground 3D: uploaded GLB, deterministic parametric primitive, or instanced voxel swarm.
  // Extrude3D / Lathe3D / Tube3D are bounded parametric geometry (alien-3D roadmap, Phase 3).
  assembly3d: assembly3dSchema.optional(),
  /* Phase C (R5.1): Text3D — real extruded type in the 3D scene. The glyph
     outline comes from the browser's font engine, so 3D text matches 2D text. */
  text3dString: z.string().max(48).optional(),
  text3dFontFamily: z.string().max(120).optional(),
  text3dFontSize: z.number().min(16).max(400).default(120),
  thingInstance: thingInstanceSchema.optional(),
  partTemplates3d: z.record(z.string().min(1).max(60), group3dPartTemplateSchema).optional(),
  parts3d: z.array(group3dPartSchema).min(1).max(256).optional(),
  /* Phase C (R5.8): explode a Group3D. Every part slides outward from the group
     centre by `distance` times its own direction, eased over the beat. */
  explode3d: z
    .object({
      distance: z.number().min(0).max(3).default(0.6),
      startProgress: z.number().min(0).max(1).default(0),
      endProgress: z.number().min(0).max(1).default(1),
    })
    .optional(),
  shaderPreset: z.enum(['liquidChrome', 'liquidGlass', 'volumetricAurora', 'flutedGlass', 'causticsField', 'sdfMetaballs', 'particleRibbon', 'custom']).optional(),
  customVertexShader: z.string().max(4000).optional(),
  customFragmentShader: z.string().max(4000).optional(),
  shaderIntensity: z.number().min(0).max(2).default(1).optional(),
  shaderSpeed: z.number().min(0).max(3).default(1).optional(),
  // World engine Phase B: scene preset name (e.g. "forest.dawn") for Scene3D. Bad values fall back, never fail import.
  scene: z.string().max(64).optional().catch(undefined),
  // World engine: semantic asset name (e.g. "fruit.apple") and its params (seed, color, scale, ... inside params).
  // Each field falls back on bad input (.catch) so an import never fails on a bad asset value.
  asset: z.string().max(200).optional().catch(undefined),
  params: z.record(z.string(), z.unknown()).optional().catch(undefined),
  material3d: material3dPresetSchema.default(DEFAULT_MATERIAL3D_PRESET),
  rot3dX: z.number().min(-180).max(180).default(0),
  rot3dY: z.number().min(-180).max(180).default(0),
  // Phase 2b 2.5D channels (single definitions; keyframeable):
  rot3dZ: z.number().min(-180).max(180).default(0),
  zDepth: z.number().min(-240).max(240).default(0),
  perspectivePx: z.number().min(120).max(4000).default(960),
  spinSpeed: z.number().min(-3).max(3).default(0),
  // Macro 3D (v0.13.5): exploded-assembly progress on model3d layers (keyframeable).
  explodeProgress: z.number().min(0).max(1).optional(),
  castShadow3d: z.boolean().default(true),
  // Phase 2c 3D fidelity (absent = legacy 1.06 exposure / 2.15 key):
  exposure3d: z.number().min(0.4).max(2.2).optional(),
  keyLightIntensity3d: z.number().min(0).max(5).optional(),
  shadowSoftness3d: z.number().min(1).max(12).optional(),
  glbDataUrl: z.string().optional(),
  // Macro 3D Phase 2 (v0.13.6): deterministic GLB clip scrubbing + per-node overrides.
  glbClipName: z.string().max(120).optional(),
  glbClipIndex: z.number().int().min(0).max(63).optional(),
  glbClipProgress: z.number().min(0).max(1).optional(),
  glbClipMode: z.enum(['keyframed', 'playOnce', 'loop', 'pingPong']).optional(),
  glbClipSpeed: z.number().min(-4).max(4).optional(),
  glbNodeOverrides: z.array(glbNodeOverrideSchema).max(64).optional(),
  primitiveShape: primitive3dShapeSchema.default('roundedCube'),
  knotP: z.number().int().min(1).max(12).default(2),
  knotQ: z.number().int().min(1).max(12).default(3),
  envPreset: envPresetSchema.optional(),
  envIntensity: z.number().min(0).max(2).optional(),
  envBounceColor: hexColorSchema.optional(),
  envBounceIntensity: z.number().min(0).max(2).optional(),
  primitiveColor: hexColorSchema.default(DEFAULT_PRIMITIVE_3D_COLOR),
  bevelRadius: z.number().min(0).max(0.6).default(0.14),
  emissiveColor: hexColorSchema.default('#000000'),
  emissiveIntensity: z.number().min(0).max(2).default(0),
  transmission: z.number().min(0).max(1).default(0),
  tipFade: z.number().min(0).max(1).default(0),
  alphaMaskSvgPath: z.string().max(4000).optional(),
  surfaceRelief: surfaceReliefSchema.optional(),
  surfaceGradient: surfaceGradientSchema.optional(),
  surfaceMap: surfaceMapSchema.optional(),
  pbr: pbrOverridesSchema.optional(),
  deform3d: deform3dSchema.optional(),
  faceDecals: z.record(primitive3dFaceSchema, primitive3dFaceDecalSchema).refine((faces) => Object.keys(faces).length <= 6, 'At most six face decals are supported.').default({}),
  swarmFormation: z.enum(['wave', 'vortex', 'grid', 'sphere', 'explode', 'coalesceToTarget', 'physicsSettle', 'spiral', 'lissajous']).default('wave'),
  particleCount: z.number().int().min(1).max(100000).default(96),
  // Blueprint R5 / Phase 4: `massive` lifts the swarm cap from 300 to 100,000 instanced particles. It is
  // CPU instancing, not GPU compute: per-frame cost grows with the count, and it disables shadow casting.
  // The physics bake stays at 300.
  particleTier: z.enum(['standard', 'massive']).default('standard'),
  particleShape3d: z.enum(['cube', 'sphere', 'coin', 'dot']).default('cube'),
  particleSize: z.number().min(0.004).max(0.15).default(0.025),
  particlePalette: z.array(hexColorSchema).min(1).max(8).default([...DEFAULT_VOXEL_PARTICLE_PALETTE]),
  swarmSource: z.enum(['primitive', 'Extrude3D', 'Sheet3D', 'Lathe3D', 'Tube3D', 'CSG3D', 'Text3D', 'Group3D', 'earthContinents']).default('primitive'),
  pointSamplingMode: z.enum(['auto', 'lattice', 'poisson', 'random']).default('auto'),
  pointOpacity: z.number().min(0).max(1).default(1),
  pointFresnelBoost: z.number().min(0).max(2).default(0.35),
  edgeEmphasis: z.number().min(0).max(1).default(0),
  earthSilhouetteDots: z.boolean().default(false),
  colorGradient: swarmColorGradientSchema.optional(),
  depthFade: z.number().min(0).max(1).default(0),
  backfaceOpacity: z.number().min(0).max(1).default(1),
  swarmTargetShape: primitive3dShapeSchema.default('roundedCube'),
  formationProgress: z.number().min(0).max(1).default(0),
  materialGraph: materialGraphSchema.optional(),
  // Alien-3D Phase 3 (SplinePath3D): an object rides a centripetal Catmull-Rom curve in its own 3D frame.
  // Progress is layer-local time over `splinePath3dDurationSec`, so seeks and export are deterministic.
  // v0.15.02: world-meter bounds (x/z ±500 m, y ±100 m) + up to 32
  // waypoints. Legacy stageNormalized docs are unaffected (authored points
  // sit far inside these bounds); on worldMeters beats this is the road
  // network the actor actually walks.
  splinePath3dPoints: z.array(z.object({
    x: z.number().min(-500).max(500),
    y: z.number().min(-100).max(100),
    z: z.number().min(-500).max(500),
  })).min(2).max(32).optional(),
  splinePath3dDurationSec: z.number().min(0.5).max(30).default(4),
  // v0.15.0 Phase 0 (§B.1/B.2/B.3): shared world-space meters for model3d
  // layers inside a `worldMeters` beat. All optional; absent = legacy
  // stage-normalized placement untouched.
  worldPosition: z.tuple([z.number().min(-500).max(500), z.number().min(-100).max(100), z.number().min(-500).max(500)]).optional(),
  worldScaleMeters: z.number().min(0.01).max(1000).optional(),
  // v0.17 PR1: explicit resolved-stage visibility. The pure stage compiler
  // (src/stage/stageEntities.ts) drops `visible: false` layers from the
  // rendered beat on Stage AND Export identically (authored doc untouched);
  // `setVisible` stage deltas write this field. Absent = visible (legacy).
  visible: z.boolean().optional(),
  // v0.17 PR1 (Pillar 6): declarative spatial anchor resolved by the stage
  // compiler against canonical authored AABBs before rendering.
  spatialAnchor: spatialAnchorSchema.optional(),
  // v0.17 PR1 (Pillar 5A): animated cutaway contract; clipping renderer PR2.
  cutaway3d: cutaway3dSchema.optional(),
  // v0.17 PR1 (Pillar 4 schemas; evaluator PR4): reusable action clips and
  // the sequenced action timeline applied to this layer.
  actionClips: z.array(actionClipSchema).max(24).optional(),
  actionSequence: z.array(actionStepSchema).max(32).optional(),
  // v0.17 PR4 (Pillar 5B): seeded instanced FX emitters + surface decals
  // hosted by this layer (evaluators/sync in fxEmitter3d.ts/surfaceDecal3d.ts).
  fxEmitters3d: z.array(fxEmitter3dSchema).max(16).optional(),
  surfaceDecals3d: z.array(surfaceDecal3dSchema).max(16).optional(),
  // v0.17 PR2 (Pillar 2): layer-level shading mode / cel config / edge
  // outline (crease/hull/screenEdge) / OKLab material keyframes.
  shadingMode: shadingModeSchema.optional(),
  celConfig: celShadingConfigSchema.optional(),
  edgeStyle: edgeStyleSchema.optional(),
  materialKeyframes: z.array(materialKeyframeSchema).max(16).optional(),
  // v0.17 PR3 (Pillar 3): 2D<->3D fusion attachments.
  pinTo3d: pinTo3dSchema.optional(),
  worldPlane3d: worldPlane3dSchema.optional(),
  groundSnap: groundSnapModeSchema.optional(),
  groundOffsetM: z.number().min(-5).max(5).optional(),
  splinePath3dOrient: z.object({
    mode: splinePath3dOrientModeSchema.default('none'),
    yawOffsetDeg: z.number().min(-180).max(180).default(0),
    bankGain: z.number().min(0).max(1).default(0),
    smoothingSec: z.number().min(0).max(0.5).default(0.08),
  }).optional(),
  walkDriver3d: z.object({
    enabled: z.boolean().default(true),
    strideLengthM: z.number().min(0.1).max(10).optional(),
    legSwingDeg: z.number().min(0).max(65).default(28),
    armSwingDeg: z.number().min(0).max(65).default(20),
    pelvisBobM: z.number().min(0).max(0.25).default(0.03),
    settleIdleSec: z.number().min(0.05).max(1.5).default(0.25),
    joints: z.object({
      legL: z.string().max(60),
      legR: z.string().max(60),
      armL: z.string().max(60).optional(),
      armR: z.string().max(60).optional(),
      head: z.string().max(60).optional(),
      accessoryBounce: z.string().max(60).optional(),
      // v0.17 PR4 (Pillar 4): multi-gait rigging. Omitted gait = legacy biped.
      gait: gaitKindSchema.default('biped'),
      rearLegL: z.string().max(60).optional(),
      rearLegR: z.string().max(60).optional(),
      wheelIds: z.array(z.string().max(60)).max(8).optional(),
    }).optional(),
  }).optional(),
  collider: colliderKindSchema.optional(),
  colliderPaddingM: z.number().min(0).max(2).optional(),
  actorCollision: z.object({
    mode: actorCollisionModeSchema.default('warn'),
    radiusM: z.number().min(0.05).max(5).optional(),
    heightM: z.number().min(0.1).max(10).optional(),
    stepHeightM: z.number().min(0).max(1.5).default(0.28),
  }).optional(),
  // Parametric geometry inputs (only the ones matching `assembly3d` are read).
  geometryPathData: geometryPathDataSchema.optional(),
  extrudeDepth: z.number().min(0).max(2).default(0.25),
  bevelSize: z.number().min(0).max(0.4).optional(),
  bevelThickness: z.number().min(0).max(0.4).optional(),
  bevelSegments: z.number().int().min(1).max(12).optional(),
  subdivisions: z.number().int().min(0).max(4).optional(),
  latheProfile: z.array(z.object({ r: z.number().min(0).max(2), y: z.number().min(-2).max(2) })).min(2).max(64).optional(),
  tubePoints: z.array(z.object({ x: z.number().min(-3).max(3), y: z.number().min(-3).max(3), z: z.number().min(-3).max(3) })).min(2).max(128).optional(),
  tubeRadius: z.number().min(0.005).max(0.5).default(0.06),
  tubeTaper: z.number().min(0).max(1).default(0),
  // World engine H: layers in the same beat with the same frameId share one centre and scale (tentacles around a bell).
  frameId: z.string().min(1).max(40).regex(/^[A-Za-z0-9_-]+$/).optional(),
  // ParametricScript3D (v0.14.1 / Wave 2, spec 2.1): compact pipe-DSL source
  // compiled in the lazy parametric Worker into a named-node scene graph.
  // Only read when assembly3d === 'ParametricScript3D'; metres/Z-up/degrees.
  parametricScript3d: z.string().min(1).max(40000).optional(),
  // CSG3D (alien-3D roadmap): boolean of two fixed primitives. Only read when assembly3d is CSG3D.
  csgOperation: z.enum(['union', 'subtract', 'intersect']).optional(),
  csgBaseShape: z.enum(['box', 'sphere', 'cylinder', 'torus']).default('box'),
  csgToolShape: z.enum(['box', 'sphere', 'cylinder', 'torus']).default('sphere'),
  csgToolOffset: z.tuple([z.number().min(-0.6).max(0.6), z.number().min(-0.6).max(0.6), z.number().min(-0.6).max(0.6)]).default([0.35, 0.2, 0]),
  csgToolScale: z.number().min(0.2).max(1.2).default(0.8),
  geometrySegments: z.number().int().min(8).max(128).default(32),

  // Layer effects (Stage: CSS filter/drop-shadow/backdrop-filter; export: Canvas2D equivalents).
  shadow: layerShadowSchema.optional(),
  blurPx: z.number().min(0).max(60).default(0),
  backdropBlurPx: z.number().min(0).max(40).default(0),
  glassmorphic: glassmorphicSchema.optional(),
  // Deterministic 2D particle emitter config when kind === 'shape' && shapeKind === 'particleBurst'.
  particleConfig: z.object({
    preset: z.enum(['dustPuff', 'confettiPop', 'sparkRing', 'ambientMotes']).default('confettiPop'),
    count: z.number().int().min(4).max(80).default(24),
    seed: z.number().int().min(0).max(99999).default(7),
    spread: z.number().min(0.2).max(2.5).default(1),
    triggerAtPct: z.number().min(0).max(1).default(0.08),
    gravity: z.number().min(-1).max(1).default(0.25),
    colors: z.array(hexColorSchema).min(1).max(8).optional(),
    sizeScale: z.number().min(0.5).max(3).default(1),
  }).optional(),
  blendMode: layerBlendModeSchema.default('normal'),
  /* Phase 6 (C2a): optional track matte + matte-source visibility. Absent =
     legacy rendering, byte-identical. Set `hideMatteSource` on the source layer
     to hide it from normal rendering (default false keeps it visible). */
  trackMatte: trackMatteSchema.optional(),
  hideMatteSource: z.boolean().default(false),
  /* Phase 6 (C2a): only read when `kind === 'adjustment'`. Grades the
     below-composite; absent = identity (no-op adjustment layer). */
  adjustment: adjustmentParamsSchema.optional(),
  /* Milestone B (Phase 5 item 9): design-selection bounding-box & corner
     registration marks. `none` (default) preserves legacy output. */
  frameDecoration: z.enum(['none', 'selectionHandles', 'cornerRegistrationDots', 'crosshairTicks']).default('none'),
  /* Milestone B (Phase 5 item 9): deterministic reveal overlay. `none`
     (default) preserves legacy output; both modes share seeded geometry
     between Stage and export. */
  revealEffect: z.enum(['none', 'thermalDiffusion', 'convergeField']).default('none'),
  revealSeed: z.number().int().min(0).max(999999).default(1),
  // Optional cubic-bezier easing override [x1, y1, x2, y2] for entrances (CSS-style control points).
  easingBezier: easingBezierSchema.optional(),
  spring: springSpecSchema.optional(),
  /** Phase 2a: deterministic 2D velocity motion blur (Stage = Export). */
  motionBlur: z.object({ enabled: z.boolean().default(false), shutterAngleDeg: z.number().min(0).max(360).default(180), samples: z.number().int().min(4).max(16).default(8) }).optional(),
  // Sub-beat state machine (see layerStateSchema). Evaluated in the shared motion evaluator.
  states: z.array(layerStateSchema).max(8).default([]),
  // Musical timing: beats are converted to seconds from doc.audio.bpm during normalization.
  // `delayBeats`, when set, is the authoritative start and writes `inSec`.
  delayBeats: z.number().min(0).max(64).optional(),
  // Typewriter caret style and colour (defaults keep the legacy bar caret in accent colour).
  cursorStyle: z.enum(['bar', 'block', 'underscore']).default('bar'),
  cursorColor: hexColorSchema.optional(),
  // Metric roll style: `slotBlur` blurs digits while they roll and snaps them sharp at the end.
  rollStyle: z.enum(['linear', 'slotBlur']).default('linear'),

  // Kind === 'icon' — registry slug, e.g. `lucide:send`, `brand:solana`, `ticker:SOL`.
  iconSlug: z.string().max(60).optional(),

  // Kind === 'duplicator' — bounded item distribution (grid, radial, orbitRing, masonryGrid, or sphere3D).
  duplicatorDistribution: z.enum(['grid', 'radial', 'sphere3D', 'orbitRing', 'masonryGrid', 'path']).default('grid'),
  /* Phase H (engine frontier): path-following distribution. Items are arc-length-spaced along the named sibling
     vector layer's path (via its vectorViewBox). `duplicatorPathLoop` closes the loop; `duplicatorPathOrient`
     rotates each item to the path tangent. Absent path layer = grid fallback (never a throw). */
  duplicatorPathLayerId: z.string().min(1).max(120).optional(),
  duplicatorPathLoop: z.boolean().default(false),
  duplicatorPathOrient: z.boolean().default(false),
  duplicatorItems: z.array(duplicatorItemSchema).max(60).default([]),
  duplicatorColumns: z.number().int().min(1).max(12).default(5),
  duplicatorRadiusPct: z.number().min(2).max(48).default(28),
  duplicatorItemSizePct: z.number().min(1).max(20).default(7),
  duplicatorOrbitSpeed: z.number().min(-2).max(2).default(0.3),
  duplicatorDepthBlur: z.boolean().default(true),
  /* Milestone B (Phase 5 item 9): elliptical orbitRing. Absent = legacy circular
     ring driven by `duplicatorOrbitSpeed` (turns/sec). When
     `orbitAngularSpeedDegPerSec` is set it takes precedence (deg/sec);
     `radiusXPct`/`radiusYPct` override `duplicatorRadiusPct` per axis. */
  orbitAngularSpeedDegPerSec: z.number().min(-720).max(720).optional(),
  radiusXPct: z.number().min(2).max(48).optional(),
  radiusYPct: z.number().min(2).max(48).optional(),

  // Kind === 'cursor' — glides from its own position to a target layer and clicks.
  cursorTargetLayerId: z.string().min(1).max(120).optional(),
  cursorArriveSec: z.number().min(0).max(30).default(0.8),
  cursorClick: z.boolean().default(true),
  // Milestone B (Phase 5 item 4): waypoint choreography replaces the single
  // glide when present (evaluated deterministically in primitives.ts).
  cursorChoreography: cursorChoreographySchema.optional(),

  // Kind === 'connector' — auto-routed line between two layer centres with optional pulse.
  connectorFromLayerId: z.string().min(1).max(120).optional(),
  connectorToLayerId: z.string().min(1).max(120).optional(),
  connectorPulse: z.boolean().default(true),
  connectorWidthPx: z.number().min(1).max(12).default(3),

  // Milestone A: Smart Replaceable Media Slots & Skill Component Hydration
  isReplaceableSlot: z.boolean().optional(),
  componentRef: z.string().max(120).optional(),
  colorMode: z.enum(['auto', 'light', 'dark']).optional(),
  componentSlots: z.record(z.string(), z.string()).optional(),
  slotValues: z.record(z.string(), z.string()).optional(),
  overrides: z.record(z.string(), z.unknown()).optional(),
  vectorMacro: z.enum(VECTOR_MACROS).optional(),
  vectorMacroParams: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
  slots: z.record(z.string(), z.string()).optional(),

  // Milestone B (Phase 4): Roving Keyframes, Time Remap & Deterministic Safe Expressions
  rovingKeyframes: z.boolean().optional(),
  timeRemap: z
    .object({
      speed: z.number().min(0).max(4).default(1),
      freezeAtSec: z.number().min(0).max(60).optional(),
      posterizeFps: z.number().min(0).max(60).optional(),
    })
    .optional(),
  expressions: z
    .array(
      z.object({
        id: z.string().min(1).max(60),
        channel: z.string().min(1).max(40),
        expression: z.string().min(1).max(200),
        enabled: z.boolean().default(true),
      })
    )
    .max(12)
    .optional(),
});
export type StageLayer = z.infer<typeof stageLayerSchema>;

/* v0.17 PR1 (Pillar 1): persistent stage entities + additive beat deltas.
   A stage entity declares ONE layer once at doc level (any valid model3d /
   vector / rig2d / assetRef layer) with an optional beatRange; beats compose
   it back in through the pure compiler `resolveBeatStageLayers`
   (src/stage/stageEntities.ts) instead of copy-pasting layers per beat.
   `stageDeltas` mutate the RESOLVED set for their beat only (clone-on-write;
   authored entities/beats are never modified). */
export const stageEntitySchema = z.object({
  id: z.string().min(1).max(80),
  beatRange: z.tuple([z.number().int().min(0), z.number().int().min(0)]).optional(),
  layer: stageLayerSchema,
}).superRefine((entity, ctx) => {
  if (entity.beatRange && entity.beatRange[1] < entity.beatRange[0]) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['beatRange'], message: 'stageEntity beatRange end must be >= start.' });
  }
});
export type StageEntity = z.infer<typeof stageEntitySchema>;

export const stageDeltaOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('setVisible'), targetId: z.string(), partId: z.string().optional(), visible: z.boolean() }),
  z.object({ op: z.literal('addParts'), targetId: z.string(), parts: z.array(group3dPartSchema).min(1).max(64) }),
  z.object({ op: z.literal('removeParts'), targetId: z.string(), partIds: z.array(z.string()).min(1).max(64) }),
  z.object({
    op: z.literal('setMaterial'),
    targetId: z.string(),
    partId: z.string().optional(),
    colorHex: hexColorSchema.optional(),
    emissiveColorHex: hexColorSchema.optional(),
    emissiveIntensity: z.number().min(0).max(10).optional(),
    opacity: z.number().min(0).max(1).optional(),
    roughness: z.number().min(0).max(1).optional(),
    metalness: z.number().min(0).max(1).optional(),
    transmission: z.number().min(0).max(1).optional(),
  }),
  z.object({ op: z.literal('setAssetOverride'), targetId: z.string(), overrides: z.record(z.unknown()) }),
  z.object({ op: z.literal('setCutaway'), targetId: z.string(), cutaway: cutaway3dSchema }),
  z.object({ op: z.literal('queueActions'), targetId: z.string(), actions: z.array(actionStepSchema).min(1).max(16) }),
  z.object({ op: z.literal('snapTo'), targetId: z.string(), partId: z.string().optional(), anchor: spatialAnchorSchema }),
]);
export type StageDeltaOp = z.infer<typeof stageDeltaOpSchema>;

/** Macro 3D (v0.13.5): a target reference resolves to a layer (and optional part) at evaluation time. */
export const cameraTargetRefSchema = z.object({
  layerId: z.string().min(1).max(60),
  partId: z.string().min(1).max(60).optional(),
  offset: z.tuple([z.number().min(-6).max(6), z.number().min(-6).max(6), z.number().min(-6).max(6)]).optional(),
});
export type CameraTargetRef = z.infer<typeof cameraTargetRefSchema>;

/**
 * v0.14.12 (Addendum 4): the FULL camera-target schema — `cameraTargetRefSchema`
 * plus the causal `lagSec` lookback documented in §2.2 / project-json-spec.
 *
 * The beat-level `camera.lookAtTarget`/`focusTarget` already extended the base
 * schema with `lagSec`, but `cameraStopSchema` used the bare base schema, so
 * `camera.splineStops[].focusTarget.lagSec` was stripped by the Zod parse on
 * every import even though the docs promise it. Both sites now share THIS.
 */
export const cameraTargetRefWithLagSchema = cameraTargetRefSchema.extend({
  lagSec: z.number().min(0).max(0.5).optional(),
});
export type CameraTargetRefWithLag = z.infer<typeof cameraTargetRefWithLagSchema>;

/**
 * Wave 3C (CameraRig v2 §3.3): semantic auto-framing — aim the camera at a
 * named layer/part from an azimuth/elevation so the subject fills `fillPct`
 * of the frame (bounding-sphere fit, no authoring of camera positions).
 */
export const frameTargetSchema = z.object({
  layerId: z.string().min(1).max(60),
  partId: z.string().min(1).max(60).optional(),
  fillPct: z.number().min(0.3).max(0.95).optional(),
  azimuthDeg: z.number().min(-180).max(180),
  elevationDeg: z.number().min(-89).max(89),
  rollDeg: z.number().min(-45).max(45).optional(),
});
export type FrameTarget = z.infer<typeof frameTargetSchema>;

/** Wave 3C §3.5: deterministic seeded 6-DOF handheld micro-drift. */
export const handheldRigSchema = z.object({
  intensity: z.number().min(0).max(1),
  frequency: z.number().min(0.1).max(8).optional(),
  seed: z.number().int().min(0).max(999999).optional(),
});
export type HandheldRig = z.infer<typeof handheldRigSchema>;

/** Macro 3D (v0.13.5): one timed spline stop (2-16 per path). `atPct` must strictly increase. */
export const cameraStopSchema = z.object({
  atPct: z.number().min(0).max(1),
  position: z.object({
    x: z.number().min(-500).max(500),
    y: z.number().min(-500).max(500),
    z: z.number().min(-500).max(500),
  }),
  lookAt: z.object({
    x: z.number().min(-500).max(500),
    y: z.number().min(-500).max(500),
    z: z.number().min(-500).max(500),
  }).optional(),
  lookAtTarget: cameraTargetRefWithLagSchema.optional(),
  focusTarget: cameraTargetRefWithLagSchema.optional(),
  /** Wave 3C §3.3: per-stop semantic auto-framing (wins over authored lookAt). */
  frameTarget: frameTargetSchema.optional(),
  focalLengthMm: z.number().min(16).max(200).optional(),
  rollDeg: z.number().min(-45).max(45).optional(),
  aperture: z.number().min(1.2).max(16).optional(),
  dof: z.number().min(0).max(1).optional(),
  focusDistance: z.number().min(0).max(1).optional(),
  easing: layerEasingSchema.optional(),
  bezier: easingBezierSchema.optional(),
});
export type CameraStop = z.infer<typeof cameraStopSchema>;

/** Validates a stop list: strictly increasing atPct (bounds already enforced by the schema). */
export function cameraStopListIssue(stops: ReadonlyArray<{ atPct: number }>): string | undefined {
  for (let i = 1; i < stops.length; i++) {
    if (stops[i].atPct <= stops[i - 1].atPct) return `splineStops atPct must strictly increase (stop ${i} is not after stop ${i - 1}).`;
  }
  return undefined;
}

/** Camera 2.0: within-beat moves in the pro model (push/pull/pan/tilt/orbit/handheld/dolly-zoom). */
export const cameraMoveSchema = z.enum(['static', 'pushIn', 'pullOut', 'panLeft', 'panRight', 'tiltUp', 'tiltDown', 'orbitLeft', 'orbitRight', 'handheld', 'dollyZoom']);
export type CameraMove = z.infer<typeof cameraMoveSchema>;

// Ink-Story-Shorts (v0.14.16): named travelling moves compiled into the SAME
// CameraStop[] list the unified sampleCameraStops pipeline already consumes —
// never a second camera system. `beat.camera.splineStops` always wins over this.
export const cameraMovePresetSchema = z.enum([
  'ORBIT',
  'WHIP',
  'PUSH_INTO',
  'LOW_HERO_SYMMETRIC',
  'POINT_PULLBACK_WHIP',
  'SMEAR_WHIP_REVEAL',
  'TOPDOWN_SPIN_ROLL',
  'TOPDOWN_GRAPHIC',
  'CORRIDOR_PUSH_INTO',
  'CRANE_OVER_FOLLOW',
  'FACE_PUSH_TO_EXTREME',
]);
export type CameraMovePreset = z.infer<typeof cameraMovePresetSchema>;

export const cameraRigSchema = z.object({
  preset: cameraAnglePresetSchema.default('gentleDrift'),
  // Alien-3D Phase 5: optional spline camera path (2–8 world-space points). When set, the camera
  // follows a centripetal spline across the beat instead of the orbit pose.
  splinePoints: z.array(z.object({
    x: z.number().min(-500).max(500),
    y: z.number().min(-500).max(500),
    z: z.number().min(-500).max(500),
  })).min(2).max(8).optional(),
  lookAt: z.object({
    x: z.number().min(-500).max(500),
    y: z.number().min(-500).max(500),
    z: z.number().min(-500).max(500),
  }).optional(),
  pitchX: z.number().min(-85).max(85).default(0),
  yawY: z.number().min(-360).max(360).default(0),
  rollZ: z.number().min(-45).max(45).default(0),
  zoom: z.number().min(0.6).max(2.5).default(1),
  dof: z.number().min(0).max(1).default(0.2),
  shutterBlur: z.boolean().default(true),
  locked: z.boolean().default(false),
  // Camera 2.0 (pro model): lens, move, focus. Defaults keep legacy docs identical.
  focalLengthMm: z.number().min(16).max(200).default(35),
  move: cameraMoveSchema.default('static'),
  moveAmount: z.number().min(0).max(1).default(0.5),
  moveEasing: layerEasingSchema.default('easeInOut'),
  focusDistance: z.number().min(0).max(1).default(0.5),
  // Camera 2.1 (Phase 9): rack focus between two layer anchors by stage depth
  // (z). When both are set, focus travels A -> B across focusRackSec; the
  // anchors' z values map into focusDistance space at evaluation time.
  focusAnchorA: z.string().max(120).optional(),
  focusAnchorB: z.string().max(120).optional(),
  focusRackSec: z.number().min(0).max(30).optional(),
  aperture: z.number().min(1.2).max(16).default(8),
  // Milestone B (Phase 5 item 4): beat-level master switch for cursor
  // follow-zoom. Off by default; per-waypoint `zoom` overrides
  // choreography `autoZoom`, which overrides this flag. Bounded/subtle.
  cursorFollowZoom: z.object({
    enabled: z.boolean().default(false),
    amount: z.number().min(0).max(0.6).default(0.18),
    focusRadiusPct: z.number().min(4).max(40).default(14),
  }).optional(),
  // Camera 2.2 (video-shotcraft parity): optional multi-stop 2D/2.5D focus pan-zoom keyframes.
  camera2dPath: z.array(z.object({
    atPct: z.number().min(0).max(1),
    // Wave 3C §3.5 (W3-G6): unbounded 2D/2.5D camera — ±500 pan, 0.35..5 zoom.
    zoom: z.number().min(0.35).max(5).default(1),
    panXPct: z.number().min(-500).max(500).default(0),
    panYPct: z.number().min(-500).max(500).default(0),
    rotYDeg: z.number().min(-24).max(24).default(0),
    /** Pitch (Wave 3C §3.5): 2.5D tilt of the 2D plane. */
    rotXDeg: z.number().min(-45).max(45).optional(),
    /** Roll (Wave 3C §3.5). */
    rotZDeg: z.number().min(-45).max(45).optional(),
    /** Damped follow of a named layer (Wave 3C §3.5). */
    followTarget: z.string().max(120).optional(),
    /* v0.16.0: rack-focus plane interpolated along the path (absent stops
       inherit the beat-level camera2dParallax/dof2d focusZ). */
    focusZ: z.number().min(-240).max(240).optional(),
    easing: layerEasingSchema.default('easeInOut'),
    bezier: easingBezierSchema.optional(),
    spring: springSpecSchema.optional(),
  })).min(2).max(8).optional(),
  /* v0.16.0 (Living 2.5D): Z-coupled multi-plane 2D camera parallax.
     Disabled/absent = legacy uniform camera2dPath for every layer. */
  camera2dParallax: z.object({
    enabled: z.boolean().default(false),
    focusZ: z.number().min(-240).max(240).default(20),
    depthStrength: z.number().min(0).max(4).default(1.0),
    focalLengthMm: z.number().min(18).max(200).default(50),
    preserveRestFraming: z.boolean().default(true),
    tiltParallaxGain: z.number().min(0).max(2).default(0.6),
  }).strict().optional(),
  /* v0.16.0: automatic thin-lens 2D circle-of-confusion bokeh by layer z. */
  dof2d: z.object({
    enabled: z.boolean().default(false),
    focusZ: z.number().min(-240).max(240).default(20),
    aperture: z.number().min(1.2).max(22).default(2.8),
    maxBlurPx: z.number().min(0).max(48).default(18),
    nearBlurScale: z.number().min(0).max(2).default(1.2),
    farBlurScale: z.number().min(0).max(2).default(1.0),
  }).strict().optional(),
  // Milestone B (Phase 5 item 5): OneTake C1 spline lookAt + focal companions.
  // Sampled with the same Catmull-Rom progress as `splinePoints` (lookAt) or
  // piecewise-linearly (focalMm); absent = static `lookAt` / `focalLengthMm`.
  splineLookAt: z.array(z.object({
    x: z.number().min(-500).max(500),
    y: z.number().min(-500).max(500),
    z: z.number().min(-500).max(500),
  })).min(2).max(8).optional(),
  splineFocalMm: z.array(z.number().min(16).max(200)).min(2).max(32).optional(),
  // Macro 3D (v0.13.5): near/far planes. Absent = the legacy rig (0.1 / 60);
  // authored values clamp to these bounds and auto-tighten together on macro shots.
  nearPlane: z.number().min(0.002).max(1).optional(),
  farPlane: z.number().min(5).max(2000).optional(),
  // Authoring space for splineStops positions/targets. localToLayer requires spaceLayerId.
  cameraSpace: z.enum(['world', 'localToLayer']).optional(),
  spaceLayerId: z.string().min(1).max(60).optional(),
  spaceInheritRotation: z.boolean().optional(),
  // Live look-at / focus targets (world distance feeds DOF). lagSec blends from the
  // rest pose to the live target across 0..0.5s from the beat start (deterministic).
  lookAtTarget: cameraTargetRefWithLagSchema.optional(),
  focusTarget: cameraTargetRefWithLagSchema.optional(),
  // Macro 3D: timed stops take precedence over splinePoints / splineLookAt / splineFocalMm.
  splineStops: z.array(cameraStopSchema).min(2).max(16).optional(),
  // ---- Wave 3C · CameraRig v2 (one unified pure evaluator) ----
  // Body §3.2: uniform arc-length re-parameterization of splineStops so a
  // multi-stop macro flythrough glides at constant speed instead of braking
  // at every interior waypoint. Legacy docs keep per-segment timing.
  splineTiming: z.enum(['arcLength', 'perSegment']).optional(),
  // Body §3.2: inherit Beat N's exit pose/velocity and C1-blend into this beat.
  inheritFromPreviousBeat: z.boolean().optional(),
  // Aim §3.3: beat-level semantic auto-framing (resolved before interpolation).
  frameTarget: frameTargetSchema.optional(),
  // Aim §3.3: Rule-of-Thirds screen-space composition offset, in stage percent.
  screenOffset: z.tuple([z.number().min(-40).max(40), z.number().min(-40).max(40)]).optional(),
  // Lens §3.4: subtle focus breathing while racking focal length.
  focusBreathing: z.number().min(0).max(1).optional(),
  // Extensions §3.5: deterministic seeded handheld micro-drift.
  handheldRig: handheldRigSchema.optional(),
  // Extensions §3.5: camera-vs-mesh clearance guard behaviour.
  collisionAvoidance: z.enum(['off', 'pushOut']).optional(),
  // Ink-Story-Shorts (v0.14.16): compiled into splineStops ONLY when
  // splineStops is absent (splineStops always wins).
  movePreset: cameraMovePresetSchema.optional(),
});
export type CameraRig = z.infer<typeof cameraRigSchema>;

export const beatRoleSchema = z.enum(['hook', 'premise', 'mechanism', 'rule', 'consequence', 'cta']);
export type BeatRole = z.infer<typeof beatRoleSchema>;

export const beatLayoutSchema = z.enum(['autoReflow', 'solo', 'stack', 'split', 'warning', 'cta']);
export type BeatLayout = z.infer<typeof beatLayoutSchema>;

export const ttsVoiceSchema = z.enum([
  'onyx',
  'nova',
  'alloy',
  'sage',
  'echo',
  'coral',
  'ash',
  'fable',
  'shimmer',
  'aria',
  'brian',
  'emma',
  'ryan',
  'sonia',
  'william',
  'ezinne',
]);
export type TtsVoiceId = z.infer<typeof ttsVoiceSchema>;

export const ttsEngineSchema = z.enum(['auto', 'studioNeural', 'browserSystem', 'byokCloud']);
export type TtsEngineMode = z.infer<typeof ttsEngineSchema>;

export const voiceStyleSchema = z.enum([
  'natural',
  'cinematic',
  'energetic',
  'calm',
  'documentary',
]);
export type VoiceStyle = z.infer<typeof voiceStyleSchema>;

// Blueprint Pillar 2 / R3: nested components with override slots (expansion lives in types/componentInstances.ts).
export const componentSlotSchema = z.object({
  id: z.string().min(1).max(40),
  layerId: z.string().min(1).max(120),
  field: z.enum([
    'text',
    'customColor',
    'primitiveColor',
    'emissiveColor',
    'emissiveIntensity',
    'material3d',
    'opacity',
    'rotationDeg',
    'z',
    'widthPct',
    'spinSpeed',
    'deform3d',
    'loopMotion',
    'entranceDelaySec',
  ]),
});
export const componentOverrideSchema = z.object({
  text: z.string().max(360).optional(),
  customColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  primitiveColor: hexColorSchema.optional(),
  emissiveColor: hexColorSchema.optional(),
  emissiveIntensity: z.number().min(0).max(2).optional(),
  material3d: material3dPresetSchema.optional(),
  opacity: z.number().min(0).max(1).optional(),
  rotationDeg: z.number().min(-360).max(360).optional(),
  z: z.number().min(-240).max(240).optional(),
  widthPct: z.number().min(2).max(96).optional(),
  spinSpeed: z.number().min(-3).max(3).optional(),
  deform3d: deform3dSchema.optional(),
  loopMotion: layerLoopMotionSchema.optional(),
  entranceDelaySec: z.number().min(0).max(12).optional(),
  /* v0.16.1 (Living 2.5D Phase 2): rig2d asset overrides (Pack v1.1).
     `pose` names a posePresets/expressionPresets entry; values merge over
     authored rig2dParamValues at render time. */
  pose: z.string().max(64).optional(),
  colorSlots: z.record(z.string(), hexColorSchema).optional(),
  rig2dParamValues: z.record(z.string(), z.number()).optional(),
});
export const componentInstanceSchema = z.object({
  id: z.string().min(1).max(60),
  componentId: z.string().min(1).max(60),
  x: z.number().min(-30).max(130).default(50),
  y: z.number().min(-30).max(130).default(50),
  scale: z.number().min(0.2).max(3).default(1),
  // Keys: a slot id, or "<nestedInstanceId>/<slotId>" for a slot inside a nested instance.
  overrides: z.record(z.string().min(1).max(120), componentOverrideSchema).optional(),
});
// Extends the Phase 10 componentDefinitions record (save/stamp/replace) with optional nested instances and slots.
export const componentDefinitionSchema = z.object({
  id: z.string().min(1).max(60),
  name: z.string().min(1).max(80),
  layers: z.array(stageLayerSchema).max(64),
  updatedAt: z.number().default(0),
  instances: z.array(componentInstanceSchema).max(4).optional(),
  slots: z.array(componentSlotSchema).max(16).optional(),
});

export const beatNodeObjectSchema = z.object({
  id: z.string().min(1),
  role: beatRoleSchema.default('premise'),
  durationSec: z.number().min(1.0).max(30.0).default(3.2),
  // Musical duration: converted to durationSec from doc.audio.bpm during normalization.
  durationBeats: z.number().min(0.25).max(128).optional(),
  // Freeform spatial layers (primary M2+ representation)
  layers: z.array(stageLayerSchema).default([]),
  // v0.17 PR1 (Pillar 1): persistent-stage composition. `inheritStage:
  // 'previous'` carries the previous beat's RESOLVED layers forward (so
  // stage deltas accumulate across cuts); `stageDeltas` mutate this beat's
  // resolved set only. Absent = 'none' + no deltas (legacy docs untouched).
  // NOTE: optional() rather than .default('none') — the compiler treats
  // undefined as 'none'; identical runtime semantics without forcing every
  // BeatNode literal in templates/tests to carry the field.
  inheritStage: z.enum(['none', 'previous']).optional(),
  stageDeltas: z.array(stageDeltaOpSchema).max(64).optional(),
  // v0.17 PR2 (Pillar 2): beat-level shading/edge cascade rung
  // (part > layer > beat > Skill lookDev3d > 'pbr'/'none').
  shadingMode: shadingModeSchema.optional(),
  celConfig: celShadingConfigSchema.optional(),
  edgeStyle: edgeStyleSchema.optional(),
  // v0.17 PR4 (Pillar 5B): keyframed world sun clock for this beat; with
  // inheritStage:'previous' an absent clock inherits the previous beat's
  // end-state seamlessly (see worldLightClock.ts).
  worldLightClock: z.array(worldLightClockStopSchema).max(16).optional(),
  // Phase 1 (v0.13): declarative SceneTree AST — compiled to `layers` per
  // orientation by the Semantic Layout Compiler. Additive + optional: legacy
  // MotionDocs (no sceneTree) are untouched.
  sceneTree: z.unknown().optional(),
  foregroundSplitZ: z.number().min(-240).max(240).optional(),
  /* v0.16.2 (Living 2.5D Phase 3): group-level cel-lighting passes (max 4).
     Absent/empty = unlit beat, legacy compositing untouched. */
  lighting2d: z.array(sceneLighting2dPassSchema).max(4).optional(),
  // v0.15.0 Phase 0 (§B.1): shared world-meters space. Absent =
  // 'stageNormalized' (100% backwards-compatible legacy placement).
  coordinateSpace: coordinateSpaceSchema.optional(),
  worldFloorY: z.number().min(-100).max(100).optional(),
  // Blueprint R3: component instances, expanded into layers by normalizeMotionDoc.
  componentInstances: z.array(componentInstanceSchema).max(24).optional(),
  // Editor-only beat name; never rendered as Stage content.
  displayName: z.string().max(120).default(''),
  // Legacy M1 compatibility fields (auto-migrated if layers is absent)
  headline: z.string().max(240).default(''),
  voiceoverLine: z.string().max(320).default(''),
  voiceoverAudioDataUrl: z.string().optional(),
  voiceoverDurationSec: z.number().min(0).max(60).optional(),
  voiceoverClipSig: z.string().max(180).optional(),
  visualDurationSec: z.number().min(0.8).max(30.0).optional(),
  visualDurationLocked: z.boolean().optional(),
  voiceoverDeliveryNote: z.string().max(120).optional(),
  beatVoice: ttsVoiceSchema.optional(),
  calloutPill: z.string().max(90).optional(),
  metricValue: z.string().max(32).optional(),
  metricLabel: z.string().max(64).optional(),
  layout: beatLayoutSchema.default('autoReflow'),
  plateRef: z.string().max(120).optional(),
  colorMode: z.enum(['dark', 'light', 'accent']).optional(),
  slotBindings: z.record(z.string(), z.unknown()).optional(),
  cardWidget: cardWidgetKindSchema.default('none'),
  isHero: z.boolean().default(false),
  morphId: z.string().max(40).optional(),
  transitionOut: transitionPresetSchema.default('blurCrossfade'),
  /** Phase 2a cross-beat controls: window length, overlap lead-in, easing. Defaults reproduce legacy timing exactly. */
  transitionDurationSec: z.number().min(0.1).max(2.0).optional(),
  transitionOverlapSec: z.number().min(0).max(1.5).default(0),
  transitionEasing: layerEasingSchema.optional(),
  transitionBezier: easingBezierSchema.optional(),
  childEntrance: layerEntranceSchema.optional(),
  childExit: layerExitSchema.optional(),
  staggerMode: beatStaggerModeSchema.optional(),
  staggerStepSec: z.number().min(0.05).max(2.0).optional(),
  backgroundOverride: beatBackgroundOverrideSchema.optional(),
  camera: cameraRigSchema.default({}),
  // Milestone B (Phase 4): Manim-style ValueTracker shared scalar signals per beat
  valueTrackers: z
    .array(
      z.object({
        id: z.string().min(1).max(60),
        label: z.string().max(60).optional(),
        from: z.number(),
        to: z.number(),
        startSec: z.number().min(0).max(60).default(0),
        endSec: z.number().min(0).max(60).default(2),
        easing: layerEasingSchema.default('easeInOut'),
      })
    )
    .max(12)
    .optional(),
  locked: z.boolean().default(false),
});

/**
 * v0.15.01 hotfix — ONE procedural-3D applicability gate for every
 * procedural-only layer field (`splinePath3dPoints`, `splinePath3dOrient`,
 * `walkDriver3d`, `actorCollision`, `worldPosition`, `worldScaleMeters`,
 * `groundSnap`, `groundOffsetM`, `collider`, `colliderPaddingM`).
 *
 * A layer qualifies when it is `kind: 'model3d'` AND either its explicit
 * `assembly3d` is a procedural geometry mode, or it is a *referenced*
 * model3d layer — a Pack `assetRef` (which omits `assembly3d` by design;
 * hydration supplies the geometry) or a `thingInstance` — with no
 * incompatible explicit assembly. `CustomGlb` / `Scene3D` / `ShaderStage3D`
 * never qualify, even when an `assetRef` rides along (mirrors the
 * retired-preset guard exemption in `creationPolicy.isRetiredAsset`).
 */
const PROCEDURAL_3D_ASSEMBLIES: ReadonlySet<string> = new Set([
  'Primitive3D', 'VoxelSwarm3D', 'Group3D', 'Extrude3D', 'Sheet3D',
  'Lathe3D', 'Tube3D', 'CSG3D', 'Text3D', 'ParametricScript3D',
]);
const NON_PROCEDURAL_3D_ASSEMBLIES: ReadonlySet<string> = new Set(['CustomGlb', 'Scene3D', 'ShaderStage3D']);
// Mirrors the layer `assetRef` schema regex (Pack v1 contract).
const PACK_ASSET_REF_RE = /^[a-z0-9][a-z0-9-]*\/(group3d|char3d|vector|prop3d|component|cutout|environment)\/[a-z0-9][a-z0-9-_]*$/;

export function isProceduralOrReferencedModel3d(
  layer: Pick<StageLayer, 'kind' | 'assembly3d' | 'assetRef' | 'thingInstance'>,
): boolean {
  if (layer.kind !== 'model3d') return false;
  const assembly = layer.assembly3d;
  if (assembly !== undefined) {
    if (PROCEDURAL_3D_ASSEMBLIES.has(assembly)) return true;
    if (NON_PROCEDURAL_3D_ASSEMBLIES.has(assembly)) return false;
    // Other explicit assemblies (e.g. Asset3D) fall through to the
    // referenced-layer branches below.
  }
  if (typeof layer.assetRef === 'string' && PACK_ASSET_REF_RE.test(layer.assetRef.trim())) return true;
  const thingId = layer.thingInstance?.thingId;
  return typeof thingId === 'string' && thingId.trim().length > 0;
}

export const beatNodeSchema = beatNodeObjectSchema.superRefine((beat, ctx) => {
  // Phase 5 rig/path references must resolve inside the same beat and parent chains must be acyclic.
  const ids = new Set(beat.layers.map((layer) => layer.id));
  // Phase 2b unbounded world: legacy bounds (-30..130 / widthPct<=96) still
  // apply to ordinary content layers; background/decoration layers and any
  // layer inside a camera2dPath-panned beat may use the wide world.
  for (const layer of beat.layers) {
    const wideOk = layerAllowsWideBounds(layer, beat);
    if (!wideOk && (layer.x < -30 || layer.x > 130 || layer.y < -30 || layer.y > 130 || layer.widthPct > LAYER_CONTENT_WIDTH_MAX)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['layers', layer.id], message: `Layer ${layer.id} exceeds legacy stage bounds; mark it background/decoration or use a camera2dPath beat for unbounded world placement.` });
    }
    layer.motionKeyframes.forEach((key, index) => {
      const issue = motionChannelValueIssue(key.channel, key.value, layer, beat);
      if (issue) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['layers', layer.id, 'motionKeyframes', index, 'value'], message: issue });
    });
  }
  for (const layer of beat.layers) {
    if (layer.parentLayerId !== undefined) {
      if (layer.parentLayerId === layer.id) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['layers', layer.id, 'parentLayerId'], message: 'A layer cannot be its own parent.' });
      else if (!ids.has(layer.parentLayerId)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['layers', layer.id, 'parentLayerId'], message: `Parent layer ${layer.parentLayerId} does not exist in this beat.` });
    }
    if (layer.pathMotion && !ids.has(layer.pathMotion.pathLayerId)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['layers', layer.id, 'pathMotion'], message: `Path-motion layer ${layer.pathMotion.pathLayerId} does not exist in this beat.` });
    // Alien-3D Phase 3: each parametric geometry mode needs its own input.
    if (layer.assembly3d === 'Extrude3D' && !layer.geometryPathData) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['layers', layer.id, 'geometryPathData'], message: 'Extrude3D needs geometryPathData (a closed SVG path).' });
    // v0.15.01 hotfix: every procedural-only field shares the ONE
    // referenced-or-procedural model3d gate (`isProceduralOrReferencedModel3d`):
    // Pack assetRef / thingInstance layers qualify without an explicit
    // assembly3d; CustomGlb/Scene3D/ShaderStage3D never do.
    if (!isProceduralOrReferencedModel3d(layer)) {
      const proceduralOnly = (field: string) =>
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['layers', layer.id, field], message: `${field} only applies to procedural 3D layers (model3d with Primitive3D, VoxelSwarm3D, Group3D or a parametric geometry mode, a Pack assetRef model3d layer, or a thingInstance layer).` });
      if (layer.splinePath3dPoints) proceduralOnly('splinePath3dPoints');
      if (layer.splinePath3dOrient) proceduralOnly('splinePath3dOrient');
      if (layer.walkDriver3d) proceduralOnly('walkDriver3d');
      if (layer.actorCollision) proceduralOnly('actorCollision');
      if (layer.worldPosition) proceduralOnly('worldPosition');
      if (layer.worldScaleMeters !== undefined) proceduralOnly('worldScaleMeters');
      if (layer.groundOffsetM !== undefined) proceduralOnly('groundOffsetM');
      if (layer.groundSnap && layer.groundSnap !== 'off') proceduralOnly('groundSnap');
      if (layer.collider && layer.collider !== 'none') proceduralOnly('collider');
      if (layer.colliderPaddingM !== undefined) proceduralOnly('colliderPaddingM');
    }
    if (layer.assembly3d === 'Group3D' && (!layer.parts3d || layer.parts3d.length === 0)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['layers', layer.id, 'parts3d'], message: 'Group3D needs at least one part in parts3d.' });
    if (layer.assembly3d === 'Lathe3D' && !layer.latheProfile) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['layers', layer.id, 'latheProfile'], message: 'Lathe3D needs latheProfile points.' });
    if (layer.assembly3d === 'CSG3D' && !layer.csgOperation) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['layers', layer.id, 'csgOperation'], message: 'CSG3D needs csgOperation: union, subtract or intersect.' });
    if (layer.assembly3d === 'ParametricScript3D' && !(layer.parametricScript3d && layer.parametricScript3d.trim().length > 0)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['layers', layer.id, 'parametricScript3d'], message: 'ParametricScript3D needs a non-empty parametricScript3d script.' });
    if (layer.assembly3d === 'Tube3D') {
      if (!layer.tubePoints) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['layers', layer.id, 'tubePoints'], message: 'Tube3D needs tubePoints control points.' });
      else layer.tubePoints.forEach((point, i) => {
        const prev = layer.tubePoints![i - 1];
        const isClosure = i === layer.tubePoints!.length - 1 && layer.tubePoints!.length >= 4 && point.x === layer.tubePoints![0].x && point.y === layer.tubePoints![0].y && point.z === layer.tubePoints![0].z;
        if (prev && !isClosure && Math.hypot(point.x - prev.x, point.y - prev.y, point.z - prev.z) < 1e-3) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['layers', layer.id, 'tubePoints', i], message: 'Tube3D control points must be distinct from their neighbours.' });
      });
    }
    // Blueprint Pillar 2 / R1: a layout child must name an existing container in the same beat. Cycles,
    // self-parenting and non-container parents are rejected, as is an overcrowded container.
    if (layer.layoutParentId !== undefined) {
      const parent = beat.layers.find((candidate) => candidate.id === layer.layoutParentId);
      const path = ['layers', layer.id, 'layoutParentId'];
      if (layer.layoutParentId === layer.id) ctx.addIssue({ code: z.ZodIssueCode.custom, path, message: 'A layer cannot lay itself out.' });
      else if (!parent) ctx.addIssue({ code: z.ZodIssueCode.custom, path, message: `Layout container ${layer.layoutParentId} does not exist in the same beat.` });
      else if (!parent.autoLayout) ctx.addIssue({ code: z.ZodIssueCode.custom, path, message: `Layer ${layer.layoutParentId} has no autoLayout, so it cannot contain children.` });
      else {
        // Walk up the chain: returning to this layer means a cycle.
        let cursor: string | undefined = layer.layoutParentId;
        const seen = new Set<string>([layer.id]);
        let steps = 0;
        while (cursor !== undefined && steps++ < 64) {
          if (seen.has(cursor)) { ctx.addIssue({ code: z.ZodIssueCode.custom, path, message: 'Auto-layout containers cannot form a cycle.' }); break; }
          seen.add(cursor);
          cursor = beat.layers.find((candidate) => candidate.id === cursor)?.layoutParentId;
        }
        const children = beat.layers.filter((candidate) => candidate.layoutParentId === parent.id).length;
        if (children > 24) ctx.addIssue({ code: z.ZodIssueCode.custom, path, message: 'An auto-layout container holds at most 24 children.' });
      }
    }
    if (layer.assembly3d === 'VoxelSwarm3D') {
      if (layer.particleTier !== 'massive' && layer.particleCount > 300) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['layers', layer.id, 'particleCount'], message: 'Standard swarms hold at most 300 particles. Set particleTier to massive for up to 100,000.' });
      if (layer.particleTier === 'massive' && layer.swarmFormation === 'physicsSettle') ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['layers', layer.id, 'swarmFormation'], message: 'physicsSettle is limited to 300 particles and cannot use the massive tier.' });
    }
    // Blueprint Pillar 4: cursor targets and connector endpoints must name layers in the same beat.
    for (const [field, ref] of [['cursorTargetLayerId', layer.cursorTargetLayerId], ['connectorFromLayerId', layer.connectorFromLayerId], ['connectorToLayerId', layer.connectorToLayerId], ['duplicatorPathLayerId', layer.duplicatorPathLayerId]] as const) {
      if (ref !== undefined && !ids.has(ref)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['layers', layer.id, field], message: `${field} ${ref} does not exist in this beat.` });
    }
    // Milestone B: live-asset frame references must name a media/logo layer in the same beat.
    const frameRef = layer.widgetData?.frameAssetLayerId;
    if (frameRef !== undefined && !ids.has(frameRef)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['layers', layer.id, 'widgetData', 'frameAssetLayerId'], message: `frameAssetLayerId ${frameRef} does not exist in this beat.` });
    if (layer.pathMorph && !layer.pathMorph.targetPathData.trim()) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['layers', layer.id, 'pathMorph'], message: 'Path morph needs a non-empty target path.' });
    const hasExplicitLifetime = layer.inSec !== undefined || layer.outSec !== undefined;
    if (hasExplicitLifetime) {
      const startsAt = layer.inSec ?? layer.delaySec;
      const endsAt = layer.outSec ?? beat.durationSec;
      if (startsAt >= beat.durationSec) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['layers', layer.id, 'inSec'], message: 'A layer must start before the beat ends.' });
      if (layer.outSec !== undefined && layer.outSec > beat.durationSec) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['layers', layer.id, 'outSec'], message: 'A layer must end at or before the beat duration.' });
      if (endsAt <= startsAt) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['layers', layer.id, 'outSec'], message: 'outSec must be later than the layer start time.' });
    }
  }
  for (const layer of beat.layers) {
    const seen = new Set<string>([layer.id]);
    let cursor = layer.parentLayerId;
    while (cursor) {
      if (seen.has(cursor)) { ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['layers', layer.id, 'parentLayerId'], message: 'Parent rig contains a cycle.' }); break; }
      seen.add(cursor);
      cursor = beat.layers.find((candidate) => candidate.id === cursor)?.parentLayerId;
    }
  }
  // Macro 3D (v0.13.5): camera stop monotonicity + local-space requirement + live target refs.
  const stops = beat.camera?.splineStops;
  if (stops) {
    const stopIssue = cameraStopListIssue(stops);
    if (stopIssue) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['camera', 'splineStops'], message: stopIssue });
  }
  if (beat.camera?.cameraSpace === 'localToLayer' && !beat.camera.spaceLayerId) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['camera', 'spaceLayerId'], message: 'spaceLayerId is required when cameraSpace is localToLayer.' });
  }
  const checkTargetRef = (ref: { layerId: string; partId?: string } | undefined, field: 'lookAtTarget' | 'focusTarget') => {
    if (!ref) return;
    const layer = beat.layers.find((candidate) => candidate.id === ref.layerId);
    if (!layer) { ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['camera', field, 'layerId'], message: `camera.${field} references missing layer ${ref.layerId}.` }); return; }
    if (ref.partId && layer.parts3d && !layer.parts3d.some((part) => part.id === ref.partId)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['camera', field, 'partId'], message: `camera.${field} references missing part ${ref.partId}.` });
    }
  };
  checkTargetRef(beat.camera?.lookAtTarget, 'lookAtTarget');
  checkTargetRef(beat.camera?.focusTarget, 'focusTarget');
  for (const stop of stops ?? []) {
    checkTargetRef(stop.lookAtTarget, 'lookAtTarget');
    checkTargetRef(stop.focusTarget, 'focusTarget');
  }
  for (const layer of beat.layers) {
    if (layer.parts3d) {
      for (const part of layer.parts3d) {
        if (part.coupledToPartId && !layer.parts3d.some((candidate) => candidate.id === part.coupledToPartId)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['layers', layer.id, 'parts3d'], message: `Part ${part.id} couples to missing part ${part.coupledToPartId}.` });
        }
      }
    }
    if (layer.glbNodeOverrides) {
      const nodeNames = new Set(layer.glbNodeOverrides.map((override) => override.nodeName));
      for (const override of layer.glbNodeOverrides) {
        if (override.coupledToPartId && !nodeNames.has(override.coupledToPartId)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['layers', layer.id, 'glbNodeOverrides'], message: `GLB node ${override.nodeName} couples to missing node override ${override.coupledToPartId}.` });
        }
      }
    }
  }
});
export type BeatNode = z.infer<typeof beatNodeSchema>;

/* ==========================================================================
   4. User Brand Kit (Blank/Custom by Default) vs. Free M2 Platform Watermark
   ========================================================================== */
export const brandKitSchema = z.object({
  origin: z.enum(['applicationDefault', 'user', 'template', 'imported', 'agent']).optional(),
  id: z.string().default('custom'),
  name: z.string().default(''),
  accent: z.string().default('#6A3FD0'),
  secondary: z.string().default('#2BB8E6'),
  inkDark: z.string().default('#0B0D14'),
  inkLight: z.string().default('#F5F6FA'),
  paperWarm: z.string().default('#F6F5F0'),
  stageDark: z.string().default('#090B12'),
  warningAmber: z.string().default('#D97706'),
  // User's own uploaded logo, font, or background photo (never forces M2 into user content)
  customLogoDataUrl: z.string().default(''),
  customFontName: z.string().default(''),
  customFontDataUrl: z.string().default(''),
  customBgPhotoDataUrl: z.string().default(''),
  specAdDisclaimer: z.string().default(''),
  // Platform asset paths retained strictly for the optional M2 corner watermark
  logos: z
    .object({
      gradient: z.string().default('/brands/m2/logo-gradient.png'),
      white: z.string().default('/brands/m2/logo-white.png'),
      black: z.string().default('/brands/m2/logo-black.png'),
    })
    .default({}),
  // Milestone A (FigCraft pattern): Synced Light & Dark semantic variable modes for 1-click theme flip
  variableModes: z
    .object({
      activeMode: z.enum(['light', 'dark']).default('light'),
      light: z
        .object({
          surface: z.string(),
          card: z.string(),
          ink: z.string(),
          mutedInk: z.string().optional(),
          border: z.string().optional(),
          accent: z.string(),
          secondary: z.string().optional(),
          inkDark: z.string().optional(),
          inkLight: z.string().optional(),
        })
        .optional(),
      dark: z
        .object({
          surface: z.string(),
          card: z.string(),
          ink: z.string(),
          mutedInk: z.string().optional(),
          border: z.string().optional(),
          accent: z.string(),
          secondary: z.string().optional(),
          inkDark: z.string().optional(),
          inkLight: z.string().optional(),
        })
        .optional(),
    })
    .optional(),
});
export type BrandKit = z.infer<typeof brandKitSchema>;

export const watermarkSchema = z.object({
  enabled: z.boolean().default(true),
  tier: z.enum(['free', 'pro']).default('free'),
  gradient: z.boolean().optional(),
  position: z.enum(['bottomRight', 'bottomLeft', 'topRight']).default('bottomRight'),
  opacity: z.number().min(0.2).max(1).default(0.68),
});
export type WatermarkSpec = z.infer<typeof watermarkSchema>;

export const threeDModeSchema = z.enum(['auto', '2d-only', '3d-featured']);
export type ThreeDMode = z.infer<typeof threeDModeSchema>;

export const globalLayerMetadataSchema = z.object({
  beatRange: z.tuple([z.number().int().min(1).max(999), z.number().int().min(1).max(999)]).refine(([start, end]) => start <= end, 'The starting beat must not exceed the ending beat.').optional(),
  placement: z.enum(['belowBeat', 'aboveBeat']).default('aboveBeat'),
});
export const globalLayerSchema = stageLayerSchema.extend(globalLayerMetadataSchema.shape).superRefine((layer, ctx) => {
  layer.motionKeyframes.forEach((key, index) => {
    const issue = motionChannelValueIssue(key.channel, key.value, layer);
    if (issue) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['motionKeyframes', index, 'value'], message: issue });
  });
});

// ---- Ink-Story-Shorts (v0.14.16) · optional document-wide style profile ----
export const inkShortPaletteSchema = z.enum(['GOLDEN_SUN', 'BLUE_MOON', 'DARK_RIFT', 'CUSTOM']);
export type InkShortPalette = z.infer<typeof inkShortPaletteSchema>;

// v0.14.19 · Layer 2 deterministic atmosphere fields (seeded, scrub-exact).
// Every block is opt-in; an absent block (or `enabled: false`) draws nothing.
export const inkAtmosphereFxSchema = z.object({
  rain: z.object({
    enabled: z.boolean().default(false),
    count: z.number().int().min(10).max(2000).default(420),
    speed: z.number().min(1).max(40).default(16),
    slantX: z.number().min(-0.6).max(0.6).default(-0.14),
    colorHex: hexColorSchema.default('#BAE6FD'),
    opacity: z.number().min(0).max(1).default(0.35),
    seed: z.number().int().min(0).max(2_147_483_647).default(101),
  }).optional(),
  motes: z.object({
    enabled: z.boolean().default(false),
    count: z.number().int().min(10).max(800).default(140),
    driftSpeed: z.number().min(0.05).max(4).default(0.65),
    colorHex: hexColorSchema.default('#22D3EE'),
    opacity: z.number().min(0).max(1).default(0.65),
    seed: z.number().int().min(0).max(2_147_483_647).default(202),
  }).optional(),
  lightShafts: z.object({
    enabled: z.boolean().default(false),
    count: z.number().int().min(1).max(16).default(5),
    colorHex: hexColorSchema.default('#38BDF8'),
    opacity: z.number().min(0).max(1).default(0.18),
    seed: z.number().int().min(0).max(2_147_483_647).default(303),
  }).optional(),
  portalDisc: z.object({
    enabled: z.boolean().default(false),
    pos: z.tuple([z.number(), z.number(), z.number()]).default([-24, 5.5, 0]),
    radius: z.number().min(0.5).max(30).default(6.2),
    accentHex: hexColorSchema.default('#22D3EE'),
    secondaryHex: hexColorSchema.default('#6366F1'),
    shards: z.number().int().min(0).max(32).default(12),
    seed: z.number().int().min(0).max(2_147_483_647).default(404),
  }).optional(),
  puddles: z.object({
    enabled: z.boolean().default(false),
    count: z.number().int().min(0).max(48).default(10),
    reflectTintHex: hexColorSchema.default('#0EA5E9'),
    opacity: z.number().min(0).max(1).default(0.45),
    seed: z.number().int().min(0).max(2_147_483_647).default(505),
  }).optional(),
});
export type InkAtmosphereFx = z.infer<typeof inkAtmosphereFxSchema>;

export const inkShortProfileSchema = z.object({
  palette: inkShortPaletteSchema.default('GOLDEN_SUN'),
  skyHex: z.string().max(16).optional(),
  shadowHex: z.string().max(16).optional(),
  accentHex: z.string().max(16).optional(),
  outlineInkHex: z.string().max(16).default('#0B0B0B'),
  outlineThickness: z.number().min(0.001).max(0.05).default(0.006),
  preserveFlatColor: z.boolean().default(true),
  // v0.14.19 · Fresnel silhouette rim for styled toon materials (toon3d.ts).
  rimColorHex: hexColorSchema.optional(),
  rimStrength: z.number().min(0).max(2).default(0.35),
  rimPower: z.number().min(0.5).max(8).default(3.8),
  edgeLow: z.number().min(0).max(1).default(0.68),
  edgeHigh: z.number().min(0).max(1).default(0.84),
  darkScale: z.number().min(0.1).max(1).default(0.68),
  toonSteps: z.number().int().min(2).max(5).default(3),
  // v0.14.19 · seeded atmosphere VFX blocks (inkAtmosphere3d.ts, PR B).
  atmosphere: inkAtmosphereFxSchema.optional(),
  captionStyle: z.object({
    fontFamily: z.string().max(64).default('Poppins'),
    fontWeight: z.number().int().default(700),
    fontSizePx: z.number().min(24).max(160).default(80),
    fillHex: z.string().max(16).default('#DCA906'),
    strokeHex: z.string().max(16).default('#0B0B0B'),
    strokePx: z.number().min(0).max(20).default(6),
    yPct: z.number().min(0.5).max(0.95).default(0.80),
    maxWordsPerChunk: z.number().int().min(1).max(6).default(4),
  }).optional(),
  targetLufs: z.number().min(-24).max(-10).default(-16),
});
export type InkShortProfile = z.infer<typeof inkShortProfileSchema>;

export const motionDocSchema = z.object({
  constraints: z.object({ durationSec: z.number().positive(), toleranceSec: z.number().min(0).max(5).default(0.5) }).optional(),
  title: z.string().min(1).max(90).default('Untitled Motion Film'),
  templateId: z.string().default('blank'),
  // Milestone A: Anti-Slop Taste Skill, Dimension Profile & Single Motion Signature Lock
  tasteSkillId: z.string().max(80).optional(),
  dimensionProfile: z.enum(['2d', '2d+3d', '3d']).optional(),
  threeDMode: threeDModeSchema.optional(),
  motionSignature: z
    .object({
      entrance: z.string().max(60),
      easing: z.string().max(60),
      transitionOut: z.string().max(60),
      staggerSec: z.number().min(0).max(1.5).default(0.08),
    })
    .optional(),
  // Alien-3D Phase 5 (continuous camera): one 3D camera path across the whole film, evaluated on film
  // time. It overrides per-beat camera splines and the orbit pose while it is set.
  camera3dPath: z.object({
    points: z.array(z.object({
      x: z.number().min(-500).max(500),
      y: z.number().min(-500).max(500),
      z: z.number().min(-500).max(500),
    })).min(2).max(32).optional(),
    // Milestone B (Phase 5 item 5): film-wide spline lookAt + focal companions.
    lookAt: z.array(z.object({
      x: z.number().min(-500).max(500),
      y: z.number().min(-500).max(500),
      z: z.number().min(-500).max(500),
    })).min(2).max(32).optional(),
    focalMm: z.array(z.number().min(16).max(200)).min(2).max(32).optional(),
    // Macro 3D (v0.13.5): timed stops take precedence over points/lookAt/focalMm.
    stops: z.array(cameraStopSchema).min(2).max(16).optional(),
    nearPlane: z.number().min(0.002).max(1).optional(),
    farPlane: z.number().min(5).max(2000).optional(),
    cameraSpace: z.enum(['world', 'localToLayer']).optional(),
    spaceLayerId: z.string().min(1).max(60).optional(),
    spaceInheritRotation: z.boolean().optional(),
  }).superRefine((path, ctx) => {
    if (path.stops) {
      const issue = cameraStopListIssue(path.stops);
      if (issue) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['stops'], message: issue });
    }
    if (path.cameraSpace === 'localToLayer' && !path.spaceLayerId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['spaceLayerId'], message: 'spaceLayerId is required when cameraSpace is localToLayer.' });
    }
  }).optional(),
  // Phase 8: project-authored rig definitions (built-ins live in code; custom
  // rigs authored by owner/agent via defineRig persist here).
  // Ink-Story-Shorts (v0.14.16): optional ligne-claire style + mastering profile.
  inkShortProfile: inkShortProfileSchema.optional(),
  // Pack v1 (v0.14.22): declared Pack dependencies for assetRef hydration.
  packDependencies: z.array(packDependencySchema).max(16).optional(),
  // v0.17 PR1 (Pillar 1): persistent stage entities composed into beats by
  // the pure stage compiler (src/stage/stageEntities.ts). Absent/empty =
  // legacy per-beat layers only, byte-identical rendering.
  stageEntities: z.array(stageEntitySchema).max(64).optional(),
  rigDefinitions: z.array(rigDefinitionSchema).max(32).default([]),
  thingDefinitions: z.array(thingDefinitionSchema).max(32).default([]),
  componentDefinitions: z.array(componentDefinitionSchema).max(32).default([]),
  renderMode: renderModeSchema.default('2.5dSpatial'),
  foregroundSplitZ: z.number().min(-240).max(240).optional(),
  /** Phase 2a: document-wide 2D velocity motion blur default; per-layer motionBlur overrides. */
  motionBlur: z.object({ enabled: z.boolean().default(false), shutterAngleDeg: z.number().min(0).max(360).default(180), samples: z.number().int().min(4).max(16).default(8) }).optional(),
  format: z
    .object({
      aspectRatio: aspectRatioSchema.default('9:16'),
      resolutionTier: resolutionTierSchema.default('1080p'),
      fps: fpsSchema.default(30),
      posterizeFps: z.union([z.literal(0), z.literal(8), z.literal(12)]).default(0),
      seamlessLoop: z.boolean().default(false),
    })
    .default({}),
  background: z.preprocess(normalizeSolidGroundInput, z
    .object({
      family: backgroundFamilySchema.default('grid'),
      preset: backgroundPresetSchema.default('swissHairlineGrid'),
      stageMood: stageMoodSchema.default('warmPaper'),
      lightingRig: lightingRigSchema.default('softboxCyclorama'),
      // Wave 3A §1.1 (W3-G1): studio colour engine. `agx` is the default for
      // new/PBR scenes; legacy docs that explicitly authored `aces` keep it.
      toneMapping: z.enum(['agx', 'aces', 'neutral', 'none']).optional(),
      // v0.15.0 Phase 0 (§B.5): 'base' = legacy look; 'punchy' = AgX Punchy
      // calibration (saturation/contrast toe lift) resolved in toneMapping3d.
      toneMappingLook: toneMappingLookSchema.optional(),
      /** Wave 3A §1.1: maps to renderer.toneMappingExposure (0.2..3.0). */
      exposure: z.number().min(0.2).max(3).optional(),
      // Alien-3D Phase 2 (2D-compatible post): vignette and film grain over the finished frame. Stage and export share the values. Bloom/SSAO are not here (WebGL pass, parity-gated).
      // Blueprint R7 / Pillar 5: procedural Gaussian splat background (Spark). Seeded, no file load.
      splatBackground: z.object({
        count: z.number().int().min(200).max(20000).default(4000),
        seed: z.number().int().min(0).max(999999).default(7),
        spread: z.number().min(2).max(12).default(6),
        opacity: z.number().min(0).max(1).default(0.6),
      }).optional(),
      postFx: z.object({ vignette: z.number().min(0).max(1).default(0), grain: z.number().min(0).max(1).default(0), bloom: z.number().min(0).max(1).default(0), bloomThreshold: z.number().min(0.5).max(3).optional(), ssao: z.number().min(0).max(1).default(0), filmLook: z.enum(['neutral', 'kodak2383Warm', 'fujiEternaSoft', 'bleachBypass', 'cyberHalation']).optional(), halation: z.number().min(0).max(1).optional(), chromaticAberration: z.number().min(0).max(1).optional(), temperature: z.number().min(-1).max(1).optional(), tint: z.number().min(-1).max(1).optional(), contrast: z.number().min(0).max(2).optional(), overlayFx: z.enum(['none', 'caustics', 'warmLightLeak', 'subtleScanlines']).optional() }).optional(),
      textZoneClearMask: z.boolean().default(true),
      counterLightTone: z.enum(['sand', 'sky', 'sage', 'brand', 'none']).default('brand'),
      floorReflection: z.boolean().default(false),
      floorMode: z.enum(['auto', 'none', 'shadowCatcher', 'reflectiveStudio']).optional(),
      customBgColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
      reflectionEnv: z.enum(['studio', 'city', 'sunset', 'neon', 'none']).optional(),
      envPreset: envPresetSchema.optional(),
      envIntensity: z.number().min(0).max(2).optional(),
      envBounceColor: hexColorSchema.optional(),
      envBounceIntensity: z.number().min(0).max(2).optional(),
      flatSilhouetteMode: z.boolean().default(false),
      silhouetteFlashAtPct: z.number().min(0).max(1).default(0),
    }))
    .default({}),
  typography: z
    .object({
      archetype: typographyArchetypeSchema.default('geometricModern'),
      entranceMode: z.enum(['wordBlurRise', 'editorialMaskSlide', 'scaleSnapLock', 'focusPull']).default('wordBlurRise'),
      // Milestone B (Phase 5 item 7, opt-in): verified Google Fonts allowlist
      // faces. Unknown/offline names fall back to the archetype stack, so
      // Stage and MP4 export always agree and never break offline.
      displayFont: z.string().max(80).optional(),
      bodyFont: z.string().max(80).optional(),
    })
    .default({}),
  audio: z
    .object({
      sfxEnabled: z.boolean().default(true),
      soundPack: soundPackSchema.default('warmTactile'),
      sfxVolume: z.number().min(0).max(1).default(0.82),
      transitionSfxEnabled: z.boolean().default(true),
      autoLayerSfxEnabled: z.boolean().default(true),
      elementSfxEnabled: z.boolean().default(true),
      bpm: z.union([z.literal(97), z.literal(110), z.literal(120), z.literal(128)]).default(120),
      musicEnabled: z.boolean().default(true),
      musicBed: musicBedSchema.default('warmPulse'),
      musicVolume: z.number().min(0).max(1).default(0.35),
      musicFadeInSec: z.number().min(0).max(8).default(0.8),
      musicFadeOutSec: z.number().min(0).max(8).default(1.6),
      musicFadeCurve: z.enum(['sCurve', 'linear', 'cinematicSwell']).default('sCurve'),
      beatTransitionStyle: z.enum(['none', 'subtleDip', 'riserSwell']).default('subtleDip'),
      musicSearchQuery: z.string().max(120).default(''),
      selectionSource: z.enum(['unset', 'user', 'agent', 'template', 'imported']).optional(),
      usageHistory: z.array(z.object({ preset: z.string().optional(), url: z.string().optional(), rejected: z.boolean().default(false) })).max(80).optional(),
      sfxSearchQuery: z.string().max(120).default(''),
      voiceoverEnabled: z.boolean().default(false),
      voiceoverVolume: z.number().min(0).max(1).default(0.95),
      voiceBreathPause: z.number().min(0.4).max(1.8).default(0.45),
      voiceAutoSyncEnabled: z.boolean().default(true),
      // v0.15.0 Phase 0 (§B.4): let a beat's voiceover finish across a beat
      // cut (clamped by the next voice onset −40 ms) instead of hard-chopping.
      voiceCrossBeatOverflow: z.boolean().optional(),
      metronomeEnabled: z.boolean().default(false),
      customMusicName: z.string().default(''),
      customMusicDataUrl: z.string().default(''),
      customMusicPeaks: z.array(z.number()).default([]),
      openverseMusicUrl: z.string().default(''),
      openverseMusicTitle: z.string().default(''),
      customTransitionSfxUrl: z.string().default(''),
      customTransitionSfxTitle: z.string().default(''),
      ttsVoice: ttsVoiceSchema.catch('onyx').default('onyx'),
      ttsEngine: ttsEngineSchema.catch('auto').default('auto'),
      voiceRate: z.number().min(0.65).max(1.45).default(1.0),
      voicePitch: z.number().min(-6).max(6).default(0),
      voiceStyle: voiceStyleSchema.catch('natural').default('natural'),
    })
    .default({}),
  brandKit: brandKitSchema.default({}),
  watermark: watermarkSchema.default({}),
  // Persistent overlays rendered above/below every beat in `beatRange` (1-based, inclusive).
  // Text may use {{beat.index}}, {{beat.total}} and {{beat.sectionLabel}} tokens.
  globalLayers: z
    .array(globalLayerSchema)
    .max(16)
    .refine((items) => new Set(items.map((item) => item.id)).size === items.length, 'Global layer IDs must be unique.')
    .default([]),
  beats: z.array(beatNodeSchema).min(1).default([]),
  locks: z.record(z.string(), z.boolean()).default({}),
});
export type MotionDoc = z.infer<typeof motionDocSchema>;
export type SplatBackground = NonNullable<MotionDoc['background']['splatBackground']>;

/**
 * Hard Invariant Guard: Guarantees that NO two BeatNode cards in `doc.beats` can EVER share
 * the same `id` (which previously caused 2 timeline beat cards to appear selected simultaneously
 * when AI inserted/reordered beats like `[b1, b2, b3, b5, b6, b4, b7]`), and NO two StageLayers
 * inside a beat can share the same `id`.
 */
export function ensureUniqueStageIds(doc: MotionDoc): MotionDoc {
  const seenBeatIds = new Set<string>();
  let changed = false;

  const nextBeats = doc.beats.map((beat, bIdx) => {
    let beatId = (beat.id || '').trim() || `beat_${bIdx + 1}`;
    if (seenBeatIds.has(beatId)) {
      changed = true;
      let suffix = bIdx + 1;
      while (seenBeatIds.has(`${beatId}_${suffix}`)) {
        suffix++;
      }
      beatId = `${beatId}_${suffix}`;
    }
    seenBeatIds.add(beatId);

    const seenLayerIds = new Set<string>();
    let layersChanged = false;
    const nextLayers = beat.layers.map((layer, lIdx) => {
      let layerId = (layer.id || '').trim() || `${beatId}_l${lIdx + 1}`;
      if (seenLayerIds.has(layerId)) {
        layersChanged = true;
        let lSuffix = lIdx + 1;
        while (seenLayerIds.has(`${layerId}_${lSuffix}`)) {
          lSuffix++;
        }
        layerId = `${layerId}_${lSuffix}`;
      }
      seenLayerIds.add(layerId);
      return layerId === layer.id ? layer : { ...layer, id: layerId };
    });

    if (layersChanged) changed = true;
    if (beatId === beat.id && !layersChanged) return beat;
    return {
      ...beat,
      id: beatId,
      layers: layersChanged ? nextLayers : beat.layers,
    };
  });

  return changed ? { ...doc, beats: nextBeats } : doc;
}

/**
 * Non-destructive M1 -> M2 beat migrator:
 * If an older M1 saved beat has `layers: []` alongside a legacy `headline` or `cardWidget`,
 * synthesize clean freeform `StageLayer[]` coordinates automatically while keeping genuinely
 * blank beats (`headline === '' && cardWidget === 'none'`) completely empty!
 */
export function upgradeLegacyBeatIfNeeded(beat: BeatNode, aspect: AspectRatio): BeatNode {
  if (beat.layers.length > 0) {
    let migratedAny = false;
    const migratedLayers = beat.layers.map((layer) => {
      if (
        layer.kind === 'widget' &&
        layer.widgetKind === 'ChatSequence' &&
        (!layer.widgetData?.items || layer.widgetData.items.length === 0) &&
        (layer.widgetData?.primaryText || layer.widgetData?.secondaryText)
      ) {
        migratedAny = true;
        const nextItems = [layer.widgetData?.primaryText, layer.widgetData?.secondaryText].filter(
          (s): s is string => Boolean(s && s.trim().length > 0)
        );
        return {
          ...layer,
          widgetData: {
            ...layer.widgetData,
            primaryText: '',
            secondaryText: '',
            items: nextItems,
          },
        };
      }
      return layer;
    });
    return migratedAny ? { ...beat, layers: migratedLayers } : beat;
  }
  const hasLegacyHeadline = beat.headline.trim().length > 0;
  const hasLegacyWidget = beat.cardWidget !== 'none';
  if (!hasLegacyHeadline && !hasLegacyWidget) return beat;

  const isWide = aspect === '16:9' || aspect === '4:3' || aspect === '5:4';
  const layers: StageLayer[] = [];

  if (hasLegacyHeadline) {
    layers.push(
      stageLayerSchema.parse({
        id: `${beat.id}_txt`,
        kind: 'text',
        name: 'Headline',
        text: beat.headline,
        textRole: beat.isHero ? 'hero' : 'title',
        x: hasLegacyWidget && isWide ? 30 : 50,
        y: hasLegacyWidget && !isWide ? 30 : 50,
        z: 16,
        widthPct: hasLegacyWidget && isWide ? 44 : 82,
        align: beat.role === 'cta' ? 'center' : 'left',
        fontSizeMu: beat.isHero ? 6.2 : 5.2,
        fontWeight: 700,
        colorTone: 'primary',
        entrance: 'wordBlurRise',
        morphId: beat.morphId ? `${beat.morphId}_txt` : undefined,
      })
    );
  }

  if (hasLegacyWidget) {
    if (beat.metricValue) {
      layers.push(
        stageLayerSchema.parse({
          id: `${beat.id}_metric`,
          kind: 'metric',
          name: 'Key Metric',
          metricValue: beat.metricValue,
          metricLabel: beat.metricLabel ?? '',
          x: hasLegacyHeadline && isWide ? 74 : 50,
          y: hasLegacyHeadline && !isWide ? 66 : 50,
          z: 28,
          widthPct: hasLegacyHeadline && isWide ? 40 : 78,
          align: 'left',
          fontSizeMu: 9.5,
          entrance: 'popSpring',
        })
      );
    } else {
      layers.push(
        stageLayerSchema.parse({
          id: `${beat.id}_widget`,
          kind: 'widget',
          name: beat.cardWidget,
          widgetKind: beat.cardWidget,
          x: hasLegacyHeadline && isWide ? 73 : 50,
          y: hasLegacyHeadline && !isWide ? 66 : 52,
          z: 26,
          widthPct: hasLegacyHeadline && isWide ? 42 : 82,
          entrance: 'slideUp',
          morphId: beat.morphId,
        })
      );
    }
  }

  const migratedLayers = layers.map((l) => {
    if (
      l.kind === 'widget' &&
      l.widgetKind === 'ChatSequence' &&
      l.widgetData &&
      (!l.widgetData.items || l.widgetData.items.length === 0) &&
      (l.widgetData.primaryText || l.widgetData.secondaryText)
    ) {
      return {
        ...l,
        widgetData: {
          ...l.widgetData,
          items: [l.widgetData.primaryText, l.widgetData.secondaryText].filter(
            (s): s is string => Boolean(s && s.trim())
          ),
          primaryText: '',
          secondaryText: '',
        },
      };
    }
    return l;
  });

  return {
    ...beat,
    calloutPill: undefined, // Strip M1 eyebrow slop on upgrade
    layers: migratedLayers,
  };
}

export function expandThingDefinitionParts(def: ThingDefinition, slots?: Record<string, string>): Group3DPart[] {
  const mergedSlots = { ...def.defaultSlots, ...(slots ?? {}) };
  const slotHexFor = (slot: string | undefined): string | undefined =>
    slot && mergedSlots[slot] && /^#[0-9a-fA-F]{6}$/.test(mergedSlots[slot]) ? mergedSlots[slot] : undefined;
  // v0.12.12 Part 2.2: `{{slotName}}` tokens in pattern colours resolve through
  // the instance slots (definition defaults merged with thingInstance.slots).
  const resolveSlotTokens = (value: string): string =>
    value.replace(/\{\{\s*([A-Za-z0-9_-]+)\s*\}\}/g, (match, name: string) => slotHexFor(name) ?? match);
  const out: Group3DPart[] = [];
  const mirroredIds = new Set<string>();
  for (const rawPart of def.parts) {
    const { symmetry, colorSlot, ...base } = rawPart;
    const slotHex = slotHexFor(colorSlot);
    // v0.12.12 Part 2.2: colorSlot drives surfaceMap.proceduralPattern.primaryColor
    // when the part carries a procedural pattern — the slot colour must win over
    // the definition's baked pattern colour (and {{slot}} tokens resolve too).
    const surfaceMap = base.surfaceMap?.proceduralPattern
      ? {
          ...base.surfaceMap,
          proceduralPattern: {
            ...base.surfaceMap.proceduralPattern,
            primaryColor: slotHex ?? resolveSlotTokens(base.surfaceMap.proceduralPattern.primaryColor),
            ...(base.surfaceMap.proceduralPattern.secondaryColor
              ? { secondaryColor: resolveSlotTokens(base.surfaceMap.proceduralPattern.secondaryColor) }
              : {}),
          },
        }
      : base.surfaceMap;
    const part: Group3DPart = {
      ...base,
      ...(surfaceMap !== base.surfaceMap ? { surfaceMap } : {}),
      ...(slotHex ? { primitiveColor: slotHex } : {}),
    };
    if (!symmetry) {
      out.push(part);
      continue;
    }
    if (symmetry.kind === 'mirror') {
      out.push(part);
      mirroredIds.add(part.id);
      const ax = symmetry.axis ?? 'x';
      const pos: [number, number, number] = part.position ? [...part.position] : [0, 0, 0];
      const piv: [number, number, number] | undefined = part.pivot ? [...part.pivot] : undefined;
      const rot: [number, number, number] = part.rotation ? [...part.rotation] : [0, 0, 0];
      if (ax === 'x') {
        pos[0] = -pos[0];
        if (piv) piv[0] = -piv[0];
        rot[1] = -rot[1];
        rot[2] = -rot[2];
      } else if (ax === 'y') {
        pos[1] = -pos[1];
        if (piv) piv[1] = -piv[1];
        rot[0] = -rot[0];
        rot[2] = -rot[2];
      } else {
        pos[2] = -pos[2];
        if (piv) piv[2] = -piv[2];
        rot[0] = -rot[0];
        rot[1] = -rot[1];
      }
      const osc = part.oscillate
        ? {
            ...part.oscillate,
            ...(part.oscillate.ampX !== undefined ? { ampX: ax === 'x' ? -part.oscillate.ampX : part.oscillate.ampX } : {}),
            ampY: ax === 'y' ? -part.oscillate.ampY : part.oscillate.ampY,
            ...(part.oscillate.ampZ !== undefined ? { ampZ: ax === 'z' ? -part.oscillate.ampZ : part.oscillate.ampZ } : {}),
            ...(part.oscillate.ampRotY !== undefined ? { ampRotY: ax === 'x' ? -part.oscillate.ampRotY : part.oscillate.ampRotY } : {}),
            ...(part.oscillate.ampRotZ !== undefined ? { ampRotZ: ax === 'x' ? -part.oscillate.ampRotZ : part.oscillate.ampRotZ } : {}),
            ...(part.oscillate.ampRotX !== undefined ? { ampRotX: ax === 'y' || ax === 'z' ? -part.oscillate.ampRotX : part.oscillate.ampRotX } : {}),
          }
        : undefined;
      const mirrorParent = part.parentPartId && mirroredIds.has(part.parentPartId)
        ? `${part.parentPartId}_mirror`
        : part.parentPartId;
      out.push({
        ...part,
        id: `${part.id}_mirror`,
        parentPartId: mirrorParent,
        position: pos,
        ...(piv ? { pivot: piv } : {}),
        rotation: rot,
        // Renderer flips the built geometry across this axis (positions,
        // winding, normals) so the mirrored copy sits on the opposite side of
        // the hinge instead of overlapping the original (coplanar Z-fighting).
        mirrorAxis: ax,
        ...(osc ? { oscillate: osc } : {}),
      });
    } else if (symmetry.kind === 'radial') {
      out.push({
        ...part,
        radialArray: {
          count: symmetry.count ?? 6,
          radius: symmetry.radius ?? 0.45,
          phaseStep: 0.35,
          yOffset: 0,
          tiltOutDeg: 0,
          jitterSeed: 0,
        },
      });
    } else if (symmetry.kind === 'grid') {
      const cols = symmetry.cols ?? 2;
      const rows = symmetry.rows ?? 2;
      const sp = symmetry.spacing ?? 0.4;
      const basePos = part.position ?? [0, 0, 0];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (out.length >= 64) break;
          out.push({
            ...part,
            id: `${part.id}_g${r}_${c}`,
            position: [
              basePos[0] + (c - (cols - 1) * 0.5) * sp,
              basePos[1],
              basePos[2] + (r - (rows - 1) * 0.5) * sp,
            ],
          });
        }
      }
    }
    if (out.length >= 64) break;
  }
  return out.slice(0, 64);
}

export function resolveThingInstancesDoc(doc: MotionDoc): MotionDoc {
  const defs = doc.thingDefinitions ?? [];
  if (!defs.length || !doc.beats.some((b) => b.layers.some((l) => Boolean(l.thingInstance)))) return doc;
  const byId = new Map(defs.map((d) => [d.id, d]));
  return {
    ...doc,
    beats: doc.beats.map((beat) => ({
      ...beat,
      layers: beat.layers.map((layer) => {
        if (!layer.thingInstance) return layer;
        const def = byId.get(layer.thingInstance.thingId);
        if (!def) return layer;
        const expanded = expandThingDefinitionParts(def, layer.thingInstance.slots);
        return {
          ...layer,
          kind: 'model3d' as const,
          assembly3d: 'Group3D' as const,
          parts3d: expanded,
        };
      }),
    })),
  };
}

function promoteMisclassifiedShapeVectors<T extends StageLayer>(layer: T): T {
  if (
    layer.kind === 'shape' &&
    !layer.shapeKind &&
    (Boolean(layer.vectorPrimitive) || Boolean(layer.vectorPathData))
  ) {
    let nextHeightScale = layer.heightScale;
    const isRectPrim = layer.vectorPrimitive === 'roundedRectangle' || layer.vectorPrimitive === 'rectangle';
    const labelHint = `${layer.id ?? ''} ${layer.name ?? ''}`;
    if (isRectPrim && (nextHeightScale === undefined || nextHeightScale === 1) && (layer.widthPct ?? 0) >= 35) {
      if (/(caption|pill|strip|ribbon|tag|banner)/i.test(labelHint)) {
        nextHeightScale = 0.14;
      } else if (/\bbar\b|bar\d|headline/i.test(labelHint)) {
        nextHeightScale = 0.18;
      }
    }
    return {
      ...layer,
      kind: 'vector',
      heightScale: nextHeightScale,
    };
  }
  return layer;
}

// Owner directive (import unlock): normalize is the single chokepoint every
// imported/template/agent-compiled doc passes through, so clearing locks
// here guarantees externally-authored content opens fully editable.
// Explicit in-editor padlock toggles mutate afterwards and still work.
/** Clears editable layer/beat/camera/doc locks; explicit visual timing locks survive. Pure; idempotent. */
export function strippedLocksDoc(doc: MotionDoc): MotionDoc {
  return {
    ...doc,
    locks: {},
    beats: doc.beats.map((beat) => ({
      ...beat,
      locked: false,
      camera: { ...beat.camera, locked: false },
      layers: beat.layers.map((layer) => (layer.locked ? { ...layer, locked: false } : layer)),
    })),
    globalLayers: doc.globalLayers.map((layer) => (layer.locked ? { ...layer, locked: false } : layer)),
  };
}

/**
 * Deterministic `vectorMacro` expansion lives in the shared normalize
 * pipeline so every entry point (Import JSON, project load, share links,
 * agent patches) emits real `vectorPathData`. A macro layer with geometry
 * already present passes through untouched, keeping normalization idempotent.
 */
function expandVectorMacroLayer<T extends StageLayer>(layer: T): T {
  const macro = layer.vectorMacro;
  if (!macro || (layer.vectorPathData ?? '').trim()) return layer;
  if (!(VECTOR_MACROS as readonly string[]).includes(macro)) return layer;
  return expandVectorMacro(layer as unknown as Record<string, unknown>) as unknown as T;
}

export function normalizeMotionDoc(rawDoc: MotionDoc, opts?: { preserveLocks?: boolean }): MotionDoc {
 const rawUnlocked = opts?.preserveLocks ? rawDoc : strippedLocksDoc(rawDoc);
  const healedDoc: MotionDoc = {
    ...rawUnlocked,
    globalLayers: rawUnlocked.globalLayers.map((layer) => promoteMisclassifiedShapeVectors(expandVectorMacroLayer(layer))),
    beats: rawUnlocked.beats.map((b) => {
      const upgraded = upgradeLegacyBeatIfNeeded(b, rawUnlocked.format.aspectRatio);
      return {
        ...upgraded,
        layers: upgraded.layers.map((layer) => promoteMisclassifiedShapeVectors(expandVectorMacroLayer(layer))),
      };
    }),
  };
  return resolveAutoLayoutDoc(
    resolveThingInstancesDoc(
      resolveComponentInstancesDoc(
        ensureUniqueStageIds(
          resolveMusicalTiming(healedDoc)
        )
      )
    )
  );
}

/**
 * Blueprint R3: expand beat component instances into layers. Expanded children are stripped first, so this is
 * idempotent and an instance removed from a beat leaves no orphans. Bad instances are dropped (see validateComponentInstances).
 */
export function resolveComponentInstancesDoc(doc: MotionDoc): MotionDoc {
  const components = doc.componentDefinitions;
  const touched = components.length > 0 || doc.beats.some((b) => (b.componentInstances?.length ?? 0) > 0 || b.layers.some((l) => l.layerRole === 'component'));
  if (!touched) return doc;
  return {
    ...doc,
    beats: doc.beats.map((beat) => {
      const base = beat.layers.filter((l) => !(l.layerRole === 'component' && l.id.includes('.')));
      const instances = beat.componentInstances ?? [];
      if (!instances.length) return base.length === beat.layers.length ? beat : { ...beat, layers: base };
      const { layers } = expandComponentInstances(instances, components);
      return { ...beat, layers: [...base, ...layers] };
    }),
  };
}

/** Lint-facing: every reason an instance cannot expand. Empty when the document is valid. */
export function validateComponentInstances(doc: MotionDoc): string[] {
  const components = doc.componentDefinitions;
  const errors: string[] = [];
  for (const beat of doc.beats) {
    errors.push(...expandComponentInstances(beat.componentInstances ?? [], components).errors.map((e) => `Beat ${beat.id}: ${e}`));
  }
  return errors;
}

const roundLayout = (value: number) => Math.round(value * 1000) / 1000;

/**
 * Blueprint Pillar 2 / R1 — places the children of every auto-layout container. Containers run
 * shallowest first, so a nested container is positioned by its parent before its own children are
 * placed. Children's `x`/`y` (and `widthPct` after a fill or shrink) are derived values; the container
 * is the source of truth. Runs after ID healing, so renamed IDs never break a `layoutParentId`.
 */
export function resolveAutoLayoutDoc(doc: MotionDoc): MotionDoc {
  if (!doc.beats.some((beat) => beat.layers.some((layer) => layer.autoLayout || layer.layoutParentId))) return doc;
  const aspect = resolvePixelDimensions(doc.format.aspectRatio, '1080p');
  return {
    ...doc,
    beats: doc.beats.map((beat) => ({ ...beat, layers: resolveAutoLayoutLayers(beat.layers, aspect, { archetype: doc.typography.archetype, customFontName: doc.brandKit.customFontName }) })),
  };
}

export function resolveAutoLayoutLayers(
  layers: StageLayer[],
  aspect: { width: number; height: number },
  typography?: TextBoxTypography
): StageLayer[] {
  const byId = new Map(layers.map((layer) => [layer.id, layer]));
  const parentOf = (layer: StageLayer): StageLayer | undefined => { const ids = [layer.layoutParentId, layer.parentLayerId].filter((id): id is string => Boolean(id)); for (const id of ids) { const parent = byId.get(id); if (parent?.autoLayout && parent.id !== layer.id) return parent; } if (layer.groupId && layer.componentId && (layer.kind === 'text' || layer.kind === 'metric')) { const parent = layers.find((item) => item.id !== layer.id && item.autoLayout && item.groupId === layer.groupId && item.componentId === layer.componentId); if (parent) return parent; } return undefined; };
  const depthOf = (layer: StageLayer): number => {
    let depth = 0;
    let cursor: StageLayer = layer;
    const seen = new Set<string>([layer.id]);
    while (depth < 64) { const parent = parentOf(cursor); if (!parent || seen.has(parent.id)) break; seen.add(parent.id); cursor = parent; depth++; }
    return depth;
  };
  const out = new Map(layers.map((layer) => [layer.id, layer]));
  const live = (layer: StageLayer) => out.get(layer.id) ?? layer;
  const padding = (parent: StageLayer, widthPct: number, heightPct: number) => { if (!parent.autoLayout) return { left: 0, right: 0, top: 0, bottom: 0 }; const mu = Math.min(aspect.width, aspect.height) / 100; const edges = resolveLayoutPadding({ x: 0, y: 0, widthPct, heightPct }, { ...parent.autoLayout, muXPct: mu / aspect.width * 100, muYPct: mu / aspect.height * 100 } as LayoutOptions); return { left: edges.left / Math.max(0.001, widthPct) * 100, right: edges.right / Math.max(0.001, widthPct) * 100, top: edges.top / Math.max(0.001, heightPct) * 100, bottom: edges.bottom / Math.max(0.001, heightPct) * 100 }; };
  const heightPct = (layer: StageLayer, widthPct = layer.widthPct): number => layer.kind === 'vector' ? (widthPct * aspect.width / aspect.height) * (Number(layer.vectorViewBox?.trim().split(/[\s,]+/)[3] ?? 100) / Math.max(1, Number(layer.vectorViewBox?.trim().split(/[\s,]+/)[2] ?? 100))) * (layer.heightScale ?? 1) : estimateLayoutHeightPct({ ...layer, widthPct }, aspect, typography);
  const effectiveWidth = (layer: StageLayer, seen = new Set<string>()): number => { if (layer.containerCoordinates !== 'local' || seen.has(layer.id)) return live(layer).widthPct; const parent = parentOf(layer); if (!parent) return live(layer).widthPct; seen.add(layer.id); const current = live(parent); const pw = effectiveWidth(current, seen); const p = padding(current, pw, heightPct(current, pw)); return live(layer).widthPct / 100 * pw * Math.max(0, 1 - (p.left + p.right) / 100); };
  const effectiveCenter = (layer: StageLayer, seen = new Set<string>()): { x: number; y: number } => { const current = live(layer); if (current.containerCoordinates !== 'local' || seen.has(layer.id)) return { x: current.x, y: current.y }; const parent = parentOf(current); if (!parent) return { x: current.x, y: current.y }; seen.add(layer.id); const pc = effectiveCenter(parent, seen); const pw = effectiveWidth(parent, new Set(seen)); const ph = heightPct(live(parent), pw); const p = padding(live(parent), pw, ph); return { x: pc.x - pw / 2 + p.left / 100 * pw + current.x / 100 * pw * Math.max(0, 1 - (p.left + p.right) / 100), y: pc.y - ph / 2 + p.top / 100 * ph + current.y / 100 * ph * Math.max(0, 1 - (p.top + p.bottom) / 100) }; };
  const containers = layers.filter((layer) => layer.autoLayout).sort((a, b) => depthOf(a) - depthOf(b));
  for (const container of containers) {
    const current = out.get(container.id) as StageLayer;
    const children = layers.filter((layer) => parentOf(layer)?.id === container.id && layer.id !== container.id);
    if (children.length === 0 || !current.autoLayout) {
      if (current.layoutShrunk) out.set(container.id, { ...current, layoutShrunk: false });
      continue;
    }
    const center = effectiveCenter(current); const effectiveW = effectiveWidth(current);
    const box = { x: center.x, y: center.y, widthPct: effectiveW, heightPct: heightPct(current, effectiveW) };
    const items = children.map((child) => {
      const live = out.get(child.id) as StageLayer;
      const effective = effectiveWidth(live); return { id: child.id, widthPct: effective, heightPct: heightPct(live, effective), layoutWeight: live.layoutWeight, alignSelf: live.alignSelf, margin: live.margin };
    });
    const mu = Math.min(aspect.width, aspect.height) / 100;
    const { placements, shrunk, computedBox } = layoutItemsInBox(box, { ...current.autoLayout, muXPct: mu / aspect.width * 100, muYPct: mu / aspect.height * 100 } as LayoutOptions, items);
    const nextContainerW = computedBox ? Math.max(0.5, roundLayout(computedBox.widthPct)) : current.widthPct;
    const prevContainerH = Math.max(0.5, box.heightPct);
    const nextContainerHScale =
      computedBox && computedBox.heightPct > 0
        ? Math.max(0.1, Math.min(3.0, (current.heightScale ?? 1) * (computedBox.heightPct / prevContainerH)))
        : current.heightScale;
    out.set(container.id, {
      ...current,
      widthPct: current.containerCoordinates === 'local' && computedBox ? Math.max(0.5, Math.min(96, roundLayout(nextContainerW / Math.max(0.5, effectiveW) * current.widthPct))) : nextContainerW,
      heightScale: nextContainerHScale,
      layoutShrunk: shrunk,
    });
    for (const child of children) {
      const placed = placements[child.id];
      if (!placed) continue;
      const live = out.get(child.id) as StageLayer;
      // Never write a width below the schema minimum (0.5): an out-of-range layout must not reach the document.
      const prevH = Math.max(0.5, heightPct(live, effectiveWidth(live)));
      const p = padding(current, box.widthPct, box.heightPct); const innerW = Math.max(0.5, box.widthPct * (1 - (p.left + p.right) / 100)); const innerH = Math.max(0.5, box.heightPct * (1 - (p.top + p.bottom) / 100));
      const localPlacement = live.containerCoordinates === 'local' && Boolean(live.layoutParentId === current.id || live.layoutWeight);
      const localX = (placed.x - (box.x - box.widthPct / 2 + p.left / 100 * box.widthPct)) / innerW * 100;
      const localY = (placed.y - (box.y - box.heightPct / 2 + p.top / 100 * box.heightPct)) / innerH * 100;
      const widthChanged = Boolean(live.layoutWeight || live.alignSelf === 'stretch' || current.autoLayout.align === 'stretch' || Math.abs(placed.widthPct - effectiveWidth(live)) > 0.1);
      // `align: "stretch"` on a column/stack expands the child across the
      // container's inner padded width — unless the child explicitly hugs its
      // content (`hugContent: true`), which wins over stretch. A stretched
      // boxStyle child must also stop hugging so Stage (`fit-content`) and
      // Canvas/Storyboard export (`min(bw, content)`) paint the expanded width
      // instead of the authored content width; `hugContent` unset counts as
      // "not true", so stretch applies there too.
      const selfCross = live.alignSelf && live.alignSelf !== 'auto' ? live.alignSelf : undefined;
      const stretchesWide = (current.autoLayout.mode === 'column' || current.autoLayout.mode === 'stack') && (selfCross ?? current.autoLayout.align) === 'stretch';
      const hugExplicit = live.boxStyle?.hugContent === true;
      const blockHugStretch = stretchesWide && hugExplicit;
      const pinHugOff = stretchesWide && !hugExplicit && Boolean(live.boxStyle);
      // v0.12.13 (Part 2b): text/metric children keep their AUTHORED
      // heightScale. Their box height already comes from measured text
      // (`estimateLayoutHeightPct`), so a placement/stretch ratio in deep
      // nested layouts must never rewrite it to a clamp boundary (0.1 / 3.0).
      // Containers (vector/shape/...) still rescale so the authored box can
      // absorb the computed layout height.
      const heightScaleManaged = live.kind !== 'text' && live.kind !== 'metric';
      const nextHeightScale =
        heightScaleManaged && placed.heightPct > 0 && Math.abs(placed.heightPct - prevH) > 0.25
          ? Math.max(0.1, Math.min(3.0, (live.heightScale ?? 1) * (placed.heightPct / prevH)))
          : live.heightScale;
      out.set(child.id, {
        ...live,
        x: live.containerCoordinates === 'local' ? localPlacement ? roundLayout(localX) : live.x : roundLayout(placed.x),
        y: live.containerCoordinates === 'local' ? localPlacement ? roundLayout(localY) : live.y : roundLayout(placed.y),
        widthPct: blockHugStretch
          ? live.widthPct
          : live.containerCoordinates === 'local' ? (widthChanged ? Math.max(0.5, Math.min(96, roundLayout(placed.widthPct / innerW * 100))) : live.widthPct) : Math.max(0.5, roundLayout(placed.widthPct)),
        heightScale: nextHeightScale,
        ...(pinHugOff && live.boxStyle ? { boxStyle: { ...live.boxStyle, hugContent: false } } : {}),
      });
    }
  }
  return layers.map((layer) => out.get(layer.id) as StageLayer);
}

/**
 * Blueprint R1 open item: which auto-layout containers had to shrink children to fit. Pass the AUTHORED document (the
 * raw input). Normalising a doc that was already fitted clears the flag, because its children then fit. So this runs
 * one normalisation on the authored input and reads the flag from it. Pure; returns containers in doc order.
 */
export function autoLayoutShrinkReport(doc: MotionDoc): { beatId: string; containerId: string; containerName: string }[] {
  const normalized = normalizeMotionDoc(doc);
  const out: { beatId: string; containerId: string; containerName: string }[] = [];
  for (const beat of normalized.beats) {
    for (const container of beat.layers) {
      if (container.autoLayout && container.layoutShrunk) out.push({ beatId: beat.id, containerId: container.id, containerName: container.name ?? container.id });
    }
  }
  return out;
}

const roundSec = (value: number) => Math.round(value * 1000) / 1000;

/**
 * Blueprint Pillar 10 — musical time units. Seconds stay canonical: `durationBeats` and
 * `delayBeats` are converted to seconds from `audio.bpm` on every normalization, so a tempo
 * edit rescales beat-timed content while explicitly second-timed content never moves.
 * When `delayBeats` is set it is the authoritative start and writes `inSec`.
 */
export function resolveMusicalTiming(doc: MotionDoc): MotionDoc {
  const secPerBeat = 60 / Math.max(1, doc.audio?.bpm ?? 120);
  const resolveLayer = <T extends StageLayer>(layer: T): T =>
    layer.delayBeats === undefined ? layer : { ...layer, inSec: roundSec(Math.min(30, layer.delayBeats * secPerBeat)) };
  const beats = doc.beats.map((beat) => {
    const hasBeatDuration = beat.durationBeats !== undefined;
    const hasBeatLayers = beat.layers.some((layer) => layer.delayBeats !== undefined);
    if (!hasBeatDuration && !hasBeatLayers) return beat;
    return {
      ...beat,
      durationSec: hasBeatDuration ? Math.min(30, Math.max(1, roundSec((beat.durationBeats as number) * secPerBeat))) : beat.durationSec,
      layers: beat.layers.map(resolveLayer),
    };
  });
  const globalLayers = (doc.globalLayers ?? []).map(resolveLayer);
  return { ...doc, beats, globalLayers };
}

/* ==========================================================================
   5. Multi-Provider BYOK Registry (Isolated Keys + Live Model Discovery)
   ========================================================================== */
export interface DiscoveredModel {
  supportsVision?: boolean;
  /** Provider metadata is authoritative; catalog is a vetted model-name fallback. */
  visionSource?: 'provider' | 'catalog';
  supportsAudio?: boolean;
  supportsVideo?: boolean;
  supportsReasoning?: boolean;
  supportsStructuredOutput?: boolean;
  supportsImageGeneration?: boolean;
  supportsPromptCache?: boolean;
  maxOutputTokens?: number;
  id: string;
  label: string;
  contextLength?: number;
  ownedBy?: string;
}

export interface ProviderPreset {
  id:
    | 'openai'
    | 'anthropic'
    | 'gemini'
    | 'openrouter'
    | 'groq'
    | 'meta-llama'
    | 'meta-ai'
    | 'deepseek'
    | 'xai'
    | 'nvidia'
    | 'mistral'
    | 'ollama';
  name: string;
  keyHint: string;
  baseUrl: string;
  /** True when the provider exposes a public /models catalog even before pasting an API key */
  publicModelCatalog?: boolean;
  supportsVision: boolean;
  supportsImageOrTts?: string;
}

export const AI_PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'openai',
    name: 'OpenAI',
    keyHint: 'sk-...',
    baseUrl: 'https://api.openai.com/v1',
    supportsVision: true,
    supportsImageOrTts: 'TTS + Image',
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    keyHint: 'sk-ant-...',
    baseUrl: 'https://api.anthropic.com/v1',
    supportsVision: true,
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    keyHint: 'AIza...',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    supportsVision: true,
    supportsImageOrTts: 'Gemini TTS + Imagen',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter (All Providers)',
    keyHint: 'sk-or-...',
    baseUrl: 'https://openrouter.ai/api/v1',
    publicModelCatalog: true,
    supportsVision: true,
  },
  {
    id: 'groq',
    name: 'Groq (Ultra-Fast LPU)',
    keyHint: 'gsk_...',
    baseUrl: 'https://api.groq.com/openai/v1',
    supportsVision: true,
  },
  {
    id: 'meta-llama',
    name: 'Meta Llama Official API',
    keyHint: 'LLM|...',
    baseUrl: 'https://api.llama.com/compat/v1',
    supportsVision: true,
  },
  {
    id: 'meta-ai',
    name: 'Meta AI (api.meta.ai)',
    keyHint: 'Meta AI API key',
    baseUrl: 'https://api.meta.ai/v1',
    supportsVision: true,
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    keyHint: 'sk-...',
    baseUrl: 'https://api.deepseek.com/v1',
    supportsVision: false,
  },
  {
    id: 'xai',
    name: 'xAI (Grok)',
    keyHint: 'xai-...',
    baseUrl: 'https://api.x.ai/v1',
    supportsVision: true,
  },
  {
    id: 'nvidia',
    name: 'NVIDIA NIM',
    keyHint: 'nvapi-...',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    supportsVision: true,
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    keyHint: 'Mistral API key',
    baseUrl: 'https://api.mistral.ai/v1',
    supportsVision: true,
  },
  {
    id: 'ollama',
    name: 'Local / Custom (Ollama / LM Studio)',
    keyHint: 'Optional key for local server',
    baseUrl: 'http://localhost:11434/v1',
    publicModelCatalog: true,
    supportsVision: false,
  },
];

/* ==========================================================================
   6. OpLog, Rail & Flight-Recorder Telemetry Schema
   ========================================================================== */
export const opLogEntrySchema = z.object({
  id: z.string(),
  at: z.number(),
  source: z.enum(['user', 'agent', 'system']),
  action: z.string(),
  summary: z.string(),
  qaScoreAfter: z.number(),
});
export type OpLogEntry = z.infer<typeof opLogEntrySchema>;

export const railEntrySchema = z.object({
  id: z.string(),
  at: z.number(),
  role: z.enum(['user', 'agent', 'system', 'card']),
  text: z.string(),
  openUiCode: z.string().optional(),
  cardKind: z.enum(['storyboard', 'direction', 'clarify', 'qa_report', 'info', 'context_packet']).optional(),
  cardState: z.enum(['pending', 'approved', 'notes_requested', 'completed']).optional(),
  contextPayload: z.string().optional(),
});
export type RailEntry = z.infer<typeof railEntrySchema>;

export const uiInteractionEventSchema = z.object({
  projectId: z.string().optional(),
  at: z.number(),
  route: z.string(),
  event: z.string(),
  detail: z.record(z.string(), z.unknown()).optional(),
});
export type UIInteractionEvent = z.infer<typeof uiInteractionEventSchema>;

export const aiFlightEntrySchema = z.object({
  requestId: z.string().optional(),
  generationId: z.string().optional(),
  attemptIndex: z.number().int().optional(),
  finishReason: z.string().optional(),
  inputChars: z.number().optional(),
  snapshot: z.object({ beatId: z.string(), frameProgress: z.number(), source: z.enum(['canonical-renderer', 'none']), hash: z.string().optional() }).optional(),
  execution: z.object({ status: z.enum(['committed', 'no-op', 'rejected', 'pending-confirmation', 'cancelled', 'proposal', 'reply', 'passed', 'failed']), message: z.string(), changedLayerIds: z.array(z.string()).optional(), changedFields: z.array(z.string()).optional() }).optional(),
  turnId: z.string(),
  at: z.number(),
  phase: z.enum(['clarify', 'storyboard', 'build', 'judge', 'patch', 'vision_ref', 'tts', 'bg_gen', 'keytest']),
  provider: z.string(),
  model: z.string(),
  /** Role-Based Multi-Model Routing (proposal 3.1): which role resolved this call. */
  role: z.enum(['planner', 'builder', 'visionCritic']).optional(),
  httpStatus: z.number().nullable(),
  timing: z.object({
    ttftMs: z.number().nullable(),
    totalMs: z.number(),
    streamChunks: z.number(),
    aborted: z.boolean(),
  }),
  usage: z
    .object({
      promptTokens: z.number().optional(),
      completionTokens: z.number().optional(),
      /** Prompt-cache read tokens actually served by the provider (honest telemetry, proposal 0.5.4). */
      cachedTokens: z.number().optional(),
      reasoningCharsStripped: z.number().optional(),
    })
    .optional(),
  promptDigest: z.object({
    systemPromptHash: z.string().optional(),
    aspectRatio: z.string(),
    renderMode: z.string(),
    beatCount: z.number(),
    lockedPaths: z.array(z.string()),
  }),
  rawModelOutput: z.string(),
  openUiParse: z.object({
    validStatements: z.number(),
    recoveredStatements: z.number(),
    syntaxWarnings: z.array(z.string()),
    unknownComponents: z.array(z.string()),
  }),
  linterReactions: z.object({
    autoHealed: z.array(z.string()),
    rejectedOps: z.array(z.string()),
    autoRetryTriggered: z.boolean(),
  }),
  error: z
    .object({
      code: z.string(),
      message: z.string(),
      upstreamBody: z.string().optional(),
    })
    .optional(),
  // H6/H12 diagnostics (optional; logging-only, never alters behavior):
  judgeRawText: z.string().max(8000).optional(),
  judgeOutcome: z.enum(['parsed-pass', 'parsed-fail', 'unparseable', 'call-failed', 'truncated']).optional(),
  judgeScore: z.number().optional(),
  effectiveConfig: z.object({
    temperature: z.number().optional(),
    maxOutputTokens: z.number().optional(),
    reasoningEffort: z.string().optional(),
    transport: z.enum(['proxy', 'local-direct']).optional(),
    structuredMode: z.enum(['structured', 'prompted-fallback', 'none']).optional(),
  }).optional(),
  // Instrumentation-only request census (logging-only; never alters behavior):
  requestedMaxOutputTokens: z.number().nullable().optional(),
  reasoningEffort: z.string().optional(),
  userPromptChars: z.number().optional(),
  transport: z.enum(['proxy', 'local-direct']).optional(),
  proxyDebug: z.record(z.string(), z.unknown()).optional(),
});
export type AIFlightEntry = z.infer<typeof aiFlightEntrySchema>;

export const renderDiagnosticEntrySchema = z.object({
  projectId: z.string().optional(),
  at: z.number(),
  kind: z.enum([
    'audio_sync_audit',
    'mp4_export',
    'transition_contact_sheet',
    'webgl3d_telemetry',
    'wasm_fallback',
    'camera_collision',
    /**
     * v0.14.12 (Workstream 2): a ParametricScript3D layer whose compile
     * produced zero triangles (the Stage's 0-triangle abort). Its own kind so
     * QA points at the beat/layer instead of a bare "render failed".
     */
    'parametric_compile',
    /**
     * v0.16.04 (W6): live-Stage 2.5D compositor telemetry sampled from the
     * Stage render loop (rig paints / lighting passes / pooled GPU memory),
     * so 2.5D-only projects export non-empty renderDiagnostics.
     */
    'compositor25d_telemetry',
  ]),
  fps: z.number(),
  resolution: z.string(),
  durationMs: z.number(),
  frameTimeMs: z.number().optional(),
  drawCalls: z.number().optional(),
  triangles: z.number().optional(),
  // Wave 3B (W3-G3): GPU resource + frame-time distribution telemetry.
  geometries: z.number().optional(),
  textures: z.number().optional(),
  frame0Ms: z.number().optional(),
  frameP50Ms: z.number().optional(),
  frameP95Ms: z.number().optional(),
  frameMaxMs: z.number().optional(),
  /**
   * v0.14.11 (Fix A): per-beat cut instrumentation. Emitted the first time a
   * beat activates (and again if a later frame in that beat blows 100 ms) so
   * the 14.5 s Beat 1→2 stall can be attributed to a phase instead of guessed.
   */
  cutBreakdownMs: z
    .object({
      /** Time the cut spent waiting on the parametric/GLB worker caches. */
      workerWaitMs: z.number().optional(),
      /** Synchronous procedural/GLB group construction for the incoming beat. */
      groupBuildMs: z.number().optional(),
      /** PMREM bake at the cut (0 when the open-time pre-bake was a cache hit). */
      pmremBakeMs: z.number().optional(),
      /** Off-thread `compileAsync` latency for the incoming groups. */
      compileAsyncMs: z.number().optional(),
      /** Wall-clock of the first rendered frame after the cut. */
      firstRenderMs: z.number().optional(),
      /** `renderer.info.memory.textures` delta since the previous beat. */
      textureDelta: z.number().optional(),
      /** Reflection env cache key active at the cut. */
      envKey: z.string().optional(),
    })
    .optional(),
  /**
   * v0.16.03 (Living 2.5D Gate 13): pooled-Compositor25d telemetry for
   * exports that painted rig2d parts and/or cel-lighting passes. Omitted
   * entirely when the export did no 2.5D work, so legacy diagnostics stay
   * byte-identical. `frame25dMs` is the mean per-frame wall time spent in
   * rig paints + lighting passes (telemetry only — never feeds render math).
   */
  compositor25d: z
    .object({
      /** Peak rig2d parts drawn within any single frame. */
      rig2dParts: z.number().optional(),
      /** Pooled GPU texture memory (MB) at export end; 0 on the CPU path. */
      gpuTextureMemMB: z.number().optional(),
      /** Peak enabled lighting2d passes applied in any single frame. */
      lighting2dPasses: z.number().optional(),
      /** Mean ms per frame spent in rig paints + lighting passes. */
      frame25dMs: z.number().optional(),
    })
    .optional(),
  worstAudioOffsetMs: z.number().optional(),
  encoderUsed: z.enum(['webcodecs-hw', 'wasm-fallback']).optional(),
  warnings: z.array(z.string()),
});
export type RenderDiagnosticEntry = z.infer<typeof renderDiagnosticEntrySchema>;

export const PROJECT_TRASH_RETENTION_DAYS = 3;
export const PROJECT_TRASH_RETENTION_MS = PROJECT_TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export const beatProgressStatusSchema = z.enum(['planned', 'in-progress', 'done', 'owner-approved']);
export type BeatProgressStatus = z.infer<typeof beatProgressStatusSchema>;

/** Phase 5.5 Intent & Progress Ledger: durable, structured agent memory (note-taking, not chat). */
export const intentLedgerSchema = z.object({
  goal: z.string().max(2000).default(''),
  beats: z
    .array(z.object({ beatId: z.string().min(1).max(120), status: beatProgressStatusSchema, note: z.string().max(300).default('') }))
    .max(64)
    .default([]),
  decisions: z
    .array(z.object({ id: z.string().min(1).max(80), summary: z.string().max(400), rejected: z.string().max(400).optional(), at: z.number().default(0) }))
    .max(50)
    .default([]),
  openQuestions: z.array(z.string().max(300)).max(12).default([]),
  updatedAt: z.number().default(0),
});
export type IntentLedger = z.infer<typeof intentLedgerSchema>;

export const createEmptyIntentLedger = (): IntentLedger => ({ goal: '', beats: [], decisions: [], openQuestions: [], updatedAt: 0 });

/** Read-side guarantee: older persisted records predate the ledger; fill rather than migrate. */
export const ensureIntentLedger = (ledger: IntentLedger | null | undefined): IntentLedger => ledger ?? createEmptyIntentLedger();

/** Phase 6 Creative Brief: the dealt design system the agent spends. Persisted per project. */
export const creativeBriefSchema = z.object({
  subjectKind: z.string().min(1).max(60).default('general'),
  // Stated by the model with a setBrief statement (never inferred from keywords).
  subject: z.string().max(160).default(''),
  audience: z.string().max(200).default(''),
  visualThesis: z.string().max(500).default(''),
  skillPackId: z.string().max(60).default(''),
  palette: z.object({
    accent: z.string().max(32).default('#6A3FD0'),
    secondary: z.string().max(32).default('#2BB8E6'),
    ink: z.string().max(32).default('#0B0D14'),
    paper: z.string().max(32).default('#F6F5F0'),
    stage: z.string().max(32).default('#090B12'),
  }).default({}),
  backgroundFamily: z.string().max(60).default('obsidianInk'),
  typePairing: z.object({ display: z.string().max(60).default(''), body: z.string().max(60).default(''), mono: z.string().max(60).optional() }).default({ display: '', body: '' }),
  illustrationStyle: z.string().max(60).default('flat-spot'),
  seed: z.number().int().default(1),
  // Phase 7: dealt mascot identity for launch/character films (colors are brief tokens).
  mascot: z
    .object({
      name: z.string().min(1).max(40),
      body: z.string().max(32),
      belly: z.string().max(32),
      accent: z.string().max(32),
      style: z.string().max(60).default('soft-blob'),
    })
    .optional(),
  banList: z.array(z.string().max(120)).max(24).default([]),
  positiveRules: z.array(z.string().max(200)).max(12).default([]),
  updatedAt: z.number().default(0),
});
export type CreativeBrief = z.infer<typeof creativeBriefSchema>;

/** Creation provenance: the exact build that created a project (exports carry it). */
export const createdWithSchema = z.object({
  appVersion: z.string().min(1).max(40),
  gitSha: z.string().max(64).optional(),
  buildIso: z.string().max(48).optional(),
});
export type CreatedWith = z.infer<typeof createdWithSchema>;

/**
 * Implementation Plan (plan-first building, owner directive 2026-12-02): the
 * app — not the agent — holds the build plan. The agent drafts it, the owner
 * approves / rejects / revises / overwrites it, and only then does the agent
 * build, strictly one beat per provider turn. Statuses are app-owned; the
 * agent can never advance or rewrite the plan on its own authority.
 */
export const planBeatStatusSchema = z.enum(['pending', 'building', 'awaiting-owner', 'done', 'needs-change']);
export type PlanBeatStatus = z.infer<typeof planBeatStatusSchema>;

export const planReferenceShotSchema = z.object({
  shotIndex: z.number().int().min(0).max(1023),
  referenceTimeSec: z.number().min(0).max(3600),
  timingWindowSec: z.number().min(0).max(600).optional(),
  content: z.string().max(500),
});
export type PlanReferenceShot = z.infer<typeof planReferenceShotSchema>;

export const implementationPlanBeatSchema = z.object({
  n: z.number().int().min(1).max(128),
  role: beatRoleSchema.default('premise'),
  title: z.string().max(160).default(''),
  idea: z.string().max(600).default(''),
  headline: z.string().max(200).default(''),
  voiceoverLine: z.string().max(500).default(''),
  visualDirection: z.string().max(800).default(''),
  motionNotes: z.string().max(500).default(''),
  durationSec: z.number().min(1).max(30).default(4),
  status: planBeatStatusSchema.default('pending'),
  beatId: z.string().max(120).optional(),
  plateId: z.string().max(120).optional(),
  colorMode: z.enum(['dark', 'light', 'accent']).optional(),
  componentRefs: z.array(z.string().max(120)).max(3).optional(),
  componentSlots: z.record(z.string(), z.record(z.string(), z.string().max(500))).optional(),
  heroMedium: z.enum(['3d-primitive', '3d-swarm', '3d-group', 'widget', 'metric', 'vector-schematic', 'interactive-ui', 'kinetic-type']).optional(),
  morphAnchors: z.array(z.string().max(120)).max(12).optional(),
  estimatedVoSec: z.number().min(0).max(30).optional(),
  /** Optional director reference stills pinned to this beat (Phase 1 foundation; UI in a later phase). */
  referenceShots: z.array(planReferenceShotSchema).max(32).optional(),
});
export type ImplementationPlanBeat = z.infer<typeof implementationPlanBeatSchema>;

export const implementationPlanStatusSchema = z.enum(['draft', 'building', 'awaiting-handover', 'paused', 'complete', 'rejected', 'superseded']);
export type ImplementationPlanStatus = z.infer<typeof implementationPlanStatusSchema>;

const implementationPlanShape = z.object({
  id: z.string().min(1),
  title: z.string().max(200).default(''),
  promise: z.string().max(400).default(''),
  audience: z.string().max(200).default(''),
  soundPlan: z.string().max(400).default(''),
  threeDMode: threeDModeSchema.optional(),
  totalSeconds: z.number().min(0).max(3600).default(0),
  sourcePrompt: z.string().max(2000).default(''),
  source: z.enum(['agent', 'owner-paste']).default('agent'),
  status: implementationPlanStatusSchema.default('draft'),
  beats: z.array(implementationPlanBeatSchema).max(128).default([]),
  /**
   * Handover snapshot (Phase 1 foundation; captured at hand-off, read by a later phase).
   * Beats are loose records (not beat-schema refs) so old snapshots stay parseable.
   */
  failedBeatNumber: z.number().int().min(1).max(128).optional(),
  needsChangeBeatId: z.string().max(120).optional(),
  handoverSnapshot: z.object({
    capturedAt: z.number().optional(),
    brief: z.unknown().optional(),
    brand: z.unknown().optional(),
    skillId: z.string().max(120).optional(),
    threeDMode: threeDModeSchema.optional(),
    audio: z.unknown().optional(),
    palette: z.unknown().optional(),
    beats: z.array(z.record(z.string(), z.unknown())).max(128).optional(),
    referenceShots: z.array(planReferenceShotSchema).max(64).optional(),
  }).optional(),
  createdAt: z.number().default(0),
  updatedAt: z.number().default(0),
});
export type ImplementationPlan = z.infer<typeof implementationPlanShape>;

/** Older provider plans could repeat a shot number. Array order is the authored order; repair only numbering. */
export function normalizeImplementationPlanBeatNumbers(plan: ImplementationPlan): ImplementationPlan {
  const beats = plan.beats.map((beat, index) => beat.n === index + 1 ? beat : { ...beat, n: index + 1 });
  const beatsChanged = beats.some((beat, index) => beat !== plan.beats[index]);
  const snapshot = plan.handoverSnapshot;
  const snapshotBeats = snapshot?.beats?.map((beat, index) => typeof beat.n === 'number' && beat.n !== index + 1 ? { ...beat, n: index + 1 } : beat);
  const snapshotChanged = snapshotBeats?.some((beat, index) => beat !== snapshot?.beats?.[index]);
  if (!beatsChanged && !snapshotChanged) return plan;

  let failedBeatNumber = plan.failedBeatNumber;
  if (beatsChanged && failedBeatNumber != null) {
    const matches = plan.beats.flatMap((beat, index) => beat.n === failedBeatNumber ? [index] : []);
    const linked = matches.find((index) => plan.needsChangeBeatId && plan.beats[index].beatId === plan.needsChangeBeatId);
    const actionable = matches.filter((index) => plan.beats[index].status === 'building' || plan.beats[index].status === 'needs-change');
    // A linked beat disambiguates duplicate legacy numbers; otherwise prefer a single active beat, then the historical first match.
    const target = linked ?? (actionable.length === 1 ? actionable[0] : matches[0]);
    failedBeatNumber = target != null ? target + 1 : undefined;
  }
  return {
    ...plan,
    ...(beatsChanged ? { beats } : {}),
    ...(failedBeatNumber !== plan.failedBeatNumber ? { failedBeatNumber } : {}),
    ...(snapshotChanged && snapshot ? { handoverSnapshot: { ...snapshot, beats: snapshotBeats } } : {}),
  };
}

export const implementationPlanSchema = Object.assign(implementationPlanShape.transform(normalizeImplementationPlanBeatNumbers), { shape: implementationPlanShape.shape });

export const buildModeSchema = z.enum(['manual', 'auto']);
export type BuildMode = z.infer<typeof buildModeSchema>;

export const planConcernCategorySchema = z.enum(['cat1', 'cat2', 'cat3', 'cat4', 'cat5']);
export type PlanConcernCategory = z.infer<typeof planConcernCategorySchema>;

export const pendingPlanConcernSchema = z.object({
  id: z.string().max(64).optional(),
  text: z.string().max(500),
  category: planConcernCategorySchema,
  beatN: z.number().int().min(1).max(128).nullable().optional(),
  at: z.number(),
});
export type PendingPlanConcern = z.infer<typeof pendingPlanConcernSchema>;

export const projectRecordSchema = z.object({
  id: z.string().min(1),
  sourceTemplateId: z.string().optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
  trashedAt: z.number().nullable().optional(),
  doc: motionDocSchema,
  blueprint: z
    .object({
      shotsSummary: z.string(),
      approved: z.boolean(),
      updatedAt: z.number(),
    })
    .optional(),
  rail: z.array(railEntrySchema).default([]),
  opLog: z.array(opLogEntrySchema).default([]),
  aiFlightLog: z.array(aiFlightEntrySchema).default([]),
  intentLedger: intentLedgerSchema.default({ goal: '', beats: [], decisions: [], openQuestions: [], updatedAt: 0 }),
  creativeBrief: creativeBriefSchema.optional(),
  createdWith: createdWithSchema.optional(),
  implementationPlan: implementationPlanSchema.optional(),
  /**
   * @deprecated Manual/Auto retired (Auto-only). Parse-tolerant only so old
   * projects/exports still load; cleared on load by migrateLoadedProjectRecord.
   * No production code reads this to decide behavior.
   */
  buildMode: buildModeSchema.optional(),
  /** Owner concerns queued while a build is stopped (Phase 1 foundation; consumed by a later phase). */
  pendingPlanConcerns: z.array(pendingPlanConcernSchema).max(64).optional(),
  /** Why the last build stopped; null/undefined means no recorded stop. */
  lastStopReason: z.string().max(500).nullable().optional(),
  /** Three-mode shell preference for THIS project (Plan default on new projects). Absent = global pref. */
  studioMode: z.enum(['plan', 'build', 'editor']).optional(),
  /** Origin of this project used to determine deterministic open mode. 'created' = new/blank, 'imported' = shared/imported JSON, 'template' = from a template copy. Legacy/undefined = own created project. */
  projectOrigin: z.enum(['created', 'imported', 'template']).optional(),
  /**
   * Blueprint R7: project asset library (uploaded GLB, image and font versions). Stored as its own key, not in `doc`,
   * so the motion schema, export and AI edits are unchanged. Shape is checked by `parseAssetLibrary` in src/assets.
   */
  assetLibrary: z.unknown().optional(),
});
export type ProjectRecord = z.infer<typeof projectRecordSchema>;

/**
 * Phase 1 foundation migration — loaded records only, never live in-flight
 * generation objects. Maps stale persisted values on load:
 * - buildMode 'manual'|'auto' is cleared (Manual/Auto toggle retired; undefined = default).
 * - implementationPlan.status 'building' becomes 'paused' (stale mid-build recovery; never resume silently).
 * 'paused'/'complete'/'draft'/'awaiting-handover'/'rejected'/'superseded' pass through untouched.
 * Idempotent: re-running over a migrated record returns it unchanged.
 */
export function migrateLoadedProjectRecord(record: ProjectRecord): ProjectRecord {
  let next = record;
  if (next.buildMode === 'manual' || next.buildMode === 'auto') {
    next = { ...next, buildMode: undefined };
  }
  if (next.implementationPlan) {
    let plan = normalizeImplementationPlanBeatNumbers(next.implementationPlan);
    if (plan.status === 'building') plan = { ...plan, status: 'paused' };
    if (plan !== next.implementationPlan) next = { ...next, implementationPlan: plan };
  }
  return next;
}

export const m2mProjectExportSchema = z.object({
  appVersion: z.string().optional(),
  gitSha: z.string().optional(),
  buildIso: z.string().optional(),
  format: z.literal('m2m-studio/1'),
  schemaVersion: z.number().default(2),
  exportedAt: z.string(),
  appMilestone: z.string(),
  projectId: z.string(),
  name: z.string(),
  doc: motionDocSchema,
  tokens: z.record(z.string(), z.unknown()),
  blueprint: z
    .object({
      shotsSummary: z.string(),
      approved: z.boolean(),
      updatedAt: z.number(),
    })
    .optional(),
  rail: z.array(railEntrySchema).default([]),
  opLog: z.array(opLogEntrySchema).default([]),
  intentLedger: intentLedgerSchema.optional(),
  creativeBrief: creativeBriefSchema.optional(),
  implementationPlan: implementationPlanSchema.optional(),
  buildMode: buildModeSchema.optional(),
  createdWith: createdWithSchema.optional(),
  assetLibrary: z.unknown().optional(),
  projectCreatedAt: z.string().optional(),
  diagnostics: z
    .object({
      environment: z.object({
        viewport: z.object({
          width: z.number(),
          height: z.number(),
          layoutMode: z.enum(['desktop', 'mobile']),
        }),
        userAgent: z.string(),
        webgl2Available: z.boolean(),
        webCodecsSupported: z.boolean(),
      }),
      uiInteractionLog: z.array(uiInteractionEventSchema),
      aiFlightLog: z.array(aiFlightEntrySchema),
      renderDiagnostics: z.array(renderDiagnosticEntrySchema),
      /**
       * v0.14.12 (Workstream 2) — ParametricScript3D compile diagnostics.
       *
       * An export of a doc whose parametric layers failed used to read
       * `diagnostics.warnings: []`, i.e. a broken scene recorded as a clean
       * one. Both arrays are beat/layer scoped so the report points at the
       * offending script rather than at the document as a whole.
       */
      scriptErrors: z
        .array(
          z.object({
            beatId: z.string(),
            layerId: z.string(),
            line: z.number().optional(),
            message: z.string(),
          })
        ),
      // v0.15.0 (B.3): pre-flight actor-collision lint entries (authored-data
      // extraction; identical engine to the Stage solver).
      actorCollisions: z
        .array(
          z.object({
            beatId: z.string(),
            layerId: z.string(),
            obstacleLayerId: z.string(),
            obstaclePartId: z.string().optional(),
            timeSec: z.number(),
            penetrationM: z.number(),
            modeApplied: z.enum(['warn', 'stop', 'slide']),
          })
        )
        .optional()
        .optional(),
      parametricPreFlight: z
        .array(
          z.object({
            beatId: z.string(),
            layerId: z.string(),
            kind: z.string(),
            line: z.number().optional(),
            message: z.string(),
          })
        )
        .optional(),
      // v0.17 PR1 (Pillar 6): spatial pre-flight over the RESOLVED stage —
      // near_miss (<=5 mm gap) / shallow overlap (<=5 mm) layer+part pairs
      // and spatial-anchor graph issues (cycles, missing targets), in
      // structured millimetres. Computed by lintSpatialPreflight.
      spatialPreflight: z
        .array(
          z.object({
            beatId: z.string(),
            layerId: z.string(),
            partId: z.string().optional(),
            kind: z.enum(['near_miss', 'overlap', 'anchor_cycle', 'anchor_missing']),
            gapMm: z.number().optional(),
            overlapMm: z.number().optional(),
            message: z.string(),
          })
        )
        .optional(),
      /**
       * v0.14.12 (Workstream 2): human-readable render warnings. An export of
       * a doc whose parametric layers failed used to ship `warnings: []`.
       */
      warnings: z.array(z.string()).optional(),
    })
    .optional(),
});
export type M2MProjectExport = z.infer<typeof m2mProjectExportSchema>;
