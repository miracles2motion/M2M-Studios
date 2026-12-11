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
  /** Path-distribution only: tangent angle in degrees (0 = east, clockwise). Absent elsewhere. */
  angleDeg?: number;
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

export interface DuplicatorPathSample { x: number; y: number; angleDeg: number }

/** Phase H: arc-length-even poses along a sampled path, normalized into the duplicator box.
    Samples are in the path layer's viewBox space; mapping to -0.5..0.5 uses the viewBox bounds.
    Loop mode wraps the last->first span; non-loop spreads items endpoint-to-endpoint.
    Progress offset drifts with timeSec * duplicatorOrbitSpeed (turns/sec along the path). */
export function pathDuplicatorPoses(layer: StageLayer, timeSec: number, samples: readonly DuplicatorPathSample[], bounds: { minX: number; minY: number; w: number; h: number }): DuplicatorPose[] {
  const count = clamp(layer.duplicatorItems?.length ?? 0, 0, 60);
  if (count === 0 || samples.length === 0) return [];
  const loop = layer.duplicatorPathLoop ?? false;
  const orient = layer.duplicatorPathOrient ?? false;
  const drift = ((timeSec * (layer.duplicatorOrbitSpeed ?? 0)) % 1 + 1) % 1;
  const at = (progress: number): DuplicatorPathSample => {
    const p = progress >= 1 ? 1 : ((progress % 1) + 1) % 1;
    const f = p * (samples.length - 1);
    const i = Math.min(samples.length - 2, Math.floor(f));
    const u = f - i;
    const a = samples[i]; const b = samples[i + 1] ?? a;
    return { x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), angleDeg: a.angleDeg };
  };
  return Array.from({ length: count }, (_, i) => {
    const base = loop ? i / count : count === 1 ? 0.5 : i / (count - 1);
    const s = at(base + drift);
    return {
      index: i,
      nx: clamp((s.x - bounds.minX) / bounds.w - 0.5, -0.5, 0.5),
      ny: clamp((s.y - bounds.minY) / bounds.h - 0.5, -0.5, 0.5),
      scale: 1, opacity: 1, blurFactor: 0, depth: 1,
      ...(orient ? { angleDeg: s.angleDeg } : {}),
    };
  });
}

