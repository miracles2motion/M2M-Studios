/**
 * Ink-Story-Shorts Phase 6 — `docs/examples/ink-short-s01.json` proof:
 * imports cleanly through the real import path, runs 9.6s @ 24fps vertical
 * with a GOLDEN_SUN profile, and round-trips its synchronized caption
 * layers exactly as the builder emits them (zero doc-code drift).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeEffectivePlaybackDurationSec } from '../audio/eventsBus';
import { importProjectJson } from '../export/projectJson';
import { buildInkCaptionLayers } from '../text/inkCaptionPreset';
import { motionDocSchema, type WordTimingEntry } from '../types/motionDoc';

const EXAMPLE_PATH = resolve(__dirname, '../../docs/examples/ink-short-s01.json');
const readExample = () => JSON.parse(readFileSync(EXAMPLE_PATH, 'utf8')) as Record<string, unknown>;

describe('ink-short-s01 example project', () => {
  it('imports through the real project import path without healing', () => {
    const text = readFileSync(EXAMPLE_PATH, 'utf8');
    const record = importProjectJson(text);
    const doc = record.doc;

    expect(doc.title).toBe('Ink Short — Golden Street');
    expect(doc.format.aspectRatio).toBe('9:16');
    expect(doc.format.fps).toBe(24);
    expect(doc.inkShortProfile?.palette).toBe('GOLDEN_SUN');
    expect(doc.inkShortProfile?.targetLufs).toBe(-16);
    expect(doc.inkShortProfile?.preserveFlatColor).toBe(true);

    expect(doc.beats).toHaveLength(5);
    for (const beat of doc.beats) {
      const actor = beat.layers.find((l) => l.kind === 'rig_anchor');
      expect(actor?.cutoutRig?.manifestUrl).toBe('/assets/character/manifest.json');
      expect(actor?.faceRig?.visemeMode).toBe('wordTimed');
      expect((actor?.faceRig?.wordTimings ?? []).length).toBeGreaterThan(0);
      expect(beat.camera?.movePreset).toBeTruthy();
    }
    expect(doc.beats.map((b) => b.camera?.movePreset)).toEqual([
      'LOW_HERO_SYMMETRIC',
      'PUSH_INTO',
      'ORBIT',
      'TOPDOWN_GRAPHIC',
      'FACE_PUSH_TO_EXTREME',
    ]);
  });

  it('runs exactly 9.6 seconds at the authored 1080 master', () => {
    const doc = importProjectJson(readFileSync(EXAMPLE_PATH, 'utf8')).doc;
    expect(computeEffectivePlaybackDurationSec(doc)).toBeCloseTo(9.6, 5);
  });

  it('carries 22 timed words in 7 caption chunks (<=4 words each)', () => {
    const doc = importProjectJson(readFileSync(EXAMPLE_PATH, 'utf8')).doc;
    const allWords: WordTimingEntry[] = [];
    let chunkCount = 0;
    for (const beat of doc.beats) {
      const actor = beat.layers.find((l) => l.kind === 'rig_anchor');
      allWords.push(...(actor?.faceRig?.wordTimings ?? []));
      for (const layer of beat.layers) {
        if (layer.kind !== 'text') continue;
        chunkCount += 1;
        expect((layer.text ?? '').split(' ').filter(Boolean).length).toBeLessThanOrEqual(4);
        expect(layer.textRole).toBe('caption');
        expect(layer.textStrokeHex).toBe('#0B0B0B');
        expect(layer.textStrokePx).toBe(6);
      }
    }
    expect(allWords).toHaveLength(22);
    expect(chunkCount).toBe(7);
  });

  it('caption layers match buildInkCaptionLayers output exactly', () => {
    const doc = importProjectJson(readFileSync(EXAMPLE_PATH, 'utf8')).doc;
    for (const beat of doc.beats) {
      const actor = beat.layers.find((l) => l.kind === 'rig_anchor');
      const expected = buildInkCaptionLayers(actor?.faceRig?.wordTimings ?? [], {
        profile: doc.inkShortProfile,
      });
      const actual = beat.layers.filter((l) => l.kind === 'text');
      expect(actual.map((l) => l.text)).toEqual(expected.map((l) => l.text));
      expect(actual.map((l) => l.inSec)).toEqual(expected.map((l) => l.inSec));
      expect(actual.map((l) => l.outSec)).toEqual(expected.map((l) => l.outSec));
      const actualMu = actual.map((l) => l.fontSizeMu ?? 0);
      const expectedMu = expected.map((l) => l.fontSizeMu ?? 0);
      expect(actualMu).toHaveLength(expectedMu.length);
      actualMu.forEach((m, i) => expect(m).toBeCloseTo(expectedMu[i], 6));
      expect(actual.map((l) => l.customColor)).toEqual(expected.map((l) => l.customColor));
    }
  });

  it('the raw example file itself satisfies the canonical MotionDoc schema', () => {
    const result = motionDocSchema.safeParse(readExample());
    expect(result.success, result.success ? '' : JSON.stringify(result.error?.issues?.slice(0, 3))).toBe(true);
  });
});
