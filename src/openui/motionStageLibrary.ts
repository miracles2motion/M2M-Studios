import {
  createLibrary,
  createParser,
  createStreamingParser,
  defineComponent,
  generateSystemPrompt,
  isElementNode,
  mergeStatements,
  type ElementNode,
  type ParseResult,
} from '@openuidev/lang-core';
import { z } from 'zod/v4';
import { applyVectorCommand, vectorCommandSchema } from '../vector/vectorCommands';
import { synchronizeVectorSymbols } from '../vector/vectorScene';
import { computeVoiceoverAutoSyncDoc } from '../audio/eventsBus';
import { resolveStudioVoiceProfile } from '../audio/voiceCatalog';
import { healAndLintAIDoc, type QAReport } from '../ops/lintMotionDoc';
import {
  fitDocToSafeZone,
  transformBeatForAspectRatio,
} from '../ops/safeZoneEngine';
import { normalizeHexInput } from '../shell/HexColorField';
import { getDefaultWidgetData } from '../stage/widgets/MotionWidgets';
import {
  aspectRatioSchema,
  backgroundFamilySchema,
  backgroundPresetSchema,
  beatRoleSchema,
  beatStaggerModeSchema,
  cameraAnglePresetSchema,
  cardWidgetKindSchema,
  dioramaAssemblySchema,
  ensureUniqueStageIds,
  layerEasingSchema,
  layerEntranceSchema,
  layerExitSchema,
  layerLoopMotionSchema,
  material3dPresetSchema,
  motionDocSchema,
  musicBedSchema,
  renderModeSchema,
  shapeKindSchema,
  soundPackSchema,
  stageLayerSchema,
  stageMoodSchema,
  transitionPresetSchema,
  typographyArchetypeSchema,
  vectorPrimitiveSchema,
  voiceStyleSchema,
  type AspectRatio,
  type BackgroundFamily,
  type BackgroundPreset,
  type BeatNode,
  type BeatRole,
  type CameraAnglePreset,
  type CardWidgetKind,
  type DioramaAssemblyKind,
  type Material3DPreset,
  type MotionDoc,
  type RenderMode,
  type ShapeKind,
  type SoundPack,
  type StageLayer,
  type VectorPrimitive,
  type StageMood,
  type TransitionPreset,
  type TtsVoiceId,
  type TypographyArchetype,
  type VoiceStyle,
} from '../types/motionDoc';

/* ==========================================================================
   1. OpenUI Lang Motion Stage Component Library (`@openuidev/lang-core`)
   ========================================================================== */

const noopRenderer = () => null;

export const StageConfigComp = defineComponent({
  name: 'StageConfig',
  description:
    'Global film art direction. aspectRatio: "9:16"|"16:9"|"1:1"|"4:5"|"5:4"|"4:3". renderMode: "2dMinimal"|"2.5dSpatial"|"3dTactileClay"|"hybridCinema". stageMood (12 distinct cinema color worlds — NEVER repeat the same mood across unrelated films!): "midnightNavy"|"emeraldNocturne"|"espressoVelvet"|"cyberViolet"|"crimsonNoir"|"studioCyclorama"|"editorialIvory"|"alabasterGrid"|"brandWash"|"mineralSlate"|"obsidianInk"|"warmPaper". bgFamily & bgPreset (33 curated grounds — NEVER default to silkFolds or swissHairlineGrid out of habit!): (1) bgFamily="shader" -> "auroraCurtains"|"waterCaustics"|"volumetricGodRays"|"topographicSeismic"|"flutedGlassRefraction"|"lineEngraving"|"halftoneScreen"|"bayerOrderedDither"|"silkFolds"; (2) bgFamily="grid" -> "gridPulseBeams"|"perspectiveHorizonGrid"|"isometricBlueprint"|"concentricArcs"|"dotMatrixMargin"|"crosshairLedger"|"swissHairlineGrid"; (3) bgFamily="materialStock" -> "cottonRagWatercolor"|"japaneseWashiBacklit"|"risographPrint"|"corrugatedCardboard"|"wovenBookcloth"|"brushedTitanium"|"warmPaperClassic"|"obsidianAnodized"; (4) bgFamily="threeWorld" (use when NO foreground Model3DLayer) -> "dottedGlobe3D"|"dotTerrainWave"|"orbitalRings3D"|"kineticMonoliths3D"|"painterlyRidgelines"|"architecturalSunlitBlinds"|"voxelSteps"; (5) bgFamily="morphIllustration" -> "morphStoryHorizon". typeArchetype (6): "geometricModern"|"editorialAuthority"|"swissKinetic"|"precisionGrotesk"|"humanistCreator"|"systemsMono". soundPack: "warmTactile"|"cleanGlass"|"editorialAnalog"|"silent". bpm: 97|110|120|128. Optional Studio Look & Audio controls: lightingRig ("softboxCyclorama"|"macroKeyLight"), counterLightTone ("brand"|"sky"|"sand"|"sage"), floorReflection (true|false), musicBed ("warmPulse"|"pianoChord"|"minimalPluck"|"acousticMarimba"|"editorialDrone"|"electricChill"|"lofiChord"|"analogGroove"|"none"), posterizeFps (0|8|12).',
  props: z.object({
    aspectRatio: z.string(),
    renderMode: z.string(),
    stageMood: z.string(),
    bgFamily: z.string(),
    bgPreset: z.string(),
    typeArchetype: z.string(),
    soundPack: z.string().optional(),
    bpm: z.number().optional(),
    seamlessLoop: z.boolean().optional(),
    lightingRig: z.string().optional(),
    counterLightTone: z.string().optional(),
    floorReflection: z.boolean().optional(),
    musicBed: z.string().optional(),
    posterizeFps: z.number().optional(),
  }),
  component: noopRenderer,
});

export const BrandPaletteComp = defineComponent({
  name: 'BrandPalette',
  description:
    'Project brand palette hex colors (6-digit hex strings). accentHex colors *asterisk* highlight words, 3D accent meshes, and widget primary signals; secondaryHex colors secondary accents and supporting shapes. Only modify palette when the user asks to change colors, fix poor contrast/palette, or redesign visual taste.',
  props: z.object({
    accentHex: z.string(),
    secondaryHex: z.string().optional(),
    name: z.string().optional(),
  }),
  component: noopRenderer,
});

export const AudioMixComp = defineComponent({
  name: 'AudioMix',
  description:
    'Full 4-track audio & live CC0 sound search controller! soundPack: "warmTactile"|"cleanGlass"|"editorialAnalog"|"silent". musicBed (8 distinct loops): "warmPulse"|"pianoChord"|"minimalPluck"|"acousticMarimba"|"editorialDrone"|"electricChill"|"lofiChord"|"analogGroove"|"none". musicSearchQuery: pass a descriptive search query (e.g. "ambient synth pad", "cinematic percussion loop", "acoustic guitar warm", "electronic tech groove") to search the live Openverse CC0 catalog for a fresh non-repeating music track whenever the user dislikes a preset or asks for a custom sound! sfxSearchQuery: optional CC0 transition whoosh/impact search query (e.g. "soft air whoosh"). fadeInSec (0..5s, default 0.8), fadeOutSec (0..6s, default 1.6), fadeCurve ("sCurve"|"cinematicSwell"|"linear"), beatTransitionStyle ("subtleDip"|"riserSwell"|"none").',
  props: z.object({
    soundPack: z.string().optional(),
    musicBed: z.string().optional(),
    musicSearchQuery: z.string().optional(),
    sfxSearchQuery: z.string().optional(),
    fadeInSec: z.number().optional(),
    fadeOutSec: z.number().optional(),
    fadeCurve: z.string().optional(),
    beatTransitionStyle: z.string().optional(),
    sfxEnabled: z.boolean().optional(),
    transitionSfxEnabled: z.boolean().optional(),
    autoLayerSfxEnabled: z.boolean().optional(),
    elementSfxEnabled: z.boolean().optional(),
    sfxVolume: z.number().optional(),
    musicEnabled: z.boolean().optional(),
    musicVolume: z.number().optional(),
    metronomeEnabled: z.boolean().optional(),
    voiceBreathPause: z.number().optional(),
  }),
  component: noopRenderer,
});

export const VoiceConfigComp = defineComponent({
  name: 'VoiceConfig',
  description:
    'Studio AI Voiceover, Voice Casting & Prosody Controller! Controls Track 3 voiceover ON/OFF (`voiceoverEnabled`: true|false), selects from 16 distinct Studio Neural Voices (`ttsVoice`) across US/UK/AU/NG accents, tunes speaking speed (`voiceRate`: 0.65..1.45, default 1.0), pitch (`voicePitch`: -6..+6 semitones, default 0), volume (`voiceVolume`: 0..1, default 0.95), auto-syncs beat durations (`autoSync`: true|false), and sets `voiceStyle` ("natural"|"cinematic"|"energetic"|"calm"|"documentary"). 16 Available Voices: "onyx" (Deep Cinema Baritone US Male), "ryan" (British Documentary UK Male), "fable" (Warm Storyteller UK Male), "echo" (Velvet Late-Night US Male), "brian" (Confident Tech Founder US Male), "nova" (Warm Product Lead US Female), "ash" (Industrial Precision US Male), "alloy" (Crisp Systems Guide US Male), "sage" (Calm FinTech Analyst US Female), "emma" (Crisp Studio Anchor US Female), "sonia" (British Editorial UK Female), "shimmer" (Velvet Atelier US Female), "coral" (Energetic Creator US Female), "aria" (Expressive Keynote US Female), "william" (Coastal Studio AU Male), "ezinne" (Warm Global Studio NG Female). Emit `voice = VoiceConfig(false)` to turn voiceover OFF without deleting script/clips, or `voice = VoiceConfig(true, "ryan", 0.95, -1.0, 0.95, true, "documentary")` to cast a voice, adjust speed/pitch, and auto-sync all beats!',
  props: z.object({
    voiceoverEnabled: z.boolean(),
    ttsVoice: z.string().optional(),
    voiceRate: z.number().optional(),
    voicePitch: z.number().optional(),
    voiceVolume: z.number().optional(),
    autoSync: z.boolean().optional(),
    voiceStyle: z.string().optional(),
  }),
  component: noopRenderer,
});

export const CameraShotComp = defineComponent({
  name: 'CameraShot',
  description:
    'Virtual 6-DoF camera rig for a beat. Exact presets (9): "frontClean", "gentleDrift", "isometricLeft", "isometricRight", "heroTiltReveal", "dutchEditorial", "macroCursorZoom", "topDownTabletop", "orbitSweep". Vary camera direction across consecutive beats (e.g. isometricLeft -> gentleDrift -> isometricRight -> frontClean). Keep |pitchX|<=24, |yawY|<=24; lock final CTA beat to CameraShot("frontClean", 0, 0, 0, 1.0, 0).',
  props: z.object({
    preset: z.string(),
    pitchX: z.number().optional(),
    yawY: z.number().optional(),
    rollZ: z.number().optional(),
    zoom: z.number().optional(),
    dof: z.number().optional(),
  }),
  component: noopRenderer,
});

export const TextLayerComp = defineComponent({
  name: 'TextLayer',
  description:
    '2D kinetic typography block (supports Typewriter, Word Stagger, Letter Wave, Cipher Scramble, Highlight Sweep & Marquee!). Wrap 1-2 key impact words in *asterisks* for brand accent color, ~tilde~ for underline, and / for intentional line breaks. Roles: "hero"|"title"|"subtitle"|"caption"|"monoLabel". colorTone: "primary"|"secondary"|"accent"|"custom". entrance (18): "typewriter"|"wordStagger"|"letterWave"|"scrambleDecode"|"highlightSweep"|"wordBlurRise"|"editorialMaskSlide"|"scaleSnapLock"|"focusPull"|"slideLeft"|"slideRight"|"slideUp"|"slideDown"|"dropBounce"|"popSpring"|"elasticPop"|"marqueeScroll"|"none". Optional delaySec (0..2.5s), fontWeight (400..900), customColor, easing ("auto"|"easeOut"|"easeIn"|"easeInOut"|"springGentle"|"springBouncy"|"overshootSnap"|"elasticBounce"|"linear"), loopMotion ("none"|"marqueeLeft"|"marqueeRight"|"floatIdle"|"pulseBreath"|"pendulumSway"), exitAnimation ("none"|"fadeOut"|"slideUpOut"|"slideDownOut"|"scaleShrinkOut"|"blurDissolveOut"|"zoomPopOut"), entranceDurationSec (0.15..2.5s), loopSpeed (0.2..3.5).',
  props: z.object({
    text: z.string(),
    textRole: z.string().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    widthPct: z.number().optional(),
    align: z.string().optional(),
    fontSizeMu: z.number().optional(),
    colorTone: z.string().optional(),
    entrance: z.string().optional(),
    delaySec: z.number().optional(),
    fontWeight: z.number().optional(),
    customColor: z.string().optional(),
    easing: z.string().optional(),
    loopMotion: z.string().optional(),
    exitAnimation: z.string().optional(),
    entranceDurationSec: z.number().optional(),
    loopSpeed: z.number().optional(),
  }),
  component: noopRenderer,
});

