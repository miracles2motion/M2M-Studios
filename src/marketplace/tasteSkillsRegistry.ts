import {
  layerEntranceSchema,
  stageLayerSchema,
  transitionPresetSchema,
  type AspectRatio,
  type BackgroundFamily,
  type BackgroundPreset,
  type BeatStaggerMode,
  type BrandKit,
  type CameraAnglePreset,
  type LayerEasing,
  type LayerEntrance,
  type LightingRig,
  type MotionDoc,
  type RenderMode,
  type SoundPack,
  type StageLayer,
  type StageMood,
  type TransitionPreset,
  type TypographyArchetype,
} from '../types/motionDoc';
import type {
  DimensionProfile,
  MotionDna,
  SkillComponentRecipe,
  SkillVariableModes,
  TasteSkillSpec,
} from './tasteSkillTypes';
import { pickReadableInk, wcagContrastRatio } from './wcagContrast';

const LIBRARY_STORAGE_KEY = 'm2m_taste_skill_library_v1';

const VALID_BACKGROUND_PRESETS = new Set<string>([
  'swissHairlineGrid',
  'crosshairLedger',
  'dotMatrixMargin',
  'isometricBlueprint',
  'perspectiveHorizonGrid',
  'gridPulseBeams',
  'concentricArcs',
  'warmPaperClassic',
  'corrugatedCardboard',
  'cottonRagWatercolor',
  'japaneseWashiBacklit',
  'risographPrint',
  'wovenBookcloth',
  'obsidianAnodized',
  'brushedTitanium',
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
  'dotTerrainWave',
  'dottedGlobe3D',
  'architecturalSunlitBlinds',
  'painterlyRidgelines',
  'kineticMonoliths3D',
  'orbitalRings3D',
  'voxelSteps',
  'morphStoryHorizon',
]);

