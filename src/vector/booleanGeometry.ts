import { offset, offsetStroke } from 'paperjs-offset';
import { createVectorGeometry, serializeVectorGeometry } from './pathEditing';

export type VectorBooleanOperation =
  'union' | 'subtract' | 'intersect' | 'exclude' | 'divide' | 'trim' | 'merge';

export function booleanVectorPaths(
  first: string,
  second: string,
  operation: VectorBooleanOperation
): string {
  const a = createVectorGeometry(first);
  const b = createVectorGeometry(second);
  if ([a, b].some((item) => item.children.some((child) => !(child as paper.Path).closed)))
    throw new Error('Boolean operations require closed paths. Close the selected paths first.');
  const options = { insert: false };
  const result =
    operation === 'union' || operation === 'merge'
      ? a.unite(b, options)
      : operation === 'subtract' || operation === 'trim'
        ? a.subtract(b, options)
        : operation === 'intersect'
          ? a.intersect(b, options)
          : operation === 'divide'
            ? a.divide(b, options)
            : a.exclude(b, options);
  return serializeVectorGeometry(result);
}

export function offsetVectorPath(
  data: string,
  distance: number,
  stroke = false,
  join: 'round' | 'miter' | 'bevel' = 'round',
  cap: 'round' | 'butt' | 'square' = 'round',
  dash?: { array: number[]; offset: number }
): string {
  if (!Number.isFinite(distance) || Math.abs(distance) > 1000)
    throw new Error('Offset must be finite and within 1,000 units.');
  let item = createVectorGeometry(data);
  if (stroke && dash?.array.length && dash.array.some((n) => n > 0)) {
    const pattern = dash.array.length % 2 ? [...dash.array, ...dash.array] : dash.array;
    const period = pattern.reduce((a, b) => a + b, 0);
    const pieces: string[] = [];
    for (const child of item.children as paper.Path[]) {
      const length = child.length;
      let cursor = -(((dash.offset % period) + period) % period);
      let index = 0;
      let count = 0;
      while (cursor < length) {
        if (++count > 4096 || pieces.length > 256)
          throw new Error(
            'Outline would exceed the 256-dash geometry budget. Increase dash lengths first.'
          );
        const end = cursor + pattern[index % pattern.length];
        if (index % 2 === 0 && end > 0 && cursor < length && end - Math.max(0, cursor) > 0.00001) {
          let piece = child.clone({ insert: false });
          if (piece.closed) piece.splitAt(0);
          if (end < length) piece.splitAt(end)?.remove();
          if (cursor > 0) {
            const tail = piece.splitAt(cursor);
            if (tail) {
              piece.remove();
              piece = tail;
            }
          }
          pieces.push(serializeVectorGeometry(piece));
        }
        cursor = end;
        index++;
      }
    }
    if (!pieces.length) return '';
    item = createVectorGeometry(pieces.join(' '));
  }
  if (stroke && cap === 'square')
    for (const path of item.children as paper.Path[]) {
      if (path.closed || path.segments.length < 2) continue;
      const start = path.getTangentAt(0);
      const end = path.getTangentAt(path.length);
      if (start) {
        const segment = path.firstSegment.clone();
        segment.point = segment.point.subtract(start.multiply(Math.abs(distance)));
        segment.handleIn = segment.handleIn.multiply(0);
        segment.handleOut = segment.handleOut.multiply(0);
        path.insert(0, segment);
      }
      if (end) {
        const segment = path.lastSegment.clone();
        segment.point = segment.point.add(end.multiply(Math.abs(distance)));
        segment.handleIn = segment.handleIn.multiply(0);
        segment.handleOut = segment.handleOut.multiply(0);
        path.add(segment);
      }
    }
  return serializeVectorGeometry(
    (stroke ? offsetStroke : offset)(item, distance, {
      join,
      cap: cap === 'square' ? 'butt' : cap,
      insert: false,
    })
  );
}