export const MetricLayerComp = defineComponent({
  name: 'MetricLayer',
  description:
    'Tabular count-up hero number or statistic (e.g. "-68%", "2.4x", "99.99%", "23 MIN") with sub-label. entrance: "scaleSnapLock"|"popSpring"|"elasticPop"|"wordBlurRise"|"slideUp". Optional easing, loopMotion, exitAnimation.',
  props: z.object({
    metricValue: z.string(),
    metricLabel: z.string().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    fontSizeMu: z.number().optional(),
    align: z.string().optional(),
    entrance: z.string().optional(),
    easing: z.string().optional(),
    loopMotion: z.string().optional(),
    exitAnimation: z.string().optional(),
  }),
  component: noopRenderer,
});

export const WidgetLayerComp = defineComponent({
  name: 'WidgetLayer',
  description:
    'Choreographed UI Metaphor Card. Exact widgetKind enum (17): "CodeDiffWindow", "DualRailEasing", "SparklineTrend", "LockSecurity", "ProcessFlow", "BeforeAfterWipe", "OdometerStat", "StaggerBars", "TimelineKeyframes", "ChatSequence", "FocusSpotlight", "ToggleChoice", "BentoRevealGrid", "LayeredStackFan", "DeviceFrameCard", "BarGrowth". entrance: "slideRight"|"slideUp"|"popSpring"|"elasticPop"|"scaleSnapLock"|"focusPull". Optional cardChrome ("glass"|"solid"|"minimal"), easing, loopMotion, exitAnimation.',
  props: z.object({
    widgetKind: z.string(),
    title: z.string().optional(),
    primaryText: z.string().optional(),
    secondaryText: z.string().optional(),
    items: z.array(z.string()).optional(),
    values: z.array(z.number()).optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    widthPct: z.number().optional(),
    entrance: z.string().optional(),
    cardChrome: z.string().optional(),
    easing: z.string().optional(),
    loopMotion: z.string().optional(),
    exitAnimation: z.string().optional(),
    delaySec: z.number().optional(),
  }),
  component: noopRenderer,
});

export const Model3DLayerComp = defineComponent({
  name: 'Model3DLayer',
  description:
    'Volumetric Three.js 3D Pixar-Clay, SDF Hardware, or Beveled Text3D centerpiece. Exact assembly3d options (18): "SdfHardwarePod", "SdfMonolithDevice", "Vault3DSafe", "ClayDominoChain", "ClockworkGears3D", "CoinStack3D", "BalanceScale3D", "RocketStage3D", "MagnetAttract3D", "FunnelDrop3D", "ToggleSwitch3D", "Tower3DBars", "FloatingIslandPedestal", "FocusCoreDome", "ExpressiveClayOrb", "BouncingMarblesScatter", "ExtrudedText3D" (max 1-3 hero words in text3dContent!). material3d (5): "pixarSoftClay"|"glossyVinylToy"|"brushedMetal"|"frostedGlass"|"mattePaperCraft". entrance (12): "dropBounce"|"slideDown"|"slideUp"|"slideLeft"|"slideRight"|"popSpring"|"elasticPop"|"scaleSnapLock"|"none". colorTone: "accent"|"secondary"|"primary". spinSpeed: rad/s Y-rotation. squashIntensity: 0..0.6. Optional easing, loopMotion ("none"|"floatIdle"|"pulseBreath"|"pendulumSway"), exitAnimation.',
  props: z.object({
    assembly3d: z.string(),
    material3d: z.string().optional(),
    text3dContent: z.string().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    widthPct: z.number().optional(),
    scale: z.number().optional(),
    entrance: z.string().optional(),
    colorTone: z.string().optional(),
    spinSpeed: z.number().optional(),
    squashIntensity: z.number().optional(),
    easing: z.string().optional(),
    loopMotion: z.string().optional(),
    exitAnimation: z.string().optional(),
  }),
  component: noopRenderer,
});

export const ShapeLayerComp = defineComponent({
  name: 'ShapeLayer',
  description:
    'Architectural accent line or callout. Exact shapeKind: "pillLine" (crisp horizontal accent rule!)|"arrowRight"|"crosshair"|"frameBox". NEVER place "circleOrb" as a random ball under text or on CTA beats! Optional easing, loopMotion, exitAnimation.',
  props: z.object({
    shapeKind: z.string(),
    colorTone: z.string().optional(),
    fillMode: z.string().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    widthPct: z.number().optional(),
    easing: z.string().optional(),
    loopMotion: z.string().optional(),
    exitAnimation: z.string().optional(),
  }),
  component: noopRenderer,
});

export const LogoLayerComp = defineComponent({
  name: 'LogoLayer',
  description: 'Existing uploaded raster logo asset. Preserve its statement ID and asset identity. Use this component only to patch x, y, widthPct, scale, rotationDeg, or opacity; never replace it with a ShapeLayer.',
  props: z.object({
    name: z.string(), x: z.number().optional(), y: z.number().optional(), widthPct: z.number().optional(),
    scale: z.number().optional(), rotationDeg: z.number().optional(), opacity: z.number().optional(),
  }),
  component: noopRenderer,
});

export const VectorLayerComp = defineComponent({
  name: 'VectorLayer',
  description: `Editable SVG-compatible geometry. primitive: ${vectorPrimitiveSchema.options.join('|')}. pathData is SVG geometry. The optional final settings string is authoritative StageLayer JSON: preserve exact persistent id, vectorViewBox, vectorFill/vectorStroke/vectorMaskPaint (kind, color, secondaryColor, angleDeg, opacity, stops [{offset,color,opacity}], startX/startY/endX/endY), vectorClipPathData, vectorMaskMode/Opacity, vectorNodeTypes, vectorFillRule, vectorStrokeWidth/Linecap/Linejoin, vectorMiterLimit, vectorDashArray/Offset, vectorTrimStart/End/Animated, vectorPoints/InnerRadius/OuterRadius/CornerRadius, vectorArcStart/End, vectorTurns/Waves/Amplitude, vectorRepeaterCopies/Rotation/Scale/OpacityEnd, vectorSymbolId/SourceId and layer transforms.`,
  props: z.object({
    primitive: z.string(), pathData: z.string().optional(), x: z.number().optional(), y: z.number().optional(),
    widthPct: z.number().optional(), fillColor: z.string().optional(), fillColor2: z.string().optional(),
    strokeColor: z.string().optional(), strokeWidth: z.number().optional(), trimAnimated: z.boolean().optional(),
    points: z.number().optional(), innerRadius: z.number().optional(), copies: z.number().optional(),
    copyRotation: z.number().optional(), copyScale: z.number().optional(),
    settings: z.string().max(100000).optional().describe('Authoritative JSON object of StageLayer properties. Preserve the persistent id and all unrequested properties. Supports every vector paint (kind/color/secondaryColor/angleDeg/opacity/stops/startX/startY/endX/endY), viewBox, fill rule, nodes, caps/joins/miter/dashes, trim, primitive parameters, masks, symbols, transforms and motion property.'),
  }),
  component: noopRenderer,
});

export const VectorEditComp = defineComponent({
  name: 'VectorEdit',
  description: 'Transactional vector operation shared with the human editor. operation: set|convert|union|subtract|intersect|exclude|divide|trim|merge|compound|release|join|split|outline|offset|repair|round|insertNode|deleteNode|moveNode|moveHandle|nodeType|alignNodes|reverse|simplify|open|close|flipHorizontal|flipVertical|rotate|normalize|mask|unmask|createSymbol|createInstance|detachSymbol. layerIds are persistent vector ids in selection order (base first, cutter/mask second). options is a JSON object: patch, node, nodes, x, y, handle(in|out), nodeType(corner|smooth|symmetric), alignment(x|y|distributeX|distributeY), tolerance, distance, radius, degrees, close, maskMode or symbolId. Add the operation reference to MotionVideo vectorEdits (8th argument). Invalid or locked edits reject the whole transaction.',
  props: z.object({ operation: z.string(), layerIds: z.array(z.string()), options: z.string().max(100000).optional() }),
  component: noopRenderer,
});

const AnyStageLayerRef = z.union([
  TextLayerComp.ref,
  MetricLayerComp.ref,
  WidgetLayerComp.ref,
  Model3DLayerComp.ref,
  ShapeLayerComp.ref,
  LogoLayerComp.ref,
  VectorLayerComp.ref,
]);

export const BeatComp = defineComponent({
  name: 'Beat',
  description:
    'One timed scene shot on the timeline. role: "hook"|"premise"|"mechanism"|"rule"|"consequence"|"cta". durationSec: snappy 2.6..3.8s (average ~3.2s; NEVER make slow 5.0s slides — add more beats for longer films!). Exact transitionOut (13): "zPortalFlyThrough"|"whipPanDirectional"|"magicMoveMorph"|"floodShapeMorph"|"focusRackDissolve"|"verticalEditorialPush"|"edgeOnOrbitSwap"|"hingedDepthSwing"|"softScaleThrough"|"splitColumnShutter"|"baselineMaskWipe"|"blurCrossfade"|"worldCameraContinuous". Optional morphId, staggerMode ("simultaneous"|"staggerCascade"|"sequentialHold"), childExit ("none"|"fadeOut"|"slideUpOut"|"slideDownOut"|"scaleShrinkOut"|"blurDissolveOut"|"zoomPopOut"), bgMood ("darkObsidian"|"editorialCream"|"brandTinted"|"electricGradient").',
  props: z.object({
    role: z.string(),
    durationSec: z.number(),
    layers: z.array(AnyStageLayerRef),
    transitionOut: z.string().optional(),
    camera: z.optional(CameraShotComp.ref),
    voiceoverLine: z.string().optional(),
    morphId: z.string().optional(),
    staggerMode: z.string().optional(),
    childExit: z.string().optional(),
    bgMood: z.string().optional(),
  }),
  component: noopRenderer,
});

export const SafeZoneFitComp = defineComponent({
  name: 'SafeZoneFit',
  description:
    'First-class Safe-Zone Solver Tool! Automatically fits, de-collides, and proportionally resizes elements so every layer bounding box stays strictly inside the active orientation Safe Zone (9:16 Reels/TikTok: X 7%..93%, Y 11%..82%; 16:9 Widescreen: X 7%..93%, Y 10%..88%; 1:1 Square: X 8%..92%, Y 9%..89%; 4:5 Portrait: X 7%..93%, Y 9%..87%). Emit `sf = SafeZoneFit("all", true)` whenever the user asks to fix safe zones, pull elements inside safe margins, or convert aspect ratios!',
  props: z.object({
    scope: z.string().optional(),
    allowResize: z.boolean().optional(),
  }),
  component: noopRenderer,
});

export const MotionVideoComp = defineComponent({
  name: 'MotionVideo',
  description:
    'Root motion graphics film document containing StageConfig, ordered Beat[] shots, optional BrandPalette, optional AudioMix, optional SafeZoneFit, and optional VoiceConfig.',
  props: z.object({
    title: z.string(),
    config: StageConfigComp.ref,
    beats: z.array(BeatComp.ref),
    brandPalette: z.optional(BrandPaletteComp.ref),
    audioMix: z.optional(AudioMixComp.ref),
    safeZoneFit: z.optional(SafeZoneFitComp.ref),
    voiceConfig: z.optional(VoiceConfigComp.ref),
    vectorEdits: z.array(VectorEditComp.ref).max(32).optional(),
  }),
  component: noopRenderer,
});

