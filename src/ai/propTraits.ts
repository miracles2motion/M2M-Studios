import type { MotionDoc } from '../types/motionDoc';

/**
 * Prop-cinema trait scoring (Phase 9): measures whether a film uses the
 * systems the Gamdom-class reference wins with — glossy hero props, true 3D
 * choreography (keyframed rot/depth), rigged 3D characters/objects, rack
 * focus, physics-lite settles, mega-type staging. A trait gate, not a quality
 * certificate; honest about what remains unmatched (photoreal materials,
 * per-object DOF) rather than scoring it anyway.
 */

export interface PropCinemaTraits {
  score: number;
  propBeats: number;
  rig3dBeats: number;
  motion3dBeats: number;
  rackFocusBeats: number;
  settleBeats: number;
  scenes: number;
}

/** Hero props are Phase 9 prop rigs (plus legacy settle assemblies, playable). */
const PROP_RIGS = new Set(['gloss-tile', 'gloss-coin', 'gloss-card', 'phone-hero', 'jelly-stack']);
const LEGACY_SETTLES = new Set(['ClayDominoChain', 'CoinStack3D']);

export function scorePropCinemaTraits(doc: MotionDoc): PropCinemaTraits {
  const beats = doc.beats;
  const total = Math.max(1, beats.length);
  const has3dKeyframes = (layer: (typeof beats)[number]['layers'][number]) =>
    (layer.motionKeyframes ?? []).some((key) => key.channel === 'rot3dX' || key.channel === 'rot3dY' || key.channel === 'zDepth');
  const propBeats = beats.filter((beat) => beat.layers.some((layer) => layer.kind === 'rig_anchor' && PROP_RIGS.has(layer.rig?.rigId ?? ''))).length;
  const rig3dBeats = beats.filter((beat) => beat.layers.some((layer) => layer.kind === 'rig_anchor' && layer.rig?.dimension === '3d' && !PROP_RIGS.has(layer.rig?.rigId ?? ''))).length;
  const motion3dBeats = beats.filter((beat) => beat.layers.some((layer) => (layer.kind === 'model3d' || layer.kind === 'rig_anchor') && has3dKeyframes(layer))).length;
  const rackFocusBeats = beats.filter((beat) => beat.camera?.focusAnchorA && beat.camera?.focusAnchorB).length;
  const settleBeats = beats.filter((beat) => beat.layers.some((layer) =>
    (layer.kind === 'rig_anchor' && layer.rig?.rigId === 'jelly-stack' && (layer.rig?.clipId === 'settle' || layer.rig?.clipId === 'wobble'))
    || LEGACY_SETTLES.has(layer.assembly3d ?? ''))).length;

  const score = Math.round(Math.min(100,
    (propBeats / total) * 34
    + (rig3dBeats / total) * 22
    + (motion3dBeats / total) * 20
    + (rackFocusBeats / total) * 12
    + (settleBeats / total) * 12,
  ));
  return { score, propBeats, rig3dBeats, motion3dBeats, rackFocusBeats, settleBeats, scenes: beats.length };
}
