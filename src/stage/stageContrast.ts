import { isDarkStageMood, isSolidBackground, type BeatNode, type MotionDoc, type StageLayer } from '../types/motionDoc';
import { measureLayerBox } from '../ops/layerBounds';

export interface AccessibleStagePalette {
  isDarkStage: boolean;
  bgBaseHex: string;
  bgGradient: string;
  fgPrimary: string;
  fgSecondary: string;
  fgAccent: string;
  fgAccent2: string;
  cardBg: string;
  cardBorder: string;
  gridStroke: string;
  primaryContrast: number;
  accentContrast: number;
}

function parseHexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 0,
      parseInt(clean[1] + clean[1], 16) || 0,
      parseInt(clean[2] + clean[2], 16) || 0,
    ];
  }
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function srgbToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHexToRgb(hex);
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Resolve authored layer paint literally. Palette contrast correction applies only to theme tokens;
 * explicit custom hex stays exact, and local-surface contrast remains an authoring choice. */
export function resolveTextLayerColor(
  layer: Pick<StageLayer, 'colorTone' | 'customColor'>,
  palette: Pick<AccessibleStagePalette, 'fgPrimary' | 'fgSecondary' | 'fgAccent'> & Partial<AccessibleStagePalette>
): string {
  if (layer.colorTone === 'accent') return palette.fgAccent;
  if (layer.colorTone === 'secondary') return palette.fgSecondary;
  if (layer.colorTone === 'custom' && layer.customColor) return resolveStageColorToken(layer.customColor, palette) ?? layer.customColor;
  return palette.fgPrimary;
}

function resolveStageColorToken(value: string, palette: Partial<AccessibleStagePalette>): string | undefined {
  const token = value.match(/^(?:var\(--(?:skill|m2m)-([a-zA-Z]+)\)|\{\{\s*(?:(?:palette|skill|tokens)\.)?([A-Za-z]+)\s*\}\}|token:([A-Za-z]+)|([A-Za-z]+))$/)?.slice(1).find(Boolean);
  const colors: Record<string, string | undefined> = { surface: palette.bgBaseHex, card: palette.cardBg, ink: palette.fgPrimary, mutedInk: palette.fgSecondary, border: palette.cardBorder, accent: palette.fgAccent, secondary: palette.fgAccent2 };
  return token ? colors[token] : undefined;
}

/**
 * Shifts a hex color iteratively toward white (on dark grounds) or black (on light grounds)
 * until `contrastRatio(candidate, bgHex) >= minRatio`, preserving hue vibrancy!
 */
export function ensureMinContrast(fgHex: string, bgHex: string, minRatio: number): string {
  if (contrastRatio(fgHex, bgHex) >= minRatio) return fgHex;
  const bgLum = relativeLuminance(bgHex);
  const targetRgb: [number, number, number] = bgLum < 0.35 ? [255, 255, 255] : [8, 10, 16];
  const [r0, g0, b0] = parseHexToRgb(fgHex);

  for (let step = 1; step <= 24; step++) {
    const u = step / 24;
    const candidate = rgbToHex(
      r0 + (targetRgb[0] - r0) * u,
      g0 + (targetRgb[1] - g0) * u,
      b0 + (targetRgb[2] - b0) * u
    );
    if (contrastRatio(candidate, bgHex) >= minRatio) {
      return candidate;
    }
  }
  return rgbToHex(targetRgb[0], targetRgb[1], targetRgb[2]);
}

/**
 * Highlight-sweep marker band — ONE rule shared by the stage (CSS) and the
 * export engine (canvas).
 *
 * The band sits BEHIND text, so its colour decides whether it reads as a
 * highlighter tint or as a dirty drop shadow. It is therefore ALWAYS the
 * pure accent hue (never blended toward the text colour — that blend inverts
 * meaning across stage polarity and produced a near-black smear under dark
 * text on light stages); only its strength adapts: ~34% opacity on light
 * stages, ~60% on dark stages where a tint needs more presence.
 */
export interface HighlightMarkerFill {
  cssColor: string;
  canvasFill: string;
}

export function resolveHighlightMarker(
  palette: Pick<AccessibleStagePalette, 'isDarkStage' | 'fgAccent'>
): HighlightMarkerFill {
  const [r, g, b] = parseHexToRgb(palette.fgAccent);
  const accentHex = rgbToHex(r, g, b);
  if (!palette.isDarkStage) {
    return {
      cssColor: `color-mix(in srgb, ${accentHex} 34%, transparent)`,
      canvasFill: `${accentHex}57`,
    };
  }
  return {
    cssColor: `color-mix(in srgb, ${accentHex} 60%, transparent)`,
    canvasFill: `${accentHex}99`,
  };
}

/**
 * Returns a MotionDoc with `beat.backgroundOverride` merged into `doc.background` when
 * `beat.backgroundOverride.enabled === true`, allowing per-beat custom backgrounds while
 * defaulting cleanly to the global film background.
 */
