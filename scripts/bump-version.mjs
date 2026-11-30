#!/usr/bin/env node
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgPath = path.resolve(__dirname, '..', 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

const [rawMajor = '0', rawMinor = '5', rawPatch = '0'] = String(pkg.version || '0.5.0').split('.');
let major = Number.parseInt(rawMajor, 10) || 0;
let minor = Number.parseInt(rawMinor, 10) || 5;
let patch = Number.parseInt(rawPatch, 10) || 0;

let gitCount = 0;
try {
  gitCount = Number.parseInt(execSync('git rev-list --count HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(), 10) || 0;
} catch {
  gitCount = 0;
}

const mode = process.argv[2] || 'patch';
if (mode === 'milestone') {
  const targetMilestone = Number.parseInt(process.argv[3] || String(minor + 1), 10);
  if (!Number.isNaN(targetMilestone) && targetMilestone >= 1) {
    minor = targetMilestone;
  }
  patch = Math.max(patch + 1, gitCount + 1);
} else if (mode === 'release') {
  major = Math.max(1, major);
  minor = 0;
  patch = 0;
} else {
  // Default `patch`: strictly monotonic increment that also stays >= git commit count + 1
  patch = Math.max(patch + 1, gitCount + 1);
}

const nextSemver = `${major}.${minor}.${patch}`;
const formattedTag = `v${major}.${String(minor).padStart(2, '0')}.${String(patch).padStart(2, '0')}`;

if (pkg.version !== nextSemver) {
  pkg.version = nextSemver;
  fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
}

process.stdout.write(`M2 Engine version synced -> ${formattedTag} (semver ${nextSemver})\n`);
