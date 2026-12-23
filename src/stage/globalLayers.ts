import { resolveAutoLayoutLayers, resolvePixelDimensions, type MotionDoc, type StageLayer } from '../types/motionDoc';
import { contrastRatio, resolveAccessibleStagePalette, watermarkInk } from './stageContrast';

/**
 * Blueprint Pillar 1 — persistent global tracks.
 *
 * Global layers are authored once on `doc.globalLayers` and composed into every beat inside
 * their `beatRange` (1-based, inclusive). Stage and export both call this module, so the same
 * overlay set, token text and z-order reach the screen and the MP4/WebM/PNG output.
 *
 * Rules:
 * - An inverted range (start > end) or a range entirely outside the film matches no beat.
 * - Ranges are clipped to the film length; a missing range means every beat.
 * - `placement: belowBeat` draws under the beat's layers; `aboveBeat` (default) draws over them.
 * - Only 2D kinds are composed. 3D, rig and beat-owned path references are excluded;
 *   global-to-global parent references are namespaced and remain compositable.
 * - Layers are render-only copies. Their ids are prefixed with `global:` so they never collide
 *   with beat layer ids and can be recognised as non-selectable overlays.
 */

export const GLOBAL_LAYER_ID_PREFIX = 'global:';

// Cursor and connector poses reference beat-owned layers, so they stay beat-scoped.
const EXCLUDED_KINDS = new Set<StageLayer['kind']>(['model3d', 'rig_anchor', 'rig_joint', 'rig_part', 'cursor', 'connector']);

/** Semantic global chrome roles are mutually exclusive (a folio containing beat tokens is a counter). */
export function globalChromeRole(layer: { id?: string; name?: string; text?: string; kind?: string; componentRef?: string; componentId?: string; componentSourceId?: string; groupId?: string; metricLabel?: string; metricValue?: string }): 'brand' | 'counter' | undefined {
  if (layer.kind !== 'text' && layer.kind !== 'metric') return undefined;
  // v0.14.05 (3A): chrome classification reads a layer's OWN identity only.
  // `componentId` (`atelier-masthead-lockup`) and `groupId` are instance scope,
  // and a recipe-derived `name` ("Atelier Masthead Lockup 1") is a label, not
  // chrome — keying on them pruned EVERY child of a SkillComponent the moment
  // the film had a global brand layer. The authored part id (after `__`),
  // `componentRef` (`swiss-folio-tag`) and `componentSourceId` still count.
  const ownId = layer.componentId && layer.id && layer.id.includes('__')
    ? layer.id.slice(layer.id.lastIndexOf('__') + 2)
    : layer.id ?? '';
  const ownName = layer.componentId ? '' : layer.name ?? '';
  const key = `${ownId} ${ownName} ${layer.text ?? ''} ${layer.metricLabel ?? ''} ${layer.metricValue ?? ''} ${layer.componentRef ?? ''} ${layer.componentSourceId ?? ''}`;
  if (/counter|chapter|beat[-_ ]?number|telemetry|fps|beat\.(?:index|total|sectionLabel)/i.test(key)) return 'counter';
  if (/brand|folio|series|masthead/i.test(key)) return 'brand';
  return undefined;
}

export interface BeatTokenContext {
  index: number;
  total: number;
  sectionLabel: string;
  fps?: number;
  title?: string;
}

/** Replace beat, format and document telemetry tokens with runtime values. */
export function resolveBeatTokens(text: string | undefined, context: BeatTokenContext): string | undefined {
  if (text === undefined || !text.includes('{{')) return text;
  return text
    .replace(/\{\{\s*beat\.index\s*\}\}/g, String(context.index))
    .replace(/\{\{\s*beat\.total\s*\}\}/g, String(context.total))
    .replace(/\{\{\s*beat\.sectionLabel\s*\}\}/g, context.sectionLabel)
    .replace(/\{\{\s*format\.fps\s*\}\}/g, String(context.fps ?? ''))
    .replace(/\{\{\s*doc\.title\s*\}\}/g, context.title ?? '');
}

