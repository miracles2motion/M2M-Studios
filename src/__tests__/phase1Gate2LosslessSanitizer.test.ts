/**
 * Phase 1 Gate 2 — Lossless Sanitizer (spec Part 10).
 *
 * Stress payload: radiusPx 999 circles, vectorCornerRadius 120,
 * heightScale 60, unknown componentRef, "APPROVE TO BUILD" copy leaks.
 * Assert: 0 silent layer deletions, circles become vectorPrimitive "circle"
 * (never roundedRectangle), unknown componentRef surfaces cleanly, and
 * Plan-UI copy leaks are blocked.
 */
import { describe, expect, it } from 'vitest';
import {
  findPlanUiCopyLeaks,
  losslessSanitizeDoc,
  losslessSanitizeLayer,
  resolveComponentRefStrict,
  scrubPlanUiCopy,
} from '../layout/sanitizer';
import { getSkillById } from '../marketplace/tasteSkillsRegistry';
import { motionDocSchema, type MotionDoc, type StageLayer } from '../types/motionDoc';

const skill = getSkillById('swiss-brutalist-grid')!;

function stressRawDoc(): Record<string, unknown> {
  return {
    title: 'Gate 2 — stress payload',
    format: { aspectRatio: '16:9' },
    tasteSkillId: skill.id,
    beats: [
      {
        id: 's1',
        displayName: 'stress',
        role: 'premise',
        voiceoverLine: 'APPROVE TO BUILD the next section now',
        headline: 'END OF PLAN — approve this plan',
        layers: [
          // Circular intent on a square box → must become a native circle.
          { id: 'circle-box', kind: 'shape', name: 'circle box', x: 30, y: 40, widthPct: 20, heightScale: 1, boxStyle: { radiusPx: 999, fill: '#FF0055' }, z: 1 },
          // Rounded box with oversized corner radius on a square → circle.
          { id: 'rounded-huge', kind: 'shape', name: 'rounded', x: 60, y: 40, widthPct: 18, heightScale: 1, boxStyle: { radiusPx: 800, fill: '#00FFAA' }, z: 2 },
          // Oversized vector corner radius on a square → circle.
          { id: 'vector-corner', kind: 'vector', name: 'v corner', vectorPrimitive: 'roundedRectangle', vectorCornerRadius: 40, x: 80, y: 40, widthPct: 14, heightScale: 1, vectorViewBox: '0 0 100 100', z: 3 },
          // Extreme heightScale → clamped, never deleted (injected post-parse:
          // the schema itself caps at 3.0, the sanitizer handles payloads that
          // slip past validation from legacy/buggy writers).
          { id: 'tall', kind: 'shape', name: 'tall', shapeKind: 'frameBox', x: 15, y: 70, widthPct: 24, heightScale: 3, z: 4 },
          // Unknown componentRef → surfaces cleanly, layer kept.
          { id: 'ghost', kind: 'shape', name: 'ghost', x: 50, y: 70, widthPct: 22, heightScale: 0.5, componentRef: 'ghost-widget', z: 5 },
          // On-screen Plan-UI copy leak → phrase removed, layer kept.
          { id: 'leaky', kind: 'text', name: 'leaky', text: 'Reject to revise this shot immediately', x: 50, y: 20, widthPct: 40, fontSizeMu: 4, z: 6 },
          // Duplicate ids → both survive, later copy renamed.
          { id: 'dup', kind: 'shape', name: 'dup a', x: 10, y: 90, widthPct: 8, heightScale: 0.3, z: 7 },
          { id: 'dup', kind: 'shape', name: 'dup b', x: 22, y: 90, widthPct: 8, heightScale: 0.3, z: 8 },
        ],
      },
    ],
  };
}

/** Push values past the schema caps — they must reach the sanitizer intact. */
function injectSchemaExtremes(doc: MotionDoc): MotionDoc {
  const layers = doc.beats[0].layers.map((layer) => {
    if (layer.id === 'tall') return Object.assign({}, layer, { heightScale: 60 });
    if (layer.id === 'vector-corner') return Object.assign({}, layer, { vectorCornerRadius: 120 });
    return layer;
  });
  return { ...doc, beats: [{ ...doc.beats[0], layers }] };
}

