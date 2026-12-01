import svgpath from 'svgpath';

export interface VectorViewBox {
  minX: number;
  minY: number;
  width: number;
  height: number;
}

export function parseVectorViewBox(value?: string): VectorViewBox {
  const nums = (value ?? '0 0 100 100').trim().split(/[\s,]+/).map(Number);
  if (nums.length === 4 && nums.every(Number.isFinite) && nums[2] > 0 && nums[3] > 0) {
    return { minX: nums[0], minY: nums[1], width: nums[2], height: nums[3] };
  }
  return { minX: 0, minY: 0, width: 100, height: 100 };
}

function finish(path: ReturnType<typeof svgpath>): string {
  return path.round(3).toString();
}

export function flipVectorPath(pathData: string, viewBox: string | undefined, axis: 'horizontal' | 'vertical'): string {
  if (!pathData.trim()) return pathData;
  const box = parseVectorViewBox(viewBox);
  const cx = box.minX + box.width / 2;
  const cy = box.minY + box.height / 2;
  const path = svgpath(pathData).translate(-cx, -cy).scale(axis === 'horizontal' ? -1 : 1, axis === 'vertical' ? -1 : 1).translate(cx, cy);
  return finish(path);
}

export function rotateVectorPath(pathData: string, viewBox: string | undefined, degrees: number): string {
  if (!pathData.trim()) return pathData;
  const box = parseVectorViewBox(viewBox);
  return finish(svgpath(pathData).rotate(degrees, box.minX + box.width / 2, box.minY + box.height / 2));
}

export function normalizeVectorPath(pathData: string, viewBox: string | undefined): { pathData: string; viewBox: string } {
  if (!pathData.trim()) return { pathData, viewBox: '0 0 100 100' };
  const box = parseVectorViewBox(viewBox);
  const sx = 100 / box.width;
  const sy = 100 / box.height;
  return {
    pathData: finish(svgpath(pathData).translate(-box.minX, -box.minY).scale(sx, sy)),
    viewBox: '0 0 100 100',
  };
}

export function countVectorAnchors(pathData: string): number {
  return (pathData.match(/[MLHVCSQTAZ]/gi) ?? []).filter((command) => command.toUpperCase() !== 'Z').length;
}

export function vectorPrimitiveToPath(primitive: string, points = 5, innerRadius = 0.48): string {
  const n = Math.max(3, Math.min(64, Math.round(points)));
  if (primitive === 'line') return 'M 8 50 L 92 50';
  if (primitive === 'rectangle') return 'M 10 15 H 90 V 85 H 10 Z';
  if (primitive === 'roundedRectangle') return 'M 22 14 H 78 Q 90 14 90 26 V 74 Q 90 86 78 86 H 22 Q 10 86 10 74 V 26 Q 10 14 22 14 Z';
  if (primitive === 'circle') return 'M 50 8 A 42 42 0 1 1 49.99 8 Z';
  if (primitive === 'ellipse') return 'M 50 18 A 42 32 0 1 1 49.99 18 Z';
  if (primitive === 'triangle') return 'M 50 8 L 94 88 L 6 88 Z';
  if (primitive === 'heart') return 'M 50 88 C 42 78 10 60 10 34 C 10 10 40 8 50 28 C 60 8 90 10 90 34 C 90 60 58 78 50 88 Z';
  if (primitive === 'speechBubble') return 'M 12 14 H 88 Q 96 14 96 22 V 68 Q 96 76 88 76 H 42 L 22 92 L 28 76 H 12 Q 4 76 4 68 V 22 Q 4 14 12 14 Z';
  if (primitive === 'wave') return 'M 4 52 C 18 12 32 92 48 52 S 78 12 96 52';
  if (primitive === 'blob') return 'M 50 8 C 69 5 91 20 90 41 C 96 62 78 88 57 88 C 37 96 10 79 12 57 C 3 36 20 12 40 14 C 43 10 46 9 50 8 Z';
  if (primitive === 'ring') return 'M 50 5 A 45 45 0 1 1 49.99 5 M 50 25 A 25 25 0 1 0 50.01 25 Z';
  if (primitive === 'spiral') {
    const coords: string[] = [];
    for (let i = 0; i <= 90; i++) { const angle = i * 0.28; const radius = 1 + i * 0.48; coords.push(`${(50 + Math.cos(angle) * radius).toFixed(3)},${(50 + Math.sin(angle) * radius).toFixed(3)}`); }
    return `M ${coords.join(' L ')}`;
  }
  const outer = 43; const inner = outer * Math.max(0.05, Math.min(0.95, innerRadius));
  const count = primitive === 'star' ? n * 2 : n;
  const coords: string[] = [];
  for (let i = 0; i < count; i++) { const angle = -Math.PI / 2 + Math.PI * 2 * i / count; const radius = primitive === 'star' && i % 2 ? inner : outer; coords.push(`${(50 + Math.cos(angle) * radius).toFixed(3)},${(50 + Math.sin(angle) * radius).toFixed(3)}`); }
  return `M ${coords.join(' L ')} Z`;
}

