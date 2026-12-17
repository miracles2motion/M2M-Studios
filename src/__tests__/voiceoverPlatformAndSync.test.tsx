import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
// @ts-expect-error — plain ESM module shared with serverless proxy
import { generateSecMsGecV2, STUDIO_VOICE_SERVER_MAP } from '../../api/ai/edgeNeuralTts.js';
import { runKeylessCoDirectorTurn } from '../ai/coDirectorBrain';
import {
  computeEffectivePlaybackDurationSec,
  computeVoiceoverAutoSyncDoc,
  estimateVoiceoverDurationSec,
} from '../audio/eventsBus';
import { renderMasterMixBuffer } from '../audio/musicAndMixEngine';
import * as liveAudio from '../audio/liveStudioAudioPlayer';
import { voiceoverClipSignature } from '../audio/voiceoverState';
import {
  STUDIO_VOICE_CATALOG,
  formatEdgeSsmlProsody,
  measureScriptSpeechTiming,
  pickBestBrowserSpeechVoice,
  recommendStudioVoiceForDoc,
  resolveStudioVoiceProfile,
  semitonesToWebSpeechPitch,
} from '../audio/voiceCatalog';
import { createStarterProjectRecord } from '../data/starterProjects';
import { AudioStudioSection } from '../inspector/AudioStudioSection';
import { compileOpenUILangToDoc } from '../openui/motionStageLibrary';
import { useStudioStore } from '../store/studioStore';

