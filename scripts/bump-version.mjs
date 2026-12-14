#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgPath = path.resolve(__dirname, '..', 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

const [rawMajor = '0', rawMinor = '5', rawPatch = '0'] = String(pkg.version || '0.5.0').split('.');
let major = Number.parseInt(rawMajor, 10) || 0;
let minor = Number.parseInt(rawMinor, 10);
let patch = Number.parseInt(rawPatch, 10) || 0;

const mode = process.argv[2] || 'patch';
if (mode === 'milestone') {
  const targetMilestone = Number.parseInt(process.argv[3] || String(minor + 1), 10);
  if (!Number.isNaN(targetMilestone) && targetMilestone >= 1) {
    minor = targetMilestone;
  }
  patch += 1;
} else if (mode === 'release') {
  major = Math.max(1, major + 1);
  minor = 0;
  patch = 0;
} else {
  patch += 1;
  if (patch >= 100) {
    minor += 1;
    patch = 0;
  }
}

const nextSemver = `${major}.${minor}.${patch}`;
const formattedTag = `v${major}.${String(minor).padStart(2, '0')}.${String(patch).padStart(2, '0')}`;

if (pkg.version !== nextSemver) {
  pkg.version = nextSemver;
  fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
}
const lockPath = path.resolve(__dirname, '..', 'package-lock.json');
if (fs.existsSync(lockPath)) {
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  lock.version = nextSemver;
  if (lock.packages?.['']) lock.packages[''].version = nextSemver;
  fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
}

// Every release bump must synchronize the public guide and manifest in the same commit.
// The separate docs:check command remains available for read-only CI verification.
execFileSync(process.execPath, [path.resolve(__dirname, 'build-llm-pack.mjs')], { stdio: 'inherit', cwd: path.resolve(__dirname, '..') });
process.stdout.write(`M2 Engine version synced -> ${formattedTag} (semver ${nextSemver})\n`);
