import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACTUALS } from '../src/actuals.js';
import { BASELINE } from '../src/data.js';
import { fva, adjustedForecast } from '../src/engine.js';
import { createLedger, planState } from '../src/ledger.js';
import { run } from '../src/pipeline.js';

test('actuals: one positive whole-case cell per baseline cell, deterministic', async () => {
  const key = (c) => `${c.sku_id}|${c.channel}|${c.day}`;
  const keys = ACTUALS.map(key);
  assert.equal(new Set(keys).size, keys.length, 'duplicate actual cells');
  assert.deepEqual([...keys].sort(), BASELINE.map(key).sort());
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

test('handout numbers match the engine and trap count (printed copy cannot drift silently)', () => {
  const L = createLedger();
  run(L);
  const all = fva(BASELINE, adjustedForecast(BASELINE, planState(L).rows, 'all_pending'), ACTUALS);
  const r1 = (x) => (Math.round(x * 10) / 10).toFixed(1);
  const traps = JSON.parse(readFileSync(new URL('../metric/traps.json', import.meta.url), 'utf8')).length;
  const html = readFileSync(new URL('../docs/handout.html', import.meta.url), 'utf8');
  for (const want of [
    `under-forecasts by ${r1(-all.bias_base)}%`,
    `cuts WMAPE from ${r1(all.wmape_base)}% to ${r1(all.wmape_plan)}% (+${r1(all.fva_pts)} pts FVA)`,
    `${traps} of ${traps} trap tests pass`,
  ]) assert.ok(html.includes(want), `docs/handout.html should say: ${want}`);
});
