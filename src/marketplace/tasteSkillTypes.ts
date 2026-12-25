import type { MotionDoc, StageLayer } from '../types/motionDoc';
import type { SkillAudioIdentity, SkillCameraGrammar, SkillLookDev3d } from '../types/packSchema';

export type DimensionProfile = '2d' | '2d+3d' | '3d';

export interface MotionDna {
  easingFamily: string;
  staggerCadenceMs: number;
  overshootRatio: number;
  velocityPeak: number;
  spatialAxes: string[];
}

export interface SkillVariableModePalette {
  surface: string;
  card: string;
  ink: string;
  mutedInk?: string;
  border?: string;
  accent: string;
  secondary?: string;
  inkDark?: string;
  inkLight?: string;
}

export interface SkillVariableModes {
  activeMode: 'light' | 'dark';
  light: SkillVariableModePalette;
  dark: SkillVariableModePalette;
}

type DeepPartial<T> = T extends readonly (infer Item)[] ? DeepPartial<Item>[] : T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T;
export type SkillRecipeLayer = DeepPartial<StageLayer>;

export interface SkillComponentRecipe {
  id: string;
  name: string;
  category: 'surface' | 'card' | 'callout' | 'control' | 'text' | 'hud' | '3d' | (string & {});
  description: string;
  previewBg?: string;
  previewAccent?: string;
  previewInk?: string;
  previewBorder?: string;
  previewRadiusPx?: number;
  previewFillToken?: 'surface' | 'card' | 'accent';
  colorRoles?: Record<string, 'surface' | 'card' | 'ink' | 'mutedInk' | 'border' | 'accent' | 'secondary' | 'contrastInk'>;
  slots?: string[];
  layers: SkillRecipeLayer[];
  /** Skill v2.1 — orientation-aware stamp sizing (legacy recipes omit it). */
  responsive?: {
    sizing: 'hug' | 'fill' | 'fixed';
    /** Spec (Part 7): hard floor for the stamped root box. */
    minWidthPx?: number;
    /** Spec (Part 7): per-orientation width ceilings (e.g. {"9:16": 84, "16:9": 38}). */
    maxWidthPctByAspectRatio?: Record<string, number>;
    /** Keep the authored tilt when the stamp is re-flowed. */
    preserveTiltDeg?: boolean;
    /** Convenience width (percent) when a single budget fits all orientations. */
    widthPct?: number;
    minHeightPct?: number;
  };
}

