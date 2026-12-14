import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SIGNALS, SKUS } from '../src/data.js';
import { computeUplift, combineUplift, validateSignals, proposeAll, adjustedForecast } from '../src/engine.js';
import { BASELINE } from '../src/data.js';

test('missing size abstains with no number (trap 1 mechanism)', () => {
  const r = computeUplift(SIGNALS.find((s) => s.id === 'minor_bb_d12'), SKUS[0], 'venue', 12);
  assert.equal(r.abstain, 'needs input');
  assert.equal('pct' in r, false);
});

test('combineUplift caps symmetrically and flags (D28)', () => {
  assert.deepEqual(combineUplift([45, 30]), { pct: 60, raw: 75, capped: true });
  assert.deepEqual(combineUplift([-50, -20]), { pct: -60, raw: -70, capped: true });
  assert.deepEqual(combineUplift([10, 5]), { pct: 15, raw: 15, capped: false });
  assert.deepEqual(combineUplift([]), { pct: 0, raw: 0, capped: false });
});

test('validate dedupes by venue + day keeping both sources, and flags weather conflicts', () => {
  const { signals, conflicts } = validateSignals(SIGNALS);
  const concert = signals.filter((s) => s.venue === 'Red Hat Amphitheater');
  assert.equal(concert.length, 1);
  assert.deepEqual(concert[0].signal_ids, ['concert_a', 'concert_b']);
  assert.equal(concert[0].provenance.length, 2);
  assert.deepEqual(conflicts.map((c) => [c.day, c.values]), [[5, [2, 3]]]);
});

test('proposeAll never mutates its inputs and is deterministic', () => {
  const before = JSON.stringify(SIGNALS);
  const a = JSON.stringify(proposeAll(SIGNALS, SKUS, BASELINE, 'landfall'));
  assert.equal(a, JSON.stringify(proposeAll(SIGNALS, SKUS, BASELINE, 'landfall')));
  assert.equal(JSON.stringify(SIGNALS), before);
});

test('adjustedForecast refuses an unknown mode instead of defaulting', () => {
  assert.throws(() => adjustedForecast(BASELINE, [], 'everything'), /unknown mode/);
});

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

test('dedupe needs the same type; conflicts need weather with two known sizes', () => {
  const base = { venue: null, day_start: 5, day_end: 5, confidence: 'high', provenance: 'p', name: 'x' };
  const twoEvents = validateSignals([{ ...base, id: 'g', type: 'game', venue: 'V', size: 10 }, { ...base, id: 'c', type: 'concert', venue: 'V', size: 20 }]);
  assert.equal(twoEvents.signals.length, 2);
  const noVenue = validateSignals([{ ...base, id: 'a', type: 'game', size: 10 }, { ...base, id: 'b', type: 'game', size: 20 }]);
  assert.equal(noVenue.conflicts.length, 0);
  const missing = validateSignals([{ ...base, id: 'h1', type: 'heat', size: 2 }, { ...base, id: 'h2', type: 'heat', size: null }]);
  assert.equal(missing.conflicts.length, 0);
});

test('weather with two known, different sizes on the same days is a conflict, even with a venue', () => {
  const base = { day_start: 5, day_end: 6, confidence: 'high', provenance: 'p', name: 'x' };
  const noVenue = validateSignals([{ ...base, id: 'h1', type: 'heat', venue: null, size: 2 }, { ...base, id: 'h2', type: 'heat', venue: null, size: 3 }]);
  assert.deepEqual(noVenue.conflicts.map((c) => c.day), [5, 6]);
  const venue = validateSignals([{ ...base, id: 'h1', type: 'heat', venue: 'V', size: 2 }, { ...base, id: 'h2', type: 'heat', venue: 'V', size: 3, day_end: 7 }]);
  assert.equal(venue.signals.length, 2);
  assert.deepEqual(venue.conflicts.map((c) => c.day), [5, 6]);
});

test('D39 planActions: one row per day, SKUs share trucks, pre-build only over capacity', async () => {
  const { planActions } = await import('../src/engine.js');
  const s = { id: 's', cases_per_load: 100, daily_capacity_cases: 1000 };
  const t = { id: 't', cases_per_load: 50, daily_capacity_cases: 5000 };
  const adj = [
    { sku_id: 's', channel: 'a', day: 1, baseline: 500, cases: 650 },
    { sku_id: 's', channel: 'b', day: 1, baseline: 300, cases: 401 },
    { sku_id: 't', channel: 'a', day: 1, baseline: 100, cases: 120 },
    { sku_id: 's', channel: 'a', day: 2, baseline: 500, cases: 530 },
    { sku_id: 't', channel: 'a', day: 2, baseline: 100, cases: 135 },
    { sku_id: 's', channel: 'a', day: 3, baseline: 500, cases: 500 },
  ];
  assert.deepEqual(planActions(adj, [s, t]), [
    { day: 1, extra_cases: 271, extra_loads: 3, skus: [{ sku_id: 's', extra: 251, prebuild: true, over_by: 51 }, { sku_id: 't', extra: 20, prebuild: false, over_by: 0 }] },
    { day: 2, extra_cases: 65, extra_loads: 1, skus: [{ sku_id: 's', extra: 30, prebuild: false, over_by: 0 }, { sku_id: 't', extra: 35, prebuild: false, over_by: 0 }] },
  ]);
});
