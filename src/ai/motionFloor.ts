import type { CreativeBrief, MotionDoc, StageLayer } from '../types/motionDoc';
import { dealMoment, hashSeed, seededRng } from './designDealers';

/**
 * Motion floor (Phase 5 × 6): the agent HAS motion tools — 19 entrances,
 * exits, 13 beat transitions, keyframes, seeded modifiers, path motion,
 * parents, morphs — but a one-shot build from a weak model leaves every
 * layer on schema defaults (uniform wordBlurRise + blurCrossfade, zero
 * keyframes), which reads as plain. The engine therefore DEALS AND APPLIES
 * a floor at commit time: every beat gets its dealt moment, entrance
 * variety and varied transitions unless the model already did that work.
 * Model work is never overwritten; every floor application is disclosed.
 */

const TITLE_ENTRANCES = ['wordBlurRise', 'editorialMaskSlide', 'scaleSnapLock'];
const ART_ENTRANCES = ['popSpring', 'elasticPop', 'dropBounce', 'slideUp'];
// Deliberately NO 'highlightSweep' in the dealt pool: its marker band behind
// text is a strong stylistic choice that stays model/owner-selected. Dealing
// it to ~1 in 4 text layers put bands behind text nobody asked for, and its
// old ink-blend rendering read as a dark shadow smear on light stages.
const TEXT_ENTRANCES = ['wordStagger', 'focusPull', 'slideUp', 'editorialMaskSlide'];
const TRANSITION_ROTATION = ['blurCrossfade', 'softScaleThrough', 'verticalEditorialPush', 'focusRackDissolve', 'baselineMaskWipe'];

export interface MotionFloorResult {
  doc: MotionDoc;
  momentsApplied: string[];
  entrancesVaried: number;
  transitionsVaried: number;
  cameraMovesDealt: number;
}

const hasMotion = (layer: StageLayer): boolean =>
  Boolean(layer.motionKeyframes?.length || layer.motionModifiers?.length || layer.pathMotion || layer.pathMorph);

function mainArtLayer(beat: MotionDoc['beats'][number]): StageLayer | null {
  const candidates = beat.layers.filter((layer) => (layer.kind === 'vector' || layer.kind === 'shape') && (layer.widthPct ?? 0) < 80);
  if (!candidates.length) return null;
  const grouped = candidates.filter((layer) => layer.groupId);
  const pool = grouped.length ? grouped : candidates;
  return pool.reduce((best, layer) => ((layer.widthPct ?? 0) > (best.widthPct ?? 0) ? layer : best), pool[0]);
}

function applyMoment(art: StageLayer, brief: CreativeBrief, role: string, beatIndex: number, durationSec: number): string {
  const moment = dealMoment(brief, role, beatIndex);
  const t0 = 0.25;
  const t1 = Math.min(Math.max(1.1, durationSec * 0.55), Math.max(0.6, durationSec - 0.3));
  const keys = (channel: string, from: number, to: number, easing: string) => [
    { id: `floor-${art.id}-a`, timeSec: t0, channel: channel as never, value: from, easing: easing as never },
    { id: `floor-${art.id}-b`, timeSec: t1, channel: channel as never, value: to, easing: easing as never },
  ];
  const modifier = (kind: string, channel: string, amplitude: number, frequencyHz: number) => {
    art.motionModifiers = [{ id: `floor-${art.id}-mod`, kind: kind as never, channel: channel as never, amplitude, frequencyHz, phaseDeg: 0, seed: brief.seed + beatIndex }];
    return kind;
  };

  switch (moment.kind) {
    case 'pulseRing': return modifier('pulse', 'scale', 0.16, 0.4);
    case 'waveRide': return modifier('oscillate', 'y', 3.5, 0.35);
    case 'slowSpin': return modifier('spin', 'rotationDeg', 10, 0.12);
    case 'pathReveal':
      if (art.vectorPrimitive === 'path' || art.vectorPathData) { art.motionKeyframes = keys('vectorTrimEnd', 0, 1, 'easeInOut'); return 'pathReveal'; }
      art.motionKeyframes = keys('scale', 0.82, 1, 'easeOut'); return 'scaleReveal (path fallback)';
    case 'morphClay': case 'morph':
      if (art.pathMorph) { art.motionKeyframes = keys('morphProgress', 0, 1, 'easeInOut'); return 'morph'; }
      return modifier('pulse', 'scale', 0.12, 0.3);
    case 'springKey': art.motionKeyframes = keys('scale', 0.8, 1, 'springBouncy'); return 'springKey';
    case 'growScale': case 'barGrow': case 'countSnap': art.motionKeyframes = keys('scale', 0.82, 1, 'easeOut'); return moment.kind;
    case 'gentleRise': art.motionKeyframes = keys('y', art.y + 5, art.y, 'easeOut'); return 'gentleRise';
    case 'candleGlow': case 'slowFade': art.motionKeyframes = keys('opacity', 0, art.opacity, 'easeOut'); return moment.kind;
    default: art.motionKeyframes = keys('scale', 0.85, 1, 'easeOut'); return moment.kind;
  }
}

