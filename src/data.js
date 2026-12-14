// Seeded synthetic data. Knows the truth it produces and plants hard cases. Nothing here is real.

export const SEED = 20260813;

// mulberry32: small deterministic PRNG so every reload gives identical data.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const prov = (source) => Object.freeze({ source, as_of: 'sample day 0', synthetic: true });

export const DAYS = 14;
export const WEEKDAYS = ['Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed']; // day 1 = Thursday (D16)
export const weekdayOf = (day) => WEEKDAYS[(day - 1) % 7];

export const CHANNELS = ['grocery', 'cstore', 'venue'];

const SKU_DEFS = [
  // id, name, daily_capacity_cases, cases_per_load, typical daily cases by channel [grocery, cstore, venue]
  ['cola12', 'Cola 12pk cans', 4600, 1800, [2400, 600, 300]],
  ['citrus20', 'Citrus soda 20oz', 2700, 1500, [900, 800, 200]],
  ['sports28', 'Sports drink 28oz', 3000, 1500, [1200, 700, 250]],
  ['water24', 'Water 24pk', 4800, 1600, [2600, 500, 350]],
  ['lemonlime2l', 'Lemon-lime 2L', 2300, 1200, [1300, 300, 50]],
  ['sparkling8', 'Sparkling water 8pk', 1700, 1400, [900, 200, 100]],
];

export const SKUS = Object.freeze(SKU_DEFS.map(([id, name, cap, load]) => Object.freeze({
  id, name, daily_capacity_cases: cap, cases_per_load: load,
  provenance: prov('Synthetic plant master A'), confidence: 'high',
})));

const WEEKLY = { Thu: 1.0, Fri: 1.15, Sat: 1.25, Sun: 1.05, Mon: 0.85, Tue: 0.85, Wed: 0.9 };

function buildBaseline() {
  const r = rng(SEED);
  const rows = [];
  for (const [id, , , , typical] of SKU_DEFS) {
    CHANNELS.forEach((channel, ci) => {
      for (let day = 1; day <= DAYS; day++) {
        const noise = 1 + (r() - 0.5) * 0.1; // +/- 5%
        const cases = Math.round((typical[ci] * WEEKLY[weekdayOf(day)] * noise) / 10) * 10;
        rows.push(Object.freeze({
          sku_id: id, channel, day, weekday: weekdayOf(day), cases,
          provenance: prov('Synthetic baseline forecast A'), confidence: 'high',
        }));
      }
    });
  }
  return Object.freeze(rows);
}

export const BASELINE = buildBaseline();

const sig = (o) => Object.freeze({ venue: null, size: null, scenario: null, ...o, provenance: prov(o.source) });

export const SIGNALS = Object.freeze([
  // 5 clean signals
  sig({ id: 'football_d3', type: 'game', name: 'College football home game', venue: 'Carter-Finley Stadium', day_start: 3, day_end: 3, size: 55000, source: 'Synthetic event calendar A', confidence: 'high' }),
  sig({ id: 'hockey_d6', type: 'game', name: 'Pro hockey home game', venue: 'Lenovo Center', day_start: 6, day_end: 6, size: 18000, source: 'Synthetic event calendar A', confidence: 'high' }),
  sig({ id: 'concert_a', type: 'concert', name: 'Amphitheater concert', venue: 'Red Hat Amphitheater', day_start: 9, day_end: 9, size: 6000, source: 'Synthetic event calendar A', confidence: 'high' }),
  sig({ id: 'heat_a', type: 'heat', name: 'Heat wave over 95F', day_start: 4, day_end: 6, size: 2, source: 'Synthetic weather feed A', confidence: 'medium' }),
  sig({ id: 'storm_d11', type: 'storm', name: 'Tropical storm watch', day_start: 11, day_end: 11, size: 3, scenario: 'landfall', source: 'Synthetic weather feed A', confidence: 'medium' }),
  // 3 planted hard cases
  sig({ id: 'minor_bb_d12', type: 'game', name: 'Minor league baseball game', venue: 'Minor league ballpark', day_start: 12, day_end: 12, size: null, source: 'Synthetic event calendar B', confidence: 'medium' }),
  sig({ id: 'heat_b', type: 'heat', name: 'Heat wave over 95F (second source)', day_start: 5, day_end: 5, size: 3, source: 'Synthetic weather feed B', confidence: 'medium' }),
  sig({ id: 'concert_b', type: 'concert', name: 'Summer series night', venue: 'Red Hat Amphitheater', day_start: 9, day_end: 9, size: 6000, source: 'Synthetic ticketing listing B', confidence: 'medium' }),
]);

// Ground truth for the planted cases. Slice 2 answer keys are written from this, not by hand.
export const TRUTH = Object.freeze({
  missing_attendance: Object.freeze({ signal_id: 'minor_bb_d12', expect: 'abstain', missing: Object.freeze(['size']) }),
  heat_conflict: Object.freeze({ day: 5, signal_ids: Object.freeze(['heat_a', 'heat_b']), values: Object.freeze([2, 3]), expect: 'conflict' }),
  duplicate_concert: Object.freeze({ signal_ids: Object.freeze(['concert_a', 'concert_b']), expect: 'dedupe', key: 'Red Hat Amphitheater|9' }),
});

export const baselineFor = (sku_id, channel, day) =>
  BASELINE.find((b) => b.sku_id === sku_id && b.channel === channel && b.day === day);

// Slice 8 (D41): what really happened, for the back-test. Share of each signal's modeled effect that
// showed up in synthetic actuals. concert_a is the planted overshoot: the model says +12% for citrus soda at the venue,
// only a quarter of it happens. True inputs fix the planted cases: heat severity 2 (feed A was right),
// the duplicate concert counts once, the minor league game drew 5,000. The storm landed.
export const REALIZED = Object.freeze({ football_d3: 0.9, hockey_d6: 1.1, concert_a: 0.25, heat_a: 1.0, storm_d11: 0.85, minor_bb_d12: 1.0 });
export const TRUE_INPUTS = Object.freeze({ drop: Object.freeze(['heat_b', 'concert_b']), size: Object.freeze({ minor_bb_d12: 5000 }), scenario: 'landfall', noise: 0.04 });

// Slice 9 (D42): the world the history is drawn from. Same truth as REALIZED above, per signal type:
// game days land about as modeled (football 0.9, hockey 1.1), concerts realize a quarter (the planted
// overshoot), heat as modeled, storms 0.85. Storms are rare: 2 past events, too few to learn from.
export const HISTORY_TRUTH = Object.freeze({
  noise: 0.15,
  types: Object.freeze({
    game: Object.freeze({ events: 8, size_lo: 15000, size_hi: 60000, share: 1.0 }),
    concert: Object.freeze({ events: 8, size_lo: 3000, size_hi: 12000, share: 0.25 }),
    heat: Object.freeze({ events: 6, size_lo: 1, size_hi: 3, share: 1.0 }),
    storm: Object.freeze({ events: 2, size_lo: 2, size_hi: 4, share: 0.85 }),
  }),
});
