import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
// @ts-expect-error — plain ESM module shared with serverless proxy
import { shapeScriptForNaturalBreathing } from '../../api/ai/edgeNeuralTts.js';
import {
  compileMotionEvents,
  computeEffectivePlaybackDurationSec,
  computeVoiceoverAutoSyncDoc,
  estimateVoiceoverDurationSec,
  restoreVisualTimingOnVoiceOff,
} from '../audio/eventsBus';
import {
  decodeAudioDataUrlToPcm,
  encodeMonoWavDataUrl,
} from '../audio/liveStudioAudioPlayer';
import { renderMasterMixBuffer } from '../audio/musicAndMixEngine';
import { computeBeatVoiceCadence } from '../audio/voiceCatalog';
import { CURATED_FILM_TEMPLATES, STARTER_TEMPLATES, createStarterProjectRecord } from '../data/starterProjects';
import {
  exportStudioDeliverable,
  prepareExportMasterAudio,
} from '../export/videoExportEngine';
import { AudioStudioSection } from '../inspector/AudioStudioSection';
import { useStudioStore } from '../store/studioStore';

function createSpokenWavDataUrl(durationSec: number, amplitude = 0.55, freqHz = 220): string {
  const sampleRate = 48000;
  const totalSamples = Math.max(1, Math.round(durationSec * sampleRate));
  const samples = new Float32Array(totalSamples);
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const syllableEnv = 0.55 + 0.45 * Math.sin(2 * Math.PI * 4.5 * t);
    samples[i] = Math.sin(2 * Math.PI * freqHz * t) * amplitude * syllableEnv;
  }
  return encodeMonoWavDataUrl(samples, sampleRate);
}

