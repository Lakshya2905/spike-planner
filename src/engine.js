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

// Per signal, per cell. Missing size abstains ("needs input") instead of defaulting to a number.
// coeffs: manager-approved learned sensitivities keyed `${sku_id}|${type}` (D43); anything absent uses CONFIG.
export function computeUplift(signal, sku, channel, day, scenario = signal.scenario, coeffs = {}) {
  const cls = signal.type === 'heat' || signal.type === 'storm' ? 'weather' : 'event';
  const { curve, offset } = timingKey(signal, day, scenario);
  const timing = offset === null ? undefined : CONFIG.timing_curve[curve]?.[offset];
  const sensitivity = coeffs[`${sku.id}|${signal.type}`] ?? CONFIG.base_sensitivity[sku.id][signal.type];
  const missing = signal.size == null;
  const size_factor = missing ? null : signal.size / CONFIG.size_ref[signal.type];
  const proximity = CONFIG.proximity_factor[cls][channel];
  const inputs = { signal_id: signal.id, sku_id: sku.id, channel, day, scenario, sensitivity, size_factor, proximity, timing: timing ?? 0 };
  const confidence = worst(signal.confidence, sku.confidence);
  const provenance = [...[].concat(signal.provenance), sku.provenance, CONFIG_PROV];
  const base = { signal_type: signal.type, inputs, confidence, provenance };
  const where = signal.venue ? ` at ${signal.venue}` : '';

  if (timing === undefined) {
    // D20: storm timing covers days -3..-1 and +1..+2 only; landfall day itself carries no adjustment in v1.
    const why = signal.type === 'storm' && offset === 0
      ? `day ${day} is landfall day; the v1 timing curve sets no adjustment on landfall day`
      : `day ${day} is outside its timing window`;
    return { pct: 0, reason: `${signal.name}: ${why}`, ...base };
  }
  if (missing) {
    const what = cls === 'event' ? 'attendance' : 'severity';
    return { abstain: 'needs input', missing: ['size'], reason: `${signal.name}${where}: ${what} is missing, so no number is proposed.`, ...base };
  }
  const pct = Math.round(sensitivity * size_factor * proximity * timing * 1000) / 10;
  const size = cls === 'event' ? `about ${fmt(signal.size)} attendance` : `severity ${signal.size}${signal.type === 'storm' ? `, ${scenario} scenario` : ''}`;
  const reason = `${signal.name}${where}, ${size}; ${timingText(signal, offset, scenario)}. ` +
    `${sku.name} ${signal.type} sensitivity ${Math.round(sensitivity * 100)}%, ${channel} weight ${proximity}, size factor ${size_factor.toFixed(2)}, timing ${timing}.`;
  return { pct, reason, ...base };
}

// D28: overlaps add; the sum is capped at +/- max_uplift and flagged, never silently clipped.
export function combineUplift(pcts) {
  const raw = Math.round(pcts.reduce((a, b) => a + b, 0) * 10) / 10;
  const capped = Math.abs(raw) > CONFIG.max_uplift;
  return { pct: capped ? Math.sign(raw) * CONFIG.max_uplift : raw, raw, capped };
}

const WEATHER = new Set(['heat', 'storm']);

// Validate stage: flags, never fixes. Duplicates by venue + day merge into one signal keeping every source;
// weather signals of one type that disagree on size for the same day become conflicts.
export function validateSignals(signals) {
  const list = [];
  const byVenueDay = new Map();
  for (const s of signals) {
    // Only events dedupe; weather signals stay separate so a disagreement surfaces as a conflict.
    const k = s.venue && !WEATHER.has(s.type) ? `${s.type}|${s.venue}|${s.day_start}|${s.day_end}` : null;
    const first = k && byVenueDay.get(k);
    if (first) {
      first.signal_ids.push(s.id);
      first.provenance.push(s.provenance);
      continue;
    }
    const m = { ...s, signal_ids: [s.id], provenance: [s.provenance] };
    if (k) byVenueDay.set(k, m);
    list.push(m);
  }
  const conflicts = [];
  list.forEach((a, i) => list.slice(i + 1).forEach((b) => {
    if (a.type !== b.type || !WEATHER.has(a.type) || a.size == null || b.size == null || a.size === b.size || a.venue !== b.venue) return;
    for (let d = Math.max(a.day_start, b.day_start); d <= Math.min(a.day_end, b.day_end); d++) {
      conflicts.push({ type: a.type, day: d, signals: [a, b], values: [a.size, b.size] });
    }
  }));
  return { signals: list, conflicts };
}

