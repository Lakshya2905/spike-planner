import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assignTier, approveEvent, autoAppliedEvent, editEvent, rejectEvent, killedEvent } from '../src/governance.js';
import { createLedger, append, planState } from '../src/ledger.js';
import { run } from '../src/pipeline.js';
import { adjustedForecast } from '../src/engine.js';
import { BASELINE } from '../src/data.js';

const row = (o) => ({ row_key: 'r', pct: 2, confidence: 'high', signal_type: 'game', capacity_flag: false, ...o });

test('assignTier table (D4, D7, D27)', () => {
  const cases = [
    [{ pct: 4.9 }, 'auto'], [{ pct: 5 }, 'planner'], [{ pct: 20 }, 'planner'], [{ pct: 20.1 }, 'manager'],
    [{ pct: -8, signal_type: 'storm' }, 'manager'], [{ pct: 1, signal_type: 'storm' }, 'manager'],
    [{ pct: 2, confidence: 'medium' }, 'planner'], [{ pct: 2, confidence: 'low' }, 'informs'],
    [{ pct: 2, capacity_flag: true }, 'planner'], [{ pct: -4, confidence: 'high' }, 'auto'],
    [{ pct: undefined, abstain: 'needs input' }, 'informs'], [{ pct: undefined, conflict: true }, 'informs'],
  ];
  for (const [o, tier] of cases) assert.equal(assignTier(row(o)), tier, JSON.stringify(o));
});

test('approval below tier cannot be constructed; at or above tier can', () => {
  const mgr = row({ pct: 30, tier: 'manager' });
  assert.throws(() => approveEvent('engine', mgr), /not a person role/);
  assert.throws(() => approveEvent('planner', mgr), /cannot approve a manager-tier row/);
  assert.doesNotThrow(() => approveEvent('manager', mgr));
  assert.throws(() => approveEvent('manager', row({ conflict: true, pct: undefined, tier: 'informs' })), /informs-only/);
  assert.throws(() => approveEvent('engine', row({ tier: 'auto' })), /not a person role/);
});

test('auto-apply above auto tier cannot be constructed', () => {
  assert.throws(() => autoAppliedEvent(row({ pct: 7 })), /only auto rows/);
  assert.doesNotThrow(() => autoAppliedEvent(row({ pct: 2 })));
});

test('reject needs a person and a known reason code; kill needs a person', () => {
  assert.throws(() => rejectEvent('planner', row({}), 'because'), /reason code/);
  assert.throws(() => rejectEvent('engine', row({}), 'too_high'), /not a person role/);
  assert.throws(() => killedEvent('engine', []), /not a person role/);
});

test('D8: editing an approved row withdraws the applied value until re-approved', () => {
  const L = createLedger();
  run(L);
  const r = planState(L).rows.find((x) => x.tier === 'planner' && x.pct > 0);
  const cell = (s) => adjustedForecast(BASELINE, s.rows, 'approved').find((c) => c.sku_id === r.sku_id && c.channel === r.channel && c.day === r.day);
  const beforePct = cell(planState(L)).pct;
  append(L, approveEvent('planner', r));
  const approvedPct = cell(planState(L)).pct;
  assert.equal(approvedPct, Math.round((beforePct + r.pct) * 10) / 10);
  append(L, editEvent('planner', planState(L).rows.find((x) => x.row_key === r.row_key), r.pct + 1));
  const after = planState(L).rows.find((x) => x.row_key === r.row_key);
  assert.equal(after.status, 'pending');
  assert.equal(cell(planState(L)).pct, Math.round((approvedPct - r.pct) * 10) / 10);
});

test('D33: a planner cannot edit a manager row down and then approve it', () => {
  const mgr = row({ pct: 30, tier: 'manager' });
  const e = editEvent('planner', mgr, 10);
  assert.equal(e.payload.tier, 'manager');
  assert.throws(() => approveEvent('planner', { ...mgr, pct: 10, tier: e.payload.tier }), /cannot approve a manager-tier row/);
  assert.equal(editEvent('planner', row({ pct: 2, tier: 'auto' }), 25).payload.tier, 'manager');
});

test('an edit that lands in informs tier shows as informs, not pending', () => {
  const L = createLedger();
  run(L);
  const r = planState(L).rows.find((x) => x.abstain);
  append(L, editEvent('planner', r, 3));
  assert.equal(planState(L).rows.find((x) => x.row_key === r.row_key).status, 'informs');
});

test('an unknown or inherited tier name is refused; a held tier blocks auto-apply', () => {
  for (const tier of ['constructor', 'toString', 'nope']) {
    assert.throws(() => approveEvent('planner', row({ tier })), /unknown tier/);
    assert.throws(() => editEvent('planner', row({ tier }), 2), /unknown tier/);
  }
  assert.throws(() => autoAppliedEvent(row({ pct: 2, tier: 'manager' })), /not auto tier/);
});
