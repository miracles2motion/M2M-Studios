/**
 * Vector Trace Engine v2 — public surface.
 *
 * 100% client-side, pure TypeScript, zero server/WASM dependencies. The
 * engine runs identically inside the Web Worker, on the main thread and
 * headlessly in tests.
 */

export { traceRasterToVectors, applyTraceRemaps, type TraceGroup } from './engine';
export { prepareWorkingRaster, workingViewBox } from './stage1';
export { isolateBackground } from './stage2';
export { segmentForeground, detectTraceMode, INK_LABEL, BG_LABEL, type Segmentation, type TraceRegion } from './stage3';
export { despeckleSegmentation } from './stage4';
export { stackRegions, type StackedItem, type StackResult } from './stage5';
export { extractContours, fitLayerPath, recognizeEllipse, douglasPeucker, type Contour, type FittedPath } from './stage6';
export { fitLayerFill, detectHighlights } from './stage7';
export { scoreTrace } from './stage8';
export { rasterizeTraceLayers, flattenPathData, type RasterizableLayer } from './rasterize';
export { deltaE100, rgbToOklab, hexToRgb, rgbToHex } from './color';
export {
  resolveTraceOptions,
  fidelityToEpsilon,
  type RasterImage,
  type TraceImageToVectorsOptions,
  type ResolvedTraceOptions,
  type TraceLayerPayload,
  type TraceLayerFill,
  type TraceLayerRole,
  type TraceMode,
  type TraceStage,
  type TraceQaScore,
  type TraceStats,
  type VectorTraceResult,
} from './types';
