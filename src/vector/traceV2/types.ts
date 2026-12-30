/**
 * Vector Trace Engine v2 — shared types.
 *
 * Pure, deterministic, dependency-free data shapes for the 8-stage trace
 * pipeline. Nothing in this file touches the DOM, the network or WASM, so the
 * whole engine runs identically inside a Web Worker, on the main thread and
 * headlessly in tests.
 */

/** RGBA raster (8-bit per channel, row-major). */
export interface RasterImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export type TraceMode = 'auto' | 'celArt' | 'logo' | 'silhouette' | 'semantic25d';

/** Live progress states surfaced by the worker (proposal § Stage 8). */
export type TraceStage = 'denoising' | 'segmenting' | 'fittingCurves' | 'scoring';

export type TraceBackgroundMode = 'autoGradient' | 'alpha' | 'keepAsLayer' | 'none';

export type TraceSplitMode = 'parts' | 'byColor';

export type TraceStackingMode = 'paintersOverlap' | 'cutout';

/**
 * Canonical `traceImageToVectors` options (proposal § 4). Every field is
 * optional at the call site; `resolveTraceOptions` materializes the documented
 * defaults so the engine, the StudioEdit op and the UI all agree.
 */
export interface TraceImageToVectorsOptions {
  /** auto picks celArt vs logo from the dark-structure topology (default). */
  mode?: TraceMode;
  /** 2..16 requested palette colors, default 8. */
  maxColors?: number;
  /** 0..100 curve fidelity, default 80. */
  fidelity?: number;
  /** parts = one animatable layer per region (default); byColor = merged. */
  splitMode?: TraceSplitMode;
  /** Background isolation strategy, default autoGradient. */
  backgroundMode?: TraceBackgroundMode;
  /** Per-region linear gradient regression. Defaults: celArt on, logo off. */
  fitGradients?: boolean;
  /** Soft high-luminance overlay layers, default false. */
  detectHighlights?: boolean;
  /** paintersOverlap (default) emits 0.75px under-trap bleed; cutout does not. */
  stackingMode?: TraceStackingMode;
  /** Corner threshold in degrees, 90..165, default 130. */
  cornerThresholdDeg?: number;
  /** 0..100 de-speckle strength, default 50. */
  despeckle?: number;
  /** Hide (opacity 0, never delete) the source layer, default true. */
  hideSource?: boolean;
  /** Palette-chip: drop these colors before emission (ΔE matched). */
  excludeColors?: string[];
  /** Palette-chip: recolor `from` → `to` (edit / merge), ΔE matched. */
  remapColors?: Array<{ from: string; to: string }>;
}

export interface ResolvedTraceOptions {
  mode: TraceMode;
  maxColors: number;
  fidelity: number;
  splitMode: TraceSplitMode;
  backgroundMode: TraceBackgroundMode;
  fitGradients: boolean;
  detectHighlights: boolean;
  stackingMode: TraceStackingMode;
  cornerThresholdDeg: number;
  despeckle: number;
  hideSource: boolean;
  excludeColors: string[];
  remapColors: Array<{ from: string; to: string }>;
}

export interface TraceGradientStop {
  offset: number;
  color: string;
  opacity: number;
}

/** VectorPaint-shaped fill (kept structurally compatible with motionDoc). */
export interface TraceLayerFill {
  kind: 'solid' | 'linearGradient' | 'meshGradient';
  color: string;
  secondaryColor: string;
  angleDeg: number;
  opacity: number;
  stops?: TraceGradientStop[];
  colorSpace?: 'srgb' | 'oklab';
  /** v0.16.2 semantic25d: OKLab Coons mesh fitted per subject region. */
  meshGradient?: import('../../types/motionDoc').MeshGradientSpec;
}

export type TraceLayerRole = 'background' | 'silhouette' | 'region' | 'detail' | 'highlight';

/** One emitted vector layer payload (pre-Zod). */
export interface TraceLayerPayload {
  name: string;
  role: TraceLayerRole;
  /** Representative flat color (palette entry / ink hex). */
  color: string;
  fill: TraceLayerFill;
  pathData: string;
  /** Anchor index → corner | smooth, matching listVectorNodes numbering. */
  nodeTypes: Record<string, 'corner' | 'smooth'>;
  /**
   * Cubic segments emitted for this layer. Compact serialization omits
   * repeated `C` letters, so the curve count is carried explicitly instead
   * of being re-derived from the path string.
   */
  curveCount?: number;
  /** Ascending painter order within the trace group (0 = bottom). */
  z: number;
  /** v0.16.2 semantic25d: dark ink barrier hoisted above the subject. */
  inkBarrier?: boolean;
  /** v0.16.2 semantic25d: medial-axis stroke-width estimate (viewBox px). */
  strokeWidthEstimate?: number;
  pixelCount: number;
  opacity: number;
  blurPx: number;
}

