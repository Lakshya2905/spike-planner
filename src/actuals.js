// Synthetic actual demand for the back-test (D41). Built from the true signals, not the proposals:
// actual = baseline x (1 + realized effect) x seeded noise of +/- TRUE_INPUTS.noise.
import { SIGNALS, SKUS, BASELINE, SEED, REALIZED, TRUE_INPUTS, rng } from './data.js';
import { computeUplift } from './engine.js';

function build() {
  const r = rng(SEED + 1);
  const truth = SIGNALS.filter((s) => !TRUE_INPUTS.drop.includes(s.id)).map((s) => ({ ...s, size: TRUE_INPUTS.size[s.id] ?? s.size }));
  const skuById = new Map(SKUS.map((k) => [k.id, k]));
  return Object.freeze(BASELINE.map((b) => {
    const effect = truth.reduce((sum, s) => {
      const u = computeUplift(s, skuById.get(b.sku_id), b.channel, b.day, TRUE_INPUTS.scenario);
      return sum + (typeof u.pct === 'number' ? u.pct * REALIZED[s.id] : 0);
    }, 0);
    const noise = 1 + (r() - 0.5) * 2 * TRUE_INPUTS.noise;
    return Object.freeze({ sku_id: b.sku_id, channel: b.channel, day: b.day, cases: Math.round(b.cases * (1 + effect / 100) * noise) });
  }));
}

export const ACTUALS = build();
