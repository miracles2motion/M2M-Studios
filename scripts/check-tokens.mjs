#!/usr/bin/env node
/**
 * M2M Studio — Design Token & Zero-Raw-Hex Gate (scripts/check-tokens.mjs)
 * 1. Verifies m2m-ui-tokens.json parses cleanly and passes WCAG contrast minimums.
 * 2. Scans Studio UI directories (src/shell, src/inspector, src/timeline, src/rail)
 *    to guarantee zero raw hex (#...), rgb(...), or hsl(...) literals leak outside shell.css.
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, extname, relative } from 'node:path';

const ROOT = process.cwd();
const TOKENS_PATH = join(ROOT, 'm2m-ui-tokens.json');

function relLuminance(hex) {
  const clean = hex.replace('#', '').slice(0, 6);
  const rgb = [0, 2, 4].map((i) => {
    const c = parseInt(clean.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function contrastRatio(c1, c2) {
  const l1 = relLuminance(c1);
  const l2 = relLuminance(c2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

let failed = false;

if (!existsSync(TOKENS_PATH)) {
  console.error('FAIL: m2m-ui-tokens.json not found at repository root.');
  process.exit(1);
}

const spec = JSON.parse(readFileSync(TOKENS_PATH, 'utf8'));
for (const mode of ['light_colors', 'dark_colors']) {
  const c = spec.openuiTheme?.[mode];
  if (!c) {
    console.error(`FAIL: Missing ${mode} in m2m-ui-tokens.json`);
    failed = true;
    continue;
  }
  const checks = [
    ['text_primary on fg', c.openui_text_primary, c.openui_fg, 7.0],
    ['text_primary on bg', c.openui_text_primary, c.openui_bg, 7.0],
    ['text_secondary on fg', c.openui_text_secondary, c.openui_fg, 4.5],
    ['text_on_accent on accent', c.openui_text_on_accent, c.openui_accent, 7.0],
    ['text_on_brand on brand', c.openui_text_on_brand, c.openui_brand, 4.5],
  ];
  for (const [label, fg, bg, minRatio] of checks) {
    const ratio = contrastRatio(fg, bg);
    if (ratio < minRatio) {
      console.error(`FAIL [${mode}] ${label}: ${ratio.toFixed(2)}:1 < ${minRatio}:1`);
      failed = true;
    }
  }
}

const GUARDED_DIRS = ['src/shell', 'src/inspector', 'src/timeline', 'src/rail', 'src/openui'];
const HEX_RE = /#[0-9a-fA-F]{3,8}\b/g;
const FUNC_COLOR_RE = /\b(?:rgb|rgba|hsl|hsla)\s*\(/g;

function walk(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (['.ts', '.tsx', '.css'].includes(extname(full))) out.push(full);
  }
  return out;
}

// Data-file exemption: GOLD_EXAMPLES in motionStageLibrary are authoring
// TRANSACTION STRINGS (example layer paints), not Studio chrome. Their hex
// values are document content, validated by aiQualityFixes1and2 tests.
const DATA_HEX_EXEMPT_FILES = new Set([join('src', 'openui', 'motionStageLibrary.ts')]);

for (const relDir of GUARDED_DIRS) {
  for (const file of walk(join(ROOT, relDir))) {
    if (file.endsWith('.test.ts') || file.endsWith('.test.tsx')) continue;
    const text = readFileSync(file, 'utf8');
    const lines = text.split('\n');
    let inGoldExamples = false;
    lines.forEach((line, idx) => {
      if (inGoldExamples && line.includes('];')) inGoldExamples = false;
      if (line.includes('export const GOLD_EXAMPLES')) inGoldExamples = true;
      if (inGoldExamples) return;
      const hexMatches = line.match(HEX_RE);
      const fnMatches = line.match(FUNC_COLOR_RE);
      if (hexMatches || fnMatches) {
        console.error(
          `FAIL [raw-color] ${relative(ROOT, file)}:${idx + 1} -> ${(hexMatches || fnMatches).join(', ')} (use var(--m2m-*) tokens instead)`,
        );
        failed = true;
      }
    });
  }
}

if (failed) {
  process.exit(1);
}
console.log('OK: m2m-ui-tokens WCAG contrast verified & zero raw colors in Studio shell.');