describe('Multi-Voice AI TTS Platform, Co-Director Voice Casting, ON/OFF Switch & Final-Beat Sync', () => {
  it('1. provides 16 distinct Studio Neural Voices across US/UK/AU/NG with prosody & browser voice matching', () => {
    expect(STUDIO_VOICE_CATALOG.length).toBe(16);

    const edgeVoices = new Set(STUDIO_VOICE_CATALOG.map((v) => v.edgeVoice));
    expect(edgeVoices.size).toBe(16);

    for (const v of STUDIO_VOICE_CATALOG) {
      expect(STUDIO_VOICE_SERVER_MAP[v.id]).toBeDefined();
      expect(STUDIO_VOICE_SERVER_MAP[v.id].edgeVoice).toBe(v.edgeVoice);
    }

    // Sec-MS-GEC v2 token format (`<16 uppercase hex>-<64 uppercase hex>`)
    const gec = generateSecMsGecV2(1764400000);
    expect(gec).toMatch(/^[0-9A-F]{16}-[0-9A-F]{64}$/);

    // Prosody formatting for speed & pitch
    const prosody = formatEdgeSsmlProsody({
      voiceRate: 1.15,
      voicePitch: -2,
      voiceStyle: 'natural',
    });
    expect(prosody.rate).toBe('+15%');
    expect(prosody.pitch).toBe('-7Hz');
    expect(semitonesToWebSpeechPitch(-6)).toBeLessThan(0.75);
    expect(semitonesToWebSpeechPitch(6)).toBeGreaterThan(1.35);

    // Offline Browser System multi-voice matching picks distinct OS voices by locale & gender
    const mockVoices = [
      { name: 'Google US English', lang: 'en-US', voiceURI: 'us-f', default: true, localService: true },
      { name: 'Daniel (Enhanced)', lang: 'en-GB', voiceURI: 'uk-m', default: false, localService: true },
      { name: 'Samantha', lang: 'en-US', voiceURI: 'us-samantha', default: false, localService: true },
      { name: 'Gordon', lang: 'en-AU', voiceURI: 'au-m', default: false, localService: true },
    ] as unknown as SpeechSynthesisVoice[];

    const ryanMatch = pickBestBrowserSpeechVoice(mockVoices, resolveStudioVoiceProfile('ryan'));
    const novaMatch = pickBestBrowserSpeechVoice(mockVoices, resolveStudioVoiceProfile('nova'));
    const williamMatch = pickBestBrowserSpeechVoice(mockVoices, resolveStudioVoiceProfile('william'));

    expect(ryanMatch?.name).toBe('Daniel (Enhanced)');
    expect(novaMatch?.name).toBe('Samantha');
    expect(williamMatch?.name).toBe('Gordon');
  });

  it('2. empowers AI Co-Director (OpenUI VoiceConfig + smart casting) to pick voices, set pitch/speed, and toggle ON/OFF', () => {
    const starter = createStarterProjectRecord('saas-launch-16x9');

    // Domain/mood-aware voice recommendation
    const historyRec = recommendStudioVoiceForDoc(
      {
        ...starter.doc,
        title: 'The Longest Century Archive',
        background: { ...starter.doc.background, stageMood: 'espressoVelvet' },
      },
      'Give me a British documentary male narrator, calm and historical'
    );
    expect(historyRec.voice.id).toBe('ryan');
    expect(historyRec.voiceRate).toBeLessThan(1.0);
    expect(historyRec.voicePitch).toBeLessThan(0);

    const ngRec = recommendStudioVoiceForDoc(
      starter.doc,
      'Use a warm Nigerian female voice for Lagos fintech launch'
    );
    expect(ngRec.voice.id).toBe('ezinne');

    // OpenUI surgical `VoiceConfig` compilation (cast voice + speed + pitch + autoSync)
    const castCompiled = compileOpenUILangToDoc({
      rawModelOutput: `voice = VoiceConfig(true, "ryan", 0.92, -1.5, 0.88, true, "documentary")`,
      baseDoc: starter.doc,
      isPatch: true,
    });
    expect(castCompiled.ok).toBe(true);
    expect(castCompiled.doc!.audio.voiceoverEnabled).toBe(true);
    expect(castCompiled.doc!.audio.ttsVoice).toBe('ryan');
    expect(castCompiled.doc!.audio.voiceRate).toBe(0.92);
    expect(castCompiled.doc!.audio.voicePitch).toBe(-1.5);
    expect(castCompiled.doc!.audio.voiceoverVolume).toBe(0.88);
    expect(castCompiled.doc!.audio.voiceStyle).toBe('documentary');

    // OpenUI surgical `VoiceConfig(false)` turns voiceover OFF non-destructively!
    const mutedCompiled = compileOpenUILangToDoc({
      rawModelOutput: `voice = VoiceConfig(false)`,
      baseDoc: castCompiled.doc!,
      isPatch: true,
    });
    expect(mutedCompiled.ok).toBe(true);
    expect(mutedCompiled.doc!.audio.voiceoverEnabled).toBe(false);
    // Preserves voice choice & scripts untouched
    expect(mutedCompiled.doc!.audio.ttsVoice).toBe('ryan');
    expect(mutedCompiled.doc!.beats[0].voiceoverLine.length).toBeGreaterThan(10);

    // Casting advice may inform an explicit native voice patch; no fake model-designed content is generated offline.
    const turnOnTurn = runKeylessCoDirectorTurn({
      userPrompt: 'Switch narrator to a female British voice, slower and deeper pitch',
      doc: starter.doc,
      selectedBeatId: starter.doc.beats[0].id,
      hasKey: false,
    });
    expect(turnOnTurn.actionKind).toBe('stage');
    expect(turnOnTurn.mutatedDoc!.audio.voiceoverEnabled).toBe(true);
    expect(turnOnTurn.mutatedDoc!.audio.ttsVoice).toBe('sonia');
    expect(turnOnTurn.mutatedDoc!.audio.voiceRate).toBeLessThan(1);
    expect(turnOnTurn.mutatedDoc!.audio.voicePitch).toBeLessThan(0);

    const turnOffTurn = runKeylessCoDirectorTurn({
      userPrompt: 'Turn off the voiceover please',
      doc: turnOnTurn.mutatedDoc!,
      selectedBeatId: starter.doc.beats[0].id,
      hasKey: false,
    });
    expect(turnOffTurn.actionKind).toBe('stage');
    expect(turnOffTurn.mutatedDoc!.audio.voiceoverEnabled).toBe(false);
  });

  it('3. strictly silences Track 3 PCM & UI switch when Voiceover is OFF without deleting clips', () => {
    const proj = createStarterProjectRecord('saas-launch-16x9');
    const fakeVoSamples = new Float32Array(24000).fill(0.42);
    const beat0Id = proj.doc.beats[0].id;

    // With voiceoverEnabled: false & silent soundPack/musicBed, decodedVoiceovers MUST produce 0 output!
    const mutedDoc = {
      ...proj.doc,
      audio: {
        ...proj.doc.audio,
        soundPack: 'silent' as const,
        musicBed: 'none' as const,
        openverseMusicUrl: '',
        customMusicDataUrl: '',
        voiceoverEnabled: false,
      },
      beats: proj.doc.beats.map((b, i) =>
        i === 0 ? { ...b, voiceoverAudioDataUrl: 'data:audio/wav;base64,AAAA', voiceoverDurationSec: 0.5 } : b
      ),
    };

    const mutedMix = renderMasterMixBuffer(mutedDoc, {
      sampleRate: 48000,
      decodedVoiceovers: { [beat0Id]: fakeVoSamples },
    });
    expect(mutedMix.peakLinear).toBe(0);

    // Flipping voiceoverEnabled: true immediately mixes the preserved clip!
    const activeMix = renderMasterMixBuffer(
      {
        ...mutedDoc,
        audio: { ...mutedDoc.audio, voiceoverEnabled: true },
      },
      {
        sampleRate: 48000,
        decodedVoiceovers: { [beat0Id]: fakeVoSamples },
      }
    );
    expect(activeMix.peakLinear).toBeGreaterThan(0.2);

    // Render AudioStudioSection UI and verify the ON/OFF switch toggles non-destructively
    useStudioStore.setState({
      activeProject: {
        ...proj,
        doc: {
          ...mutedDoc,
          audio: { ...mutedDoc.audio, voiceoverEnabled: true },
        },
      },
      selectedBeatId: beat0Id,
    });

    render(<AudioStudioSection />);

    const voSwitch = screen.getByRole('switch', { name: 'Toggle Voiceover' });
    expect(voSwitch.getAttribute('aria-checked')).toBe('true');

    // Turn Voiceover OFF
    fireEvent.click(voSwitch);
    const afterOff = useStudioStore.getState().activeProject!.doc;
    expect(afterOff.audio.voiceoverEnabled).toBe(false);
    expect(afterOff.beats[0].voiceoverAudioDataUrl).toBe('data:audio/wav;base64,AAAA');

    // Change voice to Ezinne + adjust Speed & Pitch, then flip back ON
    const voiceSelect = screen.getByLabelText('TTS Voice');
    fireEvent.change(voiceSelect, { target: { value: 'ezinne' } });
    fireEvent.change(screen.getByLabelText('Voice Speed'), { target: { value: '0.85' } });
    fireEvent.change(screen.getByLabelText('Voice Pitch'), { target: { value: '-2' } });
    fireEvent.click(screen.getByRole('switch', { name: 'Toggle Voiceover' }));

    const afterOn = useStudioStore.getState().activeProject!.doc;
    expect(afterOn.audio.voiceoverEnabled).toBe(true);
    expect(afterOn.audio.ttsVoice).toBe('ezinne');
    expect(afterOn.audio.voiceRate).toBe(0.85);
    expect(afterOn.audio.voicePitch).toBe(-2);
  });

  it('does not apply a single-beat AI clip if the owner edits the narration while it is generating', async () => {
    const proj = createStarterProjectRecord('saas-launch-16x9');
    const beat = { ...proj.doc.beats[0], voiceoverLine: 'The original narration.', voiceoverAudioDataUrl: undefined, voiceoverDurationSec: undefined, voiceoverClipSig: undefined };
    const doc = { ...proj.doc, audio: { ...proj.doc.audio, voiceoverEnabled: true, ttsEngine: 'studioNeural' as const }, beats: [beat] };
    useStudioStore.setState({ activeProject: { ...proj, doc }, selectedBeatId: beat.id });
    let finish!: (result: liveAudio.TtsSynthesisResult) => void;
    const pending = new Promise<liveAudio.TtsSynthesisResult>((resolve) => { finish = resolve; });
    const synth = vi.spyOn(liveAudio, 'requestBeatTtsVoiceover').mockReturnValue(pending);
    const play = vi.spyOn(liveAudio, 'playDataUrlPreview').mockResolvedValue(false);
    const ui = render(<AudioStudioSection />);
    try {
      fireEvent.click(screen.getByRole('button', { name: 'AI Voice (Beat 1)' }));
      expect(synth).toHaveBeenCalledWith(expect.objectContaining({ text: 'The original narration.' }));
      fireEvent.change(screen.getByPlaceholderText('Spoken narration for this beat (ducks music -8 dB automatically)...'), { target: { value: 'The owner changed this narration.' } });
      await act(async () => { finish({ ok: true, dataUrl: 'data:audio/wav;base64,stale', durationSec: 3, clipSig: voiceoverClipSignature(doc, beat), engineUsed: 'studio-neural', voiceLabel: 'Onyx' }); await pending; });
      await waitFor(() => expect(screen.getByText(/script changed or an owner recording/i)).toBeTruthy());
      expect(useStudioStore.getState().activeProject?.doc.beats[0]).toMatchObject({ voiceoverLine: 'The owner changed this narration.' });
      expect(useStudioStore.getState().activeProject?.doc.beats[0].voiceoverAudioDataUrl).toBeUndefined();
      expect(play).not.toHaveBeenCalled();
    } finally { ui.unmount(); synth.mockRestore(); play.mockRestore(); }
  });

  it('4. prevents final-beat voiceover cutoff across Auto-Sync, non-CTA endings, slow rates, numbers & master mix', () => {
    const proj = createStarterProjectRecord('saas-launch-16x9');

    // Numeric & acronym expansion prevents underestimating spoken length on "99.99% API SLA 24/7."
    const numericTiming = measureScriptSpeechTiming('99.99% API SLA 24/7.', 1.0);
    expect(numericTiming.cleanWords).toBe(4);
    expect(numericTiming.spokenWordUnits).toBeGreaterThan(9);
    expect(numericTiming.estimatedSpokenSec).toBeGreaterThan(4.2);

    // Even when the final beat is NOT a CTA, exact speech gets a tight 0.55s pacing pad, rounded up to 0.1s.
    const lastIdx = proj.doc.beats.length - 1;
    const customFinalDoc = {
      ...proj.doc,
      audio: {
        ...proj.doc.audio,
        voiceRate: 0.8,
      },
      beats: proj.doc.beats.map((b, idx) =>
        idx === lastIdx
          ? {
              ...b,
              role: 'consequence' as const,
              durationSec: 2.2,
              voiceoverDurationSec: 5.4,
              voiceoverLine: 'Delivering 99.99% global uptime across every edge region.',
            }
          : b
      ),
    };

    const synced = computeVoiceoverAutoSyncDoc(customFinalDoc);
    const syncedFinalBeat = synced.beats[lastIdx];
    // 5.4s speech + 0.55s = 5.95s, rounded up to 6.0s; never clip at 2.2s or add a 1.65s frozen tail.
    expect(syncedFinalBeat.durationSec).toBe(6);
    expect(syncedFinalBeat.durationSec - 5.4).toBeGreaterThanOrEqual(0.35);
    expect(syncedFinalBeat.durationSec - 5.4).toBeLessThanOrEqual(1);

    // Also verify script-only slow-rate final beat scales longer than 1.0x rate
    const fastEst = estimateVoiceoverDurationSec(
      { ...proj.doc.beats[lastIdx], voiceoverDurationSec: undefined },
      { isFinalBeat: true, isFinalCta: true, voiceRate: 1.0 }
    );
    const slowEst = estimateVoiceoverDurationSec(
      { ...proj.doc.beats[lastIdx], voiceoverDurationSec: undefined },
      { isFinalBeat: true, isFinalCta: true, voiceRate: 0.75 }
    );
    expect(slowEst).toBeGreaterThan(fastEst + 0.8);

    // Master Mix & Transport Safeguard: even if user manually shrinks final beat to 2.0s while a 4.5s VO clip is attached,
    // neither renderMasterMixBuffer NOR stepPlayback cuts off the 4.5s clip!
    const sampleRate = 8000; // lightweight rate for fast unit test
    const fourPointFiveSecClip = new Float32Array(Math.round(4.5 * sampleRate)).fill(0.3);
    const shrunkFinalDoc = {
      ...proj.doc,
      audio: {
        ...proj.doc.audio,
        soundPack: 'silent' as const,
        musicBed: 'none' as const,
        voiceoverEnabled: true,
      },
      beats: [
        {
          ...proj.doc.beats[0],
          durationSec: 2.0,
          voiceoverDurationSec: undefined,
          voiceoverLine: '',
        },
        {
          ...proj.doc.beats[1],
          durationSec: 2.0, // Manually shrunk below 4.5s clip!
          voiceoverDurationSec: 4.5,
          voiceoverLine: 'This final beat has four point five seconds of real spoken audio.',
        },
      ],
    };

    const nominalSum = shrunkFinalDoc.beats.reduce((s, b) => s + b.durationSec, 0);
    const effectiveEnd = computeEffectivePlaybackDurationSec(shrunkFinalDoc);
    // The safeguard still extends a manually shrunk final beat enough to play the full decoded clip.
    expect(effectiveEnd).toBeGreaterThan(nominalSum + 3.0);

    const mix = renderMasterMixBuffer(shrunkFinalDoc, {
      sampleRate,
      decodedVoiceovers: { [shrunkFinalDoc.beats[1].id]: fourPointFiveSecClip },
    });
    expect(mix.durationSec).toBeGreaterThan(6.9);
    // Audio near the end of the 4.5s clip (t = 2.08 + 4.2 = 6.28s) is still intact and non-zero!
    const checkSampleIdx = Math.round(6.28 * sampleRate);
    expect(Math.abs(mix.left[checkSampleIdx])).toBeGreaterThan(0.15);

    // Transport `stepPlayback` holds on the final beat at t = 5.2s instead of stopping at 4.0s!
    useStudioStore.setState({
      activeProject: { ...proj, doc: shrunkFinalDoc },
      isPlaying: true,
      currentTimeSec: 3.9,
      selectedBeatId: shrunkFinalDoc.beats[1].id,
    });
    useStudioStore.getState().stepPlayback(1.3); // advances to 5.2s (> 4.0s nominal, < 7.13s effective!)
    expect(useStudioStore.getState().isPlaying).toBe(true);
    expect(useStudioStore.getState().currentTimeSec).toBeCloseTo(5.2, 2);
    expect(useStudioStore.getState().selectedBeatId).toBe(shrunkFinalDoc.beats[1].id);
  });
});
