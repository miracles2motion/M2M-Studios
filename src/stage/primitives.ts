import type { DuplicatorItem, StageLayer } from '../types/motionDoc';
import { clamp, easeInOutCubic, lerp } from './physics';

/**
 * Pure geometry for the blueprint Pillar 3/4 primitives: icon, duplicator, cursor and connector.
 * Stage (React) and export (Canvas2D) share these functions so the same document produces the
 * same poses on both surfaces. Everything is deterministic in `timeSec`, with no random state.
 *
 * Coordinate conventions match the rest of the motion model: layer x/y are stage percentages
 * (0..100, centre-based), `widthPct` is a percentage of stage width, and `stageAspectRatio` is
 * width / height.
 */

/* ----------------------------------------------------------------------------
 * Icon registry. Built-in glyphs are 24×24 stroke paths (feather-style, MIT-compatible
 * geometry authored for this project). Slugs use `family:name`:
 *   lucide:<name>  built-in glyph (unknown names fall back to a labelled badge)
 *   ticker:<SYM>   text badge, e.g. ticker:SOL
 *   brand:<name>   text badge (no logo bundle ships with the app)
 * -------------------------------------------------------------------------- */

export const ICON_GLYPHS: Readonly<Record<string, string>> = {
  arrow: 'M5 12h14M13 6l6 6-6 6',
  bolt: 'M13 2 3 14h9l-1 8 10-12h-9l1-8z',
  check: 'M20 6 9 17l-5-5',
  chart: 'M3 3v18h18M7 15l4-4 3 3 5-6',
  cloud: 'M7 18a5 5 0 0 1-.9-9.9A6 6 0 0 1 18 9a4 4 0 0 1 0 9z',
  globe: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM2 12h20M12 2c2.5 3 2.5 17 0 20M12 2c-2.5 3-2.5 17 0 20',
  heart: 'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  mail: 'M3 5h18v14H3zM3 6l9 7 9-7',
  play: 'M6 4l14 8-14 8z',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
  send: 'M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  star: 'M12 2l3.1 6.3L22 9.3l-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
};

export type ResolvedIcon =
  | { kind: 'glyph'; name: string; d: string }
  | { kind: 'badge'; family: 'ticker' | 'brand' | 'unknown'; text: string };

export function resolveIconSlug(slug: string | undefined): ResolvedIcon {
  const raw = (slug ?? '').trim();
  const colon = raw.indexOf(':');
  const family = colon > 0 ? raw.slice(0, colon).toLowerCase() : 'lucide';
  const name = colon > 0 ? raw.slice(colon + 1).trim() : raw;
  if (family === 'ticker') return { kind: 'badge', family: 'ticker', text: name.toUpperCase().slice(0, 12) || '?' };
  if (family === 'brand') return { kind: 'badge', family: 'brand', text: name.slice(0, 16) || '?' };
  const d = family === 'lucide' ? ICON_GLYPHS[name.toLowerCase()] : undefined;
  if (d) return { kind: 'glyph', name: name.toLowerCase(), d };
  return { kind: 'badge', family: 'unknown', text: name.slice(0, 12) || '?' };
}

/* ----------------------------------------------------------------------------
 * Duplicator. Items are laid out in the layer's own box, centred on (0, 0) and
 * normalized so the box spans -0.5..0.5 on both axes. Renderers multiply by
 * the box size in px (stage) or the layer width/height (export).
 * -------------------------------------------------------------------------- */

export interface DuplicatorPose {
  index: number;
  /** Box-normalized centre, -0.5..0.5. */
  nx: number;
  ny: number;
  /** Multiplier on the item size. Sphere items shrink toward the back. */
  scale: number;
  opacity: number;
  /** Depth blur as a fraction of the layer box size (multiply by box px). Zero when depthBlur is off. */
  blurFactor: number;
  /** Depth 0 (back) .. 1 (front), used for z-ordering. */
  depth: number;
}

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

function gridPoses(count: number, columns: number): DuplicatorPose[] {
  const cols = clamp(Math.round(columns), 1, count);
  const rows = Math.ceil(count / cols);
  return Array.from({ length: count }, (_, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    return {
      index: i,
      nx: cols === 1 ? 0 : -0.5 + (col + 0.5) / cols,
      ny: rows === 1 ? 0 : -0.5 + (row + 0.5) / rows,
      scale: 1,
      opacity: 1,
      blurFactor: 0,
      depth: 1,
    };
  });
}

