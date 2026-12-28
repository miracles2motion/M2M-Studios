// v0.15.0 PR0 · Part B gate B4 — mobile audio hardening + true-color look.
//
// - voiceCrossBeatOverflow: a fixed-timing beat's voice clip finishes past
//   the cut (clamped 40 ms before the next onset) instead of hard-chopping.
// - >50 ms frame-hitch resync planning never re-triggers already-played
//   material (the master mix is one decoded buffer; resync re-anchors the
//   playhead inside it).
// - toneMappingLook 'punchy' applies cleanly in resolveToneMapping and the
//   2D grade resolver; indirect-only SSAO attenuation mirror verified.
import { describe, expect, it } from 'vitest';
import { renderMasterMixBuffer } from '../audio/musicAndMixEngine';
import { planHitchResync } from '../audio/audioHitchResync';
import { resolveToneMapping } from '../stage/three/toneMapping3d';
import { resolvePostFx } from '../stage/postFx2d';
import { indirectOnlyOcclusion, ssaoPlan } from '../stage/three/ssao3d';
import { motionDocSchema, type MotionDoc } from '../types/motionDoc';

const SR = 8000;

function voiceDoc(overflow: boolean): MotionDoc {
  return motionDocSchema.parse({
    title: 'Voice Overflow Probe',
    format: { fps: 30, aspectRatio: '16:9' },
    audio: {
      voiceoverEnabled: true,
      voiceAutoSyncEnabled: false, // fixed timing -> clips clamp at beat ends unless overflow
      voiceCrossBeatOverflow: overflow,
      musicEnabled: false,
      musicBed: 'none',
      sfxEnabled: false,
      transitionSfxEnabled: false,
      autoLayerSfxEnabled: false,
      elementSfxEnabled: false,
    },
    beats: [
      {
        id: 'beat-1',
        role: 'hook',
        durationSec: 2,
        headline: 'One',
        voiceoverLine: 'First line runs long past the cut',
        layers: [],
      },
      {
        id: 'beat-2',
        role: 'premise',
        durationSec: 2,
        headline: 'Two',
        layers: [],
      },
    ],
  });
}

const toneClip = (sec: number, amp = 0.5) => new Float32Array(Math.round(sec * SR)).fill(amp);

describe('v0.15.0 Gate B4 — voice cross-beat overflow', () => {
  it('overflow ON lets the voice finish past the cut; OFF hard-chops at the boundary', () => {
    const clip = toneClip(3.5);
    const on = renderMasterMixBuffer(voiceDoc(true), {
      sampleRate: SR,
      decodedVoiceovers: { 'beat-1': clip },
    });
    const off = renderMasterMixBuffer(voiceDoc(false), {
      sampleRate: SR,
      decodedVoiceovers: { 'beat-1': clip },
    });
    const probeSec = 2.15; // 150 ms past the 2 s cut, before any next-beat onset
    const idx = Math.round(probeSec * SR);
    expect(Math.abs(on.left[idx])).toBeGreaterThan(0.05);
    expect(Math.abs(off.left[idx])).toBeLessThan(1e-6);
    // And inside beat 1 both renders carry the line.
    const inside = Math.round(1.5 * SR);
    expect(Math.abs(on.left[inside])).toBeGreaterThan(0.05);
    expect(Math.abs(off.left[inside])).toBeGreaterThan(0.05);
  });
});

describe('v0.15.0 Gate B4 — hitch resync planner', () => {
  it('resyncs only on >50 ms gaps with real drift while playing', () => {
    expect(planHitchResync({ frameGapMs: 60, transportTimeSec: 10, expectedDocTimeSec: 10.2, isPlaying: true }).resync).toBe(true);
    expect(planHitchResync({ frameGapMs: 12, transportTimeSec: 10, expectedDocTimeSec: 10.2, isPlaying: true }).resync).toBe(false);
    expect(planHitchResync({ frameGapMs: 120, transportTimeSec: 10, expectedDocTimeSec: 10.01, isPlaying: true }).resync).toBe(false);
    expect(planHitchResync({ frameGapMs: 120, transportTimeSec: 10, expectedDocTimeSec: 12, isPlaying: false }).resync).toBe(false);
  });
});

describe('v0.15.0 Gate B4 — punchy look + indirect-only AO', () => {
  it('punchy applies in resolveToneMapping (AgX-calibrated) and leaves base untouched', () => {
    const base = resolveToneMapping({ toneMapping: 'agx', exposure: 1 });
    expect(base.look).toBe('base');
    expect(base.exposure).toBe(1);
    expect(base.saturationMul).toBe(1);
    const punchy = resolveToneMapping({ toneMapping: 'agx', exposure: 1, toneMappingLook: 'punchy' });
    expect(punchy.look).toBe('punchy');
    expect(punchy.exposure).toBeCloseTo(1.07, 6);
    expect(punchy.saturationMul).toBe(1.18);
    expect(punchy.contrastMul).toBe(1.06);
    const punchyAces = resolveToneMapping({ toneMapping: 'aces', exposure: 1, toneMappingLook: 'punchy' });
    expect(punchyAces.exposure).toBeCloseTo(1.03, 6);
    expect(resolvePostFx({ contrast: 1 }, { toneMappingLook: 'punchy' }).contrast).toBeCloseTo(1.06, 6);
    expect(resolvePostFx({ contrast: 1 }).contrast).toBe(1);
  });

  it('indirect-only occlusion attenuates key-facing faces, preserves crevices', () => {
    expect(indirectOnlyOcclusion(0.8, 1, 0.45)).toBeCloseTo(0.44, 6);
    expect(indirectOnlyOcclusion(0.8, 0, 0.45)).toBeCloseTo(0.8, 6);
    expect(indirectOnlyOcclusion(0.8, 0.5, 0.45)).toBeCloseTo(0.62, 6);
    expect(ssaoPlan(0.5)?.keyAttenuation).toBe(0.45);
    expect(ssaoPlan(0)).toBeNull();
  });
});
