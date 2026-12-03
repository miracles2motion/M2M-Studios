import * as THREE from 'three';
import { resolveAssetName } from './catalogue';
import { parseWithLint } from './clamp';
import { withinLimits } from './budget';
import { getGenerator, registerGenerator } from './registry';
import { mulberry32 } from './rng';
import type { Budget, Lint, Tier } from './types';
import fruit from './gen/fruit';

registerGenerator(fruit);

export interface BuildAssetInput {
  asset?: unknown;
  params?: unknown;
  seed?: number;
  tier?: Tier;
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
  const mat = new THREE.MeshStandardMaterial({ color: '#9CA3AF', roughness: 0.9 });
  return new THREE.Mesh(geo, mat);
}

/**
 * Builds an asset. Never throws: bad names become a placeholder, bad params are clamped, and every substitution
 * is reported as a lint. The result is deterministic for the same (asset, params, seed, tier).
 */
export function buildAsset(input: BuildAssetInput): BuildAssetResult {
  const lints: Lint[] = [];
  const tier: Tier = input.tier ?? DEFAULT_ASSET_TIER;
  const seed = Number.isFinite(input.seed) ? Math.trunc(input.seed as number) : 1;
  const name = typeof input.asset === 'string' ? input.asset : '';
  const { match, suggestion } = resolveAssetName(name);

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

  const params = parseWithLint(gen.schema, { ...match.entry.defaults, ...(input.params as object | undefined) }, 'params', (l) => lints.push(l));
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
  const object = gen.build(p, { seed, tier, rng: mulberry32(seed), lint: (l) => lints.push(l) });
  budget = gen.budget(p, tier);
  return { object, budget, lints, resolvedId: match.id };
}

