// Slice 1 riskiest-assumption check: print 10 sample proposals for a planner to judge. Never touches a ledger (D3).
import { SIGNALS, SKUS, baselineFor } from '../src/data.js';
import { computeUplift } from '../src/engine.js';

// Covers every signal type, all 3 channels, and storm landfall vs miss.
const SAMPLES = [
  ['football_d3', 'cola12', 'venue', 3],
  ['football_d3', 'citrus20', 'cstore', 2],
  ['football_d3', 'water24', 'grocery', 3],
  ['hockey_d6', 'citrus20', 'venue', 6],
  ['concert_a', 'water24', 'venue', 9],
  ['heat_a', 'sports28', 'grocery', 5],
  ['heat_a', 'water24', 'cstore', 4],
  ['storm_d11', 'water24', 'grocery', 10, 'landfall'],
  ['storm_d11', 'water24', 'grocery', 12, 'landfall'],
  ['storm_d11', 'water24', 'grocery', 10, 'miss'],
];

const rows = SAMPLES.map(([sid, skuId, channel, day, scenario], i) => {
  const signal = SIGNALS.find((s) => s.id === sid);
  const sku = SKUS.find((k) => k.id === skuId);
  const base = baselineFor(skuId, channel, day);
  const p = computeUplift(signal, sku, channel, day, scenario ?? signal.scenario);
  const extra = Math.round((base.cases * p.pct) / 100);
  return { n: i + 1, signal: sid + (scenario ? `/${scenario}` : ''), sku: skuId, channel, day: `${day} ${base.weekday}`, baseline: base.cases, pct: p.pct, extra, confidence: p.confidence, reason: p.reason };
});

const cols = ['n', 'signal', 'sku', 'channel', 'day', 'baseline', 'pct', 'extra', 'confidence'];
const w = Object.fromEntries(cols.map((c) => [c, Math.max(c.length, ...rows.map((r) => String(r[c]).length))]));
console.log(cols.map((c) => c.padEnd(w[c])).join('  '));
for (const r of rows) console.log(cols.map((c) => String(r[c]).padEnd(w[c])).join('  '));
console.log('\nReasons:');
for (const r of rows) console.log(`${r.n}. ${r.reason}`);
