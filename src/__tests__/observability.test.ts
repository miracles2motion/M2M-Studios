import { describe, expect, it } from 'vitest';
import { ObservabilityRecorder, redact } from '../ops/observability';

describe('observability — consent', () => {
  it('records nothing without consent', () => {
    const recorder = new ObservabilityRecorder({ enabled: false });
    recorder.record('export', 'render finished', { ms: 1200 });
    expect(recorder.snapshot()).toEqual([]);
    expect(recorder.isEnabled).toBe(false);
  });

  it('records once consent is given', () => {
    const recorder = new ObservabilityRecorder({ enabled: true });
    recorder.record('export', 'render finished', { ms: 1200 });
    expect(recorder.snapshot()).toHaveLength(1);
  });
});

describe('observability — redaction', () => {
  it('strips an API key', () => {
    expect(redact('failed with sk-abcdefghijklmnop')).not.toContain('sk-abcdefghijklmnop');
  });

  it('strips a bearer token', () => {
    expect(redact('Authorization: Bearer abcdef123456')).not.toContain('abcdef123456');
  });

  it('strips an email address', () => {
    expect(redact('client jane@studio.com rejected')).not.toContain('jane@studio.com');
  });

  it('collapses whitespace so a prompt cannot smuggle content through', () => {
    expect(redact('line one\n\nline two')).toBe('line one line two');
  });

  it('truncates a long label', () => {
    expect(redact('x'.repeat(200)).length).toBeLessThanOrEqual(80);
  });

  it('redacts at the source, so a caller cannot leak by accident', () => {
    const recorder = new ObservabilityRecorder({ enabled: true });
    recorder.record('error', 'provider rejected sk-abcdefghijklmnop');
    expect(recorder.snapshot()[0].label).not.toContain('sk-abcdefghijklmnop');
  });
});

describe('observability — bounds', () => {
  it('keeps a fixed ring buffer instead of growing without limit', () => {
    const recorder = new ObservabilityRecorder({ enabled: true, capacity: 3 });
    for (let i = 0; i < 10; i++) recorder.record('latency', `call ${i}`, { ms: i });
    expect(recorder.snapshot()).toHaveLength(3);
    // The newest survive, not the oldest.
    expect(recorder.snapshot()[2].label).toBe('call 9');
  });

  it('drops non-finite metrics rather than recording NaN', () => {
    const recorder = new ObservabilityRecorder({ enabled: true });
    recorder.record('latency', 'call', { ms: Number.NaN, ok: 1 });
    expect(recorder.snapshot()[0].metrics).toEqual({ ok: 1 });
  });

  it('lets the user clear everything', () => {
    const recorder = new ObservabilityRecorder({ enabled: true });
    recorder.record('export', 'done');
    recorder.clear();
    expect(recorder.snapshot()).toEqual([]);
  });

  it('summarises by kind', () => {
    const recorder = new ObservabilityRecorder({ enabled: true });
    recorder.record('export', 'a');
    recorder.record('export', 'b');
    recorder.record('error', 'c');
    expect(recorder.summary()).toEqual({ error: 1, latency: 0, tts: 0, export: 2, render: 0 });
  });
});
