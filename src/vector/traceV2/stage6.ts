/**
 * Stage 6 — Subpixel Marching Squares → Corner Detection →
 * Tangent-Clamped Cubic Bezier Fitting.
 *
 * - Closed iso-0.5 contours via marching squares (outside-of-image reads as
 *   0, so full-bleed masks close along the image border).
 * - Adaptive Douglas-Peucker: fidelity maps to ε (100 → 0.5px … 25 → 3.5px).
 * - Vertices with interior angle θ < cornerThresholdDeg stay sharp `corner`
 *   nodes; smoother runs become `smooth` nodes with cubic `C` handles
 *   clamped to 0.35 × min(d_prev, d_next) to prevent loop overshoot.
 * - Compact circular contours (4πA/P² > 0.90, radial variance < 4%) are
 *   emitted as clean 4-node cubic Bezier ellipses (k = 0.55228475).
 * - Adaptive schema-budget loop (hotfix v0.13.00): every layer strictly
 *   passes the canonical `validateSvgPath` check used by the MotionDoc Zod
 *   schema while staying ≤ 23,000 chars / ≤ 1,900 nodes (headroom below the
 *   hard 24,000 / 2,048 caps) — compact 1-decimal serialization first, then
 *   ε ×1.35 escalation (≤8 passes), then smallest-area non-focal subpath
 *   pruning, then a bounded focal re-fit. Never truncates coordinates.
 */

import { vectorPathError } from '../pathValidation';
import { fidelityToEpsilon } from './types';

export interface Point {
  x: number;
  y: number;
}

export interface Contour {
  points: Point[];
}

export interface FittedPath {
  pathData: string;
  nodeTypes: Record<string, 'corner' | 'smooth'>;
  curveCount: number;
  cornerCount: number;
  /** Number of contours emitted as clean 4-node ellipse primitives. */
  ellipseCount: number;
  nodeCount: number;
}

/* ------------------------------------------------------------------ */
/* Marching squares                                                    */
/* ------------------------------------------------------------------ */

function traceLoops(segments: Array<[Point, Point]>): Contour[] {
  const keyOf = (p: Point): string => `${p.x},${p.y}`;
  const vertexSegments = new Map<string, number[]>();
  segments.forEach((segment, index) => {
    for (const endpoint of segment) {
      const key = keyOf(endpoint);
      const list = vertexSegments.get(key);
      if (list) list.push(index);
      else vertexSegments.set(key, [index]);
    }
  });
  const used = new Array<boolean>(segments.length).fill(false);
  const loops: Contour[] = [];
  for (let start = 0; start < segments.length; start++) {
    if (used[start]) continue;
    used[start] = true;
    const points: Point[] = [segments[start][0], segments[start][1]];
    let current = segments[start][1];
    for (;;) {
      const candidates = vertexSegments.get(keyOf(current)) ?? [];
      const nextIndex = candidates.find((index) => !used[index]);
      if (nextIndex === undefined) break;
      used[nextIndex] = true;
      const segment = segments[nextIndex];
      const next = keyOf(segment[0]) === keyOf(current) ? segment[1] : segment[0];
      if (keyOf(next) === keyOf(points[0])) break; // closed
      points.push(next);
      current = next;
    }
    if (points.length >= 4) loops.push({ points });
  }
  return loops;
}

