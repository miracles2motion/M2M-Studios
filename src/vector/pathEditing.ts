import paper from 'paper';
import svgpath from 'svgpath';
import { assertVectorPath } from './pathValidation';

const scope = new paper.PaperScope();
new scope.Project(new scope.Size(1, 1));
scope.project.view?.remove();
scope.settings.insertItems = false;

export interface VectorViewBox {
  minX: number;
  minY: number;
  width: number;
  height: number;
}
export interface VectorPoint {
  x: number;
  y: number;
}
export type VectorNodeType = 'corner' | 'smooth' | 'symmetric';
export interface EditablePathNode extends VectorPoint {
  index: number;
  subpath: number;
  command: string;
  closed: boolean;
  inHandle?: VectorPoint;
  outHandle?: VectorPoint;
}

export function parseVectorViewBox(value?: string): VectorViewBox {
  const n = (value ?? '0 0 100 100')
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  return n.length === 4 && n.every(Number.isFinite) && n[2] > 0 && n[3] > 0
    ? { minX: n[0], minY: n[1], width: n[2], height: n[3] }
    : { minX: 0, minY: 0, width: 100, height: 100 };
}

export function createVectorGeometry(data: string): paper.CompoundPath {
  assertVectorPath(data);
  const geometry = new scope.CompoundPath({ pathData: data, insert: false });
  geometry.fillRule = 'evenodd';
  return geometry;
}

export function serializeVectorGeometry(item: paper.PathItem): string {
  const result = svgpath(item.pathData).abs().round(4).toString();
  assertVectorPath(result);
  return result;
}

function paths(item: paper.CompoundPath): paper.Path[] {
  return item.children as paper.Path[];
}

function segmentAt(item: paper.CompoundPath, index: number): paper.Segment | undefined {
  let remaining = index;
  for (const path of paths(item)) {
    if (remaining < path.segments.length) return path.segments[remaining];
    remaining -= path.segments.length;
  }
  return undefined;
}

export function transformVectorPath(data: string, matrix: number[]): string {
  assertVectorPath(data);
  return svgpath(data)
    .matrix(matrix as [number, number, number, number, number, number])
    .abs()
    .round(4)
    .toString();
}

export function flipVectorPath(
  data: string,
  viewBox: string | undefined,
  axis: 'horizontal' | 'vertical'
): string {
  const b = parseVectorViewBox(viewBox);
  return transformVectorPath(
    data,
    axis === 'horizontal'
      ? [-1, 0, 0, 1, b.minX * 2 + b.width, 0]
      : [1, 0, 0, -1, 0, b.minY * 2 + b.height]
  );
}

export function rotateVectorPath(
  data: string,
  viewBox: string | undefined,
  degrees: number
): string {
  const b = parseVectorViewBox(viewBox);
  assertVectorPath(data);
  return svgpath(data)
    .rotate(degrees, b.minX + b.width / 2, b.minY + b.height / 2)
    .round(4)
    .toString();
}

export function normalizeVectorPath(
  data: string,
  viewBox: string | undefined
): { pathData: string; viewBox: string } {
  const b = parseVectorViewBox(viewBox);
  const scale = 100 / Math.max(b.width, b.height);
  return {
    pathData: transformVectorPath(data, [scale, 0, 0, scale, -b.minX * scale, -b.minY * scale]),
    viewBox: `0 0 ${b.width * scale} ${b.height * scale}`,
  };
}

export function listVectorNodes(data: string): EditablePathNode[] {
  if (!data.trim()) return [];
  try {
    let index = 0;
    return paths(createVectorGeometry(data)).flatMap((path, subpath) =>
      path.segments.map((segment, i) => ({
        index: index++,
        subpath,
        command:
          i === 0
            ? 'M'
            : !segment.handleIn.isZero() || !segment.previous?.handleOut.isZero()
              ? 'C'
              : 'L',
        x: segment.point.x,
        y: segment.point.y,
        closed: path.closed,
        inHandle: segment.handleIn.isZero()
          ? undefined
          : { x: segment.point.x + segment.handleIn.x, y: segment.point.y + segment.handleIn.y },
        outHandle: segment.handleOut.isZero()
          ? undefined
          : { x: segment.point.x + segment.handleOut.x, y: segment.point.y + segment.handleOut.y },
      }))
    );
  } catch {
    return [];
  }
}

