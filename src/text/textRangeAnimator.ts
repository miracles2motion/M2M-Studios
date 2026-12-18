import type { StageLayer, TextRangeOrigin, TextRangeShape, TextRangeUnit } from '../types/motionDoc';
import { hashSeed } from '../ai/designDealers';
import { splitStyledTextLines, stripStyledTextMarkup, styledCharLines, tokenizeStyledTextLine, type StyledCharKind } from './styledTextMarkup';

/**
 * Milestone B (Phase 5 item 6): unified kinetic-type range animator.
 *
 * Single shared evaluator for Stage preview and MP4 export: given a layer's
 * optional `textRangeAnimator` config plus a beat-local time, it resolves one
 * deterministic pose per text unit (character / word / line). Both render
 * surfaces consume these poses, so preview and export agree exactly. Layers
 * without the field never reach this path (legacy entrances, including the
 * v0.10.02 wordStagger whitespace fix, are untouched).
 *
 * No Date.now / Math.random: the `randomSeeded` origin hashes (seed, index).
 */

export interface ResolvedTextRangeParams {
  startPct: number;
  endPct: number;
  offsetPct: number;
  unit: TextRangeUnit;
  origin: TextRangeOrigin;
  shape: TextRangeShape;
  letterSpacingEm: number;
  seed: number;
  preset?: string;
}

const BASE_DEFAULTS: ResolvedTextRangeParams = {
  startPct: 0,
  endPct: 1,
  offsetPct: 0,
  unit: 'word',
  origin: 'leading',
  shape: 'rampUp',
  letterSpacingEm: 0,
  seed: 1,
};

/** Preset parameter sets (`trackingPull` also adds a pull-in tracking envelope). */
export const TEXT_RANGE_PRESETS: Record<
  string,
  Partial<ResolvedTextRangeParams> & { trackingFromEm?: number }
> = {
  baselineMaskRise: { unit: 'word', origin: 'leading', shape: 'rampUp' },
  trackingPull: { unit: 'word', origin: 'leading', shape: 'smooth', trackingFromEm: 0.32 },
  wordStagger: { unit: 'word', origin: 'leading', shape: 'rampUp' },
  charWave: { unit: 'character', origin: 'leading', shape: 'triangle' },
};

/** Accept legacy aliases ('chars' / 'words' / 'lines') for the canonical units. */
export function normalizeTextRangeUnit(unit: string | undefined): TextRangeUnit {
  if (unit === 'character' || unit === 'chars') return 'character';
  if (unit === 'line' || unit === 'lines') return 'line';
  return 'word';
}

/**
 * Resolve effective range params: base defaults <- preset <- explicit fields.
 * Returns null when the layer carries no `textRangeAnimator` (legacy path).
 */
export function resolveTextRangeParams(layer: Pick<StageLayer, 'textRangeAnimator'>): ResolvedTextRangeParams | null {
  const cfg = layer.textRangeAnimator;
  if (!cfg) return null;
  const preset = (cfg.preset ? TEXT_RANGE_PRESETS[cfg.preset] : undefined) ?? {};
  const startPct = Math.min(1, Math.max(0, cfg.startPct ?? preset.startPct ?? BASE_DEFAULTS.startPct));
  const endPct = Math.min(1, Math.max(0, cfg.endPct ?? preset.endPct ?? BASE_DEFAULTS.endPct));
  const shape = cfg.shape ?? preset.shape ?? BASE_DEFAULTS.shape;
  return {
    startPct,
    endPct,
    offsetPct: Math.min(1, Math.max(-1, cfg.offsetPct ?? preset.offsetPct ?? BASE_DEFAULTS.offsetPct)),
    unit: cfg.unit ? normalizeTextRangeUnit(cfg.unit) : (preset.unit ?? BASE_DEFAULTS.unit),
    origin: cfg.origin ?? preset.origin ?? BASE_DEFAULTS.origin,
    shape,
    letterSpacingEm: cfg.letterSpacingEm ?? preset.letterSpacingEm ?? BASE_DEFAULTS.letterSpacingEm,
    seed: cfg.seed ?? preset.seed ?? BASE_DEFAULTS.seed,
    preset: cfg.preset,
  };
}

export interface RangeUnitToken {
  text: string;
  accent: boolean;
  underline: boolean;
  highlight: boolean;
  strikethrough: boolean;
  /** Milestone B (Phase 5 item 9): native OS selection `[[...]]` markup. */
  selection: boolean;
  /** True for inter-unit whitespace (never animated, never consumes a pose). */
  space: boolean;
  /** True for an explicit `/` line break marker (never consumes a pose). */
  lineBreak: boolean;
  /** Index into the poses array, or -1 for space / lineBreak tokens. */
  unitIndex: number;
}

