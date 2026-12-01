#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function verifyVersionMetadata(pkg, lock, { baseVersion, tag } = {}) {
  const parse = (value) => {
    if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(String(value))) throw new Error(`Invalid release version: ${value}`);
    const parts = value.split('.').map(Number);
    if (!parts.every(Number.isSafeInteger)) throw new Error('Release version exceeds the supported integer range.');
    return parts;
  };
  const version = parse(pkg.version);
  if (lock.version !== pkg.version || lock.packages?.['']?.version !== pkg.version) throw new Error('package.json and both package-lock.json version fields must agree. Run npm run version:bump.');
  const formatted = `v${version[0]}.${String(version[1]).padStart(2, '0')}.${String(version[2]).padStart(2, '0')}`;
  if (tag && tag !== formatted) throw new Error(`Release tag ${tag} must match ${formatted}.`);
  if (baseVersion) {
    const before = parse(baseVersion);
    const index = version.findIndex((part, i) => part !== before[i]);
    if (index < 0 || version[index] < before[index]) throw new Error(`Increment the version beyond ${baseVersion} before committing or pushing a delivery.`);
  }
  return formatted;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const args = process.argv.slice(2);
    const option = (name) => args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
    const base = option('--base');
    if (args.includes('--base') && !base || args.includes('--tag') && !option('--tag')) throw new Error('Supply a value for the release comparison/tag option.');
    if (base && !/^[A-Za-z0-9][A-Za-z0-9._/~^:-]*$/.test(base)) throw new Error('Invalid comparison Git reference.');
    const baseVersion = base && !/^0+$/.test(base) ? JSON.parse(execFileSync('git', ['show', `${base}:package.json`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })).version : undefined;
    const readMetadata = (name) => JSON.parse(args.includes('--staged') ? execFileSync('git', ['show', `:${name}`], { cwd: root, encoding: 'utf8' }) : fs.readFileSync(path.join(root, name), 'utf8'));
    const tag = verifyVersionMetadata(readMetadata('package.json'), readMetadata('package-lock.json'), { baseVersion, tag: option('--tag') });
    if (args.includes('--require-tag')) {
      const tags = execFileSync('git', ['tag', '--points-at', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim().split('\n');
      if (!tags.includes(tag)) throw new Error(`The delivery commit must carry the matching ${tag} Git tag.`);
    }
    process.stdout.write(`OK: release metadata ${tag}${baseVersion ? ` > ${baseVersion}` : ''}\n`);
  } catch (error) { process.stderr.write(`${error.message}\n`); process.exitCode = 1; }
}
