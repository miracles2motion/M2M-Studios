/**
 * Ink-Story-Shorts §4 — additive MotionDoc schema (zero migrations).
 *
 * Invariant 1 of the upgrade: every new field is `.optional()` (or defaulted),
 * so a project authored before this release parses and renders byte-identically,
 * while a project that DOES use the new keys keeps them instead of having them
 * silently stripped by Zod's default unknown-key behaviour.
 */
import { describe, expect, it } from 'vitest';
import {
  actorLocomotionSchema,
  canonicalBoneNameSchema,
  inkShortPaletteSchema,
  motionDocSchema,
  mouthTrackCueSchema,
  rigFaceSchema,
} from '../types/motionDoc';

const baseDoc = () => ({
  title: 'Ink schema gate',
  beats: [
    {
      id: 'beat-1',
      durationSec: 2.4,
      layers: [{ id: 'anchor', kind: 'rig_anchor', x: 50, y: 55 }],
    },
  ],
});

describe('additive schema — existing documents are untouched', () => {
  it('parses a pre-existing doc with none of the new keys present', () => {
    const doc = motionDocSchema.parse(baseDoc());
    const plain = JSON.parse(JSON.stringify(doc)) as {
      inkShortProfile?: unknown;
      beats: { camera?: Record<string, unknown>; layers: Record<string, unknown>[] }[];
    };
    expect(plain.inkShortProfile).toBeUndefined();
    const layer = plain.beats[0].layers[0];
    expect(layer.cutoutRig).toBeUndefined();
    expect(layer.faceRig).toBeUndefined();
    expect(plain.beats[0].camera?.movePreset).toBeUndefined();
  });

  it('leaves the legacy beat camera shape unchanged when movePreset is absent', () => {
    const doc = motionDocSchema.parse(baseDoc());
    expect(doc.beats[0].camera.preset).toBe('gentleDrift');
    expect(doc.beats[0].camera.splineStops).toBeUndefined();
  });
});

describe('layer.cutoutRig', () => {
  const withRig = () =>
    motionDocSchema.parse({
      ...baseDoc(),
      beats: [
        {
          ...baseDoc().beats[0],
          layers: [
            {
              id: 'b1-actor',
              kind: 'rig_anchor',
              x: 50,
              y: 55,
              cutoutRig: {
                manifestUrl: '/assets/character/manifest.json',
                facing: [1, 0, 0],
                views: { front: { torso: '/assets/character/front/torso.svg' } },
              },
            },
          ],
        },
      ],
    });

  it('survives the parse (unknown keys would otherwise be stripped) and fills defaults', () => {
    const rig = withRig().beats[0].layers[0].cutoutRig;
    expect(rig).toBeDefined();
    expect(rig!.manifestUrl).toBe('/assets/character/manifest.json');
    expect(rig!.height).toBe(1.75);
    expect(rig!.overheadSwapDeg).toBe(52);
    expect(rig!.tiltStartDeg).toBe(28);
    expect(rig!.shadowColorHex).toBe('#263A7A');
    expect(rig!.rimTintHex).toBe('#F5D0B5');
    expect(rig!.svgRasterSizePx).toBe(512);
    expect(rig!.proceduralFallback).toBe(true);
    expect(rig!.facing).toEqual([1, 0, 0]);
  });

  it('accepts a partial views record (any subset of the three view names)', () => {
    const views = withRig().beats[0].layers[0].cutoutRig!.views;
    expect(views).toBeDefined();
    expect(Object.keys(views!)).toEqual(['front']);
    expect(views!.front!.torso).toBe('/assets/character/front/torso.svg');
  });

  it('rejects out-of-range values instead of silently clamping author intent', () => {
    expect(() =>
      motionDocSchema.parse({
        ...baseDoc(),
        beats: [
          {
            ...baseDoc().beats[0],
            layers: [{ id: 'l', kind: 'rig_anchor', cutoutRig: { overheadSwapDeg: 10 } }],
          },
        ],
      }),
    ).toThrow();
    expect(() =>
      motionDocSchema.parse({
        ...baseDoc(),
        beats: [
          {
            ...baseDoc().beats[0],
            layers: [{ id: 'l', kind: 'rig_anchor', cutoutRig: { views: { sideways: {} } } }],
          },
        ],
      }),
    ).toThrow();
  });
});

