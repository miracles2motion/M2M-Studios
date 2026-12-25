/**
 * Ink-Story-Shorts native captions (Phase 5).
 *
 * Turns a cut-out actor's `wordTimings` into ordinary editable M2M `kind:
 * "text"` layers, so captions render through the exact same Stage/Export text
 * paths as any authored text (no second caption renderer, no overlay pass).
 * Each chunk shows 1–4 words (profile-driven) for the beat-local window its
 * words span; the layers carry `entrance: "none"` + `inSec/outSec`, so the
 * timeline shows/editing them is plain layer editing.
 *
 * Style comes from `inkShortProfile.captionStyle` (schema defaults: Poppins
 * Bold 80px at the 1080-wide master, fill `#DCA906`, 6px ink stroke, y 80%).
 * `fontSizePx` converts to the engine's `fontSizeMu` via the master `mu`
 * (min(1080,1920)/100 = 10.8), so proportions hold at every resolution tier
 * in both renderers. The glyph stroke rides the additive
 * `textStrokeHex/textStrokePx` layer fields (absent on legacy text).
 */
import {
  stageLayerSchema,
  type InkShortProfile,
  type StageLayer,
  type WordTimingEntry,
} from '../types/motionDoc';

/** `mu` at the 1080×1920 master: min(1080, 1920) / 100. */
export const INK_CAPTION_MASTER_MU = 10.8;

export interface InkCaptionChunk {
  text: string;
  startSec: number;
  endSec: number;
  words: WordTimingEntry[];
}

export interface InkCaptionStyle {
  fontFamily: string;
  fontWeight: number;
  fontSizePx: number;
  fillHex: string;
  strokeHex: string;
  strokePx: number;
  yPct: number;
  maxWordsPerChunk: number;
}

export const INK_CAPTION_DEFAULT_STYLE: InkCaptionStyle = {
  fontFamily: 'Poppins',
  fontWeight: 700,
  fontSizePx: 80,
  fillHex: '#DCA906',
  strokeHex: '#0B0B0B',
  strokePx: 6,
  yPct: 0.8,
  maxWordsPerChunk: 4,
};

/** Resolves the effective caption style from the optional document profile. */
export function resolveInkCaptionStyle(profile?: InkShortProfile | null): InkCaptionStyle {
  const c = profile?.captionStyle;
  return {
    fontFamily: c?.fontFamily ?? INK_CAPTION_DEFAULT_STYLE.fontFamily,
    fontWeight: c?.fontWeight ?? INK_CAPTION_DEFAULT_STYLE.fontWeight,
    fontSizePx: c?.fontSizePx ?? INK_CAPTION_DEFAULT_STYLE.fontSizePx,
    fillHex: c?.fillHex ?? INK_CAPTION_DEFAULT_STYLE.fillHex,
    strokeHex: c?.strokeHex ?? INK_CAPTION_DEFAULT_STYLE.strokeHex,
    strokePx: c?.strokePx ?? INK_CAPTION_DEFAULT_STYLE.strokePx,
    yPct: c?.yPct ?? INK_CAPTION_DEFAULT_STYLE.yPct,
    maxWordsPerChunk: Math.max(1, Math.round(c?.maxWordsPerChunk ?? INK_CAPTION_DEFAULT_STYLE.maxWordsPerChunk)),
  };
}

const usableWords = (words: readonly WordTimingEntry[]): WordTimingEntry[] =>
  (words ?? [])
    .filter((w) => w && typeof w.word === 'string' && w.word.trim().length > 0
      && Number.isFinite(w.start) && Number.isFinite(w.end) && w.end > w.start && w.start >= 0)
    .map((w, i) => ({ w, i }))
    .sort((a, b) => a.w.start - b.w.start || a.w.end - b.w.end || a.i - b.i)
    .map((e) => e.w);

/**
 * Groups word timings into caption chunks of at most `maxWordsPerChunk`
 * words. Chunk windows span their first word's start to their last word's
 * end (beat-local seconds, matching `faceRig.wordTimings` and layer
 * `inSec/outSec`). Malformed entries are dropped, never thrown.
 */
export function chunkWordTimings(
  words: readonly WordTimingEntry[],
  maxWordsPerChunk?: number,
): InkCaptionChunk[] {
  const max = Math.max(1, Math.round(Number.isFinite(maxWordsPerChunk) ? (maxWordsPerChunk as number) : 4));
  const ordered = usableWords(words);
  const chunks: InkCaptionChunk[] = [];
  for (let i = 0; i < ordered.length; i += max) {
    const group = ordered.slice(i, i + max);
    chunks.push({
      text: group.map((w) => w.word).join(' '),
      startSec: group[0].start,
      endSec: group[group.length - 1].end,
      words: group,
    });
  }
  return chunks;
}

export interface BuildInkCaptionLayersOpts {
  profile?: InkShortProfile | null;
  /** Layer id prefix; ids are `${prefix}-1…` per call. Default `ink-caption`. */
  idPrefix?: string;
  /** Overrides the profile's `maxWordsPerChunk`. */
  maxWordsPerChunk?: number;
}

/**
 * Builds schema-valid caption text layers for one beat's `wordTimings`.
 * Deterministic: same inputs always produce the same layers (Stage, Export
 * and the headless render all paint standard text layers identically).
 */
export function buildInkCaptionLayers(
  words: readonly WordTimingEntry[],
  opts: BuildInkCaptionLayersOpts = {},
): StageLayer[] {
  const style = resolveInkCaptionStyle(opts.profile);
  const maxWords = opts.maxWordsPerChunk ?? style.maxWordsPerChunk;
  const prefix = opts.idPrefix ?? 'ink-caption';
  const fontSizeMu = Math.min(18, Math.max(1.4, style.fontSizePx / INK_CAPTION_MASTER_MU));

  return chunkWordTimings(words, maxWords).map((chunk, index) =>
    stageLayerSchema.parse({
      id: `${prefix}-${index + 1}`,
      kind: 'text',
      name: 'Ink caption',
      text: chunk.text,
      textRole: 'caption',
      x: 50,
      y: Math.round(style.yPct * 10000) / 100,
      z: 40,
      widthPct: 84,
      align: 'center',
      fontFamilyOverride: style.fontFamily,
      fontSizeMu,
      fontWeight: style.fontWeight,
      colorTone: 'custom',
      customColor: style.fillHex,
      textStrokeHex: style.strokeHex,
      textStrokePx: style.strokePx,
      entrance: 'none',
      inSec: chunk.startSec,
      outSec: chunk.endSec,
      opacity: 1,
    }),
  );
}
