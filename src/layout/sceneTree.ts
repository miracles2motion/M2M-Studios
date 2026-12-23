/**
 * Phase 1 (v0.13) — Declarative SceneTree AST for the Semantic Layout Compiler.
 *
 * A `beat.sceneTree` is a small, deterministic layout tree (StageRoot → flow
 * boxes → leaf content) that compiles to native MotionDoc layers for the
 * active orientation. Pure data — no rendering, no I/O. Backwards compatible:
 * beats without a sceneTree are untouched.
 *
 * Grammar (spec Part 4.1):
 *   StageRoot(flow) → Column|Row|Grid|Stack (gap/padding) →
 *     Text(typeScale) | Metric | Widget | SkillComponent(componentRef) |
 *     HeroCanvas(artLayers, 0..1000 local space, groupId hero:<beatId>:<canvasId>)
 */
import { z } from 'zod';

/* ------------------------------------------------------------------ */
/* Enums                                                               */
/* ------------------------------------------------------------------ */

export type SceneGap = 'none' | 'tight' | 'normal' | 'relaxed' | 'airy';
export const sceneGapSchema = z.enum(['none', 'tight', 'normal', 'relaxed', 'airy']);

export type SceneFlow = 'autoSplitToStack' | 'column' | 'row' | 'heroBackdrop' | 'centeredStatement';
export const sceneFlowSchema = z.enum(['autoSplitToStack', 'column', 'row', 'heroBackdrop', 'centeredStatement']);

export type TypeScaleLabel = 'display' | 'headline' | 'title' | 'subtitle' | 'body' | 'mono' | 'caption';
export const typeScaleSchema = z.enum(['display', 'headline', 'title', 'subtitle', 'body', 'mono', 'caption']);

export type SceneAlign = 'left' | 'center' | 'right';
export const sceneAlignSchema = z.enum(['left', 'center', 'right']);

export type SceneJustify = 'start' | 'center' | 'end' | 'between';
export const sceneJustifySchema = z.enum(['start', 'center', 'end', 'between']);

/* ------------------------------------------------------------------ */
/* Manual node interfaces (zod4 recursion: interfaces + ZodType + lazy) */
/* ------------------------------------------------------------------ */

export interface SceneBoxStyle {
  fill?: string;
  borderColor?: string;
  radiusPx?: number;
  hugContent?: boolean;
}

export interface SceneTextNode {
  node: 'Text';
  id?: string;
  text: string;
  typeScale?: TypeScaleLabel;
  align?: SceneAlign;
  maxLines?: number;
  color?: string;
  boxStyle?: SceneBoxStyle;
  entrance?: string;
  inSec?: number;
  morphId?: string;
}

export interface SceneMetricNode {
  node: 'Metric';
  id?: string;
  value: string;
  label?: string;
  typeScale?: TypeScaleLabel;
  align?: SceneAlign;
  color?: string;
}

export interface SceneWidgetNode {
  node: 'Widget';
  id?: string;
  widgetKind: string;
  widgetTitle?: string;
  widgetData?: Record<string, unknown>;
  minHeightPct?: number;
}

export interface SceneSkillComponentNode {
  node: 'SkillComponent';
  id?: string;
  componentRef: string;
  slots?: Record<string, string>;
  minHeightPct?: number;
}

/**
 * Art layer in HERO ARTBOARD LOCAL SPACE: top-left `(x, y)` plus
 * `(width, height)` inside `0..viewW × 0..viewH` (viewW/viewH come from the
 * board's `vectorViewBox`, else `HeroCanvas.aspectRatio`, else 1000×1000;
 * coordinates authored 0..100 are auto-scaled ×10). The compiler projects
 * these into stage percentages inside the hero slot — aspect-preserving.
 */
export interface SceneArtLayer {
  id?: string;
  kind: 'vector' | 'shape' | 'model3d' | 'media' | 'logo';
  name?: string;
  /** Local top-left X, 0..viewW. */
  x: number;
  /** Local top-left Y, 0..viewH. */
  y: number;
  /** Local width, 0..viewW. */
  width: number;
  /** Local height, 0..viewH (defaults to `width` — square-authored art). */
  height?: number;
  z?: number;
  opacity?: number;
  rotationDeg?: number;
  vectorPrimitive?: string;
  vectorPathData?: string;
  vectorViewBox?: string;
  vectorFill?: Record<string, unknown>;
  vectorStroke?: Record<string, unknown>;
  vectorStrokeWidth?: number;
  shapeKind?: string;
  modelId?: string;
  mediaSrc?: string;
  mediaKind?: string;
  [key: string]: unknown;
}

