import type { MotionDna } from '../marketplace/tasteSkillTypes';
import type {
  BeatNode,
  BeatStaggerMode,
  LayerEasing,
  LayerEntrance,
  LayerExit,
  MotionDoc,
  StageLayer,
} from '../types/motionDoc';

export interface OrthogonalBeatVariation {
  id: 'snappy-tactile' | 'editorial-glide' | 'dramatic-reveal' | 'minimal-still';
  label: string;
  description: string;
  beat: BeatNode;
}

const VALID_EASINGS: ReadonlySet<string> = new Set<LayerEasing>([
  'auto',
  'linear',
  'easeIn',
  'easeOut',
  'easeInOut',
  'springGentle',
  'springBouncy',
  'overshootSnap',
  'elasticBounce',
  'step',
  'stepEnd',
]);

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function resolveLayerEasing(easingFamily: string): LayerEasing {
  if (VALID_EASINGS.has(easingFamily)) return easingFamily as LayerEasing;
  const lower = easingFamily.toLowerCase();
  if (lower.includes('elastic')) return 'elasticBounce';
  if (lower.includes('step')) return lower.includes('end') ? 'stepEnd' : 'step';
  if (lower.includes('overshoot') || lower.includes('snap')) return 'overshootSnap';
  if (lower.includes('bouncy') || lower.includes('tactile')) return 'springBouncy';
  if (lower.includes('spring')) return 'springGentle';
  if (lower.includes('linear')) return 'linear';
  if (lower.includes('inout') || lower.includes('cinematic') || lower.includes('dramatic')) return 'easeInOut';
  if (lower.includes('in')) return 'easeIn';
  return 'easeOut';
}

function overshootForEasing(easing: string): number {
  switch (resolveLayerEasing(easing)) {
    case 'elasticBounce':
      return 0.28;
    case 'springBouncy':
      return 0.2;
    case 'overshootSnap':
      return 0.14;
    case 'springGentle':
      return 0.08;
    case 'linear':
      return 0;
    default:
      return 0.02;
  }
}

function inferSpatialAxes(beat: BeatNode): string[] {
  const axes = new Set<string>();
  for (const layer of beat.layers) {
    if (layer.layerRole === 'background') continue;
    if (layer.motionTarget?.dxPct || layer.entrance === 'slideLeft' || layer.entrance === 'slideRight') {
      axes.add('x');
    }
    if (
      layer.motionTarget?.dyPct ||
      layer.entrance === 'slideUp' ||
      layer.entrance === 'slideDown' ||
      layer.entrance === 'wordBlurRise' ||
      layer.entrance === 'editorialMaskSlide' ||
      layer.entrance === 'dropBounce'
    ) {
      axes.add('y');
    }
    if (Math.abs(layer.z) > 10 || layer.kind === 'model3d' || layer.kind === 'rig_anchor' || layer.kind === 'rig_joint' || layer.kind === 'rig_part') {
      axes.add('z');
    }
    if (
      layer.motionTarget?.dScale ||
      layer.entrance === 'scaleSnapLock' ||
      layer.entrance === 'popSpring' ||
      layer.entrance === 'elasticPop' ||
      layer.entrance === 'focusPull'
    ) {
      axes.add('scale');
    }
    if (layer.motionTarget?.dRotDeg || Math.abs(layer.rotationDeg) > 1) {
      axes.add('rotate');
    }
  }
  if (axes.size === 0) axes.add('y');
  return Array.from(axes);
}

/**
 * Extracts a reusable `MotionDna` signature from a single beat's timing, easing, stagger, and spatial axes.
 */
