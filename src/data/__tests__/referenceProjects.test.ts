import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { motionDocSchema } from '../../types/motionDoc';
import { lintMotionDoc } from '../../ops/lintMotionDoc';

const REF_DIR = path.resolve(__dirname, '../referenceProjects');

describe('Phase 5: 10 Reference Project JSONs Validation', () => {
  const files = fs.readdirSync(REF_DIR).filter((f) => f.endsWith('.json'));

  it('contains all 10 reference project JSON files', () => {
    expect(files).toHaveLength(10);
  });

  for (const file of files) {
    it(`parses and passes lintMotionDoc without fatal errors: ${file}`, () => {
      const raw = JSON.parse(fs.readFileSync(path.join(REF_DIR, file), 'utf8'));
      const doc = motionDocSchema.parse(raw);
      const qa = lintMotionDoc(doc);
      const errors = qa.checks.filter((c) => c.severity === 'error');
      expect(errors).toEqual([]);
    });
  }
});