export interface SceneHeroCanvasNode {
  node: 'HeroCanvas';
  id?: string;
  /** Box aspect (width/height) — the artboard slot's shape. */
  aspectRatio?: number;
  minHeightPct?: number;
  /** Art layers in hero-artboard local space (vectors, shapes, 3D, media). */
  artLayers: SceneArtLayer[];
}

export interface SceneColumnNode {
  node: 'Column';
  id?: string;
  gap?: SceneGap;
  padding?: SceneGap;
  align?: SceneAlign;
  justify?: SceneJustify;
  children: SceneNode[];
}

export interface SceneRowNode {
  node: 'Row';
  id?: string;
  gap?: SceneGap;
  padding?: SceneGap;
  align?: SceneAlign;
  justify?: SceneJustify;
  children: SceneNode[];
}

export interface SceneGridNode {
  node: 'Grid';
  id?: string;
  columns?: number;
  gap?: SceneGap;
  padding?: SceneGap;
  children: SceneNode[];
}

export interface SceneStackNode {
  node: 'Stack';
  id?: string;
  gap?: SceneGap;
  padding?: SceneGap;
  children: SceneNode[];
}

export interface SceneStageRoot {
  node: 'StageRoot';
  id?: string;
  flow?: SceneFlow;
  gap?: SceneGap;
  /** Reserve chrome insets (folio/watermark clearance). Default true. */
  safeChromeMargin?: boolean;
  children: SceneNode[];
}

export type SceneNode =
  | SceneStageRoot
  | SceneColumnNode
  | SceneRowNode
  | SceneGridNode
  | SceneStackNode
  | SceneTextNode
  | SceneMetricNode
  | SceneWidgetNode
  | SceneSkillComponentNode
  | SceneHeroCanvasNode;

/** Hero-ish children are the ones autoSplitToStack pulls into the right/body column. */
export function isHeroishSceneNode(node: SceneNode): boolean {
  return node.node === 'HeroCanvas' || node.node === 'Widget' || node.node === 'SkillComponent';
}

/* ------------------------------------------------------------------ */
/* Zod mirrors                                                         */
/* ------------------------------------------------------------------ */

const boxStyleSchema = z.object({
  fill: z.string().optional(),
  borderColor: z.string().optional(),
  radiusPx: z.number().min(0).max(999).optional(),
  hugContent: z.boolean().optional(),
});

const textNodeSchema = z.object({
  node: z.literal('Text'),
  id: z.string().max(80).optional(),
  text: z.string().max(600),
  typeScale: typeScaleSchema.optional(),
  align: sceneAlignSchema.optional(),
  maxLines: z.number().int().min(1).max(8).optional(),
  color: z.string().optional(),
  boxStyle: boxStyleSchema.optional(),
  entrance: z.string().max(40).optional(),
  inSec: z.number().min(0).optional(),
  morphId: z.string().max(40).optional(),
});

const metricNodeSchema = z.object({
  node: z.literal('Metric'),
  id: z.string().max(80).optional(),
  value: z.string().max(40),
  label: z.string().max(80).optional(),
  typeScale: typeScaleSchema.optional(),
  align: sceneAlignSchema.optional(),
  color: z.string().optional(),
});

const widgetNodeSchema = z.object({
  node: z.literal('Widget'),
  id: z.string().max(80).optional(),
  widgetKind: z.string().min(1).max(60),
  widgetTitle: z.string().max(80).optional(),
  widgetData: z.record(z.string(), z.unknown()).optional(),
  minHeightPct: z.number().min(0).max(100).optional(),
});

const skillComponentNodeSchema = z.object({
  node: z.literal('SkillComponent'),
  id: z.string().max(80).optional(),
  componentRef: z.string().min(1).max(120),
  slots: z.record(z.string(), z.string()).optional(),
  minHeightPct: z.number().min(0).max(100).optional(),
});

const artLayerSchema = z.object({
  id: z.string().max(80).optional(),
  kind: z.enum(['vector', 'shape', 'model3d', 'media', 'logo']),
  name: z.string().max(60).optional(),
  x: z.number().min(0).max(1000),
  y: z.number().min(0).max(1000),
  width: z.number().min(0).max(1000),
  height: z.number().min(0).max(1000).optional(),
  z: z.number().min(-240).max(240).optional(),
  opacity: z.number().min(0).max(1).optional(),
  rotationDeg: z.number().min(-180).max(180).optional(),
  vectorPrimitive: z.string().max(40).optional(),
  vectorPathData: z.string().max(200000).optional(),
  vectorViewBox: z.string().max(80).optional(),
  vectorFill: z.record(z.string(), z.unknown()).optional(),
  vectorStroke: z.record(z.string(), z.unknown()).optional(),
  vectorStrokeWidth: z.number().min(0).max(64).optional(),
  shapeKind: z.string().max(40).optional(),
  modelId: z.string().max(120).optional(),
  mediaSrc: z.string().max(400).optional(),
  mediaKind: z.string().max(40).optional(),
});

