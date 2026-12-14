import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as ledger from '../src/ledger.js';
import { approveEvent, checkpointEvent } from '../src/governance.js';
import { run } from '../src/pipeline.js';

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
  assert.throws(() => L.events.push({ type: 'approved' }));
  assert.throws(() => { L.events[0].type = 'approved'; });
  assert.throws(() => { L.events = []; });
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

test('a captured approval cannot be replayed onto another row by editing it', () => {
  const L = createLedger();
  run(L);
  const row = planState(L).rows.find((r) => r.tier === 'planner');
  const d = approveEvent('planner', row);
  assert.throws(() => { d.row_key = 'other'; });
  assert.throws(() => { d.payload.tier = 'manager'; });
});

test('plan state is a pure function of the events: same events, same state', () => {
  const a = createLedger(); run(a);
  const b = createLedger(); run(b);
  assert.equal(JSON.stringify(planState(a)), JSON.stringify(planState(b)));
  assert.equal(JSON.stringify(planState(a)), JSON.stringify(planState(a)));
});
