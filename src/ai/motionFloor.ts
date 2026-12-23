import { layerStartSec } from '../stage/layerTiming';
import { layerEasingSchema, type CreativeBrief, type MotionDoc, type StageLayer } from '../types/motionDoc';
import { getSkillById } from '../marketplace/tasteSkillsRegistry';
import type { TasteSkillSpec } from '../marketplace/tasteSkillTypes';
import { fallbackTransition, sharedMorphAnchors } from './transitionContract';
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
  Boolean(layer.motionKeyframes?.length || layer.motionModifiers?.length || layer.vectorModifiers?.some((modifier) => modifier.enabled !== false) || layer.pathMotion || layer.pathMorph || Boolean(layer.spinSpeed) || layer.vectorTrimAnimated || layer.vectorDashOffsetTo !== undefined && layer.vectorDashOffsetTo !== layer.vectorDashOffset || layer.motionTarget && (layer.motionTarget.dxPct || layer.motionTarget.dyPct || layer.motionTarget.dScale || layer.motionTarget.dRotDeg) || layer.states?.length || layer.textRangeAnimator || Boolean(layer.loopMotion && layer.loopMotion !== 'none') || layer.audioReactive || layer.particleBurst);

/** A HeroCanvas diagram part (groupId `hero:<beatId>:<canvasId>`) — never auto-animates. */
function isHeroCanvasPart(layer: StageLayer): boolean {
  return /^hero:/.test(layer.groupId ?? '');
}