export function extractMotionDnaFromBeat(beat: BeatNode): MotionDna {
  const activeLayers = beat.layers.filter((l) => l.layerRole !== 'background');

  // Dominant easing
  const easingCounts = new Map<string, number>();
  for (const layer of activeLayers) {
    const key = layer.easing && layer.easing !== 'auto' ? layer.easing : 'easeOut';
    easingCounts.set(key, (easingCounts.get(key) ?? 0) + 1);
  }
  let easingFamily = 'easeOut';
  let bestCount = -1;
  for (const [k, count] of easingCounts.entries()) {
    if (count > bestCount) {
      easingFamily = k;
      bestCount = count;
    }
  }

  // Stagger cadence (ms)
  let staggerCadenceMs = 90;
  if (beat.staggerMode === 'simultaneous') {
    staggerCadenceMs = 0;
  } else if (typeof beat.staggerStepSec === 'number') {
    staggerCadenceMs = Math.round(clamp(beat.staggerStepSec * 1000, 0, 1200));
  } else if (activeLayers.length >= 2) {
    const starts = activeLayers
      .map((l) => l.inSec ?? l.delaySec ?? 0)
      .sort((a, b) => a - b);
    const diffs: number[] = [];
    for (let i = 1; i < starts.length; i++) {
      const d = starts[i] - starts[i - 1];
      if (d > 0.005) diffs.push(d);
    }
    if (diffs.length > 0) {
      diffs.sort((a, b) => a - b);
      const med = diffs[Math.floor(diffs.length / 2)];
      staggerCadenceMs = Math.round(clamp(med * 1000, 0, 1200));
    }
  }

  // Velocity peak derived from average entrance duration (faster = higher velocity peak)
  const avgEntranceDur =
    activeLayers.length > 0
      ? activeLayers.reduce((acc, l) => acc + (l.entranceDurationSec || 0.55), 0) / activeLayers.length
      : 0.55;
  const velocityPeak = round2(clamp(0.55 / Math.max(0.15, avgEntranceDur), 0.4, 2.5));

  return {
    easingFamily,
    staggerCadenceMs,
    overshootRatio: overshootForEasing(easingFamily),
    velocityPeak,
    spatialAxes: inferSpatialAxes(beat),
  };
}

/**
 * Aggregates `MotionDna` across all beats of a `MotionDoc`.
 */
export function extractMotionDnaFromDoc(doc: MotionDoc): MotionDna {
  if (!doc.beats.length) {
    return {
      easingFamily: 'easeOut',
      staggerCadenceMs: 90,
      overshootRatio: 0.02,
      velocityPeak: 1.0,
      spatialAxes: ['y'],
    };
  }

  const dnas = doc.beats.map((b) => extractMotionDnaFromBeat(b));
  const easingCounts = new Map<string, number>();
  const axes = new Set<string>();
  let staggerSum = 0;
  let overshootSum = 0;
  let velocitySum = 0;

  for (const d of dnas) {
    easingCounts.set(d.easingFamily, (easingCounts.get(d.easingFamily) ?? 0) + 1);
    staggerSum += d.staggerCadenceMs;
    overshootSum += d.overshootRatio;
    velocitySum += d.velocityPeak;
    for (const ax of d.spatialAxes) axes.add(ax);
  }

  let easingFamily = dnas[0].easingFamily;
  let bestCount = -1;
  for (const [k, count] of easingCounts.entries()) {
    if (count > bestCount) {
      easingFamily = k;
      bestCount = count;
    }
  }

  return {
    easingFamily,
    staggerCadenceMs: Math.round(staggerSum / dnas.length),
    overshootRatio: round2(overshootSum / dnas.length),
    velocityPeak: round2(velocitySum / dnas.length),
    spatialAxes: Array.from(axes),
  };
}

/**
 * Transfers `MotionDna` (easing, stagger cadence, entrance timing) onto a beat
 * without mutating copy, media URLs, replaceable slots, or layout coordinates.
 */
export function applyMotionDnaToBeat(beat: BeatNode, dna: MotionDna): BeatNode {
  const next = structuredClone(beat);
  const targetEasing = resolveLayerEasing(dna.easingFamily);
  const staggerSec = clamp(dna.staggerCadenceMs / 1000, 0, 2.0);
  const entranceDurSec = round2(clamp(0.55 / Math.max(0.25, dna.velocityPeak || 1), 0.15, 2.5));

  const staggerMode: BeatStaggerMode = staggerSec <= 0.005 ? 'simultaneous' : 'staggerCascade';
  next.staggerMode = staggerMode;
  if (staggerSec >= 0.05) {
    next.staggerStepSec = round2(staggerSec);
  }

  let contentIdx = 0;
  next.layers = next.layers.map((layer: StageLayer) => {
    if (layer.locked || layer.layerRole === 'background') return layer;

    const maxDelay = Math.max(0, next.durationSec - entranceDurSec - 0.1);
    const delaySec = round2(clamp(contentIdx * staggerSec, 0, Math.min(8, maxDelay)));
    contentIdx += 1;

    return {
      ...layer,
      easing: targetEasing,
      entranceDurationSec: entranceDurSec,
      delaySec,
      inSec: delaySec,
    };
  });

  return next;
}

