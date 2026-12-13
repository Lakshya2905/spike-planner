import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lintFiles, docsCheck } from '../scripts/gate.mjs';

test('docs check: README trap count must match traps.json', () => {
  assert.deepEqual(docsCheck('Red metric: 0/10 traps... we freeze 10 traps', 10), []);
  assert.equal(docsCheck('we freeze 9 traps', 10).length, 1);
  assert.equal(docsCheck('no count here', 10).length, 1);
});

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
