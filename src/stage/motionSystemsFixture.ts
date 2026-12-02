import { motionDocSchema, type MotionDoc } from '../types/motionDoc';

/**
 * Phase 5 Motion Systems Lab — a dedicated six-beat fixture exercising every explicit
 * motion system against the Titanium Lamp regression scenarios, with original artwork:
 * 1) keyframed toggle slide with equal endpoint clearances, 2) editable spring
 * compress/rebound, 3) light path with timed trim reveal + path follower,
 * 4) parent/child component motion without ungrouping, 5) path morph + animated
 * repeater, 6) seeded modifiers under constraints. Deterministic at any seek point.
 */
export function createMotionSystemsLabFixture(): MotionDoc {
  const text = (id: string, value: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
    id, kind: 'text', name: value, text: value, x, y, z: 20, widthPct: 70,
    fontSizeMu: 4.6, fontWeight: 700, colorTone: 'primary', align: 'center', entrance: 'none', ...extra,
  });
  const caption = (id: string, value: string, y: number) => text(id, value, 50, y, { fontSizeMu: 2.4, fontWeight: 500, colorTone: 'secondary', widthPct: 76 });

  const beats = [
    {
      id: 'p5-toggle', role: 'hook', durationSec: 4, displayName: 'Toggle Slide',
      voiceoverLine: 'A toggle slides between two resting places with equal clearance at both ends.',
      layers: [
        text('p5-t1', 'Toggle Slide — Equal Clearances', 50, 16),
        { id: 'p5-track', kind: 'vector', name: 'Toggle Track', vectorPrimitive: 'roundedRectangle', x: 50, y: 48, z: 2, widthPct: 44, heightScale: 0.42, entrance: 'none', vectorFill: { kind: 'solid', color: '#24406B' }, vectorStroke: { kind: 'none', color: 'none' }, vectorStrokeWidth: 0 },
        { id: 'p5-knob', kind: 'vector', name: 'Toggle Knob', vectorPrimitive: 'circle', x: 38, y: 48, z: 4, widthPct: 13, entrance: 'none', vectorFill: { kind: 'solid', color: '#FFB454' }, vectorStroke: { kind: 'none', color: 'none' }, vectorStrokeWidth: 0,
          motionKeyframes: [
            { id: 'p5-knob-a', timeSec: 0.4, channel: 'x', value: 38, easing: 'easeInOut' },
            { id: 'p5-knob-b', timeSec: 1.6, channel: 'x', value: 62, easing: 'hold' },
            { id: 'p5-knob-c', timeSec: 2.8, channel: 'x', value: 62, easing: 'easeInOut' },
            { id: 'p5-knob-d', timeSec: 3.8, channel: 'x', value: 38, easing: 'easeInOut' },
          ] },
        caption('p5-c1', 'KEYFRAMED X · HOLD THEN EASE · 38 → 62 → 38', 74),
      ],
    },
    {
      id: 'p5-spring', role: 'premise', durationSec: 4, displayName: 'Spring Rebound',
      voiceoverLine: 'A spring compresses, overshoots, and settles — every pose is an editable key.',
      layers: [
        text('p5-t2', 'Spring Compress & Rebound', 50, 16),
        { id: 'p5-bar', kind: 'vector', name: 'Spring Bar', vectorPrimitive: 'roundedRectangle', x: 50, y: 50, z: 3, widthPct: 46, heightScale: 0.5, entrance: 'none', vectorFill: { kind: 'solid', color: '#2EC4B6' }, vectorStroke: { kind: 'none', color: 'none' }, vectorStrokeWidth: 0,
          motionKeyframes: [
            { id: 'p5-bar-a', timeSec: 0.3, channel: 'scale', value: 1, easing: 'easeIn' },
            { id: 'p5-bar-b', timeSec: 1.2, channel: 'scale', value: 0.62, easing: 'springBouncy' },
            { id: 'p5-bar-c', timeSec: 2.2, channel: 'scale', value: 1.06, easing: 'overshootSnap' },
            { id: 'p5-bar-d', timeSec: 3.2, channel: 'scale', value: 1, easing: 'easeOut' },
          ] },
        caption('p5-c2', 'SCALE KEYS · SPRING BOUNCY + OVERSHOOT SNAP', 74),
      ],
    },
    {
      id: 'p5-lightpath', role: 'mechanism', durationSec: 5, displayName: 'Light Path',
      voiceoverLine: 'A light path draws itself on cue while a follower rides the same curve.',
      layers: [
        text('p5-t3', 'Light Path — Timed Reveal & Follower', 50, 14),
        { id: 'p5-path', kind: 'vector', name: 'Light Path', vectorPrimitive: 'path', vectorPathData: 'M 12 78 C 30 30, 55 88, 88 34', vectorViewBox: '0 0 100 100', x: 50, y: 46, z: 2, widthPct: 58, entrance: 'none', vectorFill: { kind: 'none', color: 'none' }, vectorStroke: { kind: 'solid', color: '#FFD166' }, vectorStrokeWidth: 2.4, vectorTrimStart: 0, vectorTrimEnd: 0,
          motionKeyframes: [
            { id: 'p5-path-a', timeSec: 0.5, channel: 'vectorTrimEnd', value: 0, easing: 'hold' },
            { id: 'p5-path-b', timeSec: 3.5, channel: 'vectorTrimEnd', value: 1, easing: 'easeInOut' },
          ] },
        { id: 'p5-dot', kind: 'vector', name: 'Path Follower', vectorPrimitive: 'circle', x: 20, y: 70, z: 5, widthPct: 8, entrance: 'none', vectorFill: { kind: 'solid', color: '#FF5B5B' }, vectorStroke: { kind: 'none', color: 'none' }, vectorStrokeWidth: 0,
          pathMotion: { pathLayerId: 'p5-path', startSec: 0.5, durationSec: 3, startProgress: 0, endProgress: 1, orientToPath: true, easing: 'easeInOut' } },
        caption('p5-c3', 'TRIM REVEAL 0→1 · FOLLOWER ORIENTS TO PATH', 86),
      ],
    },
    {
      id: 'p5-rig', role: 'mechanism', durationSec: 4.4, displayName: 'Parent Rig',
      voiceoverLine: 'A parent card carries its badge and label as one component — no ungrouping.',
      layers: [
        text('p5-t4', 'Parent Rig — Moves as One Component', 50, 14),
        { id: 'p5-card', kind: 'vector', name: 'Parent Card', groupId: 'p5-rig-group', vectorPrimitive: 'roundedRectangle', x: 34, y: 50, z: 2, widthPct: 38, heightScale: 1.1, entrance: 'none', vectorFill: { kind: 'solid', color: '#3A2E5C' }, vectorStroke: { kind: 'none', color: 'none' }, vectorStrokeWidth: 0,
          motionKeyframes: [
            { id: 'p5-card-a', timeSec: 0.4, channel: 'x', value: 34, easing: 'easeInOut' },
            { id: 'p5-card-b', timeSec: 2, channel: 'x', value: 62, easing: 'easeInOut' },
            { id: 'p5-card-c', timeSec: 3.4, channel: 'x', value: 62, easing: 'hold' },
          ] },
        { id: 'p5-badge', kind: 'vector', name: 'Child Badge', groupId: 'p5-rig-group', vectorPrimitive: 'star', vectorPoints: 5, x: 24, y: 38, z: 4, widthPct: 10, entrance: 'none', vectorFill: { kind: 'solid', color: '#FFB454' }, vectorStroke: { kind: 'none', color: 'none' }, vectorStrokeWidth: 0, parentLayerId: 'p5-card', parentFollow: { rotation: true, scale: true } },
        text('p5-label', 'RIGGED', 34, 56, { fontSizeMu: 2.6, widthPct: 26, z: 4, groupId: 'p5-rig-group', parentLayerId: 'p5-card', parentFollow: { rotation: true, scale: true } }),
        caption('p5-c4', 'CHILDREN FOLLOW POSITION · ROTATION · SCALE', 80),
      ],
    },
    {
      id: 'p5-morph', role: 'consequence', durationSec: 4.6, displayName: 'Morph & Repeater',
      voiceoverLine: 'One path becomes another while its repeater field breathes in and out.',
      layers: [
        text('p5-t5', 'Path Morph & Animated Repeater', 50, 14),
        { id: 'p5-morpher', kind: 'vector', name: 'Morphing Mark', vectorPrimitive: 'path', vectorPathData: 'M 50 14 L 86 50 L 50 86 L 14 50 Z', vectorViewBox: '0 0 100 100', x: 50, y: 50, z: 3, widthPct: 34, entrance: 'none', vectorFill: { kind: 'solid', color: '#7C5CFF' }, vectorStroke: { kind: 'none', color: 'none' }, vectorStrokeWidth: 0,
          pathMorph: { targetPathData: 'M 50 8 L 62 38 L 94 38 L 68 58 L 78 90 L 50 70 L 22 90 L 32 58 L 6 38 L 38 38 Z', progress: 0, samplePoints: 48 },
          motionKeyframes: [
            { id: 'p5-mo-a', timeSec: 0.5, channel: 'morphProgress', value: 0, easing: 'easeInOut' },
            { id: 'p5-mo-b', timeSec: 2.2, channel: 'morphProgress', value: 1, easing: 'easeInOut' },
            { id: 'p5-mo-c', timeSec: 3.8, channel: 'morphProgress', value: 0, easing: 'easeInOut' },
          ] },
        { id: 'p5-ring', kind: 'vector', name: 'Repeater Ring', vectorPrimitive: 'circle', x: 50, y: 50, z: 1, widthPct: 12, entrance: 'none', vectorFill: { kind: 'solid', color: '#23B5D3' }, vectorStroke: { kind: 'none', color: 'none' }, vectorStrokeWidth: 0, vectorRepeaterCopies: 3, vectorRepeaterRotation: 30, vectorRepeaterScale: 0.92, vectorRepeaterOpacityEnd: 0.3,
          motionKeyframes: [
            { id: 'p5-rp-a', timeSec: 0.4, channel: 'vectorRepeaterCopies', value: 3, easing: 'easeInOut' },
            { id: 'p5-rp-b', timeSec: 2.4, channel: 'vectorRepeaterCopies', value: 10, easing: 'easeInOut' },
            { id: 'p5-rp-c', timeSec: 4, channel: 'vectorRepeaterCopies', value: 3, easing: 'easeInOut' },
          ] },
        caption('p5-c5', 'MORPH PROGRESS KEYS · COPIES 3 → 10 → 3', 82),
      ],
    },
    {
      id: 'p5-modifiers', role: 'cta', durationSec: 4.4, displayName: 'Modifiers & Constraints',
      voiceoverLine: 'Seeded modifiers keep motion alive while constraints keep it inside the lines.',
      layers: [
        text('p5-t6', 'Seeded Modifiers, Hard Constraints', 50, 14),
        { id: 'p5-orb', kind: 'vector', name: 'Constrained Orb', vectorPrimitive: 'circle', x: 50, y: 48, z: 3, widthPct: 15, entrance: 'none', vectorFill: { kind: 'solid', color: '#06D6A0' }, vectorStroke: { kind: 'none', color: 'none' }, vectorStrokeWidth: 0,
          motionModifiers: [{ id: 'p5-orb-mod', kind: 'oscillate', channel: 'x', amplitude: 26, frequencyHz: 0.22, phaseDeg: 0, seed: 11 }],
          motionConstraints: { minX: 30, maxX: 70, minY: 34, maxY: 62 } },
        { id: 'p5-pulse', kind: 'vector', name: 'Pulsing Ring', vectorPrimitive: 'ring', x: 50, y: 48, z: 1, widthPct: 22, entrance: 'none', vectorFill: { kind: 'solid', color: '#118AB2' }, vectorStroke: { kind: 'none', color: 'none' }, vectorStrokeWidth: 0,
          motionModifiers: [{ id: 'p5-pulse-mod', kind: 'pulse', channel: 'scale', amplitude: 0.18, frequencyHz: 0.4, phaseDeg: 0, seed: 3 }] },
        caption('p5-c6', 'OSCILLATE SEED 11 · X CLAMPED 30–70', 80),
      ],
    },
  ];

  return motionDocSchema.parse({
    id: 'phase5-motion-systems-lab',
    title: 'Motion Systems Lab',
    templateId: 'phase5-motion-systems-lab',
    renderMode: '2.5dSpatial',
    format: { aspectRatio: '16:9', resolutionTier: '1080p', fps: 30, posterizeFps: 0, seamlessLoop: false },
    audio: { soundPack: 'cleanGlass', sfxEnabled: true, musicBed: 'analogGroove', musicEnabled: true, musicVolume: 0.3, bpm: 120, voiceoverEnabled: false },
    brandKit: { name: 'Motion Systems Lab', accent: '#FFB454', secondary: '#23B5D3' },
    background: { family: 'grid', preset: 'perspectiveHorizonGrid', stageMood: 'obsidianInk', lightingRig: 'softboxCyclorama', floorReflection: false, textZoneClearMask: true, counterLightTone: 'brand' },
    typography: { archetype: 'geometricModern', entranceMode: 'wordBlurRise', enableText3DHero: false },
    beats,
  });
}
