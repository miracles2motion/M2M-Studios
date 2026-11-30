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
import { healAndLintAIDoc, type QAReport } from '../ops/lintMotionDoc';
import { getDefaultWidgetData } from '../stage/widgets/MotionWidgets';
import {
  aspectRatioSchema,
  backgroundFamilySchema,
  backgroundPresetSchema,
  beatRoleSchema,
  cameraAnglePresetSchema,
  cardWidgetKindSchema,
  dioramaAssemblySchema,
  layerEntranceSchema,
  material3dPresetSchema,
  motionDocSchema,
  renderModeSchema,
  shapeKindSchema,
  soundPackSchema,
  stageLayerSchema,
  stageMoodSchema,
  transitionPresetSchema,
  typographyArchetypeSchema,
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
  type StageMood,
  type TransitionPreset,
  type TypographyArchetype,
} from '../types/motionDoc';

/* ==========================================================================
   1. OpenUI Lang Motion Stage Component Library (`@openuidev/lang-core`)
   ========================================================================== */

const noopRenderer = () => null;

export const StageConfigComp = defineComponent({
  name: 'StageConfig',
  description:
    'Global film configuration: aspectRatio ("9:16"|"16:9"|"1:1"|"4:5"|"5:4"|"4:3"), renderMode ("2dMinimal"|"2.5dSpatial"|"3dTactileClay"|"hybridCinema"), stageMood ("warmPaper"|"alabasterGrid"|"obsidianInk"|"editorialIvory"|"mineralSlate"|"brandWash"), bgFamily ("grid"|"materialStock"|"shader"|"threeWorld"|"morphIllustration"|"photo"), bgPreset, typeArchetype ("precisionGrotesk"|"geometricModern"|"editorialAuthority"|"swissKinetic"|"humanistCreator"|"systemsMono"), soundPack ("warmTactile"|"cleanGlass"|"editorialAnalog"|"silent"), bpm (97|110|120|128), seamlessLoop.',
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
  }),
  component: noopRenderer,
});

export const CameraShotComp = defineComponent({
  name: 'CameraShot',
  description:
    'Virtual 6-DoF camera rig for a beat. Presets: "frontClean", "gentleDrift", "isometricLeft", "isometricRight", "heroTiltReveal", "dutchEditorial", "macroCursorZoom", "topDownTabletop", "orbitSweep". Keep |pitchX|<=28, |yawY|<=28 when readable text is on stage; lock CTA end-card to 0 deg.',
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
    '2D kinetic typography block. Use *word* for brand accent highlight, ~phrase~ for underline, and / for intentional line breaks. Roles: "hero", "title", "subtitle", "caption", "monoLabel". Coordinates x, y are stage percentages (12..88). NEVER create generic eyebrow pills.',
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
  }),
  component: noopRenderer,
});

export const MetricLayerComp = defineComponent({
  name: 'MetricLayer',
  description:
    'Tabular count-up hero number or statistic (e.g. "94%", "2.4x", "23 MIN") with optional sub-label.',
  props: z.object({
    metricValue: z.string(),
    metricLabel: z.string().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    fontSizeMu: z.number().optional(),
    align: z.string().optional(),
    entrance: z.string().optional(),
  }),
  component: noopRenderer,
});

export const WidgetLayerComp = defineComponent({
  name: 'WidgetLayer',
  description:
    'Choreographed UI Metaphor Card. widgetKind options: "TimelineKeyframes", "DualRailEasing", "StaggerBars", "JitterGrid", "OdometerStat", "BeforeAfterWipe", "ProcessFlow", "LockSecurity", "WalletKey", "ChatSequence", "FocusSpotlight", "CoinStack", "ToggleChoice", "BarGrowth", "SparklineTrend", "DonutMetric", "CodeDiffWindow", "TerminalRunCard", "ComparisonPair", "BentoRevealGrid".',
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
  }),
  component: noopRenderer,
});

