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
import { applyStudioEdits, canonicalLayer, compactProperties, decodeCanonicalLayer, filterStudioEditsToBeatScope, mergeProperties, parseStudioEditOptions, type BeatScope, type StudioEditRequest } from '../ai/studioEdits';
import { assertDocumentLocks } from '../ai/changeReceipt';
import { maskMarkdownFences, readMarkdownFences } from '../ai/markdownFences';
import { validateNewAuthoring } from '../ops/creationPolicy';
import { applyVectorCommand, vectorCommandSchema } from '../vector/vectorCommands';
import { synchronizeVectorSymbols } from '../vector/vectorScene';
import { computeVoiceoverAutoSyncDoc } from '../audio/eventsBus';
import { resolveStudioVoiceProfile } from '../audio/voiceCatalog';
import { lintMotionDoc, type QAReport } from '../ops/lintMotionDoc';
import { transformBeatForAspectRatio } from '../ops/aspectTransform';
import { normalizeHexInput } from '../shell/HexColorField';
import { getDefaultWidgetData } from '../stage/widgets/MotionWidgets';
import {
  backgroundFamilySchema,
  backgroundPresetSchema,
  beatRoleSchema,
  beatStaggerModeSchema,
  cameraAnglePresetSchema,
  cameraMoveSchema,
  cardWidgetKindSchema,
  componentSlotSchema,
  layerEasingSchema,
  layerEntranceSchema,
  layerExitSchema,
  layerLoopMotionSchema,
  layerSoundCueSchema,
  lightingRigSchema,
  material3dPresetSchema,
  motionDocSchema,
  musicBedSchema,
  primitive3dShapeSchema,
  renderModeSchema,
  shapeKindSchema,
  soundPackSchema,
  stageLayerSchema,
  beatNodeSchema,
  stageMoodSchema,
  transitionPresetSchema,
  typographyArchetypeSchema,
  ttsVoiceSchema,
  vectorPrimitiveSchema,
  voiceStyleSchema,
  type AspectRatio,
  type BackgroundFamily,
  type BackgroundPreset,
  type BeatNode,
  type BeatRole,
  type CameraAnglePreset,
  type CardWidgetKind,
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
    'Global film art direction. aspectRatio: finalized in Plan and locked at handover — always repeat the handed-over value; never switch orientation after handover (a post-handover switch is a plan revision requiring re-handover). renderMode: "2dMinimal"|"2.5dSpatial"|"3dTactileClay"|"hybridCinema". stageMood (14 cinema worlds — NEVER repeat across films): "midnightNavy"|"emeraldNocturne"|"espressoVelvet"|"cyberViolet"|"crimsonNoir"|"studioCyclorama"|"studioCycloramaWhite"|"studioCycloramaDark"|"editorialIvory"|"alabasterGrid"|"brandWash"|"mineralSlate"|"obsidianInk"|"warmPaper". bgFamily & bgPreset (34 grounds — NEVER default to silkFolds/swissHairlineGrid): (1) bgFamily="shader" -> "auroraCurtains"|"softAuroraEdge"|"waterCaustics"|"volumetricGodRays"|"topographicSeismic"|"flutedGlassRefraction"|"lineEngraving"|"halftoneScreen"|"bayerOrderedDither"|"silkFolds"; (2) bgFamily="grid" -> "gridPulseBeams"|"perspectiveHorizonGrid"|"isometricBlueprint"|"concentricArcs"|"dotMatrixMargin"|"crosshairLedger"|"swissHairlineGrid"; (3) bgFamily="materialStock" -> "cottonRagWatercolor"|"japaneseWashiBacklit"|"risographPrint"|"corrugatedCardboard"|"wovenBookcloth"|"brushedTitanium"|"warmPaperClassic"|"obsidianAnodized"; (4) bgFamily="threeWorld" (3D background world, independent of foreground assets) -> "dottedGlobe3D"|"dotTerrainWave"|"orbitalRings3D"|"kineticMonoliths3D"|"painterlyRidgelines"|"architecturalSunlitBlinds"|"voxelSteps"; (5) bgFamily="morphIllustration" -> "morphStoryHorizon". typeArchetype (6): "geometricModern"|"editorialAuthority"|"swissKinetic"|"precisionGrotesk"|"humanistCreator"|"systemsMono". soundPack: "warmTactile"|"cleanGlass"|"editorialAnalog"|"silent". bpm: 97|110|120|128. Optional Studio Look & Audio controls: lightingRig ("softboxCyclorama"|"macroKeyLight"|"neonEdge"|"flatCatalog"), postFx ({vignette, grain, bloom, ssao} 0..1 + filmLook neutral|kodak2383Warm|fujiEternaSoft|bleachBypass|cyberHalation + halation|chromaticAberration 0..1 + temperature|tint -1..1 + contrast 0..2 + overlayFx none|caustics|warmLightLeak|subtleScanlines), counterLightTone ("brand"|"sky"|"sand"|"sage"), floorReflection (true|false), musicBed ("warmPulse"|"pianoChord"|"minimalPluck"|"acousticMarimba"|"editorialDrone"|"electricChill"|"lofiChord"|"analogGroove"|"none"), posterizeFps (0|8|12).',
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
    'Project brand palette hex colors (6-digit hex strings). accentHex colors *asterisk* highlight words, rig accents, and widget primary signals; secondaryHex colors secondary accents and supporting shapes. Only modify palette when the user asks to change colors, fix poor contrast/palette, or redesign visual taste.',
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
    'Full 4-track audio & live CC0 sound search! soundPack: "warmTactile"|"cleanGlass"|"editorialAnalog"|"silent". musicBed (8 loops): "warmPulse"|"pianoChord"|"minimalPluck"|"acousticMarimba"|"editorialDrone"|"electricChill"|"lofiChord"|"analogGroove"|"none". musicSearchQuery: descriptive query (e.g. "ambient synth pad") for a fresh non-repeating track when the user dislikes a preset or asks for custom sound! sfxSearchQuery: optional transition whoosh/impact query (e.g. "soft air whoosh"). fadeInSec (0..5s, default 0.8), fadeOutSec (0..6s, default 1.6), fadeCurve ("sCurve"|"cinematicSwell"|"linear"), beatTransitionStyle ("subtleDip"|"riserSwell"|"none").',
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
    'Studio AI voiceover, casting & prosody! voiceoverEnabled true|false (Track 3 ON/OFF), 16 Studio Neural Voices (ttsVoice) across US/UK/AU/NG, voiceRate 0.65..1.45 (default 1.0), voicePitch -6..+6 (default 0), voiceVolume 0..1 (default 0.95), autoSync true|false (beat durations), voiceStyle "natural"|"cinematic"|"energetic"|"calm"|"documentary". Voices: "onyx" (Deep Baritone US M), "ryan" (Documentary UK M), "fable" (Storyteller UK M), "echo" (Late-Night US M), "brian" (Tech Founder US M), "nova" (Product Lead US F), "ash" (Precision US M), "alloy" (Systems US M), "sage" (FinTech US F), "emma" (Anchor US F), "sonia" (Editorial UK F), "shimmer" (Atelier US F), "coral" (Creator US F), "aria" (Keynote US F), "william" (Studio AU M), "ezinne" (Studio NG F). voice=VoiceConfig(false) mutes voiceover w/o deleting script; voice=VoiceConfig(true,"ryan",0.95,-1.0,0.95,true,"documentary") casts + syncs!',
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
    'Virtual camera rig for a beat (pro model). Presets (9): \"frontClean\", \"gentleDrift\", \"isometricLeft\", \"isometricRight\", \"heroTiltReveal\", \"dutchEditorial\", \"macroCursorZoom\", \"topDownTabletop\", \"orbitSweep\". move: the within-beat move: \"static\"|\"pushIn\"|\"pullOut\"|\"panLeft\"|\"panRight\"|\"tiltUp\"|\"tiltDown\"|\"orbitLeft\"|\"orbitRight\"|\"handheld\"|\"dollyZoom\" with moveAmount 0..1. focalLengthMm 16..200 (24 wide, 35 natural, 85 portrait). focusDistance 0..1 + aperture 1.2..16 + dof 0..1 = real depth of field. Vary direction/moves; all-static reads as slides. Keep |pitchX|<=24, |yawY|<=24 on 2D beats; final CTA usually frontClean + gentle pushIn. cursorFollowZoom eases toward each zoom-enabled click (pairs with CursorLayer autoZoom/per-waypoint zoom). OneTake arcs: splinePoints + splineLookAt ride a C1 Catmull-Rom spline (splineFocalMm ramps lens); doc camera3dPath overrides them. Macro lens fields (splineStops/near-far/cameraSpace/targets+lagSec) are authored through patchBeat camera — see BEAT PROPS.',
  props: z.object({
    preset: z.string(),
    pitchX: z.number().optional(),
    yawY: z.number().optional(),
    rollZ: z.number().optional(),
    zoom: z.number().optional(),
    dof: z.number().optional(),
    focalLengthMm: z.number().optional(),
    move: z.string().optional(),
    moveAmount: z.number().optional(),
    focusDistance: z.number().optional(),
    aperture: z.number().optional(),
    cursorFollowZoom: z.boolean().optional(),
  }),
  component: noopRenderer,
});