export const motionStageLibrary = createLibrary({
  id: 'm2m-motion-stage',
  root: 'MotionVideo',
  components: [
    MotionVideoComp,
    StageConfigComp,
    BrandPaletteComp,
    AudioMixComp,
    VoiceConfigComp,
    SafeZoneFitComp,
    BeatComp,
    CameraShotComp,
    TextLayerComp,
    MetricLayerComp,
    WidgetLayerComp,
    Model3DLayerComp,
    ShapeLayerComp,
    LogoLayerComp,
    VectorLayerComp,
    VectorEditComp,
  ],
  componentGroups: [
    {
      name: 'Film Structure',
      components: [
        'MotionVideo',
        'StageConfig',
        'BrandPalette',
        'AudioMix',
        'VoiceConfig',
        'SafeZoneFit',
        'Beat',
        'CameraShot',
      ],
    },
    {
      name: 'Freeform Stage Layers',
      components: ['TextLayer', 'MetricLayer', 'WidgetLayer', 'Model3DLayer', 'ShapeLayer', 'LogoLayer', 'VectorLayer', 'VectorEdit'],
    },
  ],
});

const motionStageJsonSchema = motionStageLibrary.toJSONSchema();

/* ==========================================================================
   2. System Prompt Builder for Full Build vs Surgical `mergeStatements` Patch
   ========================================================================== */

export function buildMotionStageSystemPrompt(opts: {
  editMode: boolean;
  currentOpenUiProgram: string;
  approvedStoryboardSummary?: string;
  artDirectionDirective?: string;
  durationDirective?: string;
  lockedSummary: string[];
}): string {
  const basePrompt = generateSystemPrompt({
    library: motionStageLibrary.toSpec(),
    promptOptions: {
      editMode: opts.editMode,
      inlineMode: false,
      toolCalls: false,
      bindings: false,
      builtinFunctions: false,
      preamble:
        'You are the M2M Studio Creative Director & Cinematographer. Output ONLY pure OpenUI Lang statements (no markdown prose outside code, no JSON blobs). Put `root = MotionVideo(...)` and `cfg = StageConfig(...)` FIRST at the top of your output so progressive streaming locks the full beat list immediately.',
      additionalRules: [
        'VECTOR WORKBENCH PARITY: VectorLayer settings is authoritative validated StageLayer JSON; preserve exact persistent ids and all unrequested vector properties. Never reconstruct a vector with a reduced preset to edit another property. For geometry operations use VectorEdit, not guessed paths: edit = VectorEdit("union", ["persistent-base-id", "persistent-cutter-id"], "{}"); nofit = SafeZoneFit("", false); root = MotionVideo("Project title", cfg, [b1], palette, audio, nofit, voice, [edit]). Retain EVERY existing beat reference in root. Use set with {"patch":{...}} for precise property changes, masks, gradients and primitive parameters. Symbol instances share master geometry and paint; detach before structural edits. Never claim an operation succeeded if it was rejected.',
        'ATMOSPHERE & BACKGROUND VARIETY LAW (CRITICAL — NEVER REPEAT THE SAME BACKGROUND TWICE!): We have 12 distinct stageMood color worlds ("midnightNavy", "emeraldNocturne", "espressoVelvet", "cyberViolet", "crimsonNoir", "studioCyclorama", "editorialIvory", "alabasterGrid", "brandWash", "mineralSlate", "obsidianInk", "warmPaper") and 33 backgrounds across 5 families. Match the mood & ground creatively to each specific brief: e.g. History / War / Heritage -> "espressoVelvet" + "lineEngraving" or "editorialIvory" + "topographicSeismic"; Beauty / Fashion / Luxury / Launch -> "crimsonNoir" + "waterCaustics" or "studioCyclorama" + "cottonRagWatercolor"; Global Cloud / Network / Infra -> "midnightNavy" + "dottedGlobe3D" or "gridPulseBeams"; Finance / Wealth / Growth -> "emeraldNocturne" + "concentricArcs" or "flutedGlassRefraction"; AI / Creative / Futurism -> "cyberViolet" + "auroraCurtains" or "perspectiveHorizonGrid". NEVER lazily copy "silkFolds" or "swissHairlineGrid" from an existing blank state!',
        'CHOREOGRAPHY, TWO-TIER SUBTITLE & ZERO-OVERLAP SPATIAL LAW: On widescreen ("16:9", "5:4", "4:3"), keep Left Column at x=27, widthPct=40, align="left" (if 1 headline only: y=48, fontSizeMu=6.0; if Headline + Factual Subtitle: Headline at y=33, fontSizeMu=5.8 and Subtitle at y=61, fontSizeMu=2.35, colorTone="secondary", entrance="wordBlurRise") paired with Right Column WidgetLayer/Model3DLayer at x=74, y=50, widthPct=38, scale=1.05, entrance="slideRight" or "popSpring". Keep widget items concise (2-4 words per pill, max 4 items) so text never spills past parent card edges! On vertical ("9:16", "4:5"), stack Headline at x=50, y=22, widthPct=84, Subtitle at x=50, y=39, widthPct=82, fontSizeMu=2.35, and Widget/3D at x=50, y=68, widthPct=82.',
        'SAFE ZONE & CROSS-ORIENTATION LAW (CRITICAL): Every layer’s FULL rendered bounding box [left..right%, top..bottom%] (accounting for widthPct, fontSizeMu, heightScale, and scale!) MUST stay inside the orientation Safe Zone: 9:16 -> X=[7%..93%], Y=[11%..82%] (never place widgets or text below y=69% on 9:16 because the bottom 18% is TikTok/Reels UI!); 16:9 -> X=[7%..93%], Y=[10%..88%] (remember 16:9 has shorter pixel height so widgets & multi-line text occupy ~1.8x more vertical %!); 1:1 -> X=[8%..92%], Y=[9%..89%]; 4:5 -> X=[7%..93%], Y=[9%..87%]. You can invoke `sf = SafeZoneFit("all", true)` in any patch to run the deterministic Safe-Zone Auto-Fit & Resize Solver across the film.',
        'CTA END-CARD PURITY LAW: NEVER place a ShapeLayer("circleOrb", ...) or random floating ball under text or on CTA beats! Final CTA beat must be a bold, centered hero TextLayer at x=50, y=50, widthPct=78, fontSizeMu=7.2, entrance="scaleSnapLock" (optionally accented by a crisp horizontal ShapeLayer("pillLine", "accent", "solid", 50, 64, 28)).',
        'VIBRANT 3D & WIDGET TASTE LAW: Always set Model3DLayer colorTone to "accent" or "secondary" (never grey "primary"!) and choose structured assemblies ("SdfHardwarePod", "Vault3DSafe", "ClayDominoChain", "ClockworkGears3D", "CoinStack3D", "RocketStage3D", "BalanceScale3D", "FocusCoreDome"). Vary camera presets ("isometricLeft" -> "gentleDrift" -> "isometricRight" -> "frontClean") and transitions ("zPortalFlyThrough", "whipPanDirectional", "magicMoveMorph", "focusRackDissolve") across beats!',
        'ANTI-SLOP & DURATION OBEDIENCE LAW: Never emit generic eyebrow chips ("01 · RHYTHM LAW"), never copy placeholder text from syntax examples, and NEVER write meta-jokes about video duration — if an Approved Storyboard Blueprint has N beats, you MUST emit ALL N beats (`b1`..`bN`) faithfully!',
        opts.lockedSummary.length > 0
          ? `LOCKED PATHS (DO NOT MODIFY): ${opts.lockedSummary.join(', ')}`
          : 'Respect user aspect ratio unless explicitly asked to switch orientation.',
      ],
      examples: [
        [
          'root = MotionVideo("Topic Title", cfg, [b1, b2, b3])',
          'cfg = StageConfig("16:9", "hybridCinema", "midnightNavy", "grid", "gridPulseBeams", "geometricModern", "cleanGlass", 120, false, "softboxCyclorama", "sky", true, "minimalPluck", 0)',
          'c1 = CameraShot("isometricLeft", 8, -13, 0, 1.04, 0.22)',
          'l1_1 = TextLayer("Open with a *concrete hook* tailored to the brief.", "hero", 29, 48, 44, "left", 6.4, "primary", "wordBlurRise")',
          'l1_2 = WidgetLayer("SparklineTrend", "Live Signal", "Momentum", "+142%", [], [18, 31, 49, 68, 86, 94], 74, 50, 42, "slideRight")',
          'b1 = Beat("hook", 3.6, [l1_1, l1_2], "zPortalFlyThrough", c1, "Spoken voiceover line for beat one.")',
          'c2 = CameraShot("isometricRight", -6, 12, 0, 1.04, 0.2)',
          'l2_1 = TextLayer("Show the *core mechanism* in motion.", "title", 30, 46, 44, "left", 6.0, "primary", "scaleSnapLock")',
          'l2_2 = Model3DLayer("ClockworkGears3D", "brushedMetal", "", 74, 50, 42, 1.05, "popSpring", "accent", 0.6, 0)',
          'b2 = Beat("mechanism", 3.8, [l2_1, l2_2], "whipPanDirectional", c2, "Spoken voiceover line for beat two.")',
          'c3 = CameraShot("frontClean", 0, 0, 0, 1.0, 0)',
          'l3_1 = TextLayer("Close with *one decisive call*.", "hero", 50, 50, 76, "center", 7.2, "primary", "scaleSnapLock")',
          'b3 = Beat("cta", 3.2, [l3_1], "blurCrossfade", c3, "Closing voiceover call to action.")',
        ].join('\n'),
        [
          'root = MotionVideo("Archival Chronicle", cfg, [b1, b2])',
          'cfg = StageConfig("9:16", "2.5dSpatial", "espressoVelvet", "shader", "lineEngraving", "editorialAuthority", "editorialAnalog", 110, false, "macroKeyLight", "sand", true, "editorialDrone", 0)',
          'c1 = CameraShot("heroTiltReveal", 6, -8, 0, 1.04, 0.18)',
          'l1_1 = TextLayer("History turns on *unseen hinges*.", "hero", 50, 27, 82, "left", 6.8, "primary", "editorialMaskSlide")',
          'l1_2 = WidgetLayer("ProcessFlow", "Chronicle", "Key Era", "Turning Point", ["Origin", "Escalation", "Resolution"], [], 50, 65, 82, "slideUp")',
          'b1 = Beat("hook", 4.2, [l1_1, l1_2], "verticalEditorialPush", c1, "History turns on unseen hinges.")',
          'c2 = CameraShot("frontClean", 0, 0, 0, 1.0, 0)',
          'l2_1 = TextLayer("Every era leaves *its mark*.", "hero", 50, 50, 80, "center", 7.0, "primary", "scaleSnapLock")',
          'b2 = Beat("cta", 3.4, [l2_1], "blurCrossfade", c2, "Every era leaves its mark.")',
        ].join('\n'),
      ],
    },
  });

  const contextSections: string[] = [basePrompt];
  if (opts.artDirectionDirective) {
    contextSections.push(`\n## Fresh Art Direction Mandate\n${opts.artDirectionDirective}`);
  }
  if (opts.durationDirective) {
    contextSections.push(`\n## Target Duration & Beat Count Contract\n${opts.durationDirective}`);
  }
  if (opts.approvedStoryboardSummary) {
    contextSections.push(`\n## Approved Storyboard Blueprint (YOU MUST BUILD EVERY SINGLE SHOT BELOW!)\n${opts.approvedStoryboardSummary}`);
  }
  contextSections.push(`\n## Current MotionDoc State (OpenUI Lang)\n\`\`\`openui-lang\n${opts.currentOpenUiProgram}\n\`\`\``);

  if (opts.editMode) {
    contextSections.push(
      '\n## Surgical Patch Instructions\nEmit ONLY the changed or newly added OpenUI Lang statements (e.g. `l2_1 = ...`, `b2 = ...`, or `cfg = ...`, plus `root = MotionVideo(...)` only if beat order/count changed). Unmentioned statements are preserved automatically via `mergeStatements`.'
    );
  }

  return contextSections.join('\n');
}

/* ==========================================================================
   3. Deterministic Serializer: `MotionDoc -> OpenUI Lang`
   ========================================================================== */

function q(val: string): string {
  return JSON.stringify(val);
}

function n1(val: number): string {
  return Number(val.toFixed(2)).toString();
}

