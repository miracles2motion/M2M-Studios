import polygonClipping, { type MultiPolygon } from 'polygon-clipping';
import { listVectorNodes } from './pathEditing';

export type VectorBooleanOperation = 'union' | 'subtract' | 'intersect' | 'exclude';
type Point = [number, number];

function pathToPolygon(pathData: string): MultiPolygon {
  const rings = pathData.split(/(?=M)/i).map((subpath) => listVectorNodes(subpath).map((node) => [node.x, node.y] as Point)).filter((ring) => ring.length >= 3);
  if (!rings.length) throw new Error('Boolean operations require closed paths with at least three nodes.');
  return [rings.map((ring) => [...ring, ring[0]])];
}

function polygonToPath(geometry: MultiPolygon): string {
  return geometry.flatMap((polygon) => polygon.map((ring) => ring.length < 4 ? '' : `${ring.slice(0, -1).map(([x, y], index) => `${index ? 'L' : 'M'} ${Number(x.toFixed(4))} ${Number(y.toFixed(4))}`).join(' ')} Z`)).filter(Boolean).join(' ');
}

/** Expanded editable booleans. Curved inputs are deterministically polygonized at their anchors. */
export function booleanVectorPaths(first: string, second: string, operation: VectorBooleanOperation): string {
  const a = pathToPolygon(first); const b = pathToPolygon(second);
  let result: MultiPolygon;
  if (operation === 'union') result = polygonClipping.union(a, b);
  else if (operation === 'subtract') result = polygonClipping.difference(a, b);
  else if (operation === 'intersect') result = polygonClipping.intersection(a, b);
  else result = polygonClipping.xor(a, b);
  const pathData = polygonToPath(result);
  if (!pathData) throw new Error(`Boolean ${operation} produced empty geometry.`);
  return pathData;
}
