// Slice 9 (D42): seeded past events for the learning loop. Learning reads only this, never the current
// fortnight's actuals, so Plan quality stays an out-of-sample score.
// Each record: what the model proposed at peak timing for one SKU, and what really happened.
// Realized = proposed x the true share for that signal type (same world as src/actuals.js) x seeded noise.
import { SKUS, SEED, rng, HISTORY_TRUTH } from './data.js';
import { CONFIG } from './engine.js';

function build() {
  const r = rng(SEED + 2);
  const out = [];
  for (const [type, { events, size_lo, size_hi, share }] of Object.entries(HISTORY_TRUTH.types)) {
    const channel = type === 'heat' || type === 'storm' ? 'grocery' : 'venue';
    const cls = channel === 'grocery' ? 'weather' : 'event';
    for (let i = 1; i <= events; i++) {
      const size = Math.round(size_lo + r() * (size_hi - size_lo));
      for (const k of SKUS) {
        const size_factor = size / CONFIG.size_ref[type];
        const proximity = CONFIG.proximity_factor[cls][channel];
        const proposed = CONFIG.base_sensitivity[k.id][type] * size_factor * proximity * 100;
        const noise = 1 + (r() - 0.5) * 2 * HISTORY_TRUTH.noise;
        out.push(Object.freeze({
          event_id: `${type}_past_${i}`, type, sku_id: k.id, channel, size, size_factor, proximity, timing: 1,
          proposed_pct: Math.round(proposed * 10) / 10,
          realized_pct: Math.round(proposed * share * noise * 10) / 10,
          provenance: Object.freeze({ source: 'synthetic history', synthetic: true }),
        }));
      }
    }
  }
  return Object.freeze(out);
}

export const HISTORY = build();