export interface SkillDocPatch {
  dimensionProfile?: DimensionProfile;
  renderMode?: string;
  motionSignature?: Partial<TasteSkillSpec['motionSignature']>;
  tasteSkillId?: string;
  background?: Record<string, unknown>;
  typography?: Record<string, unknown>;
  brandKit?: Record<string, unknown>;
  audio?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface SkillBeatDefaults {
  childEntrance?: string;
  transitionOut?: string;
  staggerMode?: string;
  staggerStepSec?: number;
  camera?: {
    preset?: string;
    move?: string;
    moveAmount?: number;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export type SkillChromeLayer = SkillRecipeLayer & { placement?: 'belowBeat' | 'aboveBeat'; beatRange?: [number, number] };
// Builtins are arrays; authored v2 packages may retain the object envelope.
// The array-compatible view keeps existing callers typed while `globalLayers` remains available.
export type SkillChrome = (SkillChromeLayer[] & { globalLayers?: SkillChromeLayer[] }) | { globalLayers: SkillChromeLayer[]; length?: undefined; some?: undefined; [key: string]: unknown };

/** Skill v2.1 — orientation-polymorphic grid overrides keyed by "16:9" | "9:16" | "1:1" | "4:5". */
export interface SkillGridByAspectRatio {
  columns?: number;
  marginPct?: number;
  gutterPct?: number;
  columnStartsPct?: number[];
  spanWidthsPct?: Record<string, number>;
  bands?: {
    headerY: [number, number];
    bodyY: [number, number];
    footerY: [number, number];
  };
}

export interface SkillGridSpec {
  columns: number;
  marginPct: number;
  gutterPct: number;
  columnStartsPct: number[];
  spanWidthsPct: Record<string, number>;
  bands: {
    headerY: [number, number];
    bodyY: [number, number];
    footerY: [number, number];
  };
  /** Skill v2.1 — per-orientation overrides (legacy v2.0 grids omit this). */
  byAspectRatio?: Partial<Record<string, SkillGridByAspectRatio>>;
}

export interface SkillPlateSlot {
  slot: string;
  kind: string;
  x: number;
  y: number;
  widthPct: number;
  fontSizeMu?: number;
  align?: 'left' | 'center' | 'right';
  componentId?: string;
}

/** Skill v2.1 — per-orientation plate behavior. */
export interface SkillPlateByAspectRatio {
  headerAlign?: 'left' | 'center' | 'right';
  heroPlacement?: 'aboveHeader' | 'belowHeader' | 'inline';
  maxHeadlineWords?: number;
}

export interface SkillPlateSpec {
  id: string;
  name: string;
  description: string;
  slots: SkillPlateSlot[];
  camera?: SkillBeatDefaults['camera'];
  colorMode?: 'dark' | 'light' | 'accent';
  backgroundOverride?: Record<string, unknown>;
  /** Skill v2.1 — StageRoot flow used when this plate composes a beat. */
  flow?: 'autoSplitToStack' | 'column' | 'row' | 'heroBackdrop' | 'centeredStatement';
  /** Skill v2.1 — per-orientation overrides (legacy plates omit this). */
  byAspectRatio?: Partial<Record<string, SkillPlateByAspectRatio>>;
}

export interface SkillRulesSpec {
  allowedTransitions?: string[];
  forbiddenTransitions?: string[];
  forbiddenEntrances?: string[];
  loopMotion?: 'none' | 'subtle' | 'any';
  particleBurst?: 'forbidden' | 'allowed';
  shadow?: 'none' | 'hard' | 'soft';
  glassmorphic?: boolean | 'forbidden' | 'allowed';
  maxRadiusPx?: number;
  pillRadiusExempt?: boolean;
  maxAccentLayersPerBeat?: number;
  maxDistinctLeftEdgesPerBeat?: number;
  maxLayersPerBeat?: number;
  fontSizeMuScale?: number[];
  accentTextMinFontSizeMu?: number;
  minContrast?: { smallText: number; largeText: number };
  bannedCopyPhrases?: string[];
  [key: string]: unknown;
}

export interface SkillCopyRules {
  maxHeadlineChars: number;
  maxBodyChars: number;
  bannedPhrases: string[];
  requireBriefNumbersOnly: boolean;
  /** Skill v2.1 — orientation-aware headline word budgets (e.g. "9:16": 6). */
  maxHeadlineWordsByAspectRatio?: Partial<Record<string, number>>;
}

export interface SkillVariationKnobs {
  gridAnchor: 'left' | 'right';
  accentCarrier: 'numeral' | 'rule' | 'tag';
  ruleWeightPx: number;
  heroScale: 'standard' | 'oversized';
}

export type SkillImportIssue = { severity: 'info' | 'warning' | 'error'; code: string; message: string; path?: string };
export type SkillContrastPair = 'inkOnSurface' | 'inkOnCard' | 'mutedInkOnCard' | 'autoCtaInkOnAccent' | 'accentOnSurface';
export interface SkillContrastCheck {
  mode: 'light' | 'dark';
  pair: SkillContrastPair;
  foreground: string;
  background: string;
  ratio: number;
  minimum: number;
  passes: boolean;
}
export interface SkillImportDiagnostics {
  frontmatterFound: boolean;
  frontmatter: Record<string, unknown>;
  parsedTokens: Record<string, unknown>;
  tokens: Record<string, unknown>;
  authoredJson: number;
  synthesizedFromCheatSheet: number;
  componentCounts: { authoredJson: number; synthesizedFromCheatSheet: number; fallback: number };
  warnings: string[];
  notices: string[];
  errors: string[];
  issues: SkillImportIssue[];
  contrast: Record<'light' | 'dark', Record<SkillContrastPair, number> & { ctaInk: string; inkSurface?: number; inkCard?: number; mutedInkCard?: number; ctaInkAccent?: number; accentSurface?: number }>;
  contrastChecks: SkillContrastCheck[];
  collisions: string[];
}

export interface TasteSkillSpec {
  id: string;
  skillId?: string;
  skillVersion?: string;
  name: string;
  tagline: string;
  visualThesis?: string;
  dimensionProfile: DimensionProfile;
  category: 'editorial' | 'ui-demo' | 'os-design-system' | 'cinema-3d' | 'custom' | (string & {});
  autoinvoke: boolean;
  keywords: string[];
  fontPairing: {
    display: string;
    body: string;
    mono?: string;
  };
  motionSignature: {
    entrance: string;
    easing: string;
    transitionOut: string;
    staggerSec: number;
  };
  motionDna: MotionDna;
  tasteDials: {
    motionIntensity: number;
    visualDensity: number;
    spatialVariance: number;
  };
  tokens?: Record<string, unknown>;
  radiusPx?: number;
  cornerRadius?: number;
  radii?: Record<string, unknown>;
  palette: {
    surface: string;
    card: string;
    ink: string;
    mutedInk: string;
    accent: string;
    secondary: string;
    border: string;
    inkDark?: string;
    inkLight?: string;
  };
  variableModes?: SkillVariableModes;
  backgroundPreset: string;
  stageMood: string;
  antiSlopBans: string[];
  components: SkillComponentRecipe[];
  docPatch?: SkillDocPatch;
  beatDefaults?: SkillBeatDefaults;
  chrome?: SkillChrome;
  globalLayers?: SkillChromeLayer[];
  thingDefinitions?: MotionDoc['thingDefinitions'];
  grid?: SkillGridSpec;
  plates?: SkillPlateSpec[];
  /** Skill v2.1 — single-shot vision critic rubric (prompt lines for runVisionStoryboardCritic). */
  visualCriticRubric?: string[];
  /** Pack v1 · Skill v3 (v0.14.22) — optional additive 3D look-dev/camera/audio blocks. */
  lookDev3d?: SkillLookDev3d;
  cameraGrammar?: SkillCameraGrammar;
  audioIdentity?: SkillAudioIdentity;
  rules?: SkillRulesSpec;
  copyRules?: SkillCopyRules;
  goldenExemplar?: { slopSummary: string; skillBeatJson: Record<string, unknown> };
  variationKnobs?: SkillVariationKnobs;
  skillMarkdown: string;
  diagnostics?: SkillImportDiagnostics;
  source: 'builtin' | 'imported-md' | 'imported-openui' | 'extracted' | 'customized';
  starred?: boolean;
  updatedAt?: number;
}
