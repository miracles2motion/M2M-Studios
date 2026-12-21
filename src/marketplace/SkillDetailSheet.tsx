import React, { useEffect, useId, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Moon,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Star,
  Sun,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { useStudioStore } from '../store/studioStore';
import type { SkillComponentRecipe, TasteSkillSpec } from './tasteSkillTypes';
import { SkillArtworkPreview } from './SkillArtworkPreview';
import { useSkillDeleteConfirmation } from './SkillDeleteConfirmation';
import { synthesizeSkillComponent } from './skillImport';
import { ensureReadableTextAccent, pickReadableInk } from './wcagContrast';
import { resolveSkillPaletteTokens, skillPaletteForMode, skillPreviewColor } from './skillPalette';
import { stageLayerSchema } from '../types/motionDoc';
import { parseVectorViewBox, vectorPrimitiveToPath } from '../vector/pathEditing';
import { skillPreview3dLabel, skillPreviewGeometry, skillPreviewLayerWidth, skillPreviewTransform, skillPreviewWidgetReadout, SKILL_PREVIEW_STAGE_HEIGHT, SKILL_PREVIEW_STAGE_WIDTH } from './skillPreviewGeometry';
import { vectorSvgMarkup } from '../vector/vectorRendering';
import { appendComponentToLibrarySkill, buildSkillPromptPack, getBuiltinSkillById, isSkillInLibrary, listMarketplaceSkills, resetLibrarySkillToDefault, removeSkillFromLibrary, toggleStarSkill, fullSkillMarkdown, skillMarkdownTokenCounts, formatSkillTokenCount } from './tasteSkillsRegistry';
import { exportSkillPackage } from './skillImport';

export interface SkillDetailSheetProps {
  skill: TasteSkillSpec;
  onClose: () => void;
  onSkillUpdated?: (skill: TasteSkillSpec) => void;
  onSkillDeleted?: (skillId: string) => void;
  onRequestDelete?: (skill: TasteSkillSpec) => void;
  onUseInNewFilm?: (skill: TasteSkillSpec) => void;
  onApplyToProject?: (skill: TasteSkillSpec) => void;
}

function triggerTextDownload(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function synthesizeComponentRecipe(
  prompt: string,
  skill: TasteSkillSpec,
  mode: 'light' | 'dark',
  overrides: Partial<Pick<SkillComponentRecipe, 'name' | 'description' | 'category' | 'slots'>> = {},
  existingId?: string,
): SkillComponentRecipe {
  const cleanPrompt = prompt.trim();
  const lower = cleanPrompt.toLowerCase();
  const normalizedName = cleanPrompt
    .replace(/^(add|create|make|build|generate)\s+(a|an|the)?\s*/i, '')
    .trim().replace(/\b\w/g, (ch) => ch.toUpperCase()) || 'Custom Component';
  const slug = normalizedName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'custom-component';
  const id = existingId ?? `${skill.id}-${slug}-${Date.now().toString(36).slice(-4)}`;
  let category: SkillComponentRecipe['category'] = 'card';
  let slots = ['title', 'body', 'badge'];
  if (/\b(toast|alert|notification|callout|banner)\b/.test(lower)) { category = 'callout'; slots = ['title', 'message', 'status']; }
  else if (/\b(button|cta|pill|badge|chip|tag)\b/.test(lower)) { category = 'control'; slots = ['label']; }
  else if (/\b(stat|metric|kpi|counter|price|pricing)\b/.test(lower)) { category = /\b(pricing|card)\b/.test(lower) ? 'card' : 'hud'; slots = category === 'card' ? ['title', 'value', 'label', 'cta'] : ['value', 'label']; }
  else if (/\b(3d|cube|orb|hardware|shader|glass)\b/.test(lower)) { category = '3d'; slots = ['color']; }
  else if (/\b(title|headline|quote|heading)\b/.test(lower)) { category = 'text'; slots = ['headline', 'subhead']; }
  else if (/\b(chart|graph|plot|series|surface)\b/.test(lower)) { category = 'surface'; slots = ['title', 'itemA', 'itemB', 'itemC']; }
  const name = overrides.name?.trim() || normalizedName.slice(0, 48);
  const resolvedCategory = overrides.category ?? category;
  const description = overrides.description?.trim() || `Token-matched ${resolvedCategory} synthesized for ${skill.name} (${skill.fontPairing.display}, ${skill.motionDna.staggerCadenceMs}ms cadence).`;
  const categorySlots: Record<string, string[]> = { card: ['title', 'body', 'badge'], callout: ['title', 'message', 'status'], control: ['label'], hud: ['value', 'label'], '3d': ['color'], text: ['headline', 'subhead'], surface: ['title', 'itemA', 'itemB', 'itemC'] };
  const resolvedSlots = overrides.slots ? [...new Set(overrides.slots.map((slot) => String(slot).trim()).filter(Boolean))].slice(0, 8) : resolvedCategory === category ? slots : categorySlots[resolvedCategory] ?? slots;
  const modePalette = skillPaletteForMode(skill, mode);
  const localSkill = { ...skill, palette: { ...skill.palette, ...modePalette, mutedInk: modePalette.mutedInk ?? skill.palette.mutedInk, border: modePalette.border ?? skill.palette.border, secondary: modePalette.secondary ?? skill.palette.secondary } };
  return synthesizeSkillComponent({ id, name, category: resolvedCategory, description, slots: resolvedSlots }, localSkill, [], skill.components[0]?.previewRadiusPx ?? skill.rules?.maxRadiusPx);
}

function resolveSkillAnimation(
  skillId: string,
  entrance?: string
): { name: string; durationMs: number; timing: string; iteration: string } {
  switch (skillId) {
    case 'swiss-brutalist-grid':
      return { name: 'm2m-skill-swiss-slice', durationMs: 620, timing: 'cubic-bezier(0.16, 1, 0.3, 1)', iteration: '1' };
    case 'kinetic-typography-manifesto':
      return { name: 'm2m-skill-kinetic-rise', durationMs: 780, timing: 'cubic-bezier(0.16, 1, 0.3, 1)', iteration: '1' };
    case 'tactile-saas-cursor-demo':
      return { name: 'm2m-skill-saas-spring', durationMs: 700, timing: 'cubic-bezier(0.22, 1.35, 0.36, 1)', iteration: '1' };
    case 'editorial-data-storytelling':
      return { name: 'm2m-skill-data-grow', durationMs: 820, timing: 'cubic-bezier(0.22, 1, 0.36, 1)', iteration: '1' };
    case 'hand-crafted-sketch-boil':
      return { name: 'm2m-skill-sketch-boil', durationMs: 900, timing: 'steps(4, end)', iteration: 'infinite' };
    case 'vox-documentary-explainer':
      return { name: 'm2m-skill-vox-wipe', durationMs: 760, timing: 'cubic-bezier(0.25, 0.9, 0.3, 1)', iteration: '1' };
    case 'anime-cel-motion-poster':
      return { name: 'm2m-skill-anime-slam', durationMs: 580, timing: 'steps(6, end)', iteration: '1' };
    case 'editorial-daylight-glass':
      return { name: 'm2m-skill-daylight-float', durationMs: 2400, timing: 'cubic-bezier(0.37, 0, 0.63, 1)', iteration: 'infinite' };
    case 'obsidian-macro-hardware':
      return { name: 'm2m-skill-obsidian-tilt', durationMs: 2600, timing: 'cubic-bezier(0.37, 0, 0.63, 1)', iteration: 'infinite' };
    case 'organic-bioluminescence-sheet3d':
      return { name: 'm2m-skill-bio-breathe', durationMs: 2800, timing: 'ease-in-out', iteration: 'infinite' };
    default: {
      const e = (entrance ?? 'slideUp').toLowerCase();
      if (e.includes('pop') || e.includes('spring')) {
        return { name: 'm2m-skill-saas-spring', durationMs: 700, timing: 'cubic-bezier(0.22, 1.35, 0.36, 1)', iteration: '1' };
      }
      return { name: 'm2m-skill-kinetic-rise', durationMs: 740, timing: 'cubic-bezier(0.16, 1, 0.3, 1)', iteration: '1' };
    }
  }
}

function renderInlineMarkup(raw: string, accentColor: string): React.ReactNode {
  const parts = raw.split(/(\*[^*]+\*|==[^=]+==)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={idx} style={{ fontStyle: 'italic', color: accentColor }}>
          {part.slice(1, -1)}
        </em>
      );
    }
    if (part.startsWith('==') && part.endsWith('==') && part.length > 4) {
      return (
        <span
          key={idx}
          style={{
            background: accentColor,
            color: 'inherit',
            padding: '0 4px',
            borderRadius: '3px',
          }}
        >
          {part.slice(2, -2)}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const SkillComponentPreviewCard: React.FC<{
  recipe: SkillComponentRecipe;
  skillId?: string;
  surfaceBg: string;
  cardBg: string;
  ink: string;
  mutedInk: string;
  border: string;
  accent: string;
  secondary?: string;
  inkDark?: string;
  inkLight?: string;
  displayFont?: string;
  monoFont?: string;
  entrance?: string;
  staggerDelayMs?: number;
  replayTick?: number;
  hardShadow?: boolean;
  compact?: boolean;
  onClick?: () => void;
}> = ({
  recipe,
  skillId = '',
  surfaceBg,
  cardBg,
  ink,
  mutedInk,
  border,
  accent,
  secondary = accent,
  inkDark,
  inkLight,
  displayFont = 'Inter, sans-serif',
  monoFont = 'JetBrains Mono, ui-monospace, monospace',
  entrance,
  staggerDelayMs = 0,
  replayTick = 0,
  hardShadow = false,
  compact = false,
  onClick,
}) => {
  const [localReplay, setLocalReplay] = useState(0);
  const previewId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const palette = { surface: surfaceBg, card: cardBg, ink, mutedInk, border, accent, secondary, inkDark, inkLight };
  const isAccentFilled = recipe.previewFillToken ? recipe.previewFillToken === 'accent' : !recipe.previewBg && (recipe.category === 'callout' || (recipe.category === 'control' && /trigger|cta|button|primary|takeaway/i.test(recipe.name)));
  const bg = recipe.previewFillToken ? palette[recipe.previewFillToken] : skillPreviewColor(recipe.previewBg, palette) ?? (isAccentFilled ? accent : cardBg);
  const previewInk = skillPreviewColor(recipe.previewInk, palette);
  const fg = recipe.previewFillToken === 'accent' ? pickReadableInk(bg, inkDark ?? ink, inkLight ?? surfaceBg) : previewInk && previewInk !== 'none' && previewInk !== 'transparent' ? previewInk : pickReadableInk(bg, inkDark ?? ink, inkLight ?? surfaceBg);
  const accentColor = accent;
  const readableAccentOnSurface = ensureReadableTextAccent(accentColor, surfaceBg, 4.5);
  const readableAccentOnCard = ensureReadableTextAccent(accentColor, cardBg, 4.5);
  const brd = skillPreviewColor(recipe.previewBorder, palette) ?? border;
  const radius = recipe.previewRadiusPx ?? 10;
  const singleControl = recipe.layers.length === 1 && recipe.category === 'control';
  const geometry = skillPreviewGeometry(recipe);
  const positioned = geometry.positioned;
  const hasText = recipe.layers.some((layer) => layer.kind === 'text');
  const modelTags = [...new Set(recipe.layers.filter((layer) => layer.kind === 'model3d').map(skillPreview3dLabel))];
  const layer0 = recipe.layers[0];
  const anim = resolveSkillAnimation(
    skillId,
    (typeof layer0?.entrance === 'string' ? layer0.entrance : undefined) ?? entrance
  );
  const animKey = `${replayTick}-${localReplay}`;
  const cardShadow = hardShadow ? `3px 3px 0 ${ink}` : '0 4px 14px rgba(0, 0, 0, 0.14)';

  const handleCardClick = () => {
    setLocalReplay((n) => n + 1);
    onClick?.();
  };

  const renderLayer = (layer: any, idx: number) => {
    const sample = (value: unknown, fallback: string) => typeof value === 'string' && value.trim() && !/^\{\{[^}]+\}\}$/.test(value.trim()) ? value : fallback;
    const roleColor = (field: string): string | undefined => {
      const role = layer.id ? recipe.colorRoles?.[`${layer.id}.${field}`] : undefined;
      return role === 'contrastInk' ? fg : role ? palette[role as keyof typeof palette] : undefined;
    };
    const color = (value: unknown, fallback: string) => skillPreviewColor(value, palette) ?? fallback;
    const textAlign = layer.align === 'center' ? 'center' : layer.align === 'right' ? 'right' : 'left';
    const box = layer.boxStyle as { fill?: string; borderColor?: string; borderWidthPx?: number; radiusPx?: number; paddingXMu?: number; paddingYMu?: number; hugContent?: boolean } | undefined;
    const width = skillPreviewLayerWidth(layer);
    const widthStyle = positioned ? '100%' : typeof layer.widthPct === 'number' ? `${width}%` : undefined;
    const fit = positioned ? geometry.fitScale : 1;
    const fontPx = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value * fit));
    const boxFill = box?.fill !== undefined ? roleColor('boxStyle.fill') ?? color(box.fill, 'transparent') : undefined;
    const boxBorder = box?.borderColor !== undefined ? roleColor('boxStyle.borderColor') ?? color(box.borderColor, brd) : undefined;
    const boxPadding = box ? `${box.paddingYMu !== undefined ? box.paddingYMu * 2 * fit : 3}px ${box.paddingXMu !== undefined ? box.paddingXMu * 2 * fit : 8}px` : undefined;
    switch (layer.kind) {
      case 'text': {
        const hero = layer.textRole === 'hero';
        const title = layer.textRole === 'title';
        const mono = layer.textRole === 'monoLabel';
        const explicit = skillPreviewColor(layer.customColor, palette);
        const authoredColor = roleColor('customColor') ?? explicit;
        const fallback = isAccentFilled ? fg : hero || title ? pickReadableInk(bg, ink, surfaceBg) : mono ? readableAccentOnSurface : pickReadableInk(bg, mutedInk, ink);
        const resolved = authoredColor ?? (layer.colorTone === 'secondary' ? mutedInk : layer.colorTone === 'accent' ? readableAccentOnSurface : fallback);
        const fontSize = typeof layer.fontSizeMu === 'number' ? fontPx(layer.fontSizeMu * (compact ? 2.1 : 2.4), compact ? 7 : 9, compact ? 22 : 28) : fontPx(hero ? (compact ? 15 : 19) : title ? (compact ? 11 : 13) : compact ? 8 : 9, compact ? 7 : 9, compact ? 22 : 28);
        const previewText = sample(layer.text, recipe.name);
        const textLength = previewText.replace(/[*=]/g, '').length;
        const availablePct = (geometry.entries[idx]?.width ?? width) * fit;
        const fittedFont = positioned && textLength > 8 ? `clamp(${compact ? 7 : 9}px, ${availablePct / (textLength * (mono ? 0.72 : 0.65))}cqw, ${fontSize}px)` : fontSize;
        return (
          <span key={idx} data-skill-text="true" style={{ display: 'inline-block', boxSizing: 'border-box', width: box?.hugContent === true ? 'max-content' : widthStyle, maxWidth: singleControl && box?.hugContent === true ? '100%' : widthStyle ?? '100%', fontFamily: layer.fontFamilyOverride ?? (hero || title ? displayFont : monoFont), fontSize: fittedFont, fontWeight: layer.fontWeight ?? (hero ? 900 : 700), letterSpacing: hero ? '-0.02em' : mono ? positioned && textLength > 8 ? '0.03em' : '0.08em' : undefined, textTransform: mono ? 'uppercase' : undefined, color: resolved, background: boxFill ?? (isAccentFilled ? 'transparent' : undefined), border: boxBorder !== undefined ? `${box?.borderWidthPx ?? 1}px solid ${boxBorder}` : undefined, borderRadius: box?.radiusPx !== undefined ? `${box.radiusPx}px` : undefined, padding: boxPadding, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign, lineHeight: layer.lineHeight ?? 1.15 }}>
            {renderInlineMarkup(previewText, readableAccentOnSurface)}
          </span>
        );
      }
      case 'metric':
        return (
          <span key={idx} style={{ display: 'flex', alignItems: 'baseline', gap: '8px', fontFamily: displayFont, width: widthStyle, maxWidth: '100%' }}>
            <b style={{ fontSize: compact ? 17 : 23, fontWeight: 900, fontVariantNumeric: 'tabular-nums', color: roleColor('customColor') ?? skillPreviewColor(layer.customColor, palette) ?? readableAccentOnCard, lineHeight: 1 }}>{sample(layer.metricValue, '+142%')}</b>
            <span style={{ fontFamily: monoFont, fontSize: compact ? 8 : 9, color: pickReadableInk(cardBg, mutedInk, ink), textTransform: 'uppercase', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sample(layer.metricLabel, recipe.name)}</span>
          </span>
        );
      case 'shape': {
        const outline = layer.fillMode === 'outline';
        const glass = layer.fillMode === 'glass';
        const paint = roleColor('customColor') ?? skillPreviewColor(layer.customColor, palette) ?? accentColor;
        return <span key={idx} style={{ display: 'block', boxSizing: 'border-box', width: widthStyle ?? '100%', height: positioned ? '100%' : (compact ? 26 : 34) * (layer.heightScale ?? 1), borderRadius: layer.shapeKind === 'circleOrb' ? '999px' : `${Math.min(radius, 16)}px`, background: outline ? 'transparent' : glass ? cardBg : paint, opacity: glass ? 0.65 : 1, border: `2px solid ${outline ? paint : brd}`, boxShadow: cardShadow }} />;
      }
      case 'vector': {
        const viewBox = typeof layer.vectorViewBox === 'string' ? layer.vectorViewBox : Array.isArray(layer.vectorViewBox) ? layer.vectorViewBox.join(' ') : '0 0 100 100';
        const box = parseVectorViewBox(viewBox);
        const raw = resolveSkillPaletteTokens(layer, palette) as Record<string, unknown>;
        for (const [field, role] of Object.entries(recipe.colorRoles ?? {})) if (layer.id && field.startsWith(`${layer.id}.vector`)) {
          const parts = field.slice(layer.id.length + 1).split('.');
          if (parts.length === 2 && raw[parts[0]] && typeof raw[parts[0]] === 'object') (raw[parts[0]] as Record<string, unknown>)[parts[1]] = role === 'contrastInk' ? fg : palette[role as keyof typeof palette];
        }
        const vector = stageLayerSchema.safeParse({ ...raw, id: layer.id ?? `preview-${idx}`, kind: 'vector', name: layer.name ?? 'Preview vector', vectorViewBox: viewBox });
        const line = layer.vectorPrimitive === 'line';
        const fallbackFill = line ? 'none' : cardBg;
        const fallbackStroke = line ? accentColor : brd;
        const path = typeof layer.vectorPathData === 'string' && layer.vectorPathData.trim() ? layer.vectorPathData : vectorPrimitiveToPath(layer.vectorPrimitive ?? 'path', layer.vectorPoints, layer.vectorInnerRadius, layer.vectorCornerRadius, { outerRadius: layer.vectorOuterRadius, arcStart: layer.vectorArcStart, arcEnd: layer.vectorArcEnd, turns: layer.vectorTurns, waves: layer.vectorWaves, amplitude: layer.vectorAmplitude });
        const markup = vector.success ? vectorSvgMarkup(vector.data, 1, `skill-${previewId}-${idx}`, accentColor) : '';
        const paint = (value: unknown, fallback: string): string => {
          if (typeof value === 'string') return color(value, fallback);
          if (value && typeof value === 'object') { const p = value as { kind?: string; color?: string }; return p.kind === 'none' || p.color === 'none' ? 'none' : color(p.color, fallback); }
          return fallback;
        };
        const fill = paint(layer.vectorFill, fallbackFill);
        const stroke = paint(layer.vectorStroke, fallbackStroke);
        return <svg key={idx} data-skill-vector="true" viewBox={viewBox} preserveAspectRatio="none" style={{ display: 'block', width: widthStyle ?? '68%', height: positioned ? '100%' : 'auto', aspectRatio: `${box.width} / ${box.height * (layer.heightScale ?? 1)}`, overflow: 'visible', flexShrink: 0 }}>
          {markup ? <g dangerouslySetInnerHTML={{ __html: markup }} /> : path ? <path d={path} fill={fill} stroke={stroke} strokeWidth={layer.vectorStrokeWidth ?? 2} /> : null}
        </svg>;
      }
      case 'widget': {
        const bgColor = roleColor('widgetBgColor') ?? skillPreviewColor(layer.widgetBgColor, palette) ?? cardBg;
        const borderColor = roleColor('widgetBorderColor') ?? skillPreviewColor(layer.widgetBorderColor, palette) ?? brd;
        return (
          <span key={idx} data-skill-widget="true" style={{ width: widthStyle ?? '100%', minWidth: 0, maxWidth: '100%', minHeight: 29, boxSizing: 'border-box', overflow: 'hidden', borderRadius: `${Math.min(layer.widgetCornerRadius ?? radius, 12)}px`, border: `1px solid ${borderColor}`, background: bgColor, padding: '6px 8px', display: 'flex', flexDirection: 'column', gap: '3px', boxShadow: cardShadow }}>
            <span data-skill-widget-header="true" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', width: '100%', minWidth: 0, flexShrink: 0, fontFamily: monoFont, fontSize: 8.5, lineHeight: 1, fontWeight: 700, color: pickReadableInk(bgColor, ink) }}><span data-skill-widget-title="true" style={{ flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sample(layer.widgetTitle, recipe.name || String(layer.widgetKind ?? 'Widget')).toUpperCase()}</span><span data-skill-widget-value="true" style={{ flexShrink: 0, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', color: readableAccentOnCard, fontWeight: 800 }}>{skillPreviewWidgetReadout(layer)}</span></span>
            <span style={{ height: 6, minHeight: 3, flex: '0 1 6px', borderRadius: 999, background: surfaceBg, border: `1px solid ${borderColor}`, overflow: 'hidden', display: 'block' }}><span style={{ display: 'block', width: '78%', height: '100%', background: accentColor }} /></span>
          </span>
        );
      }
      case 'model3d':
        return (
          <span key={idx} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, width: widthStyle ?? '100%', maxWidth: '100%', ...(positioned ? { height: '100%' } : {}) }}>
            <svg viewBox="0 0 140 68" width="120" height={compact ? 48 : 62} style={{ width: '100%', maxWidth: 120, height: positioned ? 'auto' : compact ? 48 : 62, flexShrink: 1, minHeight: 0 }}><ellipse cx="70" cy="58" rx="34" ry="6" fill={ink} opacity="0.22" /><polygon points="70,8 106,24 70,40 34,24" fill={cardBg} stroke={readableAccentOnSurface} strokeWidth="1.8" /><polygon points="34,24 70,40 70,56 34,40" fill={surfaceBg} stroke={brd} strokeWidth="1.2" /><polygon points="106,24 70,40 70,56 106,40" fill={accentColor} fillOpacity="0.28" stroke={readableAccentOnSurface} strokeWidth="1.5" /></svg>
            {!hasText && <span data-skill-3d-caption="true" style={{ fontFamily: monoFont, fontSize: 8.5, color: readableAccentOnSurface, fontWeight: 700, flexShrink: 0, whiteSpace: 'nowrap' }}>{skillPreview3dLabel(layer)}</span>}
          </span>
        );
      default:
        return <span key={idx} style={{ fontFamily: monoFont, fontSize: 9, color: mutedInk }}>{String(layer.name ?? layer.kind ?? '')}</span>;
    }
  };

  const renderSpecimen = () => (
    <div data-skill-specimen="true" data-skill-fit={geometry.fitScale} data-skill-bounds={`${geometry.bounds.left},${geometry.bounds.top},${geometry.bounds.right},${geometry.bounds.bottom}`} style={{ width: '100%', position: positioned ? 'relative' : undefined, aspectRatio: '16 / 9', display: positioned ? 'block' : 'flex', flexDirection: positioned ? undefined : 'column', justifyContent: positioned ? undefined : 'center', gap: positioned ? undefined : compact ? 5 : 7, alignItems: positioned ? undefined : 'stretch', isolation: 'isolate', borderRadius: isAccentFilled ? '12px' : undefined, background: isAccentFilled ? accent : undefined, padding: isAccentFilled && !positioned ? (compact ? '6px 8px' : '8px 10px') : 0 }}>
      {recipe.layers.map((layer, index) => ({ layer, index })).sort((a, b) => (a.layer.z ?? a.index + 1) - (b.layer.z ?? b.index + 1) || a.index - b.index).map(({ layer, index }) => {
        const entry = geometry.entries[index];
        const alignment = layer.align === 'center' ? 'center' : layer.align === 'right' ? 'flex-end' : 'flex-start';
        const left = 50 + (entry.x * SKILL_PREVIEW_STAGE_WIDTH / 100 - geometry.centerX) / SKILL_PREVIEW_STAGE_WIDTH * 100 * geometry.fitScale;
        const top = 50 + (entry.y * SKILL_PREVIEW_STAGE_HEIGHT / 100 - geometry.centerY) / SKILL_PREVIEW_STAGE_HEIGHT * 100 * geometry.fitScale;
        return <div key={layer.id ?? index} data-skill-layer-id={layer.id ?? index} data-skill-layer-kind={layer.kind} data-local-x={entry.x} data-local-y={entry.y} data-local-z={layer.z ?? index + 1} style={positioned ? { position: 'absolute', left: `${left}%`, top: `${top}%`, width: `${entry.width * geometry.fitScale}%`, height: `${entry.height * geometry.fitScale}%`, transform: skillPreviewTransform(layer, true, geometry.fitScale), transformOrigin: 'center', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: layer.z ?? index + 1, pointerEvents: 'none' } : { display: 'flex', justifyContent: alignment, width: '100%', transform: skillPreviewTransform(layer, false) }}>{renderLayer(layer, index)}</div>;
      })}
    </div>
  );

  return (
    <div
      role="button"
      tabIndex={0}
      title="Click to replay component entrance animation"
      onClick={handleCardClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleCardClick();
        }
      }}
      data-testid={`skill-component-preview-${recipe.id}`}
      style={{
        borderRadius: 'var(--m2m-radius-md)',
        minWidth: 0,
        border: '1px solid var(--m2m-border-subtle)',
        background: 'var(--m2m-bg-panel)',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        cursor: 'pointer',
      }}
    >
      {/* Interactive Animated Specimen Stage */}
      <div
        style={{
          position: 'relative',
          containerType: 'inline-size',
          boxSizing: 'border-box',
          background: singleControl && recipe.previewBg ? bg : surfaceBg,
          padding: compact ? '10px' : '14px',
          minHeight: compact ? '66px' : '96px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderBottom: '1px solid var(--m2m-border-subtle)',
          overflow: 'hidden',
        }}
      >
        <div
          key={animKey}
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            transformOrigin: skillId === 'editorial-data-storytelling' ? 'bottom center' : 'center center',
            animation: `${anim.name} ${anim.durationMs}ms ${anim.timing} ${staggerDelayMs}ms ${anim.iteration} both`,
          }}
        >
          {renderSpecimen()}
        </div>
        {hasText && modelTags.length > 0 && <span data-skill-3d-badge="true" style={{ position: 'absolute', top: 6, right: 6, zIndex: 1000, maxWidth: 'calc(100% - 12px)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: monoFont, fontSize: 8, lineHeight: 1, fontWeight: 700, color: readableAccentOnSurface, opacity: 0.72, pointerEvents: 'none' }}>{modelTags.join(' · ')}</span>}
      </div>

      {/* Tokenized Metadata Footer */}
      <div
        style={{
          padding: compact ? '6px 8px' : '8px 10px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '6px',
        }}
      >
        <span
          style={{
            fontSize: compact ? '11px' : '12px',
            fontWeight: 700,
            color: 'var(--m2m-text-primary)',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {recipe.name}
        </span>
        <span className="m2m-mono" style={{ fontSize: '10px', color: 'var(--m2m-text-muted)', flexShrink: 0 }}>
          {recipe.layers.length}L
        </span>
      </div>
    </div>
  );
};

export const SkillDetailSheet: React.FC<SkillDetailSheetProps> = ({
  skill: initialSkill,
  onClose,
  onSkillUpdated,
  onSkillDeleted,
  onRequestDelete,
  onUseInNewFilm,
  onApplyToProject,
}) => {
  const byok = useStudioStore((s) => s.byok);
  const [skill, setSkill] = useState<TasteSkillSpec>(initialSkill);
  const [inLibrary, setInLibrary] = useState<boolean>(() => isSkillInLibrary(initialSkill.id));
  const [previewMode, setPreviewMode] = useState<'light' | 'dark'>(
    initialSkill.variableModes?.activeMode ?? 'light'
  );
  const [showMarkdown, setShowMarkdown] = useState(false);
  const [copiedPack, setCopiedPack] = useState(false);

  // + Add Component with AI Workshop state
  const [workshopOpen, setWorkshopOpen] = useState(false);
  const [componentPrompt, setComponentPrompt] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [draftComponent, setDraftComponent] = useState<SkillComponentRecipe | null>(null);
  const [workshopNote, setWorkshopNote] = useState<string | null>(null);
  const [replayTick, setReplayTick] = useState(0);
  const hardShadow =
    skill.id === 'anime-cel-motion-poster' ||
    skill.id === 'swiss-brutalist-grid' ||
    skill.id === 'vox-documentary-explainer';

  useEffect(() => {
    setSkill(initialSkill);
    setInLibrary(isSkillInLibrary(initialSkill.id));
    setPreviewMode(initialSkill.variableModes?.activeMode ?? 'light');
  }, [initialSkill]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const activePalette = useMemo(() => {
    const palette = skillPaletteForMode(skill, previewMode);
    return { ...palette, mutedInk: palette.mutedInk ?? skill.palette.mutedInk, border: palette.border ?? skill.palette.border, secondary: palette.secondary ?? skill.palette.secondary };
  }, [skill, previewMode]);

  const canResetDefault = Boolean(getBuiltinSkillById(skill.id)) && skill.source === 'customized';

  const handleToggleLibrary = () => {
    const res = toggleStarSkill(skill.id);
    setInLibrary(res.inLibrary);
    if (res.skill) {
      setSkill(res.skill);
      onSkillUpdated?.(res.skill);
    } else if (!res.inLibrary) {
      onSkillDeleted?.(skill.id);
      onClose();
    }
  };

  const handleDeleteSkill = (_skillId?: string) => {
    if (!isSkillInLibrary(skill.id)) return;
    const builtin = getBuiltinSkillById(skill.id);
    const published = listMarketplaceSkills().some((entry) => entry.id === skill.id);
    if (onSkillDeleted) onSkillDeleted(skill.id);
    else removeSkillFromLibrary(skill.id);
    setInLibrary(false);
    if (builtin && published) {
      setSkill(builtin);
      onSkillUpdated?.(builtin);
    } else if (builtin && !onSkillDeleted) {
      setSkill(builtin);
      onSkillUpdated?.(builtin);
    } else {
      onClose();
    }
  };

  const deletion = useSkillDeleteConfirmation(handleDeleteSkill);
  const requestDelete = () => onRequestDelete ? onRequestDelete(skill) : deletion.request(skill);

  const handleResetDefault = () => {
    const reset = resetLibrarySkillToDefault(skill.id);
    if (reset) {
      setSkill(reset);
      setInLibrary(true);
      onSkillUpdated?.(reset);
    }
  };

  const handleCopyAiPack = async () => {
    try {
      await navigator.clipboard.writeText(buildSkillPromptPack(skill));
      setCopiedPack(true);
      window.setTimeout(() => setCopiedPack(false), 2000);
    } catch {
      setCopiedPack(false);
    }
  };

  const handleDownloadBundle = () => {
    const bundle = exportSkillPackage(skill);
    triggerTextDownload(`${skill.id}.SKILL.md`, fullSkillMarkdown(skill), 'text/markdown;charset=utf-8');
    triggerTextDownload(`${skill.id}.skill.json`, JSON.stringify(bundle.skillJson, null, 2), 'application/json;charset=utf-8');
    triggerTextDownload(`${skill.id}.components.json`, JSON.stringify(bundle.componentsJson, null, 2), 'application/json;charset=utf-8');
  };

  const handleGenerateComponent = async () => {
    const trimmed = componentPrompt.trim();
    if (!trimmed) return;
    setIsGenerating(true);
    setWorkshopNote(null);

    let generated = synthesizeComponentRecipe(trimmed, skill, previewMode);

    if (byok.apiKey.trim().length > 0 && byok.baseUrl && byok.model) {
      try {
        const res = await fetch(`${byok.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${byok.apiKey.trim()}`,
          },
          body: JSON.stringify({
            model: byok.model,
            temperature: 0.4,
            messages: [
              {
                role: 'system',
                content:
                  'Return ONLY a compact JSON object with keys: name (string), description (string), category ("surface"|"card"|"callout"|"control"|"text"|"hud"|"3d"), slots (string[]).',
              },
              {
                role: 'user',
                content: `Taste Skill: ${skill.name}\nRequest: ${trimmed}`,
              },
            ],
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const text = data.choices?.[0]?.message?.content ?? '';
          const jsonMatch = text.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            const parsed = JSON.parse(jsonMatch[0]) as Partial<SkillComponentRecipe>;
            const categories = new Set(['surface', 'card', 'callout', 'control', 'text', 'hud', '3d']);
            generated = synthesizeComponentRecipe(trimmed, skill, previewMode, {
              ...(typeof parsed.name === 'string' && parsed.name.trim() ? { name: parsed.name.trim() } : {}),
              ...(typeof parsed.description === 'string' && parsed.description.trim() ? { description: parsed.description.trim() } : {}),
              ...(typeof parsed.category === 'string' && categories.has(parsed.category) ? { category: parsed.category } : {}),
              ...(Array.isArray(parsed.slots) ? { slots: parsed.slots } : {}),
            }, generated.id);
          }
        }
      } catch {
        // Fallback to local token-matched synthesis seamlessly
      }
    }

    setDraftComponent(generated);
    setIsGenerating(false);
  };

  const handleSaveDraftComponent = () => {
    if (!draftComponent) return;
    const updated = appendComponentToLibrarySkill(skill.id, draftComponent);
    if (updated) {
      setSkill(updated);
      setInLibrary(true);
      onSkillUpdated?.(updated);
      setDraftComponent(null);
      setComponentPrompt('');
      setWorkshopNote(`Added "${draftComponent.name}" to ${updated.name} and refreshed SKILL.md.`);
    }
  };

  const tokenCounts = useMemo(() => skillMarkdownTokenCounts(skill), [skill]);
  const tokenLabel = tokenCounts.hasImplementation ? `SKILL.md · AI Pack ~${formatSkillTokenCount(tokenCounts.lean)} tok (full bundle ~${formatSkillTokenCount(tokenCounts.full)})` : `SKILL.md (~${formatSkillTokenCount(tokenCounts.full)} tok)`;

  const modalNode = (
    <div
      className="m2m-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`${skill.name} Taste Skill Details`}
      data-testid="skill-detail-sheet"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 999,
        background: 'var(--m2m-overlay-backdrop)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <style>{`
        @keyframes m2m-skill-swiss-slice {
          0% { clip-path: inset(100% 0 0 0); transform: translateY(10px); }
          100% { clip-path: inset(0 0 0 0); transform: translateY(0); }
        }
        @keyframes m2m-skill-kinetic-rise {
          0% { clip-path: inset(0 0 100% 0); transform: translateY(22px); letter-spacing: 0.08em; }
          100% { clip-path: inset(0 0 0 0); transform: translateY(0); letter-spacing: normal; }
        }
        @keyframes m2m-skill-saas-spring {
          0% { opacity: 0; transform: translateY(16px) scale(0.86); }
          70% { opacity: 1; transform: translateY(-3px) scale(1.03); }
          100% { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes m2m-skill-data-grow {
          0% { opacity: 0.2; transform: scaleY(0.18) translateY(14px); }
          100% { opacity: 1; transform: scaleY(1) translateY(0); }
        }
        @keyframes m2m-skill-sketch-boil {
          0% { transform: rotate(-0.8deg) translate(0px, 0px); }
          25% { transform: rotate(0.9deg) translate(1px, -1px); }
          50% { transform: rotate(-0.5deg) translate(-1px, 1px); }
          75% { transform: rotate(0.7deg) translate(1px, 0.5px); }
          100% { transform: rotate(-0.8deg) translate(0px, 0px); }
        }
        @keyframes m2m-skill-vox-wipe {
          0% { clip-path: inset(0 100% 0 0); transform: translateX(-10px); }
          100% { clip-path: inset(0 0 0 0); transform: translateX(0); }
        }
        @keyframes m2m-skill-anime-slam {
          0% { opacity: 0; transform: scale(1.26) skewX(-12deg) translateX(18px); }
          65% { opacity: 1; transform: scale(0.96) skewX(3deg) translateX(-3px); }
          100% { opacity: 1; transform: scale(1) skewX(0deg) translateX(0); }
        }
        @keyframes m2m-skill-daylight-float {
          0%, 100% { transform: translateY(0px); filter: brightness(1); }
          50% { transform: translateY(-5px); filter: brightness(1.06); }
        }
        @keyframes m2m-skill-obsidian-tilt {
          0%, 100% { transform: perspective(360px) rotateY(-5deg) rotateX(2deg); }
          50% { transform: perspective(360px) rotateY(5deg) rotateX(-2deg); }
        }
        @keyframes m2m-skill-bio-breathe {
          0%, 100% { transform: scale(0.98) translateY(0px); filter: saturate(1); }
          50% { transform: scale(1.03) translateY(-4px); filter: saturate(1.22); }
        }
        @keyframes m2m-skill-bento-tilt {
          0% { opacity: 0; transform: perspective(400px) rotateX(14deg) translateY(14px) scale(0.94); }
          100% { opacity: 1; transform: perspective(400px) rotateX(0deg) translateY(0) scale(1); }
        }
      `}</style>
      <div
        className="m2m-modal"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(820px, 96vw)',
          maxHeight: '90dvh',
          background: 'var(--m2m-bg-elevated)',
          border: '1px solid var(--m2m-border-strong)',
          borderRadius: 'var(--m2m-radius-lg)',
          boxShadow: 'var(--m2m-shadow-high)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          padding: 0,
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid var(--m2m-border-subtle)',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: '12px',
            background: 'var(--m2m-bg-surface)',
          }}
        >
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: 'var(--m2m-text-primary)' }}>
                {skill.name}
              </h2>
              <span className="m2m-badge m2m-mono" style={{ fontSize: '10px' }}>
                {skill.dimensionProfile.toUpperCase()}
              </span>
              <span className="m2m-badge" style={{ fontSize: '10px' }}>
                {skill.components.length} Components
              </span>
              {skill.source === 'customized' && (
                <span className="m2m-badge" style={{ fontSize: '10px', color: 'var(--m2m-ok)' }}>
                  Customized
                </span>
              )}
            </div>
            <p style={{ margin: '5px 0 0', fontSize: '13px', color: 'var(--m2m-text-secondary)', lineHeight: 1.45 }}>
              {skill.tagline}
            </p>
          </div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexShrink: 0, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="m2m-btn"
              style={{ height: '28px', padding: '0 9px', fontSize: '11px' }}
              onClick={() => setReplayTick((t) => t + 1)}
              title="Replay skill entrance animations"
            >
              <Play size={11} /> Replay
            </button>
            <div
              role="group"
              aria-label="Header preview color mode"
              style={{
                display: 'inline-flex',
                padding: '2px',
                borderRadius: 'var(--m2m-radius-sm)',
                background: 'var(--m2m-bg-inset)',
                border: '1px solid var(--m2m-border-subtle)',
                gap: '2px',
              }}
            >
              <button
                type="button"
                data-testid="skill-mode-light"
                className={`m2m-btn ${previewMode === 'light' ? 'm2m-btn-primary' : 'm2m-btn-ghost'}`}
                style={{ height: '24px', padding: '0 8px', fontSize: '11px' }}
                onClick={() => setPreviewMode('light')}
                title="Preview Light / Sunlight mode"
              >
                <Sun size={12} /> Light
              </button>
              <button
                type="button"
                data-testid="skill-mode-dark"
                className={`m2m-btn ${previewMode === 'dark' ? 'm2m-btn-primary' : 'm2m-btn-ghost'}`}
                style={{ height: '24px', padding: '0 8px', fontSize: '11px' }}
                onClick={() => setPreviewMode('dark')}
                title="Preview Dark mode"
              >
                <Moon size={12} /> Dark
              </button>
            </div>
            <button
              type="button"
              className="m2m-icon-btn"
              onClick={onClose}
              aria-label="Close Skill Detail Sheet"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div
          className="m2m-scroll"
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            padding: '18px 20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '18px',
          }}
        >
          {skill.diagnostics && (
            <details data-testid="skill-detail-import-diagnostics" className="m2m-card" style={{ padding: '10px 14px' }} open={skill.diagnostics.errors.length > 0 || skill.diagnostics.warnings.length > 0}>
              <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Import diagnostics · {skill.diagnostics.authoredJson} authored JSON · {skill.diagnostics.synthesizedFromCheatSheet} synthesized</summary>
              <div style={{ display: 'grid', gap: 6, marginTop: 8, fontSize: 12 }}>
                {[...skill.diagnostics.errors, ...skill.diagnostics.warnings].map((warning, i) => <div key={i}>{warning}</div>)}
                {(['light', 'dark'] as const).map((mode) => <div key={mode}>{mode}: ink/surface {skill.diagnostics!.contrast[mode].inkOnSurface.toFixed(2)} · ink/card {skill.diagnostics!.contrast[mode].inkOnCard.toFixed(2)} · mutedInk/card {skill.diagnostics!.contrast[mode].mutedInkOnCard.toFixed(2)} · CTA {skill.diagnostics!.contrast[mode].autoCtaInkOnAccent.toFixed(2)} · accent/surface {skill.diagnostics!.contrast[mode].accentOnSurface.toFixed(2)}</div>)}
              </div>
            </details>
          )}

          {/* 1. Live Motion & Palette Preview with Light / Dark Mode Toggle */}
          <section
            style={{
              border: '1px solid var(--m2m-border-subtle)',
              borderRadius: 'var(--m2m-radius-md)',
              overflow: 'hidden',
              background: 'var(--m2m-bg-panel)',
            }}
          >
            <div
              style={{
                padding: '10px 14px',
                borderBottom: '1px solid var(--m2m-border-subtle)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                flexWrap: 'wrap',
              }}
            >
              <span className="m2m-label" style={{ margin: 0 }}>
                LIVE PALETTE & MOTION PREVIEW
              </span>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="m2m-btn"
                  style={{ height: '26px', padding: '0 9px', fontSize: '11px' }}
                  onClick={() => setReplayTick((t) => t + 1)}
                >
                  <Play size={11} /> Replay Motion
                </button>
                {skill.variableModes && (
                  <div
                    role="group"
                    aria-label="Preview color mode"
                    style={{ display: 'inline-flex', gap: '4px' }}
                  >
                    <button
                      type="button"
                      className={`m2m-btn ${previewMode === 'light' ? 'm2m-btn-primary' : 'm2m-btn-ghost'}`}
                      style={{ height: '26px', padding: '0 9px', fontSize: '11px' }}
                      onClick={() => setPreviewMode('light')}
                    >
                      <Sun size={12} /> Light
                    </button>
                    <button
                      type="button"
                      className={`m2m-btn ${previewMode === 'dark' ? 'm2m-btn-primary' : 'm2m-btn-ghost'}`}
                      style={{ height: '26px', padding: '0 9px', fontSize: '11px' }}
                      onClick={() => setPreviewMode('dark')}
                    >
                      <Moon size={12} /> Dark
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div
              style={{
                padding: '14px 16px',
                background: activePalette.surface,
                color: activePalette.ink,
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <SkillArtworkPreview skill={skill} mode={previewMode} height={152} />
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.08em', color: activePalette.accent }}>
                    {skill.fontPairing.display.toUpperCase()}
                  </div>
                  <div style={{ fontSize: '20px', fontWeight: 800, letterSpacing: '-0.02em', marginTop: '2px' }}>
                    {skill.name}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                  {[
                    { label: 'Surface', val: activePalette.surface },
                    { label: 'Card', val: activePalette.card },
                    { label: 'Ink', val: activePalette.ink },
                    { label: 'Accent', val: activePalette.accent },
                  ].map((sw) => (
                    <span
                      key={sw.label}
                      title={`${sw.label}: ${sw.val}`}
                      style={{
                        width: '22px',
                        height: '22px',
                        borderRadius: '999px',
                        background: sw.val,
                        border: `1.5px solid ${activePalette.border}`,
                        display: 'inline-block',
                      }}
                    />
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <span
                  style={{
                    fontSize: '11px',
                    padding: '3px 9px',
                    borderRadius: '999px',
                    background: activePalette.card,
                    border: `1px solid ${activePalette.border}`,
                    color: activePalette.ink,
                  }}
                >
                  Entrance: {skill.motionSignature.entrance}
                </span>
                <span
                  style={{
                    fontSize: '11px',
                    padding: '3px 9px',
                    borderRadius: '999px',
                    background: activePalette.card,
                    border: `1px solid ${activePalette.border}`,
                    color: activePalette.ink,
                  }}
                >
                  Stagger: {skill.motionDna.staggerCadenceMs}ms
                </span>
                <span
                  style={{
                    fontSize: '11px',
                    padding: '3px 9px',
                    borderRadius: '999px',
                    background: activePalette.accent,
                    color: activePalette.surface,
                    fontWeight: 700,
                  }}
                >
                  {skill.backgroundPreset}
                </span>
              </div>
            </div>
          </section>

          {/* 2. Interactive Visual Component Gallery */}
          <section>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                marginBottom: '10px',
                flexWrap: 'wrap',
              }}
            >
              <span className="m2m-label" style={{ margin: 0 }}>
                VISUAL COMPONENT GALLERY ({skill.components.length} COMPONENTS)
              </span>
              <button
                type="button"
                className="m2m-btn m2m-btn-primary"
                style={{ height: '28px', padding: '0 10px', fontSize: 'var(--m2m-font-md)' }}
                onClick={() => setWorkshopOpen((v) => !v)}
              >
                <Wand2 size={12} /> + Add Component with AI
              </button>
            </div>

            {/* + Add Component with AI Workshop Panel */}
            {workshopOpen && (
              <div
                data-testid="add-component-ai-workshop"
                style={{
                  marginBottom: '12px',
                  padding: '14px',
                  borderRadius: 'var(--m2m-radius-md)',
                  border: '1px solid var(--m2m-border-accent)',
                  background: 'var(--m2m-bg-inset)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ fontSize: 'var(--m2m-font-base)', fontWeight: 700, color: 'var(--m2m-text-primary)' }}>
                  Synthesize a new component matched to {skill.name}
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    className="m2m-input"
                    aria-label="Describe a component to add"
                    placeholder="e.g. Add a pricing card or Add a notification toast"
                    value={componentPrompt}
                    onChange={(e) => setComponentPrompt(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleGenerateComponent();
                    }}
                    style={{ flex: '1 1 240px', height: '34px', fontSize: 'var(--m2m-font-base)' }}
                  />
                  <button
                    type="button"
                    className="m2m-btn m2m-btn-primary"
                    disabled={isGenerating || !componentPrompt.trim()}
                    onClick={() => void handleGenerateComponent()}
                    style={{ height: '34px', padding: '0 12px', fontSize: '12px' }}
                  >
                    <Sparkles size={13} /> {isGenerating ? 'Generating…' : 'Preview Component'}
                  </button>
                </div>

                {draftComponent && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <SkillComponentPreviewCard
                      recipe={draftComponent}
                      surfaceBg={activePalette.surface}
                      cardBg={activePalette.card}
                      ink={activePalette.ink}
                      mutedInk={activePalette.mutedInk}
                      border={activePalette.border}
                      accent={activePalette.accent}
                      secondary={activePalette.secondary}
                      inkDark={activePalette.inkDark}
                      inkLight={activePalette.inkLight}
                    />
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                      <button
                        type="button"
                        className="m2m-btn"
                        onClick={() => setDraftComponent(null)}
                      >
                        Discard
                      </button>
                      <button
                        type="button"
                        className="m2m-btn m2m-btn-primary"
                        onClick={handleSaveDraftComponent}
                      >
                        <Plus size={13} /> Save to My Library Skill
                      </button>
                    </div>
                  </div>
                )}

                {workshopNote && (
                  <div style={{ fontSize: '12px', color: 'var(--m2m-ok)', fontWeight: 600 }}>
                    {workshopNote}
                  </div>
                )}
              </div>
            )}

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
                gap: '10px',
              }}
            >
              {skill.components.map((recipe, idx) => (
                <SkillComponentPreviewCard
                  key={recipe.id}
                  recipe={recipe}
                  skillId={skill.id}
                  surfaceBg={activePalette.surface}
                  cardBg={activePalette.card}
                  ink={activePalette.ink}
                  mutedInk={activePalette.mutedInk}
                  border={activePalette.border}
                  accent={activePalette.accent}
                  secondary={activePalette.secondary}
                  inkDark={activePalette.inkDark}
                  inkLight={activePalette.inkLight}
                  displayFont={skill.fontPairing.display}
                  monoFont={skill.fontPairing.mono}
                  entrance={skill.motionSignature.entrance}
                  staggerDelayMs={Math.min(idx * skill.motionDna.staggerCadenceMs, 480)}
                  replayTick={replayTick}
                  hardShadow={hardShadow}
                />
              ))}
            </div>
          </section>

          {/* 3. Tokens, Motion DNA & Expandable SKILL.md Prompt Preview */}
          <section
            style={{
              border: '1px solid var(--m2m-border-subtle)',
              borderRadius: 'var(--m2m-radius-md)',
              background: 'var(--m2m-bg-panel)',
              padding: '12px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <div>
                <span className="m2m-label" style={{ margin: 0 }}>
                  MOTION DNA &amp; ANTI-SLOP GUARDRAILS
                </span>
                <div className="m2m-mono" style={{ fontSize: '11px', color: 'var(--m2m-text-secondary)', marginTop: '3px' }}>
                  {skill.motionDna.easingFamily} · stagger {skill.motionDna.staggerCadenceMs}ms · overshoot {skill.motionDna.overshootRatio}
                </div>
              </div>
              <button
                type="button"
                className="m2m-btn"
                style={{ height: '28px', padding: '0 10px', fontSize: 'var(--m2m-font-md)' }}
                onClick={() => setShowMarkdown((v) => !v)}
                data-testid="skill-markdown-toggle"
                aria-expanded={showMarkdown}
                title={tokenCounts.hasImplementation ? `AI Pack: ~${tokenCounts.lean} tokens; full bundle: ~${tokenCounts.full} tokens` : undefined}
              >
                {showMarkdown ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                <span>{tokenLabel}</span>
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              {skill.antiSlopBans.map((ban, idx) => (
                <div key={idx} style={{ fontSize: '12px', color: 'var(--m2m-text-secondary)' }}>
                  • {ban}
                </div>
              ))}
            </div>

            {showMarkdown && (
              <pre
                className="m2m-mono"
                data-testid="skill-markdown-preview"
                style={{
                  margin: 0,
                  padding: '12px',
                  borderRadius: 'var(--m2m-radius-sm)',
                  border: '1px solid var(--m2m-border-subtle)',
                  background: 'var(--m2m-bg-inset)',
                  fontSize: '11px',
                  lineHeight: 1.55,
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  maxHeight: '240px',
                  overflowY: 'auto',
                  color: 'var(--m2m-text-primary)',
                }}
              >
                {tokenCounts.hasImplementation ? fullSkillMarkdown(skill) : skill.skillMarkdown}
              </pre>
            )}
          </section>
        </div>

        {/* Sticky Action Bar */}
        <div
          style={{
            padding: '12px 20px',
            borderTop: '1px solid var(--m2m-border-subtle)',
            background: 'var(--m2m-bg-surface)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {inLibrary && <button
              type="button"
              className="m2m-btn"
              style={{ color: 'var(--m2m-danger-text)' }}
              onClick={requestDelete}
            >
              <Trash2 size={14} />
              <span>Delete Skill</span>
            </button>}
            {!inLibrary && <button
              type="button"
              className="m2m-btn"
              onClick={handleToggleLibrary}
            >
              <Star size={14} />
              <span>+ Add to Library</span>
            </button>}

            {canResetDefault && (
              <button
                type="button"
                className="m2m-btn"
                onClick={handleResetDefault}
                title="Reset customized skill back to built-in default"
              >
                <RotateCcw size={13} /> Reset Default
              </button>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="m2m-btn"
              onClick={() => void handleCopyAiPack()}
            >
              {copiedPack ? <Check size={13} /> : <Copy size={13} />}
              <span>{copiedPack ? 'Copied Pack' : 'Copy AI Pack'}</span>
            </button>

            <button
              type="button"
              className="m2m-btn"
              onClick={handleDownloadBundle}
            >
              <Download size={13} /> Download Bundle
            </button>

            {onApplyToProject && (
              <button
                type="button"
                className="m2m-btn m2m-btn-primary"
                onClick={() => {
                  onApplyToProject(skill);
                  onClose();
                }}
              >
                <Sparkles size={13} /> Apply to Project
              </button>
            )}

            {onUseInNewFilm && (
              <button
                type="button"
                className="m2m-btn m2m-btn-primary"
                onClick={() => {
                  onUseInNewFilm(skill);
                  onClose();
                }}
              >
                <Sparkles size={13} /> Use in New Film
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  const content = <>{modalNode}{deletion.modal}</>;
  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};