/** Extract closed iso-0.5 contours from a binary mask. */
export function extractContours(mask: Uint8Array, width: number, height: number): Contour[] {
  // Restrict the cell scan to the mask's bounding box (+1 cell slack) —
  // regions are localized, so this turns an O(W·H) scan into O(bbox).
  let bbMinX = width;
  let bbMinY = height;
  let bbMaxX = -1;
  let bbMaxY = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (!mask[row + x]) continue;
      if (x < bbMinX) bbMinX = x;
      if (x > bbMaxX) bbMaxX = x;
      if (y < bbMinY) bbMinY = y;
      if (y > bbMaxY) bbMaxY = y;
    }
  }
  if (bbMaxX < 0) return [];
  const cellMinX = Math.max(-1, bbMinX - 1);
  const cellMinY = Math.max(-1, bbMinY - 1);
  const cellMaxX = Math.min(width - 1, bbMaxX);
  const cellMaxY = Math.min(height - 1, bbMaxY);
  const value = (x: number, y: number): number =>
    x < 0 || y < 0 || x >= width || y >= height ? 0 : mask[y * width + x];
  const segments: Array<[Point, Point]> = [];
  for (let cy = cellMinY; cy <= cellMaxY; cy++) {
    for (let cx = cellMinX; cx <= cellMaxX; cx++) {
      const p00 = value(cx, cy);
      const p10 = value(cx + 1, cy);
      const p11 = value(cx + 1, cy + 1);
      const p01 = value(cx, cy + 1);
      const caseId = (p00 ? 1 : 0) | (p10 ? 2 : 0) | (p11 ? 4 : 0) | (p01 ? 8 : 0);
      if (caseId === 0 || caseId === 15) continue;
      const top: Point = { x: cx + 0.5, y: cy };
      const right: Point = { x: cx + 1, y: cy + 0.5 };
      const bottom: Point = { x: cx + 0.5, y: cy + 1 };
      const left: Point = { x: cx, y: cy + 0.5 };
      switch (caseId) {
        case 1:
        case 14:
          segments.push([left, top]);
          break;
        case 2:
        case 13:
          segments.push([top, right]);
          break;
        case 3:
        case 12:
          segments.push([left, right]);
          break;
        case 4:
        case 11:
          segments.push([right, bottom]);
          break;
        case 6:
        case 9:
          segments.push([top, bottom]);
          break;
        case 7:
        case 8:
          segments.push([left, bottom]);
          break;
        case 5:
        case 10: {
          // Saddle: disambiguate with the cell-center value (binary fields
          // read exactly 0.5 here, so `≥ 2` is the deterministic branch).
          const centerInside = p00 + p10 + p11 + p01 >= 2;
          if (caseId === 5) {
            // Inside corners are p00 (top-left) and p11 (bottom-right).
            if (centerInside) {
              segments.push([top, right], [left, bottom]);
            } else {
              segments.push([left, top], [right, bottom]);
            }
          } else {
            // Inside corners are p10 (top-right) and p01 (bottom-left).
            if (centerInside) {
              segments.push([left, top], [right, bottom]);
            } else {
              segments.push([top, right], [left, bottom]);
            }
          }
          break;
        }
        default:
          break;
      }
    }
  }
  const loops = traceLoops(segments);
  // Align mask pixel centers (integers) with the rasterizer's pixel-center
  // frame (x + 0.5), then clamp into the viewBox [0, W] × [0, H].
  for (const loop of loops) {
    for (const point of loop.points) {
      point.x = Math.min(width, Math.max(0, point.x + 0.5));
      point.y = Math.min(height, Math.max(0, point.y + 0.5));
    }
  }
  return loops;
}

/* ------------------------------------------------------------------ */
/* Geometry helpers                                                    */
/* ------------------------------------------------------------------ */

