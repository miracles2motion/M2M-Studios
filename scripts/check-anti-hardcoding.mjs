#!/usr/bin/env node
/** Grep gate: no object/Skill-specific shortcuts in production or AI-facing docs. */
import { spawnSync } from 'node:child_process';

const checks = [
  {
    label: 'retired public vector macros',
    roots: ['src', 'public/docs/m2m-project-json-spec.md', 'public/docs/m2m-project-json-spec.txt', 'public/docs/m2m-project-json-spec.html', 'public/llms.txt', 'public/llms-part-1.txt', 'public/llms-part-2.txt', 'public/llms-full.txt', 'public/llms-full-2d.txt'],
    pattern: '\\b(precisionGear|deviceFrame|concentricGauge)\\b',
    excludes: ['--exclude=legacyVectorMacros.ts', '--exclude=*.test.ts', '--exclude=*.test.tsx', '--exclude-dir=__tests__'],
  },
  {
    label: 'Skill/object-specific planning, SVG or chrome shortcuts',
    ignoreCase: true,
    roots: ['src/ai', 'src/vector', 'src/ops'],
    pattern: 'monograph|meridian',
    excludes: ['--exclude=*.test.ts', '--exclude=*.test.tsx', '--exclude-dir=__tests__'],
  },
  {
    label: 'named chrome regexes',
    roots: ['src/ops/hydrateSkillComponents.ts', 'src/ai/nativeBeat.ts'],
    pattern: 'folio\\|chrome|chrome\\|folio',
    excludes: [],
  },
];

let failed = false;
for (const check of checks) {
  const result = spawnSync('grep', [check.ignoreCase ? '-RIinE' : '-RInE', ...check.excludes, check.pattern, ...check.roots], { encoding: 'utf8' });
  if (result.status === 1) continue;
  if (result.status === 0) {
    failed = true;
    console.error(`FAIL [${check.label}]\n${result.stdout.trim()}`);
  } else {
    failed = true;
    console.error(`FAIL [${check.label}] grep could not run: ${result.error?.message ?? result.stderr.trim()}`);
  }
}

if (failed) process.exit(1);
console.log('OK: zero object/Skill hardcoding in production and AI-facing docs (import-only legacy fallback exempt).');
