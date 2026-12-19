/**
 * Vector Trace Engine v2 — Web Worker entry point.
 *
 * The full 8-stage pipeline runs here in pure TypeScript over typed arrays
 * (OffscreenCanvas/ImageData-free by design — no canvas, no WASM, no server).
 * The main thread stays responsive: only `{stage}` progress posts and the
 * final structured-clone result cross the boundary.
 */

import { traceRasterToVectors } from './engine';
import type { TraceImageToVectorsOptions, TraceStage, VectorTraceResult } from './types';

export interface TraceWorkerRequest {
  id: number;
  type: 'trace';
  width: number;
  height: number;
  /** Pixel RGBA bytes (transferred, not copied, when possible). */
  data: ArrayBuffer;
  options?: TraceImageToVectorsOptions;
}

export type TraceWorkerResponse =
  | { id: number; stage: TraceStage }
  | { id: number; ok: true; result: VectorTraceResult }
  | { id: number; ok: false; error: string };

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<TraceWorkerRequest>) => void) | null;
  postMessage: (message: TraceWorkerResponse, transfer?: Transferable[]) => void;
};

scope.onmessage = (event: MessageEvent<TraceWorkerRequest>): void => {
  const request = event.data;
  if (!request || request.type !== 'trace') return;
  try {
    const raster = {
      width: request.width,
      height: request.height,
      data: new Uint8ClampedArray(request.data),
    };
    const result = traceRasterToVectors(raster, request.options, (stage) => {
      scope.postMessage({ id: request.id, stage });
    });
    scope.postMessage({ id: request.id, ok: true, result });
  } catch (error) {
    scope.postMessage({
      id: request.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
