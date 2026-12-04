/**
 * Semantic asset catalogue (Phase A). Maps names the model writes (`fruit.apple`, `apple`, `Apple`, `oak tree`)
 * to a generator and default params. Resolution never throws: an unknown name becomes a placeholder plus a
 * lint note that suggests the closest real name.
 */

export interface CatalogueEntry {
  gen: string;
  defaults: Record<string, unknown>;
  aliases?: string[];
}

export const ASSETS: Record<string, CatalogueEntry> = {
  'fruit.apple': { gen: 'fruit', defaults: { kind: 'apple', color: '#E11D48' }, aliases: ['apple'] },
  'fruit.pear': { gen: 'fruit', defaults: { kind: 'pear', color: '#A3E635' }, aliases: ['pear'] },
  'fruit.orange': { gen: 'fruit', defaults: { kind: 'orange', color: '#FB923C' }, aliases: ['orange'] },
  'tree.oak': { gen: 'tree', defaults: { kind: 'oak' }, aliases: ['oak', 'oak tree'] },
  'tree.pine': { gen: 'pine', defaults: {}, aliases: ['pine', 'pine tree'] },
  'bush': { gen: 'tree', defaults: { kind: 'bush' }, aliases: ['shrub'] },
  'character.chibi': { gen: 'character', defaults: { headScale: 1.9 }, aliases: ['chibi'] },
  'character.hero': { gen: 'character', defaults: { headScale: 1.0 }, aliases: ['hero character'] },
  'car.coupe': { gen: 'car', defaults: { kind: 'coupe', height: 0.7, roofStart: 0.38, roofEnd: 0.72, wheelSize: 1.2 }, aliases: ['car', 'cars', 'coupe'] },
  'car.suv': { gen: 'car', defaults: { kind: 'suv', height: 1.05, roofStart: 0.25, roofEnd: 0.88, wheelSize: 1.1 }, aliases: ['suv'] },
  'car.truck': { gen: 'car', defaults: { kind: 'truck', height: 1.0, roofStart: 0.18, roofEnd: 0.38, wheelSize: 1.1 }, aliases: ['truck', 'pickup'] },
  'bus': { gen: 'car', defaults: { kind: 'bus', height: 1.3, roofStart: 0.05, roofEnd: 0.95, wheelSize: 1.0 }, aliases: ['school bus'] },
  'van': { gen: 'car', defaults: { kind: 'van', height: 1.2, roofStart: 0.1, roofEnd: 0.9, wheelSize: 1.0 }, aliases: ['minivan'] },
  'building.tower': { gen: 'building', defaults: { floors: 20, width: 0.18, depth: 0.18, roof: 'flat' }, aliases: ['tower', 'skyscraper'] },
  'vessels.tree': { gen: 'vessels', defaults: { depth: 4, spread: 0.55, length: 0.3, trunkRadius: 0.06 }, aliases: ['vessels', 'arteries', 'blood vessels'] },
  'organ.heart': { gen: 'organ', defaults: { scale: 1 }, aliases: ['heart'] },
  'building.house': { gen: 'building', defaults: { floors: 2, width: 0.3, depth: 0.25, roof: 'gable' }, aliases: ['house'] },
};

export interface ResolvedAsset {
  id: string;
  entry: CatalogueEntry;
}

/** Levenshtein distance, iterative with two rows. Inputs are short asset names. */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[b.length];
}

const tokens = (s: string): string[] => s.toLowerCase().trim().split(/[\s._-]+/).filter(Boolean);
const SORTED_ASSET_IDS = Object.keys(ASSETS).sort();

/**
 * Resolution order: exact id, alias, same words in any order ("oak tree" -> tree.oak), then the closest name
 * within edit distance 2. Returns the resolved asset, or `null` plus the closest suggestion for the lint note.
 */
export function resolveAssetName(raw: string | undefined): { match: ResolvedAsset | null; suggestion: string | null } {
  const input = (raw ?? '').trim().toLowerCase();
  if (!input) return { match: null, suggestion: null };

  const exact = SORTED_ASSET_IDS.find((id) => id === input);
  if (exact) return { match: { id: exact, entry: ASSETS[exact] }, suggestion: null };

  const alias = SORTED_ASSET_IDS.find((id) => (ASSETS[id].aliases ?? []).some((a) => a.toLowerCase() === input));
  if (alias) return { match: { id: alias, entry: ASSETS[alias] }, suggestion: null };

  const inputWords = tokens(input).sort().join(' ');
  const sameWords = SORTED_ASSET_IDS.find((id) => tokens(id).sort().join(' ') === inputWords);
  if (sameWords) return { match: { id: sameWords, entry: ASSETS[sameWords] }, suggestion: null };

  // Fuzzy: edit distance 2 or less on the normalised name. Within that range the asset resolves.
  const normalised = input.replace(/[\s_-]+/g, '.');
  if (normalised.length > 64) return { match: null, suggestion: SORTED_ASSET_IDS[0] ?? null };
  let best: string | null = null;
  let bestDistance = Infinity;
  for (const id of SORTED_ASSET_IDS) {
    for (const name of [id, ...(ASSETS[id].aliases ?? [])]) {
      if (Math.abs(normalised.length - name.length) >= bestDistance) continue;
      const d = levenshtein(normalised, name.toLowerCase());
      if (d < bestDistance) { bestDistance = d; best = id; }
    }
  }
  if (best && bestDistance <= 2) return { match: { id: best, entry: ASSETS[best] }, suggestion: null };
  // Unresolved: caller renders a placeholder and reports the closest real name as a suggestion.
  return { match: null, suggestion: best };
}