export function countVectorAnchors(data: string): number {
  return listVectorNodes(data).length;
}

export function moveVectorNode(data: string, index: number, x: number, y: number): string {
  const item = createVectorGeometry(data);
  const segment = segmentAt(item, index);
  if (segment) segment.point = new scope.Point(x, y);
  return serializeVectorGeometry(item);
}

export function moveVectorHandle(
  data: string,
  index: number,
  handle: 'in' | 'out',
  x: number,
  y: number,
  constraint: VectorNodeType = 'corner'
): string {
  const item = createVectorGeometry(data);
  const segment = segmentAt(item, index);
  if (!segment) return data;
  const vector = new scope.Point(x, y).subtract(segment.point);
  const other = handle === 'in' ? segment.handleOut : segment.handleIn;
  const opposite =
    constraint === 'symmetric'
      ? vector.negate()
      : constraint === 'smooth'
        ? vector.normalize(other.length || vector.length).negate()
        : other;
  if (handle === 'in') {
    segment.handleIn = vector;
    segment.handleOut = opposite;
  } else {
    segment.handleOut = vector;
    segment.handleIn = opposite;
  }
  return serializeVectorGeometry(item);
}

export function setSymmetricVectorHandle(
  data: string,
  index: number,
  handle: 'in' | 'out',
  x: number,
  y: number
): string {
  return moveVectorHandle(data, index, handle, x, y, 'symmetric');
}

export function convertVectorNodeType(data: string, index: number, type: VectorNodeType): string {
  const item = createVectorGeometry(data);
  const segment = segmentAt(item, index);
  if (!segment) return data;
  if (type === 'corner') {
    segment.handleIn = new scope.Point(0, 0);
    segment.handleOut = new scope.Point(0, 0);
  } else {
    const previous = segment.previous?.point ?? segment.point;
    const next = segment.next?.point ?? segment.point;
    const tangent = next.subtract(previous).normalize();
    const incoming =
      segment.handleIn.length ||
      segment.point.getDistance(previous) / 3 ||
      segment.point.getDistance(next) / 3;
    const outgoing =
      type === 'symmetric'
        ? incoming
        : segment.handleOut.length || segment.point.getDistance(next) / 3 || incoming;
    segment.handleIn = tangent.multiply(-incoming);
    segment.handleOut = tangent.multiply(outgoing);
  }
  return serializeVectorGeometry(item);
}

export function deleteVectorNode(data: string, index: number): string {
  const item = createVectorGeometry(data);
  const segment = segmentAt(item, index);
  if (segment && segment.path.segments.length > 1) segment.remove();
  else if (segment && item.children.length > 1) segment.path.remove();
  return serializeVectorGeometry(item);
}

export function closeVectorPath(data: string): string {
  const item = createVectorGeometry(data);
  const path = paths(item).at(-1);
  if (path && path.segments.length > 1) path.closed = true;
  return serializeVectorGeometry(item);
}

export function openVectorPath(data: string): string {
  const item = createVectorGeometry(data);
  const path = paths(item).at(-1);
  if (path) path.closed = false;
  return serializeVectorGeometry(item);
}

export function reverseVectorPath(data: string): string {
  const item = createVectorGeometry(data);
  paths(item).forEach((path) => path.reverse());
  return serializeVectorGeometry(item);
}

