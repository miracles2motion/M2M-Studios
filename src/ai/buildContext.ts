import type { ImplementationPlan, ImplementationPlanBeat, MotionDoc, StageLayer } from '../types/motionDoc';
import type { TasteSkillSpec } from '../marketplace/tasteSkillTypes';
import { buildSkillPromptPack, getSkillById } from '../marketplace/tasteSkillsRegistry';
import { buildCacheBlocks, type PromptCacheBlock } from './cachePolicy';
import { getInstalledPack } from '../packs/packStore';
import { estimateTokens, exportPackMarkdown } from '../packs/packMarkdownIO';
import { canonicalLayer } from './studioEdits';
import { effectiveDimensionProfile, effectiveThreeDMode } from './subject3d';

export type DirectorContextTier = 'compact' | 'standard' | 'cinema';
export function contextTier(model: { contextLength?: number | null; supportsReasoning?: boolean | null } | undefined, highLatency = false): DirectorContextTier {
  const window = model?.contextLength ?? 0;
  if (highLatency || !window || window <= 64_000) return 'compact';
  return window >= 128_000 && model?.supportsReasoning === true ? 'cinema' : 'standard';
}

const CORE = `# M2M Director — SceneTree beat production (v0.13)
Create original, editable motion artwork as compact SceneTree beats. The owner approves the plan; Build executes only its requested beats (Batch/Quota-Saver mode builds 2-3 plan beats per request (5 with the turbo option)). Never rebuild completed beats or invent facts/numbers. No M2 logo unless asked. Every beat is one coherent composition: clear hierarchy, grouped artwork, nothing overlapping reading areas (ordinary content x 8-92, y 8-92; art z 0-40, text above art). Plan durations are pre-voice estimates; synthesized speech sets unlocked beat timing when auto-sync is on; explicit locks, constraints and manual timing win. Project orientation is locked at handover. Skill visual thesis, polarity, grid, motion and palette take precedence. Explicit layer easing wins; then document motionSignature.easing, then Skill. Easing enum: auto|expoOut|expoInOut|quintOut|quintInOut|linear|easeIn|easeOut|easeInOut|springGentle|springBouncy|overshootSnap|elasticBounce|step|stepEnd. Use inSec for progressive reading-order stagger; explicit layer timing and locked layers win. Use magicMoveMorph only when an exact unique morphId exists on a matching object in both adjacent beats; never invent continuity.

RETURN one native JSON object only (no prose, no fences, no OpenUI): a batch response is {"beats":[{...},{...}]} with one native beat object per requested plan beat; a single-beat response is {"beat":{...}}. Beat object: {"id":"<exact-target>","role":"hook|premise|mechanism|rule|consequence|cta","durationSec":5.5,"voiceoverLine":"spoken words only","sceneTree":{...}}. projectPatch is optional on beat 1 only. Existing target IDs must match exactly; never add/delete/reorder beats; each batch entry carries the exact plan beat id.

SCENETREE is the default authoring path (compact semantic tree, zero stage math): root {"node":"StageRoot","flow":"autoSplitToStack|column|row|heroBackdrop|centeredStatement","gap":"none|tight|normal|relaxed|airy","children":[...]}. Flow boxes: Column/Row/Stack {"node":"Column","gap","padding","align":"left|center|right","justify":"start|center|end|between","children":[]} and Grid {"node":"Grid","columns":1-6,...}. Leaves: Text {"node":"Text","text","typeScale":"display|headline|title|subtitle|body|mono|caption","align","maxLines","color":"#RRGGBB","boxStyle":{"fill","borderColor","radiusPx","hugContent"},"entrance","inSec","morphId"}; Metric {"node":"Metric","value","label","typeScale"}; Widget {"node":"Widget","widgetKind","widgetTitle","widgetData"}; SkillComponent {"node":"SkillComponent","componentRef":"<exact Skill id from the catalog>","slots":{...}}; HeroCanvas {"node":"HeroCanvas","aspectRatio":1.78,"minHeightPct":40,"artLayers":[...]} — each artLayer {"id","kind":"vector|shape|model3d|media|logo","x","y","width","height","z",...vector fields} is authored TOP-LEFT (x, y, width, height) in the board view 0..viewW x 0..viewH (viewW/viewH = 1000 x round(1000/aspectRatio); all-coords 0..100 read as 0..1000); the compiler projects it into the hero slot, aspect-preserving. Valid model3d artLayers: {"kind":"model3d","assembly3d":"Primitive3D","primitiveShape":"torus"}, {"kind":"model3d","assembly3d":"VoxelSwarm3D","particleCount":120,"swarmFormation":"grid"}, {"kind":"model3d","assembly3d":"ParametricScript3D","parametricScript3d":"box(2,1,1) | mat(\"steel\")"}. NEVER invent wrappers — no thingInstance, thingInstance.shape, parts[]/meshes[] on a leaf, no invented catalog ids and no GLB bytes. The Semantic Layout Compiler runs the Optical Typography Fitter (exact fontSizeMu), Camera-Safe Framing Lock and Lossless Sanitizer — author intent in the tree, never hand-typed stage x/y math or font sizes. Keep each sceneTree self-contained (max 48 children per box, ids <= 80 chars).

LAYERS FALLBACK is opt-in only, for custom non-tree art the tree cannot express: {"layers":[...]} with kind text|metric|widget|vector|shape|logo|model3d|media. Text: text, fontSizeMu 1.4-18, align left|center|right, customColor #RRGGBB, colorTone primary|secondary|accent|custom, boxStyle {fill,borderColor,borderWidthPx,radiusPx,paddingXMu,paddingYMu}. heightScale is 0.1-3, never percent. Component stamps: {id?,componentRef:"<exact id>",x,y,scale,colorMode,slots}. Existing layers upsert by exact ID; beat.deleteLayerIds:["id"] or beat.replaceLayers:true for replacements; z: art 0-40, text above art; x/y/width are stage percents. Never inject sample geometry, filler, generic fallbacks or production notes. VoiceoverLine is spoken words only; never copy production notes, stage instructions or music-only cues.`;