export const TextLayerComp = defineComponent({
  name: 'TextLayer',
  description:
    '2D kinetic type (Typewriter, Word Stagger, Letter Wave, Cipher Scramble, Highlight Sweep & Marquee!). *word* = accent, ~word~ = underline, ==word== = accent pill (contrast-safe), [[word]] = OS selection box, / = line break. Pills + [[selection]] render in Stage + export, incl. word-stagger/typewriter entrances. Roles: "hero"|"title"|"subtitle"|"caption"|"monoLabel". colorTone: "primary"|"secondary"|"accent"|"custom". entrance (18): "typewriter"|"wordStagger"|"letterWave"|"scrambleDecode"|"highlightSweep"|"wordBlurRise"|"editorialMaskSlide"|"scaleSnapLock"|"focusPull"|"slideLeft"|"slideRight"|"slideUp"|"slideDown"|"dropBounce"|"popSpring"|"elasticPop"|"marqueeScroll"|"none". Optional inSec/outSec in beat-local sec (outSec exclusive; delaySec = start alias), fontWeight (400..900), customColor, easing ("auto"|"expoOut"|"expoInOut"|"quintOut"|"quintInOut"|"easeOut"|"easeIn"|"easeInOut"|"springGentle"|"springBouncy"|"overshootSnap"|"elasticBounce"|"step"|"stepEnd"|"linear"), loopMotion ("none"|"marqueeLeft"|"marqueeRight"|"floatIdle"|"pulseBreath"|"pendulumSway"), exitAnimation ("none"|"fadeOut"|"slideUpOut"|"slideDownOut"|"scaleShrinkOut"|"blurDissolveOut"|"zoomPopOut"), entranceDurationSec (0.15..2.5s), loopSpeed (0.2..3.5). textRangeAnimator animates per-unit ranges identically in Stage/export: {preset: baselineMaskRise|trackingPull|wordStagger|charWave, unit: character|word|line, origin: leading|center|edges|randomSeeded, shape: rampUp|triangle|smooth, startPct|endPct|offsetPct, letterSpacingEm, seed}; letterSpacingEm is also keyframeable.',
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
    inSec: z.number().optional(),
    outSec: z.number().optional(),
  }),
  component: noopRenderer,
});

export const MetricLayerComp = defineComponent({
  name: 'MetricLayer',
  description:
    'Tabular count-up hero number/stat (e.g. "$100,000+", "51M+", "-68%", "2.4x", "99.99%", "23 MIN") + sub-label. Preserves prefix, separators, decimals, suffix. Use this — not plain TextLayer — for hero prizes, totals, percentages, token counts. entrance: "scaleSnapLock"|"popSpring"|"elasticPop"|"wordBlurRise"|"slideUp". Optional easing, loopMotion, exitAnimation.',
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
    inSec: z.number().optional(),
    outSec: z.number().optional(),
  }),
  component: noopRenderer,
});

export const WidgetLayerComp = defineComponent({
  name: 'WidgetLayer',
  description:
    'Choreographed UI metaphor card; widgetKind: "CodeDiffWindow", "DualRailEasing", "SparklineTrend", "LockSecurity", "ProcessFlow", "BeforeAfterWipe", "OdometerStat", "CountdownTimer", "StaggerBars", "TimelineKeyframes", "ChatSequence", "FocusSpotlight", "ToggleChoice", "BentoRevealGrid", "LayeredStackFan", "DeviceFrameCard", "BarGrowth", \"DonutRingChart\", \"CandlestickChart\", \"TabIndicator\", \"NotificationToast\". DonutRingChart: primaryText = centre value, values = segment sizes (normalized), items = labels. CandlestickChart: values = flat OHLC quads [open,high,low,close,...] (max 16; bad candles dropped), primaryText = badge. TabIndicator: items = tab labels, values? = start seconds/tab. NotificationToast: primaryText = title, secondaryText = delta, items[0] = caption. CountdownTimer (deadlines): primaryText = headline, secondaryText = target date, values = [days,hours,minutes,seconds] at beat start. OdometerStat counts a formatted target. entrance: "slideRight"|"slideUp"|"popSpring"|"elasticPop"|"scaleSnapLock"|"focusPull". cardChrome ("glass"|"solid"|"minimal"), easing, loopMotion, exitAnimation. BrowserFrame/DeviceFrameCard render live user media when frameAssetLayerId names a same-beat media/logo layer (Slots-friendly); frameMediaKind (image|gif|video), frameMediaFit (cover|contain|fill). Never invent media URLs.',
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
    inSec: z.number().optional(),
    outSec: z.number().optional(),
    frameAssetLayerId: z.string().optional(),
    frameMediaKind: z.string().optional(),
    frameMediaFit: z.string().optional(),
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
    inSec: z.number().optional(),
    outSec: z.number().optional(),
  }),
  component: noopRenderer,
});

export const LogoLayerComp = defineComponent({
  name: 'LogoLayer',
  description: 'Existing uploaded raster logo asset. Preserve its statement ID and asset identity. Use this component only to patch x, y, widthPct, scale, rotationDeg, or opacity; never replace it with a ShapeLayer.',
  props: z.object({
    name: z.string(), x: z.number().optional(), y: z.number().optional(), widthPct: z.number().optional(),
    scale: z.number().optional(), rotationDeg: z.number().optional(), opacity: z.number().optional(),
    inSec: z.number().optional(), outSec: z.number().optional(),
  }),
  component: noopRenderer,
});

export const CursorLayerComp = defineComponent({
  name: 'CursorLayer',
  description:
    'Demo cursor with waypoint choreography: waypoints [{tSec,xPct,yPct,click,label,keys,zoom}] in beat-local sec; cursor glides between them, click fires ripple + tactileTap/mechanicalClick foley, label = floating caption, keys = keystroke HUD, zoom = camera ease to click. style arrow|dot|hand. autoZoom follows every click; labelVisible hides captions; labelBgColor/labelTextColor (#hex) restyle the label pill (default: brand accent + WCAG ink). No waypoints: glide to cursorTarget over arriveSec, click once. Keep tSec inside beat duration.',
  props: z.object({
    x: z.number().optional(),
    y: z.number().optional(),
    widthPct: z.number().optional(),
    cursorTarget: z.string().optional(),
    arriveSec: z.number().optional(),
    click: z.boolean().optional(),
    style: z.string().optional(),
    autoZoom: z.boolean().optional(),
    labelVisible: z.boolean().optional(),
    labelBgColor: z.string().optional(),
    labelTextColor: z.string().optional(),
    waypoints: z.array(z.object({
      tSec: z.number(),
      xPct: z.number(),
      yPct: z.number(),
      click: z.boolean().optional(),
      label: z.string().optional(),
      keys: z.string().optional(),
      zoom: z.boolean().optional(),
    })).optional(),
    inSec: z.number().optional(),
    outSec: z.number().optional(),
  }),
  component: noopRenderer,
});

export const VectorLayerComp = defineComponent({
  name: 'VectorLayer',
  description: `Editable SVG-compatible geometry. primitive: ${vectorPrimitiveSchema.options.join('|')}. pathData is SVG geometry. Final settings string = authoritative StageLayer JSON: preserve persistent id, vectorViewBox, vectorFill/vectorStroke/vectorMaskPaint (kind, color, secondaryColor, angleDeg, opacity, stops [{offset,color,opacity}], startX/startY/endX/endY), vectorClipPathData, vectorMaskMode/Opacity, vectorNodeTypes, vectorFillRule, vectorStrokeWidth 0..1000000 (0 hides; 0..24 typical), vectorNonScalingStroke (bool; constant width), vectorStrokeLinecap/Linejoin, vectorMiterLimit 1..100, vectorDashArray/Offset, vectorTrimStart/End 0..1 and vectorTrimAnimated, vectorPoints 3..64 (default 5; star/polygon), vectorInnerRadius 0..1, vectorOuterRadius 1..49, vectorCornerRadius 0..50, vectorArcStart/End, vectorTurns/Waves/Amplitude, vectorRepeaterCopies/Rotation/Scale/OpacityEnd, vectorSymbolId/SourceId, layer transforms. heightScale 0.1..3; omit optional numeric fields instead of null.`,
  props: z.object({
    primitive: z.string(), pathData: z.string().optional(), x: z.number().optional(), y: z.number().optional(),
    widthPct: z.number().optional(), fillColor: z.string().optional(), fillColor2: z.string().optional(),
    strokeColor: z.string().optional(), strokeWidth: z.number().optional(), trimAnimated: z.boolean().optional(),
    points: z.number().optional(), innerRadius: z.number().optional(), copies: z.number().optional(),
    copyRotation: z.number().optional(), copyScale: z.number().optional(),
    inSec: z.number().optional(), outSec: z.number().optional(),
    settings: z.string().max(100000).optional().describe('Authoritative StageLayer JSON: preserve persistent id + unrequested props. Covers paints (kind/color/secondaryColor/angleDeg/opacity/stops/startX/startY/endX/endY), viewBox, fill rule, nodes, caps/joins/miter/dashes, trim, primitive params, masks, symbols, transforms, timing, motion.'),
  }),
  component: noopRenderer,
});

export const VectorEditComp = defineComponent({
  name: 'VectorEdit',
  description: 'Transactional vector operation shared with the human editor. operation: set|convert|union|subtract|intersect|exclude|divide|trim|merge|compound|release|join|split|outline|offset|repair|round|insertNode|deleteNode|moveNode|moveHandle|nodeType|alignNodes|reverse|simplify|open|close|flipHorizontal|flipVertical|rotate|normalize|mask|unmask|createSymbol|createInstance|detachSymbol. layerIds are persistent vector ids in selection order (base first, cutter/mask second). options is a JSON object: patch, node, nodes, x, y, handle(in|out), nodeType(corner|smooth|symmetric), alignment(x|y|distributeX|distributeY), tolerance, distance, radius, degrees, close, maskMode or symbolId. Add the operation reference to MotionVideo vectorEdits (8th argument). Invalid or locked edits reject the whole transaction.',
  props: z.object({ operation: z.string(), layerIds: z.array(z.string()), options: z.string().max(100000).optional() }),
  component: noopRenderer,
});