/**
 * Split text into render tokens for a range unit. Word units never consume an
 * index for whitespace (the v0.10.02 wordStagger invariant); character units
 * count every char including spaces, matching the legacy letterWave indexing
 * shared by Stage and export. Line units emit one unit per `/` segment.
 */
export function splitTextRangeUnits(text: string, unit: TextRangeUnit): RangeUnitToken[] {
  const out: RangeUnitToken[] = [];
  let unitIndex = 0;
  const pushUnit = (
    tokenText: string,
    style: { accent: boolean; underline: boolean; highlight: boolean; strikethrough: boolean; selection: boolean }
  ): void => {
    out.push({ text: tokenText, ...style, space: false, lineBreak: false, unitIndex: unitIndex++ });
  };
  const pushSpace = (tokenText: string): void => {
    out.push({
      text: tokenText,
      accent: false,
      underline: false,
      highlight: false,
      strikethrough: false,
      selection: false,
      space: true,
      lineBreak: false,
      unitIndex: -1,
    });
  };
  const lines = splitStyledTextLines(String(text ?? ''));
  if (unit === 'line') {
    lines.forEach((line, li) => {
      if (li > 0) {
        out.push({
          text: '',
          accent: false,
          underline: false,
          highlight: false,
          strikethrough: false,
          selection: false,
          space: false,
          lineBreak: true,
          unitIndex: -1,
        });
      }
      pushUnit(stripStyledTextMarkup(line.trim()), { accent: false, underline: false, highlight: false, strikethrough: false, selection: false });
    });
    return out;
  }
  if (unit === 'character') {
    const kindToStyle = (kind: StyledCharKind): { accent: boolean; underline: boolean; highlight: boolean; strikethrough: boolean; selection: boolean } => ({
      accent: kind === 'accent',
      underline: kind === 'underline',
      highlight: kind === 'highlight',
      strikethrough: kind === 'strike',
      selection: kind === 'selection',
    });
    styledCharLines(String(text ?? '')).forEach((chars, li) => {
      if (li > 0) {
        out.push({
          text: '',
          accent: false,
          underline: false,
          highlight: false,
          strikethrough: false,
          selection: false,
          space: false,
          lineBreak: true,
          unitIndex: -1,
        });
      }
      for (const c of chars) {
        if (c.ch === ' ') {
          out.push({ text: c.ch, ...kindToStyle(c.kind), space: true, lineBreak: false, unitIndex: unitIndex++ });
        } else pushUnit(c.ch, kindToStyle(c.kind));
      }
    });
    return out;
  }
  // word (default)
  lines.forEach((line, li) => {
    if (li > 0) {
      out.push({
        text: '',
        accent: false,
        underline: false,
        highlight: false,
        strikethrough: false,
        selection: false,
        space: false,
        lineBreak: true,
        unitIndex: -1,
      });
    }
    for (const token of tokenizeStyledTextLine(line.trim())) {
      if (/^\s+$/.test(token.text)) pushSpace(token.text);
      else {
        pushUnit(token.text, {
          accent: token.accent,
          underline: token.underline,
          highlight: token.highlight,
          strikethrough: token.strikethrough,
          selection: token.selection,
        });
      }
    }
  });
  return out;
}

/** Keep words indivisible when character/line units are laid out; whitespace and authored breaks remain explicit. */
export function groupRangeTokensByWord(tokens: readonly RangeUnitToken[]): RangeUnitToken[][] {
  const groups: RangeUnitToken[][] = [];
  let word: RangeUnitToken[] = [];
  const flush = () => { if (word.length) { groups.push(word); word = []; } };
  for (const token of tokens) {
    if (token.lineBreak) { flush(); groups.push([token]); continue; }
    if (token.space || /^\s+$/.test(token.text)) { flush(); groups.push([token]); continue; }
    if (/\s/.test(token.text)) {
      flush();
      for (const part of token.text.split(/(\s+)/).filter(Boolean)) {
        if (/^\s+$/.test(part)) { flush(); groups.push([{ ...token, text: part, space: true, unitIndex: -1 }]); }
        else word.push({ ...token, text: part });
      }
      continue;
    }
    word.push(token);
  }
  flush();
  return groups;
}

export interface TextRangeUnitPose {
  index: number;
  total: number;
  /** Cascade rank 0 (first) .. 1 (last) after origin ordering. */
  rank: number;
  /** Raw 0..1 cascade progress before the shape curve. */
  progress: number;
  /** Shaped weight 0..1 driving opacity / rise / blur / scale. */
  weight: number;
  opacity: number;
  /** Vertical rise in em (0 = settled). */
  dyEm: number;
  blurPx: number;
  scale: number;
  rotationDeg: number;
}

