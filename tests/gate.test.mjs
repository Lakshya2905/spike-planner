import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lintFiles } from '../scripts/gate.mjs';

test('em-dash anywhere fails', () => {
  assert.equal(lintFiles([{ path: 'notes.md', text: 'a \u2014 b' }]).length, 1);
});

test('banned phrase fails in shipped files only', () => {
  assert.equal(lintFiles([{ path: 'README.md', text: 'under 2% defects' }]).length, 1);
  assert.equal(lintFiles([{ path: 'CLAUDE.md', text: 'never say under 2% defects' }]).length, 0);
});

test('logo-like asset names fail', () => {
  assert.equal(lintFiles([{ path: 'src/pbv-logo.png', text: null }]).length, 1);
});

test('clean files pass', () => {
  assert.deepEqual(lintFiles([{ path: 'src/a.js', text: 'const x = 1; // ok - fine' }]), []);
});