export function simplifyVectorPath(data: string, tolerance = 0.8): string {
  const item = createVectorGeometry(data);
  for (const path of paths(item)) {
    if (
      path.segments.length > 2 &&
      path.segments.every((segment) => segment.handleIn.isZero() && segment.handleOut.isZero())
    ) {
      const reduce = (points: paper.Point[]): paper.Point[] => {
        if (points.length <= 2) return points;
        const a = points[0];
        const b = points.at(-1)!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        let maximum = 0;
        let selected = 0;
        for (let i = 1; i < points.length - 1; i++) {
          const t =
            dx || dy
              ? Math.max(
                  0,
                  Math.min(
                    1,
                    ((points[i].x - a.x) * dx + (points[i].y - a.y) * dy) / (dx * dx + dy * dy)
                  )
                )
              : 0;
          const distance = Math.hypot(points[i].x - a.x - t * dx, points[i].y - a.y - t * dy);
          if (distance > maximum) {
            maximum = distance;
            selected = i;
          }
        }
        return maximum <= tolerance
          ? [a, b]
          : [
              ...reduce(points.slice(0, selected + 1)).slice(0, -1),
              ...reduce(points.slice(selected)),
            ];
      };
      const points = reduce(path.segments.map((segment) => segment.point.clone()));
      path.removeSegments();
      path.addSegments(points.map((point) => new scope.Segment(point)));
    } else if (path.segments.length > 2) path.simplify(Math.max(0.01, Math.min(20, tolerance)));
  }
  return serializeVectorGeometry(item);
}

export function pencilPointsToPath(points: VectorPoint[], tolerance = 0.8): string {
  if (points.length < 2) return '';
  return simplifyVectorPath(
    points.map((p, i) => `${i ? 'L' : 'M'} ${p.x} ${p.y}`).join(' '),
    tolerance
  );
}

export function compoundVectorPaths(data: string[]): string {
  data.forEach(assertVectorPath);
  const item = createVectorGeometry(data.join(' '));
  item.reorient(false);
  return serializeVectorGeometry(item);
}

export function splitVectorPathAtNode(data: string, index: number): [string, string] | null {
  const item = createVectorGeometry(data);
  const segment = segmentAt(item, index);
  if (!segment || !segment.location || (segment.index === 0 && !segment.path.closed)) return null;
  const path = segment.path;
  const wasClosed = path.closed;
  const second = path.splitAt(segment.location);
  if (wasClosed && second) return [serializeVectorGeometry(second), ''];
  if (!second || !path.segments.length || !second.segments.length) return null;
  return [serializeVectorGeometry(path), serializeVectorGeometry(second)];
}

export function joinVectorPaths(first: string, second: string, close = false): string {
  const a = createVectorGeometry(first);
  const b = createVectorGeometry(second);
  if (paths(a).length !== 1 || paths(b).length !== 1)
    throw new Error('Join two single, open paths. Release compound paths first.');
  const left = paths(a)[0];
  const right = paths(b)[0];
  if (left.closed || right.closed)
    throw new Error('Open both paths before joining their endpoints.');
  left.join(right, 0.001);
  left.closed = close;
  return serializeVectorGeometry(left);
}

export function addLineNodeAfter(data: string, index: number, x: number, y: number): string {
  const item = createVectorGeometry(data);
  const segment = segmentAt(item, index);
  if (segment) segment.path.insert(segment.index + 1, new scope.Segment(new scope.Point(x, y)));
  return serializeVectorGeometry(item);
}

export function insertVectorNode(data: string, index: number, time = 0.5): string {
  const item = createVectorGeometry(data);
  segmentAt(item, index)?.curve?.divideAtTime(Math.max(0.001, Math.min(0.999, time)));
  return serializeVectorGeometry(item);
}

