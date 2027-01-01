/**
 * Phase 7 (C4b) — 2D Lottie JSON export subset.
 *
 * Pure converter (deterministic: doc in → JSON out, no clock/random): maps each
 * beat to a comp time segment (layers get in/out from beat offset + the shared
 * `resolveLayerTimeWindow` in/out semantics) and supported layer kinds to Lottie
 * layers — text (ty 5), shape/vector (ty 4), image media (ty 2 asset refs).
 *
 * Documented approximations (also returned in `approximations`):
 * - Entrance presets export in their SETTLED (post-entrance) state. The shared
 *   motion evaluator does not model entrance ramps, so no synthetic fades or
 *   moves are invented (sampling the evaluator at 2–3 points is used instead,
 *   which captures keyframes, states, modifiers and expressions honestly).
 * - `motionTarget` drift, cursor `cursorChoreography`, loopMotion, audio-reactive
 *   modulation and camera moves are render-surface concerns and are not sampled.
 * - Easing names map to cubic-bezier i/o tangents; spring/overshoot/elastic
 *   overshoot is flattened into the bezier (Lottie has no true springs).
 *   Custom `key.bezier` overrides are passed through exactly.
 * - Text uses the doc font family name (player must have it installed); letter
 *   tracking converts em → px; range animators, reveal overlays and frame
 *   decorations are not translated (settled text is exported).
 * - Vector gradients/conic fills fall back to a solid (first stop); glass
 *   fillMode, backdrop blur, layer blur and media-shape masks are not translated.
 * - Backgrounds export as a flat per-beat mood-color rect (patterns, photos and
 *   shader worlds collapse to the accessible palette base color).
 * - Media assets declare comp-sized w/h; layer scale preserves aspect (cover /
 *   contain cropping is not translated). GIF media exports as a still ref.
 * - `add` blend mode exports as normal; multiply/screen/overlay map to Lottie.
 *
 * Preflight diagnostics: EVERY layer that cannot be honestly represented (or is
 * skipped) produces an entry — nothing is ever silently dropped.
 */
import { resolveLayerTimeWindow } from '../stage/layerTiming';
import { evaluateMotionLayer, flattenPathPoints, sampleMotionChannel } from '../stage/motionEvaluator';
import { resolveAccessibleStagePalette, resolveTextLayerColor } from '../stage/stageContrast';
import {
  normalizeMotionDoc,
  resolvePixelDimensions,
  type BeatNode,
  type MotionDoc,
  type MotionEasing,
  type ResolutionTier,
  type StageLayer,
} from '../types/motionDoc';
import { triggerJsonDownload } from './projectJson';
import { withResolvedBeatLayers } from '../stage/stageEntities';

/** One unsupported / substituted item. Surfaced in the result AND the export UI. */
export interface LottieDiagnostic {
  layerId: string;
  layerName: string;
  beatId?: string;
  reason: string;
}

export interface LottieExportOptions {
  resolutionTier?: ResolutionTier;
}

export interface LottieExportResult {
  lottie: Record<string, unknown>;
  diagnostics: LottieDiagnostic[];
  approximations: string[];
  filename: string;
}

/** Lottie version string stamped on every export. */
export const LOTTIE_VERSION = '5.7.4';

const UNSUPPORTED_BG_FAMILIES = new Set(['shader', 'threeWorld', 'photo', 'morphIllustration']);

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function slugify(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'm2m-film';
}

function hexToRgb01(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  return [
    round2((parseInt(full.slice(0, 2), 16) || 0) / 255),
    round2((parseInt(full.slice(2, 4), 16) || 0) / 255),
    round2((parseInt(full.slice(4, 6), 16) || 0) / 255),
  ];
}

function isSafeHex(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
}

/** Easing name → cubic-bezier [x1, y1, x2, y2]. Springs flatten overshoot (documented). */
const EASING_BEZIER: Record<MotionEasing, [number, number, number, number]> = {
  linear: [0, 0, 1, 1],
  easeIn: [0.42, 0, 1, 1],
  easeOut: [0, 0, 0.58, 1],
  easeInOut: [0.42, 0, 0.58, 1],
  springGentle: [0.34, 1.2, 0.64, 1],
  springBouncy: [0.34, 1.5, 0.64, 1],
  overshootSnap: [0.3, 1.4, 0.6, 1],
  elasticBounce: [0.3, 1.6, 0.6, 1],
  hold: [0, 0, 1, 1],
  // Lottie keyframes are continuous; step/stepEnd flatten to a hold-style ramp (documented approximation).
  step: [0, 0, 1, 1],
  stepEnd: [0, 0, 1, 1],
  expoOut: [0.16, 1, 0.3, 1],
  expoInOut: [0.87, 0, 0.13, 1],
  quintOut: [0.22, 1, 0.36, 1],
  quintInOut: [0.83, 0, 0.17, 1],
};

function tangentsFor(easing: MotionEasing, bezier?: readonly [number, number, number, number]): { i: { x: number[]; y: number[] }; o: { x: number[]; y: number[] } } {
  const [x1, y1, x2, y2] = bezier ?? EASING_BEZIER[easing];
  return { i: { x: [x2], y: [y2] }, o: { x: [x1], y: [y1] } };
}

interface KeySource {
  timeSec: number;
  easing: MotionEasing;
  bezier?: readonly [number, number, number, number];
  hold: boolean;
}