export const LayerComp = defineComponent({
  name: 'Layer', description: 'Canonical editable layer: stable id/kind + non-default StageLayer fields. Skill stamps: componentRef, colorMode (auto|light|dark), componentSlots (slot overrides). Original vector paths/named parts. Media assetRef = existing upload; never invent bytes. Foreground model3d: Group3D (parts3d, partTemplates3d, radialArray, oscillate, renderOrder), Lathe3D, Tube3D (tubeTaper), Extrude3D, CSG3D, Primitive3D (faceDecals, torusKnot knotP/knotQ 1..12 defaults 2/3, tubeRadius 0.005..0.5 default 0.06), VoxelSwarm3D, ShaderStage3D (presets/customFragmentShader), Asset3D, Scene3D, CustomGlb (uploads only; v0.13.6+ glbClipName/Index/Progress/Mode keyframed|playOnce|loop|pingPong + Speed −4..4, glbNodeOverrides ≤64 {nodeName, explode, spinAxis, spinSpeed, coupledToPartId+gearRatio, oscillate, motionKeyframes, pbr}). Group3D parts add explode/motionKeyframes/coupling; explodeProgress drives parts.',
  props: z.object({ settings: z.string().max(100000) }), component: noopRenderer,
});

export const StudioEditComp = defineComponent({
  name: 'StudioEdit', description: 'Operations: createFilm, patchProject, setBrief (brief only), patchBeat, createBeat, deleteBeat, reorderBeats, patchLayer, createLayer, replaceLayer, deleteLayer, inspectLayer [layerId] (read-only kind/parts/channels + GLB node/clip names), useUploadedModel, rejectCurrentAudio, setMascot, setDeviceScene, stampShotRecipe, setMotionKeyframes, setMotionParent, setPathMotion, setMotionModifiers, setPathMorph, liftVectorsToSheet3d, traceImageToVectors [rasterLayerId] {mode? celArt|logo|silhouette, maxColors? 2-16, fidelity? 0-100, backgroundMode? autoGradient|alpha|keepAsLayer|none, fitGradients?, stackingMode? paintersOverlap|cutout, cornerThresholdDeg? 90-165, despeckle? 0-100, hideSource? true, result? (precomputed) OR raster? {width,height,base64}, excludeColors?, mergeColors?} → grouped native kind:"vector" layers above the source, one atomic undoable edit (100% client-side Web-Worker trace; panel passes options.result). vector:<VectorEdit operation>. COMPONENTS: defineComponent [beatId] {component:{groupId,id,name}} saves; stampComponent [beatId] {component:{id,x,y,scale}} instances (restamp replaces); replaceComponent [sourceBeatId] {component:{groupId,id,name}} updates all positions. Preflight flags missing rigs/GLB/images/components/focus anchors; no substitution. RIGS (requested/character-led): defineRig {rig:{id, name, kind (character|object), joints:[{id, parentId, restX, restY, restRotDeg, minDeg, maxDeg}], parts:[{id, jointId, shape2d, primitive3d, colorSlot, offsetX, offsetY, sizePct, heightScale}], poses:[{id, name, jointAngles}], clips:[{id, name, durationSec, loop, tracks:[{jointId, keys:[{timeSec, deg, easing}]}]}], body, belly, accent, ink}}. setRig [beatId] {rig:{rigId (soft-character|desk-lamp|robot-arm|quadruped|custom), dimension (2d=vectors|3d=anchor), poseId,clipId,jointAngles {jointId:deg},x,y,widthPct,body,belly,accent,ink}} (replaces). setRigPose [anchorLayerId]: {rig:{poseId, clipId, jointAngles}}. setMascot [beatId] (2D) {mascot:{name,pose (idle|wave|celebrate|hold|point),expression (happy|wow|calm),prop (none|sailorHat|chefHat|bouquet|giftBox),x,y,widthPct,body,belly,accent,ink}}; setDeviceScene [beatId] {device:{scene (approval|lockScreen|chat|call|booking|waveform),appName,title,body,price,primaryLabel,secondaryLabel,time,day,contact,caption,x,y,widthPct}} stamps UI; restamp replaces its group. particleBurst {kind (confetti|sparkle),count,startSec,durationSec,spreadPct,seed} for requested celebrations; narration supports wordTimingsSec + wordTimingSource estimated|provider. Motion ops target persistent layer IDs: setMotionKeyframes {keyframes:[{id,timeSec,channel (x|y|scale|rotationDeg|opacity|widthPct|blurPx|vectorTrimStart|vectorTrimEnd|vectorRepeaterCopies|vectorStrokeWidth|morphProgress|rot3dX|rot3dY|rot3dZ|zDepth|perspectivePx|formationProgress|letterSpacingEm|scrollX|scrollY|heightPct|cornerRadiusPx|explodeProgress|glbClipProgress),value,easing (linear|easeIn|easeOut|easeInOut|springGentle|springBouncy|overshootSnap|elasticBounce|step|stepEnd|hold)}]}; setMotionParent {parentLayerId (same beat, acyclic)|null, parentFollow:{rotation,scale}}; setPathMotion {pathMotion:{pathLayerId,startSec,durationSec,startProgress,endProgress,orientToPath,easing}|null}; setMotionModifiers {modifiers:[{id,kind (oscillate|pulse|spin|drift|bounce),channel,amplitude,frequencyHz,phaseDeg,seed}]}; setPathMorph {pathMorph:{targetPathData,progress,samplePoints}|null}; liftVectorsToSheet3d [1-16 vector IDs] lifts to Sheet3D above its source ({hideSource? true, extrudeDepth? 0-2 default 0, material3d? fresnelGlass}). Keyframes are exact poses (opacity/trim/morph/formation 0..1; scale 0..3.5; 2D rotation -360..360; 3D rotation -180..180; width 0.5..96 ordinary/500 wide; heightPct 10..300 = heightScale ×100; copies 1..128 integer); no unmeasured timing; targetIds are persistent IDs. COMPOSITION: no text cover; title y12-24, art y30-62, subtext y68-84 (or mirrored), x8-92. Group 2-4 art layers; labels inside/above shapes, same groupId; connectors stop before text. >=2 text sizes/beat (title 5-7 MU, body 3-4.5). options = JSON: patchProject/patchBeat/patchLayer {"patch":{...deep partial fields...}} — example: StudioEdit("patchProject", [], "{\\"patch\\":{\\"audio\\":{\\"musicVolume\\":0.2}}}"). patchBeat "layers":[{...complete layers...}] creates/replaces. createFilm uses {project:{title,background,typography,brandKit,audio,...},beats:[{id,role,durationSec,displayName?,layers:[{id,kind,name,x,y,widthPct,...}],voiceoverLine?,...}]}; role = hook|premise|mechanism|rule|consequence|cta, durationSec 1..30. createBeat {beat:{id,role,durationSec,...},afterId?}; createLayer [destBeatId] {layer:{id,kind,...}}; useUploadedModel {assetLayerId,layer:{id,name,x,y,...}}. Globals: createLayer [__global__] {layer:{id,kind,...,placement,beatRange}}; patchLayer/duplicateLayer/replaceLayer use global ID. placement belowBeat|aboveBeat; beatRange [start,end] 1-based inclusive 1..999. Paints are objects: vectorFill/vectorStroke {"kind":"solid","color":"#RRGGBB"} or {"kind":"none"}, never bare hex. widthPct 0.5..96 ordinary; layerRole "background"|"decoration" or camera2dPath world: 0.5..500 (130 bleed; x/y -500..600). heightScale 0.1..3 (native multiplier; thin rules ~0.1-0.3, cards ~1, bleed 1.5-3). heightPct keyframe-only; vectors: heightScale ≈ (heightPct/widthPct) x (stageH/stageW), clamp 0.1..3; text: text, fontSizeMu 1.4..18, customColor + colorTone "custom", align. rejectCurrentAudio logs dislike; use fresh musicSearchQuery. Destructive replacement requires owner confirmation.',
  props: z.object({ operation: z.string(), targetIds: z.array(z.string()).max(128), options: z.string().max(250000) }), component: noopRenderer,
});

export const EditBatchComp = defineComponent({
  name: 'EditBatch', description: 'Root for an atomic edit transaction. Preserve all unrelated content. expectedBeatCount declares the requested final beat count when applicable. Never claim success before the application validates and commits the transaction.',
  props: z.object({ edits: z.array(z.union([StudioEditComp.ref, VectorEditComp.ref])).max(128), expectedBeatCount: z.number().int().min(1).max(128).optional() }), component: noopRenderer,
});

const AnyStageLayerRef = z.union([
  LayerComp.ref,
  TextLayerComp.ref,
  MetricLayerComp.ref,
  WidgetLayerComp.ref,
  ShapeLayerComp.ref,
  LogoLayerComp.ref,
  CursorLayerComp.ref,
  VectorLayerComp.ref,
]);

