import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLedger, planState } from '../src/ledger.js';
import { run, kill } from '../src/pipeline.js';

test('run writes one checkpoint per stage, in order', () => {
  const L = createLedger();
  run(L);
  assert.deepEqual(L.events.filter((e) => e.type === 'checkpoint').map((e) => e.payload.stage), ['ingest', 'validate', 'propose', 'govern']);
});

test('every event carries a role; the engine never decides', () => {
  const L = createLedger();
  run(L);
  for (const e of L.events) assert.ok(['engine', 'planner', 'manager'].includes(e.role));
  assert.equal(L.events.filter((e) => e.role === 'engine' && ['approved', 'rejected', 'edited'].includes(e.type)).length, 0);
});

test('kill reverts every auto-applied row in one event; second kill is a no-op (D9)', () => {
  const L = createLedger();
  run(L);
  const auto = planState(L).rows.filter((r) => r.status === 'auto_applied').length;
  assert.ok(auto > 0);
  kill(L, 'manager');
  kill(L, 'planner');
  const killed = L.events.filter((e) => e.type === 'killed');
  assert.equal(killed.length, 1);
  assert.equal(killed[0].role, 'manager');
  assert.equal(killed[0].payload.row_keys.length, auto);
  assert.equal(planState(L).rows.filter((r) => r.status === 'reverted').length, auto);
});

test('after kill, a re-run auto-applies nothing (D9)', () => {
  const L = createLedger();
  run(L);
  kill(L);
  run(L);
  assert.equal(planState(L).rows.filter((r) => r.status === 'auto_applied').length, 0);
  assert.equal(L.events.filter((e) => e.type === 'checkpoint' && e.payload.stage === 'govern').at(-1).payload.auto_applied, 0);
});

test('kill by the engine is refused', () => {
  const L = createLedger();
  run(L);
  assert.throws(() => kill(L, 'engine'), /not a person role/);
});

test('D30: storm toggle logs the choice, swaps storm rows, keeps other decisions', async () => {
  const { setScenario } = await import('../src/pipeline.js');
  const { approveEvent } = await import('../src/governance.js');
  const { append } = await import('../src/ledger.js');
  const L = createLedger();
  run(L);
  const game = planState(L).rows.find((r) => r.signal_type === 'game' && r.tier === 'planner' && r.status === 'pending');
  append(L, approveEvent('planner', game));
  const landfallStorm = planState(L).rows.filter((r) => r.signal_type === 'storm').length;
  setScenario(L, 'miss', 'manager');
  const s = planState(L);
  assert.equal(s.scenario, 'miss');
  assert.equal(L.events.filter((e) => e.type === 'scenario_changed').at(-1).role, 'manager');
  assert.ok(s.rows.filter((r) => r.signal_type === 'storm').every((r) => r.inputs.scenario === 'miss'));
  assert.notEqual(s.rows.filter((r) => r.signal_type === 'storm').length, landfallStorm);
  assert.equal(s.rows.find((r) => r.row_key === game.row_key).status, 'approved');
  assert.throws(() => setScenario(L, 'landfall', 'engine'), /not a person role/);
});

test('a re-run does not log duplicate auto_applied events', () => {
  const L = createLedger();
  run(L);
  const n = L.events.filter((e) => e.type === 'auto_applied').length;
  run(L);
  assert.equal(L.events.filter((e) => e.type === 'auto_applied').length, n);
});