/** Collect ordered, de-duplicated key sources for the given channels. */
function keySourcesFor(layer: StageLayer, channels: ReadonlyArray<string>): KeySource[] {
  const keys = (layer.motionKeyframes ?? [])
    .filter((k) => channels.includes(k.channel))
    .slice()
    .sort((a, b) => a.timeSec - b.timeSec || a.id.localeCompare(b.id));
  const out: KeySource[] = [];
  const seen = new Set<number>();
  for (const k of keys) {
    const t = round2(k.timeSec);
    if (seen.has(t)) continue;
    seen.add(t);
    out.push({ timeSec: k.timeSec, easing: k.easing, bezier: k.bezier, hold: k.easing === 'hold' });
  }
  return out;
}

type KsValue = number | number[];

function staticKs(value: KsValue): Record<string, unknown> {
  return { a: 0, k: value };
}

/** Build an animated Lottie property from key sources + a per-time sampler. */
function animatedKs(
  sources: KeySource[],
  beatOffsetSec: number,
  fps: number,
  sample: (timeSec: number) => KsValue
): Record<string, unknown> | null {
  if (sources.length === 0) return null;
  if (sources.length === 1 && sources[0].hold) {
    return { a: 0, k: sample(sources[0].timeSec), h: 1 } as Record<string, unknown>;
  }
  const frames = sources.map((s) => Math.round((beatOffsetSec + s.timeSec) * fps));
  // De-dupe rounded frames (keep first); a single surviving frame degrades to static.
  const uniq: KeySource[] = [];
  const seenF = new Set<number>();
  sources.forEach((s, i) => {
    if (!seenF.has(frames[i])) {
      seenF.add(frames[i]);
      uniq.push(s);
    }
  });
  if (uniq.length <= 1) return staticKs(sample(uniq[0]?.timeSec ?? 0));
  const k = uniq.map((s, i) => {
    const t = Math.round((beatOffsetSec + s.timeSec) * fps);
    const entry: Record<string, unknown> = { t, s: sample(s.timeSec) };
    if (s.hold) {
      entry.h = 1;
    } else {
      const tg = tangentsFor(s.easing, s.bezier);
      entry.i = tg.i;
      entry.o = tg.o;
    }
    void i;
    return entry;
  });
  return { a: 1, k };
}

const POS_EPS = 0.004;
const NUM_EPS = 0.0015;

function posesDiffer(a: StageLayer, b: StageLayer): boolean {
  return (
    Math.abs(a.x - b.x) > POS_EPS ||
    Math.abs(a.y - b.y) > POS_EPS ||
    Math.abs(a.scale - b.scale) > NUM_EPS ||
    Math.abs(a.rotationDeg - b.rotationDeg) > 0.02 ||
    Math.abs(a.opacity - b.opacity) > NUM_EPS
  );
}

interface LayerBuildContext {
  beat: BeatNode;
  beatOffsetSec: number;
  fps: number;
  width: number;
  height: number;
  minEdge: number;
  fontFamily: string;
  assetCounter: { next: number };
  assets: Array<Record<string, unknown>>;
  diagnostics: LottieDiagnostic[];
  approxFlags: Set<string>;
}

function noteApprox(ctx: LayerBuildContext, text: string): void {
  ctx.approxFlags.add(text);
}

function addDiag(ctx: LayerBuildContext, layer: StageLayer, reason: string): void {
  ctx.diagnostics.push({ layerId: layer.id, layerName: layer.name, beatId: ctx.beat.id, reason });
}

function px(layer: StageLayer, ctx: LayerBuildContext): [number, number] {
  return [round2((layer.x / 100) * ctx.width), round2((layer.y / 100) * ctx.height)];
}

function opacityPct(layer: StageLayer): number {
  return round2(Math.max(0, Math.min(1, layer.opacity)) * 100);
}

function scalePct(layer: StageLayer): [number, number, number] {
  const s = round2(layer.scale * 100);
  return [s, s, 100];
}

/** Sampled pose → Lottie ks triple (position / scale / rotation / opacity). */
function poseKs(pose: StageLayer, ctx: LayerBuildContext): Record<string, Record<string, unknown>> {
  const [x, y] = px(pose, ctx);
  return {
    o: staticKs(opacityPct(pose)),
    r: staticKs(round2(pose.rotationDeg)),
    p: staticKs([x, y]),
    a: staticKs([0, 0, 0]),
    s: staticKs(scalePct(pose)),
  };
}

