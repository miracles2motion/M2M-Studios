import React, { useEffect, useMemo, useState } from 'react';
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
  Wand2,
  X,
} from 'lucide-react';
import { useStudioStore } from '../store/studioStore';
import type { StageLayer } from '../types/motionDoc';
import type { SkillComponentRecipe, TasteSkillSpec } from './tasteSkillTypes';
import { SkillArtworkPreview } from './SkillArtworkPreview';
import { ensureReadableTextAccent, pickReadableInk } from './wcagContrast';
import {
  appendComponentToLibrarySkill,
  buildSkillPromptPack,
  getBuiltinSkillById,
  isSkillInLibrary,
  resetLibrarySkillToDefault,
  toggleStarSkill,
} from './tasteSkillsRegistry';

export interface SkillDetailSheetProps {
  skill: TasteSkillSpec;
  onClose: () => void;
  onSkillUpdated?: (skill: TasteSkillSpec) => void;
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
  mode: 'light' | 'dark'
): SkillComponentRecipe {
  const cleanPrompt = prompt.trim();
  const lower = cleanPrompt.toLowerCase();
  const modePalette = skill.variableModes ? skill.variableModes[mode] : skill.palette;
  const baseRadius = skill.components[0]?.previewRadiusPx ?? 10;

  let category: SkillComponentRecipe['category'] = 'card';
  let slots = ['title', 'body'];
  let accentFill = false;
  let layers: Array<Partial<StageLayer>> = [];

  if (/\b(toast|alert|notification|callout|banner)\b/.test(lower)) {
    category = 'callout';
    slots = ['title', 'message', 'status'];
    layers = [
      {
        kind: 'widget',
        name: cleanPrompt.slice(0, 42),
        widgetKind: 'NotificationToast',
        widthPct: 68,
        entrance: 'popSpring',
      },
    ];
  } else if (/\b(button|cta|pill|badge|chip|tag)\b/.test(lower)) {
    category = 'control';
    slots = ['label'];
    accentFill = true;
    layers = [
      {
        kind: 'shape',
        name: cleanPrompt.slice(0, 42),
        shapeKind: 'pillLine',
        widthPct: 38,
        fillMode: 'solid',
        colorTone: 'accent',
        entrance: 'popSpring',
      },
    ];
  } else if (/\b(stat|metric|kpi|counter|price|pricing)\b/.test(lower)) {
    category = /\b(pricing|card)\b/.test(lower) ? 'card' : 'hud';
    slots = ['value', 'label', 'cta'];
    layers = [
      {
        kind: 'shape',
        name: `${cleanPrompt.slice(0, 32)} Frame`,
        shapeKind: 'frameBox',
        widthPct: 64,
        fillMode: 'glass',
        colorTone: 'accent',
        entrance: 'slideUp',
      },
      {
        kind: 'metric',
        name: `${cleanPrompt.slice(0, 32)} Metric`,
        metricValue: '$49/mo',
        metricLabel: 'Pro tier highlight',
        fontSizeMu: 9.5,
        widthPct: 54,
        align: 'left',
        entrance: 'scaleSnapLock',
      },
    ];
  } else if (/\b(3d|cube|orb|hardware|shader|glass)\b/.test(lower)) {
    category = '3d';
    slots = ['color', 'angle'];
    layers = [
      {
        kind: 'model3d',
        name: cleanPrompt.slice(0, 42),
        assembly3d: 'Primitive3D',
        primitiveShape: 'roundedCube',
        material3d: 'fresnelGlass',
        primitiveColor: modePalette.accent,
        widthPct: 38,
        entrance: 'popSpring',
      },
    ];
  } else if (/\b(title|headline|quote|heading)\b/.test(lower)) {
    category = 'text';
    slots = ['headline', 'subhead'];
    layers = [
      {
        kind: 'text',
        name: cleanPrompt.slice(0, 42),
        text: cleanPrompt.slice(0, 48),
        textRole: 'hero',
        fontSizeMu: 6.0,
        fontWeight: 800,
        widthPct: 78,
        align: 'left',
        entrance: 'wordBlurRise',
      },
    ];
  } else {
    category = 'card';
    slots = ['title', 'body', 'badge'];
    layers = [
      {
        kind: 'shape',
        name: `${cleanPrompt.slice(0, 32)} Surface`,
        shapeKind: 'frameBox',
        widthPct: 68,
        fillMode: 'glass',
        colorTone: 'accent',
        entrance: 'slideUp',
      },
      {
        kind: 'text',
        name: `${cleanPrompt.slice(0, 32)} Copy`,
        text: cleanPrompt.slice(0, 48),
        textRole: 'title',
        fontSizeMu: 4.0,
        fontWeight: 700,
        widthPct: 58,
        align: 'left',
        entrance: 'slideUp',
      },
    ];
  }

  const normalizedName = cleanPrompt
    .replace(/^(add|create|make|build|generate)\s+(a|an|the)?\s*/i, '')
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase()) || 'Custom Component';

  const slug =
    normalizedName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'custom-component';

  return {
    id: `${skill.id}-${slug}-${Date.now().toString(36).slice(-4)}`,
    name: normalizedName.slice(0, 48),
    category,
    description: `Token-matched ${category} synthesized for ${skill.name} (${skill.fontPairing.display}, ${skill.motionDna.staggerCadenceMs}ms cadence).`,
    previewBg: accentFill ? modePalette.accent : modePalette.card,
    previewAccent: accentFill ? modePalette.surface : modePalette.accent,
    previewInk: accentFill ? modePalette.surface : modePalette.ink,
    previewBorder: modePalette.border ?? skill.palette.border,
    previewRadiusPx: category === 'control' ? 999 : baseRadius,
    slots,
    layers,
  };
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
    case 'keynote-bento-hardware':
      return { name: 'm2m-skill-bento-tilt', durationMs: 760, timing: 'cubic-bezier(0.19, 1.18, 0.32, 1)', iteration: '1' };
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
  const isAccentFilled =
    recipe.category === 'callout' ||
    (recipe.category === 'control' && /trigger|cta|button|primary|takeaway/i.test(recipe.name));
  const bg = isAccentFilled ? accent : cardBg;
  const fg = pickReadableInk(bg, ink, surfaceBg);
  const accentColor = accent;
  const readableAccentOnSurface = ensureReadableTextAccent(accentColor, surfaceBg, 4.5);
  const readableAccentOnCard = ensureReadableTextAccent(accentColor, cardBg, 4.5);
  const inkOnAccent = pickReadableInk(accentColor, surfaceBg, ink);
  const brd = border;
  const radius = recipe.previewRadiusPx ?? 10;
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

  const renderSpecimen = () => {
    const rawText = typeof layer0?.text === 'string' ? layer0.text.trim() : '';
    const sampleText =
      rawText && !/^\{\{[^}]+\}\}$/.test(rawText) ? rawText : recipe.name;
    const rawMetric = typeof layer0?.metricValue === 'string' ? layer0.metricValue.trim() : '';
    const sampleMetric =
      rawMetric && !/^\{\{[^}]+\}\}$/.test(rawMetric) ? rawMetric : '+142%';
    const rawMetricLabel = typeof layer0?.metricLabel === 'string' ? layer0.metricLabel.trim() : '';
    const sampleMetricLabel =
      rawMetricLabel && !/^\{\{[^}]+\}\}$/.test(rawMetricLabel) ? rawMetricLabel : recipe.name;

    switch (recipe.category) {
      case 'text':
        return (
          <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span
              style={{
                fontFamily: monoFont,
                fontSize: compact ? '8px' : '8.5px',
                fontWeight: 800,
                letterSpacing: '0.1em',
                color: readableAccentOnSurface,
                textTransform: 'uppercase',
              }}
            >
              {recipe.slots?.[1] ?? 'KICKER'}
            </span>
            <div
              style={{
                fontFamily: displayFont,
                fontSize: compact ? '14px' : '18px',
                fontWeight: 900,
                lineHeight: 1.1,
                letterSpacing: '-0.025em',
                color: pickReadableInk(surfaceBg, ink),
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {renderInlineMarkup(sampleText, readableAccentOnSurface)}
            </div>
            <div style={{ width: '42%', height: '3px', background: accentColor, borderRadius: `${Math.min(radius, 4)}px` }} />
          </div>
        );

      case 'control': {
        const isPill = radius >= 20 || /pill|badge|tag|chip/i.test(recipe.name);
        return (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', width: '100%' }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: compact ? '5px 10px' : isPill ? '6px 14px' : '8px 16px',
                borderRadius: isPill ? '999px' : `${Math.min(radius, 12)}px`,
                background: bg,
                color: fg,
                border: `1.5px solid ${isPill ? readableAccentOnCard : brd}`,
                boxShadow: cardShadow,
                fontFamily: displayFont,
                fontSize: compact ? '10.5px' : '12px',
                fontWeight: 800,
                letterSpacing: isPill ? '0.02em' : '-0.01em',
              }}
            >
              <span
                style={{
                  width: '6px',
                  height: '6px',
                  borderRadius: '999px',
                  background: isAccentFilled ? fg : accentColor,
                }}
              />
              {recipe.name.split(' ').slice(0, 2).join(' ')}
            </span>
          </div>
        );
      }

      case 'callout':
        return (
          <div
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: compact ? '6px 8px' : '8px 11px',
              borderRadius: `${Math.min(radius, 12)}px`,
              background: bg,
              color: fg,
              border: `1px solid ${brd}`,
              borderLeft: `4px solid ${fg}`,
              boxShadow: cardShadow,
            }}
          >
            <span
              style={{
                width: '7px',
                height: '7px',
                borderRadius: '999px',
                background: fg,
                flexShrink: 0,
              }}
            />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div
                style={{
                  fontFamily: displayFont,
                  fontSize: compact ? '10px' : '11.5px',
                  fontWeight: 800,
                  color: fg,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {recipe.name}
              </div>
              {!compact && (
                <div style={{ fontFamily: monoFont, fontSize: '9px', color: fg, opacity: 0.85 }}>
                  LIVE CALLOUT · {recipe.slots?.[0] ?? 'label'}
                </div>
              )}
            </div>
          </div>
        );

      case 'hud':
        return (
          <div
            style={{
              width: '100%',
              padding: compact ? '6px 8px' : '9px 12px',
              borderRadius: `${Math.min(radius, 12)}px`,
              background: cardBg,
              border: `1px solid ${brd}`,
              boxShadow: cardShadow,
              display: 'flex',
              alignItems: 'baseline',
              justifyContent: 'space-between',
              gap: '8px',
            }}
          >
            <span
              style={{
                fontFamily: displayFont,
                fontSize: compact ? '16px' : '22px',
                fontWeight: 900,
                fontVariantNumeric: 'tabular-nums',
                color: readableAccentOnCard,
                lineHeight: 1,
              }}
            >
              {sampleMetric}
            </span>
            <span
              style={{
                fontFamily: monoFont,
                fontSize: compact ? '8px' : '9px',
                color: pickReadableInk(cardBg, mutedInk, ink),
                textTransform: 'uppercase',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {sampleMetricLabel}
            </span>
          </div>
        );

      case 'surface':
        return (
          <div
            style={{
              width: '100%',
              padding: compact ? '7px 8px' : '9px 11px',
              borderRadius: `${Math.min(radius, 12)}px`,
              background: cardBg,
              border: `1px solid ${brd}`,
              boxShadow: cardShadow,
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontFamily: monoFont, fontSize: '8.5px', fontWeight: 700, color: pickReadableInk(cardBg, ink) }}>
                {recipe.name.toUpperCase().slice(0, 18)}
              </span>
              <span style={{ fontFamily: monoFont, fontSize: '8.5px', color: readableAccentOnCard, fontWeight: 800 }}>
                78%
              </span>
            </div>
            <div style={{ width: '100%', height: '7px', borderRadius: '999px', background: surfaceBg, overflow: 'hidden', border: `1px solid ${brd}` }}>
              <div style={{ width: '78%', height: '100%', background: accentColor, borderRadius: '999px' }} />
            </div>
            {!compact && (
              <div style={{ display: 'flex', gap: '4px' }}>
                <div style={{ flex: 2, height: '4px', borderRadius: '999px', background: accentColor, opacity: 0.7 }} />
                <div style={{ flex: 1, height: '4px', borderRadius: '999px', background: mutedInk, opacity: 0.35 }} />
              </div>
            )}
          </div>
        );

      case '3d':
        return (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%' }}>
            <svg viewBox="0 0 140 68" width="120" height={compact ? 48 : 62}>
              <ellipse cx="70" cy="58" rx="34" ry="6" fill={ink} opacity="0.22" />
              <polygon points="70,8 106,24 70,40 34,24" fill={cardBg} stroke={readableAccentOnSurface} strokeWidth="1.8" />
              <polygon points="34,24 70,40 70,56 34,40" fill={surfaceBg} stroke={brd} strokeWidth="1.2" />
              <polygon points="106,24 70,40 70,56 106,40" fill={accentColor} fillOpacity="0.28" stroke={readableAccentOnSurface} strokeWidth="1.5" />
            </svg>
          </div>
        );

      case 'card':
      default:
        return (
          <div
            style={{
              width: '100%',
              background: cardBg,
              color: pickReadableInk(cardBg, ink),
              border: `1.5px solid ${brd}`,
              borderRadius: `${Math.min(radius, 16)}px`,
              padding: compact ? '7px 9px' : '10px 12px',
              boxShadow: cardShadow,
              display: 'flex',
              flexDirection: 'column',
              gap: '5px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
              <span
                style={{
                  fontFamily: displayFont,
                  fontSize: compact ? '10.5px' : '12px',
                  fontWeight: 800,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {recipe.name}
              </span>
              <span
                style={{
                  fontSize: '8.5px',
                  fontWeight: 800,
                  padding: '1px 6px',
                  borderRadius: `${Math.min(radius, 999)}px`,
                  background: accentColor,
                  color: inkOnAccent,
                  flexShrink: 0,
                }}
              >
                {recipe.slots?.[0] ?? 'CARD'}
              </span>
            </div>
            <div style={{ width: '82%', height: '4px', borderRadius: '2px', background: pickReadableInk(cardBg, ink), opacity: 0.28 }} />
            {!compact && (
              <div style={{ width: '58%', height: '4px', borderRadius: '2px', background: pickReadableInk(cardBg, ink), opacity: 0.16 }} />
            )}
          </div>
        );
    }
  };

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
          background: surfaceBg,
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
    if (skill.variableModes) {
      const m = skill.variableModes[previewMode];
      return {
        surface: m.surface,
        card: m.card,
        ink: m.ink,
        mutedInk: m.mutedInk ?? skill.palette.mutedInk,
        border: m.border ?? skill.palette.border,
        accent: m.accent,
      };
    }
    return {
      surface: skill.palette.surface,
      card: skill.palette.card,
      ink: skill.palette.ink,
      mutedInk: skill.palette.mutedInk,
      border: skill.palette.border,
      accent: skill.palette.accent,
    };
  }, [skill, previewMode]);

  const canResetDefault = Boolean(getBuiltinSkillById(skill.id)) && skill.source === 'customized';

  const handleToggleLibrary = () => {
    const res = toggleStarSkill(skill.id);
    setInLibrary(res.inLibrary);
    if (res.skill) {
      setSkill(res.skill);
      onSkillUpdated?.(res.skill);
    }
  };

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
    triggerTextDownload(`${skill.id}.SKILL.md`, skill.skillMarkdown, 'text/markdown;charset=utf-8');
    triggerTextDownload(
      `${skill.id}.components.json`,
      JSON.stringify(
        {
          skillId: skill.id,
          name: skill.name,
          dimensionProfile: skill.dimensionProfile,
          palette: skill.palette,
          variableModes: skill.variableModes,
          motionDna: skill.motionDna,
          components: skill.components,
        },
        null,
        2
      ),
      'application/json;charset=utf-8'
    );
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
            generated = {
              ...generated,
              name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : generated.name,
              description:
                typeof parsed.description === 'string' && parsed.description.trim()
                  ? parsed.description.trim()
                  : generated.description,
              slots: Array.isArray(parsed.slots) ? parsed.slots.map(String).slice(0, 5) : generated.slots,
            };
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

  const approxTokens = Math.round(skill.skillMarkdown.length / 4);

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
                style={{ height: '28px', padding: '0 10px', fontSize: '11.5px' }}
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
                <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--m2m-text-primary)' }}>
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
                    style={{ flex: '1 1 240px', height: '34px', fontSize: '12.5px' }}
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
                style={{ height: '28px', padding: '0 10px', fontSize: '11.5px' }}
                onClick={() => setShowMarkdown((v) => !v)}
              >
                {showMarkdown ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                <span>SKILL.md (~{approxTokens} tok)</span>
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
                {skill.skillMarkdown}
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
            <button
              type="button"
              className={`m2m-btn ${inLibrary ? 'm2m-btn-primary' : ''}`}
              onClick={handleToggleLibrary}
            >
              <Star size={14} />
              <span>{inLibrary ? '★ In Library' : '+ Add to Library'}</span>
            </button>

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

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};
