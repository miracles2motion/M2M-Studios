import { describe, expect, it } from 'vitest';
import { recoverProjectRecord } from '../persist/db';
import { createStarterProjectRecord } from '../data/starterProjects';

describe('Project list performance (90-project lag fix)', () => {
  it('light recovery skips normalize (docs stay storage-identical) while full recovery still normalizes', () => {
    const rec = createStarterProjectRecord('saas-launch-16x9');
    const raw = JSON.parse(JSON.stringify(rec));
    const light = recoverProjectRecord(raw, { light: true });
    const full = recoverProjectRecord(raw);
    expect(light).not.toBeNull();
    expect(full).not.toBeNull();
    // Light docs are the parsed storage docs (no auto-layout/instance expansion pass).
    expect(light!.doc).toEqual(raw.doc);
    // Full path still guarantees normalized docs.
    expect(full!.doc.beats.length).toBe(raw.doc.beats.length);
    expect(full!.id).toBe(light!.id);
  });

  it('light recovery still drops corrupt records and preserves metadata', () => {
    expect(recoverProjectRecord({ id: 'x', doc: { nope: true } }, { light: true })).toBeNull();
    expect(recoverProjectRecord(null, { light: true })).toBeNull();
    const rec = createStarterProjectRecord();
    const light = recoverProjectRecord(JSON.parse(JSON.stringify(rec)), { light: true })!;
    expect(light.doc.title).toBe(rec.doc.title);
    expect(light.createdAt).toBe(rec.createdAt);
  });
});
