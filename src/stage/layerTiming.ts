import type { StageLayer } from '../types/motionDoc';

export interface LayerTimeWindow {
  startSec: number;
  endSec: number;
  durationSec: number;
  exitDurationSec: number;
}

/** `inSec` is canonical; `delaySec` remains the backwards-compatible alias. */
export function layerStartSec(layer: Pick<StageLayer, 'inSec' | 'delaySec'>): number {
  const value = layer.inSec ?? layer.delaySec ?? 0;
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

/** Resolve a beat-local active window and an exit window clipped to that lifetime. */
export function resolveLayerTimeWindow(
  layer: Pick<StageLayer, 'inSec' | 'outSec' | 'delaySec' | 'exitDurationSec'>,
  beatDurationSec: number,
): LayerTimeWindow {
  const beatEnd = Number.isFinite(beatDurationSec) ? Math.max(0, beatDurationSec) : 0;
  const startSec = Math.min(beatEnd, layerStartSec(layer));
  const requestedEnd = layer.outSec ?? beatEnd;
  const endSec = Math.min(beatEnd, Math.max(0, Number.isFinite(requestedEnd) ? requestedEnd : beatEnd));
  const durationSec = Math.max(0, endSec - startSec);
  const requestedExit = Math.max(0.12, layer.exitDurationSec ?? 0.42);
  const exitDurationSec = Math.min(durationSec * 0.48, requestedExit);
  return { startSec, endSec, durationSec, exitDurationSec };
}

/** The active interval is half-open: visible at `inSec`, hidden at `outSec`. */
export function isLayerActiveAt(layer: Pick<StageLayer, 'inSec' | 'outSec' | 'delaySec' | 'exitDurationSec'>, timeSec: number, beatDurationSec: number): boolean {
  const window = resolveLayerTimeWindow(layer, beatDurationSec);
  return Number.isFinite(timeSec) && timeSec >= window.startSec && timeSec < window.endSec;
}
