/**
 * G8 — Zero Doc-Drift (proposal Part 5):
 *  - zero stale "ships Phase 2/3" footnotes across the whole LLM pack
 *  - zero legacy "Logo DNA trace / default stays merged" contradictions
 *  - the v0.13.3 shipped capabilities are documented in the index + full guide
 * Runs against the GENERATED pack, so `node scripts/build-llm-pack.mjs` must
 * have been run after editing any public/docs/*.md source.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const PUB = join(process.cwd(), 'public');
const DOCS = join(PUB, 'docs');

const packFiles = [
  join(PUB, 'llms.txt'),
  join(PUB, 'llms-full.txt'),
  join(PUB, 'llms-full-2d.txt'),
  ...readdirSync(DOCS)
    .filter((name) => /\.(txt|md|html)$/.test(name))
    .map((name) => join(DOCS, name)),
];

const STALE_PATTERNS: { label: string; pattern: RegExp }[] = [
  { label: 'ships/ship Phase 2/3 footnote', pattern: /ships?\s+Phase\s+[23]/i },
  { label: 'Phase 2/3 pending marker', pattern: /\(Phase\s+[23]\)/ },
  { label: 'legacy Logo DNA trace', pattern: /Logo DNA trace/i },
];

describe('G8 — zero doc-drift in the LLM pack', () => {
  it('has no stale "ships Phase 2/3" footnotes or legacy Logo DNA contradictions', () => {
    const violations: string[] = [];
    for (const file of packFiles) {
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, index) => {
        for (const { label, pattern } of STALE_PATTERNS) {
          if (pattern.test(line)) violations.push(`${file.replace(PUB, 'public')}:${index + 1} [${label}] ${line.trim().slice(0, 140)}`);
        }
      });
    }
    expect(violations).toEqual([]);
  });

  it('documents every v0.13.3 shipped capability in llms.txt (the index)', () => {
    const index = readFileSync(join(PUB, 'llms.txt'), 'utf8');
    expect(index).toContain('composeBeatsFromSceneTrees');
    expect(index).toContain('Token/Request Budget HUD');
    expect(index).toContain('Look-Dev');
    expect(index).toContain('Role-Based Multi-Model Routing');
    expect(index).toContain('npm run mcp:stdio');
    expect(index).toContain('POST http://localhost:8787/mcp');
    expect(index).toContain('validateMotionDoc');
    expect(index).toContain('exportMotionDoc');
  });

  it('states the shipped look-dev/routing/MCP features in llms-full.txt and the core guide', () => {
    const full = readFileSync(join(PUB, 'llms-full.txt'), 'utf8');
    expect(full).toContain('SHIPPED (v0.13.3)');
    expect(full).toContain('composeBeatsFromSceneTrees');
    expect(full).toContain('Vector Trace Engine v2 (`traceImageToVectors`)');
    expect(full).toContain('23,000-char / 1,900-node auto-budgets');
    const core = readFileSync(join(DOCS, 'm2m-core-guide.txt'), 'utf8');
    expect(core).toContain('npm run mcp:stdio');
    expect(core).toContain('composeBeatsFromSceneTrees');
  });
});
