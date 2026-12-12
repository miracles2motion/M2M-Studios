import { describe, expect, it } from 'vitest';
import {
  auditDocQuality,
  buildRepairInstruction,
  formatAuditSummary,
} from '../ai/qualityLoop';
import { STARTER_TEMPLATES } from '../data/starterProjects';
import { motionDocSchema, stageLayerSchema } from '../types/motionDoc';

function flagshipDoc() {
  return structuredClone(STARTER_TEMPLATES.find((t) => t.id === 'flagship-stroke-and-stone')!.doc);
}

describe('Phase 1 — pre-commit quality loop', () => {
  it('passes a shipped flagship film cleanly (QA 100, zero overlaps)', () => {
    const audit = auditDocQuality(flagshipDoc());
    expect(audit.qa.score).toBe(100);
    expect(audit.pass).toBe(true);
    expect(audit.issues).toEqual([]);
    expect(formatAuditSummary(audit)).toContain('QA 100/100');
    expect(formatAuditSummary(audit)).toContain('pass');
  });

  it('fails a doc with a lint error and produces a concrete repair instruction', () => {
    const doc = flagshipDoc();
    // Odd pixel dimensions are a hard lint error (even-pixels, -25 QA).
    doc.beats = [
      {
        ...doc.beats[0],
        layers: [
          stageLayerSchema.parse({
            id: 'bad-text',
            kind: 'text',
            name: 'Bad Text',
            text: 'x',
            x: 5,
            y: 5,
            widthPct: 10,
          }),
        ],
      },
    ];
    const badLayers = Array.from({ length: 5 }, (_, i) => ({ ...doc.beats[0].layers[0], id: `dup-${i}`, trackMatte: { sourceLayerId: 'missing-source', mode: 'alpha' as const } }));
    const broken = motionDocSchema.parse({ ...doc, templateId: 'x', beats: [{ ...doc.beats[0], layers: badLayers }] });
    const audit = auditDocQuality(broken);
    expect(audit.pass).toBe(false);
    expect(audit.issues.length).toBeGreaterThan(0);
    const instruction = buildRepairInstruction(audit, { beatId: doc.beats[0].id, request: 'test film' });
    expect(instruction).toContain('Quality audit FAILED');
    expect(instruction).toContain('EditBatch');
    expect(instruction).toContain(doc.beats[0].id);
  });

  it('never throws on hostile input and always returns a shaped audit', () => {
    const doc = flagshipDoc();
    const audit = auditDocQuality({ ...doc, beats: [] } as never);
    expect(typeof audit.qa.score).toBe('number');
    expect(Array.isArray(audit.issues)).toBe(true);
    expect(audit.pass).toBe(false);
  });

  it('honors custom thresholds (lenient audit passes what strict rejects)', () => {
    const doc = flagshipDoc();
    const strict = auditDocQuality(doc, { thresholds: { minQaScore: 101, minDesignScore: 101, requireZeroOverlaps: true } });
    expect(strict.pass).toBe(false);
    const lenient = auditDocQuality(doc, { thresholds: { minQaScore: 0, minDesignScore: 0, requireZeroOverlaps: false } });
    expect(lenient.pass).toBe(true);
  });
});
