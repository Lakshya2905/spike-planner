import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SIGNALS, SKUS } from '../src/data.js';
import { computeUplift } from '../src/engine.js';

const sig = (id) => SIGNALS.find((s) => s.id === id);
const sku = (id) => SKUS.find((k) => k.id === id);

test('deterministic and does not mutate inputs', () => {
  const s = structuredClone(sig('football_d3'));
  const k = structuredClone(sku('cola12'));
  const a = computeUplift(s, k, 'venue', 3);
  const b = computeUplift(s, k, 'venue', 3);
  assert.deepEqual(a, b);
  assert.deepEqual(s, structuredClone(sig('football_d3')));
  assert.deepEqual(k, structuredClone(sku('cola12')));
});

test('storm landfall day says so, not "outside timing window"', () => {
  const p = computeUplift(sig('storm_d11'), sku('water24'), 'grocery', 11, 'landfall');
  assert.equal(p.pct, 0);
  assert.match(p.reason, /landfall day/);
  assert.doesNotMatch(p.reason, /outside its timing window/);
});

test('formula: sensitivity x size x proximity x timing', () => {
  // 0.30 x 55000/50000 x 1.0 x 1.0 = 33.0%
  assert.equal(computeUplift(sig('football_d3'), sku('cola12'), 'venue', 3).pct, 33);
});

test('returns pct, reason, inputs, confidence, provenance', () => {
  const p = computeUplift(sig('heat_a'), sku('sports28'), 'grocery', 5);
  for (const k of ['pct', 'reason', 'inputs', 'confidence', 'provenance']) assert.ok(k in p, k);
  assert.equal(p.confidence, 'medium'); // worst of signal (medium) and sku (high)
});

test('storm landfall dips negative after landfall; miss has no dip', () => {
  assert.ok(computeUplift(sig('storm_d11'), sku('water24'), 'grocery', 12, 'landfall').pct < 0);
  assert.equal(computeUplift(sig('storm_d11'), sku('water24'), 'grocery', 12, 'miss').pct, 0);
});

test('outside the timing window is 0 with a reason', () => {
  const p = computeUplift(sig('football_d3'), sku('cola12'), 'venue', 8);
  assert.equal(p.pct, 0);
  assert.match(p.reason, /outside its timing window/);
});
