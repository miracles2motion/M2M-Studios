import { describe, expect, it } from 'vitest';
import { isConversationOnlyPrompt } from '../ai/promptParsing';
import { conversationalFallbackReply, parseCoDirectorStream, looksLikeExecutableStage } from '../ai/coDirectorBrain';
import { compileNativeBeats } from '../ai/nativeBeat';
import { BUILD_BATCH_SIZE, BUILD_BATCH_SIZE_TURBO, estimateBuildSpend } from '../ai/spendEstimate';
import { motionDocSchema, implementationPlanBeatSchema, type ImplementationPlanBeat, type MotionDoc } from '../types/motionDoc';
import { visionCriticTrigger } from '../layout/criticGate';

const simpleTree = {
  node: 'StageRoot',
  flow: 'heroBackdrop',
  children: [{ node: 'Text', id: 't1', text: 'Hello world', typeScale: 'headline' }],
};

function baseDoc(): MotionDoc {
  return motionDocSchema.parse({
    title: 'Gate',
    format: { aspectRatio: '9:16' },
    beats: [
      { id: 'beat-1', role: 'hook', headline: 'One', layers: [] },
      { id: 'beat-2', role: 'premise', headline: 'Two', layers: [] },
      { id: 'beat-3', role: 'mechanism', headline: 'Three', layers: [] },
    ],
  });
}

const planBeats: ImplementationPlanBeat[] = [1, 2, 3].map((n) =>
  implementationPlanBeatSchema.parse({ n, beatId: `beat-${n}`, status: 'pending' }),
);

describe('v0.14.05 conversational fast path + OpenUI fence recovery', () => {
  it('"Hey" is reply-only — never a build order', () => {
    expect(isConversationOnlyPrompt('Hey')).toBe(true);
    expect(isConversationOnlyPrompt('hi there')).toBe(true);
    expect(isConversationOnlyPrompt('thanks!')).toBe(true);
    // …but a real change request still routes to the build path.
    expect(isConversationOnlyPrompt('make the headline bigger')).toBe(false);
    expect(isConversationOnlyPrompt('build beat 3')).toBe(false);
  });

  it('recovers js, / javascript / ts / unlabeled fences carrying StudioEdit + EditBatch', () => {
    const body = 'const edit = StudioEdit({ op: "set" });\nconst root = EditBatch([edit]);\nroot.render();';
    for (const tag of ['js,', 'js', 'javascript', 'ts', 'typescript', '']) {
      const raw = 'Here is the edit:\n```' + tag + '\n' + body + '\n```\nDone.';
      expect(parseCoDirectorStream(raw).actionKind, `tag "${tag}"`).toBe('stage');
    }
    expect(looksLikeExecutableStage(body)).toBe(true);
    // An example fence that does not define edits stays out of the build path.
    expect(parseCoDirectorStream('```js\nconst a = 1;\n```').actionKind).not.toBe('stage');
  });

  it('a fence-stripped reply still surfaces clean conversational prose', () => {
    const reply = conversationalFallbackReply('```json\n{"beats":[{"id":"beat-1"}]}\n```');
    expect(reply.trim().length).toBeGreaterThan(0);
    expect(reply).not.toContain('Empty visible reply from provider');
    expect(reply).not.toMatch(/[{}[\]]/);
  });
});

