import { hashValue } from './rng';
import { surfaceNets, type NetsResult } from './surfaceNets';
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
  const result = surfaceNets((x, y, z) => evalRecipeAt(ops, x, y, z), res, bound);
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
