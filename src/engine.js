// Pure decision functions. No DOM, no clock, no randomness, never mutates inputs.

// Every coefficient is illustrative, not fitted. Documented in docs/LIMITS.md (slice 6, D18).
export const CONFIG = Object.freeze({
  version: 'config-v1-illustrative',
  // Fraction of baseline added at full size, full proximity, peak timing.
  base_sensitivity: Object.freeze({
    cola12: Object.freeze({ game: 0.30, concert: 0.25, heat: 0.06, storm: 0.10 }),
    citrus20: Object.freeze({ game: 0.35, concert: 0.20, heat: 0.08, storm: 0.06 }),
    sports28: Object.freeze({ game: 0.25, concert: 0.10, heat: 0.18, storm: 0.12 }),
    water24: Object.freeze({ game: 0.30, concert: 0.35, heat: 0.20, storm: 0.40 }),
    lemonlime2l: Object.freeze({ game: 0.25, concert: 0.20, heat: 0.06, storm: 0.10 }),
    sparkling8: Object.freeze({ game: 0.10, concert: 0.20, heat: 0.08, storm: 0.04 }),
  }),
  // size / reference: attendance for events, severity for weather.
  size_ref: Object.freeze({ game: 50000, concert: 10000, heat: 2, storm: 3 }),
  // D19: keyed by signal class, then channel.
  proximity_factor: Object.freeze({
    event: Object.freeze({ grocery: 0.15, cstore: 0.5, venue: 1.0 }),
    weather: Object.freeze({ grocery: 1.0, cstore: 0.8, venue: 0.5 }),
  }),
  // Multiplier by day offset from the signal. Storm offsets are relative to landfall day.
  timing_curve: Object.freeze({
    game: Object.freeze({ '-1': 0.4, 0: 1.0 }),
    concert: Object.freeze({ '-1': 0.4, 0: 1.0 }),
    heat: Object.freeze({ 0: 1.0 }), // applied to each hot day
    storm_landfall: Object.freeze({ '-3': 0.4, '-2': 0.7, '-1': 1.0, 1: -0.5, 2: -0.25 }),
    storm_miss: Object.freeze({ '-2': 0.2, '-1': 0.3 }),
  }),
  max_uplift: 60, // percent; enforced with a flag in slice 3
});

const CONFIG_PROV = Object.freeze({ source: CONFIG.version, as_of: 'sample day 0', synthetic: true });
const RANK = { high: 3, medium: 2, low: 1 };
const worst = (...cs) => cs.reduce((a, b) => (RANK[b] < RANK[a] ? b : a));
const fmt = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

function timingKey(signal, day, scenario) {
  if (signal.type === 'heat') return { curve: 'heat', offset: day >= signal.day_start && day <= signal.day_end ? 0 : null };
  if (signal.type === 'storm') return { curve: `storm_${scenario}`, offset: day - signal.day_start };
  return { curve: signal.type, offset: day - signal.day_start };
}

function timingText(signal, offset, scenario) {
  if (signal.type === 'heat') return 'hot day';
  if (signal.type === 'storm') {
    if (offset < 0) return `${-offset} day${offset === -1 ? '' : 's'} before ${scenario === 'miss' ? 'forecast landfall, storm misses' : 'landfall'} (pull-forward)`;
    return `${offset} day${offset === 1 ? '' : 's'} after landfall (dip)`;
  }
  return offset === 0 ? 'day of event' : 'day before event';
}

// First version (slice 1): formula only. Abstain, conflict, dedupe and cap flag arrive in slice 3.
export function computeUplift(signal, sku, channel, day, scenario = signal.scenario) {
  const cls = signal.type === 'heat' || signal.type === 'storm' ? 'weather' : 'event';
  const { curve, offset } = timingKey(signal, day, scenario);
  const timing = offset === null ? undefined : CONFIG.timing_curve[curve]?.[offset];
  const sensitivity = CONFIG.base_sensitivity[sku.id][signal.type];
  const size_factor = signal.size / CONFIG.size_ref[signal.type];
  const proximity = CONFIG.proximity_factor[cls][channel];
  const inputs = { signal_id: signal.id, sku_id: sku.id, channel, day, scenario, sensitivity, size_factor, proximity, timing: timing ?? 0 };
  const confidence = worst(signal.confidence, sku.confidence);
  const provenance = [signal.provenance, sku.provenance, CONFIG_PROV];

  if (timing === undefined) {
    // Spec defines storm timing for days -3..-1 and +1..+2 only; landfall day itself carries no adjustment in v1.
    const why = signal.type === 'storm' && offset === 0
      ? `day ${day} is landfall day; the v1 timing curve sets no adjustment on landfall day`
      : `day ${day} is outside its timing window`;
    return { pct: 0, reason: `${signal.name}: ${why}`, inputs, confidence, provenance };
  }
  const pct = Math.round(sensitivity * size_factor * proximity * timing * 1000) / 10;
  const where = signal.venue ? ` at ${signal.venue}` : '';
  const size = cls === 'event' ? `about ${fmt(signal.size)} attendance` : `severity ${signal.size}${signal.type === 'storm' ? `, ${scenario} scenario` : ''}`;
  const reason = `${signal.name}${where}, ${size}; ${timingText(signal, offset, scenario)}. ` +
    `${sku.name} ${signal.type} sensitivity ${Math.round(sensitivity * 100)}%, ${channel} weight ${proximity}, size factor ${size_factor.toFixed(2)}, timing ${timing}.`;
  return { pct, reason, inputs, confidence, provenance };
}
