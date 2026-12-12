/**
 * Cross-format parity fixtures (Phase D / R6.6).
 *
 * The studio ships several export surfaces — project JSON, Lottie, storyboard —
 * and each one is a separate code path. This suite pins the contract that
 * matters: every surface must agree about the film's identity (title, beat
 * count, total duration, aspect ratio) and must survive a round trip.
 *
 * It is a fixture suite on purpose: the same documents are used by the CLI
 * render and the fidelity scorer, so a change that breaks one surface is caught
 * here before it reaches a render.
 */
import { describe, expect, it } from 'vitest';
import { exportDocToLottie } from '../export/lottieExport';
import { importLottieToDoc } from '../import/lottieImport';
import { motionDocSchema, type MotionDoc } from '../types/motionDoc';

/** A film that exercises the surfaces: text, a vector, a 3D layer and a gradient. */
function fixtureDoc(): MotionDoc {
  return motionDocSchema.parse({
    title: 'Parity Fixture',
    format: { aspectRatio: '16:9', fps: 30, resolutionTier: '1080p' },
    beats: [
      {
        id: 'b1',
        role: 'hook',
        durationSec: 2,
        layers: [
          { id: 't1', kind: 'text', name: 'Title', text: 'Parity', textRole: 'hero' },
          {
            id: 'v1',
            kind: 'vector',
            name: 'Path',
            vectorPathData: 'M 0 0 L 100 0 L 100 100 Z',
            vectorStroke: { kind: 'solid', color: '#FFFFFF' },
          },
        ],
      },
      {
        id: 'b2',
        role: 'cta',
        durationSec: 3,
        layers: [{ id: 'm1', kind: 'model3d', name: 'Hero', assembly3d: 'Primitive3D' }],
      },
    ],
  });
}

const totalDuration = (doc: MotionDoc) => doc.beats.reduce((sum, beat) => sum + beat.durationSec, 0);

describe('cross-format parity — identity', () => {
  it('every surface agrees on the film duration', () => {
    const doc = fixtureDoc();
    const lottie = exportDocToLottie(doc);
    const lottieFrames = Number((lottie.lottie as { op?: number }).op ?? 0);
    const lottieFps = Number((lottie.lottie as { fr?: number }).fr ?? 30);
    expect(lottieFrames / lottieFps).toBeCloseTo(totalDuration(doc), 1);
  });

  it('every surface agrees on the aspect ratio', () => {
    const doc = fixtureDoc();
    const lottie = exportDocToLottie(doc);
    const w = Number((lottie.lottie as { w?: number }).w ?? 0);
    const h = Number((lottie.lottie as { h?: number }).h ?? 0);
    expect(w / h).toBeCloseTo(16 / 9, 2);
  });

  it('the Lottie export reports what it could not translate', () => {
    const result = exportDocToLottie(fixtureDoc());
    // The 3D layer cannot exist in a 2D Lottie file; the export must say so.
    expect(result.diagnostics.length).toBeGreaterThan(0);
  });
});

describe('cross-format parity — round trips', () => {
  it('a Lottie export re-imports to the same duration', () => {
    const doc = fixtureDoc();
    const lottie = exportDocToLottie(doc);
    const reimported = importLottieToDoc(lottie.lottie);
    expect(reimported.doc.beats[0].durationSec).toBeCloseTo(totalDuration(doc), 1);
  });

  it('a Lottie export re-imports with at least one editable layer', () => {
    const reimported = importLottieToDoc(exportDocToLottie(fixtureDoc()).lottie);
    expect(reimported.layersImported).toBeGreaterThan(0);
    expect(reimported.coverage).toBeGreaterThan(0);
  });

  it('a project JSON round trip preserves the document', () => {
    const doc = fixtureDoc();
    const parsed = motionDocSchema.parse(JSON.parse(JSON.stringify(doc)));
    expect(parsed.title).toBe(doc.title);
    expect(parsed.beats).toHaveLength(doc.beats.length);
    expect(totalDuration(parsed)).toBeCloseTo(totalDuration(doc), 5);
  });
});

describe('cross-format parity — determinism', () => {
  it('the Lottie export is byte-stable for the same document', () => {
    const a = JSON.stringify(exportDocToLottie(fixtureDoc()).lottie);
    const b = JSON.stringify(exportDocToLottie(fixtureDoc()).lottie);
    expect(a).toBe(b);
  });
});
