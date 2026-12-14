import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyVersionMetadata } from './check-version.mjs';

const lock = (version) => ({ version, packages: { '': { version } } });
test('release display, lockfile and matching Git tag agree', () => assert.equal(verifyVersionMetadata({ version: '0.7.82' }, lock('0.7.82'), { tag: 'v0.07.82', baseVersion: '0.7.81' }), 'v0.07.82'));
test('single-digit semver patches are padded in the public guide and Git tag', () => {
  assert.equal(verifyVersionMetadata({ version: '0.11.8' }, lock('0.11.8'), { tag: 'v0.11.08' }), 'v0.11.08');
  assert.equal(verifyVersionMetadata({ version: '0.11.11' }, lock('0.11.11'), { tag: 'v0.11.11' }), 'v0.11.11');
});
test('a published version cannot be reused or decreased', () => {
  for (const version of ['0.7.81', '0.7.80', '0.6.99']) assert.throws(() => verifyVersionMetadata({ version }, lock(version), { baseVersion: '0.7.81' }), /Increment/);
});
test('minor and major increments compare semantically', () => assert.equal(verifyVersionMetadata({ version: '1.0.0' }, lock('1.0.0'), { baseVersion: '0.99.999' }), 'v1.00.00'));
test('manifest and both lockfile fields are checked', () => {
  assert.throws(() => verifyVersionMetadata({ version: '0.7.82' }, lock('0.7.81')), /must agree/);
  assert.throws(() => verifyVersionMetadata({ version: '0.7.82' }, { version: '0.7.82', packages: { '': { version: '0.7.81' } } }), /must agree/);
});
test('tags and malformed versions fail closed', () => {
  assert.throws(() => verifyVersionMetadata({ version: '0.7.82' }, lock('0.7.82'), { tag: 'v0.07.81' }), /must match/);
  assert.throws(() => verifyVersionMetadata({ version: '0.07.82' }, lock('0.07.82')), /Invalid release/);
});