const VALID_STAGE_MOODS = new Set<string>([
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

export const AI_COMPONENT_EXTENSIBILITY_RULE = [
  '## AI Component Extensibility Rule',
  'If the scene needs a UI or motion element not listed in the Component Cheat-Sheet above, synthesize a new component that strictly inherits this Skill palette, Light/Dark variableModes, corner radius, typography pairing, and Motion DNA.',
  'Never fall back to generic neon dark-mode cards, off-brand gradients, or unstyled default chrome.',
].join('\n');

export function renderSkillMarkdown(
  spec: Omit<TasteSkillSpec, 'skillMarkdown'>
): string {
  const modeSummary = spec.variableModes
    ? `Light(surface=${spec.variableModes.light.surface}, card=${spec.variableModes.light.card}, ink=${spec.variableModes.light.ink}, accent=${spec.variableModes.light.accent}) | Dark(surface=${spec.variableModes.dark.surface}, card=${spec.variableModes.dark.card}, ink=${spec.variableModes.dark.ink}, accent=${spec.variableModes.dark.accent})`
    : `surface=${spec.palette.surface}, card=${spec.palette.card}, ink=${spec.palette.ink}, accent=${spec.palette.accent}`;

  const componentLines = spec.components.map((c) => {
    const slotText = c.slots?.length ? ` [slots: ${c.slots.join(', ')}]` : '';
    return `- \`${c.id}\` (${c.category}): **${c.name}** — ${c.description}${slotText}`;
  });

  return [
    `# Taste Skill: ${spec.name}`,
    `id: ${spec.id} | profile: ${spec.dimensionProfile} | category: ${spec.category} | background: ${spec.backgroundPreset} (${spec.stageMood})`,
    `tagline: ${spec.tagline}`,
    '',
    '## Visual & Variable Tokens',
    `- Fonts: display="${spec.fontPairing.display}", body="${spec.fontPairing.body}"${spec.fontPairing.mono ? `, mono="${spec.fontPairing.mono}"` : ''}`,
    `- Modes: ${modeSummary}`,
    `- Palette: accent=${spec.palette.accent}, secondary=${spec.palette.secondary}, border=${spec.palette.border}`,
    '',
    '## Motion DNA & Signature Lock',
    `- Signature: entrance=${spec.motionSignature.entrance}, easing=${spec.motionSignature.easing}, transitionOut=${spec.motionSignature.transitionOut}, stagger=${spec.motionSignature.staggerSec}s`,
    `- DNA: easingFamily=${spec.motionDna.easingFamily}, stagger=${spec.motionDna.staggerCadenceMs}ms, overshoot=${spec.motionDna.overshootRatio}, velocityPeak=${spec.motionDna.velocityPeak}, axes=[${spec.motionDna.spatialAxes.join(', ')}]`,
    '',
    '## Anti-Slop Bans',
    ...spec.antiSlopBans.map((b) => `- BAN: ${b}`),
    '',
    `## Component Cheat-Sheet (${spec.components.length})`,
    ...componentLines,
    '',
    AI_COMPONENT_EXTENSIBILITY_RULE,
  ].join('\n');
}

interface RecipeSeed {
  id: string;
  name: string;
  category: SkillComponentRecipe['category'];
  description: string;
  radiusPx: number;
  slots: string[];
  accentFill?: boolean;
  layers: Array<Partial<StageLayer>>;
}

function buildRecipes(
  palette: TasteSkillSpec['palette'],
  seeds: RecipeSeed[]
): SkillComponentRecipe[] {
  return seeds.map((seed) => {
    const bg = seed.accentFill ? palette.accent : palette.card;
    const inkOnBg = seed.accentFill
      ? pickReadableInk(palette.accent, palette.ink, palette.surface)
      : pickReadableInk(palette.card, palette.ink, palette.surface);
    return {
      id: seed.id,
      name: seed.name,
      category: seed.category,
      description: seed.description,
      previewBg: bg,
      previewAccent: seed.accentFill ? inkOnBg : palette.accent,
      previewInk: inkOnBg,
      previewBorder: palette.border,
      previewRadiusPx: seed.radiusPx,
      slots: seed.slots,
      layers: seed.layers,
    };
  });
}

function makeBuiltinSkill(
  base: Omit<TasteSkillSpec, 'skillMarkdown' | 'source' | 'components'>,
  seeds: RecipeSeed[]
): TasteSkillSpec {
  const components = buildRecipes(base.palette, seeds);
  const full = { ...base, components, source: 'builtin' as const };
  return {
    ...full,
    skillMarkdown: renderSkillMarkdown(full),
  };
}

const STANDARD_BANNED_COPY_PHRASES = [
  'unlock',
  'elevate',
  'seamless',
  'supercharge',
  "in today's fast-paced world",
];

function standard2dSeeds(
  prefix: string,
  entrance: StageLayer['entrance'],
  radiusPx: number,
  labels: {
    heroTitle: string;
    cardName: string;
    calloutName: string;
    metricName: string;
    pillName: string;
    buttonName: string;
    bannerName: string;
  },
  opts?: {
    cardFillMode?: 'solid' | 'outline' | 'glass';
    pillRadiusPx?: number;
  }
): RecipeSeed[] {
  const cardFillMode = opts?.cardFillMode ?? 'solid';
  const pillRadiusPx = opts?.pillRadiusPx ?? Math.min(radiusPx, 16);
  return [
    {
      id: `${prefix}-hero-title`,
      name: labels.heroTitle,
      category: 'text',
      description: 'Primary typographic headline anchored to the skill grid.',
      radiusPx,
      slots: ['kicker', 'headline'],
      layers: [
        {
          kind: 'text',
          name: `${labels.heroTitle} Kicker`,
          text: '{{kicker}}',
          textRole: 'monoLabel',
          fontSizeMu: 2.8,
          fontWeight: 600,
          widthPct: 50,
          align: 'left',
          entrance,
        },
        {
          kind: 'text',
          name: labels.heroTitle,
          text: '{{headline}}',
          textRole: 'hero',
          fontSizeMu: 6.6,
          fontWeight: 800,
          widthPct: 82,
          align: 'left',
          entrance,
        },
      ],
    },
    {
      id: `${prefix}-feature-card`,
      name: labels.cardName,
      category: 'card',
      description: 'Structured surface card with hairline border and crisp hierarchy.',
      radiusPx,
      slots: ['title', 'body', 'badge'],
      layers: [
        {
          kind: 'shape',
          name: `${labels.cardName} Frame`,
          shapeKind: 'frameBox',
          widthPct: 68,
          fillMode: cardFillMode,
          // 60-30-10: card frames stay neutral; only badges/CTAs carry accent.
          colorTone: 'primary',
          entrance,
        },
        {
          kind: 'text',
          name: `${labels.cardName} Badge`,
          text: '{{badge}}',
          textRole: 'monoLabel',
          fontSizeMu: 2.8,
          fontWeight: 600,
          widthPct: 36,
          align: 'left',
          entrance,
        },
        {
          kind: 'text',
          name: `${labels.cardName} Title`,
          text: '{{title}}',
          textRole: 'title',
          fontSizeMu: 4.2,
          fontWeight: 700,
          widthPct: 60,
          align: 'left',
          entrance,
        },
        {
          kind: 'text',
          name: `${labels.cardName} Body`,
          text: '{{body}}',
          textRole: 'caption',
          fontSizeMu: 2.8,
          fontWeight: 500,
          widthPct: 60,
          align: 'left',
          entrance,
        },
      ],
    },
    {
      id: `${prefix}-callout-pill`,
      name: labels.calloutName,
      category: 'callout',
      description: 'Compact editorial callout strip for annotations and chapter tags.',
      radiusPx: pillRadiusPx,
      slots: ['label'],
      accentFill: true,
      layers: [
        {
          kind: 'text',
          name: labels.calloutName,
          text: '{{label}}',
          textRole: 'monoLabel',
          fontSizeMu: 2.8,
          fontWeight: 700,
          widthPct: 44,
          align: 'left',
          entrance,
        },
      ],
    },
    {
      id: `${prefix}-metric-stat`,
      name: labels.metricName,
      category: 'hud',
      description: 'High-contrast animated stat block with supporting caption.',
      radiusPx,
      slots: ['value', 'label'],
      layers: [
        {
          kind: 'metric',
          name: labels.metricName,
          metricValue: '{{value}}',
          metricLabel: '{{label}}',
          fontSizeMu: 10.5,
          widthPct: 62,
          align: 'left',
          entrance,
        },
      ],
    },
    {
      id: `${prefix}-status-chip`,
      name: labels.pillName,
      category: 'control',
      description: 'Tactile badge for states, timestamps, or category tags.',
      radiusPx: pillRadiusPx,
      slots: ['label'],
      layers: [
        {
          kind: 'text',
          name: labels.pillName,
          text: '{{label}}',
          textRole: 'monoLabel',
          fontSizeMu: 2.8,
          fontWeight: 700,
          widthPct: 34,
          align: 'left',
          boxStyle: {
            radiusPx: pillRadiusPx,
            paddingXMu: 1.4,
            paddingYMu: 0.7,
            hugContent: true,
          },
          entrance,
        },
      ],
    },
    {
      id: `${prefix}-action-button`,
      name: labels.buttonName,
      category: 'control',
      description: 'Primary CTA or interactive control surface tuned to the skill accent.',
      radiusPx,
      slots: ['cta'],
      accentFill: true,
      layers: [
        {
          kind: 'text',
          name: `${labels.buttonName} CTA`,
          text: '{{cta}}',
          textRole: 'title',
          fontSizeMu: 4.2,
          fontWeight: 700,
          widthPct: 42,
          align: 'left',
          boxStyle: {
            radiusPx,
            paddingXMu: 1.6,
            paddingYMu: 0.8,
            hugContent: true,
          },
          entrance,
        },
      ],
    },
    {
      id: `${prefix}-data-banner`,
      name: labels.bannerName,
      category: 'surface',
      description: 'Wide comparative widget band for timelines, bars, or process steps.',
      radiusPx,
      slots: [],
      layers: [
        {
          kind: 'widget',
          name: labels.bannerName,
          widgetKind: 'BarGrowth',
          widgetCornerRadius: radiusPx,
          widthPct: 78,
          entrance,
        },
      ],
    },
  ];
}

// Phase F: hybrid3dSeeds() factory retired - all builtin skills now carry hand-authored seeds.
export const BUILTIN_TASTE_SKILLS: TasteSkillSpec[] = [
  // 1. Swiss Brutalist Grid (2D) — Gold-Standard Skill v2
  makeBuiltinSkill(
    {
      id: 'swiss-brutalist-grid',
      skillVersion: '2.0',
      name: 'Swiss Brutalist Grid',
      tagline: 'Razor-sharp editorial rules, warm archival paper, vermilion focal punches.',
      dimensionProfile: '2d',
      category: 'editorial',
      autoinvoke: true,
      keywords: ['swiss', 'brutalist', 'grid', 'editorial', 'minimal', 'poster', 'typography'],
      fontPairing: {
        display: 'Helvetica Neue / Inter Display',
        body: 'Inter',
        mono: 'JetBrains Mono',
      },
      motionSignature: {
        entrance: 'editorialMaskSlide',
        easing: 'easeOut',
        transitionOut: 'splitColumnShutter',
        staggerSec: 0.06,
      },
      motionDna: {
        easingFamily: 'cubic-bezier(0.16,1,0.3,1)',
        staggerCadenceMs: 60,
        overshootRatio: 0,
        velocityPeak: 1.85,
        spatialAxes: ['x', 'y'],
      },
      tasteDials: { motionIntensity: 68, visualDensity: 54, spatialVariance: 32 },
      palette: {
        surface: '#F4F1EA',
        card: '#FFFFFF',
        ink: '#121212',
        mutedInk: '#27272A',
        accent: '#E12D1E',
        secondary: '#1D4ED8',
        border: '#27272A',
      },
      variableModes: {
        activeMode: 'light',
        light: {
          surface: '#F4F1EA',
          card: '#FFFFFF',
          ink: '#121212',
          mutedInk: '#27272A',
          border: '#27272A',
          accent: '#E12D1E',
        },
        dark: {
          surface: '#111111',
          card: '#1C1C1C',
          ink: '#F5F3EE',
          mutedInk: '#A8A29E',
          border: '#E5E2DC',
          accent: '#FF453A',
        },
      },
      backgroundPreset: 'swissHairlineGrid',
      stageMood: 'warmPaper',
      antiSlopBans: [
        'No soft blurred neon glows or purple SaaS gradients',
        'No rounded bubbly 24px corners — keep radii 0px–4px',
        'No bouncy cartoon springs or glassmorphic cards on editorial headlines',
      ],
      docPatch: {
        renderMode: '2dMinimal',
        background: {
          family: 'grid',
          preset: 'swissHairlineGrid',
          stageMood: 'warmPaper',
          lightingRig: 'flatCatalog',
          textZoneClearMask: true,
        },
        typography: {
          archetype: 'swissKinetic',
          entranceMode: 'editorialMaskSlide',
        },
        brandKit: {
          id: 'custom',
          name: 'Swiss Brutalist Grid',
          accent: '#E12D1E',
          secondary: '#1D4ED8',
          inkDark: '#121212',
          inkLight: '#F5F3EE',
          paperWarm: '#F4F1EA',
          stageDark: '#111111',
        },
        audio: {
          soundPack: 'editorialAnalog',
        },
      },
      beatDefaults: {
        childEntrance: 'editorialMaskSlide',
        transitionOut: 'splitColumnShutter',
        staggerMode: 'staggerCascade',
        staggerStepSec: 0.06,
        camera: { preset: 'frontClean', move: 'static', moveAmount: 0 },
      },
      chrome: [
        {
          id: 'swiss-chrome-folio',
          kind: 'text',
          name: 'Running Folio',
          text: '{{beat.index}} · {{beat.total}}',
          textRole: 'monoLabel',
          fontSizeMu: 2.8,
          fontWeight: 600,
          x: 86,
          y: 6,
          widthPct: 12,
          align: 'right',
          colorTone: 'primary',
          entrance: 'none',
          placement: 'aboveBeat',
        },
        {
          id: 'swiss-chrome-top-rule',
          kind: 'shape',
          name: 'Top Hairline Rule',
          shapeKind: 'pillLine',
          fillMode: 'solid',
          colorTone: 'custom',
          customColor: '#121212',
          x: 50,
          y: 11,
          widthPct: 84,
          heightScale: 0.12,
          entrance: 'none',
          placement: 'aboveBeat',
        },
      ],
      grid: {
        columns: 6,
        marginPct: 8,
        gutterPct: 2,
        columnStartsPct: [8, 22.3, 36.7, 51, 65.3, 79.7],
        spanWidthsPct: { '1': 12.3, '2': 26.7, '3': 41, '4': 55.3, '5': 69.7, '6': 84 },
        bands: { headerY: [8, 14], bodyY: [20, 80], footerY: [86, 92] },
      },
      plates: [
        {
          id: 'cover',
          name: 'Cover Poster',
          description: 'Asymmetric Swiss cover with vermilion folio tag, oversized left-anchored headline, and archival dek.',
          slots: [
            { slot: 'tag', kind: 'text', x: 8, y: 20, widthPct: 26.7, fontSizeMu: 2.8, align: 'left', componentId: 'swiss-folio-tag' },
            { slot: 'headline', kind: 'text', x: 8, y: 40, widthPct: 69.7, fontSizeMu: 10.5, align: 'left', componentId: 'swiss-hero-title' },
            { slot: 'body', kind: 'text', x: 8, y: 72, widthPct: 55.3, fontSizeMu: 4.2, align: 'left' },
          ],
        },
        {
          id: 'index',
          name: 'Index Ledger',
          description: 'Three-column modular index grid with crisp hairline rules and cobalt index numbers.',
          slots: [
            { slot: 'heading', kind: 'text', x: 8, y: 20, widthPct: 41, fontSizeMu: 6.6, align: 'left', componentId: 'swiss-hero-title' },
            { slot: 'col1', kind: 'shape', x: 8, y: 44, widthPct: 26.7, align: 'left', componentId: 'swiss-card' },
            { slot: 'col2', kind: 'shape', x: 36.7, y: 44, widthPct: 26.7, align: 'left', componentId: 'swiss-card' },
            { slot: 'col3', kind: 'shape', x: 65.3, y: 44, widthPct: 26.7, align: 'left', componentId: 'swiss-card' },
          ],
        },
        {
          id: 'specSheet',
          name: 'Technical Spec Sheet',
          description: 'Left editorial heading paired with right-hand 4-column spec ledger and cobalt status chip.',
          slots: [
            { slot: 'title', kind: 'text', x: 8, y: 22, widthPct: 26.7, fontSizeMu: 6.6, align: 'left', componentId: 'swiss-hero-title' },
            { slot: 'status', kind: 'text', x: 8, y: 66, widthPct: 26.7, fontSizeMu: 2.8, align: 'left', componentId: 'swiss-status-chip' },
            { slot: 'specCard', kind: 'shape', x: 36.7, y: 24, widthPct: 55.3, align: 'left', componentId: 'swiss-card' },
          ],
        },
        {
          id: 'dataPlate',
          name: 'Data Plate',
          description: 'Split 3+3 column quantitative plate pairing a giant KPI numeral with a chromeless tabular bar strip.',
          slots: [
            { slot: 'tag', kind: 'text', x: 8, y: 20, widthPct: 26.7, fontSizeMu: 2.8, align: 'left', componentId: 'swiss-folio-tag' },
            { slot: 'metric', kind: 'metric', x: 8, y: 38, widthPct: 41, fontSizeMu: 10.5, align: 'left', componentId: 'swiss-metric' },
            { slot: 'chart', kind: 'widget', x: 51, y: 38, widthPct: 41, align: 'left', componentId: 'swiss-bar' },
          ],
        },
        {
          id: 'statement',
          name: 'Manifesto Statement',
          description: 'Full-width 6-column typographic thesis statement anchored with a right-aligned footnote attribution.',
          slots: [
            { slot: 'statement', kind: 'text', x: 8, y: 34, widthPct: 84, fontSizeMu: 10.5, align: 'left', componentId: 'swiss-hero-title' },
            { slot: 'attribution', kind: 'text', x: 65.3, y: 74, widthPct: 26.7, fontSizeMu: 2.8, align: 'right' },
          ],
        },
        {
          id: 'colophon',
          name: 'Closing Colophon',
          description: 'Structured closing plate with vermilion CTA slab and archival colophon metadata.',
          slots: [
            { slot: 'closing', kind: 'text', x: 8, y: 26, widthPct: 55.3, fontSizeMu: 6.6, align: 'left', componentId: 'swiss-hero-title' },
            { slot: 'cta', kind: 'text', x: 8, y: 58, widthPct: 26.7, fontSizeMu: 4.2, align: 'left', componentId: 'swiss-cta-slab' },
            { slot: 'meta', kind: 'text', x: 51, y: 76, widthPct: 41, fontSizeMu: 2.8, align: 'right' },
          ],
        },
      ],
      rules: {
        allowedTransitions: ['splitColumnShutter', 'baselineMaskWipe', 'verticalEditorialPush'],
        forbiddenEntrances: ['wordBlurRise', 'popSpring', 'elasticPop', 'dropBounce', 'elasticBounce'],
        loopMotion: 'none',
        particleBurst: 'forbidden',
        shadow: 'none',
        glassmorphic: 'forbidden',
        maxRadiusPx: 4,
        maxAccentLayersPerBeat: 2,
        maxDistinctLeftEdgesPerBeat: 3,
        maxLayersPerBeat: 6,
        fontSizeMuScale: [2.8, 4.2, 6.6, 10.5],
        accentTextMinFontSizeMu: 4.2,
        minContrast: { smallText: 4.5, largeText: 3 },
        bannedCopyPhrases: [...STANDARD_BANNED_COPY_PHRASES],
      },
      copyRules: {
        maxHeadlineChars: 42,
        maxBodyChars: 110,
        bannedPhrases: [...STANDARD_BANNED_COPY_PHRASES],
        requireBriefNumbersOnly: true,
      },
      goldenExemplar: {
        slopSummary: 'Centered neon glass card with bouncy popSpring headline, 24px corners, and invented 98.4% metric.',
        skillBeatJson: {
          role: 'proof',
          durationSec: 4.5,
          transitionOut: 'splitColumnShutter',
          staggerMode: 'staggerCascade',
          staggerStepSec: 0.06,
          camera: { preset: 'frontClean', move: 'static', moveAmount: 0 },
          layers: [
            {
              id: 'ex-folio',
              kind: 'text',
              text: '{{label}}',
              textRole: 'monoLabel',
              fontSizeMu: 2.8,
              x: 8,
              y: 20,
              widthPct: 26.7,
              align: 'left',
              colorTone: 'custom',
              customColor: '#FFFFFF',
              boxStyle: { fill: '#E12D1E', radiusPx: 2, paddingXMu: 1.4, paddingYMu: 0.7, hugContent: true },
              entrance: 'editorialMaskSlide',
              easing: 'easeOut',
            },
            {
              id: 'ex-metric',
              kind: 'metric',
              metricValue: '{{value}}',
              metricLabel: '{{label}}',
              fontSizeMu: 10.5,
              x: 8,
              y: 42,
              widthPct: 41,
              align: 'left',
              entrance: 'editorialMaskSlide',
              easing: 'easeOut',
            },
            {
              id: 'ex-bar',
              kind: 'widget',
              widgetKind: 'BarGrowth',
              cardChrome: 'none',
              widgetCornerRadius: 0,
              x: 51,
              y: 42,
              widthPct: 41,
              entrance: 'editorialMaskSlide',
              easing: 'easeOut',
            },
          ],
        },
      },
      variationKnobs: {
        gridAnchor: 'left',
        accentCarrier: 'tag',
        ruleWeightPx: 1,
        heroScale: 'standard',
      },
    },
    [
      {
        id: 'swiss-hero-title',
        name: 'Grid Manifesto Title',
        category: 'text',
        description: 'Two-layer Swiss headline lockup with cobalt index kicker and crisp grotesk display title.',
        radiusPx: 2,
        slots: ['kicker', 'headline'],
        layers: [
          {
            kind: 'text',
            name: 'Swiss Kicker',
            text: '{{kicker}}',
            textRole: 'monoLabel',
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 41,
            align: 'left',
            colorTone: 'custom',
            customColor: '#1D4ED8',
            entrance: 'editorialMaskSlide',
            easing: 'easeOut',
          },
          {
            kind: 'text',
            name: 'Grid Manifesto Title',
            text: '{{headline}}',
            textRole: 'hero',
            fontSizeMu: 6.6,
            fontWeight: 800,
            widthPct: 69.7,
            align: 'left',
            colorTone: 'primary',
            entrance: 'editorialMaskSlide',
            easing: 'easeOut',
          },
        ],
      },
      {
        id: 'swiss-card',
        name: 'Index Ledger Card',
        category: 'card',
        description: 'Crisp outlined hairline frameBox with cobalt spec badge, title, and body copy (zero glass).',
        radiusPx: 2,
        slots: ['badge', 'title', 'body'],
        layers: [
          {
            kind: 'shape',
            name: 'Index Ledger Frame',
            shapeKind: 'frameBox',
            widthPct: 55.3,
            fillMode: 'outline',
            colorTone: 'custom',
            customColor: '#27272A',
            entrance: 'editorialMaskSlide',
            easing: 'easeOut',
          },
          {
            kind: 'text',
            name: 'Index Ledger Badge',
            text: '{{badge}}',
            textRole: 'monoLabel',
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 26.7,
            align: 'left',
            colorTone: 'custom',
            customColor: '#1D4ED8',
            entrance: 'editorialMaskSlide',
            easing: 'easeOut',
          },
          {
            kind: 'text',
            name: 'Index Ledger Title',
            text: '{{title}}',
            textRole: 'title',
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 50,
            align: 'left',
            colorTone: 'primary',
            entrance: 'editorialMaskSlide',
            easing: 'easeOut',
          },
          {
            kind: 'text',
            name: 'Index Ledger Body',
            text: '{{body}}',
            textRole: 'caption',
            fontSizeMu: 2.8,
            fontWeight: 500,
            widthPct: 50,
            align: 'left',
            colorTone: 'primary',
            entrance: 'editorialMaskSlide',
            easing: 'easeOut',
          },
        ],
      },
      {
        id: 'swiss-folio-tag',
        name: 'Vermilion Folio Tag',
        category: 'callout',
        description: 'Solid vermilion (#E12D1E) native boxStyle chapter tag with crisp white ink and 2px corners.',
        radiusPx: 2,
        slots: ['label'],
        accentFill: true,
        layers: [
          {
            kind: 'text',
            name: 'Vermilion Folio Tag',
            text: '{{label}}',
            textRole: 'monoLabel',
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 26.7,
            align: 'left',
            colorTone: 'custom',
            customColor: '#FFFFFF',
            boxStyle: {
              fill: '#E12D1E',
              radiusPx: 2,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true,
            },
            entrance: 'editorialMaskSlide',
            easing: 'easeOut',
          },
        ],
      },
      {
        id: 'swiss-metric',
        name: 'Columnar KPI Block',
        category: 'hud',
        description: 'Oversized archival metric numeral with hairline-aligned caption.',
        radiusPx: 2,
        slots: ['value', 'label'],
        layers: [
          {
            kind: 'metric',
            name: 'Columnar KPI Block',
            metricValue: '{{value}}',
            metricLabel: '{{label}}',
            fontSizeMu: 10.5,
            widthPct: 41,
            align: 'left',
            colorTone: 'primary',
            entrance: 'editorialMaskSlide',
            easing: 'easeOut',
          },
        ],
      },
      {
        id: 'swiss-status-chip',
        name: 'Spec Index Chip',
        category: 'control',
        description: 'Sharp 2px cobalt (#1D4ED8) spec/index chip with native boxStyle and white ink.',
        radiusPx: 2,
        slots: ['label'],
        layers: [
          {
            kind: 'text',
            name: 'Spec Index Chip',
            text: '{{label}}',
            textRole: 'monoLabel',
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 26.7,
            align: 'left',
            colorTone: 'custom',
            customColor: '#FFFFFF',
            boxStyle: {
              fill: '#1D4ED8',
              radiusPx: 2,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true,
            },
            entrance: 'editorialMaskSlide',
            easing: 'easeOut',
          },
        ],
      },
      {
        id: 'swiss-cta-slab',
        name: 'Brutalist CTA Slab',
        category: 'control',
        description: 'Primary vermilion text button using native boxStyle (no highlightBlock) with 2px corners.',
        radiusPx: 2,
        slots: ['cta'],
        accentFill: true,
        layers: [
          {
            kind: 'text',
            name: 'Brutalist CTA Slab',
            text: '{{cta}}',
            textRole: 'title',
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 26.7,
            align: 'left',
            colorTone: 'custom',
            customColor: '#FFFFFF',
            boxStyle: {
              fill: '#E12D1E',
              radiusPx: 2,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true,
            },
            entrance: 'editorialMaskSlide',
            easing: 'easeOut',
          },
        ],
      },
      {
        id: 'swiss-bar',
        name: 'Tabular Growth Strip',
        category: 'surface',
        description: 'Chromeless 0px-radius BarGrowth strip aligned directly to the 6-column Swiss grid.',
        radiusPx: 0,
        slots: ['heading', 'items'],
        layers: [
          {
            kind: 'widget',
            name: 'Tabular Growth Strip',
            widgetKind: 'BarGrowth',
            cardChrome: 'none',
            widgetCornerRadius: 0,
            widthPct: 41,
            entrance: 'editorialMaskSlide',
            easing: 'easeOut',
          },
        ],
      },
    ]
  ),

  // 2. Kinetic Typography Manifesto (2D)
  makeBuiltinSkill(
    {
      id: 'kinetic-typography-manifesto',
      skillVersion: '2.0',
      name: 'Kinetic Typography Manifesto',
      tagline: 'High-velocity word choreography on obsidian ink with acid-lime accents.',
      dimensionProfile: '2d',
      category: 'editorial',
      autoinvoke: true,
      keywords: ['kinetic', 'typography', 'manifesto', 'bold', 'words', 'launch', 'teaser'],
      fontPairing: {
        display: 'Syne / Space Grotesk',
        body: 'Inter',
        mono: 'IBM Plex Mono',
      },
      motionSignature: {
        entrance: 'wordBlurRise',
        easing: 'springBouncy',
        transitionOut: 'whipPanDirectional',
        staggerSec: 0.05,
      },
      motionDna: {
        easingFamily: 'cubic-bezier(0.2, 0.95, 0.25, 1)',
        staggerCadenceMs: 50,
        overshootRatio: 0.12,
        velocityPeak: 2.35,
        spatialAxes: ['y', 'scale'],
      },
      tasteDials: { motionIntensity: 88, visualDensity: 46, spatialVariance: 60 },
      palette: {
        surface: '#0B0C10',
        card: '#161820',
        ink: '#F8F9FA',
        mutedInk: '#9CA3AF',
        accent: '#C8FF2E',
        secondary: '#38BDF8',
        border: '#2B2F3A',
      },
      variableModes: {
        activeMode: 'dark',
        light: {
          surface: '#F7F8F5',
          card: '#FFFFFF',
          ink: '#0B0C10',
          mutedInk: '#52525B',
          border: '#D4D4D8',
          accent: '#4D7C0F',
        },
        dark: {
          surface: '#0B0C10',
          card: '#161820',
          ink: '#F8F9FA',
          mutedInk: '#9CA3AF',
          border: '#2B2F3A',
          accent: '#C8FF2E',
        },
      },
      backgroundPreset: 'crosshairLedger',
      stageMood: 'obsidianInk',
      antiSlopBans: [
        'No cluttered multi-paragraph blocks — max 7 words per beat',
        'No generic stock icons competing with headline scale',
        'No slow linear fades over 600ms',
      ],
      docPatch: {
        renderMode: '2dMinimal',
        background: {
          family: 'grid',
          preset: 'crosshairLedger',
          stageMood: 'obsidianInk',
          lightingRig: 'flatCatalog',
          textZoneClearMask: true,
        },
        typography: {
          archetype: 'swissKinetic',
          entranceMode: 'wordBlurRise',
        },
        brandKit: {
          id: 'custom',
          name: 'Kinetic Typography Manifesto',
          accent: '#C8FF2E',
          secondary: '#38BDF8',
          inkDark: '#0B0C10',
          inkLight: '#F8F9FA',
          paperWarm: '#F7F8F5',
          stageDark: '#0B0C10',
        },
        audio: { soundPack: 'warmTactile' },
      },
      beatDefaults: {
        childEntrance: 'wordBlurRise',
        transitionOut: 'whipPanDirectional',
        staggerMode: 'staggerCascade',
        staggerStepSec: 0.05,
        camera: { preset: 'frontClean', move: 'static', moveAmount: 0 },
      },
      rules: {
        allowedTransitions: ['whipPanDirectional', 'splitColumnShutter', 'softScaleThrough'],
        forbiddenEntrances: ['dropBounce', 'elasticBounce'],
        loopMotion: 'none',
        particleBurst: 'forbidden',
        shadow: 'none',
        glassmorphic: 'forbidden',
        maxRadiusPx: 8,
        maxLayersPerBeat: 6,
        fontSizeMuScale: [2.8, 4.2, 6.6, 10.5],
        minContrast: { smallText: 4.5, largeText: 3 },
        bannedCopyPhrases: [...STANDARD_BANNED_COPY_PHRASES],
      },
      copyRules: {
        maxHeadlineChars: 36,
        maxBodyChars: 90,
        bannedPhrases: [...STANDARD_BANNED_COPY_PHRASES],
        requireBriefNumbersOnly: true,
      },
      variationKnobs: {
        gridAnchor: 'left',
        accentCarrier: 'numeral',
        ruleWeightPx: 2,
        heroScale: 'oversized',
      },
    },
    [
      {
        id: "kinetic-hero-title",
        name: "Velocity Statement",
        category: "text",
        description: "Oversized velocity lockup: mono kicker over a 9.5mu hero headline with blur-rise entrances.",
        radiusPx: 6,
        slots: [
          "kicker",
          "headline"
        ],
        layers: [
          {
            kind: "text",
            name: "Velocity Kicker",
            text: "{{kicker}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 54,
            align: "left",
            entrance: "wordBlurRise"
          },
          {
            kind: "text",
            name: "Velocity Statement",
            text: "{{headline}}",
            textRole: "hero",
            fontSizeMu: 9.5,
            fontWeight: 800,
            widthPct: 84,
            align: "left",
            entrance: "wordBlurRise"
          }
        ]
      },
      {
        id: "kinetic-feature-card",
        name: "Punchline Frame",
        category: "card",
        description: "Hard-edged pillLine frame with badge/title/body in kinetic cadence entrances.",
        radiusPx: 6,
        slots: [
          "title",
          "body",
          "badge"
        ],
        layers: [
          {
            kind: "shape",
            name: "Punchline Frame",
            shapeKind: "pillLine",
            widthPct: 68,
            fillMode: "solid",
            entrance: "wordStagger"
          },
          {
            kind: "text",
            name: "Punchline Badge",
            text: "{{badge}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 38,
            align: "left",
            entrance: "wordStagger"
          },
          {
            kind: "text",
            name: "Punchline Title",
            text: "{{title}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 60,
            align: "left",
            entrance: "wordStagger"
          },
          {
            kind: "text",
            name: "Punchline Body",
            text: "{{body}}",
            textRole: "caption",
            fontSizeMu: 2.8,
            fontWeight: 500,
            widthPct: 60,
            align: "left",
            entrance: "wordStagger"
          }
        ]
      },
      {
        id: "kinetic-callout-pill",
        name: "Acid Tempo Stamp",
        category: "callout",
        description: "Acid-lime tempo stamp pill, snap-lock entrance.",
        radiusPx: 6,
        slots: [
          "label"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Acid Tempo Stamp",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 44,
            align: "left",
            boxStyle: {
              radiusPx: 6,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "scaleSnapLock"
          }
        ]
      },
      {
        id: "kinetic-metric-stat",
        name: "Impact Counter",
        category: "hud",
        description: "Typewriter-counted impact numeral matched to the manifesto voice.",
        radiusPx: 6,
        slots: [
          "value",
          "label"
        ],
        layers: [
          {
            kind: "metric",
            name: "Impact Counter",
            metricValue: "{{value}}",
            metricLabel: "{{label}}",
            fontSizeMu: 10.5,
            widthPct: 62,
            align: "left",
            entrance: "typewriterCursor"
          }
        ]
      },
      {
        id: "kinetic-status-chip",
        name: "Beat Marker Pill",
        category: "control",
        description: "Focus-dim beat marker chip.",
        radiusPx: 6,
        slots: [
          "label"
        ],
        layers: [
          {
            kind: "text",
            name: "Beat Marker Pill",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 34,
            align: "left",
            boxStyle: {
              radiusPx: 6,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "wordFocusDim"
          }
        ]
      },
      {
        id: "kinetic-action-button",
        name: "Manifesto CTA Bar",
        category: "control",
        description: "Acid CTA bar with pop-spring snap.",
        radiusPx: 6,
        slots: [
          "cta"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Manifesto CTA",
            text: "{{cta}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 42,
            align: "left",
            boxStyle: {
              radiusPx: 6,
              paddingXMu: 1.6,
              paddingYMu: 0.8,
              hugContent: true
            },
            entrance: "popSpring"
          }
        ]
      },
      {
        id: "kinetic-signature-surface",
        name: "Cadence Timeline Surface",
        category: "surface",
        description: "Skill-defining TimelineKeyframes surface, unique to Kinetic.",
        radiusPx: 6,
        slots: [
          "heading",
          "items"
        ],
        layers: [
          {
            kind: "widget",
            name: "Cadence Timeline",
            widgetKind: "TimelineKeyframes",
            widgetCornerRadius: 6,
            widthPct: 78,
            entrance: "slideUp"
          }
        ]
      }
    ]
  ),

  // 3. Tactile SaaS Cursor Demo (2D)
  makeBuiltinSkill(
    {
      id: 'tactile-saas-cursor-demo',
      skillVersion: '2.0',
      name: 'Tactile SaaS Cursor Demo',
      tagline: 'Crisp product walkthrough surfaces with springy cursor clicks and clean UI cards.',
      dimensionProfile: '2d',
      category: 'ui-demo',
      autoinvoke: true,
      keywords: ['saas', 'product', 'demo', 'cursor', 'ui', 'walkthrough', 'software'],
      fontPairing: {
        display: 'Plus Jakarta Sans',
        body: 'Inter',
        mono: 'JetBrains Mono',
      },
      motionSignature: {
        entrance: 'popSpring',
        easing: 'springGentle',
        transitionOut: 'magicMoveMorph',
        staggerSec: 0.08,
      },
      motionDna: {
        easingFamily: 'spring(1, 180, 22)',
        staggerCadenceMs: 80,
        overshootRatio: 0.08,
        velocityPeak: 1.65,
        spatialAxes: ['x', 'y', 'scale'],
      },
      tasteDials: { motionIntensity: 72, visualDensity: 68, spatialVariance: 45 },
      palette: {
        surface: '#F7F8FC',
        card: '#FFFFFF',
        ink: '#0F172A',
        mutedInk: '#64748B',
        accent: '#4F46E5',
        secondary: '#06B6D4',
        border: '#E2E8F0',
      },
      variableModes: {
        activeMode: 'light',
        light: {
          surface: '#F7F8FC',
          card: '#FFFFFF',
          ink: '#0F172A',
          mutedInk: '#64748B',
          border: '#E2E8F0',
          accent: '#4F46E5',
        },
        dark: {
          surface: '#0F111A',
          card: '#181C2A',
          ink: '#F1F5F9',
          mutedInk: '#94A3B8',
          border: '#2B3245',
          accent: '#818CF8',
        },
      },
      backgroundPreset: 'dotMatrixMargin',
      stageMood: 'alabasterGrid',
      antiSlopBans: [
        'No unreadable 8px UI text — keep simulated UI labels >= 14px equivalent',
        'No raw unstyled browser chrome screenshots',
        'No jarring camera cuts during a single cursor click flow',
      ],
      docPatch: {
        renderMode: '2dMinimal',
        background: {
          family: 'grid',
          preset: 'dotMatrixMargin',
          stageMood: 'alabasterGrid',
          lightingRig: 'softboxCyclorama',
          textZoneClearMask: true,
        },
        typography: {
          archetype: 'geometricModern',
          entranceMode: 'scaleSnapLock',
        },
        brandKit: {
          id: 'custom',
          name: 'Tactile SaaS Cursor Demo',
          accent: '#4F46E5',
          secondary: '#06B6D4',
          inkDark: '#0F172A',
          inkLight: '#F1F5F9',
          paperWarm: '#F7F8FC',
          stageDark: '#0F111A',
        },
        audio: { soundPack: 'cleanGlass' },
      },
      beatDefaults: {
        childEntrance: 'popSpring',
        transitionOut: 'magicMoveMorph',
        staggerMode: 'staggerCascade',
        staggerStepSec: 0.08,
        camera: { preset: 'frontClean', move: 'static', moveAmount: 0 },
      },
      rules: {
        allowedTransitions: ['magicMoveMorph', 'softScaleThrough', 'blurCrossfade'],
        forbiddenEntrances: ['dropBounce', 'elasticBounce'],
        loopMotion: 'subtle',
        particleBurst: 'forbidden',
        shadow: 'soft',
        glassmorphic: 'allowed',
        maxRadiusPx: 16,
        maxLayersPerBeat: 8,
        fontSizeMuScale: [2.8, 4.2, 6.6, 10.5],
        minContrast: { smallText: 4.5, largeText: 3 },
        bannedCopyPhrases: [...STANDARD_BANNED_COPY_PHRASES],
      },
      copyRules: {
        maxHeadlineChars: 48,
        maxBodyChars: 120,
        bannedPhrases: [...STANDARD_BANNED_COPY_PHRASES],
        requireBriefNumbersOnly: true,
      },
      variationKnobs: {
        gridAnchor: 'left',
        accentCarrier: 'tag',
        ruleWeightPx: 1,
        heroScale: 'standard',
      },
    },
    [
      {
        id: "saas-hero-title",
        name: "Signature Headline Lockup",
        category: "text",
        description: "Distinctive display lockup with kicker and hero headline in the skill's own entrance and scale.",
        radiusPx: 12,
        slots: [
          "kicker",
          "headline"
        ],
        layers: [
          {
            kind: "text",
            name: "Kicker",
            text: "{{kicker}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 54,
            align: "left",
            entrance: "popSpring"
          },
          {
            kind: "text",
            name: "Headline",
            text: "{{headline}}",
            textRole: "hero",
            fontSizeMu: 6.2,
            fontWeight: 800,
            widthPct: 84,
            align: "left",
            entrance: "popSpring"
          }
        ]
      },
      {
        id: "saas-feature-card",
        name: "Feature Surface Card",
        category: "card",
        description: "Structured frameBox surface (glass) carrying badge, title and body.",
        radiusPx: 12,
        slots: [
          "title",
          "body",
          "badge"
        ],
        layers: [
          {
            kind: "shape",
            name: "Card Frame",
            shapeKind: "frameBox",
            widthPct: 68,
            fillMode: "glass",
            entrance: "elasticPop"
          },
          {
            kind: "text",
            name: "Card Badge",
            text: "{{badge}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 38,
            align: "left",
            entrance: "elasticPop"
          },
          {
            kind: "text",
            name: "Card Title",
            text: "{{title}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 60,
            align: "left",
            entrance: "elasticPop"
          },
          {
            kind: "text",
            name: "Card Body",
            text: "{{body}}",
            textRole: "caption",
            fontSizeMu: 2.8,
            fontWeight: 500,
            widthPct: 60,
            align: "left",
            entrance: "elasticPop"
          }
        ]
      },
      {
        id: "saas-callout-pill",
        name: "Cursor Click Stamp",
        category: "callout",
        description: "Accent-filled annotation pill unique to this skill voice.",
        radiusPx: 12,
        slots: [
          "label"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Cursor Click Stamp",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 44,
            align: "left",
            boxStyle: {
              radiusPx: 12,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "scaleSnapLock"
          }
        ]
      },
      {
        id: "saas-metric-stat",
        name: "Signature Metric Block",
        category: "hud",
        description: "Hero counting metric with caption in this skill's numeral voice.",
        radiusPx: 12,
        slots: [
          "value",
          "label"
        ],
        layers: [
          {
            kind: "metric",
            name: "Signature Metric",
            metricValue: "{{value}}",
            metricLabel: "{{label}}",
            fontSizeMu: 10.5,
            widthPct: 62,
            align: "left",
            entrance: "slideUp"
          }
        ]
      },
      {
        id: "saas-status-chip",
        name: "Status Chip",
        category: "control",
        description: "Hug-content status chip with the skill's corner language.",
        radiusPx: 12,
        slots: [
          "label"
        ],
        layers: [
          {
            kind: "text",
            name: "Status Chip",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 34,
            align: "left",
            boxStyle: {
              radiusPx: 12,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "popSpring"
          }
        ]
      },
      {
        id: "saas-action-button",
        name: "Primary Action",
        category: "control",
        description: "Primary CTA surface in accent fill with readable ink.",
        radiusPx: 12,
        slots: [
          "cta"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Primary Action CTA",
            text: "{{cta}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 42,
            align: "left",
            boxStyle: {
              radiusPx: 12,
              paddingXMu: 1.6,
              paddingYMu: 0.8,
              hugContent: true
            },
            entrance: "slideRight"
          }
        ]
      },
      {
        id: "saas-signature-surface",
        name: "Signature BeforeAfterWipe Surface",
        category: "surface",
        description: "Skill-defining widget: BeforeAfterWipe, unique to this builtin.",
        radiusPx: 12,
        slots: [
          "heading",
          "items"
        ],
        layers: [
          {
            kind: "widget",
            name: "Signature BeforeAfterWipe",
            widgetKind: "BeforeAfterWipe",
            widgetCornerRadius: 12,
            widthPct: 78,
            entrance: "focusPull"
          }
        ]
      }
    ]
  ),

  // 4. Editorial Data Storytelling (2D)
  makeBuiltinSkill(
    {
      id: 'editorial-data-storytelling',
      skillVersion: '2.0',
      name: 'Editorial Data Storytelling',
      tagline: 'NYT / Economist-grade charts, calm ivory stock, cobalt & terracotta emphasis.',
      dimensionProfile: '2d',
      category: 'editorial',
      autoinvoke: true,
      keywords: ['data', 'charts', 'journalism', 'report', 'finance', 'statistics', 'editorial'],
      fontPairing: {
        display: 'Newsreader / Georgia',
        body: 'Inter',
        mono: 'IBM Plex Mono',
      },
      motionSignature: {
        entrance: 'slideUp',
        easing: 'easeOut',
        transitionOut: 'verticalEditorialPush',
        staggerSec: 0.09,
      },
      motionDna: {
        easingFamily: 'cubic-bezier(0.22, 1, 0.36, 1)',
        staggerCadenceMs: 90,
        overshootRatio: 0.0,
        velocityPeak: 1.35,
        spatialAxes: ['y'],
      },
      tasteDials: { motionIntensity: 48, visualDensity: 72, spatialVariance: 24 },
      palette: {
        surface: '#FAF7F0',
        card: '#FFFFFF',
        ink: '#1C1917',
        mutedInk: '#6B6560',
        accent: '#1D4ED8',
        secondary: '#C2410C',
        border: '#E5DFD3',
      },
      variableModes: {
        activeMode: 'light',
        light: {
          surface: '#FAF7F0',
          card: '#FFFFFF',
          ink: '#1C1917',
          mutedInk: '#6B6560',
          border: '#E5DFD3',
          accent: '#1D4ED8',
        },
        dark: {
          surface: '#161513',
          card: '#211F1C',
          ink: '#F5F2EB',
          mutedInk: '#A8A29E',
          border: '#36322D',
          accent: '#60A5FA',
        },
      },
      backgroundPreset: 'warmPaperClassic',
      stageMood: 'editorialIvory',
      antiSlopBans: [
        'No 3D pie charts or rainbow 8-color palettes',
        'No decorative particle bursts behind financial numbers',
        'Always pair every stat with a clear source/unit subtitle',
      ],
      docPatch: {
        renderMode: '2dMinimal',
        background: {
          family: 'materialStock',
          preset: 'warmPaperClassic',
          stageMood: 'editorialIvory',
          lightingRig: 'flatCatalog',
          textZoneClearMask: true,
        },
        typography: {
          archetype: 'editorialAuthority',
          entranceMode: 'editorialMaskSlide',
        },
        brandKit: {
          id: 'custom',
          name: 'Editorial Data Storytelling',
          accent: '#1D4ED8',
          secondary: '#C2410C',
          inkDark: '#1C1917',
          inkLight: '#F5F2EB',
          paperWarm: '#FAF7F0',
          stageDark: '#161513',
        },
        audio: { soundPack: 'editorialAnalog' },
      },
      beatDefaults: {
        childEntrance: 'slideUp',
        transitionOut: 'verticalEditorialPush',
        staggerMode: 'staggerCascade',
        staggerStepSec: 0.09,
        camera: { preset: 'frontClean', move: 'static', moveAmount: 0 },
      },
      rules: {
        allowedTransitions: ['verticalEditorialPush', 'baselineMaskWipe', 'blurCrossfade'],
        forbiddenEntrances: ['popSpring', 'elasticPop', 'dropBounce', 'elasticBounce'],
        loopMotion: 'none',
        particleBurst: 'forbidden',
        shadow: 'none',
        glassmorphic: 'forbidden',
        maxRadiusPx: 6,
        maxLayersPerBeat: 7,
        fontSizeMuScale: [2.8, 4.2, 6.6, 10.5],
        minContrast: { smallText: 4.5, largeText: 3 },
        bannedCopyPhrases: [...STANDARD_BANNED_COPY_PHRASES],
      },
      copyRules: {
        maxHeadlineChars: 48,
        maxBodyChars: 120,
        bannedPhrases: [...STANDARD_BANNED_COPY_PHRASES],
        requireBriefNumbersOnly: true,
      },
      variationKnobs: {
        gridAnchor: 'left',
        accentCarrier: 'rule',
        ruleWeightPx: 1,
        heroScale: 'standard',
      },
    },
    [
      {
        id: "data-hero-title",
        name: "Signature Headline Lockup",
        category: "text",
        description: "Distinctive display lockup with kicker and hero headline in the skill's own entrance and scale.",
        radiusPx: 4,
        slots: [
          "kicker",
          "headline"
        ],
        layers: [
          {
            kind: "text",
            name: "Kicker",
            text: "{{kicker}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 54,
            align: "left",
            entrance: "slideUp"
          },
          {
            kind: "text",
            name: "Headline",
            text: "{{headline}}",
            textRole: "hero",
            fontSizeMu: 6.0,
            fontWeight: 800,
            widthPct: 84,
            align: "left",
            entrance: "slideUp"
          }
        ]
      },
      {
        id: "data-feature-card",
        name: "Feature Surface Card",
        category: "card",
        description: "Structured highlightBlock surface (solid) carrying badge, title and body.",
        radiusPx: 4,
        slots: [
          "title",
          "body",
          "badge"
        ],
        layers: [
          {
            kind: "shape",
            name: "Card Frame",
            shapeKind: "highlightBlock",
            widthPct: 68,
            fillMode: "solid",
            entrance: "editorialMaskSlide"
          },
          {
            kind: "text",
            name: "Card Badge",
            text: "{{badge}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 38,
            align: "left",
            entrance: "editorialMaskSlide"
          },
          {
            kind: "text",
            name: "Card Title",
            text: "{{title}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 60,
            align: "left",
            entrance: "editorialMaskSlide"
          },
          {
            kind: "text",
            name: "Card Body",
            text: "{{body}}",
            textRole: "caption",
            fontSizeMu: 2.8,
            fontWeight: 500,
            widthPct: 60,
            align: "left",
            entrance: "editorialMaskSlide"
          }
        ]
      },
      {
        id: "data-callout-pill",
        name: "Finding Marker",
        category: "callout",
        description: "Accent-filled annotation pill unique to this skill voice.",
        radiusPx: 4,
        slots: [
          "label"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Finding Marker",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 44,
            align: "left",
            boxStyle: {
              radiusPx: 4,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "highlightSweep"
          }
        ]
      },
      {
        id: "data-metric-stat",
        name: "Signature Metric Block",
        category: "hud",
        description: "Hero counting metric with caption in this skill's numeral voice.",
        radiusPx: 4,
        slots: [
          "value",
          "label"
        ],
        layers: [
          {
            kind: "metric",
            name: "Signature Metric",
            metricValue: "{{value}}",
            metricLabel: "{{label}}",
            fontSizeMu: 10.5,
            widthPct: 62,
            align: "left",
            entrance: "wordBlurRise"
          }
        ]
      },
      {
        id: "data-status-chip",
        name: "Status Chip",
        category: "control",
        description: "Hug-content status chip with the skill's corner language.",
        radiusPx: 4,
        slots: [
          "label"
        ],
        layers: [
          {
            kind: "text",
            name: "Status Chip",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 34,
            align: "left",
            boxStyle: {
              radiusPx: 4,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "slideLeft"
          }
        ]
      },
      {
        id: "data-action-button",
        name: "Primary Action",
        category: "control",
        description: "Primary CTA surface in accent fill with readable ink.",
        radiusPx: 4,
        slots: [
          "cta"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Primary Action CTA",
            text: "{{cta}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 42,
            align: "left",
            boxStyle: {
              radiusPx: 4,
              paddingXMu: 1.6,
              paddingYMu: 0.8,
              hugContent: true
            },
            entrance: "scaleSnapLock"
          }
        ]
      },
      {
        id: "data-signature-surface",
        name: "Signature DonutRingChart Surface",
        category: "surface",
        description: "Skill-defining widget: DonutRingChart, unique to this builtin.",
        radiusPx: 4,
        slots: [
          "heading",
          "items"
        ],
        layers: [
          {
            kind: "widget",
            name: "Signature DonutRingChart",
            widgetKind: "DonutRingChart",
            widgetCornerRadius: 4,
            widthPct: 78,
            entrance: "wordStagger"
          }
        ]
      }
    ]
  ),

  // 5. Hand-Crafted Sketch Boil (2D)
  makeBuiltinSkill(
    {
      id: 'hand-crafted-sketch-boil',
      skillVersion: '2.0',
      name: 'Hand-Crafted Sketch Boil',
      tagline: 'Warm cotton rag paper, tactile ink outlines, 12fps posterized studio charm.',
      dimensionProfile: '2d',
      category: 'editorial',
      autoinvoke: false,
      keywords: ['sketch', 'handcrafted', 'paper', 'boil', 'illustration', 'analog', 'craft'],
      fontPairing: {
        display: 'Fraunces / Playfair Display',
        body: 'DM Sans',
        mono: 'Space Mono',
      },
      motionSignature: {
        entrance: 'scaleSnapLock',
        easing: 'springBouncy',
        transitionOut: 'baselineMaskWipe',
        staggerSec: 0.1,
      },
      motionDna: {
        easingFamily: 'steps(12) + spring(1, 150, 18)',
        staggerCadenceMs: 100,
        overshootRatio: 0.14,
        velocityPeak: 1.5,
        spatialAxes: ['x', 'y', 'rot'],
      },
      tasteDials: { motionIntensity: 62, visualDensity: 58, spatialVariance: 52 },
      palette: {
        surface: '#F6EFE2',
        card: '#FFFDF8',
        ink: '#231F20',
        mutedInk: '#6B6258',
        accent: '#D97706',
        secondary: '#0F766E',
        border: '#D7CBB8',
      },
      variableModes: {
        activeMode: 'light',
        light: {
          surface: '#F6EFE2',
          card: '#FFFDF8',
          ink: '#231F20',
          mutedInk: '#6B6258',
          border: '#D7CBB8',
          accent: '#D97706',
        },
        dark: {
          surface: '#1D1A16',
          card: '#29241E',
          ink: '#F8F1E5',
          mutedInk: '#B8AD9E',
          border: '#423A30',
          accent: '#F59E0B',
        },
      },
      backgroundPreset: 'cottonRagWatercolor',
      stageMood: 'warmPaper',
      antiSlopBans: [
        'No sterile glossy SaaS glassmorphism',
        'No cold pure-black #000000 or pure-white #FFFFFF surfaces',
        'Keep line weights organic and consistent across callouts',
      ],
      docPatch: {
        renderMode: '2dMinimal',
        background: {
          family: 'materialStock',
          preset: 'cottonRagWatercolor',
          stageMood: 'warmPaper',
          lightingRig: 'flatCatalog',
          textZoneClearMask: true,
        },
        typography: {
          archetype: 'humanistCreator',
          entranceMode: 'scaleSnapLock',
        },
        brandKit: {
          id: 'custom',
          name: 'Hand-Crafted Sketch Boil',
          accent: '#D97706',
          secondary: '#0F766E',
          inkDark: '#231F20',
          inkLight: '#F8F1E5',
          paperWarm: '#F6EFE2',
          stageDark: '#1D1A16',
        },
        audio: { soundPack: 'warmTactile' },
      },
      beatDefaults: {
        childEntrance: 'scaleSnapLock',
        transitionOut: 'baselineMaskWipe',
        staggerMode: 'staggerCascade',
        staggerStepSec: 0.1,
        camera: { preset: 'frontClean', move: 'static', moveAmount: 0 },
      },
      rules: {
        allowedTransitions: ['baselineMaskWipe', 'verticalEditorialPush', 'blurCrossfade'],
        forbiddenEntrances: ['scrambleDecode'],
        loopMotion: 'subtle',
        particleBurst: 'forbidden',
        shadow: 'hard',
        glassmorphic: 'forbidden',
        maxRadiusPx: 12,
        maxLayersPerBeat: 7,
        fontSizeMuScale: [2.8, 4.2, 6.6, 10.5],
        minContrast: { smallText: 4.5, largeText: 3 },
        bannedCopyPhrases: [...STANDARD_BANNED_COPY_PHRASES],
      },
      copyRules: {
        maxHeadlineChars: 44,
        maxBodyChars: 110,
        bannedPhrases: [...STANDARD_BANNED_COPY_PHRASES],
        requireBriefNumbersOnly: true,
      },
      variationKnobs: {
        gridAnchor: 'left',
        accentCarrier: 'rule',
        ruleWeightPx: 2,
        heroScale: 'standard',
      },
    },
    [
      {
        id: "sketch-hero-title",
        name: "Signature Headline Lockup",
        category: "text",
        description: "Distinctive display lockup with kicker and hero headline in the skill's own entrance and scale.",
        radiusPx: 10,
        slots: [
          "kicker",
          "headline"
        ],
        layers: [
          {
            kind: "text",
            name: "Kicker",
            text: "{{kicker}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 54,
            align: "center",
            entrance: "scaleSnapLock"
          },
          {
            kind: "text",
            name: "Headline",
            text: "{{headline}}",
            textRole: "hero",
            fontSizeMu: 6.4,
            fontWeight: 800,
            widthPct: 84,
            align: "center",
            entrance: "scaleSnapLock"
          }
        ]
      },
      {
        id: "sketch-feature-card",
        name: "Feature Surface Card",
        category: "card",
        description: "Structured frameBox surface (outline) carrying badge, title and body.",
        radiusPx: 10,
        slots: [
          "title",
          "body",
          "badge"
        ],
        layers: [
          {
            kind: "shape",
            name: "Card Frame",
            shapeKind: "frameBox",
            widthPct: 68,
            fillMode: "outline",
            entrance: "popSpring"
          },
          {
            kind: "text",
            name: "Card Badge",
            text: "{{badge}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 38,
            align: "center",
            entrance: "popSpring"
          },
          {
            kind: "text",
            name: "Card Title",
            text: "{{title}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 60,
            align: "center",
            entrance: "popSpring"
          },
          {
            kind: "text",
            name: "Card Body",
            text: "{{body}}",
            textRole: "caption",
            fontSizeMu: 2.8,
            fontWeight: 500,
            widthPct: 60,
            align: "center",
            entrance: "popSpring"
          }
        ]
      },
      {
        id: "sketch-callout-pill",
        name: "Pencil Margin Note",
        category: "callout",
        description: "Accent-filled annotation pill unique to this skill voice.",
        radiusPx: 10,
        slots: [
          "label"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Pencil Margin Note",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 44,
            align: "center",
            boxStyle: {
              radiusPx: 10,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "letterWave"
          }
        ]
      },
      {
        id: "sketch-metric-stat",
        name: "Signature Metric Block",
        category: "hud",
        description: "Hero counting metric with caption in this skill's numeral voice.",
        radiusPx: 10,
        slots: [
          "value",
          "label"
        ],
        layers: [
          {
            kind: "metric",
            name: "Signature Metric",
            metricValue: "{{value}}",
            metricLabel: "{{label}}",
            fontSizeMu: 10.5,
            widthPct: 62,
            align: "center",
            entrance: "scrambleDecode"
          }
        ]
      },
      {
        id: "sketch-status-chip",
        name: "Status Chip",
        category: "control",
        description: "Hug-content status chip with the skill's corner language.",
        radiusPx: 10,
        slots: [
          "label"
        ],
        layers: [
          {
            kind: "text",
            name: "Status Chip",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 34,
            align: "center",
            boxStyle: {
              radiusPx: 10,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "wordBlurRise"
          }
        ]
      },
      {
        id: "sketch-action-button",
        name: "Primary Action",
        category: "control",
        description: "Primary CTA surface in accent fill with readable ink.",
        radiusPx: 10,
        slots: [
          "cta"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Primary Action CTA",
            text: "{{cta}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 42,
            align: "center",
            boxStyle: {
              radiusPx: 10,
              paddingXMu: 1.6,
              paddingYMu: 0.8,
              hugContent: true
            },
            entrance: "slideDown"
          }
        ]
      },
      {
        id: "sketch-signature-surface",
        name: "Signature StaggerBars Surface",
        category: "surface",
        description: "Skill-defining widget: StaggerBars, unique to this builtin.",
        radiusPx: 10,
        slots: [
          "heading",
          "items"
        ],
        layers: [
          {
            kind: "widget",
            name: "Signature StaggerBars",
            widgetKind: "StaggerBars",
            widgetCornerRadius: 10,
            widthPct: 78,
            entrance: "wordStagger"
          }
        ]
      }
    ]
  ),

  // 6. Vox Documentary Explainer (2D)
  makeBuiltinSkill(
    {
      id: 'vox-documentary-explainer',
      skillVersion: '2.0',
      name: 'Vox Documentary Explainer',
      tagline: 'Punchy mustard highlights, risograph texture, map/timeline storytelling.',
      dimensionProfile: '2d',
      category: 'editorial',
      autoinvoke: true,
      keywords: ['vox', 'documentary', 'explainer', 'youtube', 'essay', 'highlight', 'journalism'],
      fontPairing: {
        display: 'Oswald / Space Grotesk',
        body: 'Inter',
        mono: 'IBM Plex Mono',
      },
      motionSignature: {
        entrance: 'highlightSweep',
        easing: 'overshootSnap',
        transitionOut: 'blurCrossfade',
        staggerSec: 0.07,
      },
      motionDna: {
        easingFamily: 'cubic-bezier(0.25, 1, 0.5, 1)',
        staggerCadenceMs: 70,
        overshootRatio: 0.06,
        velocityPeak: 1.75,
        spatialAxes: ['x', 'y'],
      },
      tasteDials: { motionIntensity: 74, visualDensity: 66, spatialVariance: 44 },
      palette: {
        surface: '#F4EFE6',
        card: '#FFFFFF',
        ink: '#171717',
        mutedInk: '#525252',
        accent: '#EAB308',
        secondary: '#0284C7',
        border: '#D4CEC3',
      },
      variableModes: {
        activeMode: 'light',
        light: {
          surface: '#F4EFE6',
          card: '#FFFFFF',
          ink: '#171717',
          mutedInk: '#525252',
          border: '#D4CEC3',
          accent: '#EAB308',
        },
        dark: {
          surface: '#141414',
          card: '#202020',
          ink: '#F5F5F5',
          mutedInk: '#A3A3A3',
          border: '#333333',
          accent: '#FACC15',
        },
      },
      backgroundPreset: 'risographPrint',
      stageMood: 'editorialIvory',
      antiSlopBans: [
        'No vague buzzwords without visual evidence',
        'No unanchored floating text without highlighter or rule',
        'Keep beat duration aligned to spoken narration cadence',
      ],
      docPatch: {
        renderMode: '2dMinimal',
        background: {
          family: 'materialStock',
          preset: 'risographPrint',
          stageMood: 'editorialIvory',
          lightingRig: 'flatCatalog',
          textZoneClearMask: true,
        },
        typography: {
          archetype: 'editorialAuthority',
          entranceMode: 'editorialMaskSlide',
        },
        brandKit: {
          id: 'custom',
          name: 'Vox Documentary Explainer',
          accent: '#EAB308',
          secondary: '#0284C7',
          inkDark: '#171717',
          inkLight: '#F5F5F5',
          paperWarm: '#F4EFE6',
          stageDark: '#141414',
        },
        audio: { soundPack: 'editorialAnalog' },
      },
      beatDefaults: {
        childEntrance: 'highlightSweep',
        transitionOut: 'blurCrossfade',
        staggerMode: 'staggerCascade',
        staggerStepSec: 0.07,
        camera: { preset: 'frontClean', move: 'static', moveAmount: 0 },
      },
      rules: {
        allowedTransitions: ['blurCrossfade', 'verticalEditorialPush', 'baselineMaskWipe'],
        forbiddenEntrances: ['elasticPop', 'dropBounce', 'elasticBounce'],
        loopMotion: 'none',
        particleBurst: 'forbidden',
        shadow: 'none',
        glassmorphic: 'forbidden',
        maxRadiusPx: 6,
        maxLayersPerBeat: 7,
        fontSizeMuScale: [2.8, 4.2, 6.6, 10.5],
        minContrast: { smallText: 4.5, largeText: 3 },
        bannedCopyPhrases: [...STANDARD_BANNED_COPY_PHRASES],
      },
      copyRules: {
        maxHeadlineChars: 48,
        maxBodyChars: 120,
        bannedPhrases: [...STANDARD_BANNED_COPY_PHRASES],
        requireBriefNumbersOnly: true,
      },
      variationKnobs: {
        gridAnchor: 'left',
        accentCarrier: 'tag',
        ruleWeightPx: 2,
        heroScale: 'standard',
      },
    },
    [
      {
        id: "vox-hero-title",
        name: "Signature Headline Lockup",
        category: "text",
        description: "Distinctive display lockup with kicker and hero headline in the skill's own entrance and scale.",
        radiusPx: 4,
        slots: [
          "kicker",
          "headline"
        ],
        layers: [
          {
            kind: "text",
            name: "Kicker",
            text: "{{kicker}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 54,
            align: "left",
            entrance: "highlightSweep"
          },
          {
            kind: "text",
            name: "Headline",
            text: "{{headline}}",
            textRole: "hero",
            fontSizeMu: 6.6,
            fontWeight: 800,
            widthPct: 84,
            align: "left",
            entrance: "highlightSweep"
          }
        ]
      },
      {
        id: "vox-feature-card",
        name: "Feature Surface Card",
        category: "card",
        description: "Structured highlightBlock surface (solid) carrying badge, title and body.",
        radiusPx: 4,
        slots: [
          "title",
          "body",
          "badge"
        ],
        layers: [
          {
            kind: "shape",
            name: "Card Frame",
            shapeKind: "highlightBlock",
            widthPct: 68,
            fillMode: "solid",
            entrance: "slideLeft"
          },
          {
            kind: "text",
            name: "Card Badge",
            text: "{{badge}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 38,
            align: "left",
            entrance: "slideLeft"
          },
          {
            kind: "text",
            name: "Card Title",
            text: "{{title}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 60,
            align: "left",
            entrance: "slideLeft"
          },
          {
            kind: "text",
            name: "Card Body",
            text: "{{body}}",
            textRole: "caption",
            fontSizeMu: 2.8,
            fontWeight: 500,
            widthPct: 60,
            align: "left",
            entrance: "slideLeft"
          }
        ]
      },
      {
        id: "vox-callout-pill",
        name: "Explainer Highlight",
        category: "callout",
        description: "Accent-filled annotation pill unique to this skill voice.",
        radiusPx: 4,
        slots: [
          "label"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Explainer Highlight",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 44,
            align: "left",
            boxStyle: {
              radiusPx: 4,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "editorialMaskSlide"
          }
        ]
      },
      {
        id: "vox-metric-stat",
        name: "Signature Metric Block",
        category: "hud",
        description: "Hero counting metric with caption in this skill's numeral voice.",
        radiusPx: 4,
        slots: [
          "value",
          "label"
        ],
        layers: [
          {
            kind: "metric",
            name: "Signature Metric",
            metricValue: "{{value}}",
            metricLabel: "{{label}}",
            fontSizeMu: 10.5,
            widthPct: 62,
            align: "left",
            entrance: "wordBlurRise"
          }
        ]
      },
      {
        id: "vox-status-chip",
        name: "Status Chip",
        category: "control",
        description: "Hug-content status chip with the skill's corner language.",
        radiusPx: 4,
        slots: [
          "label"
        ],
        layers: [
          {
            kind: "text",
            name: "Status Chip",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 34,
            align: "left",
            boxStyle: {
              radiusPx: 4,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "scaleSnapLock"
          }
        ]
      },
      {
        id: "vox-action-button",
        name: "Primary Action",
        category: "control",
        description: "Primary CTA surface in accent fill with readable ink.",
        radiusPx: 4,
        slots: [
          "cta"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Primary Action CTA",
            text: "{{cta}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 42,
            align: "left",
            boxStyle: {
              radiusPx: 4,
              paddingXMu: 1.6,
              paddingYMu: 0.8,
              hugContent: true
            },
            entrance: "slideUp"
          }
        ]
      },
      {
        id: "vox-signature-surface",
        name: "Signature TabIndicator Surface",
        category: "surface",
        description: "Skill-defining widget: TabIndicator, unique to this builtin.",
        radiusPx: 4,
        slots: [
          "heading",
          "items"
        ],
        layers: [
          {
            kind: "widget",
            name: "Signature TabIndicator",
            widgetKind: "TabIndicator",
            widgetCornerRadius: 4,
            widthPct: 78,
            entrance: "focusPull"
          }
        ]
      }
    ]
  ),

  // 7. Anime Cel Motion Poster (2D)
  makeBuiltinSkill(
    {
      id: 'anime-cel-motion-poster',
      skillVersion: '2.0',
      name: 'Anime Cel Motion Poster',
      tagline: 'Halftone print energy, hard ink drop-shadows, high-contrast crimson & cyan.',
      dimensionProfile: '2d',
      category: 'editorial',
      autoinvoke: false,
      keywords: ['anime', 'cel', 'poster', 'manga', 'halftone', 'bold', 'cyber'],
      fontPairing: {
        display: 'Archivo Black / Impact',
        body: 'Space Grotesk',
        mono: 'JetBrains Mono',
      },
      motionSignature: {
        entrance: 'scaleSnapLock',
        easing: 'overshootSnap',
        transitionOut: 'whipPanDirectional',
        staggerSec: 0.05,
      },
      motionDna: {
        easingFamily: 'cubic-bezier(0.12, 0.98, 0.2, 1)',
        staggerCadenceMs: 50,
        overshootRatio: 0.16,
        velocityPeak: 2.5,
        spatialAxes: ['x', 'y', 'scale', 'rot'],
      },
      tasteDials: { motionIntensity: 92, visualDensity: 70, spatialVariance: 74 },
      palette: {
        surface: '#0C1021',
        card: '#151B36',
        ink: '#F8FAFC',
        mutedInk: '#94A3B8',
        accent: '#F43F5E',
        secondary: '#22D3EE',
        border: '#334155',
      },
      variableModes: {
        activeMode: 'dark',
        light: {
          surface: '#FFF7F2',
          card: '#FFFFFF',
          ink: '#0F172A',
          mutedInk: '#475569',
          border: '#1E293B',
          accent: '#E11D48',
        },
        dark: {
          surface: '#0C1021',
          card: '#151B36',
          ink: '#F8FAFC',
          mutedInk: '#94A3B8',
          border: '#334155',
          accent: '#F43F5E',
        },
      },
      backgroundPreset: 'halftoneScreen',
      stageMood: 'midnightNavy',
      antiSlopBans: [
        'No soft blurred drop shadows — use crisp cel borders',
        'No timid 300ms ease-in-out slides — snap into frame',
        'Keep typography bold and high contrast against halftone grounds',
      ],
      docPatch: {
        renderMode: '2dMinimal',
        background: {
          family: 'shader',
          preset: 'halftoneScreen',
          stageMood: 'midnightNavy',
          lightingRig: 'flatCatalog',
          textZoneClearMask: true,
        },
        typography: {
          archetype: 'swissKinetic',
          entranceMode: 'scaleSnapLock',
        },
        brandKit: {
          id: 'custom',
          name: 'Anime Cel Motion Poster',
          accent: '#F43F5E',
          secondary: '#22D3EE',
          inkDark: '#0F172A',
          inkLight: '#F8FAFC',
          paperWarm: '#FFF7F2',
          stageDark: '#0C1021',
        },
        audio: { soundPack: 'warmTactile' },
      },
      beatDefaults: {
        childEntrance: 'scaleSnapLock',
        transitionOut: 'whipPanDirectional',
        staggerMode: 'staggerCascade',
        staggerStepSec: 0.05,
        camera: { preset: 'frontClean', move: 'static', moveAmount: 0 },
      },
      rules: {
        allowedTransitions: ['whipPanDirectional', 'splitColumnShutter', 'softScaleThrough'],
        forbiddenEntrances: ['wordBlurRise', 'focusPull'],
        loopMotion: 'subtle',
        particleBurst: 'allowed',
        shadow: 'hard',
        glassmorphic: 'forbidden',
        maxRadiusPx: 4,
        maxLayersPerBeat: 7,
        fontSizeMuScale: [2.8, 4.2, 6.6, 10.5],
        minContrast: { smallText: 4.5, largeText: 3 },
        bannedCopyPhrases: [...STANDARD_BANNED_COPY_PHRASES],
      },
      copyRules: {
        maxHeadlineChars: 34,
        maxBodyChars: 90,
        bannedPhrases: [...STANDARD_BANNED_COPY_PHRASES],
        requireBriefNumbersOnly: true,
      },
      variationKnobs: {
        gridAnchor: 'left',
        accentCarrier: 'numeral',
        ruleWeightPx: 3,
        heroScale: 'oversized',
      },
    },
    [
      {
        id: "anime-hero-title",
        name: "Signature Headline Lockup",
        category: "text",
        description: "Distinctive display lockup with kicker and hero headline in the skill's own entrance and scale.",
        radiusPx: 2,
        slots: [
          "kicker",
          "headline"
        ],
        layers: [
          {
            kind: "text",
            name: "Kicker",
            text: "{{kicker}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 54,
            align: "center",
            entrance: "scaleSnapLock"
          },
          {
            kind: "text",
            name: "Headline",
            text: "{{headline}}",
            textRole: "hero",
            fontSizeMu: 8.8,
            fontWeight: 800,
            widthPct: 84,
            align: "center",
            entrance: "scaleSnapLock"
          }
        ]
      },
      {
        id: "anime-feature-card",
        name: "Feature Surface Card",
        category: "card",
        description: "Structured crosshair surface (solid) carrying badge, title and body.",
        radiusPx: 2,
        slots: [
          "title",
          "body",
          "badge"
        ],
        layers: [
          {
            kind: "shape",
            name: "Card Frame",
            shapeKind: "crosshair",
            widthPct: 68,
            fillMode: "solid",
            entrance: "elasticPop"
          },
          {
            kind: "text",
            name: "Card Badge",
            text: "{{badge}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 38,
            align: "center",
            entrance: "elasticPop"
          },
          {
            kind: "text",
            name: "Card Title",
            text: "{{title}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 60,
            align: "center",
            entrance: "elasticPop"
          },
          {
            kind: "text",
            name: "Card Body",
            text: "{{body}}",
            textRole: "caption",
            fontSizeMu: 2.8,
            fontWeight: 500,
            widthPct: 60,
            align: "center",
            entrance: "elasticPop"
          }
        ]
      },
      {
        id: "anime-callout-pill",
        name: "Speed-Line Burst Tag",
        category: "callout",
        description: "Accent-filled annotation pill unique to this skill voice.",
        radiusPx: 2,
        slots: [
          "label"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Speed-Line Burst Tag",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 44,
            align: "center",
            boxStyle: {
              radiusPx: 2,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "dropBounce"
          }
        ]
      },
      {
        id: "anime-metric-stat",
        name: "Signature Metric Block",
        category: "hud",
        description: "Hero counting metric with caption in this skill's numeral voice.",
        radiusPx: 2,
        slots: [
          "value",
          "label"
        ],
        layers: [
          {
            kind: "metric",
            name: "Signature Metric",
            metricValue: "{{value}}",
            metricLabel: "{{label}}",
            fontSizeMu: 10.5,
            widthPct: 62,
            align: "center",
            entrance: "popSpring"
          }
        ]
      },
      {
        id: "anime-status-chip",
        name: "Status Chip",
        category: "control",
        description: "Hug-content status chip with the skill's corner language.",
        radiusPx: 2,
        slots: [
          "label"
        ],
        layers: [
          {
            kind: "text",
            name: "Status Chip",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 34,
            align: "center",
            boxStyle: {
              radiusPx: 2,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "focusPull"
          }
        ]
      },
      {
        id: "anime-action-button",
        name: "Primary Action",
        category: "control",
        description: "Primary CTA surface in accent fill with readable ink.",
        radiusPx: 2,
        slots: [
          "cta"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Primary Action CTA",
            text: "{{cta}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 42,
            align: "center",
            boxStyle: {
              radiusPx: 2,
              paddingXMu: 1.6,
              paddingYMu: 0.8,
              hugContent: true
            },
            entrance: "wordStagger"
          }
        ]
      },
      {
        id: "anime-signature-surface",
        name: "Signature CountdownTimer Surface",
        category: "surface",
        description: "Skill-defining widget: CountdownTimer, unique to this builtin.",
        radiusPx: 2,
        slots: [
          "heading",
          "items"
        ],
        layers: [
          {
            kind: "widget",
            name: "Signature CountdownTimer",
            widgetKind: "CountdownTimer",
            widgetCornerRadius: 2,
            widthPct: 78,
            entrance: "scrambleDecode"
          }
        ]
      }
    ]
  ),

  // 8. Editorial Daylight Glass (2D+3D)
  makeBuiltinSkill(
    {
      id: 'editorial-daylight-glass',
      skillVersion: '2.0',
      name: 'Editorial Daylight Glass',
      tagline: 'Sunlit architectural studio cyclorama with fluted glass refraction and airy typography.',
      dimensionProfile: '2d+3d',
      category: 'cinema-3d',
      autoinvoke: true,
      keywords: ['daylight', 'glass', '3d', 'frosted', 'apple', 'clean', 'spatial', 'hybrid'],
      fontPairing: {
        display: 'SF Pro Display / Inter',
        body: 'Inter',
        mono: 'SF Mono / JetBrains Mono',
      },
      motionSignature: {
        entrance: 'focusPull',
        easing: 'springGentle',
        transitionOut: 'focusRackDissolve',
        staggerSec: 0.08,
      },
      motionDna: {
        easingFamily: 'cubic-bezier(0.22, 1, 0.36, 1)',
        staggerCadenceMs: 80,
        overshootRatio: 0.03,
        velocityPeak: 1.45,
        spatialAxes: ['y', 'z', 'scale'],
      },
      tasteDials: { motionIntensity: 58, visualDensity: 50, spatialVariance: 64 },
      palette: {
        surface: '#F3F6FA',
        card: '#FFFFFF',
        ink: '#0F172A',
        mutedInk: '#64748B',
        accent: '#0284C7',
        secondary: '#6366F1',
        border: '#DCE4EE',
      },
      variableModes: {
        activeMode: 'light',
        light: {
          surface: '#F3F6FA',
          card: '#FFFFFF',
          ink: '#0F172A',
          mutedInk: '#64748B',
          border: '#DCE4EE',
          accent: '#0284C7',
        },
        dark: {
          surface: '#0E141F',
          card: '#161F30',
          ink: '#F1F5F9',
          mutedInk: '#94A3B8',
          border: '#28364F',
          accent: '#38BDF8',
        },
      },
      backgroundPreset: 'flutedGlassRefraction',
      stageMood: 'studioCycloramaWhite',
      antiSlopBans: [
        'No dark cyberpunk neon on daylight glass compositions',
        'No over-saturated plastic primitives — stick to fresnelGlass / frostedGlass',
        'Keep 3D spin slow and architectural (< 0.25 rad/s)',
      ],
      docPatch: {
        renderMode: 'hybridCinema',
        background: {
          family: 'shader',
          preset: 'flutedGlassRefraction',
          stageMood: 'studioCycloramaWhite',
          lightingRig: 'softboxCyclorama',
          textZoneClearMask: true,
        },
        typography: {
          archetype: 'precisionGrotesk',
          entranceMode: 'focusPull',
        },
        brandKit: {
          id: 'custom',
          name: 'Editorial Daylight Glass',
          accent: '#0284C7',
          secondary: '#6366F1',
          inkDark: '#0F172A',
          inkLight: '#F1F5F9',
          paperWarm: '#F3F6FA',
          stageDark: '#0E141F',
        },
        audio: { soundPack: 'cleanGlass' },
      },
      beatDefaults: {
        childEntrance: 'focusPull',
        transitionOut: 'focusRackDissolve',
        staggerMode: 'staggerCascade',
        staggerStepSec: 0.08,
        camera: { preset: 'gentleDrift', move: 'static', moveAmount: 0 },
      },
      rules: {
        allowedTransitions: ['focusRackDissolve', 'blurCrossfade', 'softScaleThrough'],
        forbiddenEntrances: ['dropBounce', 'elasticBounce', 'scrambleDecode'],
        loopMotion: 'subtle',
        particleBurst: 'forbidden',
        shadow: 'soft',
        glassmorphic: 'allowed',
        maxRadiusPx: 24,
        maxLayersPerBeat: 7,
        fontSizeMuScale: [2.8, 4.2, 6.6, 10.5],
        minContrast: { smallText: 4.5, largeText: 3 },
        bannedCopyPhrases: [...STANDARD_BANNED_COPY_PHRASES],
      },
      copyRules: {
        maxHeadlineChars: 44,
        maxBodyChars: 110,
        bannedPhrases: [...STANDARD_BANNED_COPY_PHRASES],
        requireBriefNumbersOnly: true,
      },
      variationKnobs: {
        gridAnchor: 'left',
        accentCarrier: 'tag',
        ruleWeightPx: 1,
        heroScale: 'standard',
      },
    },
    [
      {
        id: "daylight-glass-hero-3d",
        name: "Hero 3D Centerpiece",
        category: "3d",
        description: "Procedural roundedCube centerpiece in fresnelGlass.",
        radiusPx: 18,
        slots: [

        ],
        layers: [
          {
            kind: "model3d",
            name: "Hero 3D",
            assembly3d: "Primitive3D",
            primitiveShape: "roundedCube",
            material3d: "fresnelGlass",
            widthPct: 38,
            rot3dX: 10,
            rot3dY: -18,
            spinSpeed: 0.14,
            entrance: "focusPull"
          }
        ]
      },
      {
        id: "daylight-glass-shader-stage",
        name: "Shader Stage Backdrop",
        category: "3d",
        description: "Procedural flutedGlass shader surface.",
        radiusPx: 18,
        slots: [

        ],
        layers: [
          {
            kind: "model3d",
            name: "Shader Stage",
            assembly3d: "ShaderStage3D",
            shaderPreset: "flutedGlass",
            shaderIntensity: 0.9,
            shaderSpeed: 0.85,
            widthPct: 54,
            entrance: "focusPull"
          }
        ]
      },
      {
        id: "daylight-glass-feature-card",
        name: "Feature Surface Card",
        category: "card",
        description: "Structured frameBox surface (glass) carrying badge, title and body.",
        radiusPx: 18,
        slots: [
          "title",
          "body",
          "badge"
        ],
        layers: [
          {
            kind: "shape",
            name: "Card Frame",
            shapeKind: "frameBox",
            widthPct: 68,
            fillMode: "glass",
            entrance: "focusPull"
          },
          {
            kind: "text",
            name: "Card Badge",
            text: "{{badge}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 38,
            align: "left",
            entrance: "focusPull"
          },
          {
            kind: "text",
            name: "Card Title",
            text: "{{title}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 60,
            align: "left",
            entrance: "focusPull"
          },
          {
            kind: "text",
            name: "Card Body",
            text: "{{body}}",
            textRole: "caption",
            fontSizeMu: 2.8,
            fontWeight: 500,
            widthPct: 60,
            align: "left",
            entrance: "focusPull"
          }
        ]
      },
      {
        id: "daylight-glass-callout-pill",
        name: "Frosted Spec Chip",
        category: "callout",
        description: "Accent-filled annotation pill unique to this skill voice.",
        radiusPx: 18,
        slots: [
          "label"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Frosted Spec Chip",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 44,
            align: "left",
            boxStyle: {
              radiusPx: 18,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "slideUp"
          }
        ]
      },
      {
        id: "daylight-glass-metric-stat",
        name: "Signature Metric Block",
        category: "hud",
        description: "Hero counting metric with caption in this skill's numeral voice.",
        radiusPx: 18,
        slots: [
          "value",
          "label"
        ],
        layers: [
          {
            kind: "metric",
            name: "Signature Metric",
            metricValue: "{{value}}",
            metricLabel: "{{label}}",
            fontSizeMu: 10.5,
            widthPct: 62,
            align: "left",
            entrance: "wordBlurRise"
          }
        ]
      },
      {
        id: "daylight-glass-status-chip",
        name: "Status Chip",
        category: "control",
        description: "Hug-content status chip with the skill's corner language.",
        radiusPx: 16,
        slots: [
          "label"
        ],
        layers: [
          {
            kind: "text",
            name: "Status Chip",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 34,
            align: "left",
            boxStyle: {
              radiusPx: 16,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "scaleSnapLock"
          }
        ]
      },
      {
        id: "daylight-glass-action-button",
        name: "Primary Action",
        category: "control",
        description: "Primary CTA surface in accent fill with readable ink.",
        radiusPx: 18,
        slots: [
          "cta"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Primary Action CTA",
            text: "{{cta}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 42,
            align: "left",
            boxStyle: {
              radiusPx: 18,
              paddingXMu: 1.6,
              paddingYMu: 0.8,
              hugContent: true
            },
            entrance: "highlightSweep"
          }
        ]
      },
      {
        id: "daylight-glass-signature-surface",
        name: "Signature ProcessSteps Surface",
        category: "surface",
        description: "Skill-defining widget: ProcessSteps, unique to this builtin.",
        radiusPx: 18,
        slots: [
          "heading",
          "items"
        ],
        layers: [
          {
            kind: "widget",
            name: "Signature ProcessSteps",
            widgetKind: "ProcessFlow",
            widgetCornerRadius: 18,
            widthPct: 78,
            entrance: "editorialMaskSlide"
          }
        ]
      }
    ]
  ),

  // 9. Obsidian Macro Hardware (2D+3D)
  makeBuiltinSkill(
    {
      id: 'obsidian-macro-hardware',
      skillVersion: '2.0',
      name: 'Obsidian Macro Hardware',
      tagline: 'Anodized dark titanium, macro key-light rims, precision industrial telemetry.',
      dimensionProfile: '2d+3d',
      category: 'cinema-3d',
      autoinvoke: true,
      keywords: ['hardware', 'obsidian', 'metal', 'macro', '3d', 'industrial', 'product'],
      fontPairing: {
        display: 'Space Grotesk',
        body: 'Inter',
        mono: 'JetBrains Mono',
      },
      motionSignature: {
        entrance: 'scaleSnapLock',
        easing: 'easeOut',
        transitionOut: 'zPortalFlyThrough',
        staggerSec: 0.07,
      },
      motionDna: {
        easingFamily: 'cubic-bezier(0.19, 1, 0.22, 1)',
        staggerCadenceMs: 70,
        overshootRatio: 0.02,
        velocityPeak: 1.7,
        spatialAxes: ['z', 'rotY'],
      },
      tasteDials: { motionIntensity: 70, visualDensity: 56, spatialVariance: 72 },
      palette: {
        surface: '#0A0B0F',
        card: '#14161D',
        ink: '#F4F5F7',
        mutedInk: '#8C92A4',
        accent: '#F59E0B',
        secondary: '#94A3B8',
        border: '#272B36',
      },
      variableModes: {
        activeMode: 'dark',
        light: {
          surface: '#ECEEF2',
          card: '#FFFFFF',
          ink: '#111318',
          mutedInk: '#525866',
          border: '#D0D5DD',
          accent: '#D97706',
        },
        dark: {
          surface: '#0A0B0F',
          card: '#14161D',
          ink: '#F4F5F7',
          mutedInk: '#8C92A4',
          border: '#272B36',
          accent: '#F59E0B',
        },
      },
      backgroundPreset: 'obsidianAnodized',
      stageMood: 'obsidianInk',
      antiSlopBans: [
        'No pastel clay materials — use brushedMetal and precision chrome',
        'No bouncy cartoon springs on machined hardware',
        'Preserve dramatic rim-light contrast against obsidian stage',
      ],
      docPatch: {
        renderMode: 'hybridCinema',
        background: {
          family: 'materialStock',
          preset: 'obsidianAnodized',
          stageMood: 'obsidianInk',
          lightingRig: 'macroKeyLight',
          textZoneClearMask: true,
        },
        typography: {
          archetype: 'precisionGrotesk',
          entranceMode: 'scaleSnapLock',
        },
        brandKit: {
          id: 'custom',
          name: 'Obsidian Macro Hardware',
          accent: '#F59E0B',
          secondary: '#94A3B8',
          inkDark: '#111318',
          inkLight: '#F4F5F7',
          paperWarm: '#ECEEF2',
          stageDark: '#0A0B0F',
        },
        audio: { soundPack: 'cleanGlass' },
      },
      beatDefaults: {
        childEntrance: 'scaleSnapLock',
        transitionOut: 'zPortalFlyThrough',
        staggerMode: 'staggerCascade',
        staggerStepSec: 0.07,
        camera: { preset: 'heroTiltReveal', move: 'static', moveAmount: 0 },
      },
      rules: {
        allowedTransitions: ['zPortalFlyThrough', 'focusRackDissolve', 'softScaleThrough'],
        forbiddenEntrances: ['dropBounce', 'elasticPop', 'elasticBounce'],
        loopMotion: 'subtle',
        particleBurst: 'forbidden',
        shadow: 'soft',
        glassmorphic: 'allowed',
        maxRadiusPx: 14,
        maxLayersPerBeat: 7,
        fontSizeMuScale: [2.8, 4.2, 6.6, 10.5],
        minContrast: { smallText: 4.5, largeText: 3 },
        bannedCopyPhrases: [...STANDARD_BANNED_COPY_PHRASES],
      },
      copyRules: {
        maxHeadlineChars: 42,
        maxBodyChars: 100,
        bannedPhrases: [...STANDARD_BANNED_COPY_PHRASES],
        requireBriefNumbersOnly: true,
      },
      variationKnobs: {
        gridAnchor: 'left',
        accentCarrier: 'rule',
        ruleWeightPx: 1,
        heroScale: 'standard',
      },
    },
    [
      {
        id: "obsidian-hw-hero-3d",
        name: "Hero 3D Centerpiece",
        category: "3d",
        description: "Procedural phone centerpiece in brushedMetal.",
        radiusPx: 10,
        slots: [

        ],
        layers: [
          {
            kind: "model3d",
            name: "Hero 3D",
            assembly3d: "Primitive3D",
            primitiveShape: "phone",
            material3d: "brushedMetal",
            widthPct: 38,
            rot3dX: 10,
            rot3dY: -18,
            spinSpeed: 0.14,
            entrance: "scaleSnapLock"
          }
        ]
      },
      {
        id: "obsidian-hw-shader-stage",
        name: "Shader Stage Backdrop",
        category: "3d",
        description: "Procedural liquidChrome shader surface.",
        radiusPx: 10,
        slots: [

        ],
        layers: [
          {
            kind: "model3d",
            name: "Shader Stage",
            assembly3d: "ShaderStage3D",
            shaderPreset: "liquidChrome",
            shaderIntensity: 0.9,
            shaderSpeed: 0.85,
            widthPct: 54,
            entrance: "focusPull"
          }
        ]
      },
      {
        id: "obsidian-hw-feature-card",
        name: "Feature Surface Card",
        category: "card",
        description: "Structured frameBox surface (glass) carrying badge, title and body.",
        radiusPx: 10,
        slots: [
          "title",
          "body",
          "badge"
        ],
        layers: [
          {
            kind: "shape",
            name: "Card Frame",
            shapeKind: "frameBox",
            widthPct: 68,
            fillMode: "glass",
            entrance: "focusPull"
          },
          {
            kind: "text",
            name: "Card Badge",
            text: "{{badge}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 38,
            align: "left",
            entrance: "focusPull"
          },
          {
            kind: "text",
            name: "Card Title",
            text: "{{title}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 60,
            align: "left",
            entrance: "focusPull"
          },
          {
            kind: "text",
            name: "Card Body",
            text: "{{body}}",
            textRole: "caption",
            fontSizeMu: 2.8,
            fontWeight: 500,
            widthPct: 60,
            align: "left",
            entrance: "focusPull"
          }
        ]
      },
      {
        id: "obsidian-hw-callout-pill",
        name: "Machined Edge Tag",
        category: "callout",
        description: "Accent-filled annotation pill unique to this skill voice.",
        radiusPx: 10,
        slots: [
          "label"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Machined Edge Tag",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 44,
            align: "left",
            boxStyle: {
              radiusPx: 10,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "slideUp"
          }
        ]
      },
      {
        id: "obsidian-hw-metric-stat",
        name: "Signature Metric Block",
        category: "hud",
        description: "Hero counting metric with caption in this skill's numeral voice.",
        radiusPx: 10,
        slots: [
          "value",
          "label"
        ],
        layers: [
          {
            kind: "metric",
            name: "Signature Metric",
            metricValue: "{{value}}",
            metricLabel: "{{label}}",
            fontSizeMu: 10.5,
            widthPct: 62,
            align: "left",
            entrance: "wordBlurRise"
          }
        ]
      },
      {
        id: "obsidian-hw-status-chip",
        name: "Status Chip",
        category: "control",
        description: "Hug-content status chip with the skill's corner language.",
        radiusPx: 10,
        slots: [
          "label"
        ],
        layers: [
          {
            kind: "text",
            name: "Status Chip",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 34,
            align: "left",
            boxStyle: {
              radiusPx: 10,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "editorialMaskSlide"
          }
        ]
      },
      {
        id: "obsidian-hw-action-button",
        name: "Primary Action",
        category: "control",
        description: "Primary CTA surface in accent fill with readable ink.",
        radiusPx: 10,
        slots: [
          "cta"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Primary Action CTA",
            text: "{{cta}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 42,
            align: "left",
            boxStyle: {
              radiusPx: 10,
              paddingXMu: 1.6,
              paddingYMu: 0.8,
              hugContent: true
            },
            entrance: "highlightSweep"
          }
        ]
      },
      {
        id: "obsidian-hw-signature-surface",
        name: "Signature DualRailEasing Surface",
        category: "surface",
        description: "Skill-defining widget: DualRailEasing, unique to this builtin.",
        radiusPx: 10,
        slots: [
          "heading",
          "items"
        ],
        layers: [
          {
            kind: "widget",
            name: "Signature DualRailEasing",
            widgetKind: "DualRailEasing",
            widgetCornerRadius: 10,
            widthPct: 78,
            entrance: "wordStagger"
          }
        ]
      }
    ]
  ),

  // 10. Organic Bioluminescence Sheet3D (2D+3D)
  makeBuiltinSkill(
    {
      id: 'organic-bioluminescence-sheet3d',
      skillVersion: '2.0',
      name: 'Organic Bioluminescence Sheet3D',
      tagline: 'Deep emerald nocturne, luminous aurora ribbons, fluid botanical 3D forms.',
      dimensionProfile: '2d+3d',
      category: 'cinema-3d',
      autoinvoke: false,
      keywords: ['organic', 'bioluminescence', 'nature', 'aurora', '3d', 'sheet3d', 'fluid'],
      fontPairing: {
        display: 'Cormorant Garamond / Fraunces',
        body: 'Plus Jakarta Sans',
        mono: 'IBM Plex Mono',
      },
      motionSignature: {
        entrance: 'wordBlurRise',
        easing: 'springGentle',
        transitionOut: 'blurCrossfade',
        staggerSec: 0.1,
      },
      motionDna: {
        easingFamily: 'cubic-bezier(0.37, 0, 0.2, 1)',
        staggerCadenceMs: 100,
        overshootRatio: 0.05,
        velocityPeak: 1.25,
        spatialAxes: ['y', 'z', 'wave'],
      },
      tasteDials: { motionIntensity: 54, visualDensity: 48, spatialVariance: 68 },
      palette: {
        surface: '#061514',
        card: '#0D2422',
        ink: '#ECFDF5',
        mutedInk: '#86B8AE',
        accent: '#2DD4BF',
        secondary: '#A3E635',
        border: '#1B3F3B',
      },
      variableModes: {
        activeMode: 'dark',
        light: {
          surface: '#F0FDF9',
          card: '#FFFFFF',
          ink: '#06201D',
          mutedInk: '#3D6B64',
          border: '#B8E6DB',
          accent: '#0D9488',
        },
        dark: {
          surface: '#061514',
          card: '#0D2422',
          ink: '#ECFDF5',
          mutedInk: '#86B8AE',
          border: '#1B3F3B',
          accent: '#2DD4BF',
        },
      },
      backgroundPreset: 'auroraCurtains',
      stageMood: 'emeraldNocturne',
      antiSlopBans: [
        'No harsh 90-degree brutalist boxes or jagged mechanical wipes',
        'No robotic linear easing — keep motion buoyant and fluid',
        'Balance glowing accents with deep breathing negative space',
      ],
      docPatch: {
        renderMode: 'hybridCinema',
        background: {
          family: 'shader',
          preset: 'auroraCurtains',
          stageMood: 'emeraldNocturne',
          lightingRig: 'softboxCyclorama',
          textZoneClearMask: true,
        },
        typography: {
          archetype: 'editorialAuthority',
          entranceMode: 'wordBlurRise',
        },
        brandKit: {
          id: 'custom',
          name: 'Organic Bioluminescence Sheet3D',
          accent: '#2DD4BF',
          secondary: '#A3E635',
          inkDark: '#06201D',
          inkLight: '#ECFDF5',
          paperWarm: '#F0FDF9',
          stageDark: '#061514',
        },
        audio: { soundPack: 'warmTactile' },
      },
      beatDefaults: {
        childEntrance: 'wordBlurRise',
        transitionOut: 'blurCrossfade',
        staggerMode: 'staggerCascade',
        staggerStepSec: 0.1,
        camera: { preset: 'gentleDrift', move: 'static', moveAmount: 0 },
      },
      rules: {
        allowedTransitions: ['blurCrossfade', 'focusRackDissolve', 'softScaleThrough'],
        forbiddenEntrances: ['scrambleDecode', 'dropBounce'],
        loopMotion: 'subtle',
        particleBurst: 'allowed',
        shadow: 'soft',
        glassmorphic: 'allowed',
        maxRadiusPx: 24,
        maxLayersPerBeat: 7,
        fontSizeMuScale: [2.8, 4.2, 6.6, 10.5],
        minContrast: { smallText: 4.5, largeText: 3 },
        bannedCopyPhrases: [...STANDARD_BANNED_COPY_PHRASES],
      },
      copyRules: {
        maxHeadlineChars: 44,
        maxBodyChars: 110,
        bannedPhrases: [...STANDARD_BANNED_COPY_PHRASES],
        requireBriefNumbersOnly: true,
      },
      variationKnobs: {
        gridAnchor: 'left',
        accentCarrier: 'tag',
        ruleWeightPx: 1,
        heroScale: 'standard',
      },
    },
    [
      {
        id: "biolum-hero-3d",
        name: "Hero 3D Centerpiece",
        category: "3d",
        description: "Procedural sphere centerpiece in foliageSSS.",
        radiusPx: 20,
        slots: [

        ],
        layers: [
          {
            kind: "model3d",
            name: "Hero 3D",
            assembly3d: "Primitive3D",
            primitiveShape: "sphere",
            material3d: "foliageSSS",
            widthPct: 38,
            rot3dX: 10,
            rot3dY: -18,
            spinSpeed: 0.14,
            entrance: "wordBlurRise"
          }
        ]
      },
      {
        id: "biolum-shader-stage",
        name: "Shader Stage Backdrop",
        category: "3d",
        description: "Procedural volumetricAurora shader surface.",
        radiusPx: 20,
        slots: [

        ],
        layers: [
          {
            kind: "model3d",
            name: "Shader Stage",
            assembly3d: "ShaderStage3D",
            shaderPreset: "volumetricAurora",
            shaderIntensity: 0.9,
            shaderSpeed: 0.85,
            widthPct: 54,
            entrance: "focusPull"
          }
        ]
      },
      {
        id: "biolum-feature-card",
        name: "Feature Surface Card",
        category: "card",
        description: "Structured circleOrb surface (glass) carrying badge, title and body.",
        radiusPx: 20,
        slots: [
          "title",
          "body",
          "badge"
        ],
        layers: [
          {
            kind: "shape",
            name: "Card Frame",
            shapeKind: "circleOrb",
            widthPct: 68,
            fillMode: "glass",
            entrance: "focusPull"
          },
          {
            kind: "text",
            name: "Card Badge",
            text: "{{badge}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 38,
            align: "center",
            entrance: "focusPull"
          },
          {
            kind: "text",
            name: "Card Title",
            text: "{{title}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 60,
            align: "center",
            entrance: "focusPull"
          },
          {
            kind: "text",
            name: "Card Body",
            text: "{{body}}",
            textRole: "caption",
            fontSizeMu: 2.8,
            fontWeight: 500,
            widthPct: 60,
            align: "center",
            entrance: "focusPull"
          }
        ]
      },
      {
        id: "biolum-callout-pill",
        name: "Glow Spore Chip",
        category: "callout",
        description: "Accent-filled annotation pill unique to this skill voice.",
        radiusPx: 20,
        slots: [
          "label"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Glow Spore Chip",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 44,
            align: "center",
            boxStyle: {
              radiusPx: 20,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "focusPull"
          }
        ]
      },
      {
        id: "biolum-metric-stat",
        name: "Signature Metric Block",
        category: "hud",
        description: "Hero counting metric with caption in this skill's numeral voice.",
        radiusPx: 20,
        slots: [
          "value",
          "label"
        ],
        layers: [
          {
            kind: "metric",
            name: "Signature Metric",
            metricValue: "{{value}}",
            metricLabel: "{{label}}",
            fontSizeMu: 10.5,
            widthPct: 62,
            align: "center",
            entrance: "scaleSnapLock"
          }
        ]
      },
      {
        id: "biolum-status-chip",
        name: "Status Chip",
        category: "control",
        description: "Hug-content status chip with the skill's corner language.",
        radiusPx: 16,
        slots: [
          "label"
        ],
        layers: [
          {
            kind: "text",
            name: "Status Chip",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 34,
            align: "center",
            boxStyle: {
              radiusPx: 16,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "slideUp"
          }
        ]
      },
      {
        id: "biolum-action-button",
        name: "Primary Action",
        category: "control",
        description: "Primary CTA surface in accent fill with readable ink.",
        radiusPx: 20,
        slots: [
          "cta"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Primary Action CTA",
            text: "{{cta}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 42,
            align: "center",
            boxStyle: {
              radiusPx: 20,
              paddingXMu: 1.6,
              paddingYMu: 0.8,
              hugContent: true
            },
            entrance: "highlightSweep"
          }
        ]
      },
      {
        id: "biolum-signature-surface",
        name: "Signature OdometerStat Surface",
        category: "surface",
        description: "Skill-defining widget: OdometerStat, unique to this builtin.",
        radiusPx: 20,
        slots: [
          "heading",
          "items"
        ],
        layers: [
          {
            kind: "widget",
            name: "Signature OdometerStat",
            widgetKind: "OdometerStat",
            widgetCornerRadius: 20,
            widthPct: 78,
            entrance: "popSpring"
          }
        ]
      }
    ]
  ),
];

// In-memory fallback when localStorage is unavailable
let memoryLibraryCache: TasteSkillSpec[] = [];

function readLibraryStorage(): TasteSkillSpec[] {
  if (typeof window === 'undefined') return [...memoryLibraryCache];
  try {
    const raw = window.localStorage.getItem(LIBRARY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TasteSkillSpec[]) : [];
  } catch {
    return [...memoryLibraryCache];
  }
}

function writeLibraryStorage(skills: TasteSkillSpec[]): void {
  memoryLibraryCache = skills;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(skills));
  } catch {
    // Ignore quota errors in restricted environments
  }
}

