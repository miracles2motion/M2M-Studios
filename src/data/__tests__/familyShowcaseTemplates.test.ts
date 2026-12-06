import { describe, expect, it } from 'vitest';
import { CURATED_GALLERY_TEMPLATES } from '../starterProjects';
import { lintMotionDoc } from '../../ops/lintMotionDoc';

describe('CURATED_GALLERY_TEMPLATES (5 Engine Family Showcases)', () => {
  it('exposes exactly the 5 Engine Family Showcase templates with zero lint fatals', () => {
    expect(CURATED_GALLERY_TEMPLATES).toHaveLength(5);
    for (const tpl of CURATED_GALLERY_TEMPLATES) {
      const report = lintMotionDoc(tpl.doc);
      const fatals = report.checks.filter((c) => c.severity === 'error');
      expect(fatals, `Template ${tpl.id} had fatal lint issues: ${JSON.stringify(fatals)}`).toHaveLength(0);
    }
  });
});
