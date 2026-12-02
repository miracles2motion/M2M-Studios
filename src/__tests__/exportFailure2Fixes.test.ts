import { describe, expect, it } from 'vitest';
import { decideDurationAction } from '../ai/buildSalvage';
import { dealBriefMascot } from '../ai/creativeBrief';
import { isRetryableProviderError } from '../ai/continuity';
import { healOptionsJsonText, normalizeBeatDialect, normalizeLayerDialect, parseStudioEditOptions } from '../ai/studioEdits';
import { compileOpenUILangToDoc } from '../openui/motionStageLibrary';
import { motionDocSchema, type MotionDoc } from '../types/motionDoc';

/**
 * Regression suite for the v0.08.00 export diagnosis
 * ("EXPORT FAILURE DIAGNOSIS 2 - v0.08.00 Wisp Attempts.md"):
 * five provider calls, zero commits. F4 tolerant options parsing (entry 0:
 * doubled-quote JSON), F5 failover parity (entry 1: proxy-wrapped 503),
 * F6 invisible-burn truncations (entry 2), F7 flat-camera dialect (entry 3),
 * F8 correction-round scoping + partial-commit duration decisions (entry 4),
 * plus the brief mascot named "Untitled".
 */

const film = (durations: number[]): MotionDoc => motionDocSchema.parse({
  title: 'Wisp',
  format: { aspectRatio: '16:9' },
  beats: durations.map((durationSec, i) => ({
    id: `b${i + 1}`,
    role: i === durations.length - 1 ? 'cta' : i === 0 ? 'hook' : 'mechanism',
    durationSec,
    displayName: `Beat ${i + 1}`,
    layers: [],
  })),
});

describe('F4 — entry 0: doubled-quote options JSON (Gemini createFilm)', () => {
  it('heals the exact entry-0 slip and keeps the value', () => {
    const broken = '{"text":"Call yours Captain",""fontSizeMu":4.2,"align":"center"}';
    const parsed = parseStudioEditOptions(broken);
    expect(parsed.healed).toBe(true);
    expect(parsed.options.fontSizeMu).toBe(4.2);
    expect(parsed.options.text).toBe('Call yours Captain');
  });

  it('heals trailing commas and truncated tails; strict JSON stays unhealed-flagged', () => {
    expect(parseStudioEditOptions('{"a":1,}').options).toEqual({ a: 1 });
    expect(parseStudioEditOptions('{"beats":[{"id":"b1"').options.beats[0].id).toBe('b1');
    const strict = parseStudioEditOptions('{"a":1}');
    expect(strict.healed).toBe(false);
    expect(strict.options).toEqual({ a: 1 });
    expect(healOptionsJsonText('{"a":"x"')).toBe('{"a":"x"}');
  });

  it('still rejects genuinely unparseable options', () => {
    expect(() => parseStudioEditOptions('{not json at all')).toThrow(/could not be repaired/);
  });

  it('heals the entry-0 customColor dialect (customHex survives dialect normalization)', () => {
    const layer = normalizeLayerDialect({
      id: 't1', kind: 'text', name: 'T', text: 'Hi', x: 50, y: 50, widthPct: 60,
      customColor: { colorTone: 'custom', customHex: '#FFF8EC' },
    }) as Record<string, unknown>;
    expect(layer.colorTone).toBe('custom');
    expect(layer.customColor).toBe('#FFF8EC');
  });
});

describe('F5/F6 — entries 1+2: failover parity and invisible burns', () => {
  it('treats a proxy-wrapped 503 (numeric-string code) as failover-eligible', () => {
    expect(isRetryableProviderError({ ok: false, httpStatus: 200, error: { code: '503', message: 'This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.' } })).toBe(true);
    expect(isRetryableProviderError({ ok: false, httpStatus: 200, error: { code: 'upstream', message: 'high demand' } })).toBe(true);
  });

  it('keeps genuine non-retryable failures non-retryable', () => {
    expect(isRetryableProviderError({ ok: false, httpStatus: 400, error: { code: 'invalid_request', message: 'Bad model name' } })).toBe(false);
    expect(isRetryableProviderError({ ok: true })).toBe(false);
  });
});

