import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lintFiles, docsCheck } from '../scripts/gate.mjs';

// Unit test of the helper only; the gate itself compares the real README against traps.json.
test('docsCheck flags a missing, repeated or mismatched trap count', () => {
  assert.deepEqual(docsCheck('we freeze 10 traps', 10), []);
  assert.equal(docsCheck('we freeze 9 traps', 10).length, 1);
  assert.equal(docsCheck('no count here', 10).length, 1);
  assert.equal(docsCheck('10 traps here and 10 traps there', 10).length, 1);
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

test('D10 number lint: flags literals other than 0 and 1, ignores LAYOUT, comments and identifiers', async () => {
  const { numberLint } = await import('../scripts/gate.mjs');
  const ok = "export const LAYOUT = Object.freeze({\n  width: 640,\n});\n// 99 in a comment\nconst h2 = x + 1 - 0; const c = '#5b5fc7';";
  assert.deepEqual(numberLint('v.js', ok), []);
  assert.equal(numberLint('v.js', 'const days = 14;').length, 1);
  assert.equal(numberLint('v.js', "const t = `Sample 14 days`;").length, 1);
  assert.equal(numberLint('v.js', 'const half = 0.5;').length, 1);
});

test('limitsCheck needs every topic, the CONFIG version and every README metric row', async () => {
  const { limitsCheck } = await import('../scripts/gate.mjs');
  const readme = '| 2026-12-13 | 10/10 | x |';
  const good = 'synthetic illustrative no fitted model calendar weather no auth season cfg-v1\n| 2026-12-13 | 10/10 | x |';
  assert.deepEqual(limitsCheck(good, readme, 'cfg-v1'), []);
  assert.equal(limitsCheck(good.replace('no auth', ''), readme, 'cfg-v1').length, 1);
  assert.equal(limitsCheck(good, readme, 'cfg-v2').length, 1);
  assert.equal(limitsCheck(good, `${readme}\n| 2026-12-14 | 10/10 | y |`, 'cfg-v1').length, 1);
});
