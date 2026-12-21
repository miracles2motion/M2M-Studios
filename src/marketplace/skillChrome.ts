import type { SkillChrome, SkillChromeLayer } from './tasteSkillTypes';

/**
 * v0.14.0 (G1): pure chrome resolution with zero import-pipeline deps.
 * tasteSkillsRegistry imports THIS leaf (entry graph); skillImport re-exports
 * it so every existing importer keeps working.
 */
export function getSkillChromeLayers(chrome?: SkillChrome): SkillChromeLayer[] {
  if (Array.isArray(chrome)) return chrome;
  return chrome && typeof chrome === 'object' && Array.isArray((chrome as unknown as { globalLayers?: unknown }).globalLayers) ? (chrome as unknown as { globalLayers: SkillChromeLayer[] }).globalLayers : [];
}
