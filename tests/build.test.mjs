import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { bundle, build } from '../scripts/build.mjs';
import { createLedger, append, planState } from '../src/ledger.js';
import { run } from '../src/pipeline.js';
import { approveEvent } from '../src/governance.js';
import { buildModel } from '../src/app.js';
import { renderPage } from '../src/views.js';

const read = (n) => readFileSync(new URL(`../src/${n}.js`, import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('the single-file build has no module imports, carries the hash and the demo banner', () => {
  const page = build(html, bundle('app', read), 'abc1234');
  assert.doesNotMatch(page, /src="\.\/src\//);
  assert.doesNotMatch(page, /^(import|export) /m);
  assert.match(page, /BUILD_HASH = "abc1234"/);
  assert.match(page, /Demo\. Synthetic data\. Resets on reload\./);
});

test('the bundled code renders the same page as the source modules', () => {
  const ctx = vm.createContext({ BUILD_HASH: 'abc1234', structuredClone });
  const m = vm.runInContext(`${bundle('app', read)}\n({ ...__m_ledger, ...__m_pipeline, ...__m_governance, ...__m_app, ...__m_views })`, ctx);
  const ui = (o) => ({ role: 'planner', sku: 'water24', filter: '', open: null, editing: null, rejecting: null, message: null, openCards: new Set(), ...o });
  const page = (api) => {
    const L = api.createLedger();
    api.run(L);
    const r = api.planState(L).rows.find((x) => x.tier === 'planner' && x.status === 'pending');
    api.append(L, api.approveEvent('planner', r));
    return api.renderPage(api.buildModel(L, ui({ role: 'manager' }))).replace(/Build \w+/, 'Build X');
  };
  const src = page({ createLedger, run, planState, append, approveEvent, buildModel, renderPage });
  assert.equal(page(m), src);
  assert.match(src, /approved by planner/);
});

test('the bundler refuses an import form it does not handle', () => {
  assert.throws(() => bundle('a', () => "import * as x from './b.js';"), /does not handle/);
});