export const BeatComp = defineComponent({
  name: 'Beat',
  description:
    'One timed scene shot on the timeline. role: "hook"|"premise"|"mechanism"|"rule"|"consequence"|"cta". durationSec: 2.6..3.8s is an un-narrated starting point only; measured VO plus 0.55s is authoritative and may exceed 5s. Never pad with dead air. Exact transitionOut (13): "zPortalFlyThrough"|"whipPanDirectional"|"magicMoveMorph"|"floodShapeMorph"|"focusRackDissolve"|"verticalEditorialPush"|"edgeOnOrbitSwap"|"hingedDepthSwing"|"softScaleThrough"|"splitColumnShutter"|"baselineMaskWipe"|"blurCrossfade"|"worldCameraContinuous". Optional morphId, staggerMode ("simultaneous"|"staggerCascade"|"sequentialHold"), childExit ("none"|"fadeOut"|"slideUpOut"|"slideDownOut"|"scaleShrinkOut"|"blurDissolveOut"|"zoomPopOut"), bgMood ("darkObsidian"|"editorialCream"|"brandTinted"|"electricGradient").',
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

export const SceneComp = defineComponent({
  name: 'Scene', description: 'One complete beat. settings is canonical JSON containing id, role, durationSec, camera and other BeatNode properties except layers. Choose pacing and composition to serve the brief, not a fixed layout. All referenced layers must exist. Use clipRef only to preserve narration already attached to an existing beat.',
  props: z.object({ settings: z.string().max(100000), layers: z.array(AnyStageLayerRef), camera: z.optional(CameraShotComp.ref) }), component: noopRenderer,
});

export const MotionVideoComp = defineComponent({
  name: 'MotionVideo',
  description:
    'Root motion graphics film document containing StageConfig, ordered Beat[] shots, optional BrandPalette, optional AudioMix, and optional VoiceConfig.',
  props: z.object({
    title: z.string(),
    config: StageConfigComp.ref,
    beats: z.array(z.union([BeatComp.ref, SceneComp.ref])),
    brandPalette: z.optional(BrandPaletteComp.ref),
    audioMix: z.optional(AudioMixComp.ref),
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
    BeatComp,
    CameraShotComp,
    TextLayerComp,
    MetricLayerComp,
    WidgetLayerComp,
    ShapeLayerComp,
    LogoLayerComp,
    CursorLayerComp,
    VectorLayerComp,
    VectorEditComp,
    LayerComp,
    SceneComp,
    StudioEditComp,
    EditBatchComp,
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
        'Beat',
        'CameraShot',
      ],
    },
    {
      name: 'Freeform Stage Layers',
      components: ['TextLayer', 'MetricLayer', 'WidgetLayer', 'ShapeLayer', 'LogoLayer', 'CursorLayer', 'VectorLayer', 'VectorEdit'],
    },
  ],
});

const motionStageJsonSchema = motionStageLibrary.toJSONSchema();
const authoringEditLibrary = createLibrary({ id: 'm2m-explicit-editing', root: 'EditBatch', components: [EditBatchComp, StudioEditComp, VectorEditComp] });

/* ==========================================================================
   2. System Prompt Builder for Full Build vs Surgical `mergeStatements` Patch
   ========================================================================== */

export const GOLD_EXAMPLES: string[] = [
`GOLD EDIT BATCH — one complete beat (background, grouped illustration, type hierarchy, motion, narration). Imitate the structure; never copy its words or subject:
e01 = StudioEdit("patchProject", [], "{\\"patch\\":{\\"background\\":{\\"family\\":\\"materialStock\\",\\"preset\\":\\"warmPaperClassic\\",\\"stageMood\\":\\"editorialIvory\\"},\\"audio\\":{\\"musicEnabled\\":true,\\"musicBed\\":\\"pianoChord\\",\\"bpm\\":97}}}")
e02 = StudioEdit("patchBeat", ["b1"], "{\\"patch\\":{\\"voiceoverLine\\":\\"The morning light arrived before the city did.\\",\\"camera\\":{\\"preset\\":\\"gentleDrift\\",\\"move\\":\\"pushIn\\",\\"moveAmount\\":0.8}}}")
e03 = StudioEdit("createLayer", ["b1"], "{\\"layer\\":{\\"id\\":\\"b1-bg\\",\\"kind\\":\\"vector\\",\\"name\\":\\"paper ground\\",\\"x\\":50,\\"y\\":50,\\"widthPct\\":96,\\"heightScale\\":1.8,\\"layerRole\\":\\"background\\",\\"vectorPrimitive\\":\\"rectangle\\",\\"vectorFill\\":{\\"kind\\":\\"solid\\",\\"color\\":\\"#F4EEE3\\"},\\"soundCue\\":\\"none\\"}}")
e04 = StudioEdit("createLayer", ["b1"], "{\\"layer\\":{\\"id\\":\\"b1-sun\\",\\"kind\\":\\"vector\\",\\"name\\":\\"sun disc\\",\\"x\\":50,\\"y\\":40,\\"widthPct\\":26,\\"heightScale\\":0.9,\\"layerRole\\":\\"component\\",\\"groupId\\":\\"dawn\\",\\"vectorPrimitive\\":\\"circle\\",\\"vectorFill\\":{\\"kind\\":\\"solid\\",\\"color\\":\\"#E9C07A\\"},\\"soundCue\\":\\"none\\"}}")
e05 = StudioEdit("createLayer", ["b1"], "{\\"layer\\":{\\"id\\":\\"b1-hills\\",\\"kind\\":\\"vector\\",\\"name\\":\\"hills\\",\\"x\\":50,\\"y\\":58,\\"widthPct\\":88,\\"heightScale\\":0.35,\\"layerRole\\":\\"component\\",\\"groupId\\":\\"dawn\\",\\"vectorPrimitive\\":\\"wave\\",\\"vectorFill\\":{\\"kind\\":\\"solid\\",\\"color\\":\\"#7C9A82\\"},\\"soundCue\\":\\"none\\"}}")
e06 = StudioEdit("createLayer", ["b1"], "{\\"layer\\":{\\"id\\":\\"b1-title\\",\\"kind\\":\\"text\\",\\"name\\":\\"title\\",\\"x\\":50,\\"y\\":18,\\"widthPct\\":84,\\"heightScale\\":0.5,\\"text\\":\\"Before the city woke\\",\\"fontSizeMu\\":6,\\"align\\":\\"center\\",\\"customColor\\":\\"#2B2620\\",\\"colorTone\\":\\"custom\\",\\"entrance\\":\\"slideUp\\",\\"soundCue\\":\\"none\\"}}")
e07 = StudioEdit("createLayer", ["b1"], "{\\"layer\\":{\\"id\\":\\"b1-caption\\",\\"kind\\":\\"text\\",\\"name\\":\\"caption\\",\\"x\\":50,\\"y\\":80,\\"widthPct\\":70,\\"heightScale\\":0.4,\\"text\\":\\"a quiet start, in warm paper light\\",\\"fontSizeMu\\":3,\\"align\\":\\"center\\",\\"customColor\\":\\"#6B6257\\",\\"colorTone\\":\\"custom\\",\\"entrance\\":\\"slideUp\\",\\"inSec\\":0.6,\\"soundCue\\":\\"none\\"}}")
e08 = StudioEdit("setMotionModifiers", ["b1-sun"], "{\\"modifiers\\":[{\\"id\\":\\"m1\\",\\"kind\\":\\"pulse\\",\\"channel\\":\\"scale\\",\\"amplitude\\":0.16,\\"frequencyHz\\":0.4,\\"phaseDeg\\":0,\\"seed\\":7}]}")
root = EditBatch([e01, e02, e03, e04, e05, e06, e07, e08], 1)`,
`GOLD PATCH — surgical edit: touch only what was asked, keep every ID and lifetime:
e01 = StudioEdit("patchLayer", ["b1-title"], "{\\"patch\\":{\\"text\\":\\"Before the city woke — revised\\",\\"fontSizeMu\\":6.5}}")
e02 = StudioEdit("patchBeat", ["b1"], "{\\"patch\\":{\\"durationSec\\":5}}")
root = EditBatch([e01, e02], 1)
Unmentioned layers, fields and beats stay unchanged by construction — never rebuild a whole film for a small edit.`,
];

export function buildMotionStageSystemPrompt(opts: {
  editMode: boolean;
  currentOpenUiProgram: string;
  approvedStoryboardSummary?: string;
  artDirectionDirective?: string;
  durationDirective?: string;
  lockedSummary: string[];
  /**
   * Few-shot gold examples (fix 1). Opt-in so the compact Co-Director turn
   * stays inside its prompt budget while the full authoring prompt — which is
   * what actually writes films — carries them.
   */
  withGoldExamples?: boolean;
}): string {
  const basePrompt = generateSystemPrompt({
    library: authoringEditLibrary.toSpec(),
    promptOptions: {
      editMode: opts.editMode,
      inlineMode: false,
      toolCalls: false,
      bindings: false,
      builtinFunctions: false,
      preamble:
        'In the action block: one complete OpenUI transaction; choose composition/pacing for the subject. JSON settings are quoted strings, not executable code. Never copy example content.',
      additionalRules: [
        'Persistent IDs; deep partial patches; untouched fields stay. VectorEdit/vector:<operation> for paths; no presets.',
        'Respect locks, readability, safe margins, uploads, intentional overlap; request inspection when unsure. No prescribed layout.',
        'Timing: beat-local inSec/outSec (exclusive); delaySec aliases inSec. Root motionSignature {entrance,easing,transitionOut,staggerSec}/beat staggerStepSec guide implicit reading-order stagger; explicit layer timing wins. Easing: auto|expoOut|expoInOut|quintOut|quintInOut|linear|easeIn|easeOut|easeInOut|springGentle|springBouncy|overshootSnap|elasticBounce|step|stepEnd. Preserve lifetimes on edits; rig anchors/stamps inherit timing. Short pills stay one line; unfilled slots never use Title. Grouped/native fills guide ink; explicit foregroundSplitZ wins.',
        '3D (renderMode "3dTactileClay"/"hybridCinema"): model3d assembly3d = Group3D | Lathe3D | Tube3D | Extrude3D | Sheet3D | CSG3D | Text3D | Primitive3D | VoxelSwarm3D | ShaderStage3D | Asset3D | Scene3D | CustomGlb. assembly3d must be a string; parts3d is a sibling array, never nested. Group3D + parts3d (1..64 parts, each: id, kind Primitive3D|Lathe3D|Tube3D|Extrude3D|Sheet3D|Text3D|CSG3D|Pivot3D, pointWeight 0..1 optional minimum fraction, primitiveColor hex, emissiveIntensity 0..2, partTemplates3d + templateId?, parentPartId?, position [x,y,z], rotation deg [rx,ry,rz], scale [sx,sy,sz], doubleSided, renderOrder -10..50, spinSpeed [sx,sy,sz], oscillate {ampY,ampScale,speed,phaseOffset}, radialArray {count 2..48, radius, phaseStep 0..6.28 rad, yOffset, tiltOutDeg, jitterSeed}) for multi-part subjects. Lathe3D (latheProfile [{r,y}]) = domes/bottles/vessels; Tube3D (tubePoints [{x,y,z}], repeat first endpoint to close, tubeRadius, tubeTaper 0..1) = splines/tentacles/ribbons; Extrude3D (geometryPathData path or safe static SVG, recursive solid/hole/island, extrudeDepth); CSG3D (csgOperation union|subtract|intersect, csgBaseShape, csgToolShape); Text3D (top-level text3dString, text3dFontFamily, text3dFontSize 16..400; fontWeight/fontAxisWeight, letterSpacingEm and fontStyleOverride are shared); ShaderStage3D (shaderPreset liquidChrome|liquidGlass|volumetricAurora|flutedGlass|causticsField|sdfMetaballs|particleRibbon|custom + customFragmentShader); VoxelSwarm3D (particleTier standard|massive (standard 1..300, massive 1..100000; default 96), particleShape3d cube|sphere|coin|dot (stippling), particleSize 0.004..0.15 default 0.025, swarmSource primitive|Extrude3D|Sheet3D|Lathe3D|Tube3D|CSG3D|Text3D|Group3D|earthContinents (primitive uses swarmTargetShape, not primitiveShape), vectorSeed 0..999999 default 1, formationProgress 0..1 default 0 (coalesceToTarget + 1 reveals source), pointSamplingMode auto|lattice|poisson|random (sphere area balance), pointOpacity 0..1 default 1, renderPlane behind2d|above2d (default behind2d), document/beat foregroundSplitZ -240..240, pointFresnelBoost 0..2 default 0.35, edgeEmphasis 0..1 default 0 (crease/boundary), earthSilhouetteDots boolean default false (15% shell), colorGradient {stops, axis y|x|z|diagonal|normal}, depthFade 0..1, backfaceOpacity 0..1, swarmFormation wave|vortex|grid|sphere|explode|coalesceToTarget|physicsSettle|spiral|lissajous). CustomGlb requires a user GLB via useUploadedModel.',
        `motionBlur {enabled, shutterAngleDeg 0..360, samples 4..12} uses dx/dy/dScale/dRot drift; 2D clipContent + cornerRadiusPx 0..256; vectorClipPathData/vectorMaskMode clip|alpha|luminance|inverted; static/keyframed rot3dX/Y and perspectivePx 120..4000. 3D MATERIALS, DEFORM & POSTFX: material3d = ${material3dPresetSchema.options.join('|')} (fresnelGlass + tipFade 0..1 = rim-lit shells/glass/ribbons; foliageSSS = backlit leaves/petals); primitiveShape = ${primitive3dShapeSchema.options.join('|')}; envPreset studioSoftbox|highContrastChrome|warmEditorial|darkNeon, envIntensity 0..2 default 1; lightingRig = ${lightingRigSchema.options.join('|')}; postFx takes the filmLook/overlayFx values from the Global art direction list above. deform3d on Primitive3D/Extrude3D/Lathe3D/Tube3D/CSG3D/Group3D parts: {bend, cup, twist, windStrength, radialPulse, travelingWave 0..1, windSpeed 0.2..3, phaseOffset -6.28..6.28, anchor bottom|top|left|right}. Plus splinePath3dPoints + splinePath3dDurationSec, materialGraph ({emissive, roughness} BPM-synced pulses).`,
        'PURE-VISUAL / 3D: creature/product/sculpture/pure visual without narration/captions: renderMode "3dTactileClay"/"hybridCinema"; build subject in 3D (Group3D/Lathe3D/Tube3D/ShaderStage3D); no explainer clutter.',
        'WIDGETS & DEMO: widgetReveal (cardChrome "glass"|"solid"|"minimal"|"none"); frameAssetLayerId live media (same-beat media/logo layer); CursorLayer cursorChoreography waypoints [{tSec,xPct,yPct,click,label,keys,zoom}] — keys = keystroke HUD, cursorFollowZoom on zoom clicks; stampShotRecipe hookReveal|bentoProof|uiZoomTour|logoResolve|clickthroughTour; ComposerPromptCard; splineLookAt + splineFocalMm + camera3dPath (see camera rig); frameDecoration selectionHandles|cornerRegistrationDots|crosshairTicks; revealEffect thermalDiffusion|convergeField (revealSeed). textRangeAnimator {preset baselineMaskRise|trackingPull|wordStagger|charWave, origin leading|center|edges|randomSeeded, startPct/endPct/offsetPct, letterSpacingEm, seed}; [[selection]] markup. vectorModifiers liveBoolean|mirror|roundCorners|offsetPath|sketchBoil|liveBlend (targetPathData/targetFill ghosts)|copyToPoints (tick|arrow|dot|diamond)|envelopeWarp (arc|flag|wave|perspectiveQuad, warpAmplitude); gradients colorSpace srgb|oklab, conicGradient angle, vectorFills/vectorStrokes stacks, strokeTaper taperBoth|taperEnd|calligraphy, cornerSmoothing 0..1, outerGlow/innerShadow. Duplicator orbitRing: orbitAngularSpeedDegPerSec, radiusXPct|radiusYPct; autoLayout {mode row|column|stack|grid,gapPct,paddingPct,paddingXPct,paddingYPct,padding:{left,right,top,bottom,unit:pct|mu},justify,align,columns,fillWidth,widthMode|heightMode hug|fill|fixed}; child layoutParentId, layoutWeight 0.1–12, alignSelf auto|start|center|end|stretch, margin {left,right,top,bottom,unit:pct|mu}; parentLayerId + containerCoordinates local for nested parent-relative geometry. Component slots: ' + componentSlotSchema.shape.field.options.join('|') + '.',
        'Original 2D artwork uses canonical Layer settings: id, kind, vectorPrimitive, vectorPathData, vectorViewBox, vectorFill/vectorStroke, masks, gradients, symbols, text, motion. Native svg compiles to editable grouped vectors; radialTicks fits radii proportionally and keeps minor ticks visible. Prefer OKLab gradients for depth and film-wide Light/Dark polarity, not two grounds in one frame. Never swap a requested concept for a catalog stencil.',
        `Creation fields: kind = text|metric|widget|shape|vector|logo|model3d|adjustment (grade-only: adjustment {blurPx 0..20, glow 0..1, brightness|contrast|saturation}, grades below-composite); model3d per 3D spec above; CustomGlb = existing uploads only. Content takes trackMatte {sourceLayerId (same beat), mode alpha|alphaInverted|luma|lumaInverted}; put hideMatteSource on the source to hide it from normal rendering. Stage previews text/native vector and shape sources including grouped descendants; Canvas also supports raster media. setRig for supported character/object rigs. vectorPrimitive = ${vectorPrimitiveSchema.options.join('|')}. stageMood, bgFamily/bgPreset and typeArchetype take the exact values from the Global film art direction list above. Use layerRole="background" for original full-bleed vector backgrounds, layerRole="component" and a shared groupId for intentional multi-part artwork. No preset mandatory.`,
        'Background edits use patchProject {"patch":{"background":{...}}} or patchBeat {"patch":{"backgroundOverride":{...}}} with real family/preset/stageMood values; customBgColor #RRGGBB alone selects solid. Preserve audio on non-audio edits; new films get a deliberate score or silence.',
        'DOCUMENT ROOT: patchDocument {"patch":{...}} patches root settings — renderMode, dimensionProfile, foregroundSplitZ, motionSignature, motionBlur, background/postFx/floorMode/splatBackground/envPreset/lightingRig, camera3dPath, typography — never beats (use patchBeat); upsertDefinition {"definitionType":"component"|"thing"|"rig","definition":{...}} replaces-or-inserts a doc definition by id; patchLayer/replaceLayer/deleteLayer accept persistent global-layer IDs.',

        `Audio controls use patchProject {"patch":{"audio":{...}}}: sfxEnabled, transitionSfxEnabled, autoLayerSfxEnabled, elementSfxEnabled, sfxVolume, musicEnabled, musicVolume, musicBed (see VALID VALUES), musicSearchQuery, sfxSearchQuery, voiceoverEnabled, voiceoverVolume, voiceRate (0.65..1.45), voicePitch (-6..6), voiceBreathPause, voiceAutoSyncEnabled, metronomeEnabled. ttsVoice IDs: ${ttsVoiceSchema.options.join('|')}; voiceStyle: ${voiceStyleSchema.options.join('|')}; soundPack: ${soundPackSchema.options.join('|')}. Choices, not mandatory casting; silence valid. Per-layer patchLayer {"patch":{...}} controls soundCue (${layerSoundCueSchema.options.join('|')}), soundVolume, soundPitch. Preserve unrequested tracks/clips/params; owner-selected silence is never overridden. Plan timing is an estimate; speech wins unless auto-sync is off, constraints exist, or beat is locked.`,
        'Complete requested beats/objects; receipts, not prose, decide fulfillment',
        // Budget discipline: this list is compact by design — new capability
        // tokens belong in layer definitions (auto-rendered), not here.
        opts.lockedSummary.length > 0
          ? `LOCKED PATHS (DO NOT MODIFY): ${opts.lockedSummary.join(', ')}`
          : 'aspectRatio is locked at handover: echo the handed-over value back unchanged and compose for it. Never switch orientation after handover; a different orientation is a Plan revision requiring re-handover.',
      ],
      examples: opts.withGoldExamples ? GOLD_EXAMPLES : [],
    },
  });

  const contextSections: string[] = [basePrompt];
  if (opts.artDirectionDirective) {
    contextSections.push(`\n## Owner-Selected Design Direction\n${opts.artDirectionDirective}`);
  }
  if (opts.durationDirective) {
    contextSections.push(`\n## Target Duration & Beat Count Contract\n${opts.durationDirective}`);
  }
  if (opts.approvedStoryboardSummary) {
    contextSections.push(`\n## Approved Storyboard Blueprint (YOU MUST BUILD EVERY SINGLE SHOT BELOW!)\n${opts.approvedStoryboardSummary}`);
  }
  contextSections.push(`\n## Read-Only Project Context\n${opts.currentOpenUiProgram.slice(0, 26000)}${opts.currentOpenUiProgram.length > 26000 ? '\n[Context shortened. Request inspection of relevant IDs rather than guessing.]' : ''}`);

  if (opts.editMode) {
    contextSections.push(
      '\n## Editing Contract\nReturn root = EditBatch([...]) using explicit intended operations. Do not reconstruct unchanged layers or the entire film for a small edit.'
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
  return String(val);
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
    )}, ${n1(doc.audio.voiceRate ?? 1.0)}, ${n1(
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

    // Emit the FULL rig (lens, move, amount, focus) after the original six
    // positional fields: appending trailing positionals keeps every existing
    // program parseable, and the model can finally SEE the camera moves it
    // authored — previously they were dropped from the summary, so rebuilds
    // silently reset every beat's camera to static.
    lines.push(
      `${camId} = CameraShot(${q(beat.camera.preset)}, ${n1(beat.camera.pitchX)}, ${n1(
        beat.camera.yawY
      )}, ${n1(beat.camera.rollZ)}, ${n1(beat.camera.zoom)}, ${n1(beat.camera.dof)}, ${n1(
        beat.camera.focalLengthMm
      )}, ${q(beat.camera.move)}, ${n1(beat.camera.moveAmount)}, ${n1(beat.camera.focusDistance)}, ${n1(beat.camera.aperture)})`
    );

    const layerRefs: string[] = [];
    beat.layers.forEach((lyr, lIdx) => {
      const lId = `l${bNum}_${lIdx + 1}`;
      layerRefs.push(lId);

      lines.push(`${lId} = Layer(${q(JSON.stringify(canonicalLayer(lyr)))})`);
    });

    const { layers: _layers, voiceoverAudioDataUrl, camera, ...properties } = beat;
    const settings = { ...compactProperties(properties, beatNodeSchema.parse({ id: beat.id })), id: beat.id, camera: { locked: camera.locked, shutterBlur: camera.shutterBlur }, ...(voiceoverAudioDataUrl ? { clipRef: beat.id } : {}) };
    lines.push(`b${bNum} = Scene(${q(JSON.stringify(settings))}, [${layerRefs.join(', ')}], ${camId})`);
  });

  if (doc.globalLayers?.length) {
    doc.globalLayers.forEach((gLyr, gIdx) => {
      lines.push(`g${gIdx + 1} = Layer(${q(JSON.stringify(canonicalLayer(gLyr)))})`);
    });
  }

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

  // Generic fences are examples, never transactions unless they contain a complete root assignment.
  const fences = readMarkdownFences(cleaned);
  const openui = fences.find((fence) => /^(?:openui(?:[-_](?:lang|stage|code))?|stage|edit)$/i.test(fence.tag));
  const plain = fences.find((fence) => !fence.tag && /(?:^|\n)\s*root\s*=\s*(?:EditBatch|MotionVideo)\s*\(/.test(fence.code));
  if (openui || plain) cleaned = (openui ?? plain)!.code;
  else cleaned = maskMarkdownFences(cleaned, fences);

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
  if (candidate !== undefined && candidate !== null && candidate !== '') throw new Error(`Unsupported value "${String(candidate)}". Expected one of: ${options.join(', ')}.`);
  return fallback;
}

function assertReferencesResolved(source: string): void {
  const tokens = source.match(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/[^\n]*|[A-Za-z_$][\w$]*|[^\s]/g) ?? [];
  const names = new Set(tokens.filter((token, index) => /^[A-Za-z_$][\w$]*$/.test(token) && tokens[index + 1] === '='));
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (!/^[A-Za-z_$][\w$]*$/.test(token) || ['true', 'false', 'null'].includes(token) || tokens[index + 1] === '(' || tokens[index + 1] === ':' || names.has(token)) continue;
    throw new Error(`Unresolved OpenUI reference: ${token}. Complete every referenced layer and beat before applying.`);
  }
}

function mapLayerNode(
  node: ElementNode,
  beatIndex: number,
  layerIndex: number,
  allLayerNodes: ElementNode[],
  aspect: AspectRatio,
  previous?: StageLayer,
  baseDoc?: MotionDoc
): StageLayer | null {
  const p = node.props;
  if (node.typeName === 'Layer') return decodeCanonicalLayer(JSON.parse(String(p.settings)), baseDoc!);
  const totalLayersInBeat = allLayerNodes.length;
  const isWide = aspect === '16:9' || aspect === '4:3' || aspect === '5:4';
  const allTextBeat = allLayerNodes.every((el) => el.typeName === 'TextLayer');
  const hasVisualLayer = allLayerNodes.some(
    (el) => el.typeName === 'WidgetLayer' || el.typeName === 'MetricLayer'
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
    } else if (node.typeName === 'WidgetLayer' || node.typeName === 'MetricLayer') {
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
  const commonTiming = {
    ...(typeof p.inSec === 'number' ? { inSec: p.inSec } : {}),
    ...(typeof p.outSec === 'number' ? { outSec: p.outSec } : {}),
  };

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
      ...commonTiming,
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
      ...commonTiming,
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
        ...(typeof p.frameAssetLayerId === 'string' && p.frameAssetLayerId.trim()
          ? { frameAssetLayerId: p.frameAssetLayerId.trim().slice(0, 120) }
          : {}),
        ...(typeof p.frameMediaKind === 'string' && ['image', 'gif', 'video', 'placeholder'].includes(p.frameMediaKind)
          ? { frameMediaKind: p.frameMediaKind }
          : {}),
        ...(typeof p.frameMediaFit === 'string' && ['cover', 'contain', 'fill'].includes(p.frameMediaFit)
          ? { frameMediaFit: p.frameMediaFit }
          : {}),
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
      ...commonTiming,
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
      ...commonTiming,
    });
  }

  if (node.typeName === 'CursorLayer') {
    const clampPct = (v: unknown, fallback: number) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.min(130, Math.max(-30, v)) : fallback;
    const clampSec = (v: unknown, fallback: number) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.min(30, Math.max(0, v)) : fallback;
    const rawWps = Array.isArray(p.waypoints) ? p.waypoints.slice(0, 32) : [];
    const waypoints = rawWps.map((w) => {
      const o = (w ?? {}) as Record<string, unknown>;
      const wp: Record<string, unknown> = {
        tSec: clampSec(o.tSec, 0),
        xPct: clampPct(o.xPct, 50),
        yPct: clampPct(o.yPct, 50),
      };
      if (typeof o.click === 'boolean') wp.click = o.click;
      if (typeof o.label === 'string' && o.label.trim()) wp.label = o.label.trim().slice(0, 40);
      if (typeof o.keys === 'string' && o.keys.trim()) wp.keys = o.keys.trim().slice(0, 24);
      if (typeof o.zoom === 'boolean') wp.zoom = o.zoom;
      return wp;
    });
    return stageLayerSchema.parse({
      id,
      kind: 'cursor',
      name: 'Cursor',
      x,
      y,
      z,
      widthPct: typeof p.widthPct === 'number' ? p.widthPct : 8,
      ...(typeof p.cursorTarget === 'string' && p.cursorTarget.trim()
        ? { cursorTargetLayerId: p.cursorTarget.trim().slice(0, 120) }
        : {}),
      ...(typeof p.arriveSec === 'number' && Number.isFinite(p.arriveSec)
        ? { cursorArriveSec: clampSec(p.arriveSec, 0.8) }
        : {}),
      ...(typeof p.click === 'boolean' ? { cursorClick: p.click } : {}),
      ...(waypoints.length > 0
        ? {
            cursorChoreography: {
              waypoints,
              style: pickEnum(['arrow', 'dot', 'hand'] as const, p.style, 'arrow'),
              ...(typeof p.autoZoom === 'boolean' ? { autoZoom: p.autoZoom } : {}),
              ...(typeof p.labelVisible === 'boolean' ? { labelVisible: p.labelVisible } : {}),
              ...(typeof p.labelBgColor === 'string' ? { labelBgColor: p.labelBgColor } : {}),
              ...(typeof p.labelTextColor === 'string' ? { labelTextColor: p.labelTextColor } : {}),
            },
          }
        : {}),
      entrance: 'none',
      easing: commonEasing,
      ...commonTiming,
    });
  }

  if (node.typeName === 'VectorLayer') {
    const settings = typeof p.settings === 'string' && p.settings.trim() ? stageLayerSchema.partial().strict().parse(JSON.parse(p.settings)) : {};
    const pairs: Array<[string, keyof StageLayer]> = [['primitive', 'vectorPrimitive'], ['pathData', 'vectorPathData'], ['x', 'x'], ['y', 'y'], ['widthPct', 'widthPct'], ['strokeWidth', 'vectorStrokeWidth'], ['points', 'vectorPoints'], ['innerRadius', 'vectorInnerRadius'], ['copies', 'vectorRepeaterCopies'], ['inSec', 'inSec'], ['outSec', 'outSec']];
    for (const [parameter, property] of pairs) {
      const a = p[parameter]; const b = settings[property];
      if (a !== undefined && b !== undefined && (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) > 0.005001 : JSON.stringify(a) !== JSON.stringify(b))) throw new Error(`Conflicting VectorLayer ${parameter} and settings.${property}. Use one canonical Layer or StudioEdit patch.`);
    }
    if (typeof p.settings === 'string' && p.settings.trim()) return stageLayerSchema.parse({ ...(previous?.kind === 'vector' ? previous : {}), ...settings, ...commonTiming, id: settings.id ?? (previous?.kind === 'vector' ? previous.id : id), kind: 'vector' });
    const primitive: VectorPrimitive = pickEnum(vectorPrimitiveSchema.options, p.primitive, 'path');
    const fillColor = typeof p.fillColor === 'string' ? p.fillColor || 'none' : 'currentColor';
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
      ...commonTiming,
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
      ...commonTiming,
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
    /** Plan builds: work the model emitted for other beats, filtered out by the app (plan-first enforcement). */
    filteredAheadOps?: string[];
  };
}

