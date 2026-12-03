import { describe, expect, it } from 'vitest';
import { expandRigAnchors, importProjectJson } from '../export/projectJson';
import { motionDocSchema } from '../types/motionDoc';

function docWithAnchor(rig: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return motionDocSchema.parse({
    title: 'Rig Access Test',
    beats: [
      {
        id: 'beat-1',
        role: 'hook',
        durationSec: 4,
        layers: [
          { id: 'b1-title', kind: 'text', text: 'Meet Pip.', textRole: 'hero', x: 50, y: 24, widthPct: 80, align: 'center' },
          { id: 'b1-pip', kind: 'rig_anchor', name: 'Pip', x: 50, y: 62, widthPct: 30, z: 8, rig },
        ],
      },
    ],
    ...extra,
  });
}

describe('external-author rig access at import', () => {
  it('expands a bare built-in rig_anchor into stamped, renderable layers', () => {
    const text = JSON.stringify(docWithAnchor({ rigId: 'soft-character', dimension: '2d', poseId: 'wave', clipId: 'sway' }));
    const doc = importProjectJson(text).doc;
    const layers = doc.beats[0].layers;
    const parts = layers.filter((l) => l.kind === 'rig_part');
    const joints = layers.filter((l) => l.kind === 'rig_joint');
    expect(parts.length).toBeGreaterThan(5);
    expect(joints.length).toBeGreaterThan(3);
    expect(parts.every((l) => l.groupId === 'rig:soft-character')).toBe(true);
    expect(new Set(layers.map((l) => l.id)).size).toBe(layers.length);
    // The hero text survives next to the character.
    expect(layers.some((l) => l.id === 'b1-title')).toBe(true);
    // Authored anchor placement survives the stamp.
    const anchor = layers.find((l) => l.kind === 'rig_anchor');
    expect(anchor?.x).toBe(50);
    expect(anchor?.y).toBe(62);
    expect(anchor?.rig?.poseId).toBe('wave');
  });

  it('is idempotent: an already-stamped rig is not re-stamped', () => {
    const once = importProjectJson(JSON.stringify(docWithAnchor({ rigId: 'desk-lamp', dimension: '2d' }))).doc;
    const twice = expandRigAnchors(once);
    expect(twice.beats[0].layers.length).toBe(once.beats[0].layers.length);
  });

  it('expands anchors for doc-defined custom rigs', () => {
    const doc = docWithAnchor(
      { rigId: 'my-bot', dimension: '2d' },
      {
        rigDefinitions: [
          {
            id: 'my-bot',
            name: 'My Bot',
            kind: 'object',
            joints: [{ id: 'root' }, { id: 'arm', parentId: 'root', restX: 20, restY: -10 }],
            parts: [{ id: 'bodyPart', jointId: 'root', shape2d: 'roundedRectangle', sizePct: 80 }],
          },
        ],
      }
    );
    const imported = importProjectJson(JSON.stringify(doc)).doc;
    expect(imported.beats[0].layers.some((l) => l.kind === 'rig_part')).toBe(true);
  });

  it('leaves unknown rigs untouched for preflight to report', () => {
    const doc = importProjectJson(JSON.stringify(docWithAnchor({ rigId: 'no-such-rig', dimension: '2d' }))).doc;
    expect(doc.beats[0].layers.some((l) => l.kind === 'rig_anchor')).toBe(true);
    expect(doc.beats[0].layers.some((l) => l.kind === 'rig_part')).toBe(false);
  });
});