// D22: all proposals across signals, with conflict rows, dedupe, capacity flags and cap flags.
export function proposeAll(signals, skus, baseline, scenario, coeffs = {}) {
  const { signals: list, conflicts } = validateSignals(signals);
  const skuById = new Map(skus.map((k) => [k.id, k]));
  const inConflict = (s, day) => conflicts.some((c) => c.day === day && c.signals.includes(s));
  const rows = [];
  for (const s of list) {
    for (const b of baseline) {
      if (inConflict(s, b.day)) continue;
      const r = computeUplift(s, skuById.get(b.sku_id), b.channel, b.day, s.type === 'storm' ? scenario : s.scenario, coeffs);
      if (!r.abstain && r.pct === 0) continue;
      rows.push({ row_key: `${s.id}|${b.sku_id}|${b.channel}|${b.day}`, signal_id: s.id, signal_ids: s.signal_ids, sku_id: b.sku_id, channel: b.channel, day: b.day, ...r });
    }
  }
  for (const c of conflicts) {
    const [a, z] = c.signals;
    const sources = [...a.provenance, ...z.provenance];
    for (const b of baseline.filter((x) => x.day === c.day)) {
      rows.push({
        row_key: `${a.id}|${b.sku_id}|${b.channel}|${b.day}`, signal_id: a.id, signal_ids: [a.id, z.id],
        sku_id: b.sku_id, channel: b.channel, day: b.day, signal_type: c.type, conflict: true, values: c.values,
        reason: `${a.name}: sources disagree on ${c.type} severity for day ${c.day} (${c.values.join(' vs ')}). Both shown; no number proposed.`,
        confidence: worst(a.confidence, z.confidence, skuById.get(b.sku_id).confidence), provenance: [...sources, CONFIG_PROV],
      });
    }
  }
  // Capacity (all pending) per sku-day, and cap flag per cell.
  const numeric = rows.filter((r) => typeof r.pct === 'number');
  const cell = new Map();
  for (const r of numeric) {
    const k = `${r.sku_id}|${r.channel}|${r.day}`;
    cell.set(k, [...(cell.get(k) ?? []), r.pct]);
  }
  const skuDay = new Map();
  for (const b of baseline) {
    const c = combineUplift(cell.get(`${b.sku_id}|${b.channel}|${b.day}`) ?? []);
    const k = `${b.sku_id}|${b.day}`;
    skuDay.set(k, (skuDay.get(k) ?? 0) + b.cases * (1 + c.pct / 100));
  }
  for (const r of rows) {
    const total = skuDay.get(`${r.sku_id}|${r.day}`);
    r.capacity_flag = typeof r.pct === 'number' && total > skuById.get(r.sku_id).daily_capacity_cases;
    r.capped = typeof r.pct === 'number' && combineUplift(cell.get(`${r.sku_id}|${r.channel}|${r.day}`)).capped;
  }
  return rows;
}

// Forecast derived from plan-state rows. mode: 'approved' (approved + auto_applied) or 'all_pending' (adds pending).
export function adjustedForecast(baseline, rows, mode) {
  const live = { approved: ['approved', 'auto_applied'], all_pending: ['approved', 'auto_applied', 'pending'] }[mode];
  if (!live) throw new Error(`adjustedForecast: unknown mode "${mode}"`);
  return baseline.map((b) => {
    const pcts = rows.filter((r) => r.sku_id === b.sku_id && r.channel === b.channel && r.day === b.day && live.includes(r.status) && typeof r.pct === 'number').map((r) => r.pct);
    const c = combineUplift(pcts);
    return { sku_id: b.sku_id, channel: b.channel, day: b.day, baseline: b.cases, pct: c.pct, capped: c.capped, cases: Math.round(b.cases * (1 + c.pct / 100)) };
  });
}