export const Model3DLayerComp = defineComponent({
  name: 'Model3DLayer',
  description:
    'Volumetric Three.js 3D Pixar-Clay, SDF Hardware, or Beveled Text3D centerpiece. assembly3d options: "ExtrudedText3D" (max 1-3 hero words in text3dContent!), "FocusCoreDome", "SdfHardwarePod", "SdfMetaballSculpture", "SdfMonolithDevice", "ExpressiveClayOrb", "ClayDominoChain", "Tower3DBars", "BouncingMarblesScatter", "Vault3DSafe", "RocketStage3D", "ClockworkGears3D", "CoinStack3D", "ToggleSwitch3D", "BalanceScale3D", "MagnetAttract3D", "FunnelDrop3D", "FloatingIslandPedestal". material3d: "pixarSoftClay"|"glossyVinylToy"|"frostedGlass"|"brushedMetal"|"anodizedDark"|"mattePaperCraft".',
  props: z.object({
    assembly3d: z.string(),
    material3d: z.string().optional(),
    text3dContent: z.string().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    widthPct: z.number().optional(),
    scale: z.number().optional(),
    entrance: z.string().optional(),
  }),
  component: noopRenderer,
});

export const ShapeLayerComp = defineComponent({
  name: 'ShapeLayer',
  description:
    'Geometric callout or accent element. shapeKind: "pillLine"|"circleOrb"|"frameBox"|"arrowRight"|"crosshair"|"highlightBlock".',
  props: z.object({
    shapeKind: z.string(),
    colorTone: z.string().optional(),
    fillMode: z.string().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    widthPct: z.number().optional(),
  }),
  component: noopRenderer,
});

const AnyStageLayerRef = z.union([
  TextLayerComp.ref,
  MetricLayerComp.ref,
  WidgetLayerComp.ref,
  Model3DLayerComp.ref,
  ShapeLayerComp.ref,
]);

export const BeatComp = defineComponent({
  name: 'Beat',
  description:
    'One timed scene shot on the timeline. role: "hook"|"premise"|"mechanism"|"rule"|"consequence"|"cta". durationSec: 2.2..6.5s (average ~3.2s; longer 30s films add more beats rather than slow 6s slides). transitionOut: "blurCrossfade"|"magicMoveMorph"|"zPortalFlyThrough"|"whipPanDirectional"|"irisOriginReveal"|"floodShapeMorph"|"hingedDepthSwing"|"edgeOnOrbitSwap"|"verticalEditorialPush"|"softScaleThrough"|"splitColumnShutter"|"baselineMaskWipe"|"focusRackDissolve"|"worldCameraContinuous".',
  props: z.object({
    role: z.string(),
    durationSec: z.number(),
    layers: z.array(AnyStageLayerRef),
    transitionOut: z.string().optional(),
    camera: z.optional(CameraShotComp.ref),
    voiceoverLine: z.string().optional(),
    morphId: z.string().optional(),
  }),
  component: noopRenderer,
});

export const MotionVideoComp = defineComponent({
  name: 'MotionVideo',
  description: 'Root motion graphics film document containing StageConfig and ordered Beat[] shots.',
  props: z.object({
    title: z.string(),
    config: StageConfigComp.ref,
    beats: z.array(BeatComp.ref),
  }),
  component: noopRenderer,
});