describe('rigFace word-timed lip-sync fields', () => {
  const withFace = (faceRig: Record<string, unknown>) =>
    motionDocSchema.parse({
      ...baseDoc(),
      rigDefinitions: [
        {
          id: 'ink-actor',
          name: 'Ink Actor',
          joints: [{ id: 'root' }],
          parts: [{ id: 'torsoPart', jointId: 'root' }],
          faceRig,
        },
      ],
    });

  it('parses visemeMode + wordTimings + mouthCues + blinkSeed', () => {
    const face = withFace({
      visemeMode: 'wordTimed',
      blinkSeed: 42,
      wordTimings: [
        { word: 'Fresh', start: 0.1, end: 0.45 },
        { word: 'bread', start: 0.48, end: 0.85 },
      ],
      mouthCues: [{ start: 0.1, end: 0.45, shape: 'wide' }],
    }).rigDefinitions[0].faceRig!;
    expect(face.visemeMode).toBe('wordTimed');
    expect(face.blinkSeed).toBe(42);
    expect(face.wordTimings).toHaveLength(2);
    expect(face.mouthCues![0].shape).toBe('wide');
    // Legacy fields keep their defaults when the new ones are absent.
    expect(face.blinkIntervalSec).toBe(2.6);
    expect(face.audioLipSync).toBe(true);
  });

  it('rejects unknown viseme shapes, viseme modes and oversized timing lists', () => {
    expect(() => withFace({ visemeMode: 'phoneme' })).toThrow();
    expect(() => withFace({ mouthCues: [{ start: 0, end: 1, shape: 'gasp' }] })).toThrow();
    expect(() =>
      withFace({ wordTimings: Array.from({ length: 2001 }, (_, i) => ({ word: 'w', start: i, end: i + 0.1 })) }),
    ).toThrow();
  });
});

describe('beat.camera.movePreset', () => {
  it('accepts all 11 authored names', () => {
    const names = [
      'ORBIT', 'WHIP', 'PUSH_INTO', 'LOW_HERO_SYMMETRIC', 'POINT_PULLBACK_WHIP',
      'SMEAR_WHIP_REVEAL', 'TOPDOWN_SPIN_ROLL', 'TOPDOWN_GRAPHIC',
      'CORRIDOR_PUSH_INTO', 'CRANE_OVER_FOLLOW', 'FACE_PUSH_TO_EXTREME',
    ];
    for (const movePreset of names) {
      const doc = motionDocSchema.parse({
        ...baseDoc(),
        beats: [{ ...baseDoc().beats[0], camera: { movePreset } }],
      });
      expect(doc.beats[0].camera.movePreset).toBe(movePreset);
    }
  });

  it('rejects an unknown preset name at parse time', () => {
    expect(() =>
      motionDocSchema.parse({ ...baseDoc(), beats: [{ ...baseDoc().beats[0], camera: { movePreset: 'ZOOM' } }] }),
    ).toThrow();
  });
});

describe('top-level inkShortProfile', () => {
  it('is absent on legacy docs and filled with defaults when authored', () => {
    expect(motionDocSchema.parse(baseDoc()).inkShortProfile).toBeUndefined();

    const profile = motionDocSchema.parse({ ...baseDoc(), inkShortProfile: { palette: 'BLUE_MOON' } })
      .inkShortProfile!;
    expect(profile.palette).toBe('BLUE_MOON');
    expect(profile.outlineInkHex).toBe('#0B0B0B');
    expect(profile.outlineThickness).toBe(0.006);
    expect(profile.preserveFlatColor).toBe(true);
    expect(profile.targetLufs).toBe(-16);
    // captionStyle is optional by spec: absent means "the caption builder uses
    // its own defaults"; authored (even as {}) fills every inner default.
    expect(profile.captionStyle).toBeUndefined();

    const withCaptions = motionDocSchema.parse({
      ...baseDoc(),
      inkShortProfile: { palette: 'GOLDEN_SUN', captionStyle: {} },
    }).inkShortProfile!;
    expect(withCaptions.captionStyle!.fontFamily).toBe('Poppins');
    expect(withCaptions.captionStyle!.fontWeight).toBe(700);
    expect(withCaptions.captionStyle!.fontSizePx).toBe(80);
    expect(withCaptions.captionStyle!.fillHex).toBe('#DCA906');
    expect(withCaptions.captionStyle!.strokeHex).toBe('#0B0B0B');
    expect(withCaptions.captionStyle!.strokePx).toBe(6);
    expect(withCaptions.captionStyle!.yPct).toBeCloseTo(0.8, 6);
    expect(withCaptions.captionStyle!.maxWordsPerChunk).toBe(4);
  });

  it('rejects unknown palettes and out-of-bounds mastering targets', () => {
    expect(() => motionDocSchema.parse({ ...baseDoc(), inkShortProfile: { palette: 'SUNSET' } })).toThrow();
    expect(() => motionDocSchema.parse({ ...baseDoc(), inkShortProfile: { targetLufs: -40 } })).toThrow();
  });
});

