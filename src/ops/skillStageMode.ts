import type { BeatNode, MotionDoc } from '../types/motionDoc';
import type { TasteSkillSpec } from '../marketplace/tasteSkillTypes';
import { isDarkStageMood } from '../types/motionDoc';
import { relativeLuminance, resolveStageMode } from '../stage/stageContrast';
import { skillHex } from '../marketplace/skillPalette';

/**
 * v0.14.0 (G1): skill stage-mode resolution with zero import-pipeline deps.
 * tasteSkillsRegistry imports THIS leaf instead of hydrateSkillComponents
 * (which pulls the skillImport/js-yaml/fflate stack into the entry graph).
 * hydrateSkillComponents re-exports it for every existing importer.
 */
export function resolveSkillStageMode(doc: MotionDoc, beat?: BeatNode | null, skill?: TasteSkillSpec): 'light' | 'dark' {
  if (!skill) return resolveStageMode(doc, beat);
  const modes = skill.variableModes ?? doc.brandKit.variableModes;
  const override = beat?.backgroundOverride?.enabled ? beat.backgroundOverride : undefined;
  const background = override ?? doc.background;
  const color = skillHex(background.customBgColor);
  const preferred = color ? relativeLuminance(color) >= 0.179 ? 'light' : 'dark' : isDarkStageMood(background.stageMood) ? 'dark' : 'light';
  if (modes?.[preferred]) return preferred;
  if (modes?.activeMode && modes[modes.activeMode]) return modes.activeMode;
  if (modes?.dark) return 'dark';
  if (modes?.light) return 'light';
  return preferred;
}