/** Motion ks for a layer: authored keyframes (exact) → evaluator 3-point samples → static. */
function buildMotionKs(
  layer: StageLayer,
  ctx: LayerBuildContext,
  window: { startSec: number; endSec: number }
): Record<string, Record<string, unknown>> {
  const { beatOffsetSec, fps } = ctx;
  const posSources = keySourcesFor(layer, ['x', 'y']);
  const scaleSources = keySourcesFor(layer, ['scale']);
  const rotSources = keySourcesFor(layer, ['rotationDeg']);
  const opSources = keySourcesFor(layer, ['opacity']);
  const hasAuthored = posSources.length + scaleSources.length + rotSources.length + opSources.length > 0;

  if (hasAuthored) {
    const base = layer;
    const sampleX = (t: number): number => sampleMotionChannel(base, 'x', t) ?? base.x;
    const sampleY = (t: number): number => sampleMotionChannel(base, 'y', t) ?? base.y;
    const p =
      animatedKs(posSources, beatOffsetSec, fps, (t) => [
        round2((sampleX(t) / 100) * ctx.width),
        round2((sampleY(t) / 100) * ctx.height),
      ]) ?? staticKs(px(base, ctx));
    const s =
      animatedKs(scaleSources, beatOffsetSec, fps, (t) => {
        const v = round2((sampleMotionChannel(base, 'scale', t) ?? base.scale) * 100);
        return [v, v, 100];
      }) ?? staticKs(scalePct(base));
    const r =
      animatedKs(rotSources, beatOffsetSec, fps, (t) =>
        round2(sampleMotionChannel(base, 'rotationDeg', t) ?? base.rotationDeg)
      ) ?? staticKs(round2(base.rotationDeg));
    const o =
      animatedKs(opSources, beatOffsetSec, fps, (t) =>
        round2(Math.max(0, Math.min(1, sampleMotionChannel(base, 'opacity', t) ?? base.opacity)) * 100)
      ) ?? staticKs(opacityPct(base));
    return { o, r, p, a: staticKs([0, 0, 0]), s };
  }

  // No authored keyframes: sample the shared evaluator at 2–3 points. Flat →
  // static settled pose; varied (states/modifiers/expressions/parents) → keys.
  const mid = (window.startSec + window.endSec) / 2;
  const endProbe = Math.max(window.startSec, window.endSec - 0.001);
  const aspect = ctx.width / Math.max(1, ctx.height);
  const p0 = evaluateMotionLayer(layer, window.startSec, ctx.beat.layers, new Set(), aspect, 0, ctx.beat);
  const p1 = evaluateMotionLayer(layer, mid, ctx.beat.layers, new Set(), aspect, 0, ctx.beat);
  const p2 = evaluateMotionLayer(layer, endProbe, ctx.beat.layers, new Set(), aspect, 0, ctx.beat);
  if (!posesDiffer(p0, p1) && !posesDiffer(p0, p2)) {
    return poseKs(p1, ctx);
  }
  noteApprox(
    ctx,
    'Layers without authored keyframes but with evaluated motion (states/modifiers/expressions) export as 3-point linear keyframes sampled from the shared evaluator.'
  );
  const probes = [
    { t: window.startSec, pose: p0 },
    { t: mid, pose: p1 },
    { t: endProbe, pose: p2 },
  ];
  const toFrame = (tSec: number): number => Math.round((beatOffsetSec + tSec) * fps);
  const lin = { i: { x: [0.42], y: [0.42] }, o: { x: [0.58], y: [0.58] } };
  const keyed = (get: (pose: StageLayer) => KsValue): Record<string, unknown> => ({
    a: 1,
    k: probes.map((probe, i) => ({
      t: toFrame(probe.t),
      s: get(probe.pose),
      ...(i < probes.length - 1 ? { i: lin.i, o: lin.o } : {}),
    })),
  });
  return {
    o: keyed((pose) => opacityPct(pose)),
    r: keyed((pose) => round2(pose.rotationDeg)),
    p: keyed((pose) => px(pose, ctx)),
    a: staticKs([0, 0, 0]),
    s: keyed((pose) => scalePct(pose)),
  };
}

function blendModeOf(layer: StageLayer, ctx: LayerBuildContext): number {
  switch (layer.blendMode) {
    case 'multiply':
      return 1;
    case 'screen':
      return 2;
    case 'overlay':
      return 3;
    case 'add':
      noteApprox(ctx, "Blend mode 'add' has no stable Lottie mapping and exports as normal.");
      return 0;
    default:
      return 0;
  }
}

function plainTextContent(raw: string | undefined): string {
  return (raw ?? '').replace(/[*~/[\]]/g, '').trim();
}

function fontSizePxOf(layer: StageLayer, ctx: LayerBuildContext): number {
  return round2(Math.max(1, layer.fontSizeMu) * ctx.minEdge * 0.01);
}

