import type { MotionChannel } from './motionDoc';

/** Authoring bounds shared by schema, import healing, AI edits and editor handles. */
export const LAYER_CONTENT_WIDTH_MAX = 96;
export const LAYER_WIDE_WIDTH_MAX = 500;

interface BoundsLayer { layerRole?: unknown }
interface BoundsBeat { camera?: { camera2dPath?: readonly unknown[] } | null }

export function layerAllowsWideBounds(layer: BoundsLayer, beat?: BoundsBeat | null): boolean {
  return layer.layerRole === 'background' || layer.layerRole === 'decoration' || (beat?.camera?.camera2dPath?.length ?? 0) >= 2;
}

export function layerAuthoringBounds(layer: BoundsLayer, beat?: BoundsBeat | null): {
  widthMax: number; xMin: number; xMax: number; yMin: number; yMax: number;
} {
  const wide = layerAllowsWideBounds(layer, beat);
  return wide
    ? { widthMax: LAYER_WIDE_WIDTH_MAX, xMin: -500, xMax: 600, yMin: -500, yMax: 600 }
    : { widthMax: LAYER_CONTENT_WIDTH_MAX, xMin: -30, xMax: 130, yMin: -30, yMax: 130 };
}

/** Authored key values use property limits; scale can collapse to 0 and 2D turns can span a full revolution. Beat/role context tightens x/y/width. */
export const MOTION_CHANNEL_BOUNDS = {
  x: { min: -500, max: 600 }, y: { min: -500, max: 600 },
  scale: { min: 0, max: 3.5 }, rotationDeg: { min: -360, max: 360 }, opacity: { min: 0, max: 1 },
  widthPct: { min: 0.5, max: LAYER_WIDE_WIDTH_MAX }, blurPx: { min: 0, max: 60 },
  vectorTrimStart: { min: 0, max: 1 }, vectorTrimEnd: { min: 0, max: 1 },
  vectorRepeaterCopies: { min: 1, max: 128, integer: true }, vectorStrokeWidth: { min: 0, max: 1000000 },
  morphProgress: { min: 0, max: 1 }, rot3dX: { min: -180, max: 180 }, rot3dY: { min: -180, max: 180 }, rot3dZ: { min: -180, max: 180 },
  zDepth: { min: -240, max: 240 }, perspectivePx: { min: 120, max: 4000 }, formationProgress: { min: 0, max: 1 },
  letterSpacingEm: { min: -0.2, max: 0.5 }, scrollX: { min: -10000, max: 10000 }, scrollY: { min: -10000, max: 10000 },
  heightPct: { min: 10, max: 300 }, cornerRadiusPx: { min: 0, max: 256 },
  explodeProgress: { min: 0, max: 1 }, glbClipProgress: { min: 0, max: 1 },
} satisfies Record<MotionChannel, { min: number; max: number; integer?: boolean }>;

export function motionChannelValueIssue(channel: MotionChannel, value: number, layer?: BoundsLayer | null, beat?: BoundsBeat | null): string | undefined {
  const base = MOTION_CHANNEL_BOUNDS[channel];
  if (!base) return undefined;
  let { min, max } = base;
  if (layer && (channel === 'x' || channel === 'y' || channel === 'widthPct')) {
    const bounds = layerAuthoringBounds(layer, beat);
    if (channel === 'x') { min = bounds.xMin; max = bounds.xMax; }
    if (channel === 'y') { min = bounds.yMin; max = bounds.yMax; }
    if (channel === 'widthPct') max = bounds.widthMax;
  }
  if (value < min) return `${channel} must be at least ${min}.`;
  if (value > max) return `${channel} must be at most ${max}.`;
  if ('integer' in base && base.integer && !Number.isInteger(value)) return `${channel} must be an integer.`;
  return undefined;
}
