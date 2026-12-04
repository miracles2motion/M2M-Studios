/**
 * Shared unscaled box model for non-vector stage layers.
 *
 * One source of truth for how big a layer is before its scale, drift and rotation are applied. The
 * safe-zone engine (`measureLayerSafeBox`) and auto-layout (`estimateLayoutHeightPct`) both use it, so
 * a container sized by auto-layout is the same box that the safe-zone check measures. Before this module,
 * auto-layout gave every non-text kind a square box, so a 0.34-high card was measured as 139% tall.
 *
 * Type-only imports keep this module free of runtime cycles with `motionDoc.ts`.
 * Units: pixels at the given frame size W x H. Callers convert to stage percent.
 */
import type { StageLayer } from './motionDoc';
import { measureTextBox } from '../stage/textMeasure';

/**
 * Native height of a generic shape (highlightBlock and the other filled shapes), in mu (= min(W, H) / 100).
 * heightScale multiplies this. Stage and the box model both read it, so the preview and export agree.
 */
export const SHAPE_NATIVE_MU = 14.5;
/** heightScale range used by the box model and by Stage for shapes. */
export const HEIGHT_SCALE_RANGE = { min: 0.1, max: 3.0 } as const;

export interface UnscaledBoxPx {
  widthPx: number;
  heightPx: number;
}

/**
 * Unscaled width and height in pixels for a non-vector layer at a W x H frame. Vector layers are
 * measured from their ink path by the caller, so they fall through to the generic default here.
 */
export function unscaledLayerBoxPx(layer: StageLayer, W: number, H: number): UnscaledBoxPx {
  const mu = Math.min(W, H) / 100;
  const hScale = Math.max(0.1, Math.min(3.0, layer.heightScale || 1));
  const rawWidthPct = Math.max(0.5, Math.min(96, layer.widthPct || 40));

  let widthPx = (rawWidthPct / 100) * W;
  let heightPx = 14 * mu;

  if (layer.kind === 'text') {
    const fontPx = (layer.fontSizeMu || 4.8) * mu;
    const boxWidthPx = Math.max(100, widthPx);
    const lineH =
      (layer.textRole === 'subtitle' || layer.textRole === 'caption' ? 1.38 : 1.18) *
      Math.max(0.75, Math.min(1.65, layer.heightScale || 1));
    const measured = measureTextBox({
      text: layer.text || 'Text',
      fontSizePx: fontPx,
      fontWeight: layer.fontWeight ?? 700,
      lineHeight: lineH,
      maxWidthPx: boxWidthPx,
      paddingXMu: layer.boxStyle?.paddingXMu ?? 0,
      paddingYMu: layer.boxStyle?.paddingYMu ?? 0,
      mu,
      hugContent: Boolean(layer.boxStyle && layer.boxStyle.hugContent !== false),
    });
    widthPx = measured.widthPx;
    heightPx = measured.heightPx;
  } else if (layer.kind === 'metric') {
    const fontPx = (layer.fontSizeMu || 8) * mu;
    const labelPx = layer.metricLabel ? 4.6 * mu : 1.2 * mu;
    heightPx = (fontPx * 1.15 + labelPx) * hScale;
  } else if (layer.kind === 'widget') {
    const itemCount = layer.widgetData?.items?.length ?? 0;
    const baseMu = 20.5 + Math.min(5, itemCount) * 2.8;
    heightPx = baseMu * mu * hScale;
  } else if (layer.kind === 'model3d') {
    widthPx = Math.min(widthPx, 30 * mu);
    heightPx = 24.5 * mu * hScale;
  } else if (layer.kind === 'logo') {
    heightPx = layer.logoAspectRatio
      ? (widthPx / layer.logoAspectRatio) * hScale + (layer.logoCaption ? 4.2 * mu : 0)
      : (14 * hScale + (layer.logoCaption ? 4.2 : 0)) * mu;
  } else if (layer.kind === 'shape') {
    const sk = layer.shapeKind ?? 'pillLine';
    if (sk === 'pillLine') heightPx = 2.2 * mu * hScale;
    else if (sk === 'arrowRight') heightPx = 6.2 * mu * hScale;
    else if (sk === 'crosshair') {
      widthPx = Math.min(widthPx, 10 * mu * hScale);
      heightPx = 10 * mu * hScale;
    } else if (sk === 'circleOrb') {
      const orbPx = Math.min(widthPx, 18.5 * mu * hScale);
      widthPx = orbPx;
      heightPx = orbPx;
    } else {
      heightPx = SHAPE_NATIVE_MU * mu * hScale;
    }
  }

  return { widthPx, heightPx };
}