function countLayers(doc: MotionDoc): number {
  return doc.beats.reduce((sum, beat) => sum + beat.layers.length, 0);
}

describe('Phase 1 Gate 2 — lossless sanitizer', () => {
  it('clamps and converts the full stress payload with zero silent deletions', () => {
    const raw = injectSchemaExtremes(motionDocSchema.parse(stressRawDoc()));
    const before = countLayers(raw);
    const { doc, notices, findings } = losslessSanitizeDoc(raw, { skill });

    // ZERO deletions — every layer survives.
    expect(countLayers(doc)).toBe(before);
    expect(doc.beats[0].layers).toHaveLength(8);

    // radiusPx ≥500 on a square box → native circle, NEVER a rounded box.
    const circleBox = doc.beats[0].layers.find((layer) => layer.id === 'circle-box')!;
    expect(circleBox.kind).toBe('vector');
    expect(circleBox.vectorPrimitive).toBe('circle');
    expect(circleBox.boxStyle?.radiusPx).toBeLessThan(500);
    expect(notices.some((notice) => notice.kind === 'circle' && notice.layerId === 'circle-box')).toBe(true);

    // Plain box + radius ≥500 → circle (never a rounded box).
    const rounded = doc.beats[0].layers.find((layer) => layer.id === 'rounded-huge')!;
    expect(rounded.kind).toBe('vector');
    expect(rounded.vectorPrimitive).toBe('circle');
    expect(rounded.shapeKind).toBeUndefined();

    // vectorCornerRadius 120 on a square box → circle with corner clamped.
    const vectorCorner = doc.beats[0].layers.find((layer) => layer.id === 'vector-corner')!;
    expect(vectorCorner.vectorPrimitive).toBe('circle');
    expect(vectorCorner.vectorCornerRadius).toBeLessThanOrEqual(50);

    // No layer anywhere keeps a >50 corner radius or an unclamped heightScale.
    for (const layer of doc.beats[0].layers) {
      if (typeof layer.vectorCornerRadius === 'number') expect(layer.vectorCornerRadius).toBeLessThanOrEqual(50);
      if (typeof layer.heightScale === 'number') {
        expect(layer.heightScale).toBeGreaterThanOrEqual(0.1);
        expect(layer.heightScale).toBeLessThanOrEqual(3);
      }
      expect(layer.vectorPrimitive === 'roundedRectangle' && (layer.boxStyle?.radiusPx ?? 0) >= 500).toBe(false);
    }

    // heightScale 60 → clamped to 3 with a notice (never dropped).
    const tall = doc.beats[0].layers.find((layer) => layer.id === 'tall')!;
    expect(tall.heightScale).toBe(3);
    expect(notices.some((notice) => notice.kind === 'clamp' && notice.layerId === 'tall')).toBe(true);

    // Unknown componentRef surfaces cleanly with the valid ID list, layer kept.
    const ghost = doc.beats[0].layers.find((layer) => layer.id === 'ghost')!;
    expect(ghost.componentRef).toBe('ghost-widget');
    const componentNotice = notices.find((notice) => notice.kind === 'componentRef');
    expect(componentNotice).toBeDefined();
    expect(componentNotice!.message).toContain('Valid IDs:');
    expect(componentNotice!.message).toContain(skill.components![0].id);

    // Plan-UI copy leaks blocked: beat copy scrubbed, layer text scrubbed, layer kept.
    expect(doc.beats[0].voiceoverLine).not.toMatch(/APPROVE TO BUILD/i);
    expect(doc.beats[0].headline).not.toMatch(/END OF PLAN/i);
    expect(doc.beats[0].headline).not.toMatch(/approve this plan/i);
    const leaky = doc.beats[0].layers.find((layer) => layer.id === 'leaky')!;
    expect(leaky.kind).toBe('text');
    expect(leaky.text).not.toMatch(/Reject to revise/i);
    expect(notices.filter((notice) => notice.kind === 'copyLeak').length).toBeGreaterThanOrEqual(3);

    // Duplicate ids renamed — BOTH layers survive (never delete to dedupe).
    const dupIds = doc.beats[0].layers.filter((layer) => layer.id.startsWith('dup')).map((layer) => layer.id);
    expect(dupIds).toContain('dup');
    expect(dupIds).toContain('dup-dup2');
    expect(new Set(doc.beats[0].layers.map((layer) => layer.id)).size).toBe(doc.beats[0].layers.length);

    // Findings are advisory — the beat is never rejected for its own stress.
    expect(Array.isArray(findings)).toBe(true);
    expect(doc.beats[0].layers.some((layer) => layer.vectorPrimitive === 'roundedRectangle' && (layer.boxStyle?.radiusPx ?? 0) >= 500)).toBe(false);
  });

  it('is idempotent — a second pass changes nothing (persistent problems may repeat their notice)', () => {
    const raw = injectSchemaExtremes(motionDocSchema.parse(stressRawDoc()));
    const first = losslessSanitizeDoc(raw, { skill });
    const second = losslessSanitizeDoc(first.doc, { skill });
    // Structural stability: no clamp/circle/copyLeak/dup/nudge repeats.
    expect(second.notices.filter((notice) => notice.kind !== 'componentRef')).toEqual([]);
    expect(JSON.stringify(second.doc)).toBe(JSON.stringify(first.doc));
  });

  it('strict mode throws on copy leaks and unknown componentRefs (advisory default never does)', () => {
    const raw = motionDocSchema.parse(stressRawDoc());
    expect(() => losslessSanitizeDoc(raw, { skill, strict: true })).toThrow(/Plan-UI copy leak/);

    const leaklessRaw = stressRawDoc();
    const leaklessBeats = (leaklessRaw.beats as Array<Record<string, unknown>>).map((beat) => ({
      ...beat,
      voiceoverLine: 'clean line',
      headline: 'clean headline',
    }));
    const leakless = motionDocSchema.parse({ ...leaklessRaw, beats: leaklessBeats });
    expect(() => losslessSanitizeDoc(leakless, { skill, strict: true })).toThrow(/componentRef "ghost-widget"[\s\S]*Valid IDs:/);
    // Advisory mode (default) never throws.
    expect(() => losslessSanitizeDoc(raw, { skill })).not.toThrow();
  });

  it('resolveComponentRefStrict does fuzzy/alias matching and clean errors', () => {
    expect(resolveComponentRefStrict('swiss-hero-title', skill)).toEqual({ ok: true, id: 'swiss-hero-title' });
    const fuzzy = resolveComponentRefStrict('SWISS-HERO-TITLE', skill);
    expect(fuzzy.ok).toBe(true);
    const missing = resolveComponentRefStrict('ghost-widget', skill);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error).toContain('Valid IDs:');
    const noSkill = resolveComponentRefStrict('x', undefined);
    expect(noSkill.ok).toBe(false);
  });

  it('scrubPlanUiCopy removes every Plan-UI phrase and reports it', () => {
    const cases = ['APPROVE TO BUILD', 'END OF PLAN', 'Reject to revise', 'Approve this plan', 'Approve to build'];
    for (const phrase of cases) {
      const scrubbed = scrubPlanUiCopy(`Opening shot. ${phrase} now.`);
      expect(scrubbed.removed).toContain(phrase);
      expect(scrubbed.text).not.toMatch(new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
      expect(findPlanUiCopyLeaks(`${phrase}!`)).toBeTruthy();
    }
    expect(scrubPlanUiCopy('A perfectly clean line.').removed).toEqual([]);
    expect(findPlanUiCopyLeaks('Nothing to see here.')).toBeNull();
  });

  it('losslessSanitizeLayer clamps alone (unit): heightScale, inSec, corner', () => {
    const notices: Parameters<typeof losslessSanitizeLayer>[2] = [];
    const layer = {
      id: 'u1', kind: 'vector', name: 'u1', vectorPrimitive: 'path', vectorViewBox: '0 0 100 100', x: 10, y: 10, widthPct: 10, heightScale: 12, vectorCornerRadius: 90, inSec: 9, z: 1,
    } as unknown as StageLayer;
    const next = losslessSanitizeLayer(layer, { stageAspectWH: 16 / 9, durationSec: 3.2 }, notices);
    expect(next.heightScale).toBe(3);
    expect(next.vectorCornerRadius).toBe(50);
    expect(next.inSec).toBe(3.1);
    expect(notices).toHaveLength(3);
    expect(next.id).toBe('u1');
  });
});