// Per sku and day: baseline and adjusted cases summed over channels.
export function dailyTotals(adjusted) {
  const m = new Map();
  for (const c of adjusted) {
    const k = `${c.sku_id}|${c.day}`;
    const t = m.get(k) ?? { sku_id: c.sku_id, day: c.day, baseline: 0, cases: 0 };
    t.baseline += c.baseline;
    t.cases += c.cases;
    m.set(k, t);
  }
  return [...m.values()];
}

// Spec: extra loads = ceil(extra cases / cases_per_load); pre-build where adjusted > daily capacity.
// D39: one row per day. Extra cases of every SKU share trucks, so loads = ceil(sum of extra / cases_per_load).
export function planActions(adjusted, skus) {
  const byId = new Map(skus.map((k) => [k.id, k]));
  const days = new Map();
  for (const t of dailyTotals(adjusted)) {
    const sku = byId.get(t.sku_id);
    const extra = t.cases - t.baseline;
    const prebuild = t.cases > sku.daily_capacity_cases;
    if (extra <= 0 && !prebuild) continue;
    const d = days.get(t.day) ?? { day: t.day, skus: [], extra_cases: 0, load_share: 0 };
    d.skus.push({ sku_id: t.sku_id, extra, prebuild, over_by: Math.max(0, t.cases - sku.daily_capacity_cases) });
    if (extra > 0) { d.extra_cases += extra; d.load_share += extra / sku.cases_per_load; }
    days.set(t.day, d);
  }
  return [...days.values()]
    .map(({ load_share, ...d }) => ({ ...d, skus: d.skus.sort((a, b) => a.sku_id.localeCompare(b.sku_id)), extra_loads: Math.ceil(load_share - 1e-9) }))
    .sort((a, b) => a.day - b.day);
}

// Slice 8 (D41): forecast value add. All in percent units of total actual demand.
// WMAPE = sum|forecast - actual| / sum(actual); bias = sum(forecast - actual) / sum(actual);
// FVA = WMAPE(baseline) - WMAPE(plan): positive means the overrides made the forecast better.
// hurting: cells where the plan is further from actual than the baseline was.
export function fva(baseCells, planCells, actualCells) {
  const k = (c) => `${c.sku_id}|${c.channel}|${c.day}`;
  const base = new Map(baseCells.map((c) => [k(c), c.cases]));
  const plan = new Map(planCells.map((c) => [k(c), c.cases]));
  let total = 0, errBase = 0, errPlan = 0, signedBase = 0, signedPlan = 0;
  const hurting = [];
  for (const a of actualCells) {
    const key = k(a), b = base.get(key), p = plan.get(key);
    if (b === undefined || p === undefined) throw new Error(`fva: no forecast for cell ${key}`);
    total += a.cases;
    errBase += Math.abs(b - a.cases); errPlan += Math.abs(p - a.cases);
    signedBase += b - a.cases; signedPlan += p - a.cases;
    if (Math.abs(p - a.cases) > Math.abs(b - a.cases)) hurting.push(key);
  }
  const pctOf = (x) => (x / total) * 100;
  return { wmape_base: pctOf(errBase), wmape_plan: pctOf(errPlan), bias_base: pctOf(signedBase), bias_plan: pctOf(signedPlan), fva_pts: pctOf(errBase - errPlan), hurting };
}