export function getBuiltinSkillById(id: string): TasteSkillSpec | undefined {
  return BUILTIN_TASTE_SKILLS.find((s) => s.id === id);
}

export function listLibrarySkills(): TasteSkillSpec[] {
  return readLibraryStorage();
}

export function isSkillInLibrary(skillId: string): boolean {
  return readLibraryStorage().some((s) => s.id === skillId);
}

export function getSkillById(skillId: string): TasteSkillSpec | undefined {
  const fromLib = readLibraryStorage().find((s) => s.id === skillId);
  if (fromLib) return fromLib;
  return getBuiltinSkillById(skillId);
}

export function listAllSkills(): TasteSkillSpec[] {
  const lib = readLibraryStorage();
  const libMap = new Map(lib.map((s) => [s.id, s]));
  const merged: TasteSkillSpec[] = BUILTIN_TASTE_SKILLS.map((b) => {
    const override = libMap.get(b.id);
    if (override) {
      libMap.delete(b.id);
      return { ...override, starred: true };
    }
    return b;
  });
  for (const extra of libMap.values()) {
    merged.unshift({ ...extra, starred: true });
  }
  return merged;
}

export function saveSkillToLibrary(skill: TasteSkillSpec): TasteSkillSpec {
  const lib = readLibraryStorage();
  const next: TasteSkillSpec = {
    ...skill,
    starred: true,
    updatedAt: Date.now(),
    skillMarkdown: skill.skillMarkdown || renderSkillMarkdown(skill),
  };
  const idx = lib.findIndex((s) => s.id === next.id);
  if (idx >= 0) {
    lib[idx] = next;
  } else {
    lib.unshift(next);
  }
  writeLibraryStorage(lib);
  return next;
}