/** Concise, valid `model3d` shapes — fed back verbatim on a scoped 3D retry. */
export const MODEL3D_SCHEMA_SNIPPET = 'Valid model3d: {"id":"hero","kind":"model3d","assembly3d":"Primitive3D","primitiveShape":"torus","primitiveColor":"#RRGGBB","widthPct":34,"x":66,"y":50} or {"id":"swarm","kind":"model3d","assembly3d":"VoxelSwarm3D","particleCount":120,"swarmFormation":"grid"} or {"id":"hero","kind":"model3d","assembly3d":"ParametricScript3D","parametricScript3d":"box(2,1,1) | mat(\\"steel\\")","pbr":{"preset":"steel"}}. Never invent thingInstance.shape, parts[]/meshes[] on a leaf, catalog ids or GLB bytes.';

const MODULES: Record<string, string> = {
  components: 'COMPONENTS & PLATES: stamp {id?,componentRef:"<exact Skill id>",x:50,y:50,scale:1,colorMode:"auto"|"light"|"dark",slots:{"<exact slot>":"..."},overrides:{"<authored layer id>":{...}}}. Auto inherits beat polarity. plateRef:"<exact Skill plate id>" and slotBindings:{"<plate slot>":{"componentRef":"...","slots":{...}}} scaffold coordinates and camera. Slot binding may instead be a plain value, or {text:"..."}. Use a component or plate only when explicitly useful; if the target plan names componentRefs, stamp each exact ID. Never stamp sample geometry or fallback Title text into an unexplained beat. An explicit position overrides the plate position. Keep existing IDs; component stamps expand into grouped editable native layers.',
  three: '3D is subject-led: 2d forbids it; 2d+3d unlocks it but 0% is valid; 3d expects topic-matched heroes. 3D Mode auto = subject-led, 2d-only = no model3d, 3d-featured = prefer relevant 3D without inventing props. Only concrete topic-relevant objects; never abstract samples. Keep 3D away from typography and cards; above2d is allowed only if it does not overlap reading. For 2d+3d, 0% 3D is fully valid; never stamp sample geometry into a 2D beat. {id,kind:"model3d",assembly3d:"Primitive3D",primitiveShape:"roundedCube"|"sphere"|"cylinder"|"coin"|"torus"|"torusKnot"|"capsule"|"plane"|"phone",primitiveColor:"#RRGGBB",widthPct:32,x:70,y:48,renderPlane:"above2d",envPreset:"studioSoftbox",envBounceColor:"#RRGGBB",pbr:{roughness:0.3}}. VoxelSwarm3D uses particleSize (0.004–0.15), particleCount (1–300 standard), swarmFormation sphere|grid|vortex|wave|spiral, vectorSeed; Group3D uses parts3d:[{id,kind:"Primitive3D",primitiveShape:"torus",primitiveColor:"#RRGGBB",position:[0,0,0]}]. Sheet3D,Lathe3D,Tube3D are allowed with their required geometry. Do not invent GLB bytes, 3D catalog assemblies or meshes. Use renderPlane above2d for 3D over 2D chrome. Preserve material/pbr fields. WORLD METERS (v0.15.0 \u00a7B, additive): beat {coordinateSpace:\"worldMeters\",worldFloorY:0} + model3d layer {worldPosition:[x,y,z]m,worldScaleMeters,groundSnap:\"off|floorPlane|surfaceRaycast\",groundOffsetM,collider:\"none|solid|floor\",colliderPaddingM,actorCollision:{mode:\"warn|stop|slide\",radiusM?,heightM?,stepHeightM?},splinePath3dOrient:{mode:\"tangentY|tangentFull\",yawOffsetDeg?,bankGain?,smoothingSec?},walkDriver3d:{enabled,strideLengthM?,legSwingDeg?,armSwingDeg?,pelvisBobM?,settleIdleSec?,joints:{legL,legR,armL?,armR?,head?,accessoryBounce?}}} \u2014 Group3D parts carry collider/colliderPaddingM the same way. Pack group3d assets auto-wire worldScaleMeters + walkJoints (strideLengthM, leg/arm/head/accessory joints) on hydration; environment setGroup3dParts marked collider:\"floor\" ground a surfaceRaycast actor. Actor penetrations pre-flight into diagnostics.actorCollisions[]. HERO GEOMETRY: for complex 3D hero objects prefer ONE compact ParametricScript3D script (15-40 lines) instead of stacking dozens of raw Primitive3D JSON blocks: {id,kind:"model3d",assembly3d:"ParametricScript3D",parametricScript3d:"<script>",pbr:{preset:"steel",pattern:"checker"}} - exact live grammar (spec 3.2b): constructors box/sphere/torus/gear/thread/revolve/extrude2d/loft/sweep/deform take positional geometry args only (NO id argument; aliases cube/uvsphere/helix/lathe/prism); part ops move/rot/scale/bevel/shell/smooth/mat pipe as part | op(args); booleans add/cut/intersect, join(a,b,...), mirror("x"|"y"|"z"), group(path,[members],pivot=(x,y,z)), inst(source,at=[points],name="n"); _name = private (never exported as a GLB node) - there is NO var/let; def f(a, b=0) = expr defines a function; # comments. Materials pipe as mat("steel", roughness=0.3) - never a .pbr(...) method, and the JSON key is pbr (never pbrOverrides). Named parts become GLB nodes for glbNodeOverrides. Read geometry pre-flight warnings (near_miss/missed_cut/open_at) and fix them BEFORE requesting a Vision Critic pass. NEVER invent wrappers around an assembly: no thingInstance, thingInstance.shape, parts[]/meshes[] on a Primitive3D/VoxelSwarm3D/ParametricScript3D leaf, no invented catalog ids and no GLB bytes. V0.17 PURE THREE.JS + VECTOR CINEMA (spec §15; additive): doc.stageEntities+beat.inheritStage+beat.stageDeltas shared-compiler persistent stage (Stage=Export); shading cascade per-field part>layer>beat>Skill>default (shadingMode pbr|celQuantized|matteClay|technicalFlat, celConfig, edgeStyle — hard-surface/cutaway: creaseAndHull; OKLab materialKeyframes); cutaway3d plane/boxCarve pure in beat progress; pinTo3d live-matrix callouts (socket:<id> targets OK) + worldPlane3d in-scene vector/rig2d; actionClips/actionSequence — moveTo (yaw DELTA over authored facing; arcHeightM ABOVE groundSnap sole), playClip blends, lookAt clamped, attachTo/detach riding live poses — plus walkDriver3d gaits biped|quadruped|avianHop|wheelTrack (omitted=biped, stride-locked); beat.worldLightClock (sky ramp REQUIRES background.envPreset physicalSky; inheritStage inherits the clock); seeded closed-form fxEmitters3d/surfaceDecals3d (never Math.random); spatialAnchor topological (cycles diagnosed). Pack v1.2 auto-wires gaitProfile/actionClips/attachSockets/cutawayTargets + assetOverrides actions/materialOverrides/cutaway/edgeStyleOverride on hydration (Lean IDs-only <1800 tok). MCP 23: inspectStageTopology/resolveSpatialAnchors.',
  widgets: 'WIDGETS & METRICS: {id,kind:"metric",metricValue:"42",metricLabel:"Requests",countUp:true,rollStyle:"slotBlur",x:50,y:45,widthPct:42,fontSizeMu:8}. Widget {id,kind:"widget",widgetKind:"BarGrowth"|"SparklineTrend"|"DonutRingChart"|"CodeDiffWindow"|"BrowserFrame"|"NotificationToast"|"ComposerPromptCard",widgetTitle:"...",widgetData:{primaryText:"...",items:[...],values:[...]} ,x:65,y:52,widthPct:38}. BarGrowth values are numbers, labels optional. BrowserFrame/CodeDiffWindow use widgetTitle plus widgetData.primaryText (URL) and items (code lines). A real widget or metric must carry useful content; never invent statistics. Numbers from the brief are allowed; otherwise label the demonstration as an example.',
  ui: 'INTERACTIVE UI: mod_ui_layout canonical example: {id:"frame",kind:"vector",vectorPrimitive:"roundedRectangle",x:50,y:50,widthPct:70,autoLayout:{mode:"row",gapPct:3,paddingPct:0,padding:{left:5,right:5,top:8,bottom:8},align:"stretch",justify:"between"}}; child {id:"panel",kind:"vector",vectorPrimitive:"roundedRectangle",parentLayerId:"frame",layoutParentId:"frame",containerCoordinates:"local",x:35,y:50,widthPct:42,layoutWeight:1,margin:{left:2,right:2}}; nested text {id:"label",kind:"text",parentLayerId:"panel",containerCoordinates:"local",x:50,y:50,widthPct:80,text:"Ready"}. Use 8–92% safe margins; keep short pills on one line.  text boxStyle {fill,borderColor,borderWidthPx,radiusPx,paddingXMu,paddingYMu,hugContent}; autoLayout {mode:"row"|"column"|"stack"|"grid",gapPct,paddingPct,padding:{left,right,top,bottom,unit:"pct"|"mu"},align:"start"|"center"|"end"|"stretch",justify,columns,fillWidth,widthMode,heightMode}; child layoutWeight 0.1–12, alignSelf auto|start|center|end|stretch, margin {left,right,top,bottom,unit:"pct"|"mu"}; cursorChoreography [{tSec,xPct,yPct,click,label,keys,zoom}]; camera.camera2dPath [{t,x,y,zoom}]; typewriterCursor for typed code. Keep labels inside controls and artwork away from reading areas. Short pills stay on one line; never split a word with a slash. Text layers carry states/autoLayout only when required.',
  vector: 'VECTORS: mod_vector_craft copy-pasteable examples: {id:"craft-orbit",kind:"vector",vectorPrimitive:"path",vectorPathData:"M 20 90 C 20 10 280 10 280 90",vectorViewBox:"0 0 320 180",vectorFill:{kind:"none"},vectorStroke:{kind:"linearGradient",color:"#7BC5D8",secondaryColor:"#F4F1EA",angleDeg:24,colorSpace:"oklab",stops:[{offset:0,color:"#7BC5D8"},{offset:1,color:"#F4F1EA"}]},vectorStrokeWidth:3,vectorTrimStart:0,vectorTrimEnd:1,motionKeyframes:[{id:"trim-a",channel:"vectorTrimStart",timeSec:0,value:0,easing:"easeInOut"},{id:"trim-b",channel:"vectorTrimStart",timeSec:1.4,value:0.7,easing:"easeInOut"},{id:"trim-c",channel:"vectorTrimEnd",timeSec:0,value:0.3,easing:"easeInOut"},{id:"trim-d",channel:"vectorTrimEnd",timeSec:1.4,value:1,easing:"easeInOut"}]}; {id:"craft-ribbon",kind:"vector",vectorPrimitive:"path",vectorPathData:"M 20 100 C 80 10 180 10 260 80",vectorViewBox:"0 0 320 180",vectorFill:{kind:"solid",color:"#7BC5D8"},vectorModifiers:[{id:"blend",kind:"liveBlend",targetPathData:"M 20 100 C 80 160 180 160 260 80",targetFill:"#F4F1EA",steps:12},{id:"ticks",kind:"copyToPoints",stamp:"tick",copyMode:"curve",count:12,spacing:1,jitter:0,seed:7}]}.  vectorPrimitive:"path"|"roundedRectangle"|"rectangle"|"ellipse"; vectorPathData,vectorViewBox:"0 0 320 180",heightScale:1. vectorFill/vectorStroke objects {kind:"solid"|"linearGradient"|"none",color:"#RRGGBB",secondaryColor,angleDeg,colorSpace:"oklab"}; vectorStrokeWidth (number); vectorCornerRadius 0–35 (not mediaCornerRadius); vectorTrimEnd 0–1. vectorMacro exactRoundedCard {w,h,radius}, radialTicks {count,majorEvery,innerR,outerR,viewBoxSize?}, nodeConnectorArc {fromX,fromY,toX,toY,curveHeight}. Place parameters in vectorMacroParams; radialTicks fits radii proportionally and keeps minor ticks visible. vectorModifiers supports liveBoolean, mirror, roundCorners, offsetPath, sketchBoil, liveBlend (targetPathData, targetFill, steps; OKLab fill ramp), copyToPoints (stamp tick|arrow|dot|diamond, copyMode curve|grid, count, spacing, jitter, seed), envelopeWarp. Arbitrary repeaters: vectorRepeaterCopies 1–128, vectorRepeaterRotation, vectorRepeaterScale, vectorRepeaterOpacityEnd; arbitrary native SVG: {id,kind:"svg",svg:"<svg viewBox=\"0 0 320 180\"><g transform=\"translate(10 5)\"><path d=\"M 0 0 L 100 50\" fill=\"none\" stroke=\"#FFFFFF\"/></g></svg>",x,y,widthPct,groupId,entrance,motionKeyframes}. Compiler returns editable grouped paths; allowed path/rect/circle/ellipse/line/polyline/polygon and g transforms; no text, scripts, external assets or effects. For authored kinetic recipes: traveling trim pulse uses vectorTrimStart/End keyframes and an easing; liveBlend uses targetPathData + targetFill; copyToPoints uses stamps; opposing/stepped rotation uses keyframes with hold; SVG draw-on uses vectorTrimAnimated and keyframes; a physical transfer uses pathMotion, with a persistent layer ID. Prefer built-in macros when exact geometry is supported.',
  inkShort: 'INK-STORY-SHORTS (optional, additive, v0.14.16; Layer 2 v0.14.19–21): doc.inkShortProfile {palette:"GOLDEN_SUN"|"BLUE_MOON"|"DARK_RIFT"|"CUSTOM", skyHex?, shadowHex?, accentHex?, outlineInkHex "#0B0B0B", outlineThickness 0.001..0.05 (0.006), preserveFlatColor true, rimColorHex?, rimStrength 0..2 (0.35), rimPower 0.5..8 (3.8), edgeLow 0..1 (0.68), edgeHigh 0..1 (0.84), darkScale 0.1..1 (0.68), toonSteps 2..5 (3), atmosphere {rain|motes|lightShafts|portalDisc|puddles: {enabled, count?, seed}}, captionStyle {fontFamily "Poppins", fontWeight 700, fontSizePx 24..160 (80), fillHex "#DCA906", strokeHex "#0B0B0B", strokePx 0..20 (6), yPct 0.5..0.95 (0.80), maxWordsPerChunk 1..6 (4)}, targetLufs -24..-10 (-16)}. CHARACTER MODES on a kind:"rig_anchor" layer — default to char3dRig for standalone projects (pure JSON, zero external URLs): char3dRig {seed 0..2^31-1 (42), proportions {height 0.6..3.5 (1.88), heads 2.5..9.5 (7.5), shoulderWidth, chestDepth, waistWidth, hipWidth, torsoLen, legLen, armLen, headSize}, hair {style:"spikyAnime"|"brimmedCap"|"bob"|"shortCrop"|"bald", colorHex, spikes 4..36}, outfit {style:"trenchCoat"|"apronShirt"|"jacket"|"tunic", coatColorHex?, shirtColorHex, apronColorHex?, pantsColorHex, bootColorHex, trimColorHex?, highCollar, coatTails}, accessories [{kind:"belt"|"scarf"|"badge"|"satchel"|"sheath"|"glasses"|"hat", attachBone, colorHex, scale, offset}]?, locomotion {startPos,endPos,speedMps 0..10,walkUntilSec?,facing,strideLengthRatio,pelvisBobAmp,headLagRad,coatBillowGain,idleBreathHz}?} — a parametric 360° 3D character (back hair shell never covers the +X face) posed by closed-form distance-locked walk math, deterministic at any t. cutoutRig {manifestUrl?, height 0.2..10 (1.75), facing [x,y,z] ([1,0,0]), walkRange {startPos,endPos,speedMps 0..10 (0.75)}?, overheadSwapDeg 30..85 (52), tiltStartDeg 10..70 (28), shadowColorHex "#263A7A", rimTintHex "#F5D0B5", svgRasterSizePx 128..1024 (512), views {front|threeQuarter|profile -> {torso,head,eyesOpen,eyesBlink,mouthRest,mouthClosed,mouthOpen,mouthWide,mouthRound,armLeft,armRight,legLeft,legRight,overheadCard}}, proceduralFallback true} renders a camera-facing billboard (needs hosted SVGs or proceduralFallback:true — prefer char3dRig when authoring standalone importable JSON). A kind:"model3d" CustomGlb layer may carry gltfHeroRig {facingOffsetRad, boneMap {canonicalBone: "glTF node name"}, overrideMaterialWithToon true, attachFace3d, faceAnchorOffset?, locomotion?} to drive its armature with the same walk math. faceRig {style:"animeSharp"|"ligneClaire", defaultExpression:"neutral"|"smirk"|"focused"|"glow", skinColor?, eyeColor?, browColor?, blush?, freckles?, hatching?, eyePartId "eyesPart", mouthPartId "mouthPart", blinkIntervalSec 1..10 (2.6), audioLipSync true, visemeMode "amplitude"|"wordTimed", wordTimings [{word,start,end}] <=2000, mouthCues [{start,end,shape:"rest"|"closed"|"open"|"wide"|"round",expression?,blink?,lookX?,lookY?}] <=4000, blinkSeed 0..999999}. beat.camera.movePreset = ORBIT|WHIP|PUSH_INTO|LOW_HERO_SYMMETRIC|POINT_PULLBACK_WHIP|SMEAR_WHIP_REVEAL|TOPDOWN_SPIN_ROLL|TOPDOWN_GRAPHIC|CORRIDOR_PUSH_INTO|CRANE_OVER_FOLLOW|FACE_PUSH_TO_EXTREME — it compiles into the standard camera.splineStops list and camera.splineStops (>=2) ALWAYS wins when both are present; precedence splineStops > movePreset > move. Every key is optional; never invent manifest/asset URLs. Native captions (v0.14.18): buildInkCaptionLayers(wordTimings, {profile}) turns faceRig.wordTimings into ordinary editable text layers (kind "text", textRole "caption" — captionStyle is metadata/defaults only, native captions REQUIRE these text layers) chunked to captionStyle.maxWordsPerChunk words, styled by the profile (fillHex fill; ink glyph outline via the additive layer fields textStrokeHex/textStrokePx authored at the 1080 master and scaled by mu identically in Stage and export), each chunk timed with inSec/outSec. Examples: docs/examples/ink-short-s01.json (cutoutRig, GOLDEN_SUN, 5 beats) and docs/examples/ink-short-sh02.json (char3dRig + DARK_RIFT + atmosphere + face3d focused→glow, zero URLs). Headless broadcast mastering: npm run render -- project.json --lufs -16 (MP4 only, needs ffmpeg on PATH).',
  audio: 'AUDIO & POLISH: projectPatch.audio {soundPack,musicBed,bpm:97|110|120|128,musicEnabled,voiceoverEnabled,voiceAutoSyncEnabled}; prefer Skill audio defaults and never overwrite intentional silence. Audio-reactive only when a real sound exists. particleBurst only when explicitly asked. Approved plan durationSec is a pre-voice estimate; synthesized speech is authoritative unless auto-sync is off, constraints exist, or the beat is explicitly locked; for unplanned narration use round((wordCount/2.4+0.65)*2)/2, minimum 3; no forced wordStagger, preserve authored entrance and Skill motion signature.',
};