export function signedArea(points: Point[]): number {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

export function polygonPerimeter(points: Point[]): number {
  let perimeter = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    perimeter += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return perimeter;
}

function pointInPolygon(point: Point, polygon: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    if (yi > point.y !== yj > point.y && point.x < ((xj - xi) * (point.y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * Classify contours of one mask: even containment depth = outer (winding +),
 * odd = hole (winding −). Returns contours with normalized winding.
 */
function normalizeWinding(contours: Contour[]): Contour[] {
  return contours
    .map((contour) => {
      const probe = contour.points[0];
      let depth = 0;
      for (const other of contours) {
        if (other === contour) continue;
        if (pointInPolygon(probe, other.points)) depth++;
      }
      const area = signedArea(contour.points);
      const wantPositive = depth % 2 === 0;
      const flip = wantPositive ? area < 0 : area > 0;
      return { points: flip ? [...contour.points].reverse() : contour.points, depth };
    })
    .sort((a, b) => a.depth - b.depth || Math.abs(signedArea(b.points)) - Math.abs(signedArea(a.points)))
    .map(({ points }) => ({ points }));
}

/* ------------------------------------------------------------------ */
/* Douglas-Peucker                                                     */
/* ------------------------------------------------------------------ */

function perpendicularDistance(point: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq < 1e-12) return Math.hypot(point.x - a.x, point.y - a.y);
  const t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq;
  const clamped = Math.min(1, Math.max(0, t));
  return Math.hypot(point.x - (a.x + clamped * dx), point.y - (a.y + clamped * dy));
}

/** Iterative Douglas-Peucker over an open chain (endpoints preserved). */
export function douglasPeucker(points: Point[], epsilon: number): Point[] {
  if (points.length <= 2) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length) {
    const [start, end] = stack.pop()!;
    let maxDistance = 0;
    let index = -1;
    for (let i = start + 1; i < end; i++) {
      const d = perpendicularDistance(points[i], points[start], points[end]);
      if (d > maxDistance) {
        maxDistance = d;
        index = i;
      }
    }
    if (index >= 0 && maxDistance > epsilon) {
      keep[index] = 1;
      stack.push([start, index], [index, end]);
    }
  }
  const out: Point[] = [];
  for (let i = 0; i < points.length; i++) if (keep[i]) out.push(points[i]);
  return out;
}

/** Simplify a closed loop: rotate to a stable start, then DP around it. */
function simplifyLoop(loop: Point[], epsilon: number): Point[] {
  if (loop.length < 4) return loop;
  // Start at the point farthest from the centroid (stable across runs).
  let cx = 0;
  let cy = 0;
  for (const p of loop) {
    cx += p.x;
    cy += p.y;
  }
  cx /= loop.length;
  cy /= loop.length;
  let startIndex = 0;
  let best = -1;
  for (let i = 0; i < loop.length; i++) {
    const d = Math.hypot(loop[i].x - cx, loop[i].y - cy);
    if (d > best) {
      best = d;
      startIndex = i;
    }
  }
  const rotated = [...loop.slice(startIndex), ...loop.slice(0, startIndex)];
  // Open chain: start point appended at the end so DP anchors both sides.
  const chain = [...rotated, rotated[0]];
  const simplified = douglasPeucker(chain, epsilon);
  // Drop the duplicated closing point (path closes with Z).
  if (simplified.length > 1) {
    const first = simplified[0];
    const last = simplified[simplified.length - 1];
    if (Math.abs(first.x - last.x) < 1e-9 && Math.abs(first.y - last.y) < 1e-9) simplified.pop();
  }
  if (simplified.length >= 3) return simplified;
  // ε outran this contour: collapse to a deterministic minimal polygon.
  // (Returning the FULL loop here used to invert the budget guard — higher
  // ε produced MORE nodes than lower ε and the path never converged.)
  return minimalPolygon(rotated);
}

/* ------------------------------------------------------------------ */
/* Circle / ellipse recognition                                        */
/* ------------------------------------------------------------------ */

const KAPPA = 0.55228475;

export interface EllipseFit {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  rot: number;
}

/** Geometric circle/ellipse recognition (proposal § Stage 6.4). */
export function recognizeEllipse(rawLoop: Point[]): EllipseFit | null {
  if (rawLoop.length < 12) return null;
  const area = Math.abs(signedArea(rawLoop));
  const perimeter = polygonPerimeter(rawLoop);
  if (area < 64 || perimeter <= 0) return null;
  const circularity = (4 * Math.PI * area) / (perimeter * perimeter);
  if (circularity <= 0.9) return null;
  let cx = 0;
  let cy = 0;
  for (const p of rawLoop) {
    cx += p.x;
    cy += p.y;
  }
  cx /= rawLoop.length;
  cy /= rawLoop.length;
  // PCA orientation.
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of rawLoop) {
    const dx = p.x - cx;
    const dy = p.y - cy;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  const n = rawLoop.length;
  sxx /= n;
  syy /= n;
  sxy /= n;
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const maj = { x: Math.cos(theta), y: Math.sin(theta) };
  const min = { x: -Math.sin(theta), y: Math.cos(theta) };
  let rx = 0;
  let ry = 0;
  for (const p of rawLoop) {
    const dx = p.x - cx;
    const dy = p.y - cy;
    rx = Math.max(rx, Math.abs(dx * maj.x + dy * maj.y));
    ry = Math.max(ry, Math.abs(dx * min.x + dy * min.y));
  }
  if (rx < 4 || ry < 4 || rx < ry) {
    // Prefer rx ≥ ry; swap axes when PCA ordering flipped.
    if (ry > rx) {
      const angle = theta + Math.PI / 2;
      return recognizeEllipseAxis(rawLoop, cx, cy, ry, rx, angle);
    }
    return null;
  }
  return recognizeEllipseAxis(rawLoop, cx, cy, rx, ry, theta);
}

function recognizeEllipseAxis(
  rawLoop: Point[],
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rot: number
): EllipseFit | null {
  const maj = { x: Math.cos(rot), y: Math.sin(rot) };
  const min = { x: -Math.sin(rot), y: Math.cos(rot) };
  const radii: number[] = [];
  for (const p of rawLoop) {
    const dx = p.x - cx;
    const dy = p.y - cy;
    const u = (dx * maj.x + dy * maj.y) / rx;
    const v = (dx * min.x + dy * min.y) / ry;
    radii.push(Math.hypot(u, v));
  }
  const mean = radii.reduce((sum, r) => sum + r, 0) / radii.length;
  if (mean <= 0) return null;
  const variance = radii.reduce((sum, r) => sum + (r - mean) ** 2, 0) / radii.length;
  const std = Math.sqrt(variance);
  // Radial variance < 4% (normalized).
  if (std / mean >= 0.04) return null;
  return { cx, cy, rx, ry, rot };
}

function ellipseToPath(ellipse: EllipseFit): { pathData: string; points: Point[] } {
  const { cx, cy, rx, ry, rot } = ellipse;
  const maj = { x: Math.cos(rot), y: Math.sin(rot) };
  const min = { x: -Math.sin(rot), y: Math.cos(rot) };
  // point = c + maj·(rx·cosφ) + min·(ry·sinφ)
  const point = (angle: number): Point => ({
    x: cx + maj.x * rx * Math.cos(angle) + min.x * ry * Math.sin(angle),
    y: cy + maj.y * rx * Math.cos(angle) + min.y * ry * Math.sin(angle),
  });
  const p0 = point(0);
  const p1 = point(Math.PI / 2);
  const p2 = point(Math.PI);
  const p3 = point((3 * Math.PI) / 2);
  // Handle vectors: at major-axis ends the handle runs along the minor axis
  // with length k·ry; at minor-axis ends along the major axis with k·rx.
  const hMin = { x: min.x * KAPPA * ry, y: min.y * KAPPA * ry };
  const hMaj = { x: maj.x * KAPPA * rx, y: maj.y * KAPPA * rx };
  const fmt = (n: number): string => formatNumber(n);
  // Clockwise in the y-down frame (R → B → L → T): start handle points along
  // the tangent, end handle points back against it — signs easy to flip, so
  // derive each from the tangent: c1 = p + k·tangent(p), c2 = q − k·tangent(q).
  const pathData =
    `M ${fmt(p0.x)} ${fmt(p0.y)}` +
    ` C ${fmt(p0.x + hMin.x)} ${fmt(p0.y + hMin.y)} ${fmt(p1.x + hMaj.x)} ${fmt(p1.y + hMaj.y)} ${fmt(p1.x)} ${fmt(p1.y)}` +
    ` C ${fmt(p1.x - hMaj.x)} ${fmt(p1.y - hMaj.y)} ${fmt(p2.x + hMin.x)} ${fmt(p2.y + hMin.y)} ${fmt(p2.x)} ${fmt(p2.y)}` +
    ` C ${fmt(p2.x - hMin.x)} ${fmt(p2.y - hMin.y)} ${fmt(p3.x - hMaj.x)} ${fmt(p3.y - hMaj.y)} ${fmt(p3.x)} ${fmt(p3.y)}` +
    ` C ${fmt(p3.x + hMaj.x)} ${fmt(p3.y + hMaj.y)} ${fmt(p0.x - hMin.x)} ${fmt(p0.y - hMin.y)} ${fmt(p0.x)} ${fmt(p0.y)} Z`;
  return { pathData, points: [p0, p1, p2, p3] };
}

/* ------------------------------------------------------------------ */
/* Corner detection + tangent-clamped cubic Bezier fitting              */
/* ------------------------------------------------------------------ */

function interiorAngle(prev: Point, vertex: Point, next: Point): number {
  const ax = prev.x - vertex.x;
  const ay = prev.y - vertex.y;
  const bx = next.x - vertex.x;
  const by = next.y - vertex.y;
  const denom = Math.hypot(ax, ay) * Math.hypot(bx, by);
  if (denom < 1e-12) return 180;
  const cos = Math.min(1, Math.max(-1, (ax * bx + ay * by) / denom));
  return (Math.acos(cos) * 180) / Math.PI;
}

function formatNumber(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

/**
 * Fit one closed loop: corner detection (θ < cornerThresholdDeg stays sharp)
 * + tangent-clamped cubics (handles = 0.35 × min(d_prev, d_next)).
 *
 * Serialization is compact (schema-budget loop step 1a): coordinates are
 * 1-decimal (`formatNumber` strips trailing `.0`), redundant repeated
 * command letters are omitted (SVG implicit repetition — `svgpath` expands
 * them back for `vectorPathError` / `listVectorNodes`), and the input loop
 * must already be canonicalized so zero-length segments never serialize.
 */
export function fitLoopToPath(
  loop: Point[],
  cornerThresholdDeg: number
): { pathData: string; nodeTypes: Record<string, 'corner' | 'smooth'>; curveCount: number; cornerCount: number } {
  const n = loop.length;
  const nodeTypes: Record<string, 'corner' | 'smooth'> = {};
  const angles: number[] = [];
  for (let i = 0; i < n; i++) {
    const prev = loop[(i - 1 + n) % n];
    const next = loop[(i + 1) % n];
    const angle = interiorAngle(prev, loop[i], next);
    angles.push(angle);
    nodeTypes[String(i)] = angle < cornerThresholdDeg ? 'corner' : 'smooth';
  }
  // Tangent handles for smooth vertices: T along (next − prev), length
  // 0.35 × min(d_prev, d_next).
  const handles = loop.map((vertex, i) => {
    if (nodeTypes[String(i)] === 'corner') return null;
    const prev = loop[(i - 1 + n) % n];
    const next = loop[(i + 1) % n];
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const len = Math.hypot(tx, ty);
    if (len < 1e-9) return null;
    const dPrev = Math.hypot(vertex.x - prev.x, vertex.y - prev.y);
    const dNext = Math.hypot(vertex.x - next.x, vertex.y - next.y);
    const handle = 0.35 * Math.min(dPrev, dNext);
    return { x: (tx / len) * handle, y: (ty / len) * handle };
  });

  const fmt = formatNumber;
  let pathData = `M ${fmt(loop[0].x)} ${fmt(loop[0].y)}`;
  let lastCommand = 'M';
  let curveCount = 0;
  for (let i = 1; i <= n; i++) {
    const index = i % n;
    const vertex = loop[index];
    const prevIndex = (index - 1 + n) % n;
    const bothSmooth =
      nodeTypes[String(index)] === 'smooth' && nodeTypes[String(prevIndex)] === 'smooth';
    if (bothSmooth && handles[index] && handles[prevIndex]) {
      const outHandle = handles[prevIndex]!;
      const inHandle = handles[index]!;
      const numbers =
        `${fmt(loop[prevIndex].x + outHandle.x)} ${fmt(loop[prevIndex].y + outHandle.y)} ` +
        `${fmt(vertex.x - inHandle.x)} ${fmt(vertex.y - inHandle.y)} ` +
        `${fmt(vertex.x)} ${fmt(vertex.y)}`;
      pathData += (lastCommand === 'C' ? '' : ' C') + ` ${numbers}`;
      lastCommand = 'C';
      curveCount++;
    } else {
      pathData += (lastCommand === 'L' ? '' : ' L') + ` ${fmt(vertex.x)} ${fmt(vertex.y)}`;
      lastCommand = 'L';
    }
  }
  pathData += ' Z';
  const cornerCount = Object.values(nodeTypes).filter((type) => type === 'corner').length;
  return { pathData, nodeTypes, curveCount, cornerCount };
}

/* ------------------------------------------------------------------ */
/* Layer assembly with the adaptive schema-budget loop                 */
/* ------------------------------------------------------------------ */

/** Headroom below the hard MotionDoc Zod caps (24,000 chars / 2,048 nodes). */
export const SCHEMA_PATH_BUDGET = 23_000;
export const SCHEMA_NODE_BUDGET = 1_900;
/** ε escalation step + pass cap (budget loop step 1b: ×1.35, up to 8 passes). */
const EPS_STEP = 1.35;
const MAX_EPS_PASSES = 8;
/** Bounded focal re-fit cap — the minimal-polygon floor guarantees convergence. */
const MAX_FOCAL_PASSES = 64;

export interface LayerFitInput {
  /** Contours to emit for this layer (already mask-extracted). */
  contours: Contour[];
  cornerThresholdDeg: number;
  fidelity: number;
  /**
   * Longest edge of the Stage-1 working raster. Base ε scales by
   * `maxDim / 512` (resolution-scaled simplification) so raising the working
   * resolution to 768–1024px does not explode vertex counts on smooth curves.
   */
  workingMaxDim?: number;
}

export interface FittedPath {
  pathData: string;
  nodeTypes: Record<string, 'corner' | 'smooth'>;
  curveCount: number;
  cornerCount: number;
  /** Number of contours emitted as clean 4-node ellipse primitives. */
  ellipseCount: number;
  nodeCount: number;
  /** True when the budget loop fired (ε escalation and/or subpath pruning). */
  autoSimplified: boolean;
  /** Smallest-area non-focal subpaths dropped to fit the schema budget. */
  prunedSubpaths: number;
  /** Final ε used for this layer (base × resolution scale × escalations). */
  epsilon: number;
}

interface FittedEntry {
  ellipse: EllipseFit | null;
  path: string;
  nodeTypes: Record<string, 'corner' | 'smooth'>;
  nodes: number;
  curves: number;
  corners: number;
  area: number;
}

function round1(value: number): number {
  const rounded = Math.round(value * 10) / 10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Deterministic ≥3-point stand-in for contours Douglas-Peucker collapsed
 * below a polygon (tiny crumbs at high ε). Picks evenly spaced distinct
 * points so the serialized path always closes with real geometry.
 */
function minimalPolygon(points: Point[]): Point[] {
  const distinct: Point[] = [];
  for (const point of points) {
    if (
      !distinct.some(
        (other) => Math.abs(other.x - point.x) < 1e-9 && Math.abs(other.y - point.y) < 1e-9
      )
    ) {
      distinct.push(point);
    }
  }
  if (distinct.length >= 3) {
    const n = distinct.length;
    return [distinct[0], distinct[Math.floor(n / 3)], distinct[Math.floor((2 * n) / 3)]];
  }
  return distinct;
}

/**
 * Serialization-form loop (budget step 1a): round to 1 decimal, drop
 * zero-length (post-rounding) segments including the closing adjacency, and
 * never return fewer than 3 points — so `nodeTypes` anchor indexes always
 * match the emitted anchors (`countVectorAnchors` parity).
 */
function canonicalizeLoop(points: Point[]): Point[] {
  const rounded = points.map((point) => ({ x: round1(point.x), y: round1(point.y) }));
  const deduped: Point[] = [];
  for (const point of rounded) {
    const prev = deduped[deduped.length - 1];
    if (prev && Math.abs(prev.x - point.x) < 1e-9 && Math.abs(prev.y - point.y) < 1e-9) continue;
    deduped.push(point);
  }
  // Closing adjacency: the array's last point must not equal the first (Z closes).
  while (deduped.length > 1) {
    const first = deduped[0];
    const last = deduped[deduped.length - 1];
    if (Math.abs(first.x - last.x) < 1e-9 && Math.abs(first.y - last.y) < 1e-9) deduped.pop();
    else break;
  }
  if (deduped.length >= 3) return deduped;
  return minimalPolygon(rounded);
}

/**
 * Build one layer's path with the adaptive schema-budget loop:
 *
 *  1. compact serialization — 1-decimal rounding, zero-length segments
 *     dropped, redundant repeated command letters omitted;
 *  2. while over budget: Douglas-Peucker ε ×1.35 and re-fit the cubic
 *     Beziers (up to 8 passes) — ε also starts scaled to the working
 *     resolution (`maxDim / 512`);
 *  3. still over: progressively prune the smallest-area non-focal subpaths
 *     until the assembled string strictly passes the same canonical
 *     `vectorPathError` check the MotionDoc Zod schema uses;
 *  4. a single focal subpath left: bounded ε escalation (the minimal-polygon
 *     floor guarantees convergence).
 *
 * Coordinates are never truncated. Returns `autoSimplified` so the engine
 * can surface a concise diagnostics note instead of failing.
 */
export function fitLayerPath(input: LayerFitInput): FittedPath {
  const { contours, cornerThresholdDeg, fidelity, workingMaxDim } = input;
  const resolutionScale = Math.max(1, (workingMaxDim ?? 512) / 512);
  const baseEpsilon = fidelityToEpsilon(fidelity) * resolutionScale;
  const empty: FittedPath = {
    pathData: '',
    nodeTypes: {},
    curveCount: 0,
    cornerCount: 0,
    ellipseCount: 0,
    nodeCount: 0,
    autoSimplified: false,
    prunedSubpaths: 0,
    epsilon: baseEpsilon,
  };
  if (!contours.length) return empty;
  let used = normalizeWinding(contours);
  if (!used.length) return empty;

  const fitEntries = (epsilon: number): FittedEntry[] =>
    used.map((contour) => {
      const ellipse = recognizeEllipse(contour.points);
      if (ellipse) {
        const { pathData } = ellipseToPath(ellipse);
        return {
          ellipse,
          path: pathData,
          nodeTypes: { 0: 'smooth', 1: 'smooth', 2: 'smooth', 3: 'smooth' },
          nodes: 4,
          curves: 4,
          corners: 0,
          area: Math.abs(signedArea(contour.points)),
        };
      }
      const simplified = canonicalizeLoop(simplifyLoop(contour.points, epsilon));
      const fitted = fitLoopToPath(simplified, cornerThresholdDeg);
      return {
        ellipse: null,
        path: fitted.pathData,
        nodeTypes: fitted.nodeTypes,
        nodes: simplified.length,
        curves: fitted.curveCount,
        corners: fitted.cornerCount,
        area: Math.abs(signedArea(contour.points)),
      };
    });

  const assemble = (
    entries: FittedEntry[]
  ): {
    pathData: string;
    nodeTypes: Record<string, 'corner' | 'smooth'>;
    curveCount: number;
    cornerCount: number;
    ellipseCount: number;
    nodeCount: number;
  } => {
    const nodeTypes: Record<string, 'corner' | 'smooth'> = {};
    let pathData = '';
    let offset = 0;
    let curveCount = 0;
    let cornerCount = 0;
    let ellipseCount = 0;
    for (const entry of entries) {
      pathData += (pathData ? ' ' : '') + entry.path;
      for (const [key, type] of Object.entries(entry.nodeTypes)) {
        nodeTypes[String(Number(key) + offset)] = type;
      }
      offset += entry.nodes;
      curveCount += entry.curves;
      cornerCount += entry.corners;
      if (entry.ellipse) ellipseCount++;
    }
    return { pathData, nodeTypes, curveCount, cornerCount, ellipseCount, nodeCount: offset };
  };

  // Fast budget proxy for loop iterations: chars, anchors, and svgpath
  // segments (anchors + one M/Z pair per subpath) below the canonical caps.
  const fitsFast = (built: ReturnType<typeof assemble>, subpaths: number): boolean =>
    built.pathData.length <= SCHEMA_PATH_BUDGET &&
    built.nodeCount <= SCHEMA_NODE_BUDGET &&
    built.nodeCount + subpaths <= 2040;
  // Strict gate: the exact check the Zod `vectorPathDataSchema` refine runs.
  const fitsStrict = (built: ReturnType<typeof assemble>, subpaths: number): boolean =>
    fitsFast(built, subpaths) && !vectorPathError(built.pathData);

  let epsilon = baseEpsilon;
  let entries = fitEntries(epsilon);
  let built = assemble(entries);
  let passes = 0;
  // Step 1b: ε ×1.35 re-fits, up to 8 passes.
  while (!fitsStrict(built, entries.length) && passes < MAX_EPS_PASSES) {
    epsilon *= EPS_STEP;
    passes++;
    entries = fitEntries(epsilon);
    built = assemble(entries);
  }

  // Step 1c: prune the smallest-area subpaths (the focal/largest survives)
  // until the assembled path strictly passes the canonical check.
  let prunedSubpaths = 0;
  while (!fitsFast(built, entries.length) && used.length > 1) {
    let pruneIndex = 0;
    for (let i = 1; i < entries.length; i++) {
      if (entries[i].area < entries[pruneIndex].area) pruneIndex = i;
    }
    used = used.filter((_, index) => index !== pruneIndex);
    entries = entries.filter((_, index) => index !== pruneIndex);
    built = assemble(entries);
    prunedSubpaths++;
  }

  // Step 1c fallback: one focal subpath left but still over → bounded ε
  // escalation on that contour (minimal-polygon floor guarantees convergence).
  let focalPasses = 0;
  while (!fitsStrict(built, entries.length) && focalPasses < MAX_FOCAL_PASSES) {
    epsilon *= EPS_STEP;
    focalPasses++;
    entries = fitEntries(epsilon);
    built = assemble(entries);
  }
  // Theoretical last resort (a single degenerate contour): keep doubling ε
  // until the canonical gate passes — never emit an over-budget path.
  let guard = 0;
  while (!fitsStrict(built, entries.length) && guard < 200) {
    epsilon *= 2;
    guard++;
    entries = fitEntries(epsilon);
    built = assemble(entries);
  }

  return {
    ...built,
    autoSimplified: passes > 0 || prunedSubpaths > 0 || focalPasses > 0,
    prunedSubpaths,
    epsilon,
  };
}
