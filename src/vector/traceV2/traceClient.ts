/**
 * Trace client — runs the Vector Trace Engine v2 off the UI thread.
 *
 * Browser: a module Web Worker (`traceWorker.ts`) receives the raster and
 * `{stage}` progress posts flow back, so the main thread never blocks
 * (the proposal's zero-freeze requirement, including mobile Chrome ≤520px).
 *
 * Fallback (jsdom/tests/no-Worker): the same engine runs synchronously on
 * the caller thread — identical result, same code path through `engine.ts`.
 */

import { traceRasterToVectors } from './engine';
import type { RasterImage, TraceImageToVectorsOptions, TraceStage, VectorTraceResult } from './types';
import type { TraceWorkerRequest, TraceWorkerResponse } from './traceWorker';

export interface TraceRunHandle {
  promise: Promise<VectorTraceResult>;
  /** Terminates a pending run (best effort — the worker is killed). */
  cancel: () => void;
}

export interface TraceClient {
  /** Runs the full 8-stage pipeline; `onStage` fires per stage boundary. */
  trace: (
    raster: RasterImage,
    options?: TraceImageToVectorsOptions,
    onStage?: (stage: TraceStage) => void
  ) => TraceRunHandle;
  dispose: () => void;
}

interface PendingRun {
  resolve: (result: VectorTraceResult) => void;
  reject: (error: Error) => void;
  onStage?: (stage: TraceStage) => void;
}

function createSyncClient(): TraceClient {
  return {
    trace(raster, options, onStage) {
      let cancelled = false;
      const promise = new Promise<VectorTraceResult>((resolve, reject) => {
        // Defer one tick so `cancel()` issued in the same turn can win.
        setTimeout(() => {
          if (cancelled) {
            reject(new Error('trace cancelled'));
            return;
          }
          try {
            resolve(traceRasterToVectors(raster, options, onStage));
          } catch (error) {
            reject(error instanceof Error ? error : new Error(String(error)));
          }
        }, 0);
      });
      return { promise, cancel: () => { cancelled = true; } };
    },
    dispose: () => {},
  };
}

function createWorkerClient(): TraceClient {
  const worker = new Worker(new URL('./traceWorker.ts', import.meta.url), { type: 'module' });
  const pending = new Map<number, PendingRun>();
  let nextId = 1;
  let disposed = false;

  worker.onmessage = (event: MessageEvent<TraceWorkerResponse>) => {
    const message = event.data;
    const run = pending.get(message.id);
    if (!run) return;
    if ('stage' in message) {
      run.onStage?.(message.stage);
      return;
    }
    pending.delete(message.id);
    if (message.ok) run.resolve(message.result);
    else run.reject(new Error(message.error));
  };
  worker.onerror = (event) => {
    const error = new Error(event.message || 'trace worker failed');
    for (const run of pending.values()) run.reject(error);
    pending.clear();
  };

  return {
    trace(raster, options, onStage) {
      if (disposed) throw new Error('trace client disposed');
      const id = nextId++;
      // Copy into a standalone buffer we can transfer without detaching the
      // caller's ImageData (the studio keeps its own raster around).
      const data = new Uint8ClampedArray(raster.data);
      const request: TraceWorkerRequest = {
        id,
        type: 'trace',
        width: raster.width,
        height: raster.height,
        data: data.buffer,
        options,
      };
      const promise = new Promise<VectorTraceResult>((resolve, reject) => {
        pending.set(id, { resolve, reject, onStage });
        worker.postMessage(request, [request.data]);
      });
      return {
        promise,
        cancel: () => {
          const run = pending.get(id);
          if (!run) return;
          pending.delete(id);
          run.reject(new Error('trace cancelled'));
        },
      };
    },
    dispose() {
      disposed = true;
      worker.terminate();
      for (const run of pending.values()) run.reject(new Error('trace client disposed'));
      pending.clear();
    },
  };
}

/**
 * Worker when the environment has one (every browser we support, incl.
 * mobile Chrome); synchronous engine run in jsdom/SSR/tests.
 */
export function createTraceClient(): TraceClient {
  if (typeof Worker === 'undefined') return createSyncClient();
  try {
    return createWorkerClient();
  } catch {
    // Module-worker construction can fail (CSP, exotic embeds) — fall back.
    return createSyncClient();
  }
}

/**
 * Decode a data/remote URL to RGBA pixels (createImageBitmap + canvas —
 * milliseconds even for 1080², so the UI thread never stutters). Used by the
 * studio panel and the agent rail before handing pixels to the worker.
 */
export async function rasterFromDataUrl(url: string): Promise<RasterImage> {
  const response = await fetch(url);
  const blob = await response.blob();
  const bitmap = await createImageBitmap(blob);
  const width = bitmap.width;
  const height = bitmap.height;
  let data: Uint8ClampedArray;
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.drawImage(bitmap, 0, 0);
    data = ctx.getImageData(0, 0, width, height).data;
  } else {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.drawImage(bitmap, 0, 0);
    data = ctx.getImageData(0, 0, width, height).data;
  }
  bitmap.close?.();
  return { width, height, data };
}

/** Singleton client for the studio (one worker reused across traces). */
let sharedClient: TraceClient | null = null;

export function getSharedTraceClient(): TraceClient {
  if (!sharedClient) sharedClient = createTraceClient();
  return sharedClient;
}

export function disposeSharedTraceClient(): void {
  sharedClient?.dispose();
  sharedClient = null;
}