export function resolveBeatEffectiveDoc(doc: MotionDoc, beat?: BeatNode | null): MotionDoc {
  if (!beat?.backgroundOverride?.enabled) return doc;
  return {
    ...doc,
    background: {
      ...doc.background,
      stageMood: beat.backgroundOverride.stageMood,
      family: beat.backgroundOverride.family,
      preset: beat.backgroundOverride.preset,
      customBgColor: beat.backgroundOverride.customBgColor ?? doc.background.customBgColor,
      envPreset: beat.backgroundOverride.envPreset ?? doc.background.envPreset,
      envIntensity: beat.backgroundOverride.envIntensity ?? doc.background.envIntensity,
      envBounceColor: beat.backgroundOverride.envBounceColor ?? doc.background.envBounceColor,
      envBounceIntensity: beat.backgroundOverride.envBounceIntensity ?? doc.background.envBounceIntensity,
    },
  };
}

export function resolveStageMode(doc: MotionDoc, beat?: BeatNode | null): 'light' | 'dark' {
  const effective = resolveBeatEffectiveDoc(doc, beat);
  const solid = isSolidBackground(effective.background) ? effective.background.customBgColor : undefined;
  if (solid) return relativeLuminance(solid) < 0.179 ? 'dark' : 'light';
  if (beat?.backgroundOverride?.enabled) return isDarkStageMood(beat.backgroundOverride.stageMood) ? 'dark' : 'light';
  return doc.brandKit.variableModes?.activeMode ?? (isDarkStageMood(effective.background.stageMood) ? 'dark' : 'light');
}

export function resolveLayerBackingFill(layer: StageLayer, siblings: readonly StageLayer[], fallback: string, doc?: MotionDoc, beat?: BeatNode | null, palette?: object): string {
  const hex = (value: unknown): string | undefined => typeof value === 'string' && /^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(value) ? value : undefined;
  const semantic = (value: unknown): string | undefined => {
    if (typeof value !== 'string') return undefined;
    const token = value.match(/^(?:var\(--(?:skill|m2m)-([a-zA-Z]+)\)|\{\{\s*(?:(?:palette|skill|tokens)\.)?([A-Za-z]+)\s*\}\}|token:([A-Za-z]+)|([A-Za-z]+))$/)?.slice(1).find(Boolean);
    if (!token) return undefined;
    if (palette && token in palette) return hex((palette as Record<string, unknown>)[token]);
    if (!doc) return undefined;
    const mode = doc.brandKit.variableModes?.[resolveStageMode(doc, beat)];
    if (mode && token in mode) return hex((mode as unknown as Record<string, unknown>)[token]);
    if (token === 'accent') return hex(doc.brandKit.accent);
    if (token === 'secondary') return hex(doc.brandKit.secondary);
    return undefined;
  };
  const box = hex(layer.boxStyle?.fill) ?? semantic(layer.boxStyle?.fill);
  if (box) return box;
  if (layer.groupId) {
    const aspect = doc?.format.aspectRatio ?? '16:9';
    const target = measureLayerBox(layer, aspect);
    const cx = (target.left + target.right) / 2, cy = (target.top + target.bottom) / 2;
    const backing = siblings.filter((other) => other.id !== layer.id && other.groupId === layer.groupId && other.z <= layer.z && other.opacity > 0.25 && (other.kind === 'vector' || other.kind === 'shape'))
      .map((other, index) => {
        const paint = other.vectorFill?.kind === 'solid' && (other.vectorFill.opacity ?? 1) > 0.25 ? other.vectorFill.color : undefined;
        const fill = hex(other.boxStyle?.fill) ?? semantic(other.boxStyle?.fill) ?? (other.kind === 'vector' ? hex(paint) ?? semantic(paint) : hex(other.customColor) ?? semantic(other.customColor) ?? (paint !== '#FFFFFF' ? hex(paint) ?? semantic(paint) : undefined));
        const bounds = fill ? measureLayerBox(other, aspect) : undefined;
        const covers = bounds && cx >= bounds.left - 0.5 && cx <= bounds.right + 0.5 && cy >= bounds.top - 0.5 && cy <= bounds.bottom + 0.5;
        return { other, index, fill, covers };
      })
      .filter((entry) => entry.fill && entry.covers)
      .sort((a, b) => b.other.z - a.other.z || b.index - a.index)[0];
    if (backing?.fill) return backing.fill;
  }
  return fallback;
}

