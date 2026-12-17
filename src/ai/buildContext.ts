import type { ImplementationPlan, ImplementationPlanBeat, MotionDoc, StageLayer } from '../types/motionDoc';
import type { TasteSkillSpec } from '../marketplace/tasteSkillTypes';
import { buildSkillPromptPack, getSkillById } from '../marketplace/tasteSkillsRegistry';
import { buildCacheBlocks, type PromptCacheBlock } from './cachePolicy';
import { canonicalLayer } from './studioEdits';
import { effectiveDimensionProfile, effectiveThreeDMode } from './subject3d';

export type DirectorContextTier = 'compact' | 'standard' | 'cinema';
export function contextTier(model: { contextLength?: number | null; supportsReasoning?: boolean | null } | undefined, highLatency = false): DirectorContextTier {
  const window = model?.contextLength ?? 0;
  if (highLatency || !window || window <= 64_000) return 'compact';
  return window >= 128_000 && model?.supportsReasoning === true ? 'cinema' : 'standard';
}

const CORE = `# M2M Director — native beat production
Create original, editable motion artwork. The owner approves the plan; Build executes only its current beat. Never rebuild earlier beats or invent facts/numbers. No M2 logo unless asked. Use a clear hierarchy, grouped artwork, and avoid overlap with reading areas. Plan durations are pre-voice estimates; synthesized speech sets unlocked beat timing when auto-sync is on. Never change a committed beat duration in a revision unless it matches measured speech; explicit locks, constraints and manual timing win. Keep x 8–92 for ordinary content; y 8–92; z: art 0–40, text above art. Nested layout uses parentLayerId plus containerCoordinates:local; autoLayout children use layoutParentId, layoutWeight, alignSelf and margin. Use exact IDs for existing layers; never copy uploaded asset bytes. Preserve locks and intentional sound/silence. Project orientation is locked at handover. Every beat is a single coherent composition, not a pile of primitives. No filler, generic flat-spot fallback, or random transition/entrance roulette. Use magicMoveMorph only when an exact unique morphId exists on a matching object in both adjacent beats; never invent continuity. Skill visual thesis, polarity, grid, motion and palette take precedence.
Return one native JSON object only (no prose, no OpenUI or double-escaped strings): {"projectPatch":{...},"beat":{"id":"<exact-target>","role":"hook","durationSec":5.5,"layout":"split","transitionOut":"blurCrossfade","camera":{"preset":"frontClean","move":"static"},"voiceoverLine":"spoken words only","layers":[{"id":"b1-title","kind":"text","text":"...","x":28,"y":42,"widthPct":38,"fontSizeMu":7,"z":20}]}}. projectPatch is optional and only permitted on beat 1. Existing target IDs must match exactly; never add/delete/reorder beats. Every new layer needs a persistent id and kind; component stamps may omit kind and id (the app assigns them). Existing layers are upserted by ID; for a surgical deletion send beat.deleteLayerIds:["exact-id"], or use beat.replaceLayers:true with a complete layers array to replace target artwork. Use layer.kind text|metric|widget|vector|shape|logo|model3d|media. Text fields: text, fontSizeMu (1.4–18), align left|center|right, customColor #RRGGBB, colorTone primary|secondary|accent|custom; boxStyle {fill,borderColor,borderWidthPx,radiusPx,paddingXMu,paddingYMu}. Set layer.entrance only when requested; Skill default is enforced. camera: preset,move,moveAmount 0–1,dof 0–1; beat camera moves: static,pushIn,pullOut,panLeft,panRight,tiltUp,tiltDown,orbitLeft,orbitRight (orbit only with real 3D). Beat role hook|premise|mechanism|rule|consequence|cta. Layout autoReflow|solo|stack|split|warning|cta (or Skill plateRef). heightScale is a 0.1–3 multiplier, never percent. Do not use full-bleed boxes to simulate a stage: backgroundOverride {enabled:true,customBgColor:"#RRGGBB"} fills edge-to-edge. Use componentRef and plates only when explicitly useful; never inject samples or filler. VoiceoverLine is spoken words only; never copy production notes, stage instructions or “music only”.`;