export function buildStaticBuildContext(skill?: TasteSkillSpec): PromptCacheBlock[] {
  return buildCacheBlocks({ engineDsl: CORE, tasteSkill: skill ? buildSkillPromptPack(skill) : undefined });
}

/**
 * Phase 3 (v0.14.26): when a Pack is pinned on the project and installed in
 * the library, inject its Lean AI Director View (<1,800 tokens) so the
 * Co-Director casts assets by `assetRef` + `assetOverrides` only — never
 * duplicating geometry. Pinned-but-missing packs get a one-line note
 * (deterministic Smart Placeholders render until import). Returns '' for
 * pack-free documents (the common case stays byte-identical).
 */
export function packDirectorContextForDoc(doc: MotionDoc): string {
  const deps = doc.packDependencies ?? [];
  if (deps.length === 0) return '';
  const blocks: string[] = [];
  for (const dep of deps) {
    const pack = getInstalledPack(dep.packId);
    if (!pack) {
      blocks.push(`PACK PINNED BUT NOT INSTALLED: ${dep.packName ?? dep.packId} (${dep.packId}${dep.minRevision !== undefined ? ` >= r${dep.minRevision}` : ''}) — its layers render deterministic Smart Placeholders until the .pack.md is imported via Marketplace → + Import Skill / Pack. Reference it by assetRef only; never invent its geometry.`);
      continue;
    }
    const lean = exportPackMarkdown(pack, 'lean');
    blocks.push(`ACTIVE PACK — ${pack.name} (${pack.id} r${pack.revision}, ~${estimateTokens(lean)} tokens). Stamp its assets ONLY as {"assetRef":"<packId>/<kind>/<assetId>","assetOverrides":{...}} using the catalog below; never paste parts3d/layers geometry into a film:\n${lean}`);
  }
  return blocks.join('\n\n');
}