export function docToOpenUILang(doc: MotionDoc): string {
  const lines: string[] = [];

  lines.push(
    `cfg = StageConfig(${q(doc.format.aspectRatio)}, ${q(doc.renderMode)}, ${q(
      doc.background.stageMood
    )}, ${q(doc.background.family)}, ${q(doc.background.preset)}, ${q(
      doc.typography.archetype
    )}, ${q(doc.audio.soundPack)}, ${doc.audio.bpm}, ${doc.format.seamlessLoop}, ${q(
      doc.background.lightingRig
    )}, ${q(doc.background.counterLightTone)}, ${doc.background.floorReflection}, ${q(
      doc.audio.musicBed
    )}, ${doc.format.posterizeFps})`
  );

  lines.push(
    `palette = BrandPalette(${q(doc.brandKit.accent)}, ${q(doc.brandKit.secondary)}, ${q(
      doc.brandKit.name
    )})`
  );

  lines.push(
    `audio = AudioMix(${q(doc.audio.soundPack)}, ${q(doc.audio.musicBed)}, ${q(
      doc.audio.musicSearchQuery ?? ''
    )}, ${q(doc.audio.sfxSearchQuery ?? '')}, ${n1(doc.audio.musicFadeInSec ?? 0.8)}, ${n1(
      doc.audio.musicFadeOutSec ?? 1.6
    )}, ${q(doc.audio.musicFadeCurve ?? 'sCurve')}, ${q(
      doc.audio.beatTransitionStyle ?? 'subtleDip'
    )}, ${Boolean(doc.audio.sfxEnabled)}, ${Boolean(doc.audio.transitionSfxEnabled)}, ${Boolean(
      doc.audio.autoLayerSfxEnabled
    )}, ${Boolean(doc.audio.elementSfxEnabled)}, ${n1(doc.audio.sfxVolume ?? 0.82)}, ${Boolean(
      doc.audio.musicEnabled
    )}, ${n1(doc.audio.musicVolume ?? 0.35)}, ${Boolean(doc.audio.metronomeEnabled)}, ${n1(
      doc.audio.voiceBreathPause ?? 1
    )})`
  );

  lines.push(
    `voice = VoiceConfig(${Boolean(doc.audio.voiceoverEnabled)}, ${q(
      doc.audio.ttsVoice ?? 'onyx'
    )}, ${Number((doc.audio.voiceRate ?? 1.0).toFixed(2))}, ${n1(
      doc.audio.voicePitch ?? 0
    )}, ${Number((doc.audio.voiceoverVolume ?? 0.95).toFixed(2))}, false, ${q(
      doc.audio.voiceStyle ?? 'natural'
    )})`
  );

  const beatRefs: string[] = [];

  doc.beats.forEach((beat, bIdx) => {
    const bNum = bIdx + 1;
    const camId = `c${bNum}`;
    beatRefs.push(`b${bNum}`);

    lines.push(
      `${camId} = CameraShot(${q(beat.camera.preset)}, ${n1(beat.camera.pitchX)}, ${n1(
        beat.camera.yawY
      )}, ${n1(beat.camera.rollZ)}, ${n1(beat.camera.zoom)}, ${n1(beat.camera.dof)})`
    );

    const layerRefs: string[] = [];
    beat.layers.forEach((lyr, lIdx) => {
      const lId = `l${bNum}_${lIdx + 1}`;
      layerRefs.push(lId);

      if (lyr.kind === 'text') {
        const hasMotionExtras =
          (lyr.easing && lyr.easing !== 'auto') ||
          (lyr.loopMotion && lyr.loopMotion !== 'none') ||
          (lyr.exitAnimation && lyr.exitAnimation !== 'none') ||
          (lyr.entranceDurationSec && Math.abs(lyr.entranceDurationSec - 0.55) > 0.02) ||
          (lyr.loopSpeed && Math.abs(lyr.loopSpeed - 1) > 0.02);
        const extraArgs = hasMotionExtras
          ? `, ${n1(lyr.delaySec ?? 0)}, ${lyr.fontWeight ?? 700}, ${q(
              lyr.customColor ?? ''
            )}, ${q(lyr.easing ?? 'auto')}, ${q(lyr.loopMotion ?? 'none')}, ${q(
              lyr.exitAnimation ?? 'none'
            )}, ${n1(lyr.entranceDurationSec ?? 0.55)}, ${n1(lyr.loopSpeed ?? 1)}`
          : lyr.customColor || lyr.colorTone === 'custom'
          ? `, ${n1(lyr.delaySec ?? 0)}, ${lyr.fontWeight ?? 700}, ${q(lyr.customColor ?? '')}`
          : lyr.delaySec && lyr.delaySec > 0
          ? `, ${n1(lyr.delaySec)}`
          : '';
        lines.push(
          `${lId} = TextLayer(${q(lyr.text ?? '')}, ${q(lyr.textRole ?? 'title')}, ${n1(
            lyr.x
          )}, ${n1(lyr.y)}, ${n1(lyr.widthPct)}, ${q(lyr.align)}, ${n1(lyr.fontSizeMu)}, ${q(
            lyr.colorTone
          )}, ${q(lyr.entrance)}${extraArgs})`
        );
      } else if (lyr.kind === 'metric') {
        lines.push(
          `${lId} = MetricLayer(${q(lyr.metricValue ?? '94%')}, ${q(lyr.metricLabel ?? '')}, ${n1(
            lyr.x
          )}, ${n1(lyr.y)}, ${n1(lyr.fontSizeMu)}, ${q(lyr.align)}, ${q(lyr.entrance)})`
        );
      } else if (lyr.kind === 'widget') {
        const wk = lyr.widgetKind && lyr.widgetKind !== 'none' ? lyr.widgetKind : 'SparklineTrend';
        const wd = lyr.widgetData ?? getDefaultWidgetData(wk);
        const chromeArg = lyr.cardChrome && lyr.cardChrome !== 'glass' ? `, ${q(lyr.cardChrome)}` : '';
        lines.push(
          `${lId} = WidgetLayer(${q(wk)}, ${q(lyr.widgetTitle ?? '')}, ${q(wd.primaryText ?? '')}, ${q(
            wd.secondaryText ?? ''
          )}, ${JSON.stringify((wd.items ?? []).slice(0, 6))}, ${JSON.stringify(
            (wd.values ?? []).slice(0, 8)
          )}, ${n1(lyr.x)}, ${n1(lyr.y)}, ${n1(lyr.widthPct)}, ${q(lyr.entrance)}${chromeArg})`
        );
      } else if (lyr.kind === 'logo') {
        lines.push(`${lId} = LogoLayer(${q(lyr.name)}, ${n1(lyr.x)}, ${n1(lyr.y)}, ${n1(lyr.widthPct)}, ${n1(lyr.scale)}, ${n1(lyr.rotationDeg)}, ${n1(lyr.opacity)})`);
      } else if (lyr.kind === 'vector') {
        lines.push(`${lId} = VectorLayer(${q(lyr.vectorPrimitive ?? 'path')}, ${q(lyr.vectorPathData ?? '')}, ${n1(lyr.x)}, ${n1(lyr.y)}, ${n1(lyr.widthPct)}, ${q(lyr.vectorFill?.color ?? 'currentColor')}, ${q(lyr.vectorFill?.secondaryColor ?? '')}, ${q(lyr.vectorStroke?.color ?? '')}, ${n1(lyr.vectorStrokeWidth ?? 2)}, ${Boolean(lyr.vectorTrimAnimated)}, ${lyr.vectorPoints ?? 5}, ${n1(lyr.vectorInnerRadius ?? 0.48)}, ${lyr.vectorRepeaterCopies ?? 1}, ${n1(lyr.vectorRepeaterRotation ?? 0)}, ${n1(lyr.vectorRepeaterScale ?? 1)}, ${q(JSON.stringify(lyr))})`);
      } else if (lyr.kind === 'model3d') {
        const tone3d = lyr.colorTone === 'primary' ? 'accent' : lyr.colorTone;
        lines.push(
          `${lId} = Model3DLayer(${q(lyr.assembly3d ?? 'FocusCoreDome')}, ${q(
            lyr.material3d ?? 'pixarSoftClay'
          )}, ${q(lyr.text3dContent ?? '')}, ${n1(lyr.x)}, ${n1(lyr.y)}, ${n1(lyr.widthPct)}, ${n1(
            lyr.scale
          )}, ${q(lyr.entrance)}, ${q(tone3d)}, ${n1(lyr.spinSpeed ?? 0)}, ${n1(
            lyr.squashIntensity ?? 0
          )})`
        );
      } else {
        lines.push(
          `${lId} = ShapeLayer(${q(lyr.shapeKind ?? 'pillLine')}, ${q(lyr.colorTone)}, ${q(
            lyr.fillMode
          )}, ${n1(lyr.x)}, ${n1(lyr.y)}, ${n1(lyr.widthPct)})`
        );
      }
    });

    lines.push(
      `b${bNum} = Beat(${q(beat.role)}, ${n1(beat.durationSec)}, [${layerRefs.join(', ')}], ${q(
        beat.transitionOut
      )}, ${camId}, ${q(beat.voiceoverLine ?? '')}${beat.morphId ? `, ${q(beat.morphId)}` : ''})`
    );
  });

  lines.push(`root = MotionVideo(${q(doc.title)}, cfg, [${beatRefs.join(', ')}], palette, audio)`);
  return lines.join('\n');
}

/* ==========================================================================
   4. Reasoning Stripper & Code Fence Extractor
   ========================================================================== */

export function extractOpenUICodeAndReasoning(rawText: string): {
  code: string;
  reasoningCharsStripped: number;
} {
  let reasoningCharsStripped = 0;

  // Strip closed <think>...</think> blocks (DeepSeek R1, Qwen QwQ, etc.)
  let cleaned = rawText.replace(/<think>[\s\S]*?<\/think>/gi, (match) => {
    reasoningCharsStripped += match.length;
    return '';
  });

  // Strip unclosed <think>... tail while mid-stream
  const unclosedIdx = cleaned.search(/<think>/i);
  if (unclosedIdx >= 0) {
    reasoningCharsStripped += cleaned.length - unclosedIdx;
    cleaned = cleaned.slice(0, unclosedIdx);
  }

  // Extract fenced openui-lang / openui / plain code block if model wrapped output in backticks
  const fenceMatch = cleaned.match(/```(?:openui-lang|openui|txt|text)?\s*\n([\s\S]*?)(?:```|$)/i);
  if (fenceMatch && fenceMatch[1].trim().length > 0) {
    cleaned = fenceMatch[1];
  }

  // Keep valid assignment / continuation lines, stripping stray conversational prose lines
  const lines = cleaned.split('\n');
  const kept: string[] = [];
  let inMultilineExpr = 0;

  for (const line of lines) {
    const t = line.trim();
    if (!t || t.startsWith('//') || t.startsWith('#')) continue;
    const isAssignment = /^[A-Za-z_$][A-Za-z0-9_$]*\s*=/.test(t);
    if (isAssignment || inMultilineExpr > 0) {
      kept.push(line);
      for (const ch of t) {
        if (ch === '(' || ch === '[') inMultilineExpr++;
        else if (ch === ')' || ch === ']') inMultilineExpr = Math.max(0, inMultilineExpr - 1);
      }
    }
  }

  return {
    code: kept.join('\n').trim(),
    reasoningCharsStripped,
  };
}

/* ==========================================================================
   5. Safe Enum Coercers + AST ElementNode -> Validated `MotionDoc` Mapper
   ========================================================================== */

function pickEnum<T extends string>(
  options: readonly T[],
  candidate: unknown,
  fallback: T
): T {
  if (typeof candidate === 'string') {
    const exact = options.find((o) => o === candidate);
    if (exact) return exact;
    const ci = options.find((o) => o.toLowerCase() === candidate.toLowerCase().trim());
    if (ci) return ci;
  }
  return fallback;
}