function buildVariation(
  beat: BeatNode,
  spec: {
    id: OrthogonalBeatVariation['id'];
    label: string;
    description: string;
    dna: MotionDna;
    entrance: LayerEntrance;
    exitAnimation: LayerExit;
    loopMotion: StageLayer['loopMotion'];
    transitionOut: BeatNode['transitionOut'];
    cameraPatch: Partial<BeatNode['camera']>;
  }
): OrthogonalBeatVariation {
  const timed = applyMotionDnaToBeat(beat, spec.dna);
  timed.childEntrance = spec.entrance;
  timed.childExit = spec.exitAnimation;
  timed.transitionOut = spec.transitionOut;
  timed.camera = { ...timed.camera, ...spec.cameraPatch };

  timed.layers = timed.layers.map((layer) => {
    if (layer.locked || layer.layerRole === 'background') return layer;
    return {
      ...layer,
      entrance: spec.entrance,
      exitAnimation: spec.exitAnimation,
      loopMotion: spec.loopMotion,
    };
  });

  return {
    id: spec.id,
    label: spec.label,
    description: spec.description,
    beat: timed,
  };
}

/**
 * Generates 4 non-destructive orthogonal motion takes for a beat, preserving copy, media, and coordinates.
 */
export function generateOrthogonalBeatVariations(beat: BeatNode): OrthogonalBeatVariation[] {
  return [
    buildVariation(beat, {
      id: 'snappy-tactile',
      label: 'Snappy Tactile',
      description: 'Crisp overshoot spring, tight 65ms cascade, punchy scale lock.',
      dna: {
        easingFamily: 'overshootSnap',
        staggerCadenceMs: 65,
        overshootRatio: 0.14,
        velocityPeak: 1.55,
        spatialAxes: ['y', 'scale'],
      },
      entrance: 'popSpring',
      exitAnimation: 'scaleShrinkOut',
      loopMotion: 'none',
      transitionOut: 'whipPanDirectional',
      cameraPatch: { preset: 'heroTiltReveal', move: 'pushIn', moveAmount: 0.22 },
    }),
    buildVariation(beat, {
      id: 'editorial-glide',
      label: 'Editorial Glide',
      description: 'Measured 130ms typographic mask slide with smooth ease-out and gentle drift.',
      dna: {
        easingFamily: 'easeOut',
        staggerCadenceMs: 130,
        overshootRatio: 0.02,
        velocityPeak: 0.82,
        spatialAxes: ['y'],
      },
      entrance: 'editorialMaskSlide',
      exitAnimation: 'fadeOut',
      loopMotion: 'floatIdle',
      transitionOut: 'blurCrossfade',
      cameraPatch: { preset: 'gentleDrift', move: 'panRight', moveAmount: 0.12 },
    }),
    buildVariation(beat, {
      id: 'dramatic-reveal',
      label: 'Dramatic Reveal',
      description: 'Cinematic focus-pull cadence, 210ms stagger, deliberate rack-blur depth.',
      dna: {
        easingFamily: 'easeInOut',
        staggerCadenceMs: 210,
        overshootRatio: 0.02,
        velocityPeak: 0.58,
        spatialAxes: ['z', 'scale'],
      },
      entrance: 'focusPull',
      exitAnimation: 'blurDissolveOut',
      loopMotion: 'pulseBreath',
      transitionOut: 'zPortalFlyThrough',
      cameraPatch: { preset: 'dutchEditorial', move: 'pullOut', moveAmount: 0.25, dof: 0.45, focusDistance: 0.52 },
    }),
    buildVariation(beat, {
      id: 'minimal-still',
      label: 'Minimal Still',
      description: 'Calm, simultaneous presentation with zero loop distraction and clean front framing.',
      dna: {
        easingFamily: 'linear',
        staggerCadenceMs: 0,
        overshootRatio: 0,
        velocityPeak: 2.2,
        spatialAxes: ['y'],
      },
      entrance: 'none',
      exitAnimation: 'fadeOut',
      loopMotion: 'none',
      transitionOut: 'blurCrossfade',
      cameraPatch: { preset: 'frontClean', move: 'static', moveAmount: 0, dof: 0 },
    }),
  ];
}
