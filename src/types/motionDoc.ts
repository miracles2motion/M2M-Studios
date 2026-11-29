import { z } from 'zod';

/* ==========================================================================
   1. Aspect Ratios, Resolutions & Frame Rates (Even-Pixel H.264 Matrix)
   ========================================================================== */
export const aspectRatioSchema = z.enum(['9:16', '4:5', '1:1', '5:4', '4:3', '16:9']);
export type AspectRatio = z.infer<typeof aspectRatioSchema>;

export const resolutionTierSchema = z.enum(['720p', '1080p', '1440p', '2160p']);
export type ResolutionTier = z.infer<typeof resolutionTierSchema>;

export const fpsSchema = z.union([z.literal(24), z.literal(30), z.literal(60)]);
export type FrameRate = z.infer<typeof fpsSchema>;

export const PIXEL_MATRIX: Record<AspectRatio, Record<ResolutionTier, { width: number; height: number }>> = {
  '9:16': {
    '720p': { width: 720, height: 1280 },
    '1080p': { width: 1080, height: 1920 },
    '1440p': { width: 1440, height: 2560 },
    '2160p': { width: 2160, height: 3840 },
  },
  '4:5': {
    '720p': { width: 720, height: 900 },
    '1080p': { width: 1080, height: 1350 },
    '1440p': { width: 1440, height: 1800 },
    '2160p': { width: 2160, height: 2700 },
  },
  '1:1': {
    '720p': { width: 720, height: 720 },
    '1080p': { width: 1080, height: 1080 },
    '1440p': { width: 1440, height: 1440 },
    '2160p': { width: 2160, height: 2160 },
  },
  '5:4': {
    '720p': { width: 900, height: 720 },
    '1080p': { width: 1350, height: 1080 },
    '1440p': { width: 1800, height: 1440 },
    '2160p': { width: 2700, height: 2160 },
  },
  '4:3': {
    '720p': { width: 960, height: 720 },
    '1080p': { width: 1440, height: 1080 },
    '1440p': { width: 1920, height: 1440 },
    '2160p': { width: 2880, height: 2160 },
  },
  '16:9': {
    '720p': { width: 1280, height: 720 },
    '1080p': { width: 1920, height: 1080 },
    '1440p': { width: 2560, height: 1440 },
    '2160p': { width: 3840, height: 2160 },
  },
};

export function resolvePixelDimensions(aspect: AspectRatio, tier: ResolutionTier): { width: number; height: number } {
  return PIXEL_MATRIX[aspect][tier];
}

/* ==========================================================================
   2. Render Spectrum, Grounds, Camera, Transitions, Typography & Sound
   ========================================================================== */
export const renderModeSchema = z.enum(['2dMinimal', '2.5dSpatial', '3dTactileClay', 'hybridCinema']);
export type RenderMode = z.infer<typeof renderModeSchema>;

export const backgroundFamilySchema = z.enum([
  'grid',
  'materialStock',
  'shader',
  'threeWorld',
  'morphIllustration',
  'photo',
]);
export type BackgroundFamily = z.infer<typeof backgroundFamilySchema>;

export const backgroundPresetSchema = z.enum([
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
  // Family C: Single-Pass GLSL Shaders
  'silkFolds',
  'auroraCurtains',
  'topographicSeismic',
  'flutedGlassRefraction',
  'volumetricGodRays',
  'waterCaustics',
  'bayerOrderedDither',
  'halftoneScreen',
  'lineEngraving',
  // Family D: Featherweight Three.js Worlds
  'dotTerrainWave',
  'dottedGlobe3D',
  'architecturalSunlitBlinds',
  'painterlyRidgelines',
  'kineticMonoliths3D',
  // Family E: Morphing Illustrations & Pictures
  'morphStoryHorizon',
  'customPhoto',
  'aiGeneratedPhoto',
]);
export type BackgroundPreset = z.infer<typeof backgroundPresetSchema>;

export const stageMoodSchema = z.enum([
  'warmPaper',
  'alabasterGrid',
  'obsidianInk',
  'editorialIvory',
  'mineralSlate',
  'brandWash',
  'studioCyclorama',
]);
export type StageMood = z.infer<typeof stageMoodSchema>;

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
  'ClayDominoChain',
  'ExpressiveClayOrb',
  'Text3DMonument',
]);
export type CardWidgetKind = z.infer<typeof cardWidgetKindSchema>;

export const cameraRigSchema = z.object({
  preset: cameraAnglePresetSchema.default('gentleDrift'),
  pitchX: z.number().min(-45).max(45).default(0),
  yawY: z.number().min(-45).max(45).default(0),
  rollZ: z.number().min(-15).max(15).default(0),
  zoom: z.number().min(0.6).max(2.5).default(1),
  dof: z.number().min(0).max(1).default(0.2),
  shutterBlur: z.boolean().default(true),
  locked: z.boolean().default(false),
});
export type CameraRig = z.infer<typeof cameraRigSchema>;