function mapLayerNode(
  node: ElementNode,
  beatIndex: number,
  layerIndex: number,
  allLayerNodes: ElementNode[],
  aspect: AspectRatio,
  previous?: StageLayer
): StageLayer | null {
  const p = node.props;
  const totalLayersInBeat = allLayerNodes.length;
  const isWide = aspect === '16:9' || aspect === '4:3' || aspect === '5:4';
  const allTextBeat = allLayerNodes.every((el) => el.typeName === 'TextLayer');
  const hasVisualLayer = allLayerNodes.some(
    (el) =>
      el.typeName === 'WidgetLayer' ||
      el.typeName === 'Model3DLayer' ||
      el.typeName === 'MetricLayer'
  );
  const textLayerNodes = allLayerNodes.filter((el) => el.typeName === 'TextLayer');
  const textSlotIndex = textLayerNodes.indexOf(node);

  // Smart two-tier Heading + Subtitle layout defaults:
  // - Text-only beat with Heading + Subtitle: stack vertically centered (y=40, y=63) — NEVER split left/right!
  // - Widescreen beat with Heading + Subtitle + Visual: stack text on left (x=30, y=38 & y=62), visual on right (x=74, y=50)!
  let defaultX = 50;
  let defaultY =
    totalLayersInBeat <= 1 ? 50 : layerIndex === 0 ? 28 : Math.min(82, 28 + layerIndex * 36);

  if (allTextBeat && totalLayersInBeat >= 2) {
    defaultX = 50;
    defaultY = layerIndex === 0 ? 40 : Math.min(82, 40 + layerIndex * 23);
  } else if (isWide && hasVisualLayer) {
    if (node.typeName === 'TextLayer') {
      defaultX = 30;
      defaultY =
        textLayerNodes.length >= 2
          ? textSlotIndex <= 0
            ? 38
            : Math.min(80, 38 + textSlotIndex * 24)
          : 50;
    } else if (
      node.typeName === 'WidgetLayer' ||
      node.typeName === 'Model3DLayer' ||
      node.typeName === 'MetricLayer'
    ) {
      defaultX = 73;
      defaultY = 50;
    }
  } else if (!isWide && hasVisualLayer && textLayerNodes.length >= 2) {
    if (node.typeName === 'TextLayer') {
      defaultX = 50;
      defaultY = textSlotIndex <= 0 ? 22 : Math.min(48, 22 + textSlotIndex * 16);
    } else {
      defaultX = 50;
      defaultY = 70;
    }
  } else if (totalLayersInBeat === 2 && isWide) {
    defaultX = layerIndex === 0 ? 31 : 72;
  }

  const id = node.statementId || `lyr_b${beatIndex + 1}_${layerIndex + 1}`;
  const x = typeof p.x === 'number' ? p.x : defaultX;
  const y = typeof p.y === 'number' ? p.y : defaultY;
  const z = 14 + layerIndex * 10;

  const commonEasing = pickEnum(layerEasingSchema.options, p.easing, 'auto');
  const commonLoopMotion = pickEnum(layerLoopMotionSchema.options, p.loopMotion, 'none');
  const commonExitAnimation = pickEnum(layerExitSchema.options, p.exitAnimation, 'none');
  const commonEntranceDur =
    typeof p.entranceDurationSec === 'number' && Number.isFinite(p.entranceDurationSec)
      ? Math.max(0.1, Math.min(3.5, p.entranceDurationSec))
      : 0.55;
  const commonLoopSpeed =
    typeof p.loopSpeed === 'number' && Number.isFinite(p.loopSpeed)
      ? Math.max(0.1, Math.min(4.0, p.loopSpeed))
      : 1.0;

  if (node.typeName === 'TextLayer') {
    const text = typeof p.text === 'string' ? p.text : '';
    if (!text.trim()) return null;
    const role = pickEnum(
      ['hero', 'title', 'subtitle', 'caption', 'monoLabel'] as const,
      p.textRole,
      textSlotIndex <= 0 ? 'hero' : 'subtitle'
    );
    const align = pickEnum(
      ['left', 'center', 'right'] as const,
      p.align,
      x >= 44 && x <= 56 ? 'center' : 'left'
    );
    const parsedCustomHex =
      typeof p.customColor === 'string' ? normalizeHexInput(p.customColor) : null;
    const colorTone = pickEnum(
      ['primary', 'secondary', 'accent', 'custom'] as const,
      p.colorTone,
      parsedCustomHex ? 'custom' : role === 'subtitle' ? 'secondary' : 'primary'
    );
    const entrance = pickEnum(layerEntranceSchema.options, p.entrance, 'wordBlurRise');
    const resolvedDelay =
      typeof p.delaySec === 'number' && p.delaySec >= 0 && p.delaySec <= 4
        ? p.delaySec
        : Number(Math.min(1.2, layerIndex * 0.16).toFixed(2));
    const resolvedWeight =
      typeof p.fontWeight === 'number' && p.fontWeight >= 300 && p.fontWeight <= 900
        ? Math.round(p.fontWeight)
        : role === 'subtitle' || role === 'caption'
        ? 500
        : 800;

    return stageLayerSchema.parse({
      id,
      kind: 'text',
      name: role === 'hero' ? 'Hero Headline' : role === 'subtitle' ? 'Subtitle' : 'Text Layer',
      text,
      textRole: role,
      x,
      y,
      z,
      widthPct:
        typeof p.widthPct === 'number'
          ? p.widthPct
          : isWide && hasVisualLayer
          ? 44
          : 82,
      align,
      fontSizeMu:
        typeof p.fontSizeMu === 'number'
          ? p.fontSizeMu
          : role === 'hero'
          ? 6.2
          : role === 'subtitle'
          ? 3.7
          : 5.2,
      fontWeight: resolvedWeight,
      colorTone: colorTone === 'custom' && !parsedCustomHex ? 'primary' : colorTone,
      customColor: parsedCustomHex ?? undefined,
      entrance,
      easing: commonEasing,
      loopMotion: commonLoopMotion,
      exitAnimation: commonExitAnimation,
      entranceDurationSec: commonEntranceDur,
      loopSpeed: commonLoopSpeed,
      delaySec: resolvedDelay,
    });
  }

  if (node.typeName === 'MetricLayer') {
    const val = typeof p.metricValue === 'string' ? p.metricValue : '94%';
    return stageLayerSchema.parse({
      id,
      kind: 'metric',
      name: 'Key Stat',
      metricValue: val,
      metricLabel: typeof p.metricLabel === 'string' ? p.metricLabel : '',
      x,
      y,
      z,
      widthPct: isWide && totalLayersInBeat > 1 ? 42 : 76,
      align: pickEnum(['left', 'center', 'right'] as const, p.align, 'center'),
      fontSizeMu: typeof p.fontSizeMu === 'number' ? p.fontSizeMu : 10.5,
      entrance: pickEnum(layerEntranceSchema.options, p.entrance, 'scaleSnapLock'),
      easing: commonEasing,
      loopMotion: commonLoopMotion,
      exitAnimation: commonExitAnimation,
    });
  }

  if (node.typeName === 'WidgetLayer') {
    const validWidgets = cardWidgetKindSchema.options.filter((w) => w !== 'none') as CardWidgetKind[];
    const rawKind = typeof p.widgetKind === 'string' ? p.widgetKind.trim() : '';
    const widgetAliasMap: Record<string, CardWidgetKind> = {
      WalletKey: 'LockSecurity',
      KeyVault: 'LockSecurity',
      SecurityShield: 'LockSecurity',
      CoinStack: 'StaggerBars',
      DonutMetric: 'OdometerStat',
      TerminalRunCard: 'CodeDiffWindow',
      ComparisonPair: 'BeforeAfterWipe',
    };
    const wk = widgetAliasMap[rawKind] ?? pickEnum(validWidgets, rawKind, 'ProcessFlow');
    const defaults = getDefaultWidgetData(wk);
    const rawEntrance = typeof p.entrance === 'string' ? p.entrance.trim() : '';
    const entranceAlias: Record<string, (typeof layerEntranceSchema.options)[number]> = {
      fadeScaleUp: 'scaleSnapLock',
      staggerFade: 'wordBlurRise',
    };
    const resolvedEntrance =
      entranceAlias[rawEntrance] ??
      pickEnum(layerEntranceSchema.options, rawEntrance, isWide ? 'slideRight' : 'slideUp');

    const cardChrome = pickEnum(
      ['glass', 'solid', 'minimal'] as const,
      p.cardChrome,
      'glass'
    );

    return stageLayerSchema.parse({
      id,
      kind: 'widget',
      name: wk,
      widgetKind: wk,
      widgetTitle: typeof p.title === 'string' && p.title.trim() ? p.title : undefined,
      cardChrome,
      widgetData: {
        primaryText:
          typeof p.primaryText === 'string' && p.primaryText.trim()
            ? p.primaryText
            : defaults.primaryText,
        secondaryText:
          typeof p.secondaryText === 'string' && p.secondaryText.trim()
            ? p.secondaryText
            : defaults.secondaryText,
        items:
          Array.isArray(p.items) && p.items.length > 0
            ? p.items.map((s) => String(s))
            : defaults.items,
        values:
          Array.isArray(p.values) && p.values.length > 0
            ? p.values.map((v) => Number(v)).filter((n) => !Number.isNaN(n))
            : defaults.values,
      },
      x,
      y,
      z,
      widthPct: typeof p.widthPct === 'number' ? p.widthPct : isWide && totalLayersInBeat > 1 ? 42 : 82,
      entrance: resolvedEntrance,
      easing: commonEasing,
      loopMotion: commonLoopMotion,
      exitAnimation: commonExitAnimation,
      delaySec:
        typeof p.delaySec === 'number' && p.delaySec >= 0 && p.delaySec <= 4
          ? p.delaySec
          : Number(Math.min(1.4, layerIndex * 0.18).toFixed(2)),
    });
  }

  if (node.typeName === 'Model3DLayer') {
    const assembly3d: DioramaAssemblyKind = pickEnum(
      dioramaAssemblySchema.options,
      p.assembly3d,
      'SdfHardwarePod'
    );
    const material3d: Material3DPreset = pickEnum(
      material3dPresetSchema.options,
      p.material3d,
      'pixarSoftClay'
    );
    const tone3d = pickEnum(
      ['accent', 'secondary', 'primary'] as const,
      p.colorTone,
      'accent'
    );
    return stageLayerSchema.parse({
      id,
      kind: 'model3d',
      name: assembly3d,
      assembly3d,
      material3d,
      colorTone: tone3d === 'primary' && !p.colorTone ? 'accent' : tone3d,
      text3dContent:
        assembly3d === 'ExtrudedText3D'
          ? typeof p.text3dContent === 'string' && p.text3dContent.trim()
            ? p.text3dContent.trim()
            : 'FOCUS'
          : undefined,
      x,
      y,
      z,
      widthPct: typeof p.widthPct === 'number' ? p.widthPct : isWide && totalLayersInBeat > 1 ? 42 : 58,
      scale: typeof p.scale === 'number' ? p.scale : 1,
      spinSpeed:
        typeof p.spinSpeed === 'number' && Number.isFinite(p.spinSpeed)
          ? Math.max(0, Math.min(6, p.spinSpeed))
          : 0.34,
      squashIntensity:
        typeof p.squashIntensity === 'number' && Number.isFinite(p.squashIntensity)
          ? Math.max(0, Math.min(0.8, p.squashIntensity))
          : 0,
      entrance:
        p.entrance === 'drop' || p.entrance === 'fall'
          ? 'dropBounce'
          : pickEnum(layerEntranceSchema.options, p.entrance, 'popSpring'),
      easing: commonEasing,
      loopMotion: commonLoopMotion,
      exitAnimation: commonExitAnimation,
      delaySec: layerIndex > 0 ? 0.14 : 0,
    });
  }

  if (node.typeName === 'LogoLayer') {
    return stageLayerSchema.parse({
      id, kind: 'logo', name: typeof p.name === 'string' ? p.name : 'Uploaded Logo',
      x, y, z, widthPct: typeof p.widthPct === 'number' ? p.widthPct : 36,
      scale: typeof p.scale === 'number' ? p.scale : 1,
      rotationDeg: typeof p.rotationDeg === 'number' ? p.rotationDeg : 0,
      opacity: typeof p.opacity === 'number' ? p.opacity : 1,
      entrance: 'popSpring', easing: commonEasing, loopMotion: commonLoopMotion, exitAnimation: commonExitAnimation,
    });
  }

  if (node.typeName === 'VectorLayer') {
    const settings = typeof p.settings === 'string' && p.settings.trim() ? stageLayerSchema.partial().strict().parse(JSON.parse(p.settings)) : {};
    if (typeof p.settings === 'string' && p.settings.trim()) return stageLayerSchema.parse({ ...(previous?.kind === 'vector' ? previous : {}), ...settings, id: settings.id ?? (previous?.kind === 'vector' ? previous.id : id), kind: 'vector' });
    const primitive: VectorPrimitive = pickEnum(vectorPrimitiveSchema.options, p.primitive, 'path');
    const fillColor = typeof p.fillColor === 'string' && p.fillColor ? p.fillColor : 'currentColor';
    const fillColor2 = typeof p.fillColor2 === 'string' ? p.fillColor2 : '';
    const strokeColor = typeof p.strokeColor === 'string' ? p.strokeColor : '';
    return stageLayerSchema.parse({
      ...(previous?.kind === 'vector' ? previous : {}),
      id: previous?.kind === 'vector' ? previous.id : id, name: previous?.name ?? `${primitive} Vector`, vectorPrimitive: primitive,
      vectorPathData: typeof p.pathData === 'string' ? p.pathData : '', x, y, z,
      widthPct: typeof p.widthPct === 'number' ? p.widthPct : 48,
      vectorFill: fillColor ? { kind: fillColor2 ? 'linearGradient' : 'solid', color: fillColor, secondaryColor: fillColor2 || fillColor } : { kind: 'none' },
      vectorStroke: strokeColor ? { kind: 'solid', color: strokeColor } : { kind: 'none' },
      vectorStrokeWidth: typeof p.strokeWidth === 'number' ? p.strokeWidth : 2,
      vectorTrimAnimated: p.trimAnimated === true,
      vectorPoints: typeof p.points === 'number' ? p.points : 5,
      vectorInnerRadius: typeof p.innerRadius === 'number' ? p.innerRadius : 0.48,
      vectorRepeaterCopies: typeof p.copies === 'number' ? p.copies : 1,
      vectorRepeaterRotation: typeof p.copyRotation === 'number' ? p.copyRotation : 0,
      vectorRepeaterScale: typeof p.copyScale === 'number' ? p.copyScale : 1,
      entrance: 'popSpring', easing: commonEasing, loopMotion: commonLoopMotion, exitAnimation: commonExitAnimation,
      ...settings,
      kind: 'vector',
    });
  }

  if (node.typeName === 'ShapeLayer') {
    const shapeKind: ShapeKind = pickEnum(shapeKindSchema.options, p.shapeKind, 'pillLine');
    return stageLayerSchema.parse({
      id,
      kind: 'shape',
      name: shapeKind,
      shapeKind,
      colorTone: pickEnum(['primary', 'secondary', 'accent'] as const, p.colorTone, 'accent'),
      fillMode: pickEnum(['solid', 'outline', 'glass'] as const, p.fillMode, 'solid'),
      x,
      y,
      z,
      widthPct: typeof p.widthPct === 'number' ? p.widthPct : 38,
      entrance: 'popSpring',
      easing: commonEasing,
      loopMotion: commonLoopMotion,
      exitAnimation: commonExitAnimation,
    });
  }

  return null;
}