export interface TraceQaScore {
  /** 1 - mean(ΔE_OKLab)/45 over foreground pixels, 0..1. */
  colorAccuracy: number;
  /** Foreground mask IoU between source and rasterized trace, 0..1. */
  silhouetteIou: number;
  /** Sobel edge alignment F1 within ±1.5px, 0..1. */
  edgeF1: number;
  /** 0.45·color + 0.35·iou + 0.20·edgeF1, 0..1. */
  composite: number;
}

export interface TraceBackgroundField {
  angleDeg: number;
  stops: TraceGradientStop[];
}

export interface TraceStats {
  layerCount: number;
  nodeCount: number;
  curveCount: number;
  cornerCount: number;
  ellipseCount: number;
  speckDropped: number;
  durationMs: number;
}

export interface VectorTraceResult {
  /** Working resolution the whole pipeline operated at (Stage 1). */
  width: number;
  height: number;
  /** Clean integer viewBox, e.g. `0 0 1024 768`. */
  viewBox: string;
  /** Mode actually used (resolved from `auto` when requested). */
  mode: Exclude<TraceMode, 'auto'>;
  layers: TraceLayerPayload[];
  /** Final foreground palette (hex, deterministic order: area desc). */
  palette: string[];
  /** Gradient backdrop field when one was detected (Stage 2). */
  background?: TraceBackgroundField;
  score: TraceQaScore;
  stats: TraceStats;
  /**
   * Concise, user-facing trace diagnostics (e.g. the auto-simplify note
   * from the schema-budget loop). Never an error — the trace succeeded.
   */
  diagnostics?: string[];
}

export type TraceProgressFn = (stage: TraceStage) => void;

const clampInt = (value: number | undefined, min: number, max: number, fallback: number): number => {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
};

const MODES: TraceMode[] = ['auto', 'celArt', 'logo', 'silhouette', 'semantic25d'];

/** Materialize documented defaults (proposal § 4) with schema-safe clamps. */
export function resolveTraceOptions(options: TraceImageToVectorsOptions = {}): ResolvedTraceOptions {
  const mode = MODES.includes(options.mode as TraceMode) ? (options.mode as TraceMode) : 'auto';
  const maxColors = clampInt(options.maxColors, 2, 16, 8);
  const fidelity = clampInt(options.fidelity, 0, 100, 80);
  const splitMode: TraceSplitMode = options.splitMode === 'byColor' ? 'byColor' : 'parts';
  const backgroundMode: TraceBackgroundMode =
    options.backgroundMode === 'alpha' ||
    options.backgroundMode === 'keepAsLayer' ||
    options.backgroundMode === 'none'
      ? options.backgroundMode
      : 'autoGradient';
  const stackingMode: TraceStackingMode = options.stackingMode === 'cutout' ? 'cutout' : 'paintersOverlap';
  return {
    mode,
    maxColors,
    fidelity,
    splitMode,
    backgroundMode,
    // Default in Cel-Art / out in Logo (proposal § 3, Advanced options).
    fitGradients: options.fitGradients ?? (mode === 'celArt' || mode === 'semantic25d'),
    detectHighlights: options.detectHighlights ?? false,
    stackingMode,
    cornerThresholdDeg: clampInt(options.cornerThresholdDeg, 90, 165, 130),
    despeckle: clampInt(options.despeckle, 0, 100, 50),
    hideSource: options.hideSource ?? true,
    excludeColors: (options.excludeColors ?? []).filter((hex) => /^#[0-9a-f]{6}$/i.test(hex)),
    remapColors: (options.remapColors ?? []).filter(
      (entry) => /^#[0-9a-f]{6}$/i.test(entry?.from ?? '') && /^#[0-9a-f]{6}$/i.test(entry?.to ?? '')
    ),
  };
}

/** Map fidelity (0..100) to Douglas-Peucker tolerance ε (proposal § Stage 6.2). */
export function fidelityToEpsilon(fidelity: number): number {
  const f = Math.min(100, Math.max(0, fidelity));
  // Anchors from the proposal: 100 → 0.5px, 75 → 1.1px, 50 → 2.0px, 25 → 3.5px.
  const anchors: Array<[number, number]> = [
    [100, 0.5],
    [75, 1.1],
    [50, 2.0],
    [25, 3.5],
    [0, 5.0],
  ];
  for (let i = 0; i < anchors.length - 1; i++) {
    const [f0, e0] = anchors[i];
    const [f1, e1] = anchors[i + 1];
    if (f <= f0 && f >= f1) {
      const t = (f0 - f) / (f0 - f1);
      return e0 + (e1 - e0) * t;
    }
  }
  return 5.0;
}