export const beatRoleSchema = z.enum(['hook', 'premise', 'mechanism', 'rule', 'consequence', 'cta']);
export type BeatRole = z.infer<typeof beatRoleSchema>;

export const beatLayoutSchema = z.enum(['autoReflow', 'solo', 'stack', 'split', 'warning', 'cta']);
export type BeatLayout = z.infer<typeof beatLayoutSchema>;

export const beatNodeSchema = z.object({
  id: z.string().min(1),
  role: beatRoleSchema.default('premise'),
  durationSec: z.number().min(1.0).max(15.0).default(3.0),
  headline: z.string().max(240).default('Short, *punchy* headline.'),
  voiceoverLine: z.string().max(320).default(''),
  calloutPill: z.string().max(90).optional(),
  metricValue: z.string().max(32).optional(),
  metricLabel: z.string().max(64).optional(),
  layout: beatLayoutSchema.default('autoReflow'),
  cardWidget: cardWidgetKindSchema.default('none'),
  isHero: z.boolean().default(false),
  morphId: z.string().max(40).optional(),
  transitionOut: transitionPresetSchema.default('floodShapeMorph'),
  camera: cameraRigSchema.default({}),
  locked: z.boolean().default(false),
});
export type BeatNode = z.infer<typeof beatNodeSchema>;

export const brandKitSchema = z.object({
  id: z.string().default('m2'),
  name: z.string().default('M2M Studio'),
  accent: z.string().default('#6A3FD0'),
  secondary: z.string().default('#2BB8E6'),
  inkDark: z.string().default('#06070C'),
  inkLight: z.string().default('#F5F6F8'),
  paperWarm: z.string().default('#F6F5F0'),
  stageDark: z.string().default('#090A0F'),
  warningAmber: z.string().default('#D97706'),
  logos: z
    .object({
      gradient: z.string().default('/brands/m2/logo-gradient.png'),
      white: z.string().default('/brands/m2/logo-white.png'),
      black: z.string().default('/brands/m2/logo-black.png'),
    })
    .default({}),
  ctaHandle: z.string().default('M2M Studio'),
  specAdDisclaimer: z.string().default(''),
});
export type BrandKit = z.infer<typeof brandKitSchema>;

export const motionDocSchema = z.object({
  title: z.string().min(1).max(90).default('Untitled Motion Film'),
  templateId: z.string().default('explainer'),
  renderMode: renderModeSchema.default('2.5dSpatial'),
  format: z
    .object({
      aspectRatio: aspectRatioSchema.default('9:16'),
      resolutionTier: resolutionTierSchema.default('1080p'),
      fps: fpsSchema.default(30),
      posterizeFps: z.union([z.literal(0), z.literal(8), z.literal(12)]).default(0),
      seamlessLoop: z.boolean().default(false),
    })
    .default({}),
  background: z
    .object({
      family: backgroundFamilySchema.default('grid'),
      preset: backgroundPresetSchema.default('swissHairlineGrid'),
      stageMood: stageMoodSchema.default('warmPaper'),
      textZoneClearMask: z.boolean().default(true),
      counterLightTone: z.enum(['sand', 'sky', 'sage', 'brand', 'none']).default('brand'),
      floorReflection: z.boolean().default(false),
      flatSilhouetteMode: z.boolean().default(false),
    })
    .default({}),
  typography: z
    .object({
      archetype: typographyArchetypeSchema.default('geometricModern'),
      entranceMode: z.enum(['wordBlurRise', 'editorialMaskSlide', 'scaleSnapLock', 'focusPull']).default('wordBlurRise'),
      enableText3DHero: z.boolean().default(false),
    })
    .default({}),
  audio: z
    .object({
      soundPack: soundPackSchema.default('warmTactile'),
      sfxVolume: z.number().min(0).max(1).default(0.82),
      bpm: z.union([z.literal(97), z.literal(110), z.literal(120), z.literal(128)]).default(120),
      musicBed: z.enum(['none', 'warmPulse', 'minimalPluck', 'editorialDrone', 'lofiChord']).default('warmPulse'),
      musicVolume: z.number().min(0).max(1).default(0.35),
      voiceoverEnabled: z.boolean().default(false),
    })
    .default({}),
  brandKit: brandKitSchema.default({}),
  beats: z.array(beatNodeSchema).min(1).default([]),
  locks: z.record(z.string(), z.boolean()).default({}),
});
export type MotionDoc = z.infer<typeof motionDocSchema>;

/* ==========================================================================
   3. Multi-Provider BYOK Registry (Including Meta AI & Meta Llama API!)
   ========================================================================== */
export interface ProviderPreset {
  id:
    | 'meta-ai'
    | 'meta-llama'
    | 'anthropic'
    | 'gemini'
    | 'openai'
    | 'nvidia'
    | 'openrouter'
    | 'groq'
    | 'mistral'
    | 'ollama';
  name: string;
  keyHint: string;
  baseUrl: string;
  defaultModels: string[];
  supportsVision: boolean;
  supportsImageOrTts?: string;
}