export function alignVectorNodes(
  data: string,
  indexes: number[],
  mode: 'x' | 'y' | 'distributeX' | 'distributeY'
): string {
  const item = createVectorGeometry(data);
  const selected = indexes
    .map((index) => segmentAt(item, index))
    .filter((s): s is paper.Segment => Boolean(s));
  const axis = mode === 'x' || mode === 'distributeX' ? 'x' : 'y';
  const ordered = [...selected].sort((a, b) => a.point[axis] - b.point[axis]);
  const mean = ordered.reduce((sum, s) => sum + s.point[axis], 0) / Math.max(1, ordered.length);
  ordered.forEach((s, i) => {
    s.point[axis] =
      mode.startsWith('distribute') && ordered.length > 2
        ? ordered[0].point[axis] +
          ((ordered.at(-1)!.point[axis] - ordered[0].point[axis]) * i) / (ordered.length - 1)
        : mean;
  });
  return serializeVectorGeometry(item);
}

export function roundVectorCorners(data: string, radius: number, indexes?: number[]): string {
  const item = createVectorGeometry(data);
  let offset = 0;
  for (const path of paths(item)) {
    const original = [...path.segments];
    original.forEach((segment, i) => {
      if (
        (indexes && !indexes.includes(offset + i)) ||
        !segment.previous ||
        !segment.next ||
        radius <= 0
      )
        return;
      const a = segment.previous.point.subtract(segment.point);
      const b = segment.next.point.subtract(segment.point);
      const distance = Math.min(radius, a.length * 0.45, b.length * 0.45);
      if (distance < 0.001) return;
      const before = segment.point.add(a.normalize(distance));
      const after = segment.point.add(b.normalize(distance));
      const corner = segment.point.clone();
      path.insert(
        segment.index,
        new scope.Segment(before, new scope.Point(0, 0), corner.subtract(before).multiply(2 / 3))
      );
      segment.point = after;
      segment.handleIn = corner.subtract(after).multiply(2 / 3);
      segment.handleOut = new scope.Point(0, 0);
    });
    offset += original.length;
  }
  return serializeVectorGeometry(item);
}

export interface PrimitiveParameters {
  outerRadius?: number;
  arcStart?: number;
  arcEnd?: number;
  turns?: number;
  amplitude?: number;
  waves?: number;
}

function mulberry32(seed: number): () => number {
  let state = (seed | 0) + 0x6d2b79f5;
  return () => {
    state = Math.imul(state ^ (state >>> 15), state | 1);
    state ^= state + Math.imul(state ^ (state >>> 7), state | 61);
    return ((state ^ (state >>> 14)) >>> 0) / 4294967296;
  };
}

/** Convert sampled 2D points into C1-continuous Catmull-Rom cubic Bezier SVG path commands. */
export function pointsToCubicSvgPath(pts: VectorPoint[], closed: boolean): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  const n = pts.length;
  const pointAt = (idx: number): VectorPoint => {
    if (closed) return pts[((idx % n) + n) % n];
    if (idx < 0) return { x: 2 * pts[0].x - pts[1].x, y: 2 * pts[0].y - pts[1].y };
    if (idx >= n) return { x: 2 * pts[n - 1].x - pts[n - 2].x, y: 2 * pts[n - 1].y - pts[n - 2].y };
    return pts[idx];
  };
  const segCount = closed ? n : n - 1;
  const cmds: string[] = [`M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`];
  for (let i = 0; i < segCount; i++) {
    const p0 = pointAt(i - 1);
    const p1 = pointAt(i);
    const p2 = pointAt(i + 1);
    const p3 = pointAt(i + 2);
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    cmds.push(
      `C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)} ${cp2x.toFixed(2)} ${cp2y.toFixed(2)} ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`
    );
  }
  if (closed) cmds.push('Z');
  return cmds.join(' ');
}

