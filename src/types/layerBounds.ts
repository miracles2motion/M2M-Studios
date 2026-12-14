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