function compactLayer(layer: StageLayer): Record<string, unknown> {
  return { id: layer.id, kind: layer.kind, ...(layer.morphId ? { morphId: layer.morphId } : {}), x: layer.x, y: layer.y, widthPct: layer.widthPct, ...(layer.customColor ? { customColor: layer.customColor } : {}), ...(layer.colorTone ? { colorTone: layer.colorTone } : {}), ...(layer.componentRef ? { componentRef: layer.componentRef } : {}) };
}

export function buildCompactContinuity(doc: MotionDoc, plan: ImplementationPlan, beat: ImplementationPlanBeat): string {
  const idx = plan.beats.findIndex((item) => item.n === beat.n);
  const previous = idx > 0 ? doc.beats.find((item) => item.id === plan.beats[idx - 1].beatId) ?? doc.beats[idx - 1] : undefined;
  const locks = { aspectRatio: doc.format.aspectRatio, fps: doc.format.fps, renderMode: doc.renderMode, tasteSkillId: doc.tasteSkillId, motionSignature: doc.motionSignature, background: doc.background.customBgColor, dimensionProfile: effectiveDimensionProfile(doc, doc.tasteSkillId ? getSkillById(doc.tasteSkillId) : undefined), threeDMode: effectiveThreeDMode(doc, plan) };
  const summary = plan.beats.slice(0, idx).map((item) => {
    const built = doc.beats.find((entry) => entry.id === item.beatId) ?? doc.beats[item.n - 1];
    return `Beat ${item.n} [${item.role}|${item.colorMode ?? 'auto'}|${item.plateId ?? 'none'}]: ${built?.layers.length ?? 0} layers, morphIds=${built?.layers.flatMap((layer) => layer.morphId ? [layer.morphId] : []).join(',') || 'none'}, hero=${item.heroMedium ?? 'unspecified'}`;
  });
  return [
    `DOCUMENT LOCKS ${JSON.stringify(locks)}`,
    `TARGET PLAN ROW ${JSON.stringify(beat)}`,
    summary.length ? `COMMITTED ${summary.join('; ')}` : '',
    previous ? `PREVIOUS ANCHORS ${JSON.stringify(previous.layers.filter((layer) => layer.morphId).map(compactLayer))}` : '',
  ].filter(Boolean).join('\n');
}

