import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLedger, append, planState } from '../src/ledger.js';
import { run, kill } from '../src/pipeline.js';
import { approveEvent } from '../src/governance.js';
import { renderExport, copyExport } from '../src/exports.js';

const fresh = () => { const L = createLedger(); run(L); return L; };

test('approved section holds only approved and auto-applied rows; pending only as counts', () => {
  const L = fresh();
  const s = planState(L).rows;
  const r = s.find((x) => x.tier === 'planner' && x.status === 'pending');
  append(L, approveEvent('planner', r));
  const out = renderExport(L);
  const live = planState(L).rows.filter((x) => ['approved', 'auto_applied'].includes(x.status)).map((x) => x.row_key).sort();
  assert.deepEqual([...out.approved_keys].sort(), live);
  assert.ok(out.approved_keys.includes(r.row_key));
  assert.equal(out.approved_keys.filter((k) => out.pending_keys.includes(k)).length, 0);
  const [, awaiting] = out.text.split('AWAITING SIGN-OFF');
  assert.match(awaiting, /\d+ manager/);
  assert.equal(out.text.split('\n').filter((l) => l.startsWith('- ') && l.includes('approved by')).length, 1);
});

test('dry run writes nothing; copy logs one exported event with the role and keys', async () => {
  const L = fresh();
  const before = L.events.length;
  const preview = renderExport(L);
  assert.equal(L.events.length, before);
  let written = null;
  await copyExport(L, 'manager', preview, async (t) => { written = t; });
  assert.equal(written, preview.text);
  const e = L.events.at(-1);
  assert.deepEqual([e.type, e.role, e.payload.lines], ['exported', 'manager', preview.approved_keys.length]);
});

test('copy refuses a stale preview and logs nothing if the clipboard write fails', async () => {
  const L = fresh();
  const preview = renderExport(L);
  kill(L);
  await assert.rejects(copyExport(L, 'planner', preview, async () => {}), /no longer approved/);
  const L2 = fresh();
  const p2 = renderExport(L2);
  const n = L2.events.length;
  await assert.rejects(copyExport(L2, 'planner', p2, async () => { throw new Error('clipboard denied'); }), /clipboard denied/);
  assert.equal(L2.events.length, n);
  await assert.rejects(copyExport(L2, 'engine', p2, async () => {}), /not a person role/);
});
