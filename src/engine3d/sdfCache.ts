import { hashValue } from './rng';
import { surfaceNets, type ActiveBox, type NetsResult } from './surfaceNets';
import { evalRecipeAt, type SdfOp } from './sdf';

/**
 * Meshing cache keyed by hash(recipe, res, bound) (organic spec section 2.5). The same part is meshed once per
 * session, however many layers use it. Results are shared read-only: callers must not mutate the arrays.
 * Bounded LRU so a long session with many recipes cannot grow without limit.
 */
const MAX_ENTRIES = 48;
const cache = new Map<string, NetsResult>();
let hits = 0;
let misses = 0;

export function netsCacheKey(ops: SdfOp[], res: number, bound: number): string {
  return hashValue({ ops, res, bound });
}

function opsActiveBox(ops: SdfOp[], res: number, bound: number): ActiveBox | undefined {
  if (ops.length === 0) return undefined;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let maxBlend = 0;
  for (const o of ops) {
    if ((o.blend ?? 0) > maxBlend) maxBlend = o.blend ?? 0;
    if (o.op === 'sphere') {
      minX = Math.min(minX, o.c[0] - o.r); maxX = Math.max(maxX, o.c[0] + o.r);
      minY = Math.min(minY, o.c[1] - o.r); maxY = Math.max(maxY, o.c[1] + o.r);
      minZ = Math.min(minZ, o.c[2] - o.r); maxZ = Math.max(maxZ, o.c[2] + o.r);
    } else if (o.op === 'capsule') {
      minX = Math.min(minX, Math.min(o.a[0], o.b[0]) - o.r); maxX = Math.max(maxX, Math.max(o.a[0], o.b[0]) + o.r);
      minY = Math.min(minY, Math.min(o.a[1], o.b[1]) - o.r); maxY = Math.max(maxY, Math.max(o.a[1], o.b[1]) + o.r);
      minZ = Math.min(minZ, Math.min(o.a[2], o.b[2]) - o.r); maxZ = Math.max(maxZ, Math.max(o.a[2], o.b[2]) + o.r);
    } else {
      minX = Math.min(minX, o.c[0] - o.r[0]); maxX = Math.max(maxX, o.c[0] + o.r[0]);
      minY = Math.min(minY, o.c[1] - o.r[1]); maxY = Math.max(maxY, o.c[1] + o.r[1]);
      minZ = Math.min(minZ, o.c[2] - o.r[2]); maxZ = Math.max(maxZ, o.c[2] + o.r[2]);
    }
  }
  const pad = maxBlend * 0.3 + (bound * 4) / Math.max(1, res);
  return {
    min: [minX - pad, minY - pad, minZ - pad],
    max: [maxX + pad, maxY + pad, maxZ + pad],
  };
}

export function cachedNets(ops: SdfOp[], res: number, bound = 1.2): NetsResult {
  const key = netsCacheKey(ops, res, bound);
  const found = cache.get(key);
  if (found) {
    hits += 1;
    cache.delete(key);
    cache.set(key, found); // refresh recency
    return found;
  }
  misses += 1;
  const result = surfaceNets((x, y, z) => evalRecipeAt(ops, x, y, z), res, bound, opsActiveBox(ops, res, bound));
  cache.set(key, result);
  if (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  return result;
}

export function netsCacheStats(): { hits: number; misses: number; size: number } {
  return { hits, misses, size: cache.size };
}

export function clearNetsCache(): void {
  cache.clear();
  hits = 0;
  misses = 0;
}