const heroCanvasNodeSchema = z.object({
  node: z.literal('HeroCanvas'),
  id: z.string().max(80).optional(),
  aspectRatio: z.number().min(0.1).max(10).optional(),
  minHeightPct: z.number().min(0).max(100).optional(),
  artLayers: z.array(artLayerSchema).max(64).default([]),
});

/** Forward declaration — children arrays resolve through this lazy union. */
const sceneNodeSchema: z.ZodType<SceneNode> = z.lazy(() =>
  z.union([
    stageRootSchema as unknown as z.ZodType<SceneNode>,
    columnSchema as unknown as z.ZodType<SceneNode>,
    rowSchema as unknown as z.ZodType<SceneNode>,
    gridSchema as unknown as z.ZodType<SceneNode>,
    stackSchema as unknown as z.ZodType<SceneNode>,
    textNodeSchema as unknown as z.ZodType<SceneNode>,
    metricNodeSchema as unknown as z.ZodType<SceneNode>,
    widgetNodeSchema as unknown as z.ZodType<SceneNode>,
    skillComponentNodeSchema as unknown as z.ZodType<SceneNode>,
    heroCanvasNodeSchema as unknown as z.ZodType<SceneNode>,
  ]),
);

const childrenField = z.array(sceneNodeSchema).min(1).max(48);

const stageRootSchema = z.object({
  node: z.literal('StageRoot'),
  id: z.string().max(80).optional(),
  flow: sceneFlowSchema.default('autoSplitToStack'),
  gap: sceneGapSchema.optional(),
  safeChromeMargin: z.boolean().optional(),
  children: childrenField,
});

const columnSchema = z.object({
  node: z.literal('Column'),
  id: z.string().max(80).optional(),
  gap: sceneGapSchema.optional(),
  padding: sceneGapSchema.optional(),
  align: sceneAlignSchema.optional(),
  justify: sceneJustifySchema.optional(),
  children: childrenField,
});

const rowSchema = z.object({
  node: z.literal('Row'),
  id: z.string().max(80).optional(),
  gap: sceneGapSchema.optional(),
  padding: sceneGapSchema.optional(),
  align: sceneAlignSchema.optional(),
  justify: sceneJustifySchema.optional(),
  children: childrenField,
});

const gridSchema = z.object({
  node: z.literal('Grid'),
  id: z.string().max(80).optional(),
  columns: z.number().int().min(1).max(6).optional(),
  gap: sceneGapSchema.optional(),
  padding: sceneGapSchema.optional(),
  children: childrenField,
});

const stackSchema = z.object({
  node: z.literal('Stack'),
  id: z.string().max(80).optional(),
  gap: sceneGapSchema.optional(),
  padding: sceneGapSchema.optional(),
  children: childrenField,
});

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

/**
 * Validate + normalize a raw SceneTree. Throws a descriptive error on
 * invalid trees (the compiler/tool layer converts that to a diagnostic).
 */
export function parseSceneTree(raw: unknown): SceneStageRoot {
  const parsed = sceneNodeSchema.safeParse(raw);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .slice(0, 6)
      .map((issue) => `${issue.path.length ? issue.path.join('.') : '(root)'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid SceneTree — ${detail}`);
  }
  const tree = parsed.data;
  if (tree.node !== 'StageRoot') {
    throw new Error(`Invalid SceneTree — root must be StageRoot (got "${tree.node}").`);
  }
  return tree;
}

/** Non-throwing probe used by tools that surface diagnostics instead. */
export function safeParseSceneTree(raw: unknown): { ok: true; tree: SceneStageRoot } | { ok: false; error: string } {
  try {
    return { ok: true, tree: parseSceneTree(raw) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/** Stage aspect (width/height) for an orientation label. */
export function orientationAspect(orientation: string): number {
  switch (String(orientation)) {
    case '9:16':
      return 9 / 16;
    case '4:5':
      return 4 / 5;
    case '5:4':
      return 5 / 4;
    case '4:3':
      return 4 / 3;
    case '1:1':
      return 1;
    default:
      return 16 / 9;
  }
}

export function isPortraitOrientation(orientation: string): boolean {
  return orientationAspect(orientation) < 1;
}

export function isLandscapeOrientation(orientation: string): boolean {
  return orientationAspect(orientation) > 1;
}

/** Walk every node depth-first (deterministic order). */
export function walkSceneTree(root: SceneNode, visit: (node: SceneNode) => void): void {
  visit(root);
  if ('children' in root && Array.isArray(root.children)) {
    for (const child of root.children) walkSceneTree(child, visit);
  }
}