function radialPoses(count: number, radiusPct: number, timeSec: number, orbitSpeed: number): DuplicatorPose[] {
  const r = clamp(radiusPct, 2, 48) / 100;
  const phase = timeSec * orbitSpeed * Math.PI * 2;
  return Array.from({ length: count }, (_, i) => {
    const a = (i / count) * Math.PI * 2 - Math.PI / 2 + phase;
    return {
      index: i,
      nx: Math.cos(a) * r,
      ny: Math.sin(a) * r,
      scale: 1,
      opacity: 1,
      blurFactor: 0,
      depth: 1,
    };
  });
}

/**
 * Projected 3D sphere: Fibonacci lattice rotated about the vertical axis by `orbitSpeed` turns
 * per second. Items at the back are smaller, dimmer and optionally blurred, which gives depth
 * without a 3D engine. Pure function of time, so the same frame always matches on export.
 */
function sphereDuplicatorPoses(
  count: number,
  radiusPct: number,
  timeSec: number,
  orbitSpeed: number,
  depthBlur: boolean
): DuplicatorPose[] {
  const r = clamp(radiusPct, 2, 48) / 100;
  const spin = timeSec * orbitSpeed * Math.PI * 2;
  const tilt = 0.28;
  const poses = Array.from({ length: count }, (_, i) => {
    const y = count === 1 ? 0 : 1 - (2 * i) / (count - 1);
    const ring = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = GOLDEN_ANGLE * i + spin;
    const x3 = ring * Math.cos(theta);
    const z3 = ring * Math.sin(theta);
    // Tilt around the X axis so the orbit reads as a globe rather than a flat ring.
    const y3 = y * Math.cos(tilt) - z3 * Math.sin(tilt);
    const z3t = y * Math.sin(tilt) + z3 * Math.cos(tilt);
    const depth = (z3t + 1) / 2;
    return {
      index: i,
      nx: x3 * r,
      ny: y3 * r,
      scale: lerp(0.45, 1, depth),
      opacity: lerp(0.35, 1, depth),
      blurFactor: depthBlur ? (1 - depth) * 0.02 : 0,
      depth,
    };
  });
  return poses.sort((a, b) => a.depth - b.depth);
}

export function duplicatorPoses(layer: StageLayer, timeSec: number): DuplicatorPose[] {
  const count = clamp(layer.duplicatorItems?.length ?? 0, 0, 60);
  if (count === 0) return [];
  const dist = layer.duplicatorDistribution ?? 'grid';
  if (dist === 'radial') return radialPoses(count, layer.duplicatorRadiusPct ?? 28, timeSec, 0);
  if (dist === 'orbitRing') {
    const rad = (layer.duplicatorRadiusPct ?? 28) / 100;
    const speed = layer.duplicatorOrbitSpeed ?? 0.35;
    const innerCount = Math.min(count, Math.max(4, Math.ceil(count * 0.4)));
    const poses: DuplicatorPose[] = [];
    for (let i = 0; i < count; i++) {
      const isInner = i < innerCount;
      const ringN = isInner ? innerCount : Math.max(1, count - innerCount);
      const ringIdx = isInner ? i : i - innerCount;
      const r = rad * (isInner ? 0.58 : 1.0);
      const dir = isInner ? 1 : -0.75;
      const angle = (ringIdx / ringN) * Math.PI * 2 + timeSec * speed * dir;
      poses.push({
        index: i,
        nx: Math.cos(angle) * r,
        ny: Math.sin(angle) * r,
        depth: isInner ? 1 : 0.7,
        scale: isInner ? 0.92 : 1,
        opacity: 1,
        blurFactor: 0,
      });
    }
    return poses;
  }
  if (dist === 'masonryGrid') {
    const cols = Math.min(6, Math.max(2, layer.duplicatorColumns ?? 3));
    const colHeights = new Array<number>(cols).fill(0);
    const poses: DuplicatorPose[] = [];
    for (let i = 0; i < count; i++) {
      let col = 0;
      for (let c = 1; c < cols; c++) {
        if (colHeights[c] < colHeights[col]) col = c;
      }
      const cardH = 0.22 + ((i * 37) % 3) * 0.08;
      const nx = ((col + 0.5) / cols - 0.5) * 0.84;
      const ny = colHeights[col] + cardH * 0.5 - 0.36;
      colHeights[col] += cardH + 0.04;
      poses.push({ index: i, nx, ny, depth: 0.5, scale: 1, opacity: 1, blurFactor: 0 });
    }
    return poses;
  }
  if (dist === 'sphere3D') {
    return sphereDuplicatorPoses(
      count,
      layer.duplicatorRadiusPct ?? 28,
      timeSec,
      layer.duplicatorOrbitSpeed ?? 0.3,
      layer.duplicatorDepthBlur ?? true
    );
  }
  return gridPoses(count, layer.duplicatorColumns ?? 5);
}

