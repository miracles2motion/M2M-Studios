import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  compileMotionEvents,
  computeVoiceoverAutoSyncDoc,
  estimateVoiceoverDurationSec,
} from '../audio/eventsBus';
import {
  computeSmoothedEnvelope10ms,
  extractRealCueFromSprite,
  resolveCueMixStartSample,
  SND_KIT_SPRITEMAPS,
} from '../audio/foleySynth';
import {
  generateBpmMusicPrompts,
  renderBpmMusicStem,
  renderMasterMixBuffer,
  verifyAudioSyncAudit,
} from '../audio/musicAndMixEngine';
import {
  fetchCachedAudioBytes,
  formatAudioByteSize,
  resolveCuratedCc0MusicLoop,
  resolveSndSpriteUrls,
  searchOpenverseCc0Audio,
  type DecodedStereoClip,
} from '../audio/openverseAudioClient';
import { createBlankProjectRecord, createStarterProjectRecord } from '../data/starterProjects';
import { buildProjectJsonExport } from '../export/projectJson';
import { useStudioStore } from '../store/studioStore';
import { formatEngineVersionTag, M2M_ENGINE_VERSION, M2M_VERSION_TOOLTIP } from '../version';

/**
 * Builds a mock decoded 62-second stereo audio buffer representing a decoded `SND.dev` audioSprite
 * with real impulsive transient peaks placed inside every `[start, end]` slice window so we can test
 * slice extraction + `10ms` peak envelope alignment in Node/jsdom without synthetic oscillators.
 */
function buildMockDecodedSndSprite(sampleRate = 24000): DecodedStereoClip {
  const totalSec = 62;
  const n = totalSec * sampleRate;
  const left = new Float32Array(n);
  const right = new Float32Array(n);

  for (const [, [s0, s1]] of Object.entries(SND_KIT_SPRITEMAPS['01'])) {
    const startIdx = Math.floor(s0 * sampleRate);
    const endIdx = Math.min(n, Math.ceil(s1 * sampleRate));
    const span = Math.max(8, endIdx - startIdx);
    const peakCenter = startIdx + Math.floor(span * 0.35);
    for (let i = startIdx; i < endIdx; i++) {
      const dist = Math.abs(i - peakCenter) / Math.max(1, span * 0.25);
      const val = Math.max(0, 1 - dist) * 0.65;
      left[i] = val;
      right[i] = val * 0.95;
    }
  }

  return {
    left,
    right,
    sampleRate,
    byteLength: 101376,
  };
}

