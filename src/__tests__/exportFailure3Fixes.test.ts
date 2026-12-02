import { describe, expect, it } from 'vitest';
import { buildSalvageBatchCode, extractCompleteEditStatements } from '../ai/buildSalvage';
import { applyStudioEdits, parseStudioEditOptions } from '../ai/studioEdits';
import { compileOpenUILangToDoc } from '../openui/motionStageLibrary';
import { motionDocSchema, type MotionDoc } from '../types/motionDoc';

/**
 * Regression suite for the v0.08.03 export diagnosis (export 10, the desk-lamp
 * homage attempt on muse-ember): five calls, zero commits. Entry 0 was a
 * complete 8-beat build rejected because the model guessed the rig anchor id
 * ("beat-1-rig-anchor" vs the generated "beat-1-rig-desk-lamp-root") — F9.
 * Entries 1+4 were truncated EditBatches the MotionVideo-only salvager could
 * not read — F10. Entry 3 stapled ,"expectedBeatCount":9 after the options
 * object's closing brace — F11.
 */

const blank = (): MotionDoc => motionDocSchema.parse({
  title: 'Untitled Motion Film',
  format: { aspectRatio: '9:16' },
  beats: [{ id: 'beat-1', role: 'hook', durationSec: 3, displayName: 'Intro', layers: [] }],
});

describe('F9 — entry 0: guessed rig-anchor ids resolve instead of rejecting', () => {
  it('setRigPose to "beat-1-rig-anchor" re-poses the stamped desk lamp', () => {
    const stamped = applyStudioEdits(blank(), [
      { operation: 'setRig', targetIds: ['beat-1'], options: { rig: { rigId: 'desk-lamp', dimension: '2d', poseId: 'rest' } } },
    ]);
    const anchor = stamped.beats[0].layers.find((layer) => layer.kind === 'rig_anchor');
    expect(anchor?.id).toBe('beat-1-rig-desk-lamp-root');
    const reposed = applyStudioEdits(stamped, [
      { operation: 'setRigPose', targetIds: ['beat-1-rig-anchor'], options: { rig: { poseId: 'lookDown' } } },
    ]);
    const after = reposed.beats[0].layers.find((layer) => layer.kind === 'rig_anchor');
    expect(after?.rig?.poseId).toBe('lookDown');
  });

  it('still rejects when no anchor can be resolved unambiguously', () => {
    expect(() => applyStudioEdits(blank(), [
      { operation: 'setRigPose', targetIds: ['beat-9-rig-anchor'], options: { rig: { poseId: 'lookDown' } } },
    ])).toThrow(/rig anchor/);
  });
});

describe('F11 — entry 3: stapled keys after the options object are dropped', () => {
  it('parses the first balanced object and ignores the tail', () => {
    const parsed = parseStudioEditOptions('{"patch":{"format":{"aspectRatio":"16:9"}}},"expectedBeatCount":9}');
    expect(parsed.healed).toBe(true);
    expect((parsed.options.patch as { format: { aspectRatio: string } }).format.aspectRatio).toBe('16:9');
  });
});

describe('F10 — entries 1+4: truncated EditBatch yields its complete statements', () => {
  const op = (operation: string, targets: string[], options: unknown) => `StudioEdit(${JSON.stringify(operation)}, ${JSON.stringify(targets)}, ${JSON.stringify(JSON.stringify(options))})`;
  const truncated = [
    'root = EditBatch([',
    op('patchProject', [], { patch: { format: { aspectRatio: '16:9' } } }) + ',',
    op('createBeat', [], { beat: { id: 'beat-2', role: 'premise', durationSec: 3.5, displayName: 'Notice', layers: [] } }) + ',',
    op('createBeat', [], { beat: { id: 'beat-3', role: 'mechanism', durationSec: 3, displayName: 'Curious', layers: [] } }) + ',',
    // Truncated mid-statement (the provider cut here):
    'StudioEdit("createBeat", [], "{\\"beat\\":{\\"id\\":\\"beat-4\\",\\"layers\\":[{\\"id\\":\\"beat-4-pool\\",\\"kind\\":\\"shape\\"',
  ].join('\n');

  it('extracts exactly the complete statements', () => {
    const statements = extractCompleteEditStatements(truncated);
    expect(statements).toHaveLength(3);
    expect(statements[1]).toContain('createBeat');
  });

  it('the salvaged batch compiles and grows the film', () => {
    const code = buildSalvageBatchCode(extractCompleteEditStatements(truncated));
    const compiled = compileOpenUILangToDoc({ rawModelOutput: code, baseDoc: blank(), isPatch: true });
    expect(compiled.ok).toBe(true);
    expect(compiled.doc?.beats.map((beat) => beat.id)).toEqual(['beat-1', 'beat-2', 'beat-3']);
    expect(compiled.doc?.format.aspectRatio).toBe('16:9');
  });
});