export function applyMotionFloor(doc: MotionDoc, brief: CreativeBrief | undefined): MotionFloorResult {
  const result: MotionFloorResult = { doc, momentsApplied: [], entrancesVaried: 0, transitionsVaried: 0, cameraMovesDealt: 0 };
  if (!brief) return result;
  const next = structuredClone(doc);

  next.beats.forEach((beat, index) => {
    if (!beat.layers.some(hasMotion)) {
      const art = mainArtLayer(beat);
      if (art) result.momentsApplied.push(`${beat.displayName || beat.role}: ${applyMoment(art, brief, beat.role, index, beat.durationSec)}`);
    }
    // Entrance variety: a beat where every layer shares one entrance is a default, not a choice.
    const entrances = new Set(beat.layers.map((layer) => layer.entrance));
    if (beat.layers.length > 1 && entrances.size === 1) {
      const rng = seededRng(hashSeed(`${brief.seed}:entrance:${index}`));
      const pick = (options: string[]) => options[Math.floor(rng() * options.length)];
      const titlePick = pick(TITLE_ENTRANCES);
      const artPick = pick(ART_ENTRANCES);
      const textPick = pick(TEXT_ENTRANCES);
      const titleLayer = beat.layers.filter((layer) => layer.kind === 'text').sort((a, b) => (b.fontSizeMu ?? 0) - (a.fontSizeMu ?? 0))[0];
      const anyDelay = beat.layers.some((layer) => (layer.delaySec ?? 0) > 0);
      [...beat.layers].sort((a, b) => (a.z ?? 0) - (b.z ?? 0)).forEach((layer, order) => {
        layer.entrance = (layer === titleLayer ? titlePick : layer.kind === 'text' ? textPick : artPick) as StageLayer['entrance'];
        if (!anyDelay) layer.delaySec = Math.round(order * 0.09 * 100) / 100;
        if (layer.kind !== 'text' && layer.easing === 'auto') layer.easing = 'springGentle' as StageLayer['easing'];
      });
      result.entrancesVaried++;
    }
  });

  // Transition variety: uniform defaults across a multi-beat film get a dealt rotation.
  if (next.beats.length > 2 && new Set(next.beats.map((beat) => beat.transitionOut)).size === 1) {
    const rng = seededRng(hashSeed(`${brief.seed}:transitions`));
    let previous: string = next.beats[0].transitionOut;
    next.beats.slice(0, -1).forEach((beat) => {
      let pick = TRANSITION_ROTATION[Math.floor(rng() * TRANSITION_ROTATION.length)];
      if (pick === previous) pick = TRANSITION_ROTATION[(TRANSITION_ROTATION.indexOf(pick) + 1) % TRANSITION_ROTATION.length];
      beat.transitionOut = pick as never;
      previous = pick;
      result.transitionsVaried++;
    });
  }
  // Camera floor: a multi-beat film where every camera is static reads as slides.
  // Deal one pro move per beat by role (deterministic, disclosed in the receipt).
  if (next.beats.length > 1 && next.beats.every((beat) => beat.camera.move === 'static')) {
    const ROLE_MOVES: Record<string, { move: string; amount: number }> = {
      hook: { move: 'pushIn', amount: 0.55 },
      premise: { move: 'panRight', amount: 0.5 },
      mechanism: { move: 'orbitLeft', amount: 0.5 },
      rule: { move: 'tiltUp', amount: 0.45 },
      consequence: { move: 'pullOut', amount: 0.5 },
      cta: { move: 'pushIn', amount: 0.35 },
    };
    next.beats.forEach((beat) => {
      const dealt = ROLE_MOVES[beat.role] ?? { move: 'pushIn', amount: 0.45 };
      beat.camera = { ...beat.camera, move: dealt.move as never, moveAmount: dealt.amount };
      result.cameraMovesDealt++;
    });
  }
  return { ...result, doc: next };
}
