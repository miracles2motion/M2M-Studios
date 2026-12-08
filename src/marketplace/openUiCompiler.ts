import type { StageLayer } from '../types/motionDoc';
import type {
  MotionDna,
  SkillComponentRecipe,
  SkillVariableModePalette,
  SkillVariableModes,
  TasteSkillSpec,
} from './tasteSkillTypes';
import { renderSkillMarkdown } from './tasteSkillsRegistry';

type JsonRecord = Record<string, unknown>;

function asRecord(val: unknown): JsonRecord {
  return val && typeof val === 'object' && !Array.isArray(val) ? (val as JsonRecord) : {};
}

function asString(val: unknown, fallback = ''): string {
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : fallback;
}

function asNumber(val: unknown, fallback: number): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const parsed = parseFloat(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function pickColor(obj: JsonRecord, keys: string[], fallback: string): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(val.trim())) {
      return val.trim();
    }
  }
  return fallback;
}

function extractModePalette(
  raw: JsonRecord,
  fallback: SkillVariableModePalette
): SkillVariableModePalette {
  return {
    surface: pickColor(
      raw,
      ['openui_bg', 'bg', 'background', 'surface', 'canvas', 'mica_base'],
      fallback.surface
    ),
    card: pickColor(
      raw,
      ['openui_fg', 'openui_card', 'card', 'surface_elevated', 'layer', 'elevated'],
      fallback.card
    ),
    ink: pickColor(
      raw,
      ['openui_text_primary', 'text_primary', 'ink', 'text', 'foreground'],
      fallback.ink
    ),
    mutedInk: pickColor(
      raw,
      ['openui_text_secondary', 'text_secondary', 'muted', 'muted_ink', 'subtle_text'],
      fallback.mutedInk ?? '#605E5C'
    ),
    border: pickColor(
      raw,
      ['openui_border', 'border', 'stroke', 'hairline', 'divider'],
      fallback.border ?? '#E1DFDD'
    ),
    accent: pickColor(
      raw,
      ['openui_accent', 'openui_brand', 'accent', 'brand', 'primary'],
      fallback.accent
    ),
  };
}

function extractMotionDna(foundations: JsonRecord, ui: JsonRecord): MotionDna {
  const m = asRecord(foundations.motion ?? ui.motion ?? asRecord(ui.openuiTheme).motion);
  const easingFamily = asString(
    m.easingFamily ?? m.easing ?? m.decelerate ?? m.standard_easing,
    'cubic-bezier(0.1, 0.9, 0.2, 1)'
  );
  const staggerCadenceMs = Math.max(
    20,
    Math.min(250, asNumber(m.staggerCadenceMs ?? m.stagger_ms ?? m.cadence_ms, 55))
  );
  const overshootRatio = Math.max(
    0,
    Math.min(0.4, asNumber(m.overshootRatio ?? m.overshoot, 0.03))
  );
  const velocityPeak = Math.max(
    0.5,
    Math.min(4, asNumber(m.velocityPeak ?? m.velocity, 1.75))
  );
  const axesRaw = Array.isArray(m.spatialAxes) ? m.spatialAxes : ['y', 'scale'];
  const spatialAxes = axesRaw
    .map((a) => (typeof a === 'string' ? a : ''))
    .filter(Boolean);

  return {
    easingFamily,
    staggerCadenceMs,
    overshootRatio,
    velocityPeak,
    spatialAxes: spatialAxes.length ? spatialAxes : ['y', 'scale'],
  };
}

const EXCLUDED_CONTROL_RE =
  /\b(scrollbar|scroll_bar|radio|checkbox|check_box|slider|thumb|caret|splitter|resize|separator|divider|tooltip_arrow|focus_ring|track_bar|spinner_dot)\b/i;

