import { isDarkStageMood, isSolidBackground, type BeatNode, type MotionDoc, type StageLayer } from '../types/motionDoc';
import { measureLayerBox } from '../ops/layerBounds';
import { foregroundSplitZ, model3dHasRenderableSource, model3dRenderPlane } from './three/renderPlanes3d';
import { containerParent, containerStagePosition } from './containerGeometry';
import { hiddenMatteSourceIdsFor } from './matteSources';
import { resolvePixelDimensions } from '../types/motionDoc';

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
  if (clean.length === 3 || clean.length === 4) {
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

/** Shared watermark polarity. Saturated accent grounds are intentionally dark-ink surfaces. */
export function watermarkInk(doc: MotionDoc, beat?: BeatNode | null): { color: string; logo: 'white' | 'black' | 'gradient' } {
  const palette = resolveAccessibleStagePalette(doc, beat);
  const ground = palette.bgBaseHex;
  const lum = relativeLuminance(ground);
  const [r, g, b] = parseHexToRgb(ground);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const saturated = max - min > 0.28 * 255 && max > 0.5 * 255;
  const neutralStudio = /^(studioCyclorama|studioCycloramaWhite|studioCycloramaDark)$/.test(resolveBeatEffectiveDoc(doc, beat).background.stageMood) && !saturated && doc.watermark.gradient === true;
  if (neutralStudio) return { color: lum < 0.35 ? '#F4F1EA' : '#090A0D', logo: 'gradient' };
  if (lum < 0.35 && !saturated) return { color: '#F4F1EA', logo: 'white' };
  if (lum >= 0.55 || saturated) return { color: '#090A0D', logo: 'black' };
  const ink = readableInkPair(ground);
  return ink === '#F4F1EA' || ink === '#FFFFFF' ? { color: ink, logo: 'white' } : { color: ink, logo: 'black' };
}

/** Choose the stronger Studio ink, preserving hue only when it already meets WCAG AA. */
export function readableInkPair(surface: string): string {
  const fixed = ['#090A0D', '#F4F1EA'];
  const best = fixed.sort((a, b) => contrastRatio(b, surface) - contrastRatio(a, surface))[0];
  if (contrastRatio(best, surface) >= 4.5) return best;
  return contrastRatio('#000000', surface) >= contrastRatio('#FFFFFF', surface) ? '#000000' : '#FFFFFF';
}

/** Local ink is shared by Stage, Canvas and the auto-fix; explicit paints remain exact when already readable. */
export function resolveLayerTextInk(layer: StageLayer, palette: AccessibleStagePalette, siblings: readonly StageLayer[], doc: MotionDoc, beat?: BeatNode | null): string {
  const base = layer.kind === 'metric' && layer.colorTone === 'primary' ? palette.fgAccent : resolveTextLayerColor(layer, palette);
  // v0.14.19 (Part 0.2): an outlined caption's authored fill (e.g. gold
  // `customColor` under a black `textStrokeHex`) is the design — the glyph
  // outline carries legibility, so the contrast auto-swap must never
  // repaint the fill to near-black ink.
  if (layer.kind === 'text' && layer.textRole === 'caption' && layer.textStrokeHex) return base;
  const backing = resolveLayerBackingFill(layer, siblings, palette.bgBaseHex, doc, beat);
  return /^#[0-9a-f]{3,8}$/i.test(base) && contrastRatio(base, backing) < 4.5 ? readableInkPair(backing) : base;
}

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
  const channels = (value: unknown): [number, number, number, number] | undefined => {
    if (typeof value !== 'string') return undefined;
    const hex = value.trim().match(/^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i);
    if (hex) {
      let clean = hex[1]; if (clean.length <= 4) clean = clean.split('').map((ch) => ch + ch).join('');
      return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16), clean.length === 8 ? parseInt(clean.slice(6, 8), 16) / 255 : 1];
    }
    if (/^transparent$/i.test(value.trim())) return [0, 0, 0, 0];
    if (/^(black|white)$/i.test(value.trim())) return value.trim().toLowerCase() === 'black' ? [0, 0, 0, 1] : [255, 255, 255, 1];
    const rgb = value.trim().match(/^rgba?\(\s*([^)]*)\s*\)$/i);
    if (!rgb) return undefined;
    const body = rgb[1].trim();
    const parts = body.includes(',') ? body.split(',').map((part) => part.trim()) : body.split(/\s*\/\s*/);
    const colors = body.includes(',') ? parts.slice(0, 3) : parts[0].trim().split(/\s+/);
    const alpha = body.includes(',') ? parts[3] : parts[1]?.trim();
    if (colors.length !== 3 || parts.length > (body.includes(',') ? 4 : 2)) return undefined;
    const numeric = (entry: string, scale: number): number | undefined => { const match = entry.match(/^([+-]?(?:\d+\.?\d*|\.\d+))(%)?$/); return match ? Number(match[1]) * (match[2] ? scale / 100 : 1) : undefined; };
    const rgbValues = colors.map((entry) => numeric(entry, 255));
    const a = alpha === undefined ? 1 : numeric(alpha, 1);
    if (rgbValues.some((entry) => entry === undefined) || a === undefined) return undefined;
    return [Math.max(0, Math.min(255, rgbValues[0]!)), Math.max(0, Math.min(255, rgbValues[1]!)), Math.max(0, Math.min(255, rgbValues[2]!)), Math.max(0, Math.min(1, a))];
  };
  const semantic = (value: unknown): string | undefined => {
    if (typeof value !== 'string') return undefined;
    const token = value.match(/^(?:var\(--(?:skill|m2m)-([a-zA-Z]+)\)|\{\{\s*(?:(?:palette|skill|tokens)\.)?([A-Za-z]+)\s*\}\}|token:([A-Za-z]+)|([A-Za-z]+))$/)?.slice(1).find(Boolean);
    if (!token) return undefined;
    if (palette && token in palette) { const entry = (palette as Record<string, unknown>)[token]; if (channels(entry)) return entry as string; }
    if (!doc) return undefined;
    const mode = doc.brandKit.variableModes?.[resolveStageMode(doc, beat)];
    if (mode && token in mode) { const entry = (mode as unknown as Record<string, unknown>)[token]; if (channels(entry)) return entry as string; }
    if (token === 'accent' && channels(doc.brandKit.accent)) return doc.brandKit.accent;
    if (token === 'secondary' && channels(doc.brandKit.secondary)) return doc.brandKit.secondary;
    return undefined;
  };
  const color = (value: unknown): string | undefined => channels(value) ? value as string : semantic(value);
  const composite = (foreground: string | undefined, backing: string, opacity = 1): string => {
    const fg = channels(foreground), bg = channels(backing);
    if (!fg || !bg || fg[3] * opacity <= 0) return backing;
    const alpha = Math.min(1, fg[3] * opacity);
    if (alpha >= 1 && /^#[\da-f]{3,8}$/i.test(foreground!)) return foreground!;
    if (alpha >= 1) return rgbToHex(fg[0], fg[1], fg[2]);
    if (bg[3] < 1) return backing;
    return rgbToHex(fg[0] * alpha + bg[0] * (1 - alpha), fg[1] * alpha + bg[1] * (1 - alpha), fg[2] * alpha + bg[2] * (1 - alpha));
  };
  let backing = fallback;
  let groupedBacking = false;
  const boxFill = color(layer.boxStyle?.fill);
  const nativeBacking = Boolean(boxFill && (channels(boxFill)?.[3] ?? 0) * layer.opacity >= 0.5);
  {
    const aspect = doc?.format.aspectRatio ?? '16:9';
    const typography = doc ? { archetype: doc.typography.archetype, customFontName: doc.brandKit.customFontName } : undefined;
    const box = (item: StageLayer) => { if (item.containerCoordinates !== 'local') return measureLayerBox(item, aspect, typography); const dims = resolvePixelDimensions(aspect, '1080p'); const point = containerStagePosition(item, siblings, dims.width, dims.height, typography); const measured = measureLayerBox({ ...item, x: point.x / dims.width * 100, y: point.y / dims.height * 100, widthPct: point.width / dims.width * 100 }, aspect, typography); return measured; };
    const target = box(layer);
    const cx = (target.left + target.right) / 2, cy = (target.top + target.bottom) / 2;
    const stagePalette = doc ? resolveAccessibleStagePalette(doc, beat) : undefined;
    const targetBeat = beat ?? doc?.beats.find((entry) => entry.layers.some((item) => item.id === layer.id));
    const splitZ = doc ? foregroundSplitZ(doc, targetBeat ?? {}) : undefined;
    const modelOccludes = siblings.some((other) => {
      if (other.id === layer.id || other.kind !== 'model3d' || other.opacity <= 0 || !model3dHasRenderableSource(other) || model3dRenderPlane(other, splitZ) !== 'above2d' || splitZ !== undefined && layer.z > splitZ) return false;
      const bounds = box(other);
      return cx >= bounds.left && cx <= bounds.right && cy >= bounds.top && cy <= bounds.bottom;
    });
    if (modelOccludes && splitZ !== undefined) return fallback;
    const tone = (other: StageLayer): string | undefined => {
      if (other.colorTone === 'custom') return color(other.customColor);
      if (other.colorTone === 'accent') return stagePalette?.fgAccent ?? color('accent');
      if (other.colorTone === 'secondary') return stagePalette?.fgSecondary ?? color('mutedInk');
      return stagePalette?.fgPrimary ?? color('ink');
    };
    const layerIndex = siblings.findIndex((other) => other.id === layer.id);
    const authored = siblings.find((item) => item.id === layer.id);
    const parent = containerParent(authored ?? layer, siblings);
    const groupId = layer.groupId ?? authored?.groupId;
    const hidden = hiddenMatteSourceIdsFor(siblings);
    const candidates = siblings.map((other, index) => ({ other, index })).filter(({ other, index }) => other.id !== layer.id && !hidden.has(other.id) && (parent?.id === other.id || other.z < layer.z || other.z === layer.z && (layerIndex < 0 || index < layerIndex)) && other.opacity > 0 && (other.kind === 'vector' || other.kind === 'shape' || other.kind === 'widget'));
    candidates.sort((a, b) => a.other.z - b.other.z || a.index - b.index);
    for (const { other } of candidates) {
      const bounds = box(other);
      if (cx < bounds.left - 0.5 || cx > bounds.right + 0.5 || cy < bounds.top - 0.5 || cy > bounds.bottom + 0.5) continue;
      const grouped = Boolean(parent?.id === other.id || groupId && other.groupId === groupId);
      if (!grouped && (groupedBacking || bounds.widthPct < target.widthPct * 0.8 || bounds.heightPct < target.heightPct * 0.8)) continue;
      if (other.kind === 'widget') { const fill = color(other.widgetBgColor); if (fill) { backing = composite(fill, backing, other.opacity); if (grouped && (channels(fill)?.[3] ?? 0) * other.opacity >= 0.5) groupedBacking = true; } }
      else if (other.kind === 'vector') {
        if (other.vectorPrimitive === 'line' || !grouped && other.vectorPrimitive === 'path' && !/z\s*$/i.test(other.vectorPathData ?? '') && !other.vectorFills?.length) continue;
        if ((other.vectorFill?.kind === 'none' || !other.vectorFill?.opacity) && !other.vectorFills?.length) continue;
        const paints = other.vectorFills?.length ? other.vectorFills : [other.vectorFill];
        for (const paint of paints) { if (!paint || paint.kind === 'none' || paint.color === 'none') continue; let resolved = color(paint.color); if (paint.kind !== 'solid') { const stops = paint.stops?.length ? [...paint.stops].sort((a, b) => a.offset - b.offset) : [{ offset: 0, color: paint.color }, { offset: 1, color: paint.secondaryColor }]; const left = [...stops].reverse().find((stop) => stop.offset <= 0.5) ?? stops[0], right = stops.find((stop) => stop.offset >= 0.5) ?? stops[stops.length - 1]; const a = channels(color(left.color)), b = channels(color(right.color)); if (a && b) { const t = right.offset === left.offset ? 0 : (0.5 - left.offset) / (right.offset - left.offset); resolved = rgbToHex(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t); } } if (resolved) { backing = composite(resolved, backing, other.opacity * (paint.opacity ?? 1)); if (grouped && (channels(resolved)?.[3] ?? 0) * other.opacity * (paint.opacity ?? 1) >= 0.5) groupedBacking = true; } }
      } else {
        const shape = other.shapeKind ?? 'pillLine';
        if (!grouped && !['frameBox', 'highlightBlock', 'pillLine', 'circleOrb'].includes(shape) && !/card|panel|box|pill|highlight|bar|backdrop/i.test(other.name ?? '')) continue;
        if (shape === 'pillLine') { const fill = tone(other); backing = composite(fill, backing, other.opacity); if (grouped && fill && (channels(fill)?.[3] ?? 0) * other.opacity >= 0.5) groupedBacking = true; }
        else if (shape === 'frameBox' || shape === 'highlightBlock') {
          if (other.fillMode === 'outline') continue;
          if (other.fillMode === 'glass') { const fill = stagePalette?.cardBg ?? color('card'); backing = composite(fill, backing, other.opacity); if (grouped && fill && (channels(fill)?.[3] ?? 0) * other.opacity >= 0.5) groupedBacking = true; }
          else { const fill = tone(other); const alpha = other.opacity * (other.fillMode === 'solid' ? 0x22 / 255 : 1); backing = composite(fill, backing, alpha); if (grouped && fill && (channels(fill)?.[3] ?? 0) * alpha >= 0.5) groupedBacking = true; }
        }
      }
    }
    // Legacy explicit above2d models have no z split: their coarse box can overlap a
    // card label even when the actual mesh is lower. An authored parent/group or native
    // pill backing is stronger evidence than that box; ungrouped labels still use the stage.
    if (modelOccludes && !groupedBacking && !nativeBacking) return fallback;
  }
  return boxFill ? composite(boxFill, backing, layer.opacity) : backing;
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