export function exportDocToLottie(rawDoc: MotionDoc, options?: LottieExportOptions): LottieExportResult {
  const doc = normalizeMotionDoc(rawDoc);
  const tier = options?.resolutionTier ?? doc.format.resolutionTier;
  const { width, height } = resolvePixelDimensions(doc.format.aspectRatio, tier);
  const fps = doc.format.fps;
  const minEdge = Math.min(width, height);
  const fontFamily = doc.brandKit.customFontName?.trim() || 'Inter';

  const diagnostics: LottieDiagnostic[] = [];
  const approxFlags = new Set<string>([
    'Entrance presets export in their settled (post-entrance) state; no synthetic fades or moves are invented.',
    'Easing names map to cubic-bezier i/o tangents; spring/overshoot/elastic overshoot is flattened (no true springs in Lottie).',
    'Text uses the doc font family name — the viewing player must have that font installed.',
    'Backgrounds export as a flat per-beat mood-color rect (patterns, photos and shader worlds collapse to the palette base color).',
    'Media assets declare comp-sized w/h and preserve aspect; cover/contain cropping and shape masks are not translated.',
    'Layer blur, backdrop blur, glassmorphism, shadows, loop motion, motionTarget drift, camera moves and audio reactivity are not translated.',
  ]);

  // Beat offsets across the whole film.
  const beatOffsets: number[] = [];
  let cursor = 0;
  for (const beat of doc.beats) {
    beatOffsets.push(cursor);
    cursor += beat.durationSec;
  }
  const totalDur = cursor;
  const op = Math.max(1, Math.round(totalDur * fps));

  const assets: Array<Record<string, unknown>> = [];
  const layers: Array<Record<string, unknown>> = [];
  const assetCounter = { next: 0 };
  let ind = 0;

  const pushBg = (beat: BeatNode, beatOffsetSec: number): void => {
    const palette = resolveAccessibleStagePalette(doc, beat);
    const bgHex = isSafeHex(palette.bgBaseHex) ? palette.bgBaseHex : '#F4EFE2';
    const [r, g, b] = hexToRgb01(bgHex);
    ind += 1;
    layers.push({
      ddd: 0,
      ind,
      ty: 4,
      nm: `BG ${beat.id}`,
      sr: 1,
      ks: {
        o: staticKs(100),
        r: staticKs(0),
        p: staticKs([round2(width / 2), round2(height / 2)]),
        a: staticKs([0, 0, 0]),
        s: staticKs([100, 100, 100]),
      },
      ao: 0,
      shapes: [
        {
          ty: 'gr',
          nm: 'Background Fill',
          it: [
            { ty: 'rc', d: 1, s: { a: 0, k: [width, height] }, p: { a: 0, k: [0, 0] }, r: { a: 0, k: 0 }, nm: 'Rect' },
            { ty: 'fl', c: { a: 0, k: [r, g, b, 1] }, o: { a: 0, k: 100 }, r: 1, bm: 0, nm: 'Fill' },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 }, sk: { a: 0, k: 0 }, sa: { a: 0, k: 0 }, nm: 'Transform' },
          ],
        },
      ],
      ip: Math.round(beatOffsetSec * fps),
      op: Math.round((beatOffsetSec + beat.durationSec) * fps),
      st: Math.round(beatOffsetSec * fps),
      bm: 0,
    });
  };

  doc.beats.forEach((beat, beatIndex) => {
    const beatOffsetSec = beatOffsets[beatIndex];
    const effectiveFamily = beat.backgroundOverride?.enabled ? beat.backgroundOverride.family : doc.background.family;
    const effectivePreset = beat.backgroundOverride?.enabled ? beat.backgroundOverride.preset : doc.background.preset;
    if (UNSUPPORTED_BG_FAMILIES.has(effectiveFamily)) {
      diagnostics.push({
        layerId: 'background',
        layerName: `Background (${beat.id})`,
        beatId: beat.id,
        reason: `Background family '${effectiveFamily}' (preset '${effectivePreset}') has no Lottie equivalent; exported as a flat mood-color rect.`,
      });
    }
    pushBg(beat, beatOffsetSec);
  });

  // Film-level postFx check (single diagnostic, not per layer).
  const postFx = doc.background.postFx as
    | { filmLook?: string; halation?: number; chromaticAberration?: number; overlayFx?: string }
    | undefined;
  if (
    postFx &&
    (postFx.filmLook !== undefined ||
      (postFx.halation ?? 0) > 0 ||
      (postFx.chromaticAberration ?? 0) > 0 ||
      (postFx.overlayFx !== undefined && postFx.overlayFx !== 'none'))
  ) {
    diagnostics.push({
      layerId: 'background',
      layerName: 'Background postFx',
      reason: `Post-FX film look grade (${[
        postFx.filmLook ? `filmLook '${postFx.filmLook}'` : null,
        postFx.halation ? `halation ${postFx.halation}` : null,
        postFx.chromaticAberration ? `chromatic aberration ${postFx.chromaticAberration}` : null,
        postFx.overlayFx && postFx.overlayFx !== 'none' ? `overlay '${postFx.overlayFx}'` : null,
      ]
        .filter(Boolean)
        .join(', ')}) has no Lottie equivalent and is omitted.`,
    });
  }

  const ctxFor = (beat: BeatNode, beatIndex: number): LayerBuildContext => ({
    beat,
    beatOffsetSec: beatOffsets[beatIndex],
    fps,
    width,
    height,
    minEdge,
    fontFamily,
    assetCounter,
    assets,
    diagnostics,
    approxFlags,
  });

  doc.beats.forEach((beat, beatIndex) => {
    const ctx = ctxFor(withResolvedBeatLayers(doc, beat, beatIndex), beatIndex);
    // v0.12.12 Part 2.7: hideMatteSource honored from consumer OR source side.
    const hiddenMatteSources = new Set(
      beat.layers
        .filter((l) => l.trackMatte && (l.hideMatteSource || beat.layers.find((s) => s.id === l.trackMatte!.sourceLayerId)?.hideMatteSource))
        .map((l) => l.trackMatte!.sourceLayerId)
    );
    for (const layer of beat.layers) {
      const window = resolveLayerTimeWindow(layer, beat.durationSec);
      const ip = Math.max(0, Math.round((ctx.beatOffsetSec + window.startSec) * fps));
      let layerOp = Math.min(op, Math.round((ctx.beatOffsetSec + window.endSec) * fps));
      if (layerOp <= ip) layerOp = Math.min(op, ip + 1);
      const st = Math.round(ctx.beatOffsetSec * fps);
      const motionKs = (): Record<string, Record<string, unknown>> => buildMotionKs(layer, ctx, window);

      if (layer.trackMatte) {
        addDiag(
          ctx,
          layer,
          `Track matte '${layer.trackMatte.mode}' from '${layer.trackMatte.sourceLayerId}' has no Lottie equivalent; layer exported without the matte.`
        );
      }
      if (layer.kind === 'adjustment') {
        addDiag(ctx, layer, 'Adjustment layer grades the below-composite; Lottie has no equivalent, so it is omitted.');
        continue;
      }
      if (hiddenMatteSources.has(layer.id)) {
        addDiag(ctx, layer, 'Hidden matte source (hideMatteSource) is omitted from the Lottie export.');
        continue;
      }
      if (layer.kind === 'model3d') {
        addDiag(
          ctx,
          layer,
          `3D layer (assembly '${layer.assembly3d ?? 'model3d'}') has no 2D Lottie equivalent and is omitted.`
        );
        continue;
      }
      if (layer.kind === 'rig_anchor' || layer.kind === 'rig_joint' || layer.kind === 'rig_part') {
        addDiag(ctx, layer, `Rig ${layer.kind} has no Lottie equivalent and is omitted.`);
        continue;
      }

      // Shared particle flags across kinds.
      if (layer.particleBurst || layer.particleConfig || (layer.kind === 'shape' && layer.shapeKind === 'particleBurst')) {
        addDiag(ctx, layer, 'Deterministic particle burst/emitter is omitted; the base layer shape is exported statically.');
      }
      if (layer.kind === 'shape' && layer.shapeKind === 'particleBurst') {
        // Falls through to the shape rect/ellipse mapping below as a static disc.
      }
      if (layer.textRangeAnimator) {
        noteApprox(ctx, 'Kinetic-type range animators are not translated; settled text is exported.');
      }
      if (layer.revealEffect && layer.revealEffect !== 'none') {
        noteApprox(ctx, `Reveal effect '${layer.revealEffect}' is not translated; settled content is exported.`);
      }
      if (layer.frameDecoration && layer.frameDecoration !== 'none') {
        noteApprox(ctx, `Frame decoration '${layer.frameDecoration}' is not translated.`);
      }

      // ---- text (+ metric as honest text) ----
      if (layer.kind === 'text' || layer.kind === 'metric') {
        const rawText =
          layer.kind === 'metric'
            ? `${layer.metricValue ?? ''} ${layer.metricLabel ?? ''}`.trim()
            : layer.text ?? '';
        const content = plainTextContent(rawText);
        if (!content) {
          addDiag(ctx, layer, 'Empty text content; layer omitted.');
          continue;
        }
        const palette = resolveAccessibleStagePalette(doc, beat);
        const fillHex = isSafeHex(layer.customColor) && layer.colorTone === 'custom'
          ? layer.customColor
          : layer.colorTone === 'accent'
            ? (isSafeHex(doc.brandKit.accent) ? doc.brandKit.accent : palette.fgAccent)
            : layer.colorTone === 'secondary'
              ? (isSafeHex(doc.brandKit.secondary) ? doc.brandKit.secondary : palette.fgSecondary)
              : resolveTextLayerColor(layer, palette);
        const [fr, fg, fb] = hexToRgb01(isSafeHex(fillHex) ? fillHex : palette.fgPrimary);
        const sizePx = fontSizePxOf(layer, ctx);
        const trackingPx = round2((layer.letterSpacingEm ?? 0) * sizePx);
        const justify = layer.align === 'center' ? 2 : layer.align === 'right' ? 1 : 0;
        const ks = motionKs();
        ind += 1;
        layers.push({
          ddd: 0,
          ind,
          ty: 5,
          nm: layer.name,
          sr: 1,
          ks: { ...ks, a: staticKs([0, 0, 0]) },
          ao: 0,
          t: {
            d: {
              k: [
                {
                  s: {
                    s: sizePx,
                    f: fontFamily,
                    t: content,
                    j: justify,
                    lh: round2(sizePx * 1.2),
                    ...(trackingPx !== 0 ? { ls: trackingPx } : {}),
                    fc: [fr, fg, fb],
                  },
                  t: 0,
                },
              ],
            },
            p: {},
            m: { g: 1, a: { a: [] } },
            a: [],
          },
          ip,
          op: layerOp,
          st,
          bm: blendModeOf(layer, ctx),
        });
        continue;
      }

      // ---- image media / logo with a real ref ----
      const mediaUrl = layer.kind === 'media' ? layer.mediaUrl : layer.kind === 'logo' ? layer.logoDataUrl : undefined;
      if (layer.kind === 'media' || layer.kind === 'logo') {
        const isVideo = layer.kind === 'media' && layer.mediaKind === 'video';
        const isPlaceholder = layer.kind === 'media' && (layer.mediaKind === 'placeholder' || !mediaUrl);
        if (isVideo) {
          addDiag(ctx, layer, 'Video media has no Lottie equivalent; exported as a static placeholder rect.');
          pushPlaceholder(layer, ctx, layers, { indRef: { get: () => ind, set: (v: number) => { ind = v; } }, ip, op: layerOp, st });
          continue;
        }
        if (layer.kind === 'logo' && !mediaUrl) {
          addDiag(ctx, layer, 'Logo layer has no image data; exported as a static placeholder rect.');
          pushPlaceholder(layer, ctx, layers, { indRef: { get: () => ind, set: (v: number) => { ind = v; } }, ip, op: layerOp, st });
          continue;
        }
        if (isPlaceholder) {
          addDiag(ctx, layer, 'Empty media slot has no image; exported as a static placeholder rect.');
          pushPlaceholder(layer, ctx, layers, { indRef: { get: () => ind, set: (v: number) => { ind = v; } }, ip, op: layerOp, st });
          continue;
        }
        if (layer.kind === 'media' && layer.mediaKind === 'gif') {
          addDiag(ctx, layer, 'Animated GIF media exports as a still image ref (Lottie subset has no animated raster).');
        }
        const assetId = `img_${assetCounter.next}`;
        assetCounter.next += 1;
        assets.push({ id: assetId, w: width, h: height, u: '', p: mediaUrl, e: 0 });
        const ks = motionKs();
        const fit = round2(Math.max(0.5, Math.min(96, layer.widthPct)) * Math.max(0.25, Math.min(3.5, layer.scale)));
        ind += 1;
        layers.push({
          ddd: 0,
          ind,
          ty: 2,
          nm: layer.name,
          refId: assetId,
          sr: 1,
          ks: { ...ks, s: staticKs([fit, fit, 100]) },
          ao: 0,
          w: width,
          h: height,
          ip,
          op: layerOp,
          st,
          bm: blendModeOf(layer, ctx),
        });
        continue;
      }

      // ---- widget / icon / cursor / connector / duplicator → placeholder + diagnostic ----
      if (
        layer.kind === 'widget' ||
        layer.kind === 'icon' ||
        layer.kind === 'cursor' ||
        layer.kind === 'connector' ||
        layer.kind === 'duplicator'
      ) {
        const detail =
          layer.kind === 'widget'
            ? `widget '${layer.widgetKind ?? 'unknown'}'`
            : layer.kind === 'icon'
              ? `icon '${layer.iconSlug ?? 'unknown'}'`
              : layer.kind;
        addDiag(ctx, layer, `Interactive ${detail} has no Lottie equivalent; exported as a static placeholder rect.`);
        pushPlaceholder(layer, ctx, layers, { indRef: { get: () => ind, set: (v: number) => { ind = v; } }, ip, op: layerOp, st });
        continue;
      }

      // ---- shape / vector → ty 4 ----
      if (layer.kind === 'shape' || layer.kind === 'vector') {
        const built = buildVectorShapes(layer, ctx, doc, beat);
        if (!built) continue; // diagnostic already recorded
        const ks = motionKs();
        ind += 1;
        layers.push({
          ddd: 0,
          ind,
          ty: 4,
          nm: layer.name,
          sr: 1,
          ks,
          ao: 0,
          shapes: built,
          ip,
          op: layerOp,
          st,
          bm: blendModeOf(layer, ctx),
        });
        continue;
      }

      // ---- anything else: never silently dropped ----
      addDiag(ctx, layer, `Layer kind '${layer.kind}' has no Lottie mapping and is omitted.`);
    }
  });

  const lottie: Record<string, unknown> = {
    v: LOTTIE_VERSION,
    fr: fps,
    ip: 0,
    op,
    w: width,
    h: height,
    nm: doc.title,
    ddd: 0,
    assets,
    layers,
  };

  return {
    lottie,
    diagnostics,
    approximations: [...approxFlags],
    filename: `${slugify(doc.title)}-${width}x${height}-${fps}fps.lottie.json`,
  };
}