export function duplicatorItemAt(layer: StageLayer, index: number): DuplicatorItem | undefined {
  return layer.duplicatorItems?.[index];
}

/* ----------------------------------------------------------------------------
 * Cursor and connector poses. These run inside evaluateMotionLayer, so they
 * are part of the same evaluation that Stage and export already share.
 * -------------------------------------------------------------------------- */

export interface CursorPose {
  x: number;
  y: number;
  /** 0..1 progress of the click ripple (0 before the click). */
  clickProgress: number;
  arrived: boolean;
  /** Active waypoint label / keystroke hint (choreography only). */
  label?: string;
  keys?: string;
}

/** Floating label hold after a labelled waypoint passes (deterministic). */
export const CURSOR_LABEL_HOLD_SEC = 1.6;

/** Waypoints sorted by time (stable for ties). Exported for tests. */
export function sortedChoreographyWaypoints(layer: StageLayer): NonNullable<NonNullable<StageLayer['cursorChoreography']>['waypoints']> {
  const wps = layer.cursorChoreography?.waypoints ?? [];
  return [...wps].sort((a, b) => a.tSec - b.tSec);
}

/**
 * Deterministic multi-waypoint cursor pose. Glides with eased interpolation
 * between waypoints, holds the first/last pose outside the range, and emits
 * a click ripple for every click waypoint during its ripple window.
 */
export function cursorChoreographyPoseAt(layer: StageLayer, timeSec: number): (CursorPose & { clickIndex: number }) | null {
  const wps = sortedChoreographyWaypoints(layer);
  if (wps.length === 0) return null;
  const t = Math.max(0, timeSec);
  let x: number;
  let y: number;
  if (t <= wps[0].tSec) {
    x = wps[0].xPct;
    y = wps[0].yPct;
  } else if (t >= wps[wps.length - 1].tSec) {
    x = wps[wps.length - 1].xPct;
    y = wps[wps.length - 1].yPct;
  } else {
    let i = 0;
    while (i < wps.length - 2 && t >= wps[i + 1].tSec) i++;
    const a = wps[i];
    const b = wps[i + 1];
    const span = Math.max(1e-6, b.tSec - a.tSec);
    const e = easeInOutCubic((t - a.tSec) / span);
    x = lerp(a.xPct, b.xPct, e);
    y = lerp(a.yPct, b.yPct, e);
  }
  let clickProgress = 0;
  let clickIndex = -1;
  for (let i = 0; i < wps.length; i++) {
    const wp = wps[i];
    if (!wp.click) continue;
    if (t >= wp.tSec && t <= wp.tSec + CURSOR_CLICK_RIPPLE_SEC) {
      const p = (t - wp.tSec) / CURSOR_CLICK_RIPPLE_SEC;
      if (p >= clickProgress) {
        clickProgress = p;
        clickIndex = i;
      }
    }
  }
  // Label: the most recent labelled waypoint still inside its hold window;
  // otherwise the next labelled waypoint when it starts within 0.25 s.
  let label: string | undefined;
  let keys: string | undefined;
  for (let i = wps.length - 1; i >= 0; i--) {
    const wp = wps[i];
    if ((!wp.label && !wp.keys) || wp.tSec > t) continue;
    if (t - wp.tSec <= CURSOR_LABEL_HOLD_SEC) {
      label = wp.label;
      keys = wp.keys;
    }
    break;
  }
  if (label === undefined && keys === undefined) {
    const next = wps.find((wp) => (wp.label || wp.keys) && wp.tSec > t && wp.tSec - t <= 0.25);
    if (next) {
      label = next.label;
      keys = next.keys;
    }
  }
  return { x, y, clickProgress: clamp(clickProgress, 0, 1), arrived: t >= wps[wps.length - 1].tSec, clickIndex, label, keys };
}