const PRIORITY_MATCHERS: Array<{
  pattern: RegExp;
  category: SkillComponentRecipe['category'];
  priority: number;
  slots: string[];
}> = [
  { pattern: /\b(card|panel|tile|surface_card)\b/i, category: 'card', priority: 1, slots: ['title', 'body'] },
  { pattern: /\b(flyout|elevated|popover|menu|sheet)\b/i, category: 'surface', priority: 2, slots: ['header', 'items'] },
  { pattern: /\b(dialog|modal|alert_dialog)\b/i, category: 'card', priority: 3, slots: ['title', 'message', 'cta'] },
  { pattern: /\b(callout|banner|toast|infobar|info_bar|notification)\b/i, category: 'callout', priority: 4, slots: ['title', 'detail'] },
  { pattern: /\b(button|cta|action_button|primary_button)\b/i, category: 'control', priority: 5, slots: ['label'] },
  { pattern: /\b(chip|badge|pill|tag)\b/i, category: 'control', priority: 6, slots: ['label'] },
  { pattern: /\b(input|textbox|text_field|search|command_bar)\b/i, category: 'control', priority: 7, slots: ['placeholder'] },
  { pattern: /\b(list_item|nav_item|row|listitem)\b/i, category: 'surface', priority: 8, slots: ['title', 'meta'] },
  { pattern: /\b(title|headline|display|header|typography)\b/i, category: 'text', priority: 9, slots: ['headline'] },
];

function buildLayersForCategory(
  name: string,
  category: SkillComponentRecipe['category']
): Array<Partial<StageLayer>> {
  if (category === 'text') {
    return [
      {
        kind: 'text',
        name,
        text: name,
        textRole: 'hero',
        fontSizeMu: 6.0,
        fontWeight: 700,
        widthPct: 78,
        align: 'left',
        entrance: 'slideUp',
      },
    ];
  }
  if (category === 'callout') {
    return [
      {
        kind: 'widget',
        name,
        widgetKind: 'NotificationToast',
        widthPct: 68,
        entrance: 'popSpring',
      },
    ];
  }
  if (category === 'control') {
    return [
      {
        kind: 'shape',
        name,
        shapeKind: 'pillLine',
        widthPct: 38,
        fillMode: 'solid',
        colorTone: 'accent',
        entrance: 'popSpring',
      },
    ];
  }
  return [
    {
      kind: 'shape',
      name: `${name} Surface`,
      shapeKind: 'frameBox',
      widthPct: 66,
      fillMode: 'glass',
      colorTone: 'accent',
      entrance: 'slideUp',
    },
    {
      kind: 'text',
      name: `${name} Title`,
      text: name,
      textRole: 'title',
      fontSizeMu: 4.0,
      fontWeight: 700,
      widthPct: 58,
      align: 'left',
      entrance: 'slideUp',
    },
  ];
}

interface RawTokenCandidate {
  id: string;
  name: string;
  description: string;
  category: SkillComponentRecipe['category'];
  priority: number;
  radiusPx: number;
  slots: string[];
  accentFill: boolean;
}