function pushPlaceholder(
  layer: StageLayer,
  ctx: LayerBuildContext,
  layers: Array<Record<string, unknown>>,
  timing: { indRef: { get: () => number; set: (v: number) => void }; ip: number; op: number; st: number }
): void {
  const pw = round2((Math.max(0.5, Math.min(96, layer.widthPct)) / 100) * ctx.width);
  const ph = round2(pw * 0.5 * Math.max(0.1, Math.min(3, layer.heightScale)));
  const ks = buildMotionKs(layer, ctx, { startSec: 0, endSec: 1 });
  const next = timing.indRef.get() + 1;
  timing.indRef.set(next);
  layers.push({
    ddd: 0,
    ind: next,
    ty: 4,
    nm: `${layer.name} (placeholder)`,
    sr: 1,
    ks,
    ao: 0,
    shapes: [
      {
        ty: 'gr',
        nm: 'Placeholder',
        it: [
          { ty: 'rc', d: 1, s: { a: 0, k: [pw, ph] }, p: { a: 0, k: [0, 0] }, r: { a: 0, k: 8 }, nm: 'Rect' },
          { ty: 'fl', c: { a: 0, k: [0.54, 0.56, 0.62, 1] }, o: { a: 0, k: 40 }, r: 1, bm: 0, nm: 'Fill' },
          { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 }, sk: { a: 0, k: 0 }, sa: { a: 0, k: 0 }, nm: 'Transform' },
        ],
      },
    ],
    ip: timing.ip,
    op: timing.op,
    st: timing.st,
    bm: 0,
  });
}

