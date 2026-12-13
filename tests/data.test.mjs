import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SKUS, BASELINE, SIGNALS, TRUTH, CHANNELS, DAYS } from '../src/data.js';

test('generator is deterministic: same seed, byte-identical data', async () => {
  const again = await import(`../src/data.js?again=${Date.now()}`);
  assert.equal(JSON.stringify(again.BASELINE), JSON.stringify(BASELINE));
  assert.equal(JSON.stringify(again.SIGNALS), JSON.stringify(SIGNALS));
});

test('baseline covers every sku x channel x day, rounded to 10', () => {
  assert.equal(BASELINE.length, SKUS.length * CHANNELS.length * DAYS);
  for (const b of BASELINE) assert.equal(b.cases % 10, 0);
});

test('every sku, baseline and signal value carries provenance and confidence', () => {
  for (const v of [...SKUS, ...BASELINE, ...SIGNALS]) {
    assert.equal(v.provenance.synthetic, true);
    assert.ok(v.provenance.source && v.provenance.as_of);
    assert.ok(['high', 'medium', 'low'].includes(v.confidence));
  }
});

test('records are frozen', () => {
  assert.ok(Object.isFrozen(SIGNALS) && Object.isFrozen(SIGNALS[0]) && Object.isFrozen(BASELINE[0]));
});

test('all 3 planted hard cases exist and match TRUTH', () => {
  const byId = Object.fromEntries(SIGNALS.map((s) => [s.id, s]));
  assert.equal(byId[TRUTH.missing_attendance.signal_id].size, null);
  const [a, b] = TRUTH.heat_conflict.signal_ids.map((id) => byId[id]);
  assert.deepEqual([a.size, b.size], [...TRUTH.heat_conflict.values]);
  for (const s of [a, b]) assert.ok(s.day_start <= TRUTH.heat_conflict.day && TRUTH.heat_conflict.day <= s.day_end);
  const [c1, c2] = TRUTH.duplicate_concert.signal_ids.map((id) => byId[id]);
  assert.equal(`${c1.venue}|${c1.day_start}`, TRUTH.duplicate_concert.key);
  assert.equal(`${c2.venue}|${c2.day_start}`, TRUTH.duplicate_concert.key);
  assert.notEqual(c1.provenance.source, c2.provenance.source);
});
