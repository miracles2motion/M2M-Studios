import { describe, expect, it } from 'vitest';
import { runKeylessCoDirectorTurn } from '../ai/coDirectorBrain';
import { createStarterProjectRecord } from '../data/starterProjects';
import { compileOpenUILangToDoc, docToOpenUILang } from '../openui/motionStageLibrary';

describe('Co-Director complete Audio-tab authority', () => {
  it('round-trips every Track 1–4 gate, level, metronome and breathing control', () => {
    const base = createStarterProjectRecord('saas-launch-16x9').doc;
    const compiled = compileOpenUILangToDoc({
      rawModelOutput: 'audio = AudioMix("cleanGlass", "analogGroove", "", "", 1.2, 2.4, "sCurve", "subtleDip", false, false, true, false, 0.41, false, 0.27, true, 1.6)',
      baseDoc: base,
      isPatch: true,
    });
    expect(compiled.ok).toBe(true);
    expect(compiled.doc!.audio).toMatchObject({
      sfxEnabled: false,
      transitionSfxEnabled: false,
      autoLayerSfxEnabled: true,
      elementSfxEnabled: false,
      sfxVolume: 0.41,
      musicEnabled: false,
      musicVolume: 0.27,
      metronomeEnabled: true,
      voiceBreathPause: 1.6,
    });
    const roundTrip = compileOpenUILangToDoc({ rawModelOutput: docToOpenUILang(compiled.doc!), baseDoc: base });
    expect(roundTrip.ok).toBe(true);
    expect(roundTrip.doc!.audio).toMatchObject({
      sfxEnabled: false, transitionSfxEnabled: false, autoLayerSfxEnabled: true,
      elementSfxEnabled: false, sfxVolume: 0.41, musicEnabled: false,
      musicVolume: 0.27, metronomeEnabled: true, voiceBreathPause: 1.6,
    });
  });

  it('lets the keyless website agent mute/restore all tracks and surgically control subtracks', () => {
    const base = createStarterProjectRecord('saas-launch-16x9').doc;
    const muted = runKeylessCoDirectorTurn({ userPrompt: 'Mute all audio', doc: base, selectedBeatId: base.beats[0].id, hasKey: false });
    expect(muted.mutatedDoc?.audio).toMatchObject({ sfxEnabled: false, musicEnabled: false, voiceoverEnabled: false, metronomeEnabled: false });

    const restored = runKeylessCoDirectorTurn({ userPrompt: 'Restore all audio', doc: muted.mutatedDoc!, selectedBeatId: base.beats[0].id, hasKey: false });
    expect(restored.mutatedDoc?.audio).toMatchObject({ sfxEnabled: true, musicEnabled: true, voiceoverEnabled: true, metronomeEnabled: true });

    const surgical = runKeylessCoDirectorTurn({ userPrompt: 'Turn off element cues', doc: base, selectedBeatId: base.beats[0].id, hasKey: false });
    expect(surgical.mutatedDoc?.audio.elementSfxEnabled).toBe(false);
    expect(surgical.mutatedDoc?.audio.transitionSfxEnabled).toBe(base.audio.transitionSfxEnabled);
    expect(surgical.mutatedDoc?.audio.musicEnabled).toBe(base.audio.musicEnabled);

    const levels = runKeylessCoDirectorTurn({ userPrompt: 'Set music volume to 27 percent', doc: base, selectedBeatId: base.beats[0].id, hasKey: false });
    expect(levels.mutatedDoc?.audio.musicVolume).toBe(0.27);
  });
});