describe('F7 — entry 3: flat camera keys fold into the canonical camera object', () => {
  it('maps cameraPreset/cameraMove/focalLengthMm without rejected keys', () => {
    const beat = normalizeBeatDialect({
      id: 'beat-1', role: 'mechanism', durationSec: 3, name: 'Captain',
      cameraPreset: 'frontClean', cameraMove: 'pushIn', focalLengthMm: 35,
    }) as Record<string, any>;
    expect(beat.displayName).toBe('Captain');
    expect(beat.cameraPreset).toBeUndefined();
    expect(beat.cameraMove).toBeUndefined();
    expect(beat.focalLengthMm).toBeUndefined();
    expect(beat.camera.preset).toBe('frontClean');
    expect(beat.camera.move).toBe('pushIn');
    expect(beat.camera.focalLengthMm).toBe(35);
  });

  it('preserves an explicit nested camera and does not clobber its preset', () => {
    const beat = normalizeBeatDialect({ id: 'b', role: 'hook', durationSec: 2, camera: { preset: 'orbitSweep' }, cameraMove: 'panLeft' }) as Record<string, any>;
    expect(beat.camera.preset).toBe('orbitSweep');
    expect(beat.camera.move).toBe('panLeft');
  });

  it('clamps focalLengthMm into the schema range', () => {
    const beat = normalizeBeatDialect({ id: 'b', role: 'hook', durationSec: 2, focalLengthMm: 500 }) as Record<string, any>;
    expect(beat.camera.focalLengthMm).toBe(200);
  });
});

describe('F8 — entry 4: duration decisions commit partials, rescale completes', () => {
  it('commits and continues the exact entry-4 case (3s, 1 beat, chunked, unrescalable)', () => {
    const doc = film([3]);
    const decision = decideDurationAction({ totalSec: 3, targetSec: 32, beats: 1, chunked: true, canRescale: false });
    expect(decision.action).toBe('commit-and-continue');
    expect(doc.beats).toHaveLength(1);
  });

  it('rescales a complete-looking film that is merely short of target', () => {
    const decision = decideDurationAction({ totalSec: 29.5, targetSec: 32, beats: 12, chunked: false, canRescale: true });
    expect(decision.action).toBe('rescale');
  });

  it('only rejects a complete film that also cannot be rescaled', () => {
    // A single full-length beat asked to become 40s: at/above the 75% partial
    // threshold, not chunked, and 1 beat tops out at 30s — nothing left to do
    // but say so plainly. (31s of 90s, by contrast, is a partial build and
    // commits-and-continues.)
    const decision = decideDurationAction({ totalSec: 30, targetSec: 40, beats: 1, chunked: false, canRescale: false });
    expect(decision.action).toBe('reject');
    expect(decideDurationAction({ totalSec: 31, targetSec: 90, beats: 2, chunked: false, canRescale: false }).action).toBe('commit-and-continue');
  });

  it('hits met for exact totals', () => {
    expect(decideDurationAction({ totalSec: 32, targetSec: 32, beats: 8, chunked: false, canRescale: false }).action).toBe('met');
  });
});

describe('F4 end-to-end — entry 0 batch compiles through the OpenUI path', () => {
  it('a createFilm whose options carry the doubled quote commits, disclosed as healed', () => {
    const base = motionDocSchema.parse({ title: 'Untitled Motion Film', format: { aspectRatio: '9:16' }, beats: [{ id: 'beat-1', role: 'hook', durationSec: 3, displayName: 'Intro', layers: [] }] });
    // The exact slip from export (9) entry 0, embedded in the options string.
    const optionsText = '{"project":{"format":{"aspectRatio":"16:9"}},"beats":[{"id":"b1","role":"hook","durationSec":3,"displayName":"Hook","voiceoverLine":"Meet Wisp.","layers":[{"id":"captain-text","kind":"text","name":"Captain Text","x":50,"y":25,"widthPct":60,"heightPct":15,"text":"Call yours Captain",""fontSizeMu":4.2,"align":"center"}]}]}';
    const code = `edit = StudioEdit("createFilm", [], ${JSON.stringify(optionsText)})\nroot = EditBatch([edit])`;
    const compiled = compileOpenUILangToDoc({ rawModelOutput: code, baseDoc: base, isPatch: true });
    expect(compiled.ok).toBe(true);
    expect(compiled.telemetry.autoHealed).toContain('createFilm');
    expect(compiled.doc?.beats).toHaveLength(1);
    expect(compiled.doc?.beats[0].layers[0].text).toBe('Call yours Captain');
    expect(compiled.doc?.format.aspectRatio).toBe('16:9');
  });
});

describe('brief — mascot is never named after an untitled project', () => {
  const palette = { accent: '#7A5CFF', secondary: '#FF6B4A', ink: '#1A2E35', paper: '#FFF8EC', stage: '#14100D' };
  it('falls back to Buddy for "Untitled Motion Film"', () => {
    const mascot = dealBriefMascot('Use the dealt mascot the studio provided', palette, 'Untitled Motion Film');
    expect(mascot?.name).toBe('Buddy');
  });
  it('still takes a real product title', () => {
    const mascot = dealBriefMascot('Use the dealt mascot the studio provided', palette, 'Wisp Motion Film');
    expect(mascot?.name).toBe('Wisp');
  });
  it('still casts nothing without an explicit character request', () => {
    expect(dealBriefMascot('Wisp is your pocket AI assistant agent', palette, 'Wisp')).toBeUndefined();
  });
});