// Slice 8: the model's own arithmetic for one row, as text for the "Why" drawer.
export function upliftFormula(inputs, baseCases) {
  const { sensitivity, size_factor, proximity, timing } = inputs ?? {};
  if (![sensitivity, size_factor, proximity, timing].every(Number.isFinite)) return null;
  const pct = Math.round(sensitivity * size_factor * proximity * timing * 1000) / 10;
  const f = (x) => x.toFixed(2);
  return {
    pct,
    uplift: `uplift = sensitivity ${f(sensitivity)} × size ${f(size_factor)} × channel ${f(proximity)} × timing ${f(timing)} = ${pct > 0 ? '+' : ''}${pct}%`,
    cases: Number.isFinite(baseCases) ? `cases = baseline ${baseCases.toLocaleString('en-US')} × (1 ${pct < 0 ? '-' : '+'} ${Math.abs(pct)}%) = ${Math.round(baseCases * (1 + pct / 100)).toLocaleString('en-US')}` : null,
  };
}

// Slice 8: plan KPIs on the approved plan, one decimal, percent units.
export function planKpis(baseline, approvedCells, actuals, skus, actions) {
  const r1 = (x) => Math.round(x * 10) / 10;
  const f = fva(baseline, approvedCells, actuals);
  const cap = new Map(skus.map((s) => [s.id, s.daily_capacity_cases]));
  const peak = Math.max(...dailyTotals(approvedCells).map((t) => t.cases / cap.get(t.sku_id)));
  return {
    wmape_plan: r1(f.wmape_plan), wmape_base: r1(f.wmape_base), bias_plan: r1(f.bias_plan), fva_pts: r1(f.fva_pts),
    hurting: f.hurting.length, peak_util: Math.round(peak * 100),
    prebuild_days: new Set(actions.filter((d) => d.skus.some((s) => s.prebuild)).map((d) => d.day)).size,
  };
}

// Slice 9 (D42, D45): learn sensitivities from past events. Per SKU and signal type:
// realized sensitivity per event = realized % / (size x channel x timing x 100); new = old + alpha x (mean - old),
// the step capped at +/- max_step of old. Fewer than min_events past events abstains. Never applies itself:
// the result is a proposal a manager must approve (D43). eligible_auto_ceiling is a recommendation only (D45).
export const LEARNING = Object.freeze({ alpha: 0.3, max_step: 0.25, max_step_pct: 25, min_events: 3, min_change: 0.05, eligible_min_events: 6, eligible_hit_rate: 0.75, eligible_ceiling: 8 });

export function learn(history, coeffs = {}) {
  const groups = new Map();
  for (const h of history) {
    const seg = `${h.sku_id}|${h.type}`;
    if (!groups.has(seg)) groups.set(seg, []);
    groups.get(seg).push(h);
  }
  const r3 = (x) => Math.round(x * 1000) / 1000;
  return [...groups.entries()].map(([segment, hs]) => {
    const [sku_id, type] = segment.split('|');
    const old = coeffs[segment] ?? CONFIG.base_sensitivity[sku_id][type];
    const n_events = new Set(hs.map((h) => h.event_id)).size;
    const base = { segment, sku_id, type, old, n_events };
    if (n_events < LEARNING.min_events) return { ...base, abstain: 'needs more history' };
    const mean = (f) => hs.reduce((a, h) => a + f(h), 0) / hs.length;
    const mean_realized = r3(mean((h) => h.realized_pct / (h.size_factor * h.proximity * h.timing * 100)));
    const step = Math.max(-LEARNING.max_step * old, Math.min(LEARNING.max_step * old, LEARNING.alpha * (mean_realized - old)));
    const beat = hs.filter((h) => Math.abs(h.proposed_pct - h.realized_pct) < Math.abs(h.realized_pct)).length;
    return {
      ...base, mean_realized, new: r3(old + step), material: Math.abs(step) >= LEARNING.min_change * old,
      mean_error_pts: Math.round(mean((h) => h.proposed_pct - h.realized_pct) * 10) / 10,
      beat_baseline: beat, records: hs.length,
      eligible_auto_ceiling: n_events >= LEARNING.eligible_min_events && beat / hs.length >= LEARNING.eligible_hit_rate ? LEARNING.eligible_ceiling : null,
    };
  });
}
