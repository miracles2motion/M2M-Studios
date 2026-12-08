import type { StageLayer } from '../types/motionDoc';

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
}

export interface SkillVariableModes {
  activeMode: 'light' | 'dark';
  light: SkillVariableModePalette;
  dark: SkillVariableModePalette;
}

export interface SkillComponentRecipe {
  id: string;
  name: string;
  category: 'surface' | 'card' | 'callout' | 'control' | 'text' | 'hud' | '3d';
  description: string;
  previewBg?: string;
  previewAccent?: string;
  previewInk?: string;
  previewBorder?: string;
  previewRadiusPx?: number;
  slots?: string[];
  layers: Array<Partial<StageLayer>>;
}

export interface SkillDocPatch {
  renderMode?: string;
  background?: Record<string, unknown>;
  typography?: Record<string, unknown>;
  brandKit?: Record<string, unknown>;
  audio?: Record<string, unknown>;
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

export interface SkillPlateSpec {
  id: string;
  name: string;
  description: string;
  slots: SkillPlateSlot[];
}

export interface SkillRulesSpec {
  allowedTransitions?: string[];
  forbiddenEntrances?: string[];
  loopMotion?: 'none' | 'subtle' | 'any';
  particleBurst?: 'forbidden' | 'allowed';
  shadow?: 'none' | 'hard' | 'soft';
  glassmorphic?: 'forbidden' | 'allowed';
  maxRadiusPx?: number;
  maxAccentLayersPerBeat?: number;
  maxDistinctLeftEdgesPerBeat?: number;
  maxLayersPerBeat?: number;
  fontSizeMuScale?: number[];
  accentTextMinFontSizeMu?: number;
  minContrast?: { smallText: number; largeText: number };
  bannedCopyPhrases?: string[];
}

export interface SkillCopyRules {
  maxHeadlineChars: number;
  maxBodyChars: number;
  bannedPhrases: string[];
  requireBriefNumbersOnly: boolean;
}

export interface SkillVariationKnobs {
  gridAnchor: 'left' | 'right';
  accentCarrier: 'numeral' | 'rule' | 'tag';
  ruleWeightPx: number;
  heroScale: 'standard' | 'oversized';
}

export interface TasteSkillSpec {
  id: string;
  skillVersion?: string;
  name: string;
  tagline: string;
  dimensionProfile: DimensionProfile;
  category: 'editorial' | 'ui-demo' | 'os-design-system' | 'cinema-3d' | 'custom';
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
  palette: {
    surface: string;
    card: string;
    ink: string;
    mutedInk: string;
    accent: string;
    secondary: string;
    border: string;
  };
  variableModes?: SkillVariableModes;
  backgroundPreset: string;
  stageMood: string;
  antiSlopBans: string[];
  components: SkillComponentRecipe[];
  docPatch?: SkillDocPatch;
  beatDefaults?: SkillBeatDefaults;
  chrome?: Array<Partial<StageLayer> & { placement?: 'belowBeat' | 'aboveBeat'; beatRange?: [number, number] }>;
  grid?: SkillGridSpec;
  plates?: SkillPlateSpec[];
  rules?: SkillRulesSpec;
  copyRules?: SkillCopyRules;
  goldenExemplar?: { slopSummary: string; skillBeatJson: Record<string, unknown> };
  variationKnobs?: SkillVariationKnobs;
  skillMarkdown: string;
  source: 'builtin' | 'imported-md' | 'imported-openui' | 'extracted' | 'customized';
  starred?: boolean;
  updatedAt?: number;
}
