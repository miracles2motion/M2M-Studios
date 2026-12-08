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

export interface TasteSkillSpec {
  id: string;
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
  skillMarkdown: string;
  source: 'builtin' | 'imported-md' | 'imported-openui' | 'extracted' | 'customized';
  starred?: boolean;
  updatedAt?: number;
}