export function removeSkillFromLibrary(skillId: string): void {
  const lib = readLibraryStorage().filter((s) => s.id !== skillId);
  writeLibraryStorage(lib);
}

export function toggleStarSkill(skillId: string): {
  inLibrary: boolean;
  skill: TasteSkillSpec | null;
} {
  if (isSkillInLibrary(skillId)) {
    removeSkillFromLibrary(skillId);
    return { inLibrary: false, skill: getBuiltinSkillById(skillId) ?? null };
  }
  const builtin = getBuiltinSkillById(skillId);
  if (!builtin) return { inLibrary: false, skill: null };
  const saved = saveSkillToLibrary(builtin);
  return { inLibrary: true, skill: saved };
}

export function resetLibrarySkillToDefault(skillId: string): TasteSkillSpec | null {
  const builtin = getBuiltinSkillById(skillId);
  if (!builtin) return null;
  const fresh: TasteSkillSpec = {
    ...builtin,
    components: builtin.components.map((c) => ({ ...c, layers: [...c.layers] })),
    starred: true,
    updatedAt: Date.now(),
  };
  fresh.skillMarkdown = renderSkillMarkdown(fresh);
  return saveSkillToLibrary(fresh);
}

export function appendComponentToLibrarySkill(
  skillId: string,
  recipe: SkillComponentRecipe
): TasteSkillSpec | null {
  const existing = getSkillById(skillId);
  if (!existing) return null;

  const dedupedId = existing.components.some((c) => c.id === recipe.id)
    ? `${recipe.id}-${Date.now().toString(36).slice(-4)}`
    : recipe.id;

  const nextRecipe: SkillComponentRecipe = {
    ...recipe,
    id: dedupedId,
  };

  const nextSource: TasteSkillSpec['source'] =
    existing.source === 'builtin' ? 'customized' : existing.source;

  const updatedBase: Omit<TasteSkillSpec, 'skillMarkdown'> = {
    ...existing,
    source: nextSource,
    starred: true,
    updatedAt: Date.now(),
    components: [...existing.components, nextRecipe],
  };

  const updated: TasteSkillSpec = {
    ...updatedBase,
    skillMarkdown: renderSkillMarkdown(updatedBase),
  };

  return saveSkillToLibrary(updated);
}