const MODULES: Record<string, string> = {
  components: 'COMPONENTS & PLATES: stamp {id?,componentRef:"<exact Skill id>",x:50,y:50,scale:1,colorMode:"auto"|"light"|"dark",slots:{"<exact slot>":"..."},overrides:{"<authored layer id>":{...}}}. Auto inherits beat polarity. plateRef:"<exact Skill plate id>" and slotBindings:{"<plate slot>":{"componentRef":"...","slots":{...}}} scaffold coordinates and camera. Slot binding may instead be a plain value, or {text:"..."}. Use a component or plate only when explicitly useful; if the target plan names componentRefs, stamp each exact ID. Never stamp sample geometry or fallback Title text into an unexplained beat. An explicit position overrides the plate position. Keep existing IDs; component stamps expand into grouped editable native layers.',
  three: '3D is subject-led: 2d forbids it; 2d+3d unlocks it but 0% is valid; 3d expects topic-matched heroes. 3D Mode auto = subject-led, 2d-only = no model3d, 3d-featured = prefer relevant 3D without inventing props. Only concrete topic-relevant objects; never abstract samples. Keep 3D away from typography and cards; above2d is allowed only if it does not overlap reading. {id,kind:"model3d",assembly3d:"Primitive3D",primitiveShape:"sphere"|"cube"|"torus"|"icosahedron"|"cylinder"|"cone",primitiveColor:"#RRGGBB",widthPct:32,x:70,y:48,renderPlane:"above2d",envPreset:"studio",envBounceColor:"#RRGGBB",pbr:{roughness:0.3}}. VoxelSwarm3D uses particleSize (0.004–0.15), particleCount (1–300 standard), swarmFormation sphere|grid|vortex|wave|spiral, vectorSeed; Group3D uses parts3d:[{id,kind:"Primitive3D",primitiveShape:"torus",primitiveColor:"#RRGGBB",position:[0,0,0]}]. Sheet3D,Lathe3D,Tube3D are allowed with their required geometry. Do not invent GLB bytes, 3D catalog assemblies or meshes. Use renderPlane above2d for 3D over 2D chrome. Preserve material/pbr fields.',
  widgets: 'WIDGETS & METRICS: {id,kind:"metric",metricValue:"42",metricLabel:"Requests",countUp:true,rollStyle:"slotBlur",x:50,y:45,widthPct:42,fontSizeMu:8}. Widget {id,kind:"widget",widgetKind:"BarGrowth"|"SparklineTrend"|"DonutRingChart"|"CodeDiffWindow"|"BrowserFrame"|"NotificationToast"|"ComposerPromptCard",widgetTitle:"...",widgetData:{primaryText:"...",items:[...],values:[...]} ,x:65,y:52,widthPct:38}. BarGrowth values are numbers, labels optional. BrowserFrame/CodeDiffWindow use widgetTitle plus widgetData.primaryText (URL) and items (code lines). A real widget or metric must carry useful content; never invent statistics. Numbers from the brief are allowed; otherwise label the demonstration as an example.',
  ui: 'INTERACTIVE UI: mod_ui_layout canonical example: {id:"frame",kind:"vector",vectorPrimitive:"roundedRectangle",x:50,y:50,widthPct:70,autoLayout:{mode:"row",gapPct:3,paddingPct:0,padding:{left:5,right:5,top:8,bottom:8},align:"stretch",justify:"between"}}; child {id:"panel",kind:"vector",vectorPrimitive:"roundedRectangle",parentLayerId:"frame",layoutParentId:"frame",containerCoordinates:"local",x:35,y:50,widthPct:42,layoutWeight:1,margin:{left:2,right:2}}; nested text {id:"label",kind:"text",parentLayerId:"panel",containerCoordinates:"local",x:50,y:50,widthPct:80,text:"Ready"}. Use 8–92% safe margins; keep short pills on one line.  text boxStyle {fill,borderColor,borderWidthPx,radiusPx,paddingXMu,paddingYMu,hugContent}; autoLayout {mode:"row"|"column"|"stack"|"grid",gapPct,paddingPct,padding:{left,right,top,bottom,unit:"pct"|"mu"},align:"start"|"center"|"end"|"stretch",justify,columns,fillWidth,widthMode,heightMode}; child layoutWeight 0.1–12, alignSelf auto|start|center|end|stretch, margin {left,right,top,bottom,unit:"pct"|"mu"}; cursorChoreography [{tSec,xPct,yPct,click,label,keys,zoom}]; camera.camera2dPath [{t,x,y,zoom}]; typewriterCursor for typed code. Keep labels inside controls and artwork away from reading areas. Text layers carry states/autoLayout only when required.',
  vector: 'VECTORS: mod_vector_craft copy-pasteable examples: {id:"craft-orbit",kind:"vector",vectorPrimitive:"path",vectorPathData:"M 20 90 C 20 10 280 10 280 90",vectorViewBox:"0 0 320 180",vectorFill:{kind:"none"},vectorStroke:{kind:"linearGradient",color:"#7BC5D8",secondaryColor:"#F4F1EA",angleDeg:24,colorSpace:"oklab",stops:[{offset:0,color:"#7BC5D8"},{offset:1,color:"#F4F1EA"}]},vectorStrokeWidth:3,vectorTrimStart:0,vectorTrimEnd:1,motionKeyframes:[{id:"trim-a",channel:"vectorTrimStart",timeSec:0,value:0,easing:"easeInOut"},{id:"trim-b",channel:"vectorTrimStart",timeSec:1.4,value:0.7,easing:"easeInOut"},{id:"trim-c",channel:"vectorTrimEnd",timeSec:0,value:0.3,easing:"easeInOut"},{id:"trim-d",channel:"vectorTrimEnd",timeSec:1.4,value:1,easing:"easeInOut"}]}; {id:"craft-ribbon",kind:"vector",vectorPrimitive:"path",vectorPathData:"M 20 100 C 80 10 180 10 260 80",vectorViewBox:"0 0 320 180",vectorFill:{kind:"solid",color:"#7BC5D8"},vectorModifiers:[{id:"blend",kind:"liveBlend",targetPathData:"M 20 100 C 80 160 180 160 260 80",targetFill:"#F4F1EA",steps:12},{id:"ticks",kind:"copyToPoints",stamp:"tick",copyMode:"curve",count:12,spacing:1,jitter:0,seed:7}]}.  vectorPrimitive:"path"|"roundedRectangle"|"rectangle"|"ellipse"; vectorPathData,vectorViewBox:"0 0 320 180",heightScale:1. vectorFill/vectorStroke objects {kind:"solid"|"linearGradient"|"none",color:"#RRGGBB",secondaryColor,angleDeg,colorSpace:"oklab"}; vectorStrokeWidth (number); vectorCornerRadius 0–35 (not mediaCornerRadius); vectorTrimEnd 0–1. vectorMacro exactRoundedCard {w,h,radius}, radialTicks {count,majorEvery,innerR,outerR,viewBoxSize?}, nodeConnectorArc {fromX,fromY,toX,toY,curveHeight}. Place parameters in vectorMacroParams. vectorModifiers supports liveBoolean, mirror, roundCorners, offsetPath, sketchBoil, liveBlend (targetPathData, targetFill, steps; OKLab fill ramp), copyToPoints (stamp tick|arrow|dot|diamond, copyMode curve|grid, count, spacing, jitter, seed), envelopeWarp. Arbitrary repeaters: vectorRepeaterCopies 1–128, vectorRepeaterRotation, vectorRepeaterScale, vectorRepeaterOpacityEnd; arbitrary native SVG: {id,kind:"svg",svg:"<svg viewBox=\"0 0 320 180\"><g transform=\"translate(10 5)\"><path d=\"M 0 0 L 100 50\" fill=\"none\" stroke=\"#FFFFFF\"/></g></svg>",x,y,widthPct,groupId,entrance,motionKeyframes}. Compiler returns editable grouped paths; allowed path/rect/circle/ellipse/line/polyline/polygon and g transforms; no text, scripts, external assets or effects. For authored kinetic recipes: traveling trim pulse uses vectorTrimStart/End keyframes and an easing; liveBlend uses targetPathData + targetFill; copyToPoints uses stamps; opposing/stepped rotation uses keyframes with hold; SVG draw-on uses vectorTrimAnimated and keyframes; a physical transfer uses pathMotion, with a persistent layer ID. Prefer built-in macros when exact geometry is supported.',
  audio: 'AUDIO & POLISH: projectPatch.audio {soundPack,musicBed,bpm:97|110|120|128,musicEnabled,voiceoverEnabled,voiceAutoSyncEnabled}; prefer Skill audio defaults and never overwrite intentional silence. Audio-reactive only when a real sound exists. particleBurst only when explicitly asked. Approved plan durationSec is a pre-voice estimate; synthesized speech is authoritative unless auto-sync is off, constraints exist, or the beat is explicitly locked; for unplanned narration use round((wordCount/2.4+0.65)*2)/2, minimum 3; no forced wordStagger, preserve authored entrance and Skill motion signature.',
};

export function buildStaticBuildContext(skill?: TasteSkillSpec): PromptCacheBlock[] {
  return buildCacheBlocks({ engineDsl: CORE, tasteSkill: skill ? buildSkillPromptPack(skill) : undefined });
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

export function buildBeatUserContext(opts: { doc: MotionDoc; plan: ImplementationPlan; beat: ImplementationPlanBeat; tier: DirectorContextTier; targetId?: string; queueNotes?: string; inspection?: string; revision?: boolean }): string {
  const { doc, plan, beat, tier } = opts;
  const selected: string[] = [];
  if (doc.tasteSkillId) selected.push('components');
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
    `Build ONLY plan beat ${beat.n}: target ID=${opts.targetId ?? doc.beats[beat.n - 1]?.id ?? `beat-${beat.n}`} (existing IDs must be preserved). ${compact}`,
    ...selected.map((key) => MODULES[key]),
    opts.queueNotes ?? '', opts.inspection ?? '',
  ].filter(Boolean).join('\n\n');
}