export function duplicatorPoses(layer: StageLayer, timeSec: number, pathSamples?: readonly DuplicatorPathSample[], pathBounds?: { minX: number; minY: number; w: number; h: number }): DuplicatorPose[] {
  const count = clamp(layer.duplicatorItems?.length ?? 0, 0, 60);
  if (count === 0) return [];
  const dist = layer.duplicatorDistribution ?? 'grid';
  if (dist === 'path' && pathSamples && pathBounds && pathSamples.length > 0) return pathDuplicatorPoses(layer, timeSec, pathSamples, pathBounds);
  if (dist === 'radial') return radialPoses(count, layer.duplicatorRadiusPct ?? 28, timeSec, 0);
  if (dist === 'orbitRing') {
    /* Milestone B (Phase 5 item 9): elliptical orbitRing. Legacy path (no new
       fields) is byte-identical: circular radius, turns/sec speed, authored
       order. The extended path uses deg/sec angular speed, per-axis radii,
       perspective depth from the vertical phase, and back-to-front Z-sort. */
    const legacy =
      layer.orbitAngularSpeedDegPerSec === undefined &&
      layer.radiusXPct === undefined &&
      layer.radiusYPct === undefined;
    const rad = (layer.duplicatorRadiusPct ?? 28) / 100;
    const rx = ((legacy ? undefined : layer.radiusXPct) ?? layer.duplicatorRadiusPct ?? 28) / 100;
    const ry = ((legacy ? undefined : layer.radiusYPct) ?? layer.duplicatorRadiusPct ?? 28) / 100;
    const speed = layer.duplicatorOrbitSpeed ?? 0.35;
    const explicitOmega = layer.orbitAngularSpeedDegPerSec !== undefined;
    const omega = explicitOmega
      ? ((layer.orbitAngularSpeedDegPerSec ?? 0) * Math.PI) / 180
      : speed * Math.PI * 2;
    const innerCount = Math.min(count, Math.max(4, Math.ceil(count * 0.4)));
    const poses: DuplicatorPose[] = [];
    for (let i = 0; i < count; i++) {
      const isInner = i < innerCount;
      const ringN = isInner ? innerCount : Math.max(1, count - innerCount);
      const ringIdx = isInner ? i : i - innerCount;
      const r = rad * (isInner ? 0.58 : 1.0);
      const dir = isInner ? 1 : -0.75;
      const baseAngle = (ringIdx / ringN) * Math.PI * 2;
      const angle = legacy ? baseAngle + timeSec * speed * dir : baseAngle + timeSec * omega * dir;
      const ex = Math.cos(angle) * (legacy ? r : rx * (isInner ? 0.58 : 1.0));
      const ey = Math.sin(angle) * (legacy ? r : ry * (isInner ? 0.58 : 1.0));
      if (legacy) {
        poses.push({
          index: i,
          nx: ex,
          ny: ey,
          depth: isInner ? 1 : 0.7,
          scale: isInner ? 0.92 : 1,
          opacity: 1,
          blurFactor: 0,
        });
      } else {
        const depth = clamp(ey / Math.max(1e-6, ry) / 2 + 0.5, 0, 1);
        poses.push({
          index: i,
          nx: ex,
          ny: ey,
          depth: isInner ? Math.min(1, depth + 0.15) : depth,
          scale: (isInner ? 0.92 : 1) * lerp(0.55, 1, depth),
          opacity: lerp(0.45, 1, depth),
          blurFactor: (layer.duplicatorDepthBlur ?? true) ? (1 - depth) * 0.02 : 0,
        });
      }
    }
    return legacy ? poses : poses.sort((a, b) => a.depth - b.depth);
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

/* ----------------------------------------------------------------------------
 * Milestone B (Phase 5 item 9): commercial reveal + frame-decoration geometry.
 * Stage (DOM/SVG) and export (Canvas2D) share these pure helpers, so the same
 * document renders the same overlay on both surfaces. Deterministic in
 * (seed, timeSec); no random state.
 * -------------------------------------------------------------------------- */

function revealRandom(seed: number): () => number {
  let state = (Math.round(seed) || 1) + 0x6d2b79f5;
  return () => {
    state = Math.imul(state ^ (state >>> 15), state | 1);
    state ^= state + Math.imul(state ^ (state >>> 7), state | 61);
    return ((state ^ (state >>> 14)) >>> 0) / 4294967296;
  };
}

/** Stable numeric hash for a layer id (seed mixing). */
export function hashLayerSeed(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export interface ThermalStippleDot {
  /** Box-normalized centre, 0..1. */
  u: number;
  v: number;
  /** Dot radius as a fraction of the box width. */
  r: number;
  /** 0..1 reveal weight (thermal ramp position). */
  heat: number;
  alpha: number;
}

/**
 * Deterministic stipple-dot field for `revealEffect: 'thermalDiffusion'`.
 * Dots ignite in heat order as `progress` (0..1) rises; color mapping
 * (indigo -> magenta -> gold -> white) is applied by the renderer.
 */
export function thermalStippleDots(
  layerId: string,
  seed: number,
  count: number,
  progress: number
): ThermalStippleDot[] {
  const n = clamp(Math.round(count), 0, 420);
  if (n === 0) return [];
  const rand = revealRandom(hashLayerSeed(layerId) + Math.round(seed) * 1013904223);
  const dots: ThermalStippleDot[] = Array.from({ length: n }, () => {
    const u = rand();
    const v = rand();
    const edge = Math.min(u, 1 - u, v, 1 - v) * 2;
    return {
      u,
      v,
      r: 0.004 + rand() * 0.011,
      heat: clamp(0.15 + edge * 0.85 + (rand() - 0.5) * 0.3, 0, 1),
      alpha: 0,
    };
  });
  const p = clamp(progress, 0, 1);
  for (const dot of dots) dot.alpha = clamp((p * 1.25 - (1 - dot.heat) * 0.9) / 0.35, 0, 1);
  return dots.sort((a, b) => a.heat - b.heat);
}

/** False-color thermal ramp shared by Stage and export. */
export function thermalHeatColor(heat: number): string {
  const h = clamp(heat, 0, 1);
  const stops: Array<[number, [number, number, number]]> = [
    [0, [49, 46, 129]],
    [0.38, [192, 38, 211]],
    [0.68, [251, 191, 36]],
    [1, [255, 255, 255]],
  ];
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i];
    const [t1, c1] = stops[i + 1];
    if (h >= t0 && h <= t1) {
      const u = (h - t0) / Math.max(1e-6, t1 - t0);
      const mix = (a: number, b: number): number => Math.round(a + (b - a) * u);
      return `rgb(${mix(c0[0], c1[0])},${mix(c0[1], c1[1])},${mix(c0[2], c1[2])})`;
    }
  }
  return 'rgb(255,255,255)';
}

export interface ConvergeToken {
  /** Box-normalized centre, 0..1 (may start outside the box while inbound). */
  u: number;
  v: number;
  glyph: string;
  /** 0 = at origin ring, 1 = converged on target. */
  converge: number;
  alpha: number;
  size: number;
}

const CONVERGE_GLYPHS = ['12>', '*65', '</', '%%', '{;}', '0x', '#/'];

/**
 * Deterministic particle/token field for `revealEffect: 'convergeField'`.
 * Monospace glyphs orbit at radius 0.75 of the box and implode toward the
 * target point (`targetU`, `targetV`) as `progress` rises.
 */
export function convergeFieldTokens(
  layerId: string,
  seed: number,
  count: number,
  progress: number,
  targetU = 0.5,
  targetV = 0.42
): ConvergeToken[] {
  const n = clamp(Math.round(count), 0, 120);
  if (n === 0) return [];
  const p = clamp(progress, 0, 1);
  const rand = revealRandom(hashLayerSeed(layerId) * 31 + Math.round(seed) * 733 + 7);
  return Array.from({ length: n }, (_, i) => {
    const a = rand() * Math.PI * 2 + i * 0.35;
    const wobble = 0.06 * Math.sin(p * Math.PI * 2 + i);
    const radius = 0.75 * (1 - p) + 0.02;
    const u = 0.5 + Math.cos(a + p * 2.2) * radius + wobble;
    const v = 0.5 + Math.sin(a + p * 2.2) * radius * 0.72 + wobble * 0.5;
    return {
      u: u + (targetU - u) * p * p,
      v: v + (targetV - v) * p * p,
      glyph: CONVERGE_GLYPHS[i % CONVERGE_GLYPHS.length],
      converge: p,
      alpha: clamp(1.2 - p * 1.1, 0.12, 1),
      size: 0.028 + rand() * 0.03,
    };
  });
}

export type FrameDecoration = 'none' | 'selectionHandles' | 'cornerRegistrationDots' | 'crosshairTicks';

export interface FrameDecorationGeometry {
  kind: FrameDecoration;
  /** Corner squares for `selectionHandles` (box-normalized 0..1 rects). */
  handles: Array<{ u: number; v: number; size: number }>;
  /** Corner dots for `cornerRegistrationDots` (box-normalized centres). */
  dots: Array<{ u: number; v: number; r: number }>;
  /** Tick segments for `crosshairTicks` (box-normalized endpoints). */
  ticks: Array<{ x1: number; y1: number; x2: number; y2: number }>;
}

/** Pure frame-decoration geometry (corners + mid-edge ticks) shared by Stage and export. */
export function frameDecorationGeometry(kind: FrameDecoration): FrameDecorationGeometry {
  const empty: FrameDecorationGeometry = { kind, handles: [], dots: [], ticks: [] };
  if (kind === 'none') return empty;
  const corners: Array<[number, number]> = [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ];
  if (kind === 'selectionHandles') {
    return {
      kind,
      handles: corners.map(([u, v]) => ({ u, v, size: 0.035 })),
      dots: [],
      ticks: [],
    };
  }
  if (kind === 'cornerRegistrationDots') {
    return {
      kind,
      dots: corners.map(([u, v]) => ({ u, v, r: 0.016 })),
      handles: [],
      ticks: [],
    };
  }
  const t = 0.045;
  const ticks: FrameDecorationGeometry['ticks'] = [];
  for (const [u, v] of corners) {
    ticks.push({ x1: u - t, y1: v, x2: u + t, y2: v });
    ticks.push({ x1: u, y1: v - t, x2: u, y2: v + t });
  }
  for (const edge of [0.5] as const) {
    ticks.push({ x1: edge - t, y1: 0, x2: edge + t, y2: 0 });
    ticks.push({ x1: edge - t, y1: 1, x2: edge + t, y2: 1 });
    ticks.push({ x1: 0, y1: edge - t, x2: 0, y2: edge + t });
    ticks.push({ x1: 1, y1: edge - t, x2: 1, y2: edge + t });
  }
  return { kind, handles: [], dots: [], ticks };
}