export interface EditablePathNode {
  index: number;
  command: string;
  x: number;
  y: number;
  inHandle?: { x: number; y: number };
  outHandle?: { x: number; y: number };
}

function absolutePath(pathData: string): any {
  return svgpath(pathData).abs().unshort();
}

function endpointIndexes(segment: any[]): [number, number] | null {
  const command = String(segment[0]).toUpperCase();
  if (command === 'M' || command === 'L' || command === 'T') return [1, 2];
  if (command === 'C') return [5, 6];
  if (command === 'S' || command === 'Q') return [3, 4];
  if (command === 'A') return [6, 7];
  return null;
}

export function listVectorNodes(pathData: string): EditablePathNode[] {
  if (!pathData.trim()) return [];
  const path = absolutePath(pathData);
  const nodes: EditablePathNode[] = [];
  path.iterate((segment: any[], index: number) => {
    const end = endpointIndexes(segment);
    if (!end) return;
    const command = String(segment[0]).toUpperCase();
    nodes.push({
      index,
      command,
      x: Number(segment[end[0]]),
      y: Number(segment[end[1]]),
      inHandle: command === 'C' ? { x: Number(segment[3]), y: Number(segment[4]) } : command === 'Q' ? { x: Number(segment[1]), y: Number(segment[2]) } : undefined,
      outHandle: command === 'C' ? { x: Number(segment[1]), y: Number(segment[2]) } : undefined,
    });
  }, true);
  return nodes;
}

export function moveVectorNode(pathData: string, segmentIndex: number, x: number, y: number): string {
  const path = absolutePath(pathData);
  path.iterate((segment: any[], index: number) => {
    if (index !== segmentIndex) return;
    const end = endpointIndexes(segment);
    if (!end) return;
    segment[end[0]] = x;
    segment[end[1]] = y;
  }, true);
  return finish(path);
}

export function moveVectorHandle(pathData: string, segmentIndex: number, handle: 'in' | 'out', x: number, y: number): string {
  const path = absolutePath(pathData);
  path.iterate((segment: any[], index: number) => {
    if (index !== segmentIndex) return;
    const command = String(segment[0]).toUpperCase();
    if (command === 'C') {
      const offset = handle === 'out' ? 1 : 3;
      segment[offset] = x; segment[offset + 1] = y;
    } else if (command === 'Q' && handle === 'in') {
      segment[1] = x; segment[2] = y;
    }
  }, true);
  return finish(path);
}

export function deleteVectorNode(pathData: string, segmentIndex: number): string {
  const path = absolutePath(pathData);
  const segments = path.segments as any[];
  if (!Array.isArray(segments) || segmentIndex <= 0 || segmentIndex >= segments.length) return finish(path);
  segments.splice(segmentIndex, 1);
  return finish(path);
}