export const motionStageLibrary = createLibrary({
  id: 'm2m-motion-stage',
  root: 'MotionVideo',
  components: [
    MotionVideoComp,
    StageConfigComp,
    BeatComp,
    CameraShotComp,
    TextLayerComp,
    MetricLayerComp,
    WidgetLayerComp,
    Model3DLayerComp,
    ShapeLayerComp,
  ],
  componentGroups: [
    {
      name: 'Film Structure',
      components: ['MotionVideo', 'StageConfig', 'Beat', 'CameraShot'],
    },
    {
      name: 'Freeform Stage Layers',
      components: ['TextLayer', 'MetricLayer', 'WidgetLayer', 'Model3DLayer', 'ShapeLayer'],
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
        'You are the M2M Studio Creative Director & Cinematographer. Output ONLY pure OpenUI Lang statements (no markdown prose outside code, no JSON blobs).',
      additionalRules: [
        'ANTI-SLOP LAW: Never emit generic eyebrow chips ("01 · RHYTHM LAW") or hardcoded "M2M Studio" brand promo text.',
        'SPATIAL NON-OVERLAP LAW: Separate multiple layers on the same beat cleanly along Y (e.g., TextLayer at y=26 and WidgetLayer/Model3DLayer at y=66 on 9:16; or split left x=30 / right x=72 on 16:9 widescreen).',
        'ONE-LOUD-THING HARMONY: If renderMode is "3dTactileClay" or "hybridCinema" with Model3DLayer, choose bgFamily="materialStock" ("obsidianAnodized" or "warmPaperClassic") or "grid", NEVER chaotic shader/threeWorld.',
        'GOLDEN 3D FONT LAW: ExtrudedText3D text3dContent must be 1-3 short impact tokens max (e.g. "23 MIN", "FOCUS", "94%"), paired with crisp 2D TextLayer copy.',
        'CINEMATOGRAPHY LAW: Keep |pitchX| <= 28 and |yawY| <= 28 on beats with text; set final CTA beat camera to CameraShot("frontClean", 0, 0, 0, 1).',
        opts.lockedSummary.length > 0
          ? `LOCKED PATHS (DO NOT MODIFY): ${opts.lockedSummary.join(', ')}`
          : 'Respect user aspect ratio unless explicitly asked to switch orientation.',
      ],
      examples: [
        [
          'cfg = StageConfig("9:16", "hybridCinema", "obsidianInk", "materialStock", "obsidianAnodized", "geometricModern", "warmTactile", 120, false)',
          'c1 = CameraShot("heroTiltReveal", 8, -10, 0, 1.04, 0.18)',
          'l1_1 = TextLayer("Context switching steals *23 minutes*.", "hero", 50, 25, 82, "center", 6.2, "primary", "wordBlurRise")',
          'l1_2 = Model3DLayer("FocusCoreDome", "pixarSoftClay", "", 50, 64, 58, 1.0, "popSpring")',
          'b1 = Beat("hook", 3.2, [l1_1, l1_2], "floodShapeMorph", c1, "Every single ping steals twenty-three minutes of deep focus.", "core-hero")',
          'c2 = CameraShot("frontClean", 0, 0, 0, 1.0, 0.1)',
          'l2_1 = TextLayer("Protect *one block* every morning.", "title", 50, 50, 80, "center", 5.8, "primary", "editorialMaskSlide")',
          'b2 = Beat("cta", 3.0, [l2_1], "blurCrossfade", c2, "Guard one uninterrupted block tomorrow morning.")',
          'root = MotionVideo("Deep Work Architecture", cfg, [b1, b2])',
        ].join('\n'),
      ],
    },
  });

  const contextSections: string[] = [basePrompt];
  if (opts.approvedStoryboardSummary) {
    contextSections.push(`\n## Approved Storyboard Blueprint\n${opts.approvedStoryboardSummary}`);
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
    )}, ${q(doc.audio.soundPack)}, ${doc.audio.bpm}, ${doc.format.seamlessLoop})`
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
        lines.push(
          `${lId} = TextLayer(${q(lyr.text ?? '')}, ${q(lyr.textRole ?? 'title')}, ${n1(
            lyr.x
          )}, ${n1(lyr.y)}, ${n1(lyr.widthPct)}, ${q(lyr.align)}, ${n1(lyr.fontSizeMu)}, ${q(
            lyr.colorTone
          )}, ${q(lyr.entrance)})`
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
        lines.push(
          `${lId} = WidgetLayer(${q(wk)}, ${q(lyr.widgetTitle ?? '')}, ${q(wd.primaryText ?? '')}, ${q(
            wd.secondaryText ?? ''
          )}, ${JSON.stringify((wd.items ?? []).slice(0, 6))}, ${JSON.stringify(
            (wd.values ?? []).slice(0, 8)
          )}, ${n1(lyr.x)}, ${n1(lyr.y)}, ${n1(lyr.widthPct)}, ${q(lyr.entrance)})`
        );
      } else if (lyr.kind === 'model3d') {
        lines.push(
          `${lId} = Model3DLayer(${q(lyr.assembly3d ?? 'FocusCoreDome')}, ${q(
            lyr.material3d ?? 'pixarSoftClay'
          )}, ${q(lyr.text3dContent ?? '')}, ${n1(lyr.x)}, ${n1(lyr.y)}, ${n1(lyr.widthPct)}, ${n1(
            lyr.scale
          )}, ${q(lyr.entrance)})`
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

  lines.push(`root = MotionVideo(${q(doc.title)}, cfg, [${beatRefs.join(', ')}])`);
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
  totalLayersInBeat: number,
  aspect: AspectRatio
): StageLayer | null {
  const p = node.props;
  const isWide = aspect === '16:9' || aspect === '4:3' || aspect === '5:4';
  const defaultY =
    totalLayersInBeat <= 1 ? 50 : layerIndex === 0 ? 28 : Math.min(82, 28 + layerIndex * 36);
  const defaultX =
    totalLayersInBeat === 2 && isWide ? (layerIndex === 0 ? 31 : 72) : 50;

  const id = node.statementId || `lyr_b${beatIndex + 1}_${layerIndex + 1}`;
  const x = typeof p.x === 'number' ? p.x : defaultX;
  const y = typeof p.y === 'number' ? p.y : defaultY;
  const z = 14 + layerIndex * 10;

  if (node.typeName === 'TextLayer') {
    const text = typeof p.text === 'string' ? p.text : '';
    if (!text.trim()) return null;
    const role = pickEnum(
      ['hero', 'title', 'subtitle', 'caption', 'monoLabel'] as const,
      p.textRole,
      layerIndex === 0 ? 'hero' : 'subtitle'
    );
    const align = pickEnum(
      ['left', 'center', 'right'] as const,
      p.align,
      x >= 44 && x <= 56 ? 'center' : 'left'
    );
    const colorTone = pickEnum(
      ['primary', 'secondary', 'accent'] as const,
      p.colorTone,
      role === 'subtitle' ? 'secondary' : 'primary'
    );
    const entrance = pickEnum(layerEntranceSchema.options, p.entrance, 'wordBlurRise');

    return stageLayerSchema.parse({
      id,
      kind: 'text',
      name: role === 'hero' ? 'Hero Headline' : role === 'subtitle' ? 'Subtitle' : 'Text Layer',
      text,
      textRole: role,
      x,
      y,
      z,
      widthPct: typeof p.widthPct === 'number' ? p.widthPct : isWide && totalLayersInBeat > 1 ? 44 : 82,
      align,
      fontSizeMu: typeof p.fontSizeMu === 'number' ? p.fontSizeMu : role === 'hero' ? 6.2 : role === 'subtitle' ? 3.8 : 5.2,
      fontWeight: role === 'subtitle' ? 500 : 800,
      colorTone,
      entrance,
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
    });
  }

  if (node.typeName === 'WidgetLayer') {
    const validWidgets = cardWidgetKindSchema.options.filter((w) => w !== 'none') as CardWidgetKind[];
    const wk = pickEnum(validWidgets, p.widgetKind, 'SparklineTrend');
    const defaults = getDefaultWidgetData(wk);
    return stageLayerSchema.parse({
      id,
      kind: 'widget',
      name: wk,
      widgetKind: wk,
      widgetTitle: typeof p.title === 'string' && p.title.trim() ? p.title : undefined,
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
      widthPct: typeof p.widthPct === 'number' ? p.widthPct : isWide && totalLayersInBeat > 1 ? 44 : 82,
      entrance: pickEnum(layerEntranceSchema.options, p.entrance, 'slideUp'),
      delaySec: layerIndex > 0 ? 0.14 : 0,
    });
  }

  if (node.typeName === 'Model3DLayer') {
    const assembly3d: DioramaAssemblyKind = pickEnum(
      dioramaAssemblySchema.options,
      p.assembly3d,
      'FocusCoreDome'
    );
    const material3d: Material3DPreset = pickEnum(
      material3dPresetSchema.options,
      p.material3d,
      'pixarSoftClay'
    );
    return stageLayerSchema.parse({
      id,
      kind: 'model3d',
      name: assembly3d,
      assembly3d,
      material3d,
      text3dContent:
        assembly3d === 'ExtrudedText3D'
          ? typeof p.text3dContent === 'string' && p.text3dContent.trim()
            ? p.text3dContent.trim()
            : 'FOCUS'
          : undefined,
      x,
      y,
      z,
      widthPct: typeof p.widthPct === 'number' ? p.widthPct : 58,
      scale: typeof p.scale === 'number' ? p.scale : 1,
      spinSpeed: 0,
      squashIntensity: 0,
      entrance: pickEnum(layerEntranceSchema.options, p.entrance, 'popSpring'),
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
export function compileOpenUILangToDoc(opts: {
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
        const missingRefs = newBeatMatches.filter((id) => !existingRefs.includes(id));
        if (missingRefs.length > 0) {
          const combinedRefs = [...existingRefs, ...missingRefs];
          const patchedWithRoot = `${code}\nroot = MotionVideo(${rootBeatListMatch[1]}, [${combinedRefs.join(', ')}])`;
          mergedSource = mergeStatements(baseProgram, patchedWithRoot, 'root');
          recoveredStatements += missingRefs.length;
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
  const soundPack: SoundPack = pickEnum(
    soundPackSchema.options,
    cfgProps.soundPack,
    opts.baseDoc.audio.soundPack
  );
  const bpm =
    cfgProps.bpm === 97 || cfgProps.bpm === 110 || cfgProps.bpm === 120 || cfgProps.bpm === 128
      ? cfgProps.bpm
      : opts.baseDoc.audio.bpm;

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

  const compiledBeats: BeatNode[] = rawBeats.map((beatEl, bIdx) => {
    const bp = beatEl.props;
    const priorBeat = opts.baseDoc.beats[bIdx];
    const role: BeatRole = pickEnum(beatRoleSchema.options, bp.role, priorBeat?.role ?? 'premise');
    const durationSec =
      typeof bp.durationSec === 'number' && bp.durationSec >= 1.2 && bp.durationSec <= 14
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

    const rawLayerEls = Array.isArray(bp.layers) ? bp.layers.filter(isElementNode) : [];
    const layers: StageLayer[] = rawLayerEls
      .map((lEl, lIdx) => mapLayerNode(lEl, bIdx, lIdx, rawLayerEls.length, aspect))
      .filter((x): x is StageLayer => x !== null);

    const has3D = layers.some((l) => l.kind === 'model3d');

    return {
      id: priorBeat?.id ?? beatEl.statementId ?? `beat_${bIdx + 1}`,
      role,
      durationSec,
      layers,
      headline: '',
      voiceoverLine: typeof bp.voiceoverLine === 'string' ? bp.voiceoverLine : priorBeat?.voiceoverLine ?? '',
      layout: 'autoReflow',
      cardWidget: 'none',
      isHero: role === 'hook' || has3D,
      morphId: typeof bp.morphId === 'string' && bp.morphId.trim() ? bp.morphId : undefined,
      transitionOut,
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

  const anyBeatHas3D = compiledBeats.some((b) => b.layers.some((l) => l.kind === 'model3d'));
  const resolvedRenderMode: RenderMode =
    anyBeatHas3D && (renderMode === '2dMinimal' || renderMode === '2.5dSpatial')
      ? 'hybridCinema'
      : renderMode;

  const candidateDoc = motionDocSchema.parse({
    ...opts.baseDoc,
    title:
      typeof rootProps.title === 'string' && rootProps.title.trim()
        ? rootProps.title.trim().slice(0, 90)
        : opts.baseDoc.title,
    renderMode: resolvedRenderMode,
    format: {
      ...opts.baseDoc.format,
      aspectRatio: aspect,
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
    },
    typography: {
      ...opts.baseDoc.typography,
      archetype: typeArchetype,
    },
    audio: {
      ...opts.baseDoc.audio,
      soundPack,
      bpm,
    },
    beats: compiledBeats,
  });

  const healed = healAndLintAIDoc(candidateDoc, opts.baseDoc);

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
