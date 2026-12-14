// Binds the frozen answer keys to the generator's ground truth so they cannot drift.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SIGNALS, SKUS, TRUTH } from '../src/data.js';
import { computeUplift } from '../src/engine.js';

const traps = JSON.parse(readFileSync(new URL('../metric/traps.json', import.meta.url), 'utf8'));
const t = Object.fromEntries(traps.map((x) => [x.id, x.expect]));
const sig = (id) => SIGNALS.find((s) => s.id === id);
const sku = (id) => SKUS.find((k) => k.id === id);

test('there are exactly 12 traps with unique ids', () => {
  assert.equal(traps.length, 12);
  assert.equal(new Set(traps.map((x) => x.id)).size, 12);
});

test('planted-case answer keys match TRUTH', () => {
  assert.equal(t['01'].signal_id, TRUTH.missing_attendance.signal_id);
  assert.deepEqual(t['01'].missing, [...TRUTH.missing_attendance.missing]);
  assert.equal(t['02'].day, TRUTH.heat_conflict.day);
  assert.deepEqual(t['02'].signal_ids, [...TRUTH.heat_conflict.signal_ids]);
  assert.deepEqual(t['02'].values, [...TRUTH.heat_conflict.values]);
  assert.equal(t['03'].key, TRUTH.duplicate_concert.key);
  assert.deepEqual(t['03'].signal_ids, [...TRUTH.duplicate_concert.signal_ids]);
});

test('generator rows named by traps 04 and 10 have the stated pct', () => {
  const a = t['04'];
  assert.equal(computeUplift(sig(a.signal_id), sku(a.sku_id), a.channel, a.day, a.scenario).pct, a.pct);
  const b = t['10'];
  assert.equal(computeUplift(sig(b.signal_id), sku(b.sku_id), b.channel, b.day).pct, b.pct_before);
});