/** Editor-facing section label for a beat: its display name, else its headline, else its role. */
export function beatSectionLabel(beat: { displayName?: string; headline?: string; role?: string }): string {
  return (beat.displayName || beat.headline || beat.role || '').trim().slice(0, 120);
}

/** Whether a global layer covers the 1-based beat number in a film of `total` beats. */
export function globalLayerCoversBeat(range: readonly [number, number] | undefined, beatNumber: number, total: number): boolean {
  if (!range) return beatNumber >= 1 && beatNumber <= total;
  const [start, end] = range;
  if (start > end) return false;
  if (start > total) return false;
  const clippedEnd = Math.min(end, total);
  return beatNumber >= start && beatNumber <= clippedEnd;
}

export interface GlobalOverlaySet {
  below: StageLayer[];
  above: StageLayer[];
}

/** Render-only overlay layers for one beat (0-based index), with tokens resolved. */
export function globalLayersForBeat(doc: MotionDoc, beatIndex: number): GlobalOverlaySet {
  const total = doc.beats.length;
  const beat = doc.beats[beatIndex];
  const result: GlobalOverlaySet = { below: [], above: [] };
  if (!beat || !doc.globalLayers?.length) return result;
  const context: BeatTokenContext = {
    index: beatIndex + 1,
    total,
    sectionLabel: beatSectionLabel(beat),
    fps: doc.format.fps,
    title: doc.title,
  };
  const dimensions = resolvePixelDimensions(doc.format.aspectRatio, '1080p');
  const layout = new Map(resolveAutoLayoutLayers(doc.globalLayers, dimensions, { archetype: doc.typography.archetype, customFontName: doc.brandKit.customFontName }).map((layer) => [layer.id, layer]));
  const globals = new Map(doc.globalLayers.map((layer) => [layer.id, { ...layer, ...layout.get(layer.id) }]));
  const parentOf = (layer: StageLayer): MotionDoc['globalLayers'][number] | undefined => { const ids = [layer.parentLayerId, layer.layoutParentId].filter((id): id is string => Boolean(id)); for (const id of ids) { const parent = globals.get(id) ?? globals.get(id.replace(/^global:/, '')); if (parent && parent.id !== layer.id) return parent; } return undefined; };
  const placementOf = (layer: MotionDoc['globalLayers'][number], seen = new Set<string>()): 'belowBeat' | 'aboveBeat' => { if (seen.has(layer.id)) return layer.placement ?? 'aboveBeat'; seen.add(layer.id); const parent = parentOf(layer); return parent ? placementOf(parent, seen) : layer.placement ?? 'aboveBeat'; };
  const eligible = (layer: MotionDoc['globalLayers'][number], seen = new Set<string>()): boolean => { if (seen.has(layer.id)) return false; seen.add(layer.id); if (!globalLayerCoversBeat(layer.beatRange, beatIndex + 1, total)) return false; const parent = parentOf(layer); return !parent || eligible(parent, seen); };
  for (const global of globals.values()) {
    if (!eligible(global)) continue;
    if (EXCLUDED_KINDS.has(global.kind) || global.assembly3d) continue;
    const { beatRange: _beatRange, placement: _placement, ...rest } = global;
    const placement = placementOf(global);
    const parent = parentOf(global);
    const ref = (id: string | undefined) => id && (globals.has(id) || globals.has(id.replace(/^global:/, ''))) ? `${GLOBAL_LAYER_ID_PREFIX}${id.replace(/^global:/, '')}` : undefined;
    const local = rest.containerCoordinates === 'local' && parent;
    const vertical = doc.format.aspectRatio === '9:16' || doc.format.aspectRatio === '4:5';
    const x = vertical && rest.x > 15 && rest.x < 85 ? rest.x < 45 ? 28 : rest.x > 55 ? 72 : rest.x : rest.x;
    const y = vertical && rest.y < 15 ? Math.max(4.5, Math.min(6, rest.y)) : vertical && rest.y > 85 ? Math.min(95.5, Math.max(94, rest.y)) : rest.y;
    const palette = resolveAccessibleStagePalette(doc, beat);
    const adaptive = rest.autoContrastOnBeatGround ?? Boolean(/^(?:gl-|skill-chrome-)/i.test(global.id) || /folio|counter|watermark|chrome/i.test(`${global.id} ${global.name ?? ''}`));
    const resolvedCustom = rest.customColor?.replace(/\{\{\s*palette\.(surface|card|ink|mutedInk|accent|secondary|border)\s*\}\}/g, (_match, key: string) => ({ surface: palette.bgBaseHex, card: palette.cardBg, ink: palette.fgPrimary, mutedInk: palette.fgSecondary, accent: palette.fgAccent, secondary: palette.fgAccent2, border: palette.cardBorder }[key] ?? _match));
    const chromeColor = resolvedCustom && !resolvedCustom.includes('{{') ? resolvedCustom : rest.colorTone === 'accent' ? palette.fgAccent : rest.colorTone === 'secondary' ? palette.fgSecondary : palette.fgPrimary;
    const muted = rest.colorTone === 'secondary' || /muted|secondary/i.test(`${rest.name ?? ''} ${rest.textRole ?? ''}`);
    const adaptiveColor = adaptive && (rest.kind === 'text' || rest.kind === 'metric') && /^#[0-9a-f]{6}$/i.test(chromeColor) && contrastRatio(chromeColor, palette.bgBaseHex) < 4.5 ? watermarkInk(doc, beat).color : undefined;
    const layer: StageLayer = {
      ...rest,
      ...(vertical && !local ? { x, y, ...(rest.kind === 'text' || rest.kind === 'metric' ? { fontSizeMu: Math.min(18, rest.fontSizeMu * 1.35) } : {}) } : {}),
      ...(rest.customColor?.includes('{{') ? { customColor: resolvedCustom } : {}),
      ...(adaptiveColor ? { colorTone: 'custom' as const, customColor: adaptiveColor, ...(muted ? { opacity: 0.72 } : {}) } : {}),
      id: `${GLOBAL_LAYER_ID_PREFIX}${global.id.replace(/^global:/, '')}`,
      text: /counter|telemetry|fps/i.test(`${global.id} ${global.name ?? ''}`) ? resolveBeatTokens(rest.text, context)?.replace(/\b\d+\s*FPS\b/gi, `${doc.format.fps} FPS`) : resolveBeatTokens(rest.text, context),
      metricLabel: resolveBeatTokens(rest.metricLabel, context),
      metricValue: resolveBeatTokens(rest.metricValue, context),
      // Overlays never reference beat-owned layers.
      parentLayerId: ref(global.parentLayerId),
      layoutParentId: ref(global.layoutParentId),
      trackMatte: rest.trackMatte ? ref(rest.trackMatte.sourceLayerId) ? { ...rest.trackMatte, sourceLayerId: ref(rest.trackMatte.sourceLayerId)! } : undefined : undefined,
      pathMotion: undefined,
    };
    (placement === 'belowBeat' ? result.below : result.above).push(layer);
  }
  return result;
}

/** True when a layer id belongs to a composed global overlay (not selectable, not editable in place). */
export function isGlobalOverlayLayerId(layerId: string): boolean {
  return layerId.startsWith(GLOBAL_LAYER_ID_PREFIX);
}

/** Beat layers in paint order with global overlays composed around them. */
export function composeRenderLayers(doc: MotionDoc, beatIndex: number, beatLayers: StageLayer[]): StageLayer[] {
  const overlays = globalLayersForBeat(doc, beatIndex);
  if (!overlays.below.length && !overlays.above.length) return beatLayers;
  return [...overlays.below, ...beatLayers, ...overlays.above];
}
