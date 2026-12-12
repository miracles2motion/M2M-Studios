import { describe, expect, it } from 'vitest';
import { importLottieToDoc, looksLikeLottie } from '../import/lottieImport';

/** A minimal but realistic Lottie animation: one text layer and one shape layer. */
const SAMPLE = {
  v: '5.7.4',
  fr: 30,
  ip: 0,
  op: 90,
  w: 1920,
  h: 1080,
  nm: 'Sample',
  layers: [
    {
      ty: 5,
      nm: 'Headline',
      ip: 0,
      op: 90,
      ks: {
        o: { a: 0, k: 100 },
        r: { a: 0, k: 0 },
        p: { a: 0, k: [960, 540] },
        s: { a: 0, k: [100, 100] },
      },
      t: { d: { k: [{ s: { t: 'Hello Lottie' } }] } },
    },
    {
      ty: 4,
      nm: 'Panel',
      ip: 0,
      op: 90,
      ks: {
        o: { a: 0, k: 80 },
        r: { a: 0, k: 15 },
        p: { a: 0, k: [480, 270] },
        s: { a: 0, k: [50, 50] },
      },
      shapes: [],
    },
  ],
};

describe('lottieImport — detection', () => {
  it('recognises a Lottie animation', () => {
    expect(looksLikeLottie(SAMPLE)).toBe(true);
  });

  it('rejects a plain project JSON', () => {
    expect(looksLikeLottie({ title: 'film', beats: [] })).toBe(false);
  });
});

describe('lottieImport — conversion', () => {
  it('produces a one-beat project with the right duration and fps', () => {
    const { doc } = importLottieToDoc(SAMPLE);
    expect(doc.beats).toHaveLength(1);
    expect(doc.beats[0].durationSec).toBeCloseTo(3, 5);
    expect(doc.format.fps).toBe(30);
    expect(doc.format.aspectRatio).toBe('16:9');
  });

  it('converts a text layer with its string', () => {
    const { doc } = importLottieToDoc(SAMPLE);
    const text = doc.beats[0].layers.find((layer) => layer.kind === 'text');
    expect(text?.text).toBe('Hello Lottie');
  });

  it('converts absolute pixels into centre-relative percentages', () => {
    const { doc } = importLottieToDoc(SAMPLE);
    const text = doc.beats[0].layers.find((layer) => layer.kind === 'text')!;
    expect(text.x).toBeCloseTo(50, 1);
    expect(text.y).toBeCloseTo(50, 1);
  });

  it('carries rotation and opacity across', () => {
    const { doc } = importLottieToDoc(SAMPLE);
    const panel = doc.beats[0].layers.find((layer) => layer.name === 'Panel')!;
    expect(panel.rotationDeg).toBeCloseTo(15, 5);
    expect(panel.opacity).toBeCloseTo(0.8, 5);
  });

  it('reports coverage and what it could not translate', () => {
    const result = importLottieToDoc(SAMPLE);
    expect(result.layersImported).toBe(2);
    expect(result.coverage).toBe(1);
    // The shape tree is not translated, and the import says so rather than pretending.
    expect(result.diagnostics.some((d) => d.layer === 'Panel')).toBe(true);
  });

  it('uses the composition name as the project title', () => {
    expect(importLottieToDoc(SAMPLE).doc.title).toBe('Sample');
  });
});

describe('lottieImport — refusal', () => {
  it('refuses JSON that is not a Lottie animation', () => {
    expect(() => importLottieToDoc({ title: 'film' })).toThrow(/not a Lottie animation/);
  });

  it('refuses a Lottie with nothing importable rather than opening an empty project', () => {
    const empty = { fr: 30, ip: 0, op: 30, w: 100, h: 100, layers: [{ ty: 0, nm: 'Precomp' }] };
    expect(() => importLottieToDoc(empty)).toThrow(/Nothing was created/);
  });
});
