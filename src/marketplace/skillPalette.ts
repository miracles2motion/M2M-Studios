import type { SkillVariableModePalette, TasteSkillSpec } from './tasteSkillTypes';

export const SKILL_PALETTE_KEYS = ['surface', 'card', 'ink', 'mutedInk', 'border', 'accent', 'secondary', 'inkDark', 'inkLight'] as const;
export type SkillPaletteKey = typeof SKILL_PALETTE_KEYS[number];
export type SkillColorMode = 'auto' | 'light' | 'dark';
const keys = new Set<string>(SKILL_PALETTE_KEYS);
export const SKILL_COLOR_FIELDS = new Set([
  'color', 'colors', 'stops', 'primaryColor', 'secondaryColor', 'customColor', 'primitiveColor', 'emissiveColor',
  'fill', 'borderColor', 'widgetBgColor', 'widgetBorderColor', 'itemColors', 'particlePalette', 'cursorColor',
  'envBounceColor', 'sheenColor', 'outlineColor', 'backgroundColor', 'textColor', 'strokeColor',
  'bg', 'labelBgColor', 'labelTextColor', 'shadowColor', 'glowColor', 'lightColor', 'rimColor', 'fogColor',
]);

export function skillPaletteToken(value: string): { key: string; explicit: boolean } | undefined {
  const explicit = value.trim().match(/^(?:\{\{\s*(?:palette|skill|tokens)\.([\w-]+)\s*\}\}|token:([\w-]+)|var\(--(?:skill|m2m)-([\w-]+)\))$/i);
  if (explicit) return { key: explicit.slice(1).find(Boolean)!, explicit: true };
  const legacy = value.trim().match(/^(?:\{\{\s*([A-Za-z]+)\s*\}\}|([A-Za-z]+))$/);
  const key = legacy?.slice(1).find(Boolean);
  return key && keys.has(key) ? { key, explicit: false } : undefined;
}

/** Semantic layer colors must be six-digit hex; palette storage itself remains authored. */
export function skillHex(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const match = value.trim().match(/^#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i);
  if (!match) return undefined;
  const raw = match[1];
  if (raw.length === 3) return `#${raw.split('').map((ch) => ch + ch).join('')}`;
  return `#${raw.slice(0, 6)}`;
}

export function skillPaletteForMode(skill: TasteSkillSpec, mode?: 'light' | 'dark', override?: Partial<SkillVariableModePalette>): SkillVariableModePalette {
  const selected = mode ?? skill.variableModes?.activeMode;
  const authored = selected ? skill.variableModes?.[selected] : undefined;
  return {
    ...skill.palette, ...authored, ...override,
    mutedInk: override?.mutedInk ?? authored?.mutedInk ?? skill.palette.mutedInk,
    border: override?.border ?? authored?.border ?? skill.palette.border,
    secondary: override?.secondary ?? authored?.secondary ?? skill.palette.secondary,
    inkDark: override?.inkDark ?? authored?.inkDark ?? skill.palette.inkDark ?? skill.variableModes?.light.inkDark ?? skill.variableModes?.light.ink ?? skill.palette.ink,
    inkLight: override?.inkLight ?? authored?.inkLight ?? skill.palette.inkLight ?? skill.variableModes?.dark.inkLight ?? skill.variableModes?.dark.ink ?? skill.palette.ink,
  };
}

/** Deep, non-mutating resolver. Unknown explicit palette tokens are reported with their exact path. */
export function resolveSkillPaletteTokens<T>(value: T, palette?: Partial<SkillVariableModePalette>, options?: { field?: string; path?: string; invalidFallback?: string; onInvalid?: (key: string, path: string) => void }): T {
  const visit = (entry: unknown, field: string, path: string): unknown => {
    if (typeof entry === 'string') {
      const token = skillPaletteToken(entry);
      if (!token || !token.explicit && !SKILL_COLOR_FIELDS.has(field)) return entry;
      if (!keys.has(token.key)) {
        if (token.explicit) options?.onInvalid?.(token.key, path);
        return options?.invalidFallback ?? entry;
      }
      const resolved = skillHex(palette?.[token.key as SkillPaletteKey]);
      if (!resolved && token.explicit) options?.onInvalid?.(token.key, path);
      return resolved ?? options?.invalidFallback ?? entry;
    }
    if (Array.isArray(entry)) return entry.map((item, index) => visit(item, field, `${path}.${index}`));
    if (entry && typeof entry === 'object') return Object.fromEntries(Object.entries(entry).map(([key, item]) => [key, visit(item, key, path ? `${path}.${key}` : key)]));
    return entry;
  };
  return visit(value, options?.field ?? '', options?.path ?? '') as T;
}

/** Resolve a single preview color without treating ordinary text as a palette token. */
export function skillPreviewColor(value: unknown, palette: Partial<SkillVariableModePalette>): string | undefined {
  if (typeof value !== 'string') return undefined;
  const token = skillPaletteToken(value);
  if (token && keys.has(token.key)) return skillHex(palette[token.key as SkillPaletteKey]);
  return skillHex(value) ?? (value === 'none' || value === 'transparent' ? value : undefined);
}