describe('Milestone 5.2 — Real SND.dev Studio Sprites, Openverse CC0 Free Audio Search & EVENTS Sync', () => {
  it('formats M2 ENGINE vX.XX.XX version tags cleanly and stamps version telemetry into project.json', () => {
    expect(formatEngineVersionTag('0.5.17')).toBe('v0.05.17');
    expect(formatEngineVersionTag('0.12.7')).toBe('v0.12.07');
    expect(formatEngineVersionTag('1.0.0')).toBe('v1.00.00');
    expect(M2M_ENGINE_VERSION).toMatch(/^v\d+\.\d{2}\.\d{2}$/);
    expect(M2M_VERSION_TOOLTIP).toContain(M2M_ENGINE_VERSION);

    const proj = createStarterProjectRecord('kinetic-product-launch');
    const exported = buildProjectJsonExport({
      project: proj,
      includeDiagnostics: true,
      uiInteractionLog: [],
      renderDiagnostics: [],
    });
    expect(exported.appMilestone).toContain(M2M_ENGINE_VERSION);
  });

  it('compiles deterministic window.EVENTS with strict motion-to-sound rules, rising pitch ratchet, and 0.0ms beat re-time sync', () => {
    const proj = createStarterProjectRecord('kinetic-product-launch');
    const doc = {
      ...proj.doc,
      beats: proj.doc.beats.map((b, idx) => ({
        ...b,
        transitionOut: idx === 0 ? ('whipPanDirectional' as const) : ('magicMoveMorph' as const),
      })),
    };

    const events = compileMotionEvents(doc);
    expect(events.length).toBeGreaterThan(4);
    if (typeof window !== 'undefined') {
      expect(window.EVENTS).toEqual(events);
    }

    const trans0 = events.find((e) => e.id === `evt_trans_${doc.beats[0].id}`);
    const trans1 = events.find((e) => e.id === `evt_trans_${doc.beats[1].id}`);
    expect(trans0?.name).toBe('transition.whoosh');
    expect(trans1?.name).toBe('transition.morphPop');

    const cardOpens = events.filter((e) => e.name === 'card.open');
    if (cardOpens.length >= 2) {
      expect(cardOpens[cardOpens.length - 1].pitch).toBeGreaterThan(cardOpens[0].pitch);
      expect(cardOpens[0].pitch).toBeGreaterThanOrEqual(0.9);
      expect(cardOpens[cardOpens.length - 1].pitch).toBeLessThanOrEqual(1.3);
    }

    // Re-timing Beat 1 by +1.50s shifts Beat 2's events by EXACTLY +1.5000s (0.0ms drift!)
    const retimedDoc = {
      ...doc,
      beats: doc.beats.map((b, idx) =>
        idx === 0 ? { ...b, durationSec: b.durationSec + 1.5 } : b
      ),
    };
    const retimedEvents = compileMotionEvents(retimedDoc);
    const origBeat2Enter = events.find((e) => e.beatIndex === 1);
    const newBeat2Enter = retimedEvents.find((e) => e.beatIndex === 1);
    expect(newBeat2Enter!.t - origBeat2Enter!.t).toBeCloseTo(1.5, 4);

    // Posterized stop-motion quantizes events onto 1/posterizeFps frame grid
    const posterDoc = {
      ...doc,
      format: { ...doc.format, fps: 24 as const, posterizeFps: 12 as const },
    };
    const posterEvents = compileMotionEvents(posterDoc);
    for (const ev of posterEvents) {
      const gridRemainder = Math.abs(ev.t * 12 - Math.round(ev.t * 12));
      expect(gridRemainder).toBeLessThan(0.01);
    }
  });

  it('slices real SND studio sprites (zero synthetic oscillators), aligns 10ms peaks, and passes <1 frame Sync Audit', () => {
    const sprite = buildMockDecodedSndSprite(24000);

    // Without a decoded real sprite, extractRealCueFromSprite outputs pure silence (NEVER synthetic sine tones!)
    const unhydrated = extractRealCueFromSprite({
      pack: 'warmTactile',
      eventKind: 'transition.whoosh',
      targetSampleRate: 24000,
      spriteClip: null,
    });
    expect(unhydrated.samples.length).toBe(0);

    // With a decoded SND sprite, slices exact cue and aligns its 10ms amplitude peak onto t = 1.25s!
    const sliced = extractRealCueFromSprite({
      pack: 'warmTactile',
      eventKind: 'transition.whoosh',
      pitch: 1.0,
      targetSampleRate: 24000,
      variantIndex: 0,
      spriteClip: sprite,
    });
    expect(sliced.samples.length).toBeGreaterThan(200);
    const envCheck = computeSmoothedEnvelope10ms(sliced.samples, 24000);
    expect(envCheck.peakSample).toBe(sliced.peakSample);

    const aligned = resolveCueMixStartSample(sliced, 1.25, 'peak');
    expect(aligned.startSample + aligned.anchorSample).toBe(30000);

    const proj = createStarterProjectRecord('kinetic-product-launch');
    const activeDoc = {
      ...proj.doc,
      audio: { ...proj.doc.audio, soundPack: 'warmTactile' as const, musicBed: 'warmPulse' as const },
    };
    const audit = verifyAudioSyncAudit(activeDoc, 24000, sprite);
    expect(audit.passed).toBe(true);
    expect(audit.worstOffsetMs).toBeLessThan(audit.frameBudgetMs);
    expect(audit.peakDbfs).toBeLessThanOrEqual(-0.99);
    expect(audit.diagnosticEntry.kind).toBe('audio_sync_audit');
  });

  it('loops real decoded CC0 music beds with -8dB VO sidechain ducking and clamps hot mixes at <= -1.0 dBFS', () => {
    const proj = createStarterProjectRecord('kinetic-product-launch');
    const realLoopLen = 6000;
    const realLoopLeft = new Float32Array(realLoopLen);
    const realLoopRight = new Float32Array(realLoopLen);
    for (let i = 0; i < realLoopLen; i++) {
      realLoopLeft[i] = 0.72;
      realLoopRight[i] = 0.72;
    }

    const d = {
      ...proj.doc,
      audio: { ...proj.doc.audio, musicBed: 'lofiChord' as const, musicVolume: 0.8 },
    };
    const noVoEnv = new Float32Array(12000);
    const fullVoEnv = new Float32Array(12000).fill(1.0);

    const unducked = renderBpmMusicStem(d, 12000, 12000, noVoEnv, realLoopLeft, realLoopRight, 12000);
    const ducked = renderBpmMusicStem(d, 12000, 12000, fullVoEnv, realLoopLeft, realLoopRight, 12000);

    let sumUnducked = 0;
    let sumDucked = 0;
    for (let i = 4000; i < 8000; i++) {
      sumUnducked += Math.abs(unducked.left[i]);
      sumDucked += Math.abs(ducked.left[i]);
    }
    expect(sumUnducked).toBeGreaterThan(100);
    expect(sumDucked).toBeLessThan(sumUnducked * 0.45);

    // Master brickwall limiter clamps combined real stems at <= -1.0 dBFS (0.8913 linear)
    const loudDoc = {
      ...proj.doc,
      audio: {
        ...proj.doc.audio,
        soundPack: 'warmTactile' as const,
        musicBed: 'lofiChord' as const,
        sfxVolume: 1.0,
        musicVolume: 1.0,
        metronomeEnabled: true,
      },
    };
    const sprite = buildMockDecodedSndSprite(12000);
    const mix = renderMasterMixBuffer(loudDoc, {
      sampleRate: 12000,
      includeMetronome: true,
      spriteClip: sprite,
      customMusicLeft: realLoopLeft,
      customMusicRight: realLoopRight,
      customMusicSampleRate: 12000,
    });
    expect(mix.peakLinear).toBeLessThanOrEqual(0.892);
    expect(mix.waveformPeaks.length).toBe(72);
  });

  it('searches Openverse CC0 audio with exact KB labels, caches bytes in IndexedDB (0 re-downloads), and enables studio sound by default', async () => {
    const blank = createBlankProjectRecord();
    expect(blank.doc.audio.soundPack).toBe('warmTactile');
    expect(blank.doc.audio.musicBed).toBe('warmPulse');
    expect(resolveSndSpriteUrls('silent')).toBeNull();
    expect(resolveSndSpriteUrls('warmTactile')?.sizeKbLabel).toBe('99 KB');
    expect(resolveCuratedCc0MusicLoop('lofiChord', 'obsidianInk')?.license).toBe('CC0 1.0');
    expect(formatAudioByteSize(69196)).toBe('68 KB');

    // Mock Openverse CC0 response & verify filtering + exact KB formatting
    let fetchCalls = 0;
    const hits = await searchOpenverseCc0Audio({
      category: 'whoosh',
      query: 'deep whoosh',
      fetchImpl: (async () => {
        fetchCalls++;
        return new Response(
          JSON.stringify({
            results: [
              {
                id: 'cc0-1',
                title: 'Deep Whoosh #1.wav',
                creator: 'Kinoton',
                url: 'https://cdn.freesound.org/previews/351/351256_2247456-hq.mp3',
                foreign_landing_url: 'https://freesound.org/s/351256/',
                license: 'cc0',
                duration: 1200,
                filesize: 69196,
                mature: false,
                tags: [{ name: 'whoosh' }],
              },
            ],
          }),
          { status: 200 }
        );
      }) as unknown as typeof fetch,
    });

    expect(fetchCalls).toBe(1);
    expect(hits.length).toBe(1);
    expect(hits[0].title).toBe('Deep Whoosh #1');
    expect(hits[0].sizeLabel).toBe('68 KB');
    expect(hits[0].license).toBe('CC0 1.0');

    // Verify IndexedDB sample cache prevents duplicate network fetches (0 bytes on second call!)
    const origFetch = globalThis.fetch;
    let binaryFetchCount = 0;
    globalThis.fetch = (async () => {
      binaryFetchCount++;
      return new Response(new Uint8Array(256).buffer, { status: 200 });
    }) as unknown as typeof fetch;

    try {
      const b1 = await fetchCachedAudioBytes('https://example.org/test-cc0-clip.mp3');
      const b2 = await fetchCachedAudioBytes('https://example.org/test-cc0-clip.mp3');
      expect(b1?.byteLength).toBe(256);
      expect(b2?.byteLength).toBe(256);
      expect(binaryFetchCount).toBe(1); // 2nd call served 100% from IndexedDB -> 0 network bytes!
    } finally {
      globalThis.fetch = origFetch;
    }

    // Voiceover ~2.2 words/sec auto-sync + Suno prompts + Mobile Format tab
    const scriptedDoc = {
      ...blank.doc,
      beats: blank.doc.beats.map((b, idx) => ({
        ...b,
        durationSec: 2.0,
        role: idx === blank.doc.beats.length - 1 ? ('cta' as const) : b.role,
        voiceoverLine: 'Eleven crisp spoken words paced naturally at two point two words per second.',
      })),
    };
    expect(estimateVoiceoverDurationSec(scriptedDoc.beats[0], false)).toBeGreaterThan(5.5);
    const synced = computeVoiceoverAutoSyncDoc(scriptedDoc);
    expect(synced.audio.voiceoverEnabled).toBe(true);
    expect(generateBpmMusicPrompts(synced).length).toBe(3);

    useStudioStore.getState().setMobileTab('format');
    expect(useStudioStore.getState().mobileActiveTab).toBe('format');
  });
});
