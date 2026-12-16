import type { TasteSkillSpec } from './tasteSkillTypes';
import { skillPaletteForMode } from './skillPalette';
import { pickReadableInk } from './wcagContrast';

const object = (value: unknown): Record<string, unknown> | undefined => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Translate a settled Plan polarity into an edge-to-edge native background without guessing a Skill color. */
export function applySkillBeatPolarity(beat: Record<string, unknown>, skill: TasteSkillSpec | undefined): Record<string, unknown> {
  const mode = beat.colorMode;
  if (!skill || mode !== 'dark' && mode !== 'light' && mode !== 'accent') return beat;
  const palette = skillPaletteForMode(skill, mode === 'accent' ? skill.variableModes?.activeMode : mode);
  const color = mode === 'accent' ? palette.accent : palette.surface;
  if (!/^#[0-9a-f]{6}$/i.test(color)) return beat;
  const override = object(beat.backgroundOverride) ?? {};
  if (override.enabled === false) return beat;
  const stageMood = mode === 'light' ? 'warmPaper' : mode === 'dark' ? 'obsidianInk' : pickReadableInk(color, palette.inkDark ?? '#090A0D', palette.inkLight ?? '#FFFFFF') === (palette.inkDark ?? '#090A0D') ? 'warmPaper' : 'obsidianInk';
  return { ...beat, backgroundOverride: { stageMood, family: 'solid', preset: 'solidColor', ...override, enabled: true, customBgColor: typeof override.customBgColor === 'string' ? override.customBgColor : color } };
}

/** Expands authored plate slots to native layer input; coordinates are stage centers, not grid starts. */
export function expandSkillPlate(beat: Record<string, unknown>, skill: TasteSkillSpec | undefined, aspect: string): Record<string, unknown> {
  if (typeof beat.plateRef !== 'string' || !skill) return beat;
  const plate = skill.plates?.find((item) => item.id === beat.plateRef);
  if (!plate) throw new Error(`Unknown plateRef "${beat.plateRef}". Use an exact active Skill plate ID.`);
  const bindings = object(beat.slotBindings) ?? {};
  const existing = Array.isArray(beat.layers) ? beat.layers.filter((item) => object(item)) as Record<string, unknown>[] : [];
  const generated: Record<string, unknown>[] = [];
  const vertical = aspect === '9:16' || aspect === '4:5';
  for (const slot of plate.slots ?? []) {
    if (!Object.hasOwn(bindings, slot.slot)) continue;
    const raw = bindings[slot.slot];
    const input = object(raw) ?? {};
    const componentRef = typeof input.componentRef === 'string' ? input.componentRef : slot.componentId;
    const recipe = componentRef ? skill.components.find((item) => item.id === componentRef) : undefined;
    if (componentRef && !recipe) throw new Error(`Plate slot "${slot.slot}" references unknown componentRef "${componentRef}".`);
    const id = typeof input.id === 'string' ? input.id : `${String(beat.id ?? 'beat')}-${slot.slot}`;
    if (existing.some((layer) => layer.id === id)) continue;
    const value = typeof raw === 'string' || typeof raw === 'number' ? String(raw) : undefined;
    const explicit = object(input.slots) ?? object(input.componentSlots) ?? {};
    const explicitSlots = componentRef && object(explicit[componentRef]) ? object(explicit[componentRef])! : explicit;
    const suppliedText = typeof input.text === 'string' ? input.text : typeof input.headline === 'string' ? input.headline : typeof input.metricValue === 'string' || typeof input.metricValue === 'number' ? String(input.metricValue) : undefined;
    const targetSlot = recipe?.slots?.find((name) => name === slot.slot) ?? recipe?.slots?.find((name) => /headline|title|heading|text|value/i.test(name));
    const slots = (value ?? suppliedText) !== undefined && targetSlot ? { [targetSlot]: value ?? suppliedText, ...explicitSlots } : explicitSlots;
    const kind = typeof input.kind === 'string' ? input.kind : slot.kind === 'model3d' || slot.kind === '3d' ? 'model3d' : slot.kind === 'metric' ? 'metric' : slot.kind === 'widget' ? 'widget' : slot.kind === 'text' ? 'text' : 'shape';
    let x = finite(slot.x) ? slot.x : 50;
    let y = finite(slot.y) ? slot.y : 50;
    let widthPct = finite(slot.widthPct) ? slot.widthPct : 60;
    if (slot.align === 'left') x += widthPct / 2;
    else if (slot.align === 'right') x -= widthPct / 2;
    if (vertical) {
      const hero = /art|hero|visual|specimen|3d|chart|card|image|model/i.test(slot.slot) || kind === 'model3d' || kind === 'widget';
      const title = /title|headline|heading|statement|closing|masthead/i.test(slot.slot);
      const meta = /tag|kicker|meta|attribution|status/i.test(slot.slot);
      x = 50; y = hero ? 60 : title ? 24 : meta ? 12 : slot.y >= 60 ? 76 : 42;
      widthPct = Math.min(84, Math.max(widthPct, hero ? 70 : 64));
    }
    generated.push({
      ...input, id, kind: componentRef ? 'shape' : kind, ...(componentRef ? { componentRef } : {}),
      x: finite(input.x) ? input.x : x, y: finite(input.y) ? input.y : y, widthPct: finite(input.widthPct) ? input.widthPct : widthPct,
      ...(slot.fontSizeMu !== undefined ? { fontSizeMu: finite(input.fontSizeMu) ? input.fontSizeMu : slot.fontSizeMu } : {}), ...(slot.align ? { align: input.align === 'left' || input.align === 'center' || input.align === 'right' ? input.align : vertical ? 'center' : slot.align } : {}),
      ...(value !== undefined && !componentRef ? kind === 'metric' ? { metricValue: value } : kind === 'widget' ? { widgetTitle: value } : { text: value } : {}),
      ...(componentRef && Object.keys(slots).length ? { slots } : {}),
      ...(componentRef && suppliedText && !Object.keys(slots).length ? { text: suppliedText } : {}),
    });
  }
  return { ...beat, ...(plate.camera ? { camera: { ...plate.camera, ...object(beat.camera) } } : {}), ...(plate.colorMode && !beat.colorMode ? { colorMode: plate.colorMode } : {}), ...(plate.backgroundOverride ? { backgroundOverride: { ...plate.backgroundOverride, ...object(beat.backgroundOverride) } } : {}), layers: [...existing, ...generated] };
}
