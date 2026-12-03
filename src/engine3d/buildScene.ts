import * as THREE from 'three';
import { forestSchema, buildForestDawn, type SceneBuild } from './scenes/forest';
import { buildCityNight } from './scenes/city';
import { parseWithLint } from './clamp';
import type { Lint, Tier } from './types';

/**
 * Scene presets (Nature spec section 7). Phase B ships forest.dawn only. The other presets in the spec are not
 * shipped and are not listed to the model.
 */
export const SCENES = ['forest.dawn', 'city.night'] as const;

export interface BuildSceneInput { scene?: unknown; params?: unknown; tier?: Tier }

export function buildScene(input: BuildSceneInput): SceneBuild {
  const tier: Tier = input.tier ?? 'mid';
  const lints: Lint[] = [];
  const name = typeof input.scene === 'string' ? input.scene : '';
  if (name === 'city.night') return buildCityNight(input.params, tier);
  if (name !== 'forest.dawn') {
    lints.push({ level: 'warn', path: 'scene', msg: `Scene "${name}" is not available. Did you mean forest.dawn or city.night?` });
    return { object: new THREE.Group(), budget: { tris: 0, instances: 0, drawCalls: 0 }, lints, update: () => {} };
  }
  const rawParams = (input.params && typeof input.params === 'object' ? input.params : {}) as Record<string, unknown>;
  const params = parseWithLint(forestSchema, rawParams, 'params', (l) => lints.push(l));
  const built = buildForestDawn(params, tier);
  return { ...built, lints: [...lints, ...built.lints] };
}