function mainArtLayer(beat: MotionDoc['beats'][number]): StageLayer | null {
  const candidates = beat.layers.filter((layer) => ['vector', 'shape', 'model3d', 'widget', 'metric'].includes(layer.kind) && !layer.locked && layer.layerRole !== 'background' && (layer.widthPct ?? 0) < 88);
  const model = candidates.find((layer) => layer.kind === 'model3d' && !hasMotion(layer));
  if (model) return model;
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

const STILL_CAMERA_TASTE_SKILLS = new Set([
  'editorial-still',
  'swiss-brutalist-grid',
  'kinetic-typography-manifesto',
]);

function hasDeliberateStaggers(beat: MotionDoc['beats'][number]): boolean {
  const explicit = beat.layers.filter((layer) => !layer.locked && layer.layerRole !== 'background' && layer.kind !== 'adjustment' && !(layer.kind === 'text' && layer.text !== undefined && !layer.text.trim()) && (layer.inSec !== undefined || layer.delaySec > 0));
  const starts = explicit.map(layerStartSec);
  return starts.length >= 2 && new Set(starts).size >= 2;
}

function easingFor(doc: Pick<MotionDoc, 'motionSignature'>, skill: TasteSkillSpec | undefined, fallback: StageLayer['easing'] = 'easeOut'): StageLayer['easing'] {
  const value = [doc.motionSignature?.easing, skill?.motionSignature.easing].find((entry) => entry && entry !== 'auto' && layerEasingSchema.options.includes(entry as StageLayer['easing']));
  return value ? value as StageLayer['easing'] : fallback;
}

function addKeys(layer: StageLayer, channel: NonNullable<StageLayer['motionKeyframes']>[number]['channel'], values: number[], duration: number, easing: StageLayer['easing']): void {
  if (layer.motionKeyframes.some((key) => key.channel === channel)) return;
  const end = Math.max(0.4, duration * 0.85);
  const start = Math.min(0.18, end * 0.3);
  const keyEasing = easing === 'auto' ? 'easeInOut' : easing;
  layer.motionKeyframes = [...layer.motionKeyframes, ...values.map((value, i) => ({ id: `floor-${layer.id}-${channel}-${i + 1}`.slice(0, 120), channel, timeSec: Number((start + (end - start) * i / Math.max(1, values.length - 1)).toFixed(3)), value, easing: keyEasing as never }))];
}

/** Enrich only still heroes; never replace authored motion/easing or a Skill's deliberate silence. */
function enrichHero(layer: StageLayer, beat: MotionDoc['beats'][number], doc: MotionDoc, skill: TasteSkillSpec | undefined): string | undefined {
  if (layer.locked || layer.layerRole === 'background') return undefined;
  // 3C: HeroCanvas diagram parts are one composition — no independent
  // `0.97→1.025` scale pulse and no `floatIdle` bob on individual sub-elements.
  if (isHeroCanvasPart(layer)) return undefined;
  const easing = layer.easing !== 'auto' ? layer.easing : easingFor(doc, skill, layer.kind === 'model3d' ? 'expoInOut' : 'easeOut');
  if (skill?.rules?.loopMotion !== 'none' && (layer.loopMotion === 'none' || !layer.loopMotion) && /card|icon|hero|badge/i.test(`${layer.name ?? ''} ${layer.id}`) && (layer.kind === 'vector' || layer.kind === 'shape' || layer.kind === 'widget')) { layer.loopMotion = 'floatIdle'; layer.loopSpeed = 0.45; }
  if (layer.loopMotion && layer.loopMotion !== 'none' && (layer.loopSpeed === undefined || layer.loopSpeed === 1 && /card|icon|hero|badge/i.test(`${layer.name ?? ''} ${layer.id}`))) layer.loopSpeed = 0.45;
  const duration = beat.voiceoverDurationSec && beat.voiceoverDurationSec > 0.2 ? beat.voiceoverDurationSec : beat.durationSec;
  const keys = new Set(layer.motionKeyframes.map((key) => key.channel));
  if (layer.kind === 'model3d') {
    if (layer.assembly3d === 'VoxelSwarm3D' && !keys.has('formationProgress')) addKeys(layer, 'formationProgress', [0, 1], duration, easing);
    if (!layer.spinSpeed && !keys.has('rot3dY') && !keys.has('rot3dZ')) {
      if (skill?.rules?.loopMotion !== 'none') layer.spinSpeed = layer.assembly3d === 'VoxelSwarm3D' ? 0.12 : 0.18;
      addKeys(layer, 'rot3dY', [layer.rot3dY, Math.min(180, layer.rot3dY + 90), layer.rot3dY], duration, easing);
    }
    if (layer.motionKeyframes.length || layer.spinSpeed) return 'continuous 3D rotation/formation';
  } else if (layer.kind === 'vector' && (layer.vectorPrimitive === 'path' || layer.vectorPathData) && !keys.has('vectorTrimEnd') && !layer.vectorTrimAnimated) {
    addKeys(layer, 'vectorTrimEnd', [0, 1], duration, easing); layer.vectorTrimAnimated = true; return 'vector trim';
  } else if (layer.kind === 'vector' && (!hasMotion(layer) || layer.loopMotion === 'floatIdle' && !layer.motionKeyframes.length)) {
    addKeys(layer, 'scale', [0.97, 1.025, 1], duration, easing);
    return 'subtle vector motion';
  } else if (layer.kind === 'metric') {
    if (doc.audio.voiceoverEnabled || doc.audio.musicEnabled) layer.audioReactive ??= { amount: 0.12, band: 'transient', targetChannel: 'scale' };
    if (!keys.has('scale') && !layer.motionModifiers.length) addKeys(layer, 'scale', [0.92, 1.04, 1], duration, easing);
    return 'metric motion/audio';
  } else if (layer.kind === 'widget' && (!hasMotion(layer) || layer.loopMotion === 'floatIdle' && !layer.motionKeyframes.length)) {
    if (skill?.rules?.loopMotion !== 'none') layer.loopMotion = 'floatIdle';
    addKeys(layer, 'y', [layer.y, Math.max(8, layer.y - 1.5), layer.y], duration, easing);
    return 'UI idle';
  } else if (layer.kind === 'shape' && (!hasMotion(layer) || layer.loopMotion === 'floatIdle' && !layer.motionKeyframes.length)) {
    addKeys(layer, 'scale', [0.96, 1.02, 1], duration, easing);
    return 'subtle shape motion';
  } else if (layer.kind === 'text' && !hasMotion(layer)) {
    addKeys(layer, 'y', [layer.y, Math.max(8, layer.y - 0.8), layer.y], duration, easing);
    return 'subtle typography motion';
  }
  return undefined;
}

function staggerEntrances(beat: MotionDoc['beats'][number], doc: MotionDoc, skill: TasteSkillSpec | undefined): void {
  if (hasDeliberateStaggers(beat) || beat.staggerMode === 'manual' || beat.staggerMode === 'sequentialHold' || beat.staggerMode === 'simultaneous') return;
  const foreground = beat.layers.filter((layer) => layer.layerRole !== 'background' && layer.kind !== 'adjustment' && !layer.locked && layer.entrance !== 'none' && layer.delayBeats === undefined && !(layer.kind === 'text' && layer.text !== undefined && !layer.text.trim()));
  const groups = new Map<string, StageLayer[]>();
  for (const layer of foreground) { const key = layer.groupId ?? layer.id; const group = groups.get(key) ?? []; group.push(layer); groups.set(key, group); }
  if (groups.size < 2) return;
  const vo = beat.voiceoverDurationSec && beat.voiceoverDurationSec > 0.2 ? beat.voiceoverDurationSec : beat.durationSec * 0.82;
  const window = Math.max(0.4, Math.min(beat.durationSec * 0.65, vo * 0.55));
  const cadence = doc.motionSignature?.staggerSec ?? skill?.motionSignature.staggerSec;
  const beatCadence = beat.staggerStepSec;
  const explicitBeatCadence = beatCadence !== undefined && (!skill || beatCadence !== skill.beatDefaults?.staggerStepSec);
  const explicitDocumentCadence = doc.motionSignature?.staggerSec !== undefined && (!skill || doc.motionSignature.staggerSec !== skill.motionSignature.staggerSec);
  const skillBeatCadence = skill?.beatDefaults?.staggerStepSec !== skill?.motionSignature.staggerSec ? skill?.beatDefaults?.staggerStepSec : undefined;
  if (cadence === 0 && !explicitBeatCadence) return;
  const spread = window / (groups.size - 1);
  const preferred = explicitBeatCadence ? beatCadence : explicitDocumentCadence ? doc.motionSignature?.staggerSec : skillBeatCadence;
  const step = preferred !== undefined ? Math.min(preferred, spread) : spread;
  const anchor = (group: StageLayer[]) => { const y = Math.min(...group.map((layer) => layer.y)); return { y, x: Math.min(...group.filter((layer) => layer.y === y).map((layer) => layer.x)), index: Math.min(...group.map((layer) => beat.layers.indexOf(layer))) }; };
  [...groups.values()].sort((a, b) => { const sa = anchor(a), sb = anchor(b); const dy = sa.y - sb.y; return Math.abs(dy) > 6 ? dy : sa.x - sb.x || sa.index - sb.index; }).forEach((group, index) => {
    const start = Number((index * step).toFixed(3));
    for (const layer of group) { if (layer.entrance === 'none' || layer.inSec !== undefined || layer.delaySec !== 0) continue; layer.inSec = start; }
  });
}

export function applyMotionFloor(doc: MotionDoc, brief: CreativeBrief | undefined): MotionFloorResult {
  const result: MotionFloorResult = { doc, momentsApplied: [], entrancesVaried: 0, transitionsVaried: 0, cameraMovesDealt: 0 };
  const skill = doc.tasteSkillId ? getSkillById(doc.tasteSkillId) : undefined;
  if (!brief && !skill && !doc.motionSignature) return result;
  const next = structuredClone(doc);
  const preserveSignature = Boolean(next.tasteSkillId || next.motionSignature);
  const seed = brief?.seed ?? hashSeed(doc.title);
  const filmHasDeliberateStaggers = next.beats.some(hasDeliberateStaggers);
  const cameraExempt = Boolean(
    next.camera3dPath ||
    next.beats.some((beat) => beat.transitionOut === 'worldCameraContinuous') ||
    (next.tasteSkillId && STILL_CAMERA_TASTE_SKILLS.has(next.tasteSkillId))
  );
  const filmEntrances = next.beats.flatMap((beat) => beat.layers.map((layer) => layer.entrance ?? 'none'));
  const filmEntranceCounts = new Map<string, number>();
  for (const entrance of filmEntrances) filmEntranceCounts.set(entrance, (filmEntranceCounts.get(entrance) ?? 0) + 1);
  const filmTopTwoEntranceShare =
    [...filmEntranceCounts.values()].sort((a, b) => b - a).slice(0, 2).reduce((sum, count) => sum + count, 0) /
    Math.max(1, filmEntrances.length);

  next.beats.forEach((beat, index) => {
    const art = mainArtLayer(beat);
    const preserveAuthoredStagger = preserveSignature && hasDeliberateStaggers(beat);
    const authoredMotion = beat.layers.some(hasMotion);
    const canEnrich = !preserveAuthoredStagger || !authoredMotion;
    if (art && canEnrich && (!hasMotion(art) || art.loopMotion === 'floatIdle' && !art.motionKeyframes.length)) {
      const enriched = enrichHero(art, beat, next, skill);
      if (enriched) result.momentsApplied.push(`${beat.displayName || beat.role}: ${enriched}`);
      else if (brief && !preserveSignature && !isHeroCanvasPart(art) && !beat.layers.some(hasMotion)) result.momentsApplied.push(`${beat.displayName || beat.role}: ${applyMoment(art, brief, beat.role, index, beat.durationSec)}`);
    }
    if (canEnrich && !art && !authoredMotion && beat.layers.some((layer) => layer.kind === 'text' && layer.text?.trim() && !layer.locked && layer.layerRole !== 'background')) {
      const type = beat.layers.filter((layer) => layer.kind === 'text' && layer.text?.trim() && !layer.locked && layer.layerRole !== 'background').sort((a, b) => (b.fontSizeMu ?? 0) - (a.fontSizeMu ?? 0))[0];
      const enriched = enrichHero(type, beat, next, skill);
      if (enriched) result.momentsApplied.push(`${beat.displayName || beat.role}: ${enriched}`);
    }
    for (const layer of beat.layers) {
      if (layer.locked) continue;
      if (layer.easing === 'auto') layer.easing = easingFor(next, skill, layer.kind === 'model3d' ? 'expoInOut' : layer.kind === 'text' ? 'easeOut' : 'springGentle');
      if (layer.layerRole === 'background') continue;
      if (layer.motionKeyframes?.length) layer.motionKeyframes = layer.motionKeyframes.map((key) => String(key.easing) === 'auto' ? { ...key, easing: (layer.easing !== 'auto' ? layer.easing : easingFor(next, skill, layer.easing)) as typeof key.easing } : key);
      if (canEnrich && layer.kind === 'model3d' && layer !== art && !hasMotion(layer)) { const enriched = enrichHero(layer, beat, next, skill); if (enriched) result.momentsApplied.push(`${beat.displayName || beat.role}: ${enriched}`); }
      if (canEnrich && layer !== art && !isHeroCanvasPart(layer) && (layer.kind === 'vector' || layer.kind === 'widget' || layer.kind === 'shape') && /hero|card|icon|badge/i.test(`${layer.name ?? ''} ${layer.id}`) && !hasMotion(layer) && !(layer.parentLayerId || layer.layoutParentId)) { const enriched = enrichHero(layer, beat, next, skill); if (enriched) result.momentsApplied.push(`${beat.displayName || beat.role}: ${enriched}`); }
    }
    if (preserveSignature) staggerEntrances(beat, next, skill);
    if (beat.transitionOut === 'magicMoveMorph' && index < next.beats.length - 1 && next.beats[index + 1].layers.length && !sharedMorphAnchors(beat.layers, next.beats[index + 1].layers).length) beat.transitionOut = fallbackTransition(skill);
    if (beat.transitionDurationSec === undefined) beat.transitionDurationSec = 0.45;
    if (beat.transitionOverlapSec === undefined) beat.transitionOverlapSec = skill?.beatDefaults?.transitionOverlapSec as number ?? 0.12;
    if (!beat.transitionEasing || beat.transitionEasing === 'auto') beat.transitionEasing = skill?.beatDefaults?.transitionEasing as StageLayer['easing'] ?? 'expoInOut';
    // Entrance variety: preserve single Motion Signature / Taste Skill films and deliberate inSec staggers.
    if (!preserveSignature && !hasDeliberateStaggers(beat) && brief) {
      const entrances = new Set(beat.layers.map((layer) => layer.entrance));
      const beatEntranceCounts = new Map<string, number>();
      for (const layer of beat.layers) beatEntranceCounts.set(layer.entrance, (beatEntranceCounts.get(layer.entrance) ?? 0) + 1);
      const beatDominantEntranceShare =
        Math.max(0, ...beatEntranceCounts.values()) / Math.max(1, beat.layers.length);
      const filmStamped = next.beats.length >= 6 && filmTopTwoEntranceShare > 0.85 && beatDominantEntranceShare >= 0.55;
      if (beat.layers.length > 1 && (entrances.size === 1 || filmStamped)) {
        const rng = seededRng(hashSeed(`${seed}:entrance:${index}`));
        const pick = (options: string[]) => options[Math.floor(rng() * options.length)];
        const titlePick = pick(TITLE_ENTRANCES);
        const artPick = pick(ART_ENTRANCES);
        const textPick = pick(TEXT_ENTRANCES);
        const titleLayer = beat.layers.filter((layer) => layer.kind === 'text' && layer.text?.trim()).sort((a, b) => (b.fontSizeMu ?? 0) - (a.fontSizeMu ?? 0))[0];
        const anyDelay = beat.layers.some((layer) => layerStartSec(layer) > 0);
        const eligible = beat.layers.filter((layer) => !layer.locked && layer.layerRole !== 'background' && layer.kind !== 'adjustment' && !(layer.kind === 'text' && layer.text !== undefined && !layer.text.trim()));
        [...eligible].sort((a, b) => Math.abs(a.y - b.y) > 6 ? a.y - b.y : a.x - b.x || (a.z ?? 0) - (b.z ?? 0)).forEach((layer, order) => {
          layer.entrance = (layer === titleLayer ? titlePick : layer.kind === 'text' ? textPick : artPick) as StageLayer['entrance'];
          if (!anyDelay) {
            const window = Math.max(0.4, Math.min(beat.durationSec * 0.65, (beat.voiceoverDurationSec ?? beat.durationSec * 0.82) * 0.55));
            const startSec = Number((order * window / Math.max(1, eligible.length - 1)).toFixed(3));
            if (layer.inSec === undefined && layer.delayBeats === undefined && layer.delaySec === 0) layer.inSec = startSec;
          }
          if (layer.kind !== 'text' && layer.easing === 'auto') layer.easing = 'springGentle' as StageLayer['easing'];
        });
        result.entrancesVaried++;
      }
    }
  });

  // Transition variety: uniform defaults across a multi-beat film get a dealt rotation,
  // unless a Taste Skill / Motion Signature / deliberate stagger / worldCameraContinuous is active.
  if (
    brief && !preserveSignature &&
    !filmHasDeliberateStaggers &&
    next.beats.length > 2 &&
    new Set(next.beats.map((beat) => beat.transitionOut)).size === 1 &&
    next.beats[0].transitionOut !== 'worldCameraContinuous'
  ) {
    const rng = seededRng(hashSeed(`${seed}:transitions`));
    let previous: string = next.beats[0].transitionOut;
    next.beats.slice(0, -1).forEach((beat) => {
      let pick = TRANSITION_ROTATION[Math.floor(rng() * TRANSITION_ROTATION.length)];
      if (pick === previous) pick = TRANSITION_ROTATION[(TRANSITION_ROTATION.indexOf(pick) + 1) % TRANSITION_ROTATION.length];
      beat.transitionOut = pick as never;
      previous = pick;
      result.transitionsVaried++;
    });
  }
  // Camera monotony floor: exempt films using camera3dPath, worldCameraContinuous,
  // or editorial-still / swiss-brutalist-grid / kinetic-typography-manifesto Taste Skills.
  if (brief && !cameraExempt && next.beats.length >= 5) {
    const outputMoves = next.beats.map((beat) => beat.camera.move);
    const VARIETY: Record<string, string[]> = {
      hook: ['pullOut', 'panRight', 'orbitLeft'],
      premise: ['panRight', 'orbitLeft', 'tiltUp'],
      mechanism: ['orbitLeft', 'tiltUp', 'panLeft', 'pullOut'],
      rule: ['tiltUp', 'panRight', 'orbitRight'],
      consequence: ['pullOut', 'orbitRight', 'panLeft'],
      cta: ['pullOut', 'panRight', 'orbitLeft'],
    };
    next.beats.forEach((beat, index) => {
      if (index < 2) return;
      const move = outputMoves[index];
      if (move === 'static' || move !== outputMoves[index - 1] || move !== outputMoves[index - 2]) return;
      const candidates = VARIETY[beat.role] ?? VARIETY.mechanism;
      const replacement = candidates.find((candidate) => candidate !== move && candidate !== outputMoves[index - 1]) ?? 'pullOut';
      beat.camera = {
        ...beat.camera,
        move: replacement as never,
        moveAmount: Math.min(0.6, Math.max(0.35, beat.camera.moveAmount || 0.45)),
      };
      outputMoves[index] = replacement as never;
      result.cameraMovesDealt++;
    });
    // Whole-film dominance cap: breaking a run is not enough if the same
    // move still occupies most of the film (the repaired Long Tail sequence
    // was still 11/16 pushIn). In a long film, no non-static move should
    // account for more than half the beats unless it is the only move the
    // author supplied at a short length. Replace spaced later occurrences.
    if (next.beats.length >= 8) {
      const counts = new Map<string, number>();
      for (const move of outputMoves) counts.set(move, (counts.get(move) ?? 0) + 1);
      const [dominantMove, dominantCount] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? ['static', 0];
      const maxDominant = Math.ceil(next.beats.length / 2);
      if (dominantMove !== 'static' && dominantCount > maxDominant) {
        let replacementsNeeded = dominantCount - maxDominant;
        let dominantSeen = 0;
        next.beats.forEach((beat, index) => {
          if (replacementsNeeded <= 0 || index < 2 || outputMoves[index] !== dominantMove) return;
          dominantSeen++;
          if (dominantSeen < 3 || dominantSeen % 2 === 0) return;
          const candidates = VARIETY[beat.role] ?? VARIETY.mechanism;
          const replacement = candidates.find(
            (candidate) =>
              candidate !== dominantMove && candidate !== outputMoves[index - 1] && candidate !== outputMoves[index + 1]
          );
          if (!replacement) return;
          beat.camera = {
            ...beat.camera,
            move: replacement as never,
            moveAmount: Math.min(0.6, Math.max(0.35, beat.camera.moveAmount || 0.45)),
          };
          outputMoves[index] = replacement as never;
          replacementsNeeded--;
          result.cameraMovesDealt++;
        });
      }
    }
  }
  // Camera floor: a multi-beat film where every camera is static reads as slides,
  // unless camera-jitter is exempt (camera3dPath, worldCameraContinuous, editorial-still/swiss/manifesto).
  if (brief && !cameraExempt && next.beats.length > 1 && next.beats.every((beat) => beat.camera.move === 'static')) {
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