describe('Voiceover Cutoff Prevention, Human Breathing Cadence, Hidden Template Sound Controls & Export VO', () => {
  it('1. prevents beat cutoffs across all 6 starter templates when Voice is ON and restores exact visual timing when Voice is OFF', () => {
    expect(STARTER_TEMPLATES.length).toBeGreaterThanOrEqual(6);

    for (const tpl of CURATED_FILM_TEMPLATES) {
      const record = createStarterProjectRecord(tpl.id);
      const visualDoc = record.doc;
      const originalDurations = visualDoc.beats.map((b) => b.durationSec);
      const originalTotalSec = originalDurations.reduce((a, b) => a + b, 0);

      // Turn Voice ON with smart auto-sync + natural breathing cadence
      const syncedDoc = computeVoiceoverAutoSyncDoc({
        ...visualDoc,
        audio: {
          ...visualDoc.audio,
          voiceoverEnabled: true,
          voiceAutoSyncEnabled: true,
          voiceBreathPause: 1.0,
        },
      });

      expect(syncedDoc.audio.voiceoverEnabled).toBe(true);
      const syncedTotalSec = syncedDoc.beats.reduce((a, b) => a + b.durationSec, 0);
      expect(syncedTotalSec).toBeGreaterThanOrEqual(originalTotalSec);

      // Every single beat must be at least as long as its required spoken + lead-in + breathing cadence
      syncedDoc.beats.forEach((beat, idx) => {
        const isLast = idx === syncedDoc.beats.length - 1;
        const requiredSec = estimateVoiceoverDurationSec(beat, {
          isFinalBeat: isLast,
          isFinalCta: isLast && beat.role === 'cta',
          voiceRate: syncedDoc.audio.voiceRate ?? 1.0,
          beatIndex: idx,
          totalBeats: syncedDoc.beats.length,
          breathPause: syncedDoc.audio.voiceBreathPause ?? 1.0,
        });
        expect(beat.durationSec + 0.01).toBeGreaterThanOrEqual(requiredSec);
        expect(beat.visualDurationSec).toBeCloseTo(originalDurations[idx], 2);
      });

      // Turning Voice OFF must restore the exact original tight visual durations (0.00s drift)
      const restoredDoc = restoreVisualTimingOnVoiceOff(syncedDoc);
      restoredDoc.beats.forEach((beat, idx) => {
        expect(beat.durationSec).toBeCloseTo(originalDurations[idx], 2);
        expect(beat.visualDurationSec).toBeUndefined();
      });
    }

    // Auto-Match OFF is a strict authored-time mode: neither playback nor the mix may extend a beat.
    // Any overlong decoded line is clipped at that beat's end instead of adding frozen tail time.
    const manualShortDoc = createStarterProjectRecord('saas-launch-16x9').doc;
    const lastIdx = manualShortDoc.beats.length - 1;
    const shortEndDoc = {
      ...manualShortDoc,
      audio: {
        ...manualShortDoc.audio,
        voiceoverEnabled: true,
        voiceAutoSyncEnabled: false,
      },
      beats: manualShortDoc.beats.map((b, idx) =>
        idx === lastIdx
          ? { ...b, durationSec: 2.0, voiceoverDurationSec: 5.4 }
          : { ...b, durationSec: 2.5, voiceoverDurationSec: 1.4 }
      ),
    };

    const visualBeatSum = shortEndDoc.beats.reduce((acc, b) => acc + b.durationSec, 0);
    const effectiveEndSec = computeEffectivePlaybackDurationSec(shortEndDoc);
    expect(effectiveEndSec).toBeCloseTo(visualBeatSum, 3);
    const longFinalClip = new Float32Array(Math.round(5.4 * 48000)).fill(0.45);
    const cappedMix = renderMasterMixBuffer(
      { ...shortEndDoc, audio: { ...shortEndDoc.audio, musicEnabled: false, sfxEnabled: false, soundPack: 'silent' } },
      { sampleRate: 48000, includeMetronome: false, decodedVoiceovers: { [shortEndDoc.beats[lastIdx].id]: longFinalClip } }
    );
    expect(cappedMix.left.length / 48000).toBeCloseTo(visualBeatSum, 3);
    expect(cappedMix.left[Math.round(visualBeatSum * 48000) - 1920]).toBeGreaterThan(0.1);
  });

  it('2. shapes intra-sentence breathing prosody without invalid <break> SSML tags and places inter-beat breathing lead-in/out in 48kHz PCM', () => {
    const rawLine =
      'Three hundred thirty five years of declared war yet not a single cannonball fired because everyone forgot to sign peace';
    const shaped = shapeScriptForNaturalBreathing(rawLine, 'documentary');

    // Must NEVER contain invalid Edge Read-Aloud `<break>` tags (which cause 1007 SSML invalid close)
    expect(shaped).not.toContain('<break');
    expect(shaped).not.toContain('<');
    // Must inject natural comma/sentence phrasing pauses before conjunctions and terminal punctuation
    expect(shaped).toMatch(/,\s+(yet|because)/i);
    expect(shaped.endsWith('.')).toBe(true);

    // Role-aware inter-beat cadence varies organically and scales with `voiceBreathPause`
    const b0Tight = computeBeatVoiceCadence(
      { id: 'b-1', role: 'hook', voiceoverLine: rawLine },
      0,
      6,
      0.6
    );
    const b0Spacious = computeBeatVoiceCadence(
      { id: 'b-1', role: 'hook', voiceoverLine: rawLine },
      0,
      6,
      1.5
    );
    const bFinal = computeBeatVoiceCadence(
      { id: 'b-6', role: 'cta', voiceoverLine: 'Deploy globally in one click.' },
      5,
      6,
      1.0
    );

    expect(b0Tight.leadInSec).toBeGreaterThanOrEqual(0.2);
    expect(b0Spacious.breathAfterSec).toBeGreaterThan(b0Tight.breathAfterSec);
    expect(bFinal.breathAfterSec).toBeGreaterThanOrEqual(0.55);
    expect(bFinal.breathAfterSec).toBeLessThanOrEqual(0.8);

    // Verify 48kHz mixer inserts quiet breathing lead-in before Beat 1 spoken audio starts
    const baseDoc = createStarterProjectRecord('editorial-pacing-9x16').doc;
    const fakeVoSamples = new Float32Array(48000).fill(0.5); // 1.0s steady voice signal
    const mix = renderMasterMixBuffer(
      {
        ...baseDoc,
        audio: {
          ...baseDoc.audio,
          sfxEnabled: false,
          musicEnabled: false,
          voiceoverEnabled: true,
          voiceBreathPause: 1.0,
        },
      },
      {
        sampleRate: 48000,
        includeMetronome: false,
        decodedVoiceovers: {
          [baseDoc.beats[0].id]: fakeVoSamples,
        },
      }
    );

    const b0Cadence = computeBeatVoiceCadence(
      baseDoc.beats[0],
      0,
      baseDoc.beats.length,
      1.0
    );

    // First 200ms (before leadInSec ~0.34s) must be completely silent (0.0) so visual entrance lands first!
    const preRollEndSample = Math.floor((b0Cadence.leadInSec - 0.05) * 48000);
    let preRollPeak = 0;
    for (let i = 0; i < preRollEndSample; i++) {
      preRollPeak = Math.max(preRollPeak, Math.abs(mix.left[i]));
    }
    expect(preRollPeak).toBe(0);

    // Mid-clip (leadInSec + 0.4s) must carry clear spoken voiceover amplitude!
    const midVoSample = Math.floor((b0Cadence.leadInSec + 0.4) * 48000);
    expect(Math.abs(mix.left[midVoSample])).toBeGreaterThan(0.25);
  });

  it('3. exposes & controls EVERY template sound source (Track 1 Master, Transitions, Auto Motion, Element Cues list, Track 2 Music, Track 3 VO, Track 4 Metronome)', () => {
    const starter = createStarterProjectRecord('editorial-pacing-9x16');
    const explicitCueCount = starter.doc.beats.reduce(
      (sum, b) =>
        sum +
        b.layers.filter((l) => l.soundCue && l.soundCue !== 'auto' && l.soundCue !== 'none').length,
      0
    );
    expect(explicitCueCount).toBeGreaterThan(0);

    // Previously, setting `soundPack: 'silent'` still leaked all `explicitLayerCue` template sounds!
    // Now `sfxEnabled: false` silences 100% of Track 1 events (including element cues & transitions).
    const allSfxOffEvents = compileMotionEvents({
      ...starter.doc,
      audio: { ...starter.doc.audio, sfxEnabled: false },
    });
    expect(allSfxOffEvents.length).toBe(0);

    // `elementSfxEnabled: false` mutes per-element template cues while preserving kit/transition events
    const noElementCueEvents = compileMotionEvents({
      ...starter.doc,
      audio: { ...starter.doc.audio, sfxEnabled: true, elementSfxEnabled: false },
    });
    expect(noElementCueEvents.some((e) => e.explicitLayerCue)).toBe(false);
    expect(noElementCueEvents.length).toBeGreaterThan(0);

    // `transitionSfxEnabled: false` removes all `transition.whoosh` / `transition.morphPop` events
    const noTransitionEvents = compileMotionEvents({
      ...starter.doc,
      audio: { ...starter.doc.audio, sfxEnabled: true, transitionSfxEnabled: false },
    });
    expect(noTransitionEvents.some((e) => e.name.startsWith('transition.'))).toBe(false);

    // `autoLayerSfxEnabled: false` removes automatic layer motion cues while keeping explicit element cues
    // (note: a single `counterTicks` layer emits 4 staggered tick events, so compare distinct layerIds!)
    const onlyExplicitElementEvents = compileMotionEvents({
      ...starter.doc,
      audio: {
        ...starter.doc.audio,
        sfxEnabled: true,
        soundPack: 'silent',
        transitionSfxEnabled: false,
        autoLayerSfxEnabled: false,
        elementSfxEnabled: true,
      },
    });
    expect(new Set(onlyExplicitElementEvents.map((e) => e.layerId)).size).toBe(explicitCueCount);
    expect(onlyExplicitElementEvents.every((e) => e.explicitLayerCue)).toBe(true);

    // Render `<AudioStudioSection />` and verify full UI visibility & interactive toggles
    useStudioStore.setState({
      projects: [starter],
      activeProject: starter,
      selectedBeatId: starter.doc.beats[0].id,
      selectedLayerId: starter.doc.beats[0].layers[0]?.id ?? null,
    });

    render(<AudioStudioSection />);

    // Track 1 switches + hidden element cue inspector
    const sfxSwitch = screen.getByRole('switch', { name: /Toggle Sound FX/i });
    expect(sfxSwitch.getAttribute('aria-checked')).toBe('true');

    const elementSwitch = screen.getByRole('switch', { name: /Toggle Element Sound Cues/i });
    expect(elementSwitch.textContent).toContain(`Element Cues (${explicitCueCount}): ON`);

    const inspectBtn = screen.getByRole('button', {
      name: new RegExp(`Inspect Cues \\(${explicitCueCount}\\)`, 'i'),
    });
    fireEvent.click(inspectBtn);
    expect(
      screen.getByText(new RegExp(`ASSIGNED ELEMENT SOUND CUES \\(${explicitCueCount}\\)`, 'i'))
    ).toBeDefined();

    // Clicking "Remove All" inside the Element Cues inspector clears all explicit element cues
    fireEvent.click(screen.getByRole('button', { name: /Remove All/i }));
    const afterRemoveDoc = useStudioStore.getState().activeProject!.doc;
    const remainingCues = afterRemoveDoc.beats.reduce(
      (sum, b) =>
        sum +
        b.layers.filter((l) => l.soundCue && l.soundCue !== 'auto' && l.soundCue !== 'none').length,
      0
    );
    expect(remainingCues).toBe(0);

    // Track 2 switch + restored `analogGroove` preset
    const musicSwitch = screen.getByRole('switch', { name: /Toggle Music Bed/i });
    expect(musicSwitch.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(musicSwitch);
    expect(useStudioStore.getState().activeProject!.doc.audio.musicEnabled).toBe(false);
    expect(useStudioStore.getState().activeProject!.doc.audio.musicBed).toBe(
      starter.doc.audio.musicBed
    );

    const musicSelect = screen.getByLabelText(/Track 2 Music Preset/i) as HTMLSelectElement;
    expect(Array.from(musicSelect.options).some((o) => o.value === 'analogGroove')).toBe(true);

    // Track 4 Metronome Click switch
    const metroSwitch = screen.getByRole('switch', { name: /Toggle Metronome Click/i });
    expect(metroSwitch.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(metroSwitch);
    expect(useStudioStore.getState().activeProject!.doc.audio.metronomeEnabled).toBe(true);
  });

  it('4. decodes, mixes, and exports Track 3 Voiceover PCM inside Master Audio & Deliverable Exports when Voice is ON (and excludes it when Voice is OFF)', async () => {
    const starter = createStarterProjectRecord('tactile-clay-1x1');
    const clipDurSec = 1.6;
    const wavUrl = createSpokenWavDataUrl(clipDurSec, 0.65, 240);

    // Pure-JS RIFF/WAVE decoder resolves 48kHz stereo PCM with zero WebAudio context needed
    const decodedDirect = await decodeAudioDataUrlToPcm(wavUrl);
    expect(decodedDirect).not.toBeNull();
    expect(decodedDirect!.durationSec).toBeCloseTo(clipDurSec, 1);
    expect(decodedDirect!.left.length).toBe(Math.round(clipDurSec * 48000));

    // Attach spoken WAV clips to every beat in the project, with SFX & Music muted so we isolate Track 3 VO energy
    const docWithVoOn = computeVoiceoverAutoSyncDoc({
      ...starter.doc,
      audio: {
        ...starter.doc.audio,
        sfxEnabled: false,
        soundPack: 'silent',
        musicEnabled: false,
        musicBed: 'none',
        voiceoverEnabled: true,
        voiceoverVolume: 0.95,
        voiceBreathPause: 1.0,
      },
      beats: starter.doc.beats.map((b) => ({
        ...b,
        voiceoverAudioDataUrl: wavUrl,
        voiceoverDurationSec: clipDurSec,
      })),
    });

    // 4a. `prepareExportMasterAudio` MUST decode & render non-silent voiceover waveform across all beats
    const exportedMixOn = await prepareExportMasterAudio(docWithVoOn);
    expect(exportedMixOn.peakLinear).toBeGreaterThan(0.25);
    expect(exportedMixOn.durationSec).toBeGreaterThanOrEqual(
      docWithVoOn.beats.reduce((a, b) => a + b.durationSec, 0) - 0.05
    );

    // 4b. Full `exportStudioDeliverable` (.wav master deliverable) carries the voiceover audio bytes
    const wavDeliverable = await exportStudioDeliverable({
      doc: docWithVoOn,
      format: 'wav',
      includeAudio: true,
    });
    expect(wavDeliverable.blob).not.toBeNull();
    expect(wavDeliverable.blob!.size).toBeGreaterThan(48000 * 4);
    expect(wavDeliverable.durationSec).toBeGreaterThanOrEqual(
      computeEffectivePlaybackDurationSec(docWithVoOn) - 0.05
    );

    // 4c. Turning `voiceoverEnabled: false` keeps clips stored on beats, but exports 0.0 VO energy
    const exportedMixOff = await prepareExportMasterAudio({
      ...docWithVoOn,
      audio: {
        ...docWithVoOn.audio,
        voiceoverEnabled: false,
      },
    });
    expect(exportedMixOff.peakLinear).toBe(0);
  });
});