function distillTokensToRecipes(
  rawTokens: unknown[],
  palette: TasteSkillSpec['palette'],
  defaultCardRadius: number,
  defaultControlRadius: number,
  slug: string
): SkillComponentRecipe[] {
  const candidates: RawTokenCandidate[] = [];
  const seenIds = new Set<string>();

  for (const item of rawTokens) {
    const rec = asRecord(item);
    const rawName = asString(rec.name ?? rec.id ?? rec.token ?? rec.component ?? rec.type);
    const rawRole = asString(rec.role ?? rec.kind ?? rec.category ?? rec.description);
    const combined = `${rawName} ${rawRole}`.trim();
    if (!combined || EXCLUDED_CONTROL_RE.test(combined)) continue;

    const match = PRIORITY_MATCHERS.find((m) => m.pattern.test(combined));
    if (!match) continue;

    const id = `${slug}-${rawName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')}`;
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);

    const isAccent = /\b(primary|accent|cta|button|badge)\b/i.test(combined);
    const radiusPx = asNumber(
      rec.radius_dp ?? rec.radiusPx ?? rec.borderRadius,
      match.category === 'control' ? defaultControlRadius : defaultCardRadius
    );

    candidates.push({
      id,
      name: rawName
        .replace(/[_-]+/g, ' ')
        .replace(/\b\w/g, (ch) => ch.toUpperCase()),
      description:
        asString(rec.description) ||
        `Compiled ${match.category} component from OpenUI design tokens.`,
      category: match.category,
      priority: match.priority,
      radiusPx,
      slots: match.slots,
      accentFill: isAccent,
    });
  }

  candidates.sort((a, b) => a.priority - b.priority);
  const selected = candidates.slice(0, 10);

  // Ensure a rich 6-10 component motion kit even when source tokens[] is compact
  const canonicalFallbacks: RawTokenCandidate[] = [
    {
      id: `${slug}-surface-card`,
      name: 'Elevated Surface Card',
      description: 'Primary layered container with system hairline border.',
      category: 'card',
      priority: 1,
      radiusPx: defaultCardRadius,
      slots: ['title', 'body'],
      accentFill: false,
    },
    {
      id: `${slug}-flyout-panel`,
      name: 'Acrylic Flyout Panel',
      description: 'Floating surface for contextual controls and quick previews.',
      category: 'surface',
      priority: 2,
      radiusPx: defaultCardRadius,
      slots: ['header', 'items'],
      accentFill: false,
    },
    {
      id: `${slug}-dialog-sheet`,
      name: 'System Content Dialog',
      description: 'Focused modal card for key confirmations and highlights.',
      category: 'card',
      priority: 3,
      radiusPx: defaultCardRadius,
      slots: ['title', 'message', 'cta'],
      accentFill: false,
    },
    {
      id: `${slug}-callout-toast`,
      name: 'Notification Callout',
      description: 'Transient system toast banner with accent indicator.',
      category: 'callout',
      priority: 4,
      radiusPx: defaultCardRadius,
      slots: ['title', 'detail'],
      accentFill: false,
    },
    {
      id: `${slug}-primary-button`,
      name: 'Accent Action Button',
      description: 'High-contrast system primary action button.',
      category: 'control',
      priority: 5,
      radiusPx: defaultControlRadius,
      slots: ['label'],
      accentFill: true,
    },
    {
      id: `${slug}-status-badge`,
      name: 'Semantic Status Pill',
      description: 'Compact metadata badge tuned to system typography.',
      category: 'control',
      priority: 6,
      radiusPx: 999,
      slots: ['label'],
      accentFill: true,
    },
    {
      id: `${slug}-display-title`,
      name: 'System Display Header',
      description: 'Crisp OS typographic headline lockup.',
      category: 'text',
      priority: 9,
      radiusPx: defaultControlRadius,
      slots: ['headline'],
      accentFill: false,
    },
  ];

  for (const fb of canonicalFallbacks) {
    if (selected.length >= 6) break;
    if (!seenIds.has(fb.id)) {
      seenIds.add(fb.id);
      selected.push(fb);
    }
  }

  return selected.slice(0, 10).map((c) => ({
    id: c.id,
    name: c.name,
    category: c.category,
    description: c.description,
    previewBg: c.accentFill ? palette.accent : palette.card,
    previewAccent: c.accentFill ? palette.ink : palette.accent,
    previewInk: c.accentFill ? '#FFFFFF' : palette.ink,
    previewBorder: palette.border,
    previewRadiusPx: c.radiusPx,
    slots: c.slots,
    layers: buildLayersForCategory(c.name, c.category),
  }));
}