function solidFillOf(
  paint: StageLayer['vectorFill'],
  layer: StageLayer,
  ctx: LayerBuildContext,
  what: string
): { rgb: [number, number, number]; opacity: number } {
  if (paint.kind === 'solid' && isSafeHex(paint.color)) {
    return { rgb: hexToRgb01(paint.color), opacity: round2(paint.opacity * 100) };
  }
  if ((paint.kind === 'linearGradient' || paint.kind === 'radialGradient' || paint.kind === 'conicGradient')) {
    const first = paint.stops?.[0];
    const fallback = first && isSafeHex(first.color) ? first.color : isSafeHex(paint.color) ? paint.color : '#FFFFFF';
    addDiag(ctx, layer, `${what} uses '${paint.kind}' which has no Lottie equivalent; exported as solid '${fallback}'.`);
    return { rgb: hexToRgb01(fallback), opacity: round2((first?.opacity ?? paint.opacity) * 100) };
  }
  addDiag(ctx, layer, `${what} has an unparsable color; exported as solid white.`);
  return { rgb: [1, 1, 1], opacity: 100 };
}

function parseViewBox(value: string | undefined): { minX: number; minY: number; w: number; h: number } {
  const n = String(value ?? '0 0 100 100').trim().split(/[\s,]+/).map(Number);
  return {
    minX: Number.isFinite(n[0]) ? n[0] : 0,
    minY: Number.isFinite(n[1]) ? n[1] : 0,
    w: n[2] > 0 ? n[2] : 100,
    h: n[3] > 0 ? n[3] : 100,
  };
}