export interface OpenUICompileResult {
  ok: boolean;
  mergedSource: string;
  doc: MotionDoc | null;
  qa: QAReport | null;
  parseResult: ParseResult;
  telemetry: {
    validStatements: number;
    recoveredStatements: number;
    syntaxWarnings: string[];
    unknownComponents: string[];
    autoHealed: string[];
    rejectedOps: string[];
    reasoningCharsStripped: number;
  };
}

/**
 * Compiles full or surgical-patch OpenUI Lang text into a validated, QA-healed `MotionDoc`.
 * Supports progressive streaming (`streaming: true`) as well as final transactional commit!
 */
function compileOpenUILangToDocUnsafe(opts: {
  rawModelOutput: string;
  baseDoc: MotionDoc;
  isPatch?: boolean;
  streaming?: boolean;
}): OpenUICompileResult {
  const { code, reasoningCharsStripped } = extractOpenUICodeAndReasoning(opts.rawModelOutput);
  let recoveredStatements = 0;

  const hasExplicitRoot = /(?:^|\n)\s*root\s*=\s*MotionVideo\s*\(/.test(code);
  let mergedSource = code;

  // Automatic surgical merge via `@openuidev/lang-core`'s `mergeStatements` when patching!
  if ((opts.isPatch || !hasExplicitRoot) && code.length > 0) {
    const baseProgram = docToOpenUILang(opts.baseDoc);
    mergedSource = mergeStatements(baseProgram, code, 'root');

    // Recover newly appended beat statements (e.g. `b6 = Beat(...)`) if model omitted updating `root`
    if (!hasExplicitRoot) {
      const newBeatMatches = [...code.matchAll(/(?:^|\n)\s*(b\d+)\s*=\s*Beat\s*\(/g)].map(
        (m) => m[1]
      );
      const rootBeatListMatch = mergedSource.match(
        /root\s*=\s*MotionVideo\((.+),\s*\[([^\]]*)\]\s*\)/
      );
      if (newBeatMatches.length > 0 && rootBeatListMatch) {
        const existingRefs = rootBeatListMatch[2]
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        // If this is a fresh full-stage build (`!opts.isPatch`) that got cut off before writing `root`,
        // use ONLY the newly defined beats (`b1..bN`) rather than stale base beats!
        const combinedRefs = !opts.isPatch
          ? Array.from(new Set(newBeatMatches))
          : [...existingRefs, ...newBeatMatches.filter((id) => !existingRefs.includes(id))];
        if (combinedRefs.length > 0) {
          const patchedWithRoot = `${code}\nroot = MotionVideo(${rootBeatListMatch[1]}, [${combinedRefs.join(', ')}])`;
          mergedSource = mergeStatements(baseProgram, patchedWithRoot, 'root');
          recoveredStatements += combinedRefs.length;
        }
      }
    }
  }

  const parseResult = opts.streaming
    ? createStreamingParser(motionStageJsonSchema, 'MotionVideo').set(mergedSource, false)
    : createParser(motionStageJsonSchema, 'MotionVideo').parse(mergedSource);

  const unknownComponents = parseResult.meta.errors
    .filter((e) => e.code === 'unknown-component')
    .map((e) => e.component);
  const syntaxWarnings = parseResult.meta.errors.map(
    (e) => `${e.code} (${e.component}${e.path ? e.path : ''}): ${e.message}`
  );

  if (!parseResult.root || parseResult.root.typeName !== 'MotionVideo') {
    return {
      ok: false,
      mergedSource,
      doc: null,
      qa: null,
      parseResult,
      telemetry: {
        validStatements: parseResult.meta.statementCount,
        recoveredStatements,
        syntaxWarnings,
        unknownComponents,
        autoHealed: [],
        rejectedOps: [],
        reasoningCharsStripped,
      },
    };
  }

  const rootProps = parseResult.root.props;
  const cfgNode = isElementNode(rootProps.config) ? rootProps.config : null;
  const cfgProps = cfgNode?.props ?? {};

  const aspect: AspectRatio = pickEnum(
    aspectRatioSchema.options,
    cfgProps.aspectRatio,
    opts.baseDoc.format.aspectRatio
  );
  const renderMode: RenderMode = pickEnum(
    renderModeSchema.options,
    cfgProps.renderMode,
    opts.baseDoc.renderMode
  );
  const stageMood: StageMood = pickEnum(
    stageMoodSchema.options,
    cfgProps.stageMood,
    opts.baseDoc.background.stageMood
  );
  const bgFamily: BackgroundFamily = pickEnum(
    backgroundFamilySchema.options,
    cfgProps.bgFamily,
    opts.baseDoc.background.family
  );
  const bgPreset: BackgroundPreset = pickEnum(
    backgroundPresetSchema.options,
    cfgProps.bgPreset,
    opts.baseDoc.background.preset
  );
  const typeArchetype: TypographyArchetype = pickEnum(
    typographyArchetypeSchema.options,
    cfgProps.typeArchetype,
    opts.baseDoc.typography.archetype
  );
  // Resolve AudioMix either from MotionVideo's 5th argument OR a standalone `AudioMix(...)` statement
  const audioNode = isElementNode(rootProps.audioMix) ? rootProps.audioMix : null;
  let ap: Record<string, unknown> = audioNode?.props ? { ...audioNode.props } : {};
  if (!audioNode) {
    const audioMatches = [
      ...mergedSource.matchAll(
        /\bAudioMix\(\s*"([^"]*)"(?:\s*,\s*"([^"]*)")?(?:\s*,\s*"([^"]*)")?(?:\s*,\s*"([^"]*)")?(?:\s*,\s*([0-9.]+))?(?:\s*,\s*([0-9.]+))?(?:\s*,\s*"([^"]*)")?(?:\s*,\s*"([^"]*)")?(?:\s*,\s*(true|false))?(?:\s*,\s*(true|false))?(?:\s*,\s*(true|false))?(?:\s*,\s*(true|false))?(?:\s*,\s*([0-9.]+))?(?:\s*,\s*(true|false))?(?:\s*,\s*([0-9.]+))?(?:\s*,\s*(true|false))?(?:\s*,\s*([0-9.]+))?\s*\)/g
      ),
    ];
    const latestAudio = audioMatches[audioMatches.length - 1];
    if (latestAudio) {
      ap = {
        soundPack: latestAudio[1],
        musicBed: latestAudio[2],
        musicSearchQuery: latestAudio[3],
        sfxSearchQuery: latestAudio[4],
        fadeInSec: latestAudio[5] ? Number(latestAudio[5]) : undefined,
        fadeOutSec: latestAudio[6] ? Number(latestAudio[6]) : undefined,
        fadeCurve: latestAudio[7],
        beatTransitionStyle: latestAudio[8],
        sfxEnabled: latestAudio[9] !== undefined ? latestAudio[9] === 'true' : undefined,
        transitionSfxEnabled: latestAudio[10] !== undefined ? latestAudio[10] === 'true' : undefined,
        autoLayerSfxEnabled: latestAudio[11] !== undefined ? latestAudio[11] === 'true' : undefined,
        elementSfxEnabled: latestAudio[12] !== undefined ? latestAudio[12] === 'true' : undefined,
        sfxVolume: latestAudio[13] !== undefined ? Number(latestAudio[13]) : undefined,
        musicEnabled: latestAudio[14] !== undefined ? latestAudio[14] === 'true' : undefined,
        musicVolume: latestAudio[15] !== undefined ? Number(latestAudio[15]) : undefined,
        metronomeEnabled: latestAudio[16] !== undefined ? latestAudio[16] === 'true' : undefined,
        voiceBreathPause: latestAudio[17] !== undefined ? Number(latestAudio[17]) : undefined,
      };
    }
  }

  // Note: explicit `AudioMix(...)` in the raw patch overrides `cfg`'s preserved soundPack/musicBed!
  const rawPatchHasExplicitAudioMix = /\bAudioMix\s*\(/.test(code);
  const rawPatchHasExplicitStageConfig = /\bStageConfig\s*\(/.test(code);

  const soundPack: SoundPack = rawPatchHasExplicitAudioMix && ap.soundPack
    ? pickEnum(soundPackSchema.options, ap.soundPack, opts.baseDoc.audio.soundPack)
    : rawPatchHasExplicitStageConfig && cfgProps.soundPack
    ? pickEnum(soundPackSchema.options, cfgProps.soundPack, opts.baseDoc.audio.soundPack)
    : pickEnum(soundPackSchema.options, ap.soundPack ?? cfgProps.soundPack, opts.baseDoc.audio.soundPack);

  const musicBed = rawPatchHasExplicitAudioMix && ap.musicBed
    ? pickEnum(musicBedSchema.options, ap.musicBed, opts.baseDoc.audio.musicBed)
    : rawPatchHasExplicitStageConfig && cfgProps.musicBed
    ? pickEnum(musicBedSchema.options, cfgProps.musicBed, opts.baseDoc.audio.musicBed)
    : pickEnum(musicBedSchema.options, ap.musicBed ?? cfgProps.musicBed, opts.baseDoc.audio.musicBed);

  const musicSearchQuery =
    typeof ap.musicSearchQuery === 'string'
      ? ap.musicSearchQuery.trim().slice(0, 120)
      : opts.baseDoc.audio.musicSearchQuery ?? '';
  const sfxSearchQuery =
    typeof ap.sfxSearchQuery === 'string'
      ? ap.sfxSearchQuery.trim().slice(0, 120)
      : opts.baseDoc.audio.sfxSearchQuery ?? '';
  const musicFadeInSec =
    typeof ap.fadeInSec === 'number' && Number.isFinite(ap.fadeInSec)
      ? Math.max(0, Math.min(8, ap.fadeInSec))
      : opts.baseDoc.audio.musicFadeInSec ?? 0.8;
  const musicFadeOutSec =
    typeof ap.fadeOutSec === 'number' && Number.isFinite(ap.fadeOutSec)
      ? Math.max(0, Math.min(8, ap.fadeOutSec))
      : opts.baseDoc.audio.musicFadeOutSec ?? 1.6;
  const musicFadeCurve = pickEnum(
    ['sCurve', 'linear', 'cinematicSwell'] as const,
    ap.fadeCurve,
    opts.baseDoc.audio.musicFadeCurve ?? 'sCurve'
  );
  const beatTransitionStyle = pickEnum(
    ['none', 'subtleDip', 'riserSwell'] as const,
    ap.beatTransitionStyle,
    opts.baseDoc.audio.beatTransitionStyle ?? 'subtleDip'
  );

  const explicitAudioValue = <T,>(key: string, fallback: T): T =>
    rawPatchHasExplicitAudioMix && ap[key] !== undefined ? (ap[key] as T) : fallback;
  const sfxEnabled = explicitAudioValue('sfxEnabled', opts.baseDoc.audio.sfxEnabled);
  const transitionSfxEnabled = explicitAudioValue('transitionSfxEnabled', opts.baseDoc.audio.transitionSfxEnabled);
  const autoLayerSfxEnabled = explicitAudioValue('autoLayerSfxEnabled', opts.baseDoc.audio.autoLayerSfxEnabled);
  const elementSfxEnabled = explicitAudioValue('elementSfxEnabled', opts.baseDoc.audio.elementSfxEnabled);
  const musicEnabled = explicitAudioValue('musicEnabled', opts.baseDoc.audio.musicEnabled);
  const metronomeEnabled = explicitAudioValue('metronomeEnabled', opts.baseDoc.audio.metronomeEnabled);
  const sfxVolume = typeof ap.sfxVolume === 'number' && rawPatchHasExplicitAudioMix
    ? Math.max(0, Math.min(1, ap.sfxVolume)) : opts.baseDoc.audio.sfxVolume;
  const musicVolume = typeof ap.musicVolume === 'number' && rawPatchHasExplicitAudioMix
    ? Math.max(0, Math.min(1, ap.musicVolume)) : opts.baseDoc.audio.musicVolume;
  const voiceBreathPause = typeof ap.voiceBreathPause === 'number' && rawPatchHasExplicitAudioMix
    ? Math.max(0.4, Math.min(1.8, ap.voiceBreathPause)) : opts.baseDoc.audio.voiceBreathPause;

  // If user/AI explicitly changed musicBed to a curated preset without a new search query, clear stale Openverse URL
  // so the newly selected preset actually plays; otherwise preserve existing openverseMusicUrl untouched!
  const musicBedExplicitlyChanged = musicBed !== opts.baseDoc.audio.musicBed && !musicSearchQuery;
  const preservedOpenverseUrl = musicBedExplicitlyChanged ? '' : opts.baseDoc.audio.openverseMusicUrl;
  const preservedOpenverseTitle = musicBedExplicitlyChanged ? '' : opts.baseDoc.audio.openverseMusicTitle;

  // Resolve VoiceConfig either from MotionVideo's 7th argument OR a standalone `VoiceConfig(...)` statement
  // (scan both `mergedSource` AND raw `code` because `mergeStatements(..., 'root')` tree-shakes unreferenced top-level vars!)
  const rawPatchHasExplicitVoiceConfig = /\bVoiceConfig\s*\(/.test(code);
  const voiceNode = isElementNode(rootProps.voiceConfig) ? rootProps.voiceConfig : null;
  let vp: Record<string, unknown> = voiceNode?.props ? { ...voiceNode.props } : {};
  if (!voiceNode || rawPatchHasExplicitVoiceConfig) {
    const voiceRegex =
      /\bVoiceConfig\(\s*(true|false)(?:\s*,\s*"([^"]*)")?(?:\s*,\s*(-?[0-9.]+))?(?:\s*,\s*(-?[0-9.]+))?(?:\s*,\s*([0-9.]+))?(?:\s*,\s*(true|false))?(?:\s*,\s*"([^"]*)")?\s*\)/g;
    const voiceMatches = [...mergedSource.matchAll(voiceRegex), ...code.matchAll(voiceRegex)];
    const latestVoice = voiceMatches[voiceMatches.length - 1];
    if (latestVoice) {
      vp = {
        voiceoverEnabled: latestVoice[1] === 'true',
        ttsVoice: latestVoice[2],
        voiceRate: latestVoice[3] !== undefined ? Number(latestVoice[3]) : undefined,
        voicePitch: latestVoice[4] !== undefined ? Number(latestVoice[4]) : undefined,
        voiceVolume: latestVoice[5] !== undefined ? Number(latestVoice[5]) : undefined,
        autoSync: latestVoice[6] !== undefined ? latestVoice[6] === 'true' : undefined,
        voiceStyle: latestVoice[7],
      };
    }
  }

  const resolvedVoiceoverEnabled =
    rawPatchHasExplicitVoiceConfig && typeof vp.voiceoverEnabled === 'boolean'
      ? vp.voiceoverEnabled
      : opts.baseDoc.audio.voiceoverEnabled;

  const resolvedTtsVoice: TtsVoiceId =
    rawPatchHasExplicitVoiceConfig && typeof vp.ttsVoice === 'string' && vp.ttsVoice.trim()
      ? resolveStudioVoiceProfile(vp.ttsVoice).id
      : opts.baseDoc.audio.ttsVoice ?? 'onyx';

  const resolvedVoiceRate =
    rawPatchHasExplicitVoiceConfig && typeof vp.voiceRate === 'number' && Number.isFinite(vp.voiceRate)
      ? Number(Math.max(0.65, Math.min(1.45, vp.voiceRate)).toFixed(2))
      : opts.baseDoc.audio.voiceRate ?? 1.0;

  const resolvedVoicePitch =
    rawPatchHasExplicitVoiceConfig && typeof vp.voicePitch === 'number' && Number.isFinite(vp.voicePitch)
      ? Number(Math.max(-6, Math.min(6, vp.voicePitch)).toFixed(1))
      : opts.baseDoc.audio.voicePitch ?? 0;

  const resolvedVoiceVolume =
    rawPatchHasExplicitVoiceConfig && typeof vp.voiceVolume === 'number' && Number.isFinite(vp.voiceVolume)
      ? Number(Math.max(0, Math.min(1, vp.voiceVolume)).toFixed(2))
      : opts.baseDoc.audio.voiceoverVolume ?? 0.95;

  const resolvedVoiceStyle: VoiceStyle =
    rawPatchHasExplicitVoiceConfig && typeof vp.voiceStyle === 'string'
      ? pickEnum(voiceStyleSchema.options, vp.voiceStyle, opts.baseDoc.audio.voiceStyle ?? 'natural')
      : opts.baseDoc.audio.voiceStyle ?? 'natural';

  const explicitVoiceAutoSync =
    rawPatchHasExplicitVoiceConfig && vp.autoSync === true && resolvedVoiceoverEnabled;
  const bpm =
    cfgProps.bpm === 97 || cfgProps.bpm === 110 || cfgProps.bpm === 120 || cfgProps.bpm === 128
      ? cfgProps.bpm
      : opts.baseDoc.audio.bpm;
  const posterizeFps =
    cfgProps.posterizeFps === 0
      ? 0
      : cfgProps.posterizeFps === 8
      ? 8
      : typeof cfgProps.posterizeFps === 'number' &&
        cfgProps.posterizeFps >= 10 &&
        cfgProps.posterizeFps <= 24
      ? 12
      : opts.baseDoc.format.posterizeFps;
  const lightingRig = pickEnum(
    ['softboxCyclorama', 'macroKeyLight'] as const,
    cfgProps.lightingRig,
    opts.baseDoc.background.lightingRig
  );
  const counterLightTone = pickEnum(
    ['brand', 'sky', 'sand', 'sage'] as const,
    cfgProps.counterLightTone,
    opts.baseDoc.background.counterLightTone
  );
  const floorReflection =
    typeof cfgProps.floorReflection === 'boolean'
      ? cfgProps.floorReflection
      : opts.baseDoc.background.floorReflection;

  // Resolve BrandPalette either from MotionVideo's 4th argument OR a standalone `BrandPalette(...)` statement
  const paletteNode = isElementNode(rootProps.brandPalette) ? rootProps.brandPalette : null;
  let rawAccent = typeof paletteNode?.props.accentHex === 'string' ? paletteNode.props.accentHex : null;
  let rawSecondary =
    typeof paletteNode?.props.secondaryHex === 'string' ? paletteNode.props.secondaryHex : null;
  let rawBrandName = typeof paletteNode?.props.name === 'string' ? paletteNode.props.name : null;

  if (!rawAccent) {
    const standaloneMatches = [
      ...mergedSource.matchAll(
        /\bBrandPalette\(\s*"([^"]+)"(?:\s*,\s*"([^"]*)")?(?:\s*,\s*"([^"]*)")?\s*\)/g
      ),
    ];
    const latest = standaloneMatches[standaloneMatches.length - 1];
    if (latest) {
      rawAccent = latest[1] ?? null;
      rawSecondary = latest[2] ?? null;
      rawBrandName = latest[3] ?? null;
    }
  }

  const resolvedBrandAccent = rawAccent
    ? normalizeHexInput(rawAccent) ?? opts.baseDoc.brandKit.accent
    : opts.baseDoc.brandKit.accent;
  const resolvedBrandSecondary = rawSecondary
    ? normalizeHexInput(rawSecondary) ?? opts.baseDoc.brandKit.secondary
    : opts.baseDoc.brandKit.secondary;
  const resolvedBrandName =
    rawBrandName && rawBrandName.trim() ? rawBrandName.trim().slice(0, 60) : opts.baseDoc.brandKit.name;

  const rawBeats = Array.isArray(rootProps.beats) ? rootProps.beats.filter(isElementNode) : [];
  if (rawBeats.length === 0) {
    return {
      ok: false,
      mergedSource,
      doc: null,
      qa: null,
      parseResult,
      telemetry: {
        validStatements: parseResult.meta.statementCount,
        recoveredStatements,
        syntaxWarnings: [...syntaxWarnings, 'MotionVideo contains 0 resolved beats yet'],
        unknownComponents,
        autoHealed: [],
        rejectedOps: [],
        reasoningCharsStripped,
      },
    };
  }

  const claimedBeatIds = new Set<string>();

  const compiledBeats: BeatNode[] = rawBeats.map((beatEl, bIdx) => {
    const bp = beatEl.props;
    const stmtId = (beatEl.statementId || '').trim();
    const stmtNumMatch = stmtId.match(/^b(\d+)$/i);
    const stmtIdx = stmtNumMatch ? parseInt(stmtNumMatch[1], 10) - 1 : -1;

    // Match priorBeat by statement identity first (`b4` -> exact id `"b4"` or original slot 3)
    // so inserting `[b1, b2, b3, b5, b6, b4, b7]` NEVER steals `"b4"` onto `b5`!
    const exactMatch = stmtId ? opts.baseDoc.beats.find((b) => b.id === stmtId) : undefined;
    const slotMatch =
      stmtIdx >= 0 && stmtIdx < opts.baseDoc.beats.length
        ? opts.baseDoc.beats[stmtIdx]
        : opts.baseDoc.beats[bIdx];
    const priorBeat = exactMatch ?? slotMatch;

    let resolvedBeatId =
      exactMatch && !claimedBeatIds.has(exactMatch.id)
        ? exactMatch.id
        : stmtId && !claimedBeatIds.has(stmtId) && stmtIdx >= opts.baseDoc.beats.length
        ? stmtId
        : priorBeat && !claimedBeatIds.has(priorBeat.id)
        ? priorBeat.id
        : stmtId && !claimedBeatIds.has(stmtId)
        ? stmtId
        : `beat_${bIdx + 1}`;

    if (claimedBeatIds.has(resolvedBeatId)) {
      let suffix = bIdx + 1;
      while (claimedBeatIds.has(`${resolvedBeatId}_${suffix}`)) {
        suffix++;
      }
      resolvedBeatId = `${resolvedBeatId}_${suffix}`;
    }
    claimedBeatIds.add(resolvedBeatId);

    const role: BeatRole = pickEnum(beatRoleSchema.options, bp.role, priorBeat?.role ?? 'premise');
    const durationSec =
      typeof bp.durationSec === 'number' && bp.durationSec >= 1.2 && bp.durationSec <= 15
        ? bp.durationSec
        : priorBeat?.durationSec ?? 3.2;
    const transitionOut: TransitionPreset = pickEnum(
      transitionPresetSchema.options,
      bp.transitionOut,
      priorBeat?.transitionOut ?? 'blurCrossfade'
    );

    const camEl = isElementNode(bp.camera) ? bp.camera : null;
    const cp = camEl?.props ?? {};
    const camPreset: CameraAnglePreset = pickEnum(
      cameraAnglePresetSchema.options,
      cp.preset,
      priorBeat?.camera.preset ?? 'gentleDrift'
    );

    const staggerMode = pickEnum(
      beatStaggerModeSchema.options,
      bp.staggerMode,
      priorBeat?.staggerMode ?? 'staggerCascade'
    );
    const childExit = pickEnum(
      layerExitSchema.options,
      bp.childExit,
      priorBeat?.childExit ?? 'none'
    );
    const rawLayerEls = Array.isArray(bp.layers) ? bp.layers.filter(isElementNode) : [];
    const mappedLayers: StageLayer[] = rawLayerEls
      .map((lEl, lIdx) => mapLayerNode(lEl, bIdx, lIdx, rawLayerEls, aspect, priorBeat?.layers.find((layer) => layer.id === lEl.statementId) ?? priorBeat?.layers[lIdx]))
      .filter((x): x is StageLayer => x !== null)
      .map((layer) => {
        const baseLayers = opts.baseDoc.beats.flatMap((candidate) => candidate.layers);
        const exact = baseLayers.find((candidate) => candidate.id === layer.id);
        const uniqueLogo = layer.kind === 'logo' && baseLayers.filter((candidate) => candidate.kind === 'logo').length === 1
          ? baseLayers.find((candidate) => candidate.kind === 'logo')
          : undefined;
        const existing = exact ?? uniqueLogo;
        return layer.kind === 'logo' && existing?.kind === 'logo'
          ? { ...existing, ...layer, id: existing.id, logoDataUrl: existing.logoDataUrl }
          : layer;
      });

    const layers: StageLayer[] =
      bp.staggerMode === 'simultaneous'
        ? mappedLayers.map((l) => ({ ...l, delaySec: 0 }))
        : bp.staggerMode === 'sequentialHold'
        ? mappedLayers.map((l, idx) => ({ ...l, delaySec: Number((idx * 0.55).toFixed(2)) }))
        : mappedLayers;

    const backgroundOverride =
      typeof bp.bgMood === 'string' && bp.bgMood.trim()
        ? {
            enabled: true,
            stageMood: pickEnum(
              stageMoodSchema.options,
              bp.bgMood,
              priorBeat?.backgroundOverride?.stageMood ?? opts.baseDoc.background.stageMood
            ),
            family: priorBeat?.backgroundOverride?.family ?? opts.baseDoc.background.family,
            preset: priorBeat?.backgroundOverride?.preset ?? opts.baseDoc.background.preset,
          }
        : priorBeat?.backgroundOverride;

    const has3D = layers.some((l) => l.kind === 'model3d');

    return {
      id: resolvedBeatId,
      role,
      durationSec,
      layers,
      displayName: priorBeat?.displayName ?? '',
      headline: '',
      voiceoverLine: typeof bp.voiceoverLine === 'string' ? bp.voiceoverLine : priorBeat?.voiceoverLine ?? '',
      voiceoverAudioDataUrl: priorBeat?.voiceoverAudioDataUrl,
      voiceoverDurationSec: priorBeat?.voiceoverDurationSec,
      voiceoverDeliveryNote: priorBeat?.voiceoverDeliveryNote,
      layout: 'autoReflow',
      cardWidget: 'none',
      isHero: role === 'hook' || has3D,
      morphId: typeof bp.morphId === 'string' && bp.morphId.trim() ? bp.morphId : priorBeat?.morphId,
      transitionOut,
      childEntrance: priorBeat?.childEntrance,
      childExit,
      staggerMode,
      staggerStepSec: priorBeat?.staggerStepSec ?? 0.22,
      backgroundOverride,
      camera: {
        preset: camPreset,
        pitchX: typeof cp.pitchX === 'number' ? cp.pitchX : priorBeat?.camera.pitchX ?? 0,
        yawY: typeof cp.yawY === 'number' ? cp.yawY : priorBeat?.camera.yawY ?? 0,
        rollZ: typeof cp.rollZ === 'number' ? cp.rollZ : 0,
        zoom: typeof cp.zoom === 'number' ? cp.zoom : 1,
        dof: typeof cp.dof === 'number' ? cp.dof : 0.16,
        shutterBlur: true,
        locked: priorBeat?.camera.locked ?? false,
      },
      locked: priorBeat?.locked ?? false,
    };
  });

  // If aspect ratio changed in surgical edit mode, reflow beats whose layers were inherited unchanged from baseDoc!
  const aspectChanged = aspect !== opts.baseDoc.format.aspectRatio;
  const aspectReflowedBeats = aspectChanged
    ? compiledBeats.map((beat, idx) => {
        const beatVar = `b${idx + 1}`;
        const beatExplicitlyEdited = new RegExp(`\\b${beatVar}\\s*=\\s*Beat\\s*\\(`).test(
          code
        );
        if (beatExplicitlyEdited) return beat;
        const isFinalCta = idx === compiledBeats.length - 1 && beat.role === 'cta';
        return transformBeatForAspectRatio(
          beat,
          opts.baseDoc.format.aspectRatio,
          aspect,
          isFinalCta
        );
      })
    : compiledBeats;

  const anyBeatHas3D = aspectReflowedBeats.some((b) => b.layers.some((l) => l.kind === 'model3d'));
  const resolvedRenderMode: RenderMode =
    anyBeatHas3D && (renderMode === '2dMinimal' || renderMode === '2.5dSpatial')
      ? 'hybridCinema'
      : renderMode;

  let candidateDoc = motionDocSchema.parse({
    ...opts.baseDoc,
    title:
      typeof rootProps.title === 'string' && rootProps.title.trim()
        ? rootProps.title.trim().slice(0, 90)
        : opts.baseDoc.title,
    renderMode: resolvedRenderMode,
    brandKit: {
      ...opts.baseDoc.brandKit,
      name: resolvedBrandName,
      accent: resolvedBrandAccent,
      secondary: resolvedBrandSecondary,
    },
    format: {
      ...opts.baseDoc.format,
      aspectRatio: aspect,
      posterizeFps,
      seamlessLoop:
        typeof cfgProps.seamlessLoop === 'boolean'
          ? cfgProps.seamlessLoop
          : opts.baseDoc.format.seamlessLoop,
    },
    background: {
      ...opts.baseDoc.background,
      family: bgFamily,
      preset: bgPreset,
      stageMood,
      lightingRig,
      counterLightTone,
      floorReflection,
    },
    typography: {
      ...opts.baseDoc.typography,
      archetype: typeArchetype,
    },
    audio: {
      ...opts.baseDoc.audio,
      soundPack,
      sfxEnabled,
      transitionSfxEnabled,
      autoLayerSfxEnabled,
      elementSfxEnabled,
      sfxVolume,
      musicBed,
      musicEnabled,
      musicVolume,
      metronomeEnabled,
      voiceBreathPause,
      bpm,
      musicFadeInSec,
      musicFadeOutSec,
      musicFadeCurve,
      beatTransitionStyle,
      musicSearchQuery,
      sfxSearchQuery,
      openverseMusicUrl: preservedOpenverseUrl,
      openverseMusicTitle: preservedOpenverseTitle,
      voiceoverEnabled: resolvedVoiceoverEnabled,
      ttsVoice: resolvedTtsVoice,
      voiceRate: resolvedVoiceRate,
      voicePitch: resolvedVoicePitch,
      voiceoverVolume: resolvedVoiceVolume,
      voiceStyle: resolvedVoiceStyle,
    },
    beats: aspectReflowedBeats,
  });

  if (explicitVoiceAutoSync) {
    candidateDoc = computeVoiceoverAutoSyncDoc(candidateDoc);
  }

  for (const layer of opts.baseDoc.beats.flatMap((beat) => beat.layers).filter((layer) => layer.kind === 'vector' && layer.locked)) {
    const next = candidateDoc.beats.flatMap((beat) => beat.layers).find((candidate) => candidate.id === layer.id);
    if (JSON.stringify(next) !== JSON.stringify(layer)) throw new Error(`Unlock ${layer.name} before changing or deleting it.`);
  }
  if (!opts.streaming && Array.isArray(rootProps.vectorEdits)) {
    for (const edit of rootProps.vectorEdits.filter(isElementNode)) {
      const operation = vectorCommandSchema.parse({ operation: edit.props.operation, layerIds: edit.props.layerIds, options: typeof edit.props.options === 'string' ? JSON.parse(edit.props.options) : {} });
      candidateDoc = applyVectorCommand(candidateDoc, operation);
    }
  }
  candidateDoc = synchronizeVectorSymbols(candidateDoc, opts.baseDoc);

  // Check if AI explicitly invoked `SafeZoneFit(scope, allowResize)`
  const safeFitNode = isElementNode(rootProps.safeZoneFit) ? rootProps.safeZoneFit : null;
  let explicitSafeScope: string | null =
    typeof safeFitNode?.props.scope === 'string' ? safeFitNode.props.scope : null;
  let explicitSafeResize =
    typeof safeFitNode?.props.allowResize === 'boolean' ? safeFitNode.props.allowResize : true;

  if (!safeFitNode) {
    const sfMatch = code.match(
      /\bSafeZoneFit\(\s*(?:"([^"]*)")?(?:\s*,\s*(true|false))?\s*\)/
    );
    if (sfMatch) {
      explicitSafeScope = sfMatch[1] || 'all';
      explicitSafeResize = sfMatch[2] ? sfMatch[2] !== 'false' : true;
    }
  }

  if (explicitSafeScope) {
    let onlyBeatId: string | null = null;
    if (explicitSafeScope !== 'all') {
      const mBeatNum = explicitSafeScope.match(/^b(\d+)$/i);
      if (mBeatNum) {
        const bIdx = Number(mBeatNum[1]) - 1;
        onlyBeatId = candidateDoc.beats[bIdx]?.id ?? null;
      } else {
        onlyBeatId = explicitSafeScope;
      }
    }
    candidateDoc = fitDocToSafeZone(candidateDoc, {
      onlyBeatId,
      allowResize: explicitSafeResize,
      respectLocks: false,
      decollide: true,
    }).doc;
  }

  const healed = healAndLintAIDoc(ensureUniqueStageIds(candidateDoc), opts.baseDoc);

  return {
    ok: true,
    mergedSource,
    doc: healed.doc,
    qa: healed.qa,
    parseResult,
    telemetry: {
      validStatements: parseResult.meta.statementCount,
      recoveredStatements,
      syntaxWarnings,
      unknownComponents,
      autoHealed: healed.autoHealed,
      rejectedOps: healed.rejectedOps,
      reasoningCharsStripped,
    },
  };
}

export function compileOpenUILangToDoc(opts: Parameters<typeof compileOpenUILangToDocUnsafe>[0]): OpenUICompileResult {
  try { return compileOpenUILangToDocUnsafe(opts); }
  catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid vector transaction.';
    return { ok: false, mergedSource: docToOpenUILang(opts.baseDoc), doc: null, qa: null,
      parseResult: createParser(motionStageJsonSchema, 'MotionVideo').parse(''),
      telemetry: { validStatements: 0, recoveredStatements: 0, syntaxWarnings: [message], unknownComponents: [], autoHealed: [], rejectedOps: [message], reasoningCharsStripped: 0 } };
  }
}
