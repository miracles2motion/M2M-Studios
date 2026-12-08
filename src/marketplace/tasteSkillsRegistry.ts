import type {
  BackgroundPreset,
  MotionDoc,
  StageLayer,
  StageMood,
} from '../types/motionDoc';
import type {
  DimensionProfile,
  MotionDna,
  SkillComponentRecipe,
  SkillVariableModes,
  TasteSkillSpec,
} from './tasteSkillTypes';
import { pickReadableInk } from './wcagContrast';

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
  }
): RecipeSeed[] {
  return [
    {
      id: `${prefix}-hero-title`,
      name: labels.heroTitle,
      category: 'text',
      description: 'Primary typographic headline anchored to the skill grid.',
      radiusPx,
      slots: ['headline', 'kicker'],
      layers: [
        {
          kind: 'text',
          name: labels.heroTitle,
          text: 'Design with *intentional* rhythm',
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
          fillMode: 'glass',
          colorTone: 'accent',
          entrance,
        },
        {
          kind: 'text',
          name: `${labels.cardName} Copy`,
          text: 'Focused narrative beat',
          textRole: 'title',
          fontSizeMu: 4.2,
          fontWeight: 700,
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
      radiusPx: Math.max(radiusPx, 16),
      slots: ['label'],
      accentFill: true,
      layers: [
        {
          kind: 'text',
          name: labels.calloutName,
          text: 'CHAPTER 01 · SIGNAL',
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
          metricValue: '98.4%',
          metricLabel: 'Verified fidelity',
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
      description: 'Tactile pill badge for states, timestamps, or category tags.',
      radiusPx: 999,
      slots: ['text'],
      layers: [
        {
          kind: 'shape',
          name: labels.pillName,
          shapeKind: 'pillLine',
          widthPct: 34,
          fillMode: 'solid',
          colorTone: 'accent',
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
          kind: 'shape',
          name: `${labels.buttonName} Surface`,
          shapeKind: 'highlightBlock',
          widthPct: 42,
          fillMode: 'solid',
          colorTone: 'accent',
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
      slots: ['heading', 'items'],
      layers: [
        {
          kind: 'widget',
          name: labels.bannerName,
          widgetKind: 'BarGrowth',
          widthPct: 78,
          entrance,
        },
      ],
    },
  ];
}

function hybrid3dSeeds(
  prefix: string,
  entrance: StageLayer['entrance'],
  radiusPx: number,
  primitiveShape: NonNullable<StageLayer['primitiveShape']>,
  material3d: NonNullable<StageLayer['material3d']>,
  shaderPreset: NonNullable<StageLayer['shaderPreset']>,
  accentHex: string,
  secondaryHex: string,
  labels: {
    hero3d: string;
    shaderBackdrop: string;
    specCard: string;
    hudTag: string;
    titleLockup: string;
    calloutChip: string;
    metricBlock: string;
  }
): RecipeSeed[] {
  return [
    {
      id: `${prefix}-hero-3d`,
      name: labels.hero3d,
      category: '3d',
      description: 'Hero procedural 3D hardware/object centerpiece with calibrated lighting.',
      radiusPx,
      slots: ['color', 'angle'],
      layers: [
        {
          kind: 'model3d',
          name: labels.hero3d,
          assembly3d: 'Primitive3D',
          primitiveShape,
          material3d,
          primitiveColor: accentHex,
          widthPct: 38,
          rot3dX: 10,
          rot3dY: -18,
          spinSpeed: 0.14,
          entrance,
        },
      ],
    },
    {
      id: `${prefix}-shader-stage`,
      name: labels.shaderBackdrop,
      category: '3d',
      description: 'Procedural GLSL shader surface for atmospheric depth behind typography.',
      radiusPx,
      slots: ['intensity', 'speed'],
      layers: [
        {
          kind: 'model3d',
          name: labels.shaderBackdrop,
          assembly3d: 'ShaderStage3D',
          shaderPreset,
          shaderIntensity: 0.9,
          shaderSpeed: 0.85,
          primitiveColor: accentHex,
          emissiveColor: secondaryHex,
          widthPct: 54,
          entrance: 'focusPull',
        },
      ],
    },
    {
      id: `${prefix}-spec-card`,
      name: labels.specCard,
      category: 'card',
      description: 'Floating glass or anodized spec card paired with 3D subject.',
      radiusPx,
      slots: ['title', 'specs'],
      layers: [
        {
          kind: 'shape',
          name: labels.specCard,
          shapeKind: 'frameBox',
          widthPct: 62,
          fillMode: 'glass',
          colorTone: 'accent',
          entrance,
        },
      ],
    },
    {
      id: `${prefix}-hud-tag`,
      name: labels.hudTag,
      category: 'hud',
      description: 'Technical callout tag with hairline reticle and mono telemetry.',
      radiusPx: Math.min(radiusPx, 8),
      slots: ['code', 'detail'],
      layers: [
        {
          kind: 'text',
          name: labels.hudTag,
          text: 'SPEC · 60FPS · PBR',
          textRole: 'monoLabel',
          fontSizeMu: 2.6,
          fontWeight: 600,
          widthPct: 48,
          align: 'left',
          entrance,
        },
      ],
    },
    {
      id: `${prefix}-title-lockup`,
      name: labels.titleLockup,
      category: 'text',
      description: 'Display headline lockup balanced against the 3D focal point.',
      radiusPx,
      slots: ['headline', 'subhead'],
      layers: [
        {
          kind: 'text',
          name: labels.titleLockup,
          text: 'Precision in *every* dimension',
          textRole: 'hero',
          fontSizeMu: 6.4,
          fontWeight: 800,
          widthPct: 80,
          align: 'left',
          entrance,
        },
      ],
    },
    {
      id: `${prefix}-callout-chip`,
      name: labels.calloutChip,
      category: 'callout',
      description: 'Accent pill chip highlighting material or architectural breakthroughs.',
      radiusPx: 999,
      slots: ['label'],
      accentFill: true,
      layers: [
        {
          kind: 'shape',
          name: labels.calloutChip,
          shapeKind: 'pillLine',
          widthPct: 32,
          fillMode: 'solid',
          colorTone: 'accent',
          entrance,
        },
      ],
    },
    {
      id: `${prefix}-metric-block`,
      name: labels.metricBlock,
      category: 'hud',
      description: 'Keynote-grade KPI readout with crisp snap lock.',
      radiusPx,
      slots: ['value', 'unit'],
      layers: [
        {
          kind: 'metric',
          name: labels.metricBlock,
          metricValue: '2.4×',
          metricLabel: 'Optical clarity',
          fontSizeMu: 11,
          widthPct: 58,
          align: 'left',
          entrance: 'scaleSnapLock',
        },
      ],
    },
  ];
}

export const BUILTIN_TASTE_SKILLS: TasteSkillSpec[] = [
  // 1. Swiss Brutalist Grid (2D)
  makeBuiltinSkill(
    {
      id: 'swiss-brutalist-grid',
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
        easing: 'overshootSnap',
        transitionOut: 'splitColumnShutter',
        staggerSec: 0.06,
      },
      motionDna: {
        easingFamily: 'cubic-bezier(0.16, 1, 0.3, 1)',
        staggerCadenceMs: 60,
        overshootRatio: 0.04,
        velocityPeak: 1.85,
        spatialAxes: ['x', 'y'],
      },
      tasteDials: { motionIntensity: 68, visualDensity: 54, spatialVariance: 32 },
      palette: {
        surface: '#F4F1EA',
        card: '#FFFFFF',
        ink: '#121212',
        mutedInk: '#57534E',
        accent: '#E12D1E',
        secondary: '#1D4ED8',
        border: '#D6D1C7',
      },
      variableModes: {
        activeMode: 'light',
        light: {
          surface: '#F4F1EA',
          card: '#FFFFFF',
          ink: '#121212',
          mutedInk: '#57534E',
          border: '#D6D1C7',
          accent: '#E12D1E',
        },
        dark: {
          surface: '#111111',
          card: '#1C1C1C',
          ink: '#F5F3EE',
          mutedInk: '#A8A29E',
          border: '#323232',
          accent: '#FF453A',
        },
      },
      backgroundPreset: 'swissHairlineGrid',
      stageMood: 'warmPaper',
      antiSlopBans: [
        'No soft blurred neon glows or purple SaaS gradients',
        'No rounded bubbly 24px corners — keep radii 0px–4px',
        'No bouncy cartoon springs on editorial headlines',
      ],
    },
    standard2dSeeds('swiss', 'editorialMaskSlide', 2, {
      heroTitle: 'Grid Manifesto Title',
      cardName: 'Index Ledger Card',
      calloutName: 'Vermilion Folio Tag',
      metricName: 'Columnar KPI Block',
      pillName: 'Hairline Rule Pill',
      buttonName: 'Brutalist CTA Slab',
      bannerName: 'Tabular Growth Strip',
    })
  ),

  // 2. Kinetic Typography Manifesto (2D)
  makeBuiltinSkill(
    {
      id: 'kinetic-typography-manifesto',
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
    },
    standard2dSeeds('kinetic', 'wordBlurRise', 6, {
      heroTitle: 'Velocity Statement',
      cardName: 'Punchline Frame',
      calloutName: 'Acid Tempo Stamp',
      metricName: 'Impact Counter',
      pillName: 'Beat Marker Pill',
      buttonName: 'Manifesto CTA Bar',
      bannerName: 'Cadence Progress Rail',
    })
  ),

  // 3. Tactile SaaS Cursor Demo (2D)
  makeBuiltinSkill(
    {
      id: 'tactile-saas-cursor-demo',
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
    },
    standard2dSeeds('saas', 'popSpring', 12, {
      heroTitle: 'Product Feature Header',
      cardName: 'Interactive UI Window',
      calloutName: 'Cursor Tooltip Pill',
      metricName: 'Conversion Telemetry',
      pillName: 'Live Status Badge',
      buttonName: 'Primary Action Button',
      bannerName: 'Workflow Bar Chart',
    })
  ),

  // 4. Editorial Data Storytelling (2D)
  makeBuiltinSkill(
    {
      id: 'editorial-data-storytelling',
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
    },
    standard2dSeeds('data', 'slideUp', 4, {
      heroTitle: 'Editorial Deck Headline',
      cardName: 'Footnote Analysis Card',
      calloutName: 'Source Citation Tag',
      metricName: 'Anchored Data Figure',
      pillName: 'Series Legend Chip',
      buttonName: 'Highlight Band',
      bannerName: 'Comparative Bar Panel',
    })
  ),

  // 5. Hand-Crafted Sketch Boil (2D)
  makeBuiltinSkill(
    {
      id: 'hand-crafted-sketch-boil',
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
    },
    standard2dSeeds('sketch', 'scaleSnapLock', 10, {
      heroTitle: 'Storybook Display Title',
      cardName: 'Index Note Card',
      calloutName: 'Margin Sketch Tag',
      metricName: 'Hand-Inked Stat',
      pillName: 'Ochre Ribbon Chip',
      buttonName: 'Stamp Action Block',
      bannerName: 'Analog Tally Chart',
    })
  ),

  // 6. Vox Documentary Explainer (2D)
  makeBuiltinSkill(
    {
      id: 'vox-documentary-explainer',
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
    },
    standard2dSeeds('vox', 'highlightSweep', 4, {
      heroTitle: 'Explainer Chapter Card',
      cardName: 'Evidence Dossier Card',
      calloutName: 'Highlighter Strip',
      metricName: 'Documentary Figure',
      pillName: 'Timeline Year Tag',
      buttonName: 'Key Takeaway Bar',
      bannerName: 'Historical Comparison',
    })
  ),

  // 7. Anime Cel Motion Poster (2D)
  makeBuiltinSkill(
    {
      id: 'anime-cel-motion-poster',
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
    },
    standard2dSeeds('anime', 'scaleSnapLock', 2, {
      heroTitle: 'Poster Impact Title',
      cardName: 'Manga Panel Frame',
      calloutName: 'Episode Stamp Pill',
      metricName: 'Power Stat Readout',
      pillName: 'Kinetic Slash Badge',
      buttonName: 'Action Trigger Plate',
      bannerName: 'Energy Meter Strip',
    })
  ),

  // 8. Editorial Daylight Glass (2D+3D)
  makeBuiltinSkill(
    {
      id: 'editorial-daylight-glass',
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
    },
    hybrid3dSeeds(
      'daylight-glass',
      'focusPull',
      18,
      'roundedCube',
      'fresnelGlass',
      'flutedGlass',
      '#0284C7',
      '#6366F1',
      {
        hero3d: 'Refractive Glass Prism',
        shaderBackdrop: 'Fluted Glass Field',
        specCard: 'Frosted Spec Sheet',
        hudTag: 'Optical Index Tag',
        titleLockup: 'Daylight Hero Lockup',
        calloutChip: 'Clarity Pill',
        metricBlock: 'Luminescence Stat',
      }
    )
  ),

  // 9. Obsidian Macro Hardware (2D+3D)
  makeBuiltinSkill(
    {
      id: 'obsidian-macro-hardware',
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
    },
    hybrid3dSeeds(
      'obsidian-hw',
      'scaleSnapLock',
      10,
      'phone',
      'brushedMetal',
      'liquidChrome',
      '#F59E0B',
      '#94A3B8',
      {
        hero3d: 'Machined Chassis 3D',
        shaderBackdrop: 'Liquid Chrome Horizon',
        specCard: 'Anodized Spec Card',
        hudTag: 'Tolerance Telemetry',
        titleLockup: 'Industrial Headline',
        calloutChip: 'Amber Rim Tag',
        metricBlock: 'Hardware Benchmark',
      }
    )
  ),

  // 10. Organic Bioluminescence Sheet3D (2D+3D)
  makeBuiltinSkill(
    {
      id: 'organic-bioluminescence-sheet3d',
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
    },
    hybrid3dSeeds(
      'biolum',
      'wordBlurRise',
      20,
      'sphere',
      'foliageSSS',
      'volumetricAurora',
      '#2DD4BF',
      '#A3E635',
      {
        hero3d: 'Bioluminescent Orb',
        shaderBackdrop: 'Volumetric Aurora Curtain',
        specCard: 'Translucent Reef Card',
        hudTag: 'Depth Sensor Label',
        titleLockup: 'Ethereal Display Title',
        calloutChip: 'Luminous Pulse Pill',
        metricBlock: 'Vitality Readout',
      }
    )
  ),

  // 11. Keynote Bento Hardware (2D+3D)
  makeBuiltinSkill(
    {
      id: 'keynote-bento-hardware',
      name: 'Keynote Bento Hardware',
      tagline: 'Stage-ready bento grids paired with sculpted 3D hardware callouts and sapphire highlights.',
      dimensionProfile: '2d+3d',
      category: 'cinema-3d',
      autoinvoke: true,
      keywords: ['keynote', 'bento', 'launch', 'apple', '3d', 'grid', 'hardware', 'presentation'],
      fontPairing: {
        display: 'SF Pro Display / Plus Jakarta Sans',
        body: 'Inter',
        mono: 'JetBrains Mono',
      },
      motionSignature: {
        entrance: 'popSpring',
        easing: 'springGentle',
        transitionOut: 'softScaleThrough',
        staggerSec: 0.06,
      },
      motionDna: {
        easingFamily: 'spring(1, 200, 26)',
        staggerCadenceMs: 60,
        overshootRatio: 0.05,
        velocityPeak: 1.6,
        spatialAxes: ['x', 'y', 'z', 'scale'],
      },
      tasteDials: { motionIntensity: 76, visualDensity: 74, spatialVariance: 58 },
      palette: {
        surface: '#0C0E14',
        card: '#161A24',
        ink: '#F8FAFC',
        mutedInk: '#94A3B8',
        accent: '#3B82F6',
        secondary: '#A855F7',
        border: '#262C3D',
      },
      variableModes: {
        activeMode: 'dark',
        light: {
          surface: '#F5F7FA',
          card: '#FFFFFF',
          ink: '#0F172A',
          mutedInk: '#475569',
          border: '#DDE3EC',
          accent: '#2563EB',
        },
        dark: {
          surface: '#0C0E14',
          card: '#161A24',
          ink: '#F8FAFC',
          mutedInk: '#94A3B8',
          border: '#262C3D',
          accent: '#3B82F6',
        },
      },
      backgroundPreset: 'brushedTitanium',
      stageMood: 'studioCycloramaDark',
      antiSlopBans: [
        'No misaligned bento tiles — keep uniform gap rhythm',
        'No more than 1 hero 3D focal object per beat',
        'Keep stat callouts punchy (1 big number + 2-word label)',
      ],
    },
    hybrid3dSeeds(
      'keynote-bento',
      'popSpring',
      16,
      'roundedCube',
      'glossyVinylToy',
      'liquidGlass',
      '#3B82F6',
      '#A855F7',
      {
        hero3d: 'Keynote Core Module',
        shaderBackdrop: 'Liquid Glass Backplate',
        specCard: 'Bento Feature Tile',
        hudTag: 'Chip Architecture Tag',
        titleLockup: 'Keynote Reveal Headline',
        calloutChip: 'Sapphire Badge',
        metricBlock: 'Speedup Multiplier',
      }
    )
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

export function importMarkdownSkill(markdown: string, filename?: string): TasteSkillSpec {
  const trimmed = markdown.trim();
  const titleMatch = trimmed.match(/^#\s+(?:Taste Skill:\s*)?(.+)$/m);
  const name =
    titleMatch?.[1]?.trim() ||
    (filename ? filename.replace(/\.(md|markdown|txt)$/i, '').replace(/[-_]+/g, ' ') : 'Imported Taste Skill');
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || `imported-${Date.now().toString(36)}`;

  const is3d = /\b(2d\+3d|3d|three\.js|shader|pbr|mesh)\b/i.test(trimmed);
  const hexes = Array.from(new Set(trimmed.match(/#[0-9a-fA-F]{6}\b/g) ?? []));
  const palette = {
    surface: hexes[0] ?? '#0F111A',
    card: hexes[1] ?? '#181C2A',
    ink: hexes[2] ?? '#F8FAFC',
    mutedInk: '#94A3B8',
    accent: hexes[3] ?? hexes[0] ?? '#6366F1',
    secondary: hexes[4] ?? '#22D3EE',
    border: '#2B3245',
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

  const motionDna: MotionDna = {
    easingFamily: 'cubic-bezier(0.22, 1, 0.36, 1)',
    staggerCadenceMs: 70,
    overshootRatio: 0.06,
    velocityPeak: 1.65,
    spatialAxes: is3d ? ['x', 'y', 'z'] : ['x', 'y'],
  };

  const components = buildRecipes(
    palette,
    standard2dSeeds(slug, 'wordBlurRise', 10, {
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
    tagline: 'Imported custom Taste Skill from Markdown specification.',
    dimensionProfile: is3d ? '2d+3d' : '2d',
    category: 'custom',
    autoinvoke: false,
    keywords: [slug, 'imported', 'custom'],
    fontPairing: { display: 'Inter Display', body: 'Inter', mono: 'JetBrains Mono' },
    motionSignature: {
      entrance: 'wordBlurRise',
      easing: 'springGentle',
      transitionOut: 'blurCrossfade',
      staggerSec: 0.07,
    },
    motionDna,
    tasteDials: { motionIntensity: 68, visualDensity: 58, spatialVariance: 45 },
    palette,
    variableModes,
    backgroundPreset: is3d ? 'flutedGlassRefraction' : 'swissHairlineGrid',
    stageMood: 'obsidianInk',
    antiSlopBans: [
      'Follow imported SKILL.md rules strictly',
      'Maintain consistent typography and spacing rhythm',
    ],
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

export function applyTasteSkillToDoc(doc: MotionDoc, skill: TasteSkillSpec): MotionDoc {
  const safePreset: BackgroundPreset = VALID_BACKGROUND_PRESETS.has(skill.backgroundPreset)
    ? (skill.backgroundPreset as BackgroundPreset)
    : doc.background.preset;
  const safeMood: StageMood = VALID_STAGE_MOODS.has(skill.stageMood)
    ? (skill.stageMood as StageMood)
    : doc.background.stageMood;

  const light = skill.variableModes?.light;
  const dark = skill.variableModes?.dark;

  return {
    ...doc,
    tasteSkillId: skill.id,
    dimensionProfile: skill.dimensionProfile,
    motionSignature: {
      entrance: skill.motionSignature.entrance,
      easing: skill.motionSignature.easing,
      transitionOut: skill.motionSignature.transitionOut,
      staggerSec: skill.motionSignature.staggerSec,
    },
    brandKit: {
      ...doc.brandKit,
      accent: skill.palette.accent,
      secondary: skill.palette.secondary,
      inkDark: light?.ink ?? skill.palette.ink,
      inkLight: dark?.ink ?? '#F8FAFC',
      paperWarm: light?.surface ?? skill.palette.surface,
      stageDark: dark?.surface ?? '#0B0D14',
      variableModes: skill.variableModes
        ? {
            activeMode: skill.variableModes.activeMode,
            light: { ...skill.variableModes.light },
            dark: { ...skill.variableModes.dark },
          }
        : doc.brandKit.variableModes,
    },
    background: {
      ...doc.background,
      preset: safePreset,
      stageMood: safeMood,
    },
  };
}