/**
 * Build ty-4 `shapes` for shape/vector layers. Returns null (with diagnostic)
 * only when nothing honest can be emitted.
 */
function buildVectorShapes(
  layer: StageLayer,
  ctx: LayerBuildContext,
  doc: MotionDoc,
  beat: BeatNode
): Array<Record<string, unknown>> | null {
  const enabledModifiers = (layer.vectorModifiers ?? []).filter((m) => m.enabled !== false);
  if (enabledModifiers.length > 0) {
    addDiag(
      ctx,
      layer,
      `Vector modifiers (${enabledModifiers.map((m) => m.kind).join(', ')}) are not evaluated; base geometry is exported unmodified.`
    );
  }
  if (layer.kind === 'shape' && layer.fillMode === 'glass') {
    addDiag(ctx, layer, "Glass fillMode has no Lottie equivalent; exported as a solid fill.");
  }

  // Fill color: vector layers use vectorFill; shape kinds use the text-tone rule.
  let fill: { rgb: [number, number, number]; opacity: number };
  if (layer.kind === 'vector') {
    fill = solidFillOf(layer.vectorFill, layer, ctx, 'Vector fill');
  } else {
    const palette = resolveAccessibleStagePalette(doc, beat);
    const toneHex =
      layer.colorTone === 'custom' && isSafeHex(layer.customColor)
        ? layer.customColor
        : layer.colorTone === 'accent'
          ? (isSafeHex(doc.brandKit.accent) ? doc.brandKit.accent : palette.fgAccent)
          : layer.colorTone === 'secondary'
            ? (isSafeHex(doc.brandKit.secondary) ? doc.brandKit.secondary : palette.fgSecondary)
            : resolveTextLayerColor(layer, palette);
    fill = { rgb: hexToRgb01(isSafeHex(toneHex) ? toneHex : palette.fgPrimary), opacity: 100 };
  }

  const strokePaint = layer.vectorStroke;
  const hasStroke = layer.kind === 'vector' && strokePaint.kind !== 'none';
  let stroke: { rgb: [number, number, number]; opacity: number; width: number } | null = null;
  if (hasStroke) {
    if (strokePaint.kind === 'solid' && isSafeHex(strokePaint.color)) {
      stroke = { rgb: hexToRgb01(strokePaint.color), opacity: round2(strokePaint.opacity * 100), width: layer.vectorStrokeWidth };
    } else if (strokePaint.kind !== 'none') {
      const fallback = isSafeHex(strokePaint.color) ? strokePaint.color : '#FFFFFF';
      addDiag(ctx, layer, `Vector stroke uses '${strokePaint.kind}' which has no Lottie equivalent; exported as solid '${fallback}'.`);
      stroke = { rgb: hexToRgb01(fallback), opacity: round2(strokePaint.opacity * 100), width: layer.vectorStrokeWidth };
    }
  }
  if (layer.kind === 'shape' && layer.fillMode === 'outline') {
    // Outline shapes: stroke in the fill color, no fill.
    stroke = { rgb: fill.rgb, opacity: fill.opacity, width: 3 };
    fill = { rgb: fill.rgb, opacity: 0 };
  }

  const localW = 100;
  const vb = parseViewBox(layer.vectorViewBox);
  const localH = round2((localW * vb.h) / Math.max(1e-6, vb.w));
  const toLocal = (x: number, y: number): [number, number] => [
    round2(((x - vb.minX) / Math.max(1e-6, vb.w) - 0.5) * localW),
    round2(((y - vb.minY) / Math.max(1e-6, vb.h) - 0.5) * localH),
  ];

  let geometry: Record<string, unknown>;
  const primitive = layer.vectorPrimitive;
  const pathData = layer.vectorPathData?.trim();
  if (pathData && (primitive === 'path' || primitive === undefined || primitive === 'line')) {
    const pts = flattenPathPoints(pathData, 12);
    if (pts.length < 2) {
      addDiag(ctx, layer, 'Vector path data produced no renderable points; exported as an ellipse placeholder.');
      geometry = { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [localW, localH] }, d: 1, nm: 'Ellipse' };
    } else {
      const closed = /Z\s*$/i.test(pathData);
      geometry = {
        ty: 'sh',
        ks: {
          a: 0,
          k: {
            v: pts.map((p) => toLocal(p.x, p.y)),
            i: pts.map(() => [0, 0]),
            o: pts.map(() => [0, 0]),
            c: closed,
          },
        },
        nm: 'Path',
      };
    }
  } else if (primitive === 'circle' || primitive === 'ellipse') {
    geometry = { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [localW, localH] }, d: 1, nm: 'Ellipse' };
  } else if (primitive === 'rectangle' || primitive === 'roundedRectangle' || primitive === 'capsule') {
    geometry = {
      ty: 'rc',
      d: 1,
      s: { a: 0, k: [localW, localH] },
      p: { a: 0, k: [0, 0] },
      r: { a: 0, k: primitive === 'rectangle' ? 0 : Math.max(0, Math.min(50, layer.vectorCornerRadius)) },
      nm: 'Rect',
    };
  } else if (pathData) {
    // Decorative primitives WITH authored path data: geometry is faithful, no diagnostic.
    const pts = flattenPathPoints(pathData, 12);
    if (pts.length < 2) {
      addDiag(ctx, layer, `Vector primitive '${primitive}' path produced no points; exported as an ellipse placeholder.`);
      geometry = { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [localW, localH] }, d: 1, nm: 'Ellipse' };
    } else {
      const closed = /Z\s*$/i.test(pathData);
      geometry = {
        ty: 'sh',
        ks: { a: 0, k: { v: pts.map((p) => toLocal(p.x, p.y)), i: pts.map(() => [0, 0]), o: pts.map(() => [0, 0]), c: closed } },
        nm: 'Path',
      };
    }
  } else if (layer.kind === 'shape') {
    // Shape kinds without vector geometry: honest primitive mapping.
    const ellipseKinds = new Set(['circleOrb', 'particleBurst']);
    if (ellipseKinds.has(layer.shapeKind ?? '')) {
      geometry = { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [localW, localW] }, d: 1, nm: 'Ellipse' };
    } else {
      geometry = { ty: 'rc', d: 1, s: { a: 0, k: [localW, round2(localW * 0.28)] }, p: { a: 0, k: [0, 0] }, r: { a: 0, k: 14 }, nm: 'Rect' };
    }
    if (layer.shapeKind === 'particleBurst') {
      // Particle diagnostic already recorded above; geometry stays a static disc.
    }
  } else {
    const name = primitive ?? 'unknown';
    addDiag(ctx, layer, `Vector primitive '${name}' has no path data; exported as an ellipse placeholder.`);
    geometry = { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [localW, localH] }, d: 1, nm: 'Ellipse' };
  }

  const items: Array<Record<string, unknown>> = [geometry];
  if (fill.opacity > 0) {
    items.push({ ty: 'fl', c: { a: 0, k: [...fill.rgb, 1] }, o: { a: 0, k: fill.opacity }, r: 1, bm: 0, nm: 'Fill' });
  }
  if (stroke && stroke.width > 0) {
    items.push({
      ty: 'st',
      c: { a: 0, k: [...stroke.rgb, 1] },
      o: { a: 0, k: stroke.opacity },
      w: { a: 0, k: stroke.width },
      lc: 2,
      lj: 2,
      bm: 0,
      nm: 'Stroke',
    });
  }
  const trimActive =
    layer.vectorTrimStart > 0 || layer.vectorTrimEnd < 1 || (layer.motionKeyframes ?? []).some((k) => k.channel === 'vectorTrimStart' || k.channel === 'vectorTrimEnd');
  if (trimActive) {
    const trimKeys = (layer.motionKeyframes ?? [])
      .filter((k) => k.channel === 'vectorTrimStart' || k.channel === 'vectorTrimEnd')
      .slice()
      .sort((a, b) => a.timeSec - b.timeSec);
    const at = (channel: 'vectorTrimStart' | 'vectorTrimEnd', t: number): number =>
      round2(((sampleMotionChannel(layer, channel, t) ?? (channel === 'vectorTrimStart' ? layer.vectorTrimStart : layer.vectorTrimEnd)) as number) * 100);
    if (trimKeys.length === 0) {
      items.push({
        ty: 'tm',
        s: { a: 0, k: round2(layer.vectorTrimStart * 100) },
        e: { a: 0, k: round2(layer.vectorTrimEnd * 100) },
        o: { a: 0, k: 0 },
        m: 1,
        nm: 'Trim',
      });
    } else {
      const times = [...new Set(trimKeys.map((k) => round2(k.timeSec)))].sort((a, b) => a - b);
      const keyed = (channel: 'vectorTrimStart' | 'vectorTrimEnd'): Record<string, unknown> => ({
        a: 1,
        k: times.map((t) => ({ t: Math.round((ctx.beatOffsetSec + t) * ctx.fps), s: [at(channel, t)] })),
      });
      items.push({ ty: 'tm', s: keyed('vectorTrimStart'), e: keyed('vectorTrimEnd'), o: { a: 0, k: 0 }, m: 1, nm: 'Trim' });
    }
  }

  // Scale the 100-unit local box to the authored stage width.
  const targetW = (Math.max(0.5, Math.min(96, layer.widthPct)) / 100) * ctx.width * Math.max(0.25, Math.min(3.5, layer.scale));
  const shapeScale = round2((targetW / localW) * 100);
  const shapeScaleY = round2(shapeScale * Math.max(0.1, Math.min(3, layer.heightScale)));
  items.push({
    ty: 'tr',
    p: { a: 0, k: [0, 0] },
    a: { a: 0, k: [0, 0] },
    s: { a: 0, k: [shapeScale, shapeScaleY] },
    r: { a: 0, k: 0 },
    o: { a: 0, k: 100 },
    sk: { a: 0, k: 0 },
    sa: { a: 0, k: 0 },
    nm: 'Transform',
  });
  return [{ ty: 'gr', nm: layer.name, it: items }];
}

/** Download helper mirroring the other deliverables (JSON blob, tokens untouched). */
export function downloadLottieJson(filename: string, lottie: Record<string, unknown>): void {
  triggerJsonDownload(filename, JSON.stringify(lottie, null, 2));
}