describe('Layer 2 (v0.14.19) additive schema extensions', () => {
  it('palette gains DARK_RIFT; profile gains Fresnel defaults', () => {
    expect(inkShortPaletteSchema.options).toEqual(['GOLDEN_SUN', 'BLUE_MOON', 'DARK_RIFT', 'CUSTOM']);
    const doc = motionDocSchema.parse({ ...baseDoc(), inkShortProfile: { palette: 'DARK_RIFT' } });
    expect(doc.inkShortProfile).toMatchObject({
      palette: 'DARK_RIFT',
      rimStrength: 0.35,
      rimPower: 3.8,
      edgeLow: 0.68,
      edgeHigh: 0.84,
      darkScale: 0.68,
      toonSteps: 3,
    });
    expect(doc.inkShortProfile!.atmosphere).toBeUndefined();
  });

  it('atmosphere blocks default counters, speeds and seeds; disabled by default', () => {
    const doc = motionDocSchema.parse({
      ...baseDoc(),
      inkShortProfile: {
        atmosphere: { rain: {}, motes: {}, lightShafts: {}, portalDisc: {}, puddles: {} },
      },
    });
    const fx = doc.inkShortProfile!.atmosphere!;
    expect(fx.rain).toMatchObject({ enabled: false, count: 420, speed: 16, slantX: -0.14, seed: 101 });
    expect(fx.motes).toMatchObject({ enabled: false, count: 140, driftSpeed: 0.65, seed: 202 });
    expect(fx.lightShafts).toMatchObject({ enabled: false, count: 5, opacity: 0.18, seed: 303 });
    expect(fx.portalDisc).toMatchObject({ enabled: false, pos: [-24, 5.5, 0], radius: 6.2, shards: 12, seed: 404 });
    expect(fx.puddles).toMatchObject({ enabled: false, count: 10, seed: 505 });
  });

  it('rigFace gains style/paint/toggles; mouth cues gain expression/gaze', () => {
    const face = rigFaceSchema.parse({
      style: 'animeSharp',
      eyeColor: '#22D3EE',
      blush: true,
      defaultExpression: 'focused',
      mouthCues: [{ start: 0.5, end: 1, shape: 'open', expression: 'glow', blink: true, lookX: 0.4, lookY: -0.2 }],
    });
    expect(face).toMatchObject({ style: 'animeSharp', eyeColor: '#22D3EE', blush: true, defaultExpression: 'focused' });
    expect(face.mouthCues![0]).toMatchObject({ expression: 'glow', blink: true, lookX: 0.4, lookY: -0.2 });
    // legacy cues (shape only) still parse, new fields stay absent
    expect(mouthTrackCueSchema.parse({ start: 0, end: 1, shape: 'rest' }).expression).toBeUndefined();
  });

  it('canonical bone roster is the 34-name contract; locomotion defaults are safe', () => {
    expect(canonicalBoneNameSchema.options).toHaveLength(34);
    expect(canonicalBoneNameSchema.options).toContain('hat');
    expect(canonicalBoneNameSchema.options).toContain('coatTailBack');
    expect(canonicalBoneNameSchema.options).toContain('coatTailL');
    const loc = actorLocomotionSchema.parse({});
    expect(loc).toMatchObject({
      startPos: [0, 0, 0],
      endPos: [0, 0, 0],
      speedMps: 0.7,
      facing: [1, 0, 0],
      strideLengthRatio: 0.58,
      pelvisBobAmp: 0.034,
      headLagRad: -0.55,
      coatBillowGain: 1,
      idleBreathHz: 0.25,
    });
    expect(loc.walkUntilSec).toBeUndefined();
  });
});
