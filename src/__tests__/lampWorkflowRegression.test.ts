import { describe, expect, it } from 'vitest';
import { runKeylessCoDirectorTurn } from '../ai/coDirectorBrain';
import { motionDocSchema } from '../types/motionDoc';

describe('Accepted lamp workflow regressions', () => {
  it('toggles voice aliases without recasting, deleting clips, or changing the mix', () => {
    const doc = motionDocSchema.parse({ audio: { ttsVoice: 'nova', voiceRate: 0.95, musicVolume: 1, voiceoverEnabled: false }, beats: [{ id: 'b', voiceoverLine: 'Touch dimming slides.', voiceoverAudioDataUrl: 'data:audio/mpeg;base64,Zml4dHVyZQ==', layers: [] }] });
    for (const alias of ['voice', 'voiceover', 'narration', 'narrator']) {
      const enabled = runKeylessCoDirectorTurn({ userPrompt: `okay turn on ${alias} now`, doc, selectedBeatId: 'b', hasKey: true }).mutatedDoc!;
      expect(enabled.audio.voiceoverEnabled).toBe(true);
      expect(enabled.audio.ttsVoice).toBe('nova');
      expect(enabled.audio.voiceRate).toBe(0.95);
      expect(enabled.audio.musicVolume).toBe(1);
      expect(enabled.beats).toEqual(doc.beats);
      const disabled = runKeylessCoDirectorTurn({ userPrompt: `turn off ${alias}`, doc: enabled, selectedBeatId: 'b', hasKey: true }).mutatedDoc!;
      expect(disabled.audio.voiceoverEnabled).toBe(false);
      expect(disabled.audio.ttsVoice).toBe('nova');
      expect(disabled.beats).toEqual(doc.beats);
    }
  });
});
