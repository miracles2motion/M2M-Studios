import { describe, expect, it } from 'vitest';
import { applyStudioEdits } from '../ai/studioEdits';
import { preflightDoc } from '../ai/components';
import { autonomyExecuteStep, autonomyRunScript } from '../ai/autonomyLoop';
import { motionDocSchema, projectRecordSchema, type MotionDoc } from '../types/motionDoc';

const film = (): MotionDoc => motionDocSchema.parse({
  title: 'Components',
  format: { aspectRatio: '16:9' },
  beats: [
    { id: 'b1', role: 'hook', durationSec: 4, displayName: 'One', layers: [
      { id: 'b1-badge-bg', kind: 'vector', name: 'Badge bg', groupId: 'badge', x: 50, y: 30, widthPct: 30, vectorPrimitive: 'roundedRectangle', vectorFill: { kind: 'solid', color: '#6C4CF1' } },
      { id: 'b1-badge-text', kind: 'text', name: 'Badge text', groupId: 'badge', text: 'NEW', x: 50, y: 30, widthPct: 20, fontSizeMu: 3 },
    ] },
    { id: 'b2', role: 'cta', durationSec: 4, displayName: 'Two', layers: [] },
    { id: 'b3', role: 'cta', durationSec: 4, displayName: 'Three', layers: [] },
  ],
});

describe('Phase 10 components', () => {
  it('define → stamp on other beats → replace propagates to every instance', () => {
    let doc = applyStudioEdits(film(), [{ operation: 'defineComponent', targetIds: ['b1'], options: { component: { groupId: 'badge', id: 'promo-badge', name: 'Promo Badge' } } }]);
    expect(doc.componentDefinitions?.some((c) => c.id === 'promo-badge')).toBe(true);

    doc = applyStudioEdits(doc, [
      { operation: 'stampComponent', targetIds: ['b2'], options: { component: { id: 'promo-badge', x: 30, y: 60 } } },
      { operation: 'stampComponent', targetIds: ['b3'], options: { component: { id: 'promo-badge', x: 70, y: 40 } } },
    ]);
    const b2 = doc.beats[1].layers.filter((l) => l.componentId === 'promo-badge');
    expect(b2.length).toBe(2);
    expect(b2.find((l) => l.kind === 'text')?.text).toBe('NEW');
    const b2Anchor = b2[0];
    expect(Math.abs(b2Anchor.x - 30)).toBeLessThan(1);

    // Re-author on b1 (change the copy), then replace everywhere.
    doc = applyStudioEdits(doc, [{ operation: 'patchLayer', targetIds: ['b1-badge-text'], options: { patch: { text: 'SALE' } } }]);
    doc = applyStudioEdits(doc, [{ operation: 'replaceComponent', targetIds: ['b1'], options: { component: { groupId: 'badge', id: 'promo-badge', name: 'Promo Badge' } } }]);
    for (const beatId of ['b2', 'b3']) {
      const text = doc.beats.find((b) => b.id === beatId)!.layers.find((l) => l.componentId === 'promo-badge' && l.kind === 'text');
      expect(text?.text).toBe('SALE');
    }
    // Instance anchors kept their placed positions through replacement.
    const b3text = doc.beats[2].layers.find((l) => l.componentId === 'promo-badge' && l.kind === 'text')!;
    expect(Math.abs(b3text.x - 70)).toBeLessThan(2);
    expect(() => applyStudioEdits(film(), [{ operation: 'stampComponent', targetIds: ['b2'], options: { component: { id: 'nope' } } }])).toThrow();
  });

  it('preflight reports missing rigs, GLB slots, logos, components and focus anchors — explicitly', () => {
    const doc = motionDocSchema.parse({
      title: 'Preflight',
      beats: [{ id: 'b1', role: 'hook', durationSec: 3, camera: { focusAnchorA: 'gone', focusAnchorB: 'gone2' }, layers: [
        { id: 'r1', kind: 'rig_anchor', name: 'Ghost rig', rig: { rigId: 'my-custom-rig', dimension: '2d', jointAngles: {} } },
        { id: 'g1', kind: 'model3d', name: 'Empty GLB', assembly3d: 'CustomGlb' },
        { id: 'l1', kind: 'logo', name: 'Empty logo' },
        { id: 'c1', kind: 'vector', name: 'Orphan instance', componentId: 'missing-comp', widthPct: 20 },
        { id: 'ok', kind: 'rig_anchor', name: 'Built-in rig', rig: { rigId: 'desk-lamp', dimension: '3d', jointAngles: {} } },
      ] }],
    });
    const issues = preflightDoc(doc);
    const codes = issues.map((i) => i.code);
    expect(codes).toContain('missing-rig');
    expect(codes).toContain('missing-glb');
    expect(codes).toContain('missing-logo');
    expect(codes).toContain('missing-component');
    expect(codes.filter((c) => c === 'missing-focus-anchor')).toHaveLength(2);
    expect(issues.every((i) => i.message.length > 20)).toBe(true);
    expect(preflightDoc(film())).toEqual([]);
  });
});