describe('v0.14.05 batch build — strict 1:1 plan coverage', () => {
  it('a beat the response omits is reported as failed, never silently dropped', () => {
    const raw = JSON.stringify({
      beats: [
        { id: 'beat-1', role: 'hook', durationSec: 5, sceneTree: simpleTree },
        { id: 'beat-3', role: 'mechanism', durationSec: 5, sceneTree: simpleTree },
      ],
    });
    const result = compileNativeBeats(raw, { baseDoc: baseDoc(), planBeats });
    expect(result).toBeTruthy();
    expect(result!.ok.map((entry) => entry.n)).toEqual([1, 3]);
    expect(result!.failed.map((entry) => entry.n)).toEqual([2]);
    // Never "10/10 built": ok ∪ failed must equal the plan, exactly.
    expect(result!.ok.length + result!.failed.length).toBe(planBeats.length);
    expect(new Set([...result!.ok.map((e) => e.n), ...result!.failed.map((e) => e.n)]).size).toBe(planBeats.length);
    expect(result!.failed[0].reason).toContain('beat-2');
  });

  it('a partial batch still commits every valid beat', () => {
    const raw = JSON.stringify({
      beats: [
        { id: 'beat-1', role: 'hook', durationSec: 5, sceneTree: simpleTree },
        { id: 'beat-2', role: 'premise', durationSec: 5, sceneTree: { node: 'BogusRoot', children: [] } },
        { id: 'beat-3', role: 'mechanism', durationSec: 5, sceneTree: simpleTree },
      ],
    });
    const result = compileNativeBeats(raw, { baseDoc: baseDoc(), planBeats });
    expect(result!.ok.map((entry) => entry.n)).toEqual([1, 3]);
    expect(result!.failed.map((entry) => entry.n)).toEqual([2]);
    expect(result!.ok.length + result!.failed.length).toBe(planBeats.length);
  });
});

describe('v0.14.05 Quota-Saver batch sizing', () => {
  it('defaults to 2–3 beats per call with an explicit 5-beat turbo option', () => {
    expect(BUILD_BATCH_SIZE).toBe(3);
    expect(BUILD_BATCH_SIZE_TURBO).toBe(5);
    expect(BUILD_BATCH_SIZE).toBeLessThan(BUILD_BATCH_SIZE_TURBO);

    const ten = { beatCount: 10, mode: 'batch' as const };
    expect(estimateBuildSpend(ten).requests).toBe(Math.ceil(10 / BUILD_BATCH_SIZE));
    expect(estimateBuildSpend({ ...ten, batchSize: BUILD_BATCH_SIZE_TURBO }).requests).toBe(2);
    expect(estimateBuildSpend({ beatCount: 10, mode: 'single' }).requests).toBe(10);
  });
});

describe('v0.14.05 Vision Critic trigger (deterministic audit)', () => {
  const docWith = (beatLayers: unknown[]): MotionDoc =>
    motionDocSchema.parse({
      title: 'Critic',
      format: { aspectRatio: '9:16' },
      beats: beatLayers.map((layers, index) => ({ id: `beat-${index + 1}`, role: 'hook', headline: 'Headline', layers })),
    });

  it('fires on a beat with too few non-chrome layers', () => {
    const sparse = docWith([[{ id: 'a', kind: 'text', text: 'only one', x: 50, y: 50, widthPct: 60, fontSizeMu: 8 }]]);
    const findings = visionCriticTrigger(sparse, { designScore: 90 });
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.some((f) => f.reason.includes('layer'))).toBe(true);
  });

  it('fires on a low design score and stays quiet on a healthy film', () => {
    const healthy = docWith([
      [
        { id: 'h1', kind: 'text', text: 'A real headline', x: 50, y: 30, widthPct: 70, fontSizeMu: 12 },
        { id: 'a', kind: 'shape', shapeKind: 'circleOrb', x: 30, y: 60, widthPct: 20, heightScale: 1 },
        { id: 'b', kind: 'shape', shapeKind: 'pillLine', x: 70, y: 60, widthPct: 20, heightScale: 1 },
        { id: 'c', kind: 'shape', shapeKind: 'pillLine', x: 50, y: 80, widthPct: 30, heightScale: 0.4 },
      ],
    ]);
    expect(visionCriticTrigger(healthy, { designScore: 90 })).toEqual([]);
    expect(visionCriticTrigger(healthy, { designScore: 60 }).length).toBeGreaterThan(0);
  });
});