export function closeVectorPath(pathData: string): string {
  const trimmed = pathData.trim();
  if (!trimmed || /z\s*$/i.test(trimmed)) return trimmed;
  return `${trimmed} Z`;
}

export function openVectorPath(pathData: string): string {
  return pathData.trim().replace(/\s*z\s*$/i, '').trim();
}

function distanceToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax; const dy = by - ay;
  if (dx === 0 && dy === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function simplifyPoints(points: Array<[number, number]>, tolerance: number): Array<[number, number]> {
  if (points.length <= 2) return points;
  let maximum = 0; let index = 0;
  for (let i = 1; i < points.length - 1; i += 1) {
    const distance = distanceToSegment(points[i][0], points[i][1], points[0][0], points[0][1], points.at(-1)![0], points.at(-1)![1]);
    if (distance > maximum) { maximum = distance; index = i; }
  }
  if (maximum <= tolerance) return [points[0], points.at(-1)!];
  return [...simplifyPoints(points.slice(0, index + 1), tolerance).slice(0, -1), ...simplifyPoints(points.slice(index), tolerance)];
}

/** Loss-controlled simplification for pencil/polyline paths. Curves are preserved unchanged. */
export function simplifyVectorPath(pathData: string, tolerance = 1): string {
  const absolute = absolutePath(pathData);
  const segments = absolute.segments as any[];
  if (!Array.isArray(segments) || segments.some((segment) => !['M', 'L', 'Z'].includes(String(segment[0]).toUpperCase()))) return finish(absolute);
  const closed = segments.some((segment) => String(segment[0]).toUpperCase() === 'Z');
  const points = segments.filter((segment) => ['M', 'L'].includes(String(segment[0]).toUpperCase())).map((segment) => [Number(segment[1]), Number(segment[2])] as [number, number]);
  const reduced = simplifyPoints(points, Math.max(0, tolerance));
  if (reduced.length < 2) return finish(absolute);
  return `${reduced.map(([x, y], index) => `${index ? 'L' : 'M'} ${x} ${y}`).join(' ')}${closed ? ' Z' : ''}`;
}

/** Reverses line-based path direction while preserving closure. */
export function reverseVectorPath(pathData: string): string {
  const absolute = absolutePath(pathData);
  const segments = absolute.segments as any[];
  if (!Array.isArray(segments) || segments.some((segment) => !['M', 'L', 'Z'].includes(String(segment[0]).toUpperCase()))) return finish(absolute);
  const closed = segments.some((segment) => String(segment[0]).toUpperCase() === 'Z');
  const points = segments.filter((segment) => ['M', 'L'].includes(String(segment[0]).toUpperCase())).map((segment) => [Number(segment[1]), Number(segment[2])] as [number, number]).reverse();
  return `${points.map(([x, y], index) => `${index ? 'L' : 'M'} ${x} ${y}`).join(' ')}${closed ? ' Z' : ''}`;
}

export function pencilPointsToPath(points: Array<{ x: number; y: number }>, tolerance = 0.8): string {
  if (points.length < 2) return '';
  const raw = points.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ');
  return simplifyVectorPath(raw, tolerance);
}

export function compoundVectorPaths(paths: string[]): string {
  return paths.map((path) => absolutePath(path).toString()).filter(Boolean).join(' ');
}

export function splitVectorPathAtNode(pathData: string, segmentIndex: number): [string, string] | null {
  const path = absolutePath(pathData);
  const segments = path.segments as any[];
  if (!Array.isArray(segments) || segmentIndex <= 0 || segmentIndex >= segments.length - 1) return null;
  const node = listVectorNodes(pathData).find((item) => item.index === segmentIndex);
  if (!node) return null;
  const left = segments.slice(0, segmentIndex + 1).filter((segment) => String(segment[0]).toUpperCase() !== 'Z');
  const right = [['M', node.x, node.y], ...segments.slice(segmentIndex + 1).filter((segment) => String(segment[0]).toUpperCase() !== 'Z')];
  const serialize = (items: any[][]) => items.map((segment) => segment.join(' ')).join(' ');
  return [serialize(left), serialize(right)];
}

export function joinVectorPaths(first: string, second: string, close = false): string {
  const a = openVectorPath(absolutePath(first).toString());
  const bPath = absolutePath(second);
  const bSegments = bPath.segments as any[];
  if (!Array.isArray(bSegments) || !bSegments.length) return close ? closeVectorPath(a) : a;
  const tail = bSegments.slice(1).filter((segment) => String(segment[0]).toUpperCase() !== 'Z').map((segment) => segment.join(' ')).join(' ');
  const result = `${a} ${tail}`.trim();
  return close ? closeVectorPath(result) : result;
}

export function addLineNodeAfter(pathData: string, segmentIndex: number, x: number, y: number): string {
  const path = absolutePath(pathData);
  const segments = path.segments as any[];
  if (!Array.isArray(segments) || segmentIndex < 0 || segmentIndex >= segments.length) return finish(path);
  segments.splice(segmentIndex + 1, 0, ['L', x, y]);
  return finish(path);
}

export type VectorNodeType = 'corner' | 'smooth' | 'symmetric';

/** Converts the selected segment endpoint between corner, smooth, and symmetric cubic nodes. */
export function convertVectorNodeType(pathData: string, segmentIndex: number, type: VectorNodeType): string {
  const path = absolutePath(pathData);
  const segments = path.segments as any[];
  if (!Array.isArray(segments) || segmentIndex <= 0 || segmentIndex >= segments.length) return finish(path);
  const segment = segments[segmentIndex];
  const end = endpointIndexes(segment);
  if (!end) return finish(path);
  const x = Number(segment[end[0]]); const y = Number(segment[end[1]]);
  const previous = segments[segmentIndex - 1];
  const previousEnd = endpointIndexes(previous);
  const px = previousEnd ? Number(previous[previousEnd[0]]) : x;
  const py = previousEnd ? Number(previous[previousEnd[1]]) : y;
  if (type === 'corner') {
    if (String(segment[0]).toUpperCase() === 'C') segments[segmentIndex] = ['L', x, y];
    else if (String(segment[0]).toUpperCase() === 'Q') segments[segmentIndex] = ['L', x, y];
    return finish(path);
  }
  const dx = (x - px) / 3; const dy = (y - py) / 3;
  const incomingX = x - dx; const incomingY = y - dy;
  const outgoingX = type === 'symmetric' ? x + dx : x + dx * 0.65;
  const outgoingY = type === 'symmetric' ? y + dy : y + dy * 0.65;
  segments[segmentIndex] = ['C', px + dx, py + dy, incomingX, incomingY, x, y];
  const next = segments[segmentIndex + 1];
  if (next && String(next[0]).toUpperCase() === 'C') { next[1] = outgoingX; next[2] = outgoingY; }
  return finish(path);
}

export function setSymmetricVectorHandle(pathData: string, segmentIndex: number, handle: 'in' | 'out', x: number, y: number): string {
  const path = absolutePath(pathData);
  const segments = path.segments as any[];
  const segment = segments?.[segmentIndex];
  if (!segment || String(segment[0]).toUpperCase() !== 'C') return finish(path);
  const anchorX = Number(segment[5]); const anchorY = Number(segment[6]);
  if (handle === 'in') { segment[3] = x; segment[4] = y; segment[1] = anchorX * 2 - x; segment[2] = anchorY * 2 - y; }
  else { segment[1] = x; segment[2] = y; segment[3] = anchorX * 2 - x; segment[4] = anchorY * 2 - y; }
  return finish(path);
}