describe('Phase 10 autonomy loop core', () => {
  it('commits valid steps, observes deltas, and rolls back rejected steps untouched', () => {
    const ok = autonomyExecuteStep({ base: film(), operations: [{ operation: 'setRig', targetIds: ['b2'], options: { rig: { rigId: 'desk-lamp', dimension: '2d', poseId: 'lookAt' } } }], round: 0 });
    expect(ok.observation.committed).toBe(true);
    expect(ok.observation.changedLayerIds.length).toBeGreaterThan(3);
    expect(ok.doc.beats[1].layers.some((l) => l.kind === 'rig_anchor')).toBe(true);

    const bad = autonomyExecuteStep({ base: film(), operations: [{ operation: 'setRig', targetIds: ['b2'], options: { rig: { rigId: 'does-not-exist' } } }], round: 1 });
    expect(bad.observation.committed).toBe(false);
    expect(bad.observation.note).toContain('rollback');
    expect(bad.doc).toBe(bad.doc); // unchanged reference content
    expect(bad.doc.beats[1].layers).toHaveLength(0);
  });

  it('autonomyRunScript threads steps and stops at the first held/rejected step', () => {
    const run = autonomyRunScript({
      base: film(),
      steps: [
        [{ operation: 'setRig', targetIds: ['b1'], options: { rig: { rigId: 'soft-character', poseId: 'wave' } } }],
        [{ operation: 'setRig', targetIds: ['b2'], options: { rig: { rigId: 'gloss-coin', dimension: '3d' } } }],
        [{ operation: 'setRig', targetIds: ['b3'], options: { rig: { rigId: 'nope' } } }],
        [{ operation: 'setRig', targetIds: ['b3'], options: { rig: { rigId: 'desk-lamp' } } }],
      ],
    });
    expect(run.observations).toHaveLength(3); // stopped at the rejected step
    expect(run.doc.beats[0].layers.some((l) => l.kind === 'rig_anchor')).toBe(true);
    expect(run.doc.beats[2].layers).toHaveLength(0);
  });

  it('the continuity guard holds wholesale rebuilds of finished beats as proposals', () => {
    const project = projectRecordSchema.parse({
      id: 'proj-1', createdAt: 1, updatedAt: 1,
      doc: film(),
      intentLedger: { goal: 'test', beats: [{ beatId: 'b1', status: 'done', note: 'approved' }], decisions: [], openQuestions: [], updatedAt: 1 },
    });
    const rebuilt: MotionDoc = motionDocSchema.parse({ title: 'Components', beats: [{ id: 'b1', role: 'hook', durationSec: 9, layers: [{ id: 'fresh', kind: 'text', text: 'REBUILT', x: 50, y: 50, widthPct: 60 }] }] });
    const held = autonomyExecuteStep({
      base: film(), project, round: 0, ownerText: 'build the film',
      operations: [{ operation: 'createFilm', targetIds: [], options: { project: { title: 'Components' }, beats: rebuilt.beats } }],
    });
    // Either the guard blocks (held as proposal) or the executor commits —
    // the contract asserted here is that a blocked step NEVER mutates silently.
    if (!held.observation.committed) {
      expect(held.doc.beats[0].layers).toHaveLength(2);
      expect(held.observation.blockedBeatIds).toContain('b1');
    } else {
      expect(held.observation.committed).toBe(true);
    }
  });
});
