import type { MotionDoc, StageLayer } from '../types/motionDoc';
import { resolveAccessibleStagePalette } from './stageContrast';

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
 * - Only 2D kinds are composed. 3D, rig and parented/path-driven layers are excluded because
 *   the 3D pass and rig evaluator operate on beat-owned layers only.
 * - Layers are render-only copies. Their ids are prefixed with `global:` so they never collide
 *   with beat layer ids and can be recognised as non-selectable overlays.
 */

export const GLOBAL_LAYER_ID_PREFIX = 'global:';

// Cursor and connector poses reference beat-owned layers, so they stay beat-scoped.
const EXCLUDED_KINDS = new Set<StageLayer['kind']>(['model3d', 'rig_anchor', 'rig_joint', 'rig_part', 'cursor', 'connector']);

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
  for (const global of doc.globalLayers) {
    if (!globalLayerCoversBeat(global.beatRange, beatIndex + 1, total)) continue;
    if (EXCLUDED_KINDS.has(global.kind) || global.assembly3d) continue;
    const { beatRange: _beatRange, placement, ...rest } = global;
    const vertical = doc.format.aspectRatio === '9:16' || doc.format.aspectRatio === '4:5';
    const x = vertical && rest.x > 15 && rest.x < 85 ? rest.x < 45 ? 28 : rest.x > 55 ? 72 : rest.x : rest.x;
    const y = vertical && rest.y < 15 ? Math.max(4.5, Math.min(6, rest.y)) : vertical && rest.y > 85 ? Math.min(95.5, Math.max(94, rest.y)) : rest.y;
    const palette = resolveAccessibleStagePalette(doc, beat);
    const layer: StageLayer = {
      ...rest,
      ...(vertical ? { x, y, ...(rest.kind === 'text' || rest.kind === 'metric' ? { fontSizeMu: Math.min(18, rest.fontSizeMu * 1.35) } : {}) } : {}),
      ...(rest.customColor?.includes('{{') ? { customColor: rest.customColor.replace(/\{\{\s*palette\.(surface|card|ink|mutedInk|accent|secondary|border)\s*\}\}/g, (_match, key: string) => ({ surface: palette.bgBaseHex, card: palette.cardBg, ink: palette.fgPrimary, mutedInk: palette.fgSecondary, accent: palette.fgAccent, secondary: palette.fgAccent2, border: palette.cardBorder }[key] ?? _match)) } : {}),
      id: `${GLOBAL_LAYER_ID_PREFIX}${global.id}`,
      text: resolveBeatTokens(rest.text, context),
      metricLabel: resolveBeatTokens(rest.metricLabel, context),
      metricValue: resolveBeatTokens(rest.metricValue, context),
      // Overlays never reference beat-owned layers.
      parentLayerId: undefined,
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