/**
 * Minimal tolerant parser for the `---` YAML frontmatter block that the
 * Create-Your-Own-Skill guide emits (flat keys + one nesting level for
 * fontPairing / motionSignature / motionDna / palette / variableModes).
 * Returns empty object when no frontmatter is present, so callers fall
 * back to the legacy hex-scrub heuristics.
 */
export function parseSkillFrontmatter(markdown: string): Record<string, unknown> {
  const match = markdown.match(/^\s*---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return {};
  const root: Record<string, unknown> = {};
  let current: Record<string, unknown> | null = null;
  for (const rawLine of match[1].split(/\r?\n/)) {
    if (!rawLine.trim() || rawLine.trim().startsWith('#')) continue;
    const keyMatch = rawLine.match(/^([A-Za-z][\w-]*):\s*(.*)$/);
    if (!keyMatch) continue;
    const [, key, rawValue] = keyMatch;
    const value = rawValue.trim().replace(/^["']|["']$/g, '');
    if (!value) {
      current = {};
      root[key] = current;
    } else if (current) {
      current[key] = value;
    } else {
      root[key] = value;
    }
  }
  return root;
}

export function importMarkdownSkill(markdown: string, filename?: string): TasteSkillSpec {
  const trimmed = markdown.trim();
  const front = parseSkillFrontmatter(trimmed);
  const frontName = typeof front.name === 'string' ? front.name.trim() : '';
  const frontId = typeof front.id === 'string' ? front.id.trim() : '';
  const titleMatch = trimmed.match(/^#\s+(?:Taste Skill:\s*)?(.+)$/m);
  const name =
    frontName ||
    titleMatch?.[1]?.trim() ||
    (filename ? filename.replace(/\.(md|markdown|txt)$/i, '').replace(/[-_]+/g, ' ') : 'Imported Taste Skill');
  const slug =
    (frontId || name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || `imported-${Date.now().toString(36)}`;

  const is3d = /\b(2d\+3d|3d|three\.js|shader|pbr|mesh)\b/i.test(trimmed);
  const hexes = Array.from(new Set(trimmed.match(/#[0-9a-fA-F]{6}\b/g) ?? []));
  const frontPalette = (front.palette ?? {}) as Record<string, string>;
  const hex = (key: string, index: number, fallback: string): string => {
    const fromFront = frontPalette[key];
    if (typeof fromFront === 'string' && /^#[0-9a-fA-F]{6}$/.test(fromFront)) return fromFront;
    if (index >= 0) return hexes[index] ?? fallback;
    return fallback;
  };
  const palette = {
    surface: hex('surface', 0, '#0F111A'),
    card: hex('card', 1, '#181C2A'),
    ink: hex('ink', 2, '#F8FAFC'),
    mutedInk: hex('mutedInk', -1, '#94A3B8'),
    accent: hex('accent', 3, hexes[0] ?? '#6366F1'),
    secondary: hex('secondary', 4, '#22D3EE'),
    border: hex('border', -1, '#2B3245'),
  };

  const variableModes: SkillVariableModes = {
    activeMode: 'dark',
    light: {
      surface: '#F7F8FC',
      card: '#FFFFFF',
      ink: '#0F172A',
      mutedInk: '#64748B',
      border: '#E2E8F0',
      accent: palette.accent,
    },
    dark: {
      surface: palette.surface,
      card: palette.card,
      ink: palette.ink,
      mutedInk: palette.mutedInk,
      border: palette.border,
      accent: palette.accent,
    },
  };

  // Honor the guide's frontmatter (motionSignature / motionDna / fontPairing /
  // tagline / dimensionProfile) when present; fall back to safe defaults.
  const LAYER_EASINGS = new Set(['auto', 'linear', 'easeIn', 'easeOut', 'easeInOut', 'springGentle', 'springBouncy', 'overshootSnap', 'elasticBounce']);
  const layerEntrances = new Set<string>(layerEntranceSchema.options);
  const transitionPresets = new Set<string>(transitionPresetSchema.options);
  const frontMotion = (front.motionSignature ?? {}) as Record<string, string>;
  const frontDna = (front.motionDna ?? {}) as Record<string, string>;
  const frontFonts = (front.fontPairing ?? {}) as Record<string, string>;
  const frontTagline = typeof front.tagline === 'string' ? front.tagline.trim() : '';
  const frontProfile = typeof front.dimensionProfile === 'string' && /^(2d|2d\+3d|3d)$/i.test(front.dimensionProfile.trim()) ? front.dimensionProfile.trim() : '';

  const importedEntrance =
    typeof frontMotion.entrance === 'string' && layerEntrances.has(frontMotion.entrance) ? frontMotion.entrance : 'wordBlurRise';
  const importedEasing =
    typeof frontMotion.easing === 'string' && LAYER_EASINGS.has(frontMotion.easing) ? frontMotion.easing : 'springGentle';
  const importedTransition =
    typeof frontMotion.transitionOut === 'string' && transitionPresets.has(frontMotion.transitionOut) ? frontMotion.transitionOut : 'blurCrossfade';
  const frontStagger = Number(frontMotion.staggerSec);

  const motionDna: MotionDna = {
    easingFamily: typeof frontDna.easingFamily === 'string' && frontDna.easingFamily ? frontDna.easingFamily : 'cubic-bezier(0.22, 1, 0.36, 1)',
    staggerCadenceMs: Number.isFinite(Number(frontDna.staggerCadenceMs)) ? Math.min(200, Math.max(20, Number(frontDna.staggerCadenceMs))) : 70,
    overshootRatio: Number.isFinite(Number(frontDna.overshootRatio)) ? Math.min(1, Math.max(0, Number(frontDna.overshootRatio))) : 0.06,
    velocityPeak: Number.isFinite(Number(frontDna.velocityPeak)) ? Math.min(5, Math.max(0.5, Number(frontDna.velocityPeak))) : 1.65,
    spatialAxes: is3d ? ['x', 'y', 'z'] : ['x', 'y'],
  };

  // Lift bullet-line prohibitions from the body so imported skills keep the
  // author's actual Anti-Slop Bans instead of generic placeholders.
  const banSection = trimmed.split(/##\s*Anti-Slop Bans/i)[1];
  const banLines = banSection
    ? [...banSection.matchAll(/^\s*-\s*(?:BAN:\s*)?(.+)$/gim)]
        .map((m) => m[1].trim())
        .filter((line) => line.length > 8 && !line.includes('{{') && !line.startsWith('#'))
        .slice(0, 6)
    : [];

  const components = buildRecipes(
    palette,
    standard2dSeeds(slug, importedEntrance as StageLayer['entrance'], 10, {
      heroTitle: `${name} Headline`,
      cardName: `${name} Card`,
      calloutName: `${name} Callout`,
      metricName: `${name} Metric`,
      pillName: `${name} Chip`,
      buttonName: `${name} Button`,
      bannerName: `${name} Chart`,
    })
  );

  const base: Omit<TasteSkillSpec, 'skillMarkdown'> = {
    id: `md-${slug}-${Date.now().toString(36).slice(-4)}`,
    name,
    tagline: frontTagline || 'Imported custom Taste Skill from Markdown specification.',
    dimensionProfile: (frontProfile || (is3d ? '2d+3d' : '2d')) as TasteSkillSpec['dimensionProfile'],
    category: 'custom',
    autoinvoke: false,
    keywords: [slug, 'imported', 'custom'],
    fontPairing: {
      display: frontFonts.display || 'Space Grotesk',
      body: frontFonts.body || 'Inter',
      mono: frontFonts.mono || 'JetBrains Mono',
    },
    motionSignature: {
      entrance: importedEntrance,
      easing: importedEasing,
      transitionOut: importedTransition,
      staggerSec: Number.isFinite(frontStagger) ? Math.min(0.3, Math.max(0.02, frontStagger)) : 0.07,
    },
    motionDna,
    tasteDials: { motionIntensity: 68, visualDensity: 58, spatialVariance: 45 },
    palette,
    variableModes,
    backgroundPreset: is3d ? 'flutedGlassRefraction' : 'swissHairlineGrid',
    stageMood: 'obsidianInk',
    antiSlopBans: banLines.length > 0
      ? banLines
      : ['Follow imported SKILL.md rules strictly', 'Maintain consistent typography and spacing rhythm'],
    components,
    source: 'imported-md',
    starred: true,
    updatedAt: Date.now(),
  };

  const hasExtensibility = /AI Component Extensibility Rule/i.test(trimmed);
  const skillMarkdown = hasExtensibility
    ? trimmed
    : `${trimmed}\n\n${AI_COMPONENT_EXTENSIBILITY_RULE}`;

  return {
    ...base,
    skillMarkdown,
  };
}

export function buildSkillPromptPack(
  skill: TasteSkillSpec,
  dimensionScope?: DimensionProfile
): string {
  const scope = dimensionScope ?? skill.dimensionProfile;
  const guidePath = scope === '2d' ? '/llms-full-2d.txt' : '/llms-full.txt';
  const scopeDirective =
    scope === '2d'
      ? 'SCOPE LOCK: 2D ONLY (Lightweight). Do NOT emit model3d, Three.js primitives, or 3D camera splines.'
      : 'SCOPE: 2D + 3D HYBRID. You may combine 2D typography/widgets with procedural 3D primitives and GLSL shaders.';

  return [
    `# M2M Studio Scoped AI Pack — ${skill.name}`,
    `Engine Reference: https://m2m-studios.vercel.app${guidePath}`,
    scopeDirective,
    '',
    skill.skillMarkdown,
  ].join('\n');
}

const GRID_ANCHOR_OPTIONS: ReadonlyArray<'left' | 'right'> = ['left', 'right'];
const ACCENT_CARRIER_OPTIONS: ReadonlyArray<'numeral' | 'rule' | 'tag'> = ['numeral', 'rule', 'tag'];
const RULE_WEIGHT_OPTIONS: ReadonlyArray<number> = [1, 2, 3];
const HERO_SCALE_OPTIONS: ReadonlyArray<'standard' | 'oversized'> = ['standard', 'oversized'];

export function applySkillVariationSeed(
  skill: TasteSkillSpec,
  seed: number
): TasteSkillSpec {
  const normalized = Math.abs(Math.trunc(Number.isFinite(seed) ? seed : 0));
  const h1 = Math.imul(normalized ^ 0x9e3779b9, 2654435761) >>> 0;
  const h2 = Math.imul((normalized + 17) ^ 0x85ebca6b, 2246822519) >>> 0;
  const h3 = Math.imul((normalized + 31) ^ 0xc2b2ae35, 3266489917) >>> 0;
  const h4 = Math.imul((normalized + 53) ^ 0x27d4eb2f, 668265263) >>> 0;

  return {
    ...skill,
    variationKnobs: {
      gridAnchor: GRID_ANCHOR_OPTIONS[h1 % GRID_ANCHOR_OPTIONS.length],
      accentCarrier: ACCENT_CARRIER_OPTIONS[h2 % ACCENT_CARRIER_OPTIONS.length],
      ruleWeightPx: RULE_WEIGHT_OPTIONS[h3 % RULE_WEIGHT_OPTIONS.length],
      heroScale: HERO_SCALE_OPTIONS[h4 % HERO_SCALE_OPTIONS.length],
    },
  };
}

function buildSkillGlobalLayers(
  existing: MotionDoc['globalLayers'],
  chrome: TasteSkillSpec['chrome']
): MotionDoc['globalLayers'] {
  if (!chrome?.length) return existing ?? [];
  const next = [...(existing ?? [])];
  for (let i = 0; i < chrome.length; i++) {
    const raw = chrome[i];
    const id = raw.id?.trim() || `skill-chrome-${i + 1}`;
    const { placement = 'aboveBeat', beatRange, ...layerRest } = raw;
    const parsedLayer = stageLayerSchema.parse({
      ...layerRest,
      id,
      kind: layerRest.kind ?? 'text',
      name: layerRest.name ?? id,
    });
    const entry: NonNullable<MotionDoc['globalLayers']>[number] = {
      ...parsedLayer,
      placement,
      ...(beatRange ? { beatRange } : {}),
    };
    const idx = next.findIndex((item) => item.id === id);
    if (idx >= 0) {
      next[idx] = entry;
    } else {
      next.push(entry);
    }
  }
  return next;
}

export interface ApplyTasteSkillOptions {
  colorSource?: 'skill' | 'brand';
  customBrandKit?: Partial<BrandKit>;
  aspectRatio?: AspectRatio;
}

export function applyTasteSkillToDoc(
  doc: MotionDoc,
  skill: TasteSkillSpec,
  options?: ApplyTasteSkillOptions
): MotionDoc {
  const patch = skill.docPatch;
  const patchBg = (patch?.background ?? {}) as Partial<MotionDoc['background']>;
  const patchTypo = (patch?.typography ?? {}) as Partial<MotionDoc['typography']>;
  const patchBrand = (patch?.brandKit ?? {}) as Partial<MotionDoc['brandKit']>;
  const patchAudio = (patch?.audio ?? {}) as Partial<MotionDoc['audio']>;
  const keepBrandColors = options?.colorSource === 'brand';
  const userBrand = options?.customBrandKit ?? (keepBrandColors ? doc.brandKit : undefined);

  const requestedPreset = (patchBg.preset as string | undefined) ?? skill.backgroundPreset;
  const requestedMood = (patchBg.stageMood as string | undefined) ?? skill.stageMood;

  const safePreset: BackgroundPreset = VALID_BACKGROUND_PRESETS.has(requestedPreset)
    ? (requestedPreset as BackgroundPreset)
    : doc.background.preset;
  const safeMood: StageMood = VALID_STAGE_MOODS.has(requestedMood)
    ? (requestedMood as StageMood)
    : doc.background.stageMood;

  const light = skill.variableModes?.light;
  const dark = skill.variableModes?.dark;

  const bd = skill.beatDefaults;
  const nextBeats = bd
    ? doc.beats.map((beat) => ({
        ...beat,
        ...(bd.childEntrance ? { childEntrance: bd.childEntrance as LayerEntrance } : {}),
        ...(bd.transitionOut ? { transitionOut: bd.transitionOut as TransitionPreset } : {}),
        ...(bd.staggerMode ? { staggerMode: bd.staggerMode as BeatStaggerMode } : {}),
        ...(typeof bd.staggerStepSec === 'number' ? { staggerStepSec: bd.staggerStepSec } : {}),
        ...(bd.camera
          ? {
              camera: {
                ...beat.camera,
                ...(bd.camera.preset ? { preset: bd.camera.preset as CameraAnglePreset } : {}),
                ...(bd.camera.move
                  ? { move: bd.camera.move as MotionDoc['beats'][number]['camera']['move'] }
                  : {}),
                ...(typeof bd.camera.moveAmount === 'number'
                  ? { moveAmount: bd.camera.moveAmount }
                  : {}),
              },
            }
          : {}),
      }))
    : doc.beats;

  const effectiveAccent = keepBrandColors
    ? (userBrand?.accent ?? doc.brandKit.accent)
    : ((patchBrand.accent as string | undefined) ?? skill.palette.accent);
  const effectiveSecondary = keepBrandColors
    ? (userBrand?.secondary ?? doc.brandKit.secondary)
    : ((patchBrand.secondary as string | undefined) ?? skill.palette.secondary);

  return {
    ...doc,
    format: options?.aspectRatio
      ? { ...doc.format, aspectRatio: options.aspectRatio }
      : doc.format,
    tasteSkillId: skill.id,
    dimensionProfile: skill.dimensionProfile,
    renderMode: (patch?.renderMode as RenderMode | undefined) ?? doc.renderMode,
    motionSignature: {
      entrance: skill.motionSignature.entrance,
      easing: skill.motionSignature.easing,
      transitionOut: skill.motionSignature.transitionOut,
      staggerSec: skill.beatDefaults?.staggerStepSec ?? skill.motionSignature.staggerSec,
    },
    brandKit: {
      ...doc.brandKit,
      ...(keepBrandColors ? (userBrand ?? {}) : patchBrand),
      origin: keepBrandColors ? 'user' : (doc.brandKit.origin ?? 'template'),
      accent: effectiveAccent,
      secondary: effectiveSecondary,
      inkDark: keepBrandColors
        ? (userBrand?.inkDark ?? doc.brandKit.inkDark)
        : ((patchBrand.inkDark as string | undefined) ?? light?.ink ?? skill.palette.ink),
      inkLight: keepBrandColors
        ? (userBrand?.inkLight ?? doc.brandKit.inkLight)
        : ((patchBrand.inkLight as string | undefined) ?? dark?.ink ?? '#F8FAFC'),
      paperWarm: keepBrandColors
        ? (userBrand?.paperWarm ?? doc.brandKit.paperWarm)
        : ((patchBrand.paperWarm as string | undefined) ?? light?.surface ?? skill.palette.surface),
      stageDark: keepBrandColors
        ? (userBrand?.stageDark ?? doc.brandKit.stageDark)
        : ((patchBrand.stageDark as string | undefined) ?? dark?.surface ?? '#0B0D14'),
      variableModes: skill.variableModes
        ? {
            activeMode: skill.variableModes.activeMode,
            light: { ...skill.variableModes.light, accent: effectiveAccent },
            dark: { ...skill.variableModes.dark, accent: effectiveAccent },
          }
        : doc.brandKit.variableModes,
    },
    background: {
      ...doc.background,
      ...patchBg,
      preset: safePreset,
      stageMood: safeMood,
    },
    typography: {
      ...doc.typography,
      ...(patchTypo.archetype ? { archetype: patchTypo.archetype as TypographyArchetype } : {}),
      ...(patchTypo.entranceMode
        ? { entranceMode: patchTypo.entranceMode as MotionDoc['typography']['entranceMode'] }
        : {}),
    },
    audio: {
      ...doc.audio,
      ...(patchAudio.soundPack ? { soundPack: patchAudio.soundPack as SoundPack } : {}),
    },
    globalLayers: buildSkillGlobalLayers(doc.globalLayers, skill.chrome),
    beats: nextBeats,
  };
}

function snapToScale(value: number, scale: number[]): number {
  let nearest = scale[0];
  let bestDist = Math.abs(value - nearest);
  for (let i = 1; i < scale.length; i++) {
    const dist = Math.abs(value - scale[i]);
    if (dist < bestDist) {
      bestDist = dist;
      nearest = scale[i];
    }
  }
  return nearest;
}

export function enforceSkillRulesOnDoc(
  doc: MotionDoc,
  skill: TasteSkillSpec
): { doc: MotionDoc; fixes: string[] } {
  const fixes: string[] = [];
  const rules = skill.rules;
  const patch = skill.docPatch;
  const bd = skill.beatDefaults;

  let nextRenderMode = doc.renderMode;
  if (patch?.renderMode && nextRenderMode !== patch.renderMode) {
    nextRenderMode = patch.renderMode as RenderMode;
    fixes.push(`Enforced renderMode="${nextRenderMode}" from skill docPatch.`);
  }

  let nextBg = doc.background;
  if (patch?.background) {
    const patchBg = patch.background as Partial<MotionDoc['background']>;
    const updatedBg = { ...nextBg };
    let bgChanged = false;
    if (patchBg.family && updatedBg.family !== patchBg.family) {
      updatedBg.family = patchBg.family as BackgroundFamily;
      bgChanged = true;
    }
    if (patchBg.preset && VALID_BACKGROUND_PRESETS.has(patchBg.preset) && updatedBg.preset !== patchBg.preset) {
      updatedBg.preset = patchBg.preset as BackgroundPreset;
      bgChanged = true;
    }
    if (patchBg.stageMood && VALID_STAGE_MOODS.has(patchBg.stageMood) && updatedBg.stageMood !== patchBg.stageMood) {
      updatedBg.stageMood = patchBg.stageMood as StageMood;
      bgChanged = true;
    }
    if (patchBg.lightingRig && updatedBg.lightingRig !== patchBg.lightingRig) {
      updatedBg.lightingRig = patchBg.lightingRig as LightingRig;
      bgChanged = true;
    }
    if (typeof patchBg.textZoneClearMask === 'boolean' && updatedBg.textZoneClearMask !== patchBg.textZoneClearMask) {
      updatedBg.textZoneClearMask = patchBg.textZoneClearMask;
      bgChanged = true;
    }
    if (bgChanged) {
      nextBg = updatedBg;
      fixes.push(`Enforced background (${updatedBg.preset}/${updatedBg.stageMood}) from skill docPatch.`);
    }
  }

  let nextTypo = doc.typography;
  if (patch?.typography) {
    const patchTypo = patch.typography as Partial<MotionDoc['typography']>;
    const updatedTypo = { ...nextTypo };
    let typoChanged = false;
    if (patchTypo.archetype && updatedTypo.archetype !== patchTypo.archetype) {
      updatedTypo.archetype = patchTypo.archetype as TypographyArchetype;
      typoChanged = true;
    }
    if (patchTypo.entranceMode && updatedTypo.entranceMode !== patchTypo.entranceMode) {
      updatedTypo.entranceMode = patchTypo.entranceMode;
      typoChanged = true;
    }
    if (typoChanged) {
      nextTypo = updatedTypo;
      fixes.push(`Enforced typography (${updatedTypo.archetype}/${updatedTypo.entranceMode}) from skill docPatch.`);
    }
  }

  let nextAudio = doc.audio;
  if (patch?.audio) {
    const patchAudio = patch.audio as Partial<MotionDoc['audio']>;
    if (patchAudio.soundPack && nextAudio.soundPack !== patchAudio.soundPack) {
      nextAudio = { ...nextAudio, soundPack: patchAudio.soundPack as SoundPack };
      fixes.push(`Enforced audio.soundPack="${patchAudio.soundPack}" from skill docPatch.`);
    }
  }

  const fallbackEntrance = (bd?.childEntrance ?? skill.motionSignature.entrance) as LayerEntrance;
  const fallbackEasing = skill.motionSignature.easing as LayerEasing;
  const fallbackTransition = (bd?.transitionOut ??
    skill.motionSignature.transitionOut ??
    rules?.allowedTransitions?.[0]) as TransitionPreset;

  const forbiddenEntrances = new Set(rules?.forbiddenEntrances ?? []);
  const allowedTransitions = rules?.allowedTransitions?.length
    ? new Set(rules.allowedTransitions)
    : null;

  const nextBeats = doc.beats.map((beat) => {
    let beatChanged = false;
    let nextTransitionOut = beat.transitionOut;
    let nextChildEntrance = beat.childEntrance;

    if (allowedTransitions && !allowedTransitions.has(beat.transitionOut)) {
      fixes.push(
        `Beat ${beat.id}: replaced disallowed transitionOut "${beat.transitionOut}" with "${fallbackTransition}".`
      );
      nextTransitionOut = fallbackTransition;
      beatChanged = true;
    }

    if (beat.childEntrance && forbiddenEntrances.has(beat.childEntrance)) {
      fixes.push(
        `Beat ${beat.id}: replaced forbidden childEntrance "${beat.childEntrance}" with "${fallbackEntrance}".`
      );
      nextChildEntrance = fallbackEntrance;
      beatChanged = true;
    }

    const nextLayers = beat.layers.map((layer) => {
      let layerChanged = false;
      const updated: StageLayer = { ...layer };

      if (forbiddenEntrances.has(updated.entrance)) {
        fixes.push(
          `Layer ${updated.id}: replaced forbidden entrance "${updated.entrance}" with "${fallbackEntrance}".`
        );
        updated.entrance = fallbackEntrance;
        layerChanged = true;
      }

      if (updated.easing && forbiddenEntrances.has(updated.easing)) {
        fixes.push(
          `Layer ${updated.id}: replaced forbidden easing "${updated.easing}" with "${fallbackEasing}".`
        );
        updated.easing = fallbackEasing;
        layerChanged = true;
      }

      if (rules?.glassmorphic === 'forbidden') {
        if (updated.fillMode === 'glass') {
          fixes.push(`Layer ${updated.id}: stripped forbidden fillMode="glass" -> "solid".`);
          updated.fillMode = 'solid';
          layerChanged = true;
        }
        if (updated.glassmorphic?.enabled) {
          fixes.push(`Layer ${updated.id}: disabled forbidden glassmorphic surface.`);
          updated.glassmorphic = { ...updated.glassmorphic, enabled: false };
          layerChanged = true;
        }
      }

      if (typeof rules?.maxRadiusPx === 'number') {
        const maxR = rules.maxRadiusPx;
        if (updated.boxStyle && typeof updated.boxStyle.radiusPx === 'number' && updated.boxStyle.radiusPx > maxR) {
          fixes.push(
            `Layer ${updated.id}: clamped boxStyle.radiusPx ${updated.boxStyle.radiusPx} -> ${maxR}.`
          );
          updated.boxStyle = { ...updated.boxStyle, radiusPx: maxR };
          layerChanged = true;
        }
        if (typeof updated.widgetCornerRadius === 'number' && updated.widgetCornerRadius > maxR) {
          fixes.push(
            `Layer ${updated.id}: clamped widgetCornerRadius ${updated.widgetCornerRadius} -> ${maxR}.`
          );
          updated.widgetCornerRadius = maxR;
          layerChanged = true;
        }
        if (typeof updated.mediaCornerRadius === 'number' && updated.mediaCornerRadius > maxR) {
          fixes.push(
            `Layer ${updated.id}: clamped mediaCornerRadius ${updated.mediaCornerRadius} -> ${maxR}.`
          );
          updated.mediaCornerRadius = maxR;
          layerChanged = true;
        }
      }

      if (
        rules?.fontSizeMuScale?.length &&
        (updated.kind === 'text' || updated.kind === 'metric') &&
        typeof updated.fontSizeMu === 'number'
      ) {
        const snapped = snapToScale(updated.fontSizeMu, rules.fontSizeMuScale);
        if (Math.abs(snapped - updated.fontSizeMu) > 1e-6) {
          fixes.push(
            `Layer ${updated.id}: snapped fontSizeMu ${updated.fontSizeMu} -> ${snapped}.`
          );
          updated.fontSizeMu = snapped;
          layerChanged = true;
        }
      }

      if (rules?.loopMotion === 'none' && updated.loopMotion && updated.loopMotion !== 'none') {
        fixes.push(`Layer ${updated.id}: cleared forbidden loopMotion "${updated.loopMotion}".`);
        updated.loopMotion = 'none';
        layerChanged = true;
      }

      if (rules?.particleBurst === 'forbidden' && updated.particleBurst) {
        fixes.push(`Layer ${updated.id}: removed forbidden particleBurst.`);
        updated.particleBurst = undefined;
        layerChanged = true;
      }

      // Phase 2c visual quality: contrast floor for custom-colored text/metric layers.
      if (rules?.minContrast && (updated.kind === 'text' || updated.kind === 'metric') && updated.colorTone === 'custom' && updated.customColor && /^#[0-9A-Fa-f]{6}$/.test(updated.customColor)) {
        const baseHex = (skill.palette?.surface || '#FFFFFF');
        const need = (updated.fontSizeMu ?? 5) >= 6 ? rules.minContrast.largeText : rules.minContrast.smallText;
        const ratioNow = wcagContrastRatio(updated.customColor, baseHex);
        if (ratioNow < need) {
          const fixed = pickReadableInk(baseHex, skill.palette?.ink);
          fixes.push(`Layer ${updated.id}: raised customColor contrast ${ratioNow.toFixed(2)}:1 -> ${wcagContrastRatio(fixed, baseHex).toFixed(2)}:1 (skill palette ink).`);
          updated.customColor = fixed;
          layerChanged = true;
        }
      }
      // Phase 2c: accent min size — tiny accent text reads as noise; bump to floor.
      if (typeof rules?.accentTextMinFontSizeMu === 'number' && updated.colorTone === 'accent' && updated.kind === 'text' && (updated.fontSizeMu ?? 99) < rules.accentTextMinFontSizeMu) {
        fixes.push(`Layer ${updated.id}: raised accent text fontSizeMu ${updated.fontSizeMu} -> ${rules.accentTextMinFontSizeMu}.`);
        updated.fontSizeMu = rules.accentTextMinFontSizeMu;
        layerChanged = true;
      }

      if (rules?.shadow === 'none' && updated.shadow && updated.shadow !== 'none') {
        fixes.push(`Layer ${updated.id}: cleared forbidden shadow "${updated.shadow}".`);
        updated.shadow = 'none';
        layerChanged = true;
      }

      if (layerChanged) beatChanged = true;
      return layerChanged ? updated : layer;
    });

    // Phase 2c/3 visual quality: per-beat caps (accent layers, total layers, distinct left edges are report-only via fixes when over).
    let cappedLayers = nextLayers;
    if (typeof rules?.maxAccentLayersPerBeat === 'number') {
      const accents = cappedLayers.map((l, i) => ({ l, i })).filter(({ l }) => l.colorTone === 'accent');
      if (accents.length > rules.maxAccentLayersPerBeat) {
        const demote = new Set(accents.slice(rules.maxAccentLayersPerBeat).map(({ i }) => i));
        cappedLayers = cappedLayers.map((l, i) => {
          if (!demote.has(i)) return l;
          fixes.push(`Beat ${beat.id}: demoted excess accent layer ${l.id} to primary (maxAccentLayersPerBeat=${rules.maxAccentLayersPerBeat}).`);
          beatChanged = true;
          return { ...l, colorTone: 'primary' as const };
        });
      }
    }
    if (typeof rules?.maxLayersPerBeat === 'number' && cappedLayers.length > rules.maxLayersPerBeat) {
      fixes.push(`Beat ${beat.id}: ${cappedLayers.length} layers exceeds maxLayersPerBeat=${rules.maxLayersPerBeat} (density warning; layers kept).`);
    }
    if (typeof rules?.maxDistinctLeftEdgesPerBeat === 'number') {
      const edges = new Set(cappedLayers.map((l) => Math.round(l.x)));
      if (edges.size > rules.maxDistinctLeftEdgesPerBeat) {
        fixes.push(`Beat ${beat.id}: ${edges.size} distinct left edges exceeds maxDistinctLeftEdgesPerBeat=${rules.maxDistinctLeftEdgesPerBeat} (alignment warning).`);
      }
    }
    // Copy-length discipline (headline/body char budgets).
    const copyRules = (skill as { copyRules?: { maxHeadlineChars?: number; maxBodyChars?: number } }).copyRules;
    if (copyRules?.maxHeadlineChars || copyRules?.maxBodyChars) {
      cappedLayers = cappedLayers.map((l) => {
        if (l.kind !== 'text' || !l.text) return l;
        const isHeadline = (l.textRole ?? 'title') === 'title' || (l.fontSizeMu ?? 0) >= 6;
        const cap = isHeadline ? copyRules.maxHeadlineChars : copyRules.maxBodyChars;
        if (cap && l.text.length > cap) {
          fixes.push(`Layer ${l.id}: truncated text ${l.text.length} -> ${cap} chars (skill copy budget).`);
          beatChanged = true;
          return { ...l, text: l.text.slice(0, cap) };
        }
        return l;
      });
    }

    if (!beatChanged) return beat;
    return {
      ...beat,
      transitionOut: nextTransitionOut,
      childEntrance: nextChildEntrance,
      layers: cappedLayers,
    };
  });

  const nextGlobalLayers = skill.chrome?.length
    ? buildSkillGlobalLayers(doc.globalLayers, skill.chrome)
    : doc.globalLayers;

  const nextDoc: MotionDoc = {
    ...doc,
    renderMode: nextRenderMode,
    background: nextBg,
    typography: nextTypo,
    audio: nextAudio,
    globalLayers: nextGlobalLayers,
    beats: nextBeats,
  };

  return { doc: nextDoc, fixes };
}
