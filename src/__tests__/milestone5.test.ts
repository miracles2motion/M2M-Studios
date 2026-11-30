import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  compileMotionEvents,
  computeVoiceoverAutoSyncDoc,
  estimateVoiceoverDurationSec,
} from '../audio/eventsBus';
import {
  computeSmoothedEnvelope10ms,
  resolveCueMixStartSample,
  synthesizeFoleyCue,
} from '../audio/foleySynth';
import {
  generateBpmMusicPrompts,
  renderBpmMusicStem,
  renderMasterMixBuffer,
  resolveProjectHarmony,
  verifyAudioSyncAudit,
} from '../audio/musicAndMixEngine';
import { createBlankProjectRecord, createStarterProjectRecord } from '../data/starterProjects';
import { buildProjectJsonExport } from '../export/projectJson';
import { useStudioStore } from '../store/studioStore';
import { formatEngineVersionTag, M2M_ENGINE_VERSION, M2M_VERSION_TOOLTIP } from '../version';

describe('Milestone 5 — EVENTS-Synced 4-Track Sound, Foley, Voiceover, BPM Music & M2 Engine vX.XX.XX', () => {
  it('formats M2 ENGINE vX.XX.XX version tags cleanly and stamps version telemetry into project.json', () => {
    expect(formatEngineVersionTag('0.5.16')).toBe('v0.05.16');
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

    // Beat 1 uses spatial whipPanDirectional -> transition.whoosh; Beat 2 uses magicMoveMorph -> transition.morphPop!
    const trans0 = events.find((e) => e.id === `evt_trans_${doc.beats[0].id}`);
    const trans1 = events.find((e) => e.id === `evt_trans_${doc.beats[1].id}`);
    expect(trans0?.name).toBe('transition.whoosh');
    expect(trans1?.name).toBe('transition.morphPop');

    // Rising pitch ratchet (0.90 -> 1.30) across sequential card/3D entrances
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
    expect(origBeat2Enter).toBeDefined();
    expect(newBeat2Enter).toBeDefined();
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

  it('aligns 10ms Foley amplitude envelopes (peak / start / end) and passes <1 frame Audio Sync Audit into project.json', () => {
    for (const pack of ['warmTactile', 'cleanGlass', 'editorialAnalog'] as const) {
      const whoosh = synthesizeFoleyCue(pack, 'transition.whoosh', 1.0, 48000, 42);
      expect(whoosh.samples.length).toBeGreaterThan(4000);
      expect(whoosh.peakSample).toBeGreaterThan(whoosh.onsetSample);
      expect(whoosh.tailSample).toBeGreaterThan(whoosh.peakSample);

      const envCheck = computeSmoothedEnvelope10ms(whoosh.samples, 48000);
      expect(envCheck.peakSample).toBe(whoosh.peakSample);

      // Peak alignment lands `peakSample` dead-on `t = 1.25s` (`sample 60000`)!
      const aligned = resolveCueMixStartSample(whoosh, 1.25, 'peak');
      expect(aligned.startSample + aligned.anchorSample).toBe(60000);
    }

    const silentCue = synthesizeFoleyCue('silent', 'card.open', 1.0, 48000);
    expect(silentCue.samples.length).toBe(0);

    const proj = createStarterProjectRecord('kinetic-product-launch');
    const activeAudioDoc = {
      ...proj.doc,
      audio: { ...proj.doc.audio, soundPack: 'warmTactile' as const, musicBed: 'warmPulse' as const },
    };
    const audit = verifyAudioSyncAudit(activeAudioDoc, 24000);
    expect(audit.passed).toBe(true);
    expect(audit.worstOffsetMs).toBeLessThan(audit.frameBudgetMs);
    expect(audit.peakDbfs).toBeLessThanOrEqual(-0.99);
    expect(audit.diagnosticEntry.kind).toBe('audio_sync_audit');

    const exported = buildProjectJsonExport({
      project: proj,
      includeDiagnostics: true,
      uiInteractionLog: [],
      renderDiagnostics: [audit.diagnosticEntry],
    });
    expect(exported.diagnostics?.renderDiagnostics[0]?.kind).toBe('audio_sync_audit');
  });

  it('renders 4-track master mix with BPM beds, -8dB VO sidechain ducking, studio-only metronome, and -1.0 dBFS limiter', () => {
    const proj = createStarterProjectRecord('kinetic-product-launch');

    for (const bed of ['warmPulse', 'minimalPluck', 'editorialDrone', 'lofiChord'] as const) {
      const d = { ...proj.doc, audio: { ...proj.doc.audio, musicBed: bed, musicVolume: 0.6 } };
      const noVoEnv = new Float32Array(12000);
      const fullVoEnv = new Float32Array(12000).fill(1.0);
      const unducked = renderBpmMusicStem(d, 12000, 12000, noVoEnv);
      const ducked = renderBpmMusicStem(d, 12000, 12000, fullVoEnv);

      let sumUnducked = 0;
      let sumDucked = 0;
      for (let i = 4000; i < 8000; i++) {
        sumUnducked += Math.abs(unducked.left[i]);
        sumDucked += Math.abs(ducked.left[i]);
      }
      expect(sumUnducked).toBeGreaterThan(0.1);
      // -8 dB sidechain ducking reduces stem energy to ~40% during active narration!
      expect(sumDucked).toBeLessThan(sumUnducked * 0.45);
    }

    // Master brickwall limiter clamps hot signals cleanly at <= -1.0 dBFS (0.8913 linear)
    const loudDoc = {
      ...proj.doc,
      audio: {
        ...proj.doc.audio,
        soundPack: 'warmTactile' as const,
        musicBed: 'warmPulse' as const,
        sfxVolume: 1.0,
        musicVolume: 1.0,
        metronomeEnabled: true,
      },
    };
    const exportMix = renderMasterMixBuffer(loudDoc, { sampleRate: 16000, includeMetronome: false });
    const studioMix = renderMasterMixBuffer(loudDoc, { sampleRate: 16000, includeMetronome: true });
    expect(exportMix.peakLinear).toBeLessThanOrEqual(0.892);
    expect(studioMix.peakLinear).toBeLessThanOrEqual(0.892);
    expect(exportMix.waveformPeaks.length).toBe(72);

    // Studio metronome clicks appear ONLY when includeMetronome: true
    let diffEnergy = 0;
    for (let i = 0; i < Math.min(800, exportMix.left.length); i++) {
      diffEnergy += Math.abs(studioMix.left[i] - exportMix.left[i]);
    }
    expect(diffEnergy).toBeGreaterThan(0.05);
  });

  it('auto-syncs beat durations to ~2.2 words/sec voiceover pacing (with 2.0s CTA hold) and generates BPM Suno prompts', () => {
    const proj = createStarterProjectRecord('kinetic-product-launch');
    const scriptedDoc = {
      ...proj.doc,
      beats: proj.doc.beats.map((b, idx) => ({
        ...b,
        durationSec: 2.0,
        role: idx === proj.doc.beats.length - 1 ? ('cta' as const) : b.role,
        voiceoverLine:
          idx === 0
            ? 'Eleven crisp spoken words paced naturally at two point two words per second.'
            : idx === proj.doc.beats.length - 1
            ? 'Start building today.'
            : b.voiceoverLine,
      })),
    };

    const estHook = estimateVoiceoverDurationSec(scriptedDoc.beats[0], false);
    expect(estHook).toBeGreaterThan(5.5); // 13 words / 2.2 + 0.4s ≈ 6.31s

    const synced = computeVoiceoverAutoSyncDoc(scriptedDoc);
    expect(synced.audio.voiceoverEnabled).toBe(true);
    expect(synced.beats[0].durationSec).toBeGreaterThanOrEqual(estHook);

    // Final CTA beat leaves >= 2.0s silent breathing hold after narration!
    const lastIdx = synced.beats.length - 1;
    expect(synced.beats[lastIdx].durationSec).toBeGreaterThanOrEqual(3.3);

    // BPM Suno prompts lock to project BPM and contain Intro / Build / Drop / Outro timestamps
    const prompts = generateBpmMusicPrompts(synced);
    expect(prompts.length).toBe(3);
    expect(prompts[0].styleTags).toContain(`${synced.audio.bpm} BPM`);
    expect(prompts[0].structurePrompt).toContain('[Drop @');
    expect(prompts[0].structurePrompt).toContain('[Outro @');
  });

  it('keeps audio silent by default, gives each mood/project a distinct harmonic key when enabled, and exposes Format on Mobile', () => {
    const blank = createBlankProjectRecord();
    const starter = createStarterProjectRecord('kinetic-product-launch');
    expect(blank.doc.audio.soundPack).toBe('silent');
    expect(blank.doc.audio.musicBed).toBe('none');
    expect(starter.doc.audio.soundPack).toBe('silent');
    expect(starter.doc.audio.musicBed).toBe('none');

    // Silent by default -> 0.0 linear audio output until explicitly enabled
    const defaultMix = renderMasterMixBuffer(starter.doc, { sampleRate: 12000 });
    expect(defaultMix.peakLinear).toBe(0);

    // Distinct projects / moods yield genuinely different harmonic scales & waveforms when sound IS turned on!
    const p1 = createStarterProjectRecord('kinetic-product-launch');
    const p2 = createStarterProjectRecord('editorial-manifesto');
    const h1 = resolveProjectHarmony(p1.doc);
    const h2 = resolveProjectHarmony({
      ...p2.doc,
      background: { ...p2.doc.background, stageMood: 'editorialIvory' },
    });
    expect(h1.keyLabel).not.toBe(h2.keyLabel);
    expect(h1.chordRootsHz).not.toEqual(h2.chordRootsHz);

    const stem1 = renderBpmMusicStem(
      { ...p1.doc, audio: { ...p1.doc.audio, musicBed: 'warmPulse', musicVolume: 0.5 } },
      8000,
      8000,
      new Float32Array(8000)
    );
    const stem2 = renderBpmMusicStem(
      {
        ...p2.doc,
        background: { ...p2.doc.background, stageMood: 'editorialIvory' },
        audio: { ...p2.doc.audio, musicBed: 'warmPulse', musicVolume: 0.5 },
      },
      8000,
      8000,
      new Float32Array(8000)
    );
    let stemDiff = 0;
    for (let i = 1000; i < 6000; i++) {
      stemDiff += Math.abs(stem1.left[i] - stem2.left[i]);
    }
    expect(stemDiff).toBeGreaterThan(25);

    // Mobile Bottom Sheet supports the 'format' tab!
    useStudioStore.getState().setMobileTab('format');
    expect(useStudioStore.getState().mobileActiveTab).toBe('format');
  });
});
