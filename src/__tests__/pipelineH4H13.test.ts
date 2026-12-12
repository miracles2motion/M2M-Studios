import { describe, expect, it } from 'vitest';
import { motionDocSchema } from '../types/motionDoc';
import { describeChangedBeatsForJudge } from '../ai/designJudge';
import { buildCoDirectorSystemPrompt } from '../ai/coDirectorBrain';

describe('H4 prompt reconciled with public guide', () => {
  it('camera range matches guide 0.35-0.6, not 0.7-1.0', () => {
    const doc = motionDocSchema.parse({ version: 1, title: 'T', format: { aspectRatio: '9:16', fps: 30 }, beats: [{ id: 'b1', durationSec: 2, layers: [] }] });
    const project = { doc, rail: [], aiFlightLog: [], intentLedger: undefined, assetLibrary: undefined } as never;
    const prompt = buildCoDirectorSystemPrompt({ project, selectedBeatId: 'b1', selectedLayerId: null, userPrompt: 'hi' } as never);
    expect(prompt).toContain('0.35-0.6');
    expect(prompt).not.toContain('moveAmount 0.7-1.0');
    expect(prompt).toContain('z');
  });
});

describe('H13 judge sees geometry', () => {
  it('descriptions include position/width/z and color tone', () => {
    const doc = motionDocSchema.parse({ version: 1, title: 'T', format: { aspectRatio: '9:16', fps: 30 },
      beats: [{ id: 'b1', durationSec: 2, layers: [{ id: 't', kind: 'text', name: 'Title', text: 'Hello', x: 20, y: 30, widthPct: 60, z: 12, colorTone: 'accent' }] }] });
    const [desc] = describeChangedBeatsForJudge(doc, ['t']);
    expect(desc).toContain('@x20,y30');
    expect(desc).toContain('w60');
    expect(desc).toContain('z12');
    expect(desc).toContain('ACCENT');
  });
});