export function resolveAccessibleStagePalette(
  doc: MotionDoc,
  beat?: BeatNode | null
): AccessibleStagePalette {
  const effectiveDoc = resolveBeatEffectiveDoc(doc, beat);
  const { stageMood, counterLightTone } = effectiveDoc.background;
  const { brandKit } = effectiveDoc;
  const solidColor = isSolidBackground(effectiveDoc.background) ? effectiveDoc.background.customBgColor : undefined;
  const modeName = resolveStageMode(doc, beat);
  const mode = brandKit.variableModes?.[modeName];
  const isDarkStage = solidColor ? relativeLuminance(solidColor) < 0.179 : mode ? modeName === 'dark' : isDarkStageMood(stageMood);

  let bgBaseHex = brandKit.paperWarm || '#F6F5F0';
  let bgGradient = bgBaseHex;

  switch (stageMood) {
    case 'warmPaper':
      bgBaseHex = '#F4EFE2';
      bgGradient = 'linear-gradient(160deg, #F8F4E9 0%, #E7DFCA 100%)';
      break;
    case 'alabasterGrid':
      bgBaseHex = '#EAF3EF';
      bgGradient = 'linear-gradient(160deg, #F2F8F5 0%, #D7E8E1 100%)';
      break;
    case 'editorialIvory':
      bgBaseHex = '#FAF1DC';
      bgGradient = 'linear-gradient(155deg, #FDF7E8 0%, #EADBC0 100%)';
      break;
    case 'studioCyclorama':
      bgBaseHex = '#E9EFF8';
      bgGradient = 'radial-gradient(circle at 50% 32%, #F8FAFE 0%, #D4DFEF 100%)';
      break;
    case 'studioCycloramaWhite':
      bgBaseHex = '#FFFFFF';
      bgGradient = '#FFFFFF';
      break;
    case 'studioCycloramaDark':
      bgBaseHex = '#0B0D12';
      bgGradient = '#0B0D12';
      break;
    case 'brandWash':
      bgBaseHex = '#ECEFFA';
      bgGradient = `linear-gradient(145deg, #F5F6FC 0%, ${brandKit.accent}24 55%, ${brandKit.secondary}20 100%)`;
      break;
    case 'obsidianInk': {
      bgBaseHex = '#0A0C14';
      const counter =
        counterLightTone === 'sky'
          ? '#1A3448'
          : counterLightTone === 'sand'
          ? '#2C2318'
          : counterLightTone === 'sage'
          ? '#172C24'
          : `${brandKit.accent}33`;
      bgGradient = `radial-gradient(circle at 22% 18%, ${counter} 0%, #090B12 72%)`;
      break;
    }
    case 'mineralSlate':
      bgBaseHex = '#121824';
      bgGradient = 'linear-gradient(160deg, #1A2334 0%, #0C1019 100%)';
      break;
    case 'midnightNavy':
      bgBaseHex = '#09172C';
      bgGradient = 'radial-gradient(circle at 76% 20%, #15345E 0%, #071122 76%)';
      break;
    case 'emeraldNocturne':
      bgBaseHex = '#08201A';
      bgGradient = 'radial-gradient(circle at 25% 22%, #134436 0%, #061713 76%)';
      break;
    case 'espressoVelvet':
      bgBaseHex = '#1E130D';
      bgGradient = 'radial-gradient(circle at 30% 20%, #3A2316 0%, #140C08 78%)';
      break;
    case 'cyberViolet':
      bgBaseHex = '#140B28';
      bgGradient = 'radial-gradient(circle at 74% 24%, #2F185C 0%, #0D071B 76%)';
      break;
    case 'crimsonNoir':
      bgBaseHex = '#200A12';
      bgGradient = 'radial-gradient(circle at 28% 22%, #461426 0%, #14060B 78%)';
      break;
  }

  if (solidColor) { bgBaseHex = solidColor; bgGradient = solidColor; }
  else if (mode?.surface) { bgBaseHex = mode.surface; bgGradient = mode.surface; }
  else if (isSolidBackground(effectiveDoc.background)) bgGradient = bgBaseHex;

  const rawPrimary = mode?.ink ?? (isDarkStage ? brandKit.inkLight || '#F5F6FA' : brandKit.inkDark || '#0B0D14');
  const rawSecondary = mode?.mutedInk ?? (isDarkStage ? '#B4BCD0' : '#3E4352');

  const fgPrimary = ensureMinContrast(rawPrimary, bgBaseHex, 7.0);
  const fgSecondary = ensureMinContrast(rawSecondary, bgBaseHex, 4.6);
  const fgAccent = ensureMinContrast(mode?.accent ?? brandKit.accent ?? '#6A3FD0', bgBaseHex, 4.6);
  const fgAccent2 = ensureMinContrast(mode?.secondary ?? brandKit.secondary ?? '#2BB8E6', bgBaseHex, 4.5);

  const cardBg = mode?.card ?? (isDarkStage ? 'rgba(22, 26, 38, 0.84)' : 'rgba(255, 255, 255, 0.90)');
  const cardBorder = mode?.border ?? (isDarkStage ? 'rgba(255, 255, 255, 0.14)' : 'rgba(11, 13, 20, 0.11)');
  const gridStroke = isDarkStage ? 'rgba(255, 255, 255, 0.08)' : 'rgba(11, 13, 20, 0.075)';

  return {
    isDarkStage,
    bgBaseHex,
    bgGradient,
    fgPrimary,
    fgSecondary,
    fgAccent,
    fgAccent2,
    cardBg,
    cardBorder,
    gridStroke,
    primaryContrast: Number(contrastRatio(fgPrimary, bgBaseHex).toFixed(2)),
    accentContrast: Number(contrastRatio(fgAccent, bgBaseHex).toFixed(2)),
  };
}