export function compactBeatForRevision(doc: MotionDoc, beatId: string): string {
  const beat = doc.beats.find((item) => item.id === beatId);
  if (!beat) return '{}';
  const { layers, voiceoverAudioDataUrl: _voice, ...fields } = beat;
  const stripBinary = (value: unknown): unknown => typeof value === 'string' && /^data:|^blob:/i.test(value) ? undefined : Array.isArray(value) ? value.map(stripBinary) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).flatMap(([key, item]) => { const safe = stripBinary(item); return safe === undefined ? [] : [[key, safe]]; })) : value;
  return JSON.stringify(stripBinary({ ...fields, layers: layers.map(canonicalLayer) })).slice(0, 8500);
}

/**
 * v0.14.21 catch-22 fix (§6.1): the inkShort block must be reachable from a
 * BLANK canvas too — previously it only injected once `doc.inkShortProfile`
 * already existed, so the Co-Director could never be prompted to create the
 * first ink/3D-character short. Prompt/plan intent signals count as well.
 */
const INK_SHORT_INTENT = /\b(ink[- ]?short|story[- ]?short|char3d|ligne[- ]?claire|cut-?out\s+(rig|character|billboard|animation)|stylized\s+(3d\s+)?character|anime\s+(character|hero|short|style)|hooded\s+(hunter|traveler|traveller|figure|hero)|trench\s*coat\s+(character|hero|figure))\b/i;

