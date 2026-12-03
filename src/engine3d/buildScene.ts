import * as THREE from 'three';
import { forestSchema, buildForestDawn, type SceneBuild } from './scenes/forest';
import { buildCityNight } from './scenes/city';
import { parseWithLint } from './clamp';
import type { Lint, Tier } from './types';

import { PRESET_BUILDERS, presetSchema } from './scenes/presets';

/**
 * Scene presets. Shipped: forest.dawn and city.night (Phase B, E) and four presets from Phase G. Only names in this
 * list are valid; the small-model guide lists exactly these.
 */
export const SCENES = ['forest.dawn', 'city.night', 'desert.noon', 'alpine.dusk', 'ocean.calm', 'space.nebula'] as const;

export interface BuildSceneInput { scene?: unknown; params?: unknown; tier?: Tier }

export function buildScene(input: BuildSceneInput): SceneBuild {
  const tier: Tier = input.tier ?? 'mid';
  const lints: Lint[] = [];
  const name = typeof input.scene === 'string' ? input.scene : '';
  if (name === 'city.night') return buildCityNight(input.params, tier);
  if (name in PRESET_BUILDERS) {
    const preset = parseWithLint(presetSchema, (input.params && typeof input.params === 'object' ? input.params : {}), 'params', (l) => lints.push(l));
    const built = PRESET_BUILDERS[name](preset, tier);
    return { ...built, lints: [...lints, ...built.lints] };
  }
  if (name !== 'forest.dawn') {
    lints.push({ level: 'warn', path: 'scene', msg: `Scene "${name}" is not available. Did you mean ${SCENES.join(', ')}?` });
    return { object: new THREE.Group(), budget: { tris: 0, instances: 0, drawCalls: 0 }, lints, update: () => {} };
  }
  const rawParams = (input.params && typeof input.params === 'object' ? input.params : {}) as Record<string, unknown>;
  const params = parseWithLint(forestSchema, rawParams, 'params', (l) => lints.push(l));
  const built = buildForestDawn(params, tier);
  return { ...built, lints: [...lints, ...built.lints] };
}
