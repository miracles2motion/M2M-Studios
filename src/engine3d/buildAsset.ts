import * as THREE from 'three';
import { resolveAssetName } from './catalogue';
import { parseWithLint } from './clamp';
import { withinLimits } from './budget';
import { getGenerator, registerGenerator } from './registry';
import { mulberry32 } from './rng';
import type { Budget, Lint, Tier } from './types';
import fruit from './gen/fruit';
import pine from './gen/pine';
import tree from './gen/tree';
import character from './gen/character';
import car from './gen/car';
import building from './gen/building';
import vessels from './gen/vessels';
import organ from './gen/organ';
import { createStudio3DMaterial } from '../stage/three/materials3d';

registerGenerator(fruit);
registerGenerator(pine);
registerGenerator(tree);
registerGenerator(character);
registerGenerator(car);
registerGenerator(building);
registerGenerator(vessels);
registerGenerator(organ);

export interface BuildAssetInput {
  asset?: unknown;
  params?: unknown;
  tier?: Tier;
  /** Layer material3d preset. Defaults to pixarSoftClay, the layer schema default. */
  material3d?: string;
}

/** Common params every asset accepts. `seed` is read here and never reaches a generator schema. */
function readSeed(raw: Record<string, unknown>, lints: Lint[]): number {
  const v = raw.seed;
  if (v === undefined) return 1;
  if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 999999) return v;
  const fallback = typeof v === 'number' && Number.isFinite(v) ? Math.min(999999, Math.max(0, Math.trunc(v))) : 1;
  lints.push({ level: 'warn', path: 'params.seed', msg: `Value adjusted to ${fallback}.` });
  return fallback;
}

/**
 * One colour name for authors: `params.color` also drives generators whose primary colour has another key.
 * Applied only when the generator does not already read `color` itself. Keys are generator ids from catalogue.ts.
 */
const PRIMARY_COLOUR_KEY: Record<string, string> = { car: 'paint', building: 'facade', character: 'outfitColor' };

function aliasColourParam(params: Record<string, unknown>, gen: string | null): Record<string, unknown> {
  if (!gen || !('color' in params) || !(gen in PRIMARY_COLOUR_KEY)) return params;
  const { color, ...others } = params;
  return { [PRIMARY_COLOUR_KEY[gen]]: color, ...others };
}

export interface BuildAssetResult {
  object: THREE.Object3D;
  budget: Budget;
  lints: Lint[];
  resolvedId: string | null;
}

/** Phase A default tier. Stage and Export both use it, so their output matches. */
export const DEFAULT_ASSET_TIER: Tier = 'mid';

function placeholder(): THREE.Object3D {
  const geo = new THREE.CylinderGeometry(0.5, 0.5, 0.12, 24);
  const mat = createStudio3DMaterial({ preset: 'mattePaperCraft', colorHex: '#9CA3AF' });
  return new THREE.Mesh(geo, mat);
}

/**
 * Builds an asset. Never throws: bad names become a placeholder, bad params are clamped, and every substitution
 * is reported as a lint. The result is deterministic for the same (asset, params, seed, tier).
 */
export function buildAsset(input: BuildAssetInput): BuildAssetResult {
  const lints: Lint[] = [];
  const tier: Tier = input.tier ?? DEFAULT_ASSET_TIER;
  const rawParams: Record<string, unknown> =
    input.params && typeof input.params === 'object' && !Array.isArray(input.params) ? (input.params as Record<string, unknown>) : {};
  const seed = readSeed(rawParams, lints);
  const { seed: _seed, ...rest } = rawParams;
  const name = typeof input.asset === 'string' ? input.asset : '';
  const { match, suggestion } = resolveAssetName(name);
  const genParams = aliasColourParam(rest, match?.entry.gen ?? null);

  if (!match) {
    lints.push({
      level: 'warn', path: 'asset',
      msg: suggestion ? `Asset not found. Did you mean ${suggestion}?` : 'Asset not found. Showing a placeholder.',
    });
    const budget: Budget = { tris: 128, instances: 0, drawCalls: 1 };
    return { object: placeholder(), budget, lints, resolvedId: null };
  }

  const gen = getGenerator(match.entry.gen);
  if (!gen) {
    lints.push({ level: 'warn', path: 'asset', msg: `Generator "${match.entry.gen}" is not registered.` });
    return { object: placeholder(), budget: { tris: 128, instances: 0, drawCalls: 1 }, lints, resolvedId: null };
  }

  const params = parseWithLint(gen.schema, { ...match.entry.defaults, ...genParams }, 'params', (l) => lints.push(l));
  let p: unknown = params;
  const lodParams = gen.lod ? gen.lod(params, tier) : params;
  if (JSON.stringify(lodParams) !== JSON.stringify(params)) {
    lints.push({ level: 'info', path: 'params', msg: `Reduced detail for tier ${tier}.` });
    p = lodParams;
  }
  let budget = gen.budget(p, tier);
  if (!withinLimits(budget, tier)) {
    lints.push({ level: 'warn', path: 'params', msg: 'Over budget for this tier.' });
  }
  const preset = (['pixarSoftClay', 'glossyVinylToy', 'brushedMetal', 'frostedGlass', 'mattePaperCraft', 'toonCel', 'toonInk', 'anime', 'marble', 'woodGrain', 'concrete', 'wovenFabric', 'frostedCeramic', 'anodizedNoise'] as const)
    .find((name) => name === input.material3d) ?? 'pixarSoftClay';
  const material = (colorHex: string) => createStudio3DMaterial({ preset, colorHex });
  const object = gen.build(p, { seed, tier, rng: mulberry32(seed), lint: (l) => lints.push(l), material });
  budget = gen.budget(p, tier);
  return { object, budget, lints, resolvedId: match.id };
}