export function signalsInkShortIntent(text: string): boolean {
  return INK_SHORT_INTENT.test(text);
}

function inkShortIntentFromParts(parts: Array<string | undefined>): boolean {
  return signalsInkShortIntent(parts.filter(Boolean).join(' '));
}

export function buildBeatUserContext(opts: { doc: MotionDoc; plan: ImplementationPlan; beat: ImplementationPlanBeat; tier: DirectorContextTier; targetId?: string; queueNotes?: string; inspection?: string; revision?: boolean }): string {
  const { doc, plan, beat, tier } = opts;
  const selected: string[] = [];
  if (doc.tasteSkillId) selected.push('components');
  // Ink-Story-Shorts (v0.14.16): profile present OR the brief signals
  // stylized-character / anime / ink-short intent (v0.14.21 catch-22 fix).
  if (doc.inkShortProfile || inkShortIntentFromParts([opts.queueNotes, opts.inspection, beat.title, beat.idea, beat.headline, beat.visualDirection, beat.motionNotes, beat.voiceoverLine])) selected.push('inkShort');
  if (beat.heroMedium?.startsWith('3d-')) selected.push('three');
  else if (beat.heroMedium === 'widget' || beat.heroMedium === 'metric') selected.push('widgets');
  else if (beat.heroMedium === 'interactive-ui') selected.push('ui');
  else if (beat.heroMedium === 'vector-schematic') selected.push('vector');
  if (selected.length < 2 && beat.n === 1) selected.push('audio');
  if (selected.length < 2 && beat.heroMedium !== 'vector-schematic' && (beat.plateId?.includes('blueprint') || beat.heroMedium === '3d-group')) selected.push('vector');
  if (selected.length === 0) selected.push('vector');
  if (selected.length < 2 && beat.heroMedium !== 'vector-schematic' && beat.heroMedium !== '3d-primitive' && beat.heroMedium !== '3d-swarm' && beat.heroMedium !== '3d-group') selected.push('vector');
  if (tier === 'compact' && selected.length > 2) selected.length = 2;
  const compact = tier === 'compact' ? 'COMPACT TIER: 6–10 layers maximum; use plates/components/macros, no custom assemblies unless the plan explicitly requires 3D.' : 'STANDARD/CINEMA TIER: custom procedural geometry and camera choreography are allowed when the plan calls for them.';
  const revisionContext = opts.revision && opts.targetId ? `CURRENT COMMITTED BEAT ${compactBeatForRevision(doc, opts.targetId)}` : '';
  return [
    buildCompactContinuity(doc, plan, beat),
    revisionContext,
    packDirectorContextForDoc(doc),
    `Build ONLY plan beat ${beat.n}: target ID=${opts.targetId ?? doc.beats[beat.n - 1]?.id ?? `beat-${beat.n}`} (existing IDs must be preserved). ${compact}`,
    ...selected.map((key) => MODULES[key]),
    opts.queueNotes ?? '', opts.inspection ?? '',
  ].filter(Boolean).join('\n\n');
}

