/**
 * Phase 1 (v0.13) — Camera-Safe Framing Lock (proposal 4.3).
 *
 * Post-zoom projection check: reading text must stay inside
 * [3%,97%] × [4%,96%] under EVERY camera frame (static + move + path stops).
 * `enforceCameraSafe` clamps the zoom cap first (floored — never rounded up,
 * so the residual sweep cannot re-create the clip) and only then shifts the
 * pan pivot (moveAmount / path stops) when even the zoom floor cannot help.
 */
import { measureLayerBox } from '../ops/layerBounds';
import type { AspectRatio, BeatNode, StageLayer } from '../types/motionDoc';

export interface CameraFrame {
  /** Frame scale multiplier from a camera2dPath stop (1 = none). */
  s: number;
  /** Pan pivot shift in stage-% (added after centering). */
  tx: number;
  ty: number;
  /** Move multiplier (pushIn > 1, pullOut < 1). */
  mul: number;
  tag: string;
  /** camera2dPath stop index when this frame came from a path. */
  pathIndex?: number;
}

export interface SafeWindow {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Reading-text safe window (spec: [3,97]% × [4,96]%). */
export const CAMERA_SAFE_WINDOW: SafeWindow = { x0: 3, y0: 4, x1: 97, y1: 96 };

export const ZOOM_MIN = 0.6; // camera schema floor
export const ZOOM_MAX = 2.5; // camera schema ceiling
const FIT_TOLERANCE = 0.1; // percentage-point float slack

export interface EnforceCameraSafeResult {
  beat: BeatNode;
  clamped: boolean;
  notes: string[];
  residual: string[];
}

interface Box {
  id: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function project(box: Box, scale: number, tx: number, ty: number): Box {
  return {
    id: box.id,
    left: 50 + (box.left - 50) * scale + tx,
    right: 50 + (box.right - 50) * scale + tx,
    top: 50 + (box.top - 50) * scale + ty,
    bottom: 50 + (box.bottom - 50) * scale + ty,
  };
}

function fits(box: Box, window: SafeWindow): boolean {
  return (
    box.left >= window.x0 - FIT_TOLERANCE &&
    box.right <= window.x1 + FIT_TOLERANCE &&
    box.top >= window.y0 - FIT_TOLERANCE &&
    box.bottom <= window.y1 + FIT_TOLERANCE
  );
}

/**
 * Camera frames for a beat: always static, plus the authored move, plus
 * every camera2dPath stop (projected with its own zoom/pan).
 */
export function cameraFrames(beat: BeatNode): CameraFrame[] {
  const camera = beat.camera ?? ({} as NonNullable<BeatNode['camera']>);
  const amount = Math.max(0, Math.min(1, camera?.moveAmount ?? 0.5));
  const frames: CameraFrame[] = [{ s: 1, tx: 0, ty: 0, mul: 1, tag: 'static' }];

  const path = camera?.camera2dPath;
  if (path && path.length) {
    path.forEach((stop, index) => {
      frames.push({
        s: stop.zoom ?? 1,
        tx: stop.panXPct ?? 0,
        ty: stop.panYPct ?? 0,
        mul: 1,
        tag: `path@${Math.round((stop.atPct ?? 0) * 100)}%(${index})`,
        pathIndex: index,
      });
    });
  }

  switch (camera?.move) {
    case 'pushIn':
      frames.push({ s: 1, tx: 0, ty: 0, mul: 1 + 0.28 * amount, tag: 'move:pushIn' });
      break;
    case 'pullOut':
      frames.push({ s: 1, tx: 0, ty: 0, mul: 1 - 0.25 * amount, tag: 'move:pullOut' });
      break;
    case 'panLeft':
      frames.push({ s: 1, tx: -6 * amount, ty: 0, mul: 1, tag: 'move:panLeft' });
      break;
    case 'panRight':
      frames.push({ s: 1, tx: 6 * amount, ty: 0, mul: 1, tag: 'move:panRight' });
      break;
    case 'tiltUp':
      frames.push({ s: 1, tx: 0, ty: 5 * amount, mul: 1, tag: 'move:tiltUp' });
      break;
    case 'tiltDown':
      frames.push({ s: 1, tx: 0, ty: -5 * amount, mul: 1, tag: 'move:tiltDown' });
      break;
    case 'orbitLeft':
      frames.push({ s: 1, tx: -3 * amount, ty: 0, mul: 1, tag: 'move:orbitLeft' });
      break;
    case 'orbitRight':
      frames.push({ s: 1, tx: 3 * amount, ty: 0, mul: 1, tag: 'move:orbitRight' });
      break;
    case 'handheld':
      frames.push({ s: 1, tx: 2 * amount, ty: 1.5 * amount, mul: 1, tag: 'move:handheld' });
      break;
    case 'dollyZoom':
      frames.push({ s: 1, tx: 0, ty: 0, mul: 1 + 0.15 * amount, tag: 'move:dollyZoom' });
      break;
    default:
      break; // static — already covered by the base frame
  }
  return frames;
}

function readingTextBoxes(beat: BeatNode, aspectRatio: string): Box[] {
  return beat.layers
    .filter((layer): layer is StageLayer => layer.kind === 'text' && Boolean(layer.text))
    .map((layer) => {
      const bounds = measureLayerBox(layer, aspectRatio as AspectRatio);
      return { id: layer.id, left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom };
    });
}

/** Largest total scale at which every box fits the window under `frame`. */
function maxScaleFor(boxes: Box[], frame: CameraFrame, window: SafeWindow): number {
  const total = frame.s * frame.mul;
  const ok = (scale: number): boolean =>
    boxes.every((box) => fits(project(box, scale * total, frame.tx, frame.ty), window));
  if (!boxes.length) return Number.POSITIVE_INFINITY;
  if (!ok(0.2)) return 0.2;
  if (ok(4)) return 4;
  let lo = 0.2;
  let hi = 4;
  for (let i = 0; i < 24; i += 1) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Largest pan factor f∈[0,1] at which (tx·f, ty·f) fits at the given scale. */
function maxPanFactor(boxes: Box[], frame: CameraFrame, scale: number, window: SafeWindow): number {
  const total = scale * frame.s * frame.mul;
  const ok = (f: number): boolean =>
    boxes.every((box) => fits(project(box, total, frame.tx * f, frame.ty * f), window));
  if (ok(1)) return 1;
  if (!ok(0)) return 0;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 20; i += 1) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/**
 * Enforce the camera-safe lock on a beat: clamp zoom (floored) so reading
 * text stays inside the safe window across ALL frames; shrink the authored
 * pan (moveAmount / path stops) only when the zoom floor itself cannot help.
 * Returns the adjusted beat, clamp notes, and residual violations.
 */
export function enforceCameraSafe(
  beat: BeatNode,
  options: { aspectRatio: string; window?: SafeWindow },
): EnforceCameraSafeResult {
  const window = options.window ?? CAMERA_SAFE_WINDOW;
  const boxes = readingTextBoxes(beat, options.aspectRatio);
  const frames = cameraFrames(beat);
  const camera = beat.camera ?? ({} as NonNullable<BeatNode['camera']>);
  const zoomBase = clamp(camera.zoom ?? 1, ZOOM_MIN, ZOOM_MAX);
  const notes: string[] = [];

  if (!boxes.length) {
    return { beat, clamped: false, notes, residual: [] };
  }

  let worstAllowedBase = Number.POSITIVE_INFINITY;
  const pathPanFactors = new Map<number, number>();
  let movePanFactor = 1;

  for (const frame of frames) {
    const frameTotal = frame.s * frame.mul;
    const allowedTotal = maxScaleFor(boxes, frame, window);
    const allowedBase = allowedTotal / frameTotal;
    worstAllowedBase = Math.min(worstAllowedBase, allowedBase);
    // Already fits at the current zoom base → nothing to do for this frame.
    if (frameTotal * zoomBase <= allowedTotal + 0.001) continue;
    // Needs a zoom reduction (captured via worstAllowedBase). Only when the
    // zoom floor itself cannot help AND the frame has a pan does the pan
    // shrink apply; static/floor-blocked frames are reported by the sweep.
    const hasPan = Math.abs(frame.tx) > 0.01 || Math.abs(frame.ty) > 0.01;
    if (allowedTotal <= frameTotal * ZOOM_MIN + 0.001 && hasPan) {
      const f = maxPanFactor(boxes, frame, ZOOM_MIN, window);
      if (frame.pathIndex !== undefined) {
        pathPanFactors.set(frame.pathIndex, Math.min(pathPanFactors.get(frame.pathIndex) ?? 1, f));
      } else {
        movePanFactor = Math.min(movePanFactor, f);
      }
    }
  }

  // Floor (never round up) + epsilon: the residual sweep re-projects with the
  // written zoom, so rounding up could re-create the clip we just removed.
  const flooredZoom = Number.isFinite(worstAllowedBase)
    ? Math.floor(worstAllowedBase * 1000) / 1000 - 0.0005
    : ZOOM_MIN;
  const newZoom = clamp(Math.min(zoomBase, flooredZoom), ZOOM_MIN, ZOOM_MAX);

  let clamped = false;
  let nextBeat = beat;
  if (newZoom < zoomBase - 0.0005) {
    clamped = true;
    notes.push(
      `camera.zoom clamped ${zoomBase} → ${round3(newZoom)} so reading text stays inside 3–97% × 4–96%.`,
    );
    nextBeat = { ...beat, camera: { ...camera, zoom: round3(newZoom) } };
  }

  if (movePanFactor < 1 - 0.001) {
    clamped = true;
    const nextAmount = round3((camera.moveAmount ?? 0.5) * movePanFactor);
    notes.push(
      `camera.moveAmount reduced to ${nextAmount} so reading text stays inside 3–97% × 4–96%.`,
    );
    nextBeat = { ...nextBeat, camera: { ...nextBeat.camera, moveAmount: nextAmount } };
  }

  if (pathPanFactors.size && nextBeat.camera?.camera2dPath?.length) {
    clamped = true;
    nextBeat = {
      ...nextBeat,
      camera: {
        ...nextBeat.camera,
        camera2dPath: nextBeat.camera.camera2dPath.map((stop, index) => {
          const f = pathPanFactors.get(index);
          if (!f || f >= 1 - 0.001) return stop;
          return { ...stop, panXPct: round3(stop.panXPct * f), panYPct: round3(stop.panYPct * f) };
        }),
      },
    };
    notes.push('camera path pan shifted toward center so reading text stays inside 3–97% × 4–96%.');
  }

  // Residual sweep — re-project at the WRITTEN zoom across every frame.
  const finalCamera = nextBeat.camera;
  const finalZoom = clamp(finalCamera?.zoom ?? zoomBase, ZOOM_MIN, ZOOM_MAX);
  const finalFrames = cameraFrames(nextBeat);
  const residual: string[] = [];
  for (const frame of finalFrames) {
    const total = finalZoom * frame.s * frame.mul;
    for (const box of boxes) {
      const projected = project(box, total, frame.tx, frame.ty);
      if (!fits(projected, window)) {
        residual.push(
          `${frame.tag}: "${box.id}" projects to ${projected.left.toFixed(1)}–${projected.right.toFixed(1)}% × ${projected.top.toFixed(1)}–${projected.bottom.toFixed(1)}% (outside 3–97% × 4–96%).`,
        );
      }
    }
  }

  return { beat: nextBeat, clamped, notes, residual };
}
