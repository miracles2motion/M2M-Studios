import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bloomDownscaleFactor, bloomPlan } from '../stage/postFx2d';

const exporter = readFileSync('src/export/videoExportEngine.ts', 'utf8');

describe('export bloom: never skipped (Safari before 18 has no ctx.filter)', () => {
  it('the downscale factor is in (0, 1] and gets smaller as the blur grows', () => {
    const weak = bloomDownscaleFactor(bloomPlan(0.1)!);
    const strong = bloomDownscaleFactor(bloomPlan(1)!);
    for (const f of [weak, strong]) {
      expect(f).toBeGreaterThan(0);
      expect(f).toBeLessThanOrEqual(1);
    }
    expect(strong).toBeLessThan(weak);
    expect(strong).toBeGreaterThanOrEqual(1 / 24);
  });

  it('the export glow no longer gates the whole pass on ctx.filter', () => {
    // The old gate was `if (bloom && 'filter' in ctx)`, which skipped the glow entirely. Now the filter is one branch.
    expect(exporter).not.toMatch(/if \(bloom && 'filter' in ctx\)/);
    expect(exporter).toMatch(/if \(bloom\) \{\s*if \(supportsCanvasFilter\) \{/);
    expect(exporter).toMatch(/const supportsCanvasFilter: boolean = 'filter' in \(ctx as object\);/);
    expect(exporter).toMatch(/const factor = bloomDownscaleFactor\(bloom\);/);
  });
});
