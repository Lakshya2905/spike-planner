import { test } from 'node:test';
import assert from 'node:assert/strict';
import { learn, fva, adjustedForecast, CONFIG } from '../src/engine.js';
import { HISTORY } from '../src/history.js';
import { BASELINE } from '../src/data.js';
import { ACTUALS } from '../src/actuals.js';
import { createLedger, planState } from '../src/ledger.js';
import { run, approveCoefficient, kill } from '../src/pipeline.js';

const rec = (event_id, realized_pct) => ({ event_id, type: 'concert', sku_id: 'citrus20', channel: 'venue', size_factor: 1, proximity: 1, timing: 1, proposed_pct: 20, realized_pct });

test('learn: hand-worked smoothed step, abstain under 3 events, cap at 25%', () => {
  // realized sensitivities 0.10, 0.12, 0.14 -> mean 0.12; old 0.20; step 0.3 x (0.12 - 0.20) = -0.024 -> 0.176
  const [r] = learn([rec('a', 10), rec('b', 12), rec('c', 14)]);
  assert.equal(r.mean_realized, 0.12);
  assert.equal(r.new, 0.176);
  assert.equal(r.beat_baseline, 2, 'vs realized 12 and 14 the +20 call errs by 8 and 6, beating no call; vs 10 it ties');
  const [thin] = learn([rec('a', 10), rec('b', 12)]);
  assert.equal(thin.abstain, 'needs more history');
  assert.equal(thin.new, undefined);
  // realized 0 everywhere: 0.3 x -0.20 = -0.06 exceeds the cap of 0.25 x 0.20 = 0.05 -> 0.15
  assert.equal(learn([rec('a', 0), rec('b', 0), rec('c', 0)])[0].new, 0.15);
});

test('history: deterministic, synthetic-labeled, storms too thin to learn from', async () => {
  const again = await import('../src/history.js?again');
  assert.deepEqual(again.HISTORY, HISTORY);
  assert.ok(HISTORY.every((h) => h.provenance.synthetic));
  assert.ok(learn(HISTORY).filter((r) => r.type === 'storm').every((r) => r.abstain === 'needs more history'));
});

test('nothing learned is live at load; proposals are logged once per session, material changes only', () => {
  const L = createLedger();
  run(L);
  run(L);
  const s = planState(L);
  assert.deepEqual(s.coeffs, {});
  assert.equal(L.events.filter((e) => e.type === 'coefficient_proposed').length, s.learning.length);
  assert.ok(s.learning.length > 0 && s.learning.every((p) => p.segment.endsWith('|concert')));
});

test('approving the concert learnings improves FVA on this fortnight, which learning never saw', () => {
  const L = createLedger();
  run(L);
  const score = () => fva(BASELINE, adjustedForecast(BASELINE, planState(L).rows, 'all_pending'), ACTUALS).fva_pts;
  const before = score();
  for (const p of planState(L).learning) approveCoefficient(L, 'manager', p.segment);
  assert.ok(score() > before, `${before} -> ${score()}`);
});

test('a planner cannot approve a coefficient; the kill switch reverts approved ones and re-proposes', () => {
  const L = createLedger();
  run(L);
  const key = 'concert_a|citrus20|venue|9';
  const row = planState(L).rows.find((r) => r.row_key === key);
  assert.ok(row, `fixture row ${key} missing`);
  const original = row.pct;
  assert.throws(() => approveCoefficient(L, 'planner', 'citrus20|concert'), /needs a manager/);
  approveCoefficient(L, 'manager', 'citrus20|concert');
  assert.ok(planState(L).rows.find((r) => r.row_key === key).pct < original);
  kill(L, 'planner');
  const s = planState(L);
  assert.deepEqual(s.coeffs, {});
  assert.equal(s.rows.find((r) => r.row_key === key).pct, original);
  assert.equal(CONFIG.base_sensitivity.citrus20.concert, 0.2, 'CONFIG itself is never changed');
  const n = L.events.length;
  assert.throws(() => approveCoefficient(L, 'manager', 'citrus20|concert'), /kill switch/);
  assert.equal(L.events.length, n, 'a refused approval writes nothing');
});

test('LEARNING display percent matches the step cap it describes', async () => {
  const { LEARNING } = await import('../src/engine.js');
  assert.equal(LEARNING.max_step_pct, LEARNING.max_step * 100);
});