/** Deterministically perturb vector contours along surface normals for hand-drawn organic feel. */
export function roughenVectorPath(
  data: string,
  roughness: number,
  seed = 1,
  viewBoxWidth = 100
): string {
  const amount = Math.max(0, Math.min(1, roughness));
  if (amount <= 0.001 || !data.trim()) return data;
  try {
    const geom = createVectorGeometry(data);
    const rand = mulberry32(Math.round(seed) || 1);
    const maxOffset = amount * viewBoxWidth * 0.022;
    const outContours: string[] = [];

    for (const path of paths(geom)) {
      const totalLen = path.length;
      if (!Number.isFinite(totalLen) || totalLen < 0.5) continue;
      const stepCount = Math.max(12, Math.min(96, Math.round(totalLen / Math.max(1.5, viewBoxWidth * 0.04))));
      const pts: VectorPoint[] = [];
      for (let i = 0; i <= (path.closed ? stepCount - 1 : stepCount); i++) {
        const u = i / stepCount;
        const dist = Math.min(totalLen, u * totalLen);
        const pt = path.getPointAt(dist);
        const norm = path.getNormalAt(dist);
        if (!pt) continue;
        const edgeFade = path.closed ? 1 : Math.sin(u * Math.PI);
        const jitter = (rand() * 2 - 1) * maxOffset * edgeFade;
        pts.push({
          x: pt.x + (norm?.x ?? 0) * jitter,
          y: pt.y + (norm?.y ?? 1) * jitter,
        });
      }
      if (pts.length >= 2) outContours.push(pointsToCubicSvgPath(pts, path.closed));
    }

    if (outContours.length === 0) return data;
    const combined = outContours.join(' ');
    assertVectorPath(combined);
    return combined;
  } catch {
    return data;
  }
}

