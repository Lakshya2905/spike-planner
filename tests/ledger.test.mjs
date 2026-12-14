import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as ledger from '../src/ledger.js';
import { approveEvent, checkpointEvent, editEvent } from '../src/governance.js';
import { run, kill } from '../src/pipeline.js';

const { createLedger, append, planState } = ledger;

test('module exposes no update or delete: only createLedger, append, planState', () => {
  assert.deepEqual(Object.keys(ledger).sort(), ['append', 'createLedger', 'planState']);
});

test('a new ledger starts with one session_started event (reset is logged)', () => {
  const L = createLedger();
  assert.equal(L.events.length, 1);
  assert.equal(L.events[0].type, 'session_started');
  assert.equal(L.events[0].seq, 0);
});

test('events and the events view are frozen; mutating the view changes nothing', () => {
  const L = createLedger();
  assert.throws(() => L.events.push({ type: 'approved' }), TypeError);
  assert.throws(() => { L.events[0].type = 'approved'; }, TypeError);
  assert.throws(() => { L.events = []; }, TypeError);
  assert.equal(L.events.length, 1);
});

test('append rejects hand-built objects', () => {
  const L = createLedger();
  assert.throws(() => append(L, { type: 'approved', role: 'manager', row_key: 'x', payload: {} }), /only unused events/);
  assert.equal(L.events.length, 1);
});

test('append rejects replaying the same draft', () => {
  const L = createLedger();
  const d = checkpointEvent('ingest', {});
  append(L, d);
  assert.throws(() => append(L, d), /only unused events/);
  assert.equal(L.events.length, 2);
});

test('a captured approval cannot be replayed, or edited onto another row', () => {
  const L = createLedger();
  run(L);
  const row = planState(L).rows.find((r) => r.tier === 'planner');
  const d = approveEvent('planner', row);
  append(L, d);
  const n = L.events.length;
  assert.throws(() => append(L, d), /only unused events/);
  assert.equal(L.events.length, n);
  assert.throws(() => { d.row_key = 'other'; }, TypeError);
  assert.throws(() => { d.payload.tier = 'manager'; }, TypeError);
});

test('plan state is a pure function of the events: same events, same state', () => {
  const a = createLedger(); run(a);
  const b = createLedger(); run(b);
  assert.equal(JSON.stringify(planState(a)), JSON.stringify(planState(b)));
  const c = createLedger(); run(c);
  assert.equal(JSON.stringify(planState(b)), JSON.stringify(planState(c)));
});

test('re-running keeps decisions and edits on unchanged proposals; kill reversal survives a re-run', () => {
  const L = createLedger();
  run(L);
  const s = planState(L).rows;
  const ap = s.find((r) => r.tier === 'planner' && r.status === 'pending');
  const ed = s.find((r) => r.tier === 'planner' && r.status === 'pending' && r.row_key !== ap.row_key);
  append(L, approveEvent('planner', ap));
  append(L, editEvent('planner', ed, ed.pct + 1));
  assert.ok(planState(L).rows.some((r) => r.status === 'auto_applied'));
  kill(L);
  assert.ok(planState(L).rows.some((r) => r.status === 'reverted'));
  run(L);
  const after = new Map(planState(L).rows.map((r) => [r.row_key, r]));
  assert.equal(after.get(ap.row_key).status, 'approved');
  assert.equal(after.get(ed.row_key).pct, ed.pct + 1);
  assert.equal(planState(L).rows.filter((r) => r.status === 'auto_applied').length, 0);
});

test('a re-proposal that changes only tier or confidence reopens the row', async () => {
  const { proposedEvent } = await import('../src/governance.js');
  const L = createLedger();
  const r = { row_key: 'k', pct: 8, tier: 'planner', confidence: 'medium', signal_type: 'game' };
  append(L, proposedEvent(r));
  append(L, approveEvent('planner', r));
  append(L, proposedEvent({ ...r, confidence: 'low', tier: 'informs' }));
  assert.equal(planState(L).rows[0].status, 'informs');
});
