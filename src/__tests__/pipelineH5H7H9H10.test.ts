import { describe, expect, it } from 'vitest';
import { motionDocSchema } from '../types/motionDoc';
import { draftCreativeBrief } from '../ai/creativeBrief';
import { applyStudioEdits } from '../ai/studioEdits';

const baseDoc = () => motionDocSchema.parse({ version: 1, title: 'T', format: { aspectRatio: '9:16', fps: 30 },
  beats: [{ id: 'b1', durationSec: 3, layers: [{ id: 'keep', kind: 'shape', name: 'anchor' }] }] });

describe('H5 taste skill seeds brief', () => {
  it('swiss-brutalist-grid doc drafts a non-general brief with thesis seed', () => {
    const doc = motionDocSchema.parse({ version: 1, title: 'T', tasteSkillId: 'swiss-brutalist-grid',
      format: { aspectRatio: '9:16', fps: 30 }, beats: [{ id: 'b1', durationSec: 2, layers: [] }] });
    const brief = draftCreativeBrief(doc);
    expect(brief.visualThesis.length).toBeGreaterThan(0);
    expect(brief.visualThesis).toContain('Swiss');
  });
  it('no taste skill keeps legacy general start', () => {
    const brief = draftCreativeBrief(baseDoc());
    expect(brief.skillPackId).toBe('general-craft');
  });
});

describe('H7 per-layer heal-then-drop', () => {
  it('one invalid layer is dropped with disclosure; valid layers commit', () => {
    const notes: string[] = [];
    const out = applyStudioEdits(baseDoc(), [{
      operation: 'patchBeat', targetIds: ['b1'],
      options: { patch: { layers: [
        { id: 'good-1', kind: 'text', name: 'T', text: 'Hello', widthPct: 60 },
        { id: 'bad-1', kind: 'not-a-kind', name: 'Broken' },
        { id: 'good-2', kind: 'shape', name: 'Card', widthPct: 40 },
      ] } },
    }], undefined, notes);
    const ids = out.beats[0].layers.map((l) => l.id);
    expect(ids).toContain('good-1'); expect(ids).toContain('good-2');
    expect(ids).not.toContain('bad-1');
    expect(notes.some((n) => n.includes('Dropped invalid layer'))).toBe(true);
  });
});

import { formatRecentManualEdits } from '../ai/coDirectorBrain';
describe('Diff awareness: manual editor edits reach the director', () => {
  it('lists user/system ops, excludes agent ops, empty when none', () => {
    const proj = { opLog: [
      { id: '1', at: 1, source: 'agent', action: 'x', summary: 'Agent built beat', qaScoreAfter: 80 },
      { id: '2', at: 2, source: 'user', action: 'move_layer', summary: 'Moved title layer', qaScoreAfter: 91 },
    ] } as never;
    const text = formatRecentManualEdits(proj);
    expect(text).toContain('Moved title layer');
    expect(text).not.toContain('Agent built beat');
    expect(formatRecentManualEdits({ opLog: [] } as never)).toBe('');
  });
});
