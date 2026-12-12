import { describe, expect, it } from 'vitest';
import { auditAccessibility, hasBlockingAccessibilityIssue } from '../ops/accessibilityAudit';
import { motionDocSchema, type MotionDoc } from '../types/motionDoc';

function doc(layers: unknown[], beatOverrides: Record<string, unknown> = {}): MotionDoc {
  return motionDocSchema.parse({
    title: 'a11y',
    format: { aspectRatio: '16:9', fps: 30, resolutionTier: '1080p' },
    beats: [{ id: 'b1', role: 'hook', durationSec: 3, layers, ...beatOverrides }],
  });
}

describe('accessibilityAudit — clean documents', () => {
  it('reports nothing for a plain readable film', () => {
    const findings = auditAccessibility(
      doc([{ id: 't1', kind: 'text', name: 'Title', text: 'Hello', textRole: 'hero', fontSizeMu: 7 }])
    );
    expect(findings).toEqual([]);
  });

  it('is deterministic', () => {
    const d = doc([{ id: 't1', kind: 'text', name: 'C', text: 'Hi', textRole: 'caption', fontSizeMu: 1.6 }]);
    expect(auditAccessibility(d)).toEqual(auditAccessibility(d));
  });
});

describe('accessibilityAudit — minimum type size', () => {
  it('flags a caption below the readable floor', () => {
    const findings = auditAccessibility(
      doc([{ id: 'c1', kind: 'text', name: 'Caption', text: 'Small', textRole: 'caption', fontSizeMu: 1.6 }])
    );
    const finding = findings.find((f) => f.rule === 'minimum-type-size');
    expect(finding?.layerId).toBe('c1');
    expect(finding?.severity).toBe('warning');
  });

  it('does not flag a hero at the same size', () => {
    const findings = auditAccessibility(
      doc([{ id: 'h1', kind: 'text', name: 'Hero', text: 'Big', textRole: 'hero', fontSizeMu: 1.6 }])
    );
    expect(findings.some((f) => f.rule === 'minimum-type-size')).toBe(false);
  });
});

describe('accessibilityAudit — caption duration', () => {
  it('flags a caption that leaves before it can be read', () => {
    const findings = auditAccessibility(
      doc([{ id: 'c1', kind: 'text', name: 'Caption', text: 'Quick', textRole: 'caption', fontSizeMu: 3, outSec: 0.6 }])
    );
    expect(findings.some((f) => f.rule === 'caption-duration')).toBe(true);
  });

  it('accepts a caption held long enough', () => {
    const findings = auditAccessibility(
      doc([{ id: 'c1', kind: 'text', name: 'Caption', text: 'Held', textRole: 'caption', fontSizeMu: 3, outSec: 2.5 }])
    );
    expect(findings.some((f) => f.rule === 'caption-duration')).toBe(false);
  });
});

describe('accessibilityAudit — large-area motion', () => {
  it('flags a full-frame layer that moves', () => {
    const findings = auditAccessibility(
      doc([
        {
          id: 'bg1',
          kind: 'shape',
          name: 'Backdrop',
          widthPct: 90, layerRole: 'background',
          entrance: 'slideUp',
        },
      ])
    );
    expect(findings.some((f) => f.rule === 'large-area-motion')).toBe(true);
  });

  it('does not flag a full-frame layer that is still', () => {
    const findings = auditAccessibility(
      doc([{ id: 'bg1', kind: 'shape', name: 'Backdrop', widthPct: 90 }])
    );
    expect(findings.some((f) => f.rule === 'large-area-motion')).toBe(false);
  });

  it('does not flag a small moving layer', () => {
    const findings = auditAccessibility(
      doc([{ id: 's1', kind: 'shape', name: 'Chip', widthPct: 12, entrance: 'slideUp' }])
    );
    expect(findings.some((f) => f.rule === 'large-area-motion')).toBe(false);
  });
});

describe('accessibilityAudit — flash rate', () => {
  it('flags a beat that flashes faster than the WCAG limit', () => {
    const findings = auditAccessibility(
      doc(
        [
          {
            id: 'f1',
            kind: 'shape',
            name: 'Flash',
            widthPct: 100, layerRole: 'background',
            motionKeyframes: [
              { id: 'k1', timeSec: 0.1, channel: 'opacity', value: 0 },
              { id: 'k2', timeSec: 0.3, channel: 'opacity', value: 1 },
              { id: 'k3', timeSec: 0.5, channel: 'opacity', value: 0 },
              { id: 'k4', timeSec: 0.7, channel: 'opacity', value: 1 },
              { id: 'k5', timeSec: 0.9, channel: 'opacity', value: 0 },
              { id: 'k6', timeSec: 1.1, channel: 'opacity', value: 1 },
              { id: 'k7', timeSec: 1.3, channel: 'opacity', value: 0 },
              { id: 'k8', timeSec: 1.5, channel: 'opacity', value: 1 },
              { id: 'k9', timeSec: 1.7, channel: 'opacity', value: 0 },
              { id: 'k10', timeSec: 1.9, channel: 'opacity', value: 1 },
            ],
          },
        ],
        { durationSec: 2 }
      )
    );
    const finding = findings.find((f) => f.rule === 'flash-rate');
    expect(finding?.severity).toBe('error');
    expect(hasBlockingAccessibilityIssue(findings)).toBe(true);
  });

  it('does not flag a slow pulse', () => {
    const findings = auditAccessibility(
      doc([
        {
          id: 'f1',
          kind: 'shape',
          name: 'Pulse',
          widthPct: 100, layerRole: 'background',
          motionKeyframes: [{ id: 'k1', timeSec: 1, channel: 'opacity', value: 0 }],
        },
      ])
    );
    expect(findings.some((f) => f.rule === 'flash-rate')).toBe(false);
  });
});