/**
 * Export (1) / API flights: weaker models drop the backslash on individual
 * quotes inside the JSON options string (`\"colorTone":"custom\"`). The Lang
 * parser then reads extra StudioEdit arguments and the whole batch dies with
 * "StudioEdit takes 3 arg(s), got 6". Repair is deterministic and scoped:
 * each StudioEdit's third argument is located structurally (operation,
 * targetIds, options), and bare quotes inside that JSON payload are escaped.
 * Canonical code passes through byte-identical.
 */
export function healEditBatchStringEscapes(input: string, notes?: string[]): string {
  const starts = [...input.matchAll(/StudioEdit\s*\(/g)].map((match) => match.index ?? 0);
  if (!starts.length) return input;
  const escapeBareQuotes = (content: string): string => {
    let repaired = '';
    for (let i = 0; i < content.length; i += 1) {
      const ch = content[i];
      if (ch === '\\' && i + 1 < content.length) { repaired += ch + content[i + 1]; i += 1; continue; }
      repaired += ch === '"' ? '\\"' : ch;
    }
    return repaired;
  };
  let out = input.slice(0, starts[0]);
  for (let s = 0; s < starts.length; s += 1) {
    const segment = input.slice(starts[s], s + 1 < starts.length ? starts[s + 1] : input.length);
    let core = segment;
    let trailing = '';
    if (s + 1 < starts.length) {
      const separator = core.match(/,\s*$/);
      if (separator) { trailing = separator[0]; core = core.slice(0, -trailing.length); }
    }
    const close = core.match(/\s*\)\s*$/);
    if (!close) { out += segment; continue; }
    const beforeClose = core.slice(0, core.length - close[0].length);
    // The options string starts after the second top-level comma
    // (operation, targetIds, options). The first two arguments are
    // canonical in practice; only the JSON payload drops backslashes.
    let optionsStart = -1;
    {
      let depth = 0; let inString = false; let escaped = false; let commas = 0;
      for (let i = core.indexOf('(') + 1; i < core.length; i += 1) {
        const ch = core[i];
        if (inString) {
          if (escaped) escaped = false;
          else if (ch === '\\') escaped = true;
          else if (ch === '"') inString = false;
          continue;
        }
        if (ch === '"') inString = true;
        else if (ch === '[') depth += 1;
        else if (ch === ']') depth -= 1;
        else if (ch === ',' && depth === 0) { commas += 1; if (commas === 2) { optionsStart = i + 1; break; } }
      }
    }
    while (optionsStart >= 0 && optionsStart < beforeClose.length && /\s/.test(beforeClose[optionsStart])) optionsStart += 1;
    if (optionsStart < 0 || beforeClose[optionsStart] !== '"') { out += segment; continue; }
    const optionsEndQuote = beforeClose.lastIndexOf('"');
    if (optionsEndQuote <= optionsStart) { out += segment; continue; }
    const content = beforeClose.slice(optionsStart + 1, optionsEndQuote);
    // A fourth argument (the model put expectedBeatCount on the call) makes the parser fail the whole batch.
    // Drop the excess argument, keep the StudioEdit call's own ")", and report the removal. The text after this
    // call's ")" (a following root line, when this is the last statement) is kept.
    const tail = beforeClose.slice(optionsEndQuote + 1);
    const extra = tail.match(/^\s*,\s*([^),\]\n]*?)\s*(\)|$)/);
    const callClose = extra?.[2] === ')';
    if (extra) {
      const op = core.match(/^\s*\S+\s*=\s*StudioEdit\s*\(\s*"([^"]*)"/)?.[1] ?? 'StudioEdit';
      notes?.push(`${op}: extra argument ${extra[1] || '?'} was removed. To avoid this, pass three arguments: operation, targets, options JSON.`);
    }
    const rest = extra ? tail.slice(extra[0].length) : tail;
    const optionsPart = beforeClose.slice(0, optionsStart + 1) + escapeBareQuotes(content) + beforeClose.slice(optionsEndQuote, optionsEndQuote + 1) + (callClose ? ')' : '') + (extra ? rest : tail);
    out += optionsPart + close[0] + trailing;
  }
  return out;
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
  expectedBeatCount?: number;
  /**
   * Plan-first building: when set, only the current plan beat may be built.
   * EditBatch operations are filtered to the beat scope and the model's own
   * declared expectedBeatCount is ignored (the app owns beat counts — the
   * model-declared fallback was export (11)'s rejection root cause).
   */
  beatScope?: BeatScope & { beatIndex: number };
  ignoreModelExpectedBeatCount?: boolean;
  assetLibrary?: unknown;
}): OpenUICompileResult {
  const { code, reasoningCharsStripped } = extractOpenUICodeAndReasoning(opts.rawModelOutput);
  let recoveredStatements = 0;

  if (/(?:^|\n)\s*root\s*=\s*EditBatch\s*\(/.test(code)) {
    assertReferencesResolved(code);
    const arityNotes: string[] = [];
    const healedCode = healEditBatchStringEscapes(code, arityNotes);
    let parsed = createParser(motionStageJsonSchema, 'EditBatch').parse(healedCode);
    if ((!parsed.root || parsed.root.typeName !== 'EditBatch' || parsed.meta.errors.length) && healedCode !== code) {
      const original = createParser(motionStageJsonSchema, 'EditBatch').parse(code);
      if (original.root && original.root.typeName === 'EditBatch' && !original.meta.errors.length) parsed = original;
    }
    if (!parsed.root || parsed.root.typeName !== 'EditBatch' || parsed.meta.errors.length) throw new Error(parsed.meta.errors.map((error) => error.message).join('; ') || 'Incomplete edit batch.');
    const edits = Array.isArray(parsed.root.props.edits) ? parsed.root.props.edits : [];
    if (edits.some((edit) => !isElementNode(edit))) throw new Error('An edit operation reference is unresolved.');
    const autoHealed: string[] = healedCode !== code ? ['EditBatch string escapes', ...arityNotes] : [];
    const operations: StudioEditRequest[] = edits.filter(isElementNode).map((edit) => {
      // F4 (export 9, entry 0): heal model JSON syntax slips in options
      // (doubled quotes, trailing commas, truncated tails) instead of
      // discarding an otherwise valid batch for one stray character.
      const parsedOptions = edit.props.options ? parseStudioEditOptions(String(edit.props.options)) : { options: {}, healed: false };
      if (parsedOptions.healed) autoHealed.push(parsedOptions.strayClosers ? `${String(edit.props.operation)}: removed ${parsedOptions.strayClosers} stray closing brace(s) before a sibling key. To avoid this, close each object once.` : String(edit.props.operation));
      return { operation: edit.typeName === 'VectorEdit' ? `vector:${edit.props.operation}` : String(edit.props.operation), targetIds: (edit.typeName === 'VectorEdit' ? edit.props.layerIds : edit.props.targetIds) as string[], options: parsedOptions.options };
    });
    // Plan-first scope: filter ahead-of-plan operations in app code before
    // anything applies, and never let the model's declared expectedBeatCount
    // gate a scoped chunk (export (11): a correct first beat was rejected
    // because the model declared the film's final count in the root props).
    let scopedOperations = operations;
    let filteredAheadOps: string[] | undefined;
    if (opts.beatScope) {
      const scoped = filterStudioEditsToBeatScope(operations, opts.baseDoc, opts.beatScope);
      scopedOperations = scoped.operations;
      filteredAheadOps = scoped.filtered.map((item) => `${item.operation}: ${item.reason}`);
    }
    const expected = (opts.beatScope || opts.ignoreModelExpectedBeatCount) ? opts.expectedBeatCount : (opts.expectedBeatCount ?? (typeof parsed.root.props.expectedBeatCount === 'number' ? parsed.root.props.expectedBeatCount : undefined));
    const aliasNotes: string[] = [];
    const doc = applyStudioEdits(opts.baseDoc, scopedOperations, expected, aliasNotes, opts.assetLibrary);
    autoHealed.push(...aliasNotes);
    return { ok: true, mergedSource: docToOpenUILang(doc), doc, qa: lintMotionDoc(doc), parseResult: parsed, telemetry: { validStatements: parsed.meta.statementCount, recoveredStatements: 0, syntaxWarnings: [], unknownComponents: [], autoHealed, rejectedOps: [], reasoningCharsStripped, ...(filteredAheadOps ? { filteredAheadOps } : {}) } };
  }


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

  if (!opts.streaming) assertReferencesResolved(mergedSource);
  const parseResult = opts.streaming
    ? createStreamingParser(motionStageJsonSchema, 'MotionVideo').set(mergedSource, false)
    : createParser(motionStageJsonSchema, 'MotionVideo').parse(mergedSource);

  const unknownComponents = parseResult.meta.errors
    .filter((e) => e.code === 'unknown-component')
    .map((e) => e.component);
  const syntaxWarnings = parseResult.meta.errors.map(
    (e) => `${e.code} (${e.component}${e.path ? e.path : ''}): ${e.message}`
  );
  if (!opts.streaming && syntaxWarnings.length) throw new Error(`Invalid OpenUI transaction: ${syntaxWarnings.join('; ')}`);
  if (!opts.streaming && unknownComponents.length) throw new Error(`Unknown components: ${unknownComponents.join(', ')}.`);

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

  // Orientation is locked at project creation (owner directive 2026-12-02):
  // the compiler NEVER honours a StageConfig aspect switch — switching
  // mid-project scatters the composed layout. The base doc's aspect wins,
  // always; a different orientation means a new project.
  const aspect: AspectRatio = opts.baseDoc.format.aspectRatio;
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
      ? Math.max(0.65, Math.min(1.45, vp.voiceRate))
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
  if (!opts.streaming && Array.isArray(rootProps.beats) && rawBeats.length !== rootProps.beats.length) throw new Error('The film references undefined beats. Complete every referenced scene before applying.');
  if (!opts.streaming && opts.expectedBeatCount !== undefined && rawBeats.length !== opts.expectedBeatCount) throw new Error(`Expected ${opts.expectedBeatCount} complete beats; received ${rawBeats.length}. No partial film was applied.`);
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
  const priorBindings = new Map<string, StageLayer>(opts.baseDoc.beats.flatMap((beat, beatIndex) => beat.layers.map((layer, layerIndex) => [`l${beatIndex + 1}_${layerIndex + 1}`, layer] as const)));
  const mapPreservingLayer = (node: ElementNode, beatIndex: number, layerIndex: number, siblings: ElementNode[], fallback?: StageLayer): StageLayer | null => {
    const previous = priorBindings.get(node.statementId ?? '') ?? opts.baseDoc.beats.flatMap((beat) => beat.layers).find((layer) => layer.id === node.statementId) ?? fallback;
    const mapped = mapLayerNode(node, beatIndex, layerIndex, siblings, aspect, previous, opts.baseDoc);
    if (!mapped || !previous || node.typeName === 'Layer' || node.typeName === 'VectorLayer' && node.props.settings) return mapped;
    const patch: Partial<StageLayer> = { id: previous.id, kind: mapped.kind };
    for (const [key, value] of Object.entries(node.props)) if (value !== undefined && key in stageLayerSchema.shape && key !== 'id' && key !== 'kind') Object.assign(patch, { [key]: mapped[key as keyof StageLayer] });
    const aliases: Record<string, keyof StageLayer> = { title: 'widgetTitle', primitive: 'vectorPrimitive', pathData: 'vectorPathData', strokeWidth: 'vectorStrokeWidth', trimAnimated: 'vectorTrimAnimated', points: 'vectorPoints', innerRadius: 'vectorInnerRadius', copies: 'vectorRepeaterCopies', copyRotation: 'vectorRepeaterRotation', copyScale: 'vectorRepeaterScale' };
    for (const [parameter, property] of Object.entries(aliases)) if (node.props[parameter] !== undefined) Object.assign(patch, { [property]: mapped[property] });
    if (['primaryText', 'secondaryText', 'items', 'values'].some((key) => node.props[key] !== undefined)) patch.widgetData = mergeProperties(previous.widgetData ?? {}, Object.fromEntries(['primaryText', 'secondaryText', 'items', 'values'].filter((key) => node.props[key] !== undefined).map((key) => [key, node.props[key]])));
    if (node.props.fillColor !== undefined || node.props.fillColor2 !== undefined) patch.vectorFill = { ...previous.vectorFill, color: mapped.vectorFill.color, ...(node.props.fillColor2 !== undefined ? { secondaryColor: mapped.vectorFill.secondaryColor, kind: mapped.vectorFill.kind } : {}) };
    if (node.props.strokeColor !== undefined) patch.vectorStroke = { ...previous.vectorStroke, color: mapped.vectorStroke.color, kind: mapped.vectorStroke.kind };
    return stageLayerSchema.parse({ ...previous, ...patch });
  };

  const compiledBeats: BeatNode[] = rawBeats.map((beatEl, bIdx) => {
    const bp = beatEl.props;
    if (beatEl.typeName === 'Scene') {
      const { clipRef, ...settings } = JSON.parse(String(bp.settings));
      const existing = opts.baseDoc.beats.find((beat) => beat.id === (clipRef ?? settings.id));
      if (clipRef && !existing) throw new Error('The referenced narration clip no longer exists.');
      const layerNodes = Array.isArray(bp.layers) ? bp.layers : [];
      if (layerNodes.some((layer) => !isElementNode(layer))) throw new Error('A scene references an undefined layer.');
      const cameraNode = isElementNode(bp.camera) ? bp.camera : null;
      const camera = cameraNode ? { ...settings.camera, ...cameraNode.props } : settings.camera;
      const layers = layerNodes.filter(isElementNode).map((layer, index) => mapPreservingLayer(layer, bIdx, index, layerNodes.filter(isElementNode), existing?.layers[index])).filter((layer): layer is StageLayer => Boolean(layer));
      return beatNodeSchema.parse({ ...settings, camera, layers, ...(clipRef ? { voiceoverAudioDataUrl: existing?.voiceoverAudioDataUrl } : {}) });
    }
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
    // Phase 2a cross-beat controls pass through from the model statement when present.
    const transitionDurationSec = typeof bp.transitionDurationSec === 'number' ? bp.transitionDurationSec : priorBeat?.transitionDurationSec;
    const transitionOverlapSec = typeof bp.transitionOverlapSec === 'number' ? bp.transitionOverlapSec : priorBeat?.transitionOverlapSec ?? 0;
    const transitionEasing = (layerEasingSchema.options as readonly string[]).includes(bp.transitionEasing as string)
      ? (bp.transitionEasing as (typeof layerEasingSchema.options)[number])
      : priorBeat?.transitionEasing;
    const transitionBezier: [number, number, number, number] | undefined =
      Array.isArray(bp.transitionBezier) && bp.transitionBezier.length === 4 && bp.transitionBezier.every((n) => typeof n === 'number')
        ? (bp.transitionBezier as [number, number, number, number])
        : priorBeat?.transitionBezier;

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
      .map((lEl, lIdx) => mapPreservingLayer(lEl, bIdx, lIdx, rawLayerEls, priorBeat?.layers[lIdx]))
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

    const withLayerStart = (layer: StageLayer, startSec: number): StageLayer =>
      ({ ...layer, inSec: startSec, delaySec: startSec });
    const layers: StageLayer[] =
      bp.staggerMode === 'simultaneous'
        ? mappedLayers.map((layer) => withLayerStart(layer, 0))
        : bp.staggerMode === 'sequentialHold'
        ? mappedLayers.map((layer, idx) => withLayerStart(layer, Number((idx * 0.55).toFixed(2))))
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
      isHero: role === 'hook',
      morphId: typeof bp.morphId === 'string' && bp.morphId.trim() ? bp.morphId : priorBeat?.morphId,
      transitionOut,
      transitionDurationSec,
      transitionOverlapSec,
      transitionEasing,
      transitionBezier,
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
        focalLengthMm: typeof cp.focalLengthMm === 'number' ? cp.focalLengthMm : priorBeat?.camera.focalLengthMm ?? 35,
        move: pickEnum(cameraMoveSchema.options, cp.move, priorBeat?.camera.move ?? 'static'),
        moveAmount: typeof cp.moveAmount === 'number' ? cp.moveAmount : priorBeat?.camera.moveAmount ?? 0.5,
        moveEasing: priorBeat?.camera.moveEasing ?? 'easeInOut',
        focusDistance: typeof cp.focusDistance === 'number' ? cp.focusDistance : priorBeat?.camera.focusDistance ?? 0.5,
        aperture: typeof cp.aperture === 'number' ? cp.aperture : priorBeat?.camera.aperture ?? 8,
        cursorFollowZoom:
          cp.cursorFollowZoom === true
            ? { enabled: true, amount: 0.18, focusRadiusPct: 14 }
            : priorBeat?.camera.cursorFollowZoom,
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

  let candidateDoc = motionDocSchema.parse({
    ...opts.baseDoc,
    title:
      typeof rootProps.title === 'string' && rootProps.title.trim()
        ? rootProps.title.trim().slice(0, 90)
        : opts.baseDoc.title,
    renderMode,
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
      const operation = vectorCommandSchema.parse({ operation: edit.props.operation, layerIds: edit.props.layerIds, options: typeof edit.props.options === 'string' ? parseStudioEditOptions(edit.props.options).options : {} });
      candidateDoc = applyVectorCommand(candidateDoc, operation);
    }
  }
  candidateDoc = synchronizeVectorSymbols(candidateDoc, opts.baseDoc);

  // Phase D: SafeZoneFit retired. Legacy SafeZoneFit(...) invocations in model
  // output are parsed and deliberately ignored (no shrink/clamp ever applied).

  if (!opts.streaming) {
    assertDocumentLocks(opts.baseDoc, candidateDoc);
    validateNewAuthoring(candidateDoc, opts.baseDoc);
  }
  const healed = { doc: candidateDoc, qa: lintMotionDoc(candidateDoc), autoHealed: [] as string[], rejectedOps: [] as string[] };

  // Plan-first scope for the MotionVideo dialect: only the current plan
  // beat's content crosses into the document (positionally). Beats the model
  // built ahead stay unapplied and are disclosed via telemetry; project-level
  // setup (title, background, audio) still comes from the compiled film.
  let finalDoc = healed.doc;
  let scopedQa = healed.qa;
  let filteredAheadOps: string[] | undefined;
  if (opts.beatScope) {
    const k = opts.beatScope.beatIndex;
    const compiledBeats = healed.doc.beats;
    const scopedBeats = opts.baseDoc.beats.map((baseBeat, i) => (i === k && compiledBeats[k] ? { ...compiledBeats[k], id: baseBeat.id } : baseBeat));
    if (k >= opts.baseDoc.beats.length && compiledBeats[k]) scopedBeats.push({ ...compiledBeats[k] });
    finalDoc = { ...healed.doc, beats: scopedBeats };
    scopedQa = lintMotionDoc(finalDoc);
    const dropped = Math.max(0, compiledBeats.length - (k + 1));
    filteredAheadOps = dropped ? [`${dropped} beat(s) built ahead of the plan were not applied`] : [];
  }

  return {
    ok: true,
    mergedSource,
    doc: finalDoc,
    qa: scopedQa,
    parseResult,
    telemetry: {
      validStatements: parseResult.meta.statementCount,
      recoveredStatements,
      syntaxWarnings,
      unknownComponents,
      autoHealed: healed.autoHealed,
      rejectedOps: healed.rejectedOps,
      reasoningCharsStripped,
      ...(filteredAheadOps ? { filteredAheadOps } : {}),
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