export function vectorPrimitiveToPath(
  primitive: string,
  points = 5,
  innerRadius = 0.48,
  cornerRadius = 12,
  options: PrimitiveParameters = {}
): string {
  const n = Math.max(3, Math.min(64, Math.round(points)));
  const r = Math.max(1, Math.min(49, options.outerRadius ?? 43));
  if (primitive === 'path') return '';
  if (primitive === 'line') return 'M 8 50 L 92 50';
  if (primitive === 'rectangle') return 'M 10 15 L 90 15 L 90 85 L 10 85 Z';
  if (primitive === 'roundedRectangle' || primitive === 'capsule') {
    const r = primitive === 'capsule' ? 35 : Math.max(0, Math.min(35, cornerRadius));
    return `M ${10 + r} 15 H ${90 - r} Q 90 15 90 ${15 + r} V ${85 - r} Q 90 85 ${90 - r} 85 H ${10 + r} Q 10 85 10 ${85 - r} V ${15 + r} Q 10 15 ${10 + r} 15 Z`;
  }
  if (primitive === 'circle' || primitive === 'ellipse') {
    const ry = primitive === 'circle' ? r : r * 0.75;
    return `M ${50 - r} 50 A ${r} ${ry} 0 1 0 ${50 + r} 50 A ${r} ${ry} 0 1 0 ${50 - r} 50 Z`;
  }
  if (primitive === 'arc' || primitive === 'pie') {
    const start = ((options.arcStart ?? 0) * Math.PI) / 180;
    const sweep = Math.max(
      -359.999,
      Math.min(359.999, (options.arcEnd ?? 270) - (options.arcStart ?? 0))
    );
    const end = start + (sweep * Math.PI) / 180;
    return `${primitive === 'pie' ? 'M 50 50 L' : 'M'} ${50 + Math.cos(start) * r} ${50 + Math.sin(start) * r} A ${r} ${r} 0 ${Math.abs(sweep) > 180 ? 1 : 0} ${sweep >= 0 ? 1 : 0} ${50 + Math.cos(end) * r} ${50 + Math.sin(end) * r}${primitive === 'pie' ? ' Z' : ''}`;
  }
  if (primitive === 'ring') {
    const inner = r * Math.max(0.02, Math.min(0.98, innerRadius));
    return `M ${50 - r} 50 A ${r} ${r} 0 1 0 ${50 + r} 50 A ${r} ${r} 0 1 0 ${50 - r} 50 Z M ${50 - inner} 50 A ${inner} ${inner} 0 1 1 ${50 + inner} 50 A ${inner} ${inner} 0 1 1 ${50 - inner} 50 Z`;
  }
  const fixed: Record<string, string> = {
    triangle: 'M 50 8 L 94 88 L 6 88 Z',
    diamond: 'M 50 6 L 94 50 L 50 94 L 6 50 Z',
    trapezoid: 'M 26 15 L 74 15 L 94 85 L 6 85 Z',
    parallelogram: 'M 28 15 L 94 15 L 72 85 L 6 85 Z',
    chevron: 'M 8 12 L 55 12 L 94 50 L 55 88 L 8 88 L 46 50 Z',
    cross: 'M 36 8 H 64 V 36 H 92 V 64 H 64 V 92 H 36 V 64 H 8 V 36 H 36 Z',
    arrow: 'M 5 36 H 60 V 12 L 96 50 L 60 88 V 64 H 5 Z',
    heart:
      'M 50 88 C 42 78 10 60 10 34 C 10 10 40 8 50 28 C 60 8 90 10 90 34 C 90 60 58 78 50 88 Z',
    cloud: 'M 22 76 C -2 76 0 40 24 42 C 18 12 64 4 70 34 C 98 18 110 76 78 76 Z',
    speechBubble:
      'M 12 14 H 88 Q 96 14 96 22 V 68 Q 96 76 88 76 H 42 L 22 92 L 28 76 H 12 Q 4 76 4 68 V 22 Q 4 14 12 14 Z',
    blob: 'M 50 8 C 69 5 91 20 90 41 C 96 62 78 88 57 88 C 37 96 10 79 12 57 C 3 36 20 12 40 14 C 43 10 46 9 50 8 Z',
  };
  if (fixed[primitive]) return fixed[primitive];
  if (primitive === 'wave' || primitive === 'spiral' || primitive === 'superellipse') {
    const count =
      primitive === 'wave'
        ? Math.max(18, Math.round((options.waves ?? 2) * 12))
        : primitive === 'spiral'
        ? Math.max(24, Math.round((options.turns ?? 3) * 14))
        : 24;
    const closed = primitive === 'superellipse';
    const sampleCount = closed ? count : count + 1;
    const pts: VectorPoint[] = Array.from({ length: sampleCount }, (_, i) => {
      const t = i / count;
      const angle = t * Math.PI * 2 * (primitive === 'spiral' ? (options.turns ?? 3) : 1);
      if (primitive === 'wave') {
        return {
          x: 5 + t * 90,
          y: 50 + Math.sin(t * Math.PI * 2 * (options.waves ?? 2)) * (options.amplitude ?? 25),
        };
      }
      if (primitive === 'spiral') {
        return {
          x: 50 + Math.cos(angle) * r * t,
          y: 50 + Math.sin(angle) * r * t,
        };
      }
      return {
        x: 50 + r * Math.sign(Math.cos(angle)) * Math.pow(Math.abs(Math.cos(angle)), 0.5),
        y: 50 + r * Math.sign(Math.sin(angle)) * Math.pow(Math.abs(Math.sin(angle)), 0.5),
      };
    });
    return pointsToCubicSvgPath(pts, closed);
  }
  const count = primitive === 'star' ? n * 2 : n;
  const data = `M ${Array.from({ length: count }, (_, i) => {
    const angle = -Math.PI / 2 + (Math.PI * 2 * i) / count;
    const radius =
      primitive === 'star' && i % 2 ? r * Math.max(0.02, Math.min(0.98, innerRadius)) : r;
    return `${50 + Math.cos(angle) * radius} ${50 + Math.sin(angle) * radius}`;
  }).join(' L ')} Z`;
  return cornerRadius > 0 && (primitive === 'polygon' || primitive === 'star')
    ? roundVectorCorners(data, cornerRadius)
    : data;
}