/** Click waypoint times (sorted) for foley scheduling. */
export function cursorChoreographyClicks(layer: StageLayer): number[] {
  return sortedChoreographyWaypoints(layer)
    .filter((wp) => wp.click)
    .map((wp) => wp.tSec);
}

/**
 * Maps a click index to the existing sprite-slice cue family: even clicks
 * land as tactileTap, odd clicks as mechanicalClick (existing foley
 * pipeline, no new audio path).
 */
export function cursorClickCueForIndex(index: number): 'tactileTap' | 'mechanicalClick' {
  return index % 2 === 0 ? 'tactileTap' : 'mechanicalClick';
}

/**
 * Glide from the cursor's own (x, y) to its target layer's centre over `cursorArriveSec`, then
 * click. Target lookup is by id; a missing target keeps the cursor still.
 */
export const CURSOR_CLICK_RIPPLE_SEC = 0.35;

/** Click ripple progress 0..1 for a cursor layer at `timeSec` (0 before arrival or when clicks are off). */
export function cursorClickProgress(layer: StageLayer, timeSec: number): number {
  const choreo = cursorChoreographyPoseAt(layer, timeSec);
  if (choreo) return choreo.clickProgress;
  if (layer.cursorClick === false || !layer.cursorTargetLayerId) return 0;
  const arrive = Math.max(0.05, layer.cursorArriveSec ?? 0.8);
  return clamp((Math.max(0, timeSec) - arrive) / CURSOR_CLICK_RIPPLE_SEC, 0, 1);
}

export function cursorPoseAt(layer: StageLayer, siblings: readonly StageLayer[], timeSec: number): CursorPose {
  // Milestone B: waypoint choreography replaces the single glide when present.
  const choreo = cursorChoreographyPoseAt(layer, timeSec);
  if (choreo) return { x: choreo.x, y: choreo.y, clickProgress: choreo.clickProgress, arrived: choreo.arrived, label: choreo.label, keys: choreo.keys };
  const target = layer.cursorTargetLayerId ? siblings.find((s) => s.id === layer.cursorTargetLayerId) : undefined;
  const arrive = Math.max(0.05, layer.cursorArriveSec ?? 0.8);
  const t = Math.max(0, timeSec);
  if (!target) return { x: layer.x, y: layer.y, clickProgress: 0, arrived: false };
  const eased = easeInOutCubic(t / arrive);
  return {
    x: lerp(layer.x, target.x, eased),
    y: lerp(layer.y, target.y, eased),
    clickProgress: cursorClickProgress(layer, t),
    arrived: t >= arrive,
  };
}

export interface ConnectorPose {
  x: number;
  y: number;
  /** Length as a percentage of stage width (the layer's widthPct). */
  widthPct: number;
  rotationDeg: number;
}

/**
 * Connector between two layer centres. Length and angle are computed in pixel space so a line
 * stays straight on every aspect ratio. Returns undefined when either endpoint is missing or
 * the endpoints coincide.
 */
export function connectorPoseFor(
  layer: StageLayer,
  siblings: readonly StageLayer[],
  stageAspectRatio: number
): ConnectorPose | undefined {
  const from = layer.connectorFromLayerId ? siblings.find((s) => s.id === layer.connectorFromLayerId) : undefined;
  const to = layer.connectorToLayerId ? siblings.find((s) => s.id === layer.connectorToLayerId) : undefined;
  if (!from || !to) return undefined;
  const ratio = clamp(stageAspectRatio, 0.2, 5);
  const dxF = (to.x - from.x) / 100;
  const dyF = (to.y - from.y) / 100;
  const lengthPct = Math.sqrt(dxF * dxF + (dyF / ratio) * (dyF / ratio)) * 100;
  if (lengthPct < 0.01) return undefined;
  const angle = (Math.atan2(dyF, dxF * ratio) * 180) / Math.PI;
  return {
    x: (from.x + to.x) / 2,
    y: (from.y + to.y) / 2,
    widthPct: lengthPct,
    rotationDeg: clamp(angle, -180, 180),
  };
}

/** Connector pulse: a 0..1 phase that loops every 1.6 s. */
export function connectorPulsePhase(timeSec: number): number {
  const p = ((timeSec % 1.6) + 1.6) % 1.6;
  return p / 1.6;
}
