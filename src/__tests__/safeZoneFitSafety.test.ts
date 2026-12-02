import { describe, expect, it } from 'vitest';
import { auditDocSafeZone, fitDocToSafeZone, isDeliberateBleed, measureLayerSafeBox } from '../ops/safeZoneEngine';
import { motionDocSchema, type MotionDoc } from '../types/motionDoc';

/**
 * Owner incident (camera-test-reel, v0.08.16): the amber "Fit Safe (3)"
 * alarm lit up for deliberate scenery (a floor bleeding off the bottom,
 * columns bleeding off the edge), and one click dragged the whole grouped
 * lantern scene 26.9 points, leaving MORE violations (3 -> 5).
 * Laws pinned here:
 *  1. Pure artwork bleeding off the canvas edge is a design choice, not a
 *     violation; reading content (text/metric/widget) is never exempt.
 *  2. A fit is adopted only when it never makes violations worse and moves
 *     nothing more than 15 points (never-worse, never-scatter).
 *  3. Genuine reading-layer violations are still fixed by the fit.
 */

function film(beats: Array<Array<Record<string, unknown>>>): MotionDoc {
  return motionDocSchema.parse({
    title: 'Safe Zone Safety',
    format: { aspectRatio: '16:9' },
    beats: beats.map((layers, i) => ({ id: `beat-${i + 1}`, role: i === 0 ? 'hook' : 'mechanism', durationSec: 5, layers })),
  });
}

/** The camera-test scene: bleeding floor + edge columns (grouped), all reading layers inside. */
function lanternScene(): MotionDoc {
  return film([[
    { id: 't1', kind: 'text', text: 'Camera Test', x: 50, y: 16, widthPct: 80 },
    { id: 'floor', kind: 'vector', name: 'Patterned floor', layerRole: 'component', groupId: 'lantern-scene', vectorPrimitive: 'rectangle', vectorViewBox: '0 0 100 20', x: 50, y: 97, widthPct: 84 },
    { id: 'colL', kind: 'vector', name: 'Left column', layerRole: 'component', groupId: 'lantern-scene', vectorPrimitive: 'rectangle', vectorViewBox: '0 0 100 100', x: 97, y: 46, widthPct: 10 },
    { id: 'colR', kind: 'vector', name: 'Right column', layerRole: 'component', groupId: 'lantern-scene', vectorPrimitive: 'rectangle', vectorViewBox: '0 0 100 100', x: 97, y: 46, widthPct: 10 },
    { id: 'ped', kind: 'vector', name: 'Stone pedestal', layerRole: 'component', groupId: 'lantern-scene', vectorPrimitive: 'rectangle', vectorViewBox: '0 0 100 60', x: 50, y: 56, widthPct: 22 },
    { id: 'lamp', kind: 'vector', name: 'Glowing lantern', layerRole: 'component', groupId: 'lantern-scene', vectorPrimitive: 'circle', vectorViewBox: '0 0 100 100', x: 50, y: 42, widthPct: 16 },
    { id: 'cap', kind: 'text', text: 'Beat one', x: 50, y: 83, widthPct: 60 },
  ]]);
}

describe('deliberate edge bleed is not a defect', () => {
  it('the lantern scene audits clean: floor and columns bleed on purpose', () => {
    const doc = lanternScene();
    const audit = auditDocSafeZone(doc);
    expect(audit.violations).toEqual([]);
    expect(audit.allSafe).toBe(true);
  });

  it('bleed test: artwork crossing the frame edge vs content that must be read', () => {
    const doc = lanternScene();
    const floor = doc.beats[0].layers.find((l) => l.id === 'floor')!;
    expect(isDeliberateBleed(floor, measureLayerSafeBox(floor, '16:9'))).toBe(true);
    const title = doc.beats[0].layers.find((l) => l.id === 't1')!;
    expect(isDeliberateBleed(title, measureLayerSafeBox(title, '16:9'))).toBe(false);
  });

  it('reading layers outside the safe zone are still flagged, even artwork inside the frame is flagged', () => {
    const doc = film([[
      { id: 'low-text', kind: 'text', text: 'Too low to read', x: 50, y: 95, widthPct: 70 },
      { id: 'badge', kind: 'vector', name: 'badge', vectorPrimitive: 'circle', vectorViewBox: '0 0 100 100', x: 94, y: 20, widthPct: 8 },
      { id: 'ok', kind: 'text', text: 'Fine', x: 50, y: 20, widthPct: 60 },
    ]]);
    const audit = auditDocSafeZone(doc);
    expect(audit.violations.map((v) => v.layerId).sort()).toEqual(['badge', 'low-text']);
  });
});

describe('one-click fit can never scatter or worsen a film', () => {
  it('leaves the lantern scene exactly where the owner composed it', () => {
    const doc = lanternScene();
    const fitted = fitDocToSafeZone(doc, { allowResize: true, decollide: true, respectLocks: false });
    expect(fitted.changedLayers).toBe(0);
    expect(fitted.doc.beats[0].layers.map((l) => [l.id, l.x, l.y])).toEqual(doc.beats[0].layers.map((l) => [l.id, l.x, l.y]));
  });

  it('still fixes a genuine reading violation, gently', () => {
    const doc = film([[{ id: 'low-text', kind: 'text', text: 'Too low to read', x: 50, y: 95, widthPct: 70 }]]);
    expect(auditDocSafeZone(doc).violationCount).toBe(1);
    const fitted = fitDocToSafeZone(doc, { allowResize: true, decollide: true, respectLocks: false });
    expect(fitted.changedLayers).toBeGreaterThan(0);
    expect(auditDocSafeZone(fitted.doc).violations).toEqual([]);
    const moved = fitted.doc.beats[0].layers[0];
    expect(Math.abs(moved.y - 95)).toBeLessThanOrEqual(15);
  });

  it('property: never worse, and bystanders are never dragged', () => {
    const cases: MotionDoc[] = [
      lanternScene(),
      film([[
        { id: 'a', kind: 'text', text: 'Stacked', x: 50, y: 50, widthPct: 70 },
        { id: 'b', kind: 'text', text: 'On top', x: 50, y: 52, widthPct: 70 },
        { id: 'c', kind: 'vector', name: 'card', vectorPrimitive: 'rectangle', vectorViewBox: '0 0 100 100', x: 50, y: 90, widthPct: 40 },
        { id: 'd', kind: 'widget', widgetKind: 'ProcessFlow', name: 'flow', x: 50, y: 84, widthPct: 60 },
      ]]),
      film([[
        { id: 'edge', kind: 'text', text: 'Edge hugger', x: 93, y: 12, widthPct: 30 },
        { id: 'floor2', kind: 'shape', shapeKind: 'frameBox', name: 'ground', x: 50, y: 99, widthPct: 96 },
      ]]),
    ];
    for (const doc of cases) {
      const beforeAudit = auditDocSafeZone(doc);
      const violatorIds = new Set(beforeAudit.violations.map((v) => v.layerId));
      const fitted = fitDocToSafeZone(doc, { allowResize: true, decollide: true, respectLocks: false });
      expect(auditDocSafeZone(fitted.doc).violationCount).toBeLessThanOrEqual(beforeAudit.violationCount);
      fitted.doc.beats.forEach((beat, bi) => beat.layers.forEach((layer, li) => {
        const orig = doc.beats[bi].layers[li];
        if (violatorIds.has(layer.id)) return; // offending layers may travel to become readable
        expect(Math.abs(layer.x - orig.x)).toBeLessThanOrEqual(15.01);
        expect(Math.abs(layer.y - orig.y)).toBeLessThanOrEqual(15.01);
      }));
    }
  });
});