export function compileOpenUiDesignSystem(
  uiJson: unknown,
  foundationsJson?: unknown
): TasteSkillSpec {
  const ui = asRecord(uiJson);
  const foundations = asRecord(foundationsJson ?? ui.foundations);
  const theme = asRecord(ui.openuiTheme ?? foundations.openuiTheme ?? ui.theme ?? ui);

  const rawName = asString(
    ui.name ??
      ui.title ??
      theme.name ??
      foundations.name ??
      ui.designSystem ??
      'Compiled OpenUI Design System'
  );
  const slug =
    rawName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'openui-system';

  const lightColorsRaw = asRecord(
    theme.light_colors ?? foundations.light_colors ?? ui.light_colors
  );
  const darkColorsRaw = asRecord(
    theme.dark_colors ?? foundations.dark_colors ?? ui.dark_colors
  );

  const lightPalette = extractModePalette(lightColorsRaw, {
    surface: '#F3F3F3',
    card: '#FFFFFF',
    ink: '#1A1A1A',
    mutedInk: '#5C5C5C',
    border: '#E5E5E5',
    accent: '#0067C0',
  });

  const darkPalette = extractModePalette(darkColorsRaw, {
    surface: '#202020',
    card: '#2B2B2B',
    ink: '#FFFFFF',
    mutedInk: '#C5C5C5',
    border: '#3D3D3D',
    accent: '#60CDFF',
  });

  const variableModes: SkillVariableModes = {
    activeMode: 'light',
    light: lightPalette,
    dark: darkPalette,
  };

  const secondaryColor = pickColor(
    lightColorsRaw,
    ['openui_accent_secondary', 'secondary', 'openui_brand_secondary'],
    darkPalette.accent
  );

  const palette: TasteSkillSpec['palette'] = {
    surface: lightPalette.surface,
    card: lightPalette.card,
    ink: lightPalette.ink,
    mutedInk: lightPalette.mutedInk ?? '#5C5C5C',
    accent: lightPalette.accent,
    secondary: secondaryColor,
    border: lightPalette.border ?? '#E5E5E5',
  };

  const radii = asRecord(theme.radii_dp ?? foundations.radii_dp ?? ui.radii_dp ?? ui.radii);
  const cardRadius = asNumber(radii.card ?? radii.lg ?? radii.overlay ?? radii.medium, 8);
  const controlRadius = asNumber(radii.control ?? radii.sm ?? radii.button, 4);

  const typo = asRecord(
    theme.typography ?? foundations.typography ?? ui.typography
  );
  const fontPairing = {
    display: asString(
      typo.display ?? typo.title ?? typo.font_family ?? typo.family,
      'Segoe UI Variable Display / Inter'
    ),
    body: asString(
      typo.body ?? typo.font_family ?? typo.family,
      'Segoe UI Variable Text / Inter'
    ),
    mono: asString(typo.mono ?? typo.code, 'Cascadia Mono / JetBrains Mono'),
  };

  const motionDna = extractMotionDna(foundations, ui);

  const rawTokens = Array.isArray(ui.tokens)
    ? ui.tokens
    : Array.isArray(foundations.tokens)
      ? foundations.tokens
      : Array.isArray(ui.components)
        ? ui.components
        : [];

  const components = distillTokensToRecipes(
    rawTokens,
    palette,
    cardRadius,
    controlRadius,
    slug
  );

  const specBase: Omit<TasteSkillSpec, 'skillMarkdown'> = {
    id: `openui-${slug}`,
    name: rawName,
    tagline:
      asString(ui.description ?? ui.tagline ?? foundations.description) ||
      `Compiled OpenUI 1.0 design system with synced Light & Dark modes and ${components.length} distilled motion components.`,
    dimensionProfile: '2d',
    category: 'os-design-system',
    autoinvoke: false,
    keywords: [slug, 'openui', 'design-system', 'os', 'ui'],
    fontPairing,
    motionSignature: {
      entrance: 'slideUp',
      easing: 'easeOut',
      transitionOut: 'blurCrossfade',
      staggerSec: Number((motionDna.staggerCadenceMs / 1000).toFixed(3)),
    },
    motionDna,
    tasteDials: {
      motionIntensity: 62,
      visualDensity: 66,
      spatialVariance: 36,
    },
    palette,
    variableModes,
    backgroundPreset: 'dotMatrixMargin',
    stageMood: 'alabasterGrid',
    antiSlopBans: [
      `Respect ${rawName} surface hierarchy and ${cardRadius}px/${controlRadius}px corner radii`,
      'Never mix unstyled raw HTML controls or off-system neon glows',
      'Always use synced Light/Dark variableModes tokens',
    ],
    components,
    source: 'imported-openui',
    starred: true,
    updatedAt: Date.now(),
  };

  let skillMarkdown = renderSkillMarkdown(specBase);
  if (skillMarkdown.length > 4400) {
    skillMarkdown = `${skillMarkdown.slice(0, 4350)}\n`;
  }

  return {
    ...specBase,
    skillMarkdown,
  };
}
