import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACTUALS } from '../src/actuals.js';
import { BASELINE } from '../src/data.js';
import { fva, adjustedForecast } from '../src/engine.js';
import { createLedger, planState } from '../src/ledger.js';
import { run } from '../src/pipeline.js';

test('actuals: one positive whole-case cell per baseline cell, deterministic', async () => {
  assert.equal(ACTUALS.length, BASELINE.length);
  assert.ok(ACTUALS.every((a) => Number.isInteger(a.cases) && a.cases > 0));
  const again = await import('../src/actuals.js?again');
  assert.deepEqual(again.ACTUALS, ACTUALS);
});

test('fva refuses a cell with no forecast instead of skipping it', () => {
  const c = { sku_id: 'x', channel: 'c', day: 1, cases: 10 };
  assert.throws(() => fva([], [c], [c]), /no forecast for cell/);
});

test('approving every proposal beats the baseline; the baseline under-forecasts event spikes', () => {
  const L = createLedger();
  run(L);
  const rows = planState(L).rows;
  const all = fva(BASELINE, adjustedForecast(BASELINE, rows, 'all_pending'), ACTUALS);
  assert.ok(all.fva_pts > 0, `fva ${all.fva_pts}`);
  assert.ok(all.bias_base < 0, `baseline bias ${all.bias_base}`);
});