export const AI_PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'meta-ai',
    name: 'Meta AI (Muse / api.meta.ai)',
    keyHint: 'Meta AI API key',
    baseUrl: 'https://api.meta.ai/v1',
    defaultModels: ['muse-spark-1.3', 'muse-wonder-1.0', 'muse-image-1.0'],
    supportsVision: true,
    supportsImageOrTts: 'muse-image-1.0',
  },
  {
    id: 'meta-llama',
    name: 'Meta Llama Official API',
    keyHint: 'LLM|...',
    baseUrl: 'https://api.llama.com/compat/v1',
    defaultModels: [
      'Llama-4-Maverick-17B-128E-Instruct-FP8',
      'Llama-4-Scout-17B-16E-Instruct-FP8',
      'Llama-3.3-70B-Instruct',
    ],
    supportsVision: true,
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    keyHint: 'sk-ant-...',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModels: ['claude-sonnet-4-5', 'claude-opus-4-5', 'claude-haiku-4-5'],
    supportsVision: true,
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    keyHint: 'AIza...',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModels: ['gemini-2.5-pro', 'gemini-2.5-flash'],
    supportsVision: true,
    supportsImageOrTts: 'Gemini TTS + Imagen',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    keyHint: 'sk-...',
    baseUrl: 'https://api.openai.com/v1',
    defaultModels: ['gpt-4.1', 'gpt-4o', 'o4-mini'],
    supportsVision: true,
    supportsImageOrTts: 'gpt-4o-mini-tts + gpt-image-1',
  },
  {
    id: 'nvidia',
    name: 'NVIDIA NIM',
    keyHint: 'nvapi-...',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    defaultModels: ['meta/llama-3.3-70b-instruct', 'deepseek-ai/deepseek-r1', 'qwen/qwen2.5-72b-instruct'],
    supportsVision: true,
  },
  {
    id: 'openrouter',
    name: 'OpenRouter (All Models)',
    keyHint: 'sk-or-...',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModels: ['anthropic/claude-sonnet-4.5', 'google/gemini-2.5-pro', 'deepseek/deepseek-r1'],
    supportsVision: true,
  },
  {
    id: 'groq',
    name: 'Groq (Ultra-Fast LPU)',
    keyHint: 'gsk_...',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModels: ['llama-3.3-70b-versatile', 'meta-llama/llama-4-scout-17b-16e-instruct'],
    supportsVision: true,
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    keyHint: 'Mistral API key',
    baseUrl: 'https://api.mistral.ai/v1',
    defaultModels: ['mistral-large-latest', 'pixtral-large-latest'],
    supportsVision: true,
  },
  {
    id: 'ollama',
    name: 'Local / Custom (Ollama / LM Studio)',
    keyHint: 'Optional key',
    baseUrl: 'http://localhost:11434/v1',
    defaultModels: ['qwen2.5-coder:32b', 'llama3.3:latest'],
    supportsVision: false,
  },
];

/* ==========================================================================
   4. Museware-Style OpLog, Rail & Flight-Recorder Telemetry Schema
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
  cardKind: z.enum(['storyboard', 'direction', 'qa_report', 'info']).optional(),
  cardState: z.enum(['pending', 'approved', 'notes_requested', 'completed']).optional(),
});
export type RailEntry = z.infer<typeof railEntrySchema>;

export const uiInteractionEventSchema = z.object({
  at: z.number(),
  route: z.string(),
  event: z.string(),
  detail: z.record(z.string(), z.unknown()).optional(),
});
export type UIInteractionEvent = z.infer<typeof uiInteractionEventSchema>;

export const aiFlightEntrySchema = z.object({
  turnId: z.string(),
  at: z.number(),
  phase: z.enum(['clarify', 'storyboard', 'build', 'patch', 'vision_ref', 'tts', 'bg_gen', 'keytest']),
  provider: z.string(),
  model: z.string(),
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
      reasoningCharsStripped: z.number().optional(),
    })
    .optional(),
  promptDigest: z.object({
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
});
export type AIFlightEntry = z.infer<typeof aiFlightEntrySchema>;

export const renderDiagnosticEntrySchema = z.object({
  at: z.number(),
  kind: z.enum(['audio_sync_audit', 'mp4_export', 'transition_contact_sheet']),
  fps: z.number(),
  resolution: z.string(),
  durationMs: z.number(),
  worstAudioOffsetMs: z.number().optional(),
  encoderUsed: z.enum(['webcodecs-hw', 'wasm-fallback']).optional(),
  warnings: z.array(z.string()),
});
export type RenderDiagnosticEntry = z.infer<typeof renderDiagnosticEntrySchema>;

export const projectRecordSchema = z.object({
  id: z.string().min(1),
  createdAt: z.number(),
  updatedAt: z.number(),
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
});
export type ProjectRecord = z.infer<typeof projectRecordSchema>;

export const m2mProjectExportSchema = z.object({
  format: z.literal('m2m-studio/1'),
  schemaVersion: z.number().default(1),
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
    })
    .optional(),
});
export type M2MProjectExport = z.infer<typeof m2mProjectExportSchema>;