export interface TextRangeEvaluation {
  params: ResolvedTextRangeParams;
  tokens: RangeUnitToken[];
  poses: TextRangeUnitPose[];
  /** Animator tracking envelope (em) for the whole layer at this time. */
  letterSpacingEm: number;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smoothstep = (t: number): number => {
  const u = clamp01(t);
  return u * u * (3 - 2 * u);
};

function shapeWeight(shape: TextRangeShape, progress: number): number {
  const p = clamp01(progress);
  if (shape === 'triangle') return 1 - Math.abs(2 * p - 1);
  if (shape === 'smooth') return smoothstep(p);
  return p;
}

function rankForIndex(origin: TextRangeOrigin, index: number, total: number, seed: number): number {
  if (total <= 1) return 0;
  const last = total - 1;
  if (origin === 'center') {
    const mid = last / 2;
    const half = Math.max(1e-9, last / 2);
    return Math.min(1, Math.abs(index - mid) / half);
  }
  if (origin === 'edges') {
    const mid = last / 2;
    const half = Math.max(1e-9, last / 2);
    return 1 - Math.min(1, Math.abs(index - mid) / half);
  }
  if (origin === 'randomSeeded') {
    return ((hashSeed(`${seed}:${index}`) % 1000) + 1000) % 1000 / 1000;
  }
  return index / last;
}

/**
 * Evaluate the cascade pose sequence for `total` units in render order.
 * Shared by the text-split evaluator below and by export renderers that walk
 * wrapped lines (same order, same poses).
 */
export function evaluateUnitPoses(
  total: number,
  params: ResolvedTextRangeParams,
  tRelSec: number,
  durationSec: number
): TextRangeUnitPose[] {
  const dur = Math.max(0.2, durationSec);
  const g = clamp01(Math.max(0, tRelSec) / dur);
  const range = Math.max(0, params.endPct - params.startPct);
  const span = range <= 0 ? 0.08 : Math.min(0.5, Math.max(0.08, range * 0.45));
  const usable = Math.max(0, range - span);
  const poses: TextRangeUnitPose[] = [];
  for (let i = 0; i < total; i++) {
    const rank = rankForIndex(params.origin, i, total, params.seed);
    const u = params.startPct + rank * usable + params.offsetPct;
    const progress = clamp01((g - u) / span);
    const weight = shapeWeight(params.shape, progress);
    // `triangle` is a transient accent curve: it peaks mid-window and returns
    // to 0 at BOTH ends, so driving settle-able channels with it left units
    // invisible (opacity 0) and offset (dy/blur/scale/rot) after the entrance
    // window — combined with letterWave keyframes/states the text never
    // settled. Opacity and the settle channels therefore ride the monotonic
    // progress for triangle (neutral exactly when progress hits 1); rampUp and
    // smooth weights are already monotonic and keep their shaped curve, which
    // still settles every unit at weight 1 before g = 1 (span reservation).
    const settle = params.shape === 'triangle' ? progress : weight;
    poses.push({
      index: i,
      total,
      rank,
      progress,
      weight,
      opacity: clamp01(settle),
      dyEm: (1 - settle) * 0.35,
      blurPx: (1 - settle) * 5,
      scale: 0.9 + 0.1 * settle,
      rotationDeg: (1 - settle) * 2,
    });
  }
  return poses;
}

/**
 * Evaluate every unit pose at beat-local `tRelSec` over an entrance window of
 * `durationSec`. The span reservation guarantees every unit settles (weight 1
 * for rampUp/smooth) by g = 1 with default params; offsets shift the cascade.
 */
export function evaluateTextRange(
  text: string,
  params: ResolvedTextRangeParams,
  tRelSec: number,
  durationSec: number
): TextRangeEvaluation {
  const tokens = splitTextRangeUnits(text, params.unit);
  const total = tokens.reduce((n, tok) => n + (tok.unitIndex >= 0 ? 1 : 0), 0);
  const poses = evaluateUnitPoses(total, params, tRelSec, durationSec);
  const preset = params.preset ? TEXT_RANGE_PRESETS[params.preset] : undefined;
  const pull =
    preset?.trackingFromEm && preset.trackingFromEm > 0
      ? (1 - smoothstep(clamp01(Math.max(0, tRelSec) / Math.max(0.2, durationSec)))) * preset.trackingFromEm
      : 0;
  return { params, tokens, poses, letterSpacingEm: params.letterSpacingEm + pull };
}

/**
 * Add an extra tracking amount (em) to a CSS/canvas `letter-spacing` value.
 * Falls back to the extra amount alone when the base is not parseable.
 */
export function addLetterSpacingEm(base: string | undefined, extraEm: number): string {
  if (!extraEm) return base ?? '';
  const parsed = Number.parseFloat(String(base ?? ''));
  if (!Number.isFinite(parsed)) return `${extraEm}em`;
  const next = Math.round((parsed + extraEm) * 10000) / 10000;
  return `${next}em`;
}