/**
 * Batched build user context (proposal 0.5.2 — Batch / Quota-Saver mode):
 * ONE request carries 3–5 plan beats. Document locks + committed continuity +
 * an explicit target row per beat + the union of selected modules (capped so a
 * 5-beat batch stays comfortably inside a mid-size context window). The system
 * prompt (CORE) stays byte-identical across batches for prefix caching.
 */
export function buildBatchUserContext(opts: { doc: MotionDoc; plan: ImplementationPlan; beats: ImplementationPlanBeat[]; tier: DirectorContextTier; queueNotes?: string }): string {
  const { doc, plan, beats, tier } = opts;
  const keys = new Set<string>();
  // v0.14.21 catch-22 parity: batch contexts honour the same inkShort gate.
  if (doc.inkShortProfile || inkShortIntentFromParts([opts.queueNotes, ...beats.flatMap((b) => [b.title, b.idea, b.headline, b.visualDirection, b.motionNotes, b.voiceoverLine])])) keys.add('inkShort');
  for (const row of beats) {
    if (doc.tasteSkillId) keys.add('components');
    if (row.heroMedium?.startsWith('3d-')) keys.add('three');
    else if (row.heroMedium === 'widget' || row.heroMedium === 'metric') keys.add('widgets');
    else if (row.heroMedium === 'interactive-ui') keys.add('ui');
    else if (row.heroMedium === 'vector-schematic') keys.add('vector');
    else keys.add('vector');
    if (row.n === 1) keys.add('audio');
    if (row.plateId?.includes('blueprint') || row.heroMedium === '3d-group') keys.add('vector');
  }
  let selected = [...keys];
  if (tier === 'compact' && selected.length > 2) selected = selected.slice(0, 2);
  else if (selected.length > 3) selected = selected.slice(0, 3);
  const compact = tier === 'compact'
    ? 'COMPACT TIER: 6–10 layers per beat; use plates/components/macros, no custom assemblies unless the plan explicitly requires 3D.'
    : 'STANDARD/CINEMA TIER: custom procedural geometry and camera choreography are allowed when the plan calls for them.';
  const locks = {
    aspectRatio: doc.format.aspectRatio,
    fps: doc.format.fps,
    renderMode: doc.renderMode,
    tasteSkillId: doc.tasteSkillId,
    motionSignature: doc.motionSignature,
    background: doc.background.customBgColor,
    threeDMode: doc.threeDMode,
  };
  const idx = plan.beats.findIndex((item) => item.n === beats[0]?.n);
  const committed = plan.beats.slice(0, Math.max(0, idx)).map((item) => {
    const built = doc.beats.find((entry) => entry.id === item.beatId) ?? doc.beats[item.n - 1];
    return `Beat ${item.n} [${item.role}|${item.colorMode ?? 'auto'}]: ${built?.layers.length ?? 0} layers, morphIds=${built?.layers.flatMap((layer) => layer.morphId ? [layer.morphId] : []).join(',') || 'none'}`;
  });
  const targets = beats.map((row) => `Beat ${row.n} target ID=${row.beatId ?? doc.beats[row.n - 1]?.id ?? `beat-${row.n}`}: ${JSON.stringify(row)}`);
  return [
    `DOCUMENT LOCKS ${JSON.stringify(locks)}`,
    committed.length ? `COMMITTED ${committed.join('; ')}` : '',
    packDirectorContextForDoc(doc),
    `Build these plan beats in ONE batched response ({\"beats\":[…]}), each with its exact target id and a complete sceneTree (or explicit layers fallback): ${beats.map((row) => row.n).join(', ')}. ${compact}`,
    ...targets,
    ...selected.map((key) => MODULES[key]),
    opts.queueNotes ?? '',
  ].filter(Boolean).join('\n\n');
}
