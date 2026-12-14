// Red metric runner. Prints PASS/FAIL per trap with the baseline; exits non-zero if passes fall below the floor.
// D13: a missing module or function is a FAIL with the reason, never a crash.
//
// Contract the traps call (approved 2026-12-13, slice 2 bullet 2):
//   engine:     computeUplift(signal, sku, channel, day, scenario) -> {pct, ...} | {abstain, missing}
//               proposeAll(signals, skus, baseline, scenario) -> rows {row_key, signal_id, signal_ids, sku_id, channel, day, pct | conflict+values | abstain}
//               combineUplift(pcts) -> {pct, raw, capped}
//   governance: assignTier(row) -> 'auto'|'planner'|'manager'|'informs'; approveEvent(role, row) throws below tier; editEvent(role, row, pct)
//   ledger:     createLedger() -> {events}; append(ledger, event); planState(ledger) -> {rows: [{row_key, status, tier, ...}]}
//   pipeline:   run(ledger); kill(ledger)
//   exports:    renderExport(ledger) -> {text, approved_keys, pending_keys}
//   row_key = `${signal_id}|${sku_id}|${channel}|${day}`
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SIGNALS, SKUS, BASELINE } from '../src/data.js';

const dir = fileURLToPath(new URL('.', import.meta.url));
const floors = JSON.parse(readFileSync(dir + 'floors.json', 'utf8'));
const traps = JSON.parse(readFileSync(dir + 'traps.json', 'utf8'));

// Missing means the file itself is absent; a broken import inside an existing module surfaces its own error.
async function mod(name) {
  const url = new URL(`../src/${name}.js`, import.meta.url);
  if (!existsSync(url)) throw new Error(`src/${name}.js not found`);
  return import(url);
}
async function fn(name, f) {
  const m = await mod(name);
  if (typeof m[f] !== 'function') throw new Error(`${f}() missing in src/${name}.js`);
  return m[f];
}
const sig = (id) => SIGNALS.find((s) => s.id === id);
const sku = (id) => SKUS.find((k) => k.id === id);
const key = (e) => `${e.signal_id}|${e.sku_id}|${e.channel}|${e.day}`;
const check = (ok, why) => { if (!ok) throw new Error(why); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function freshRun() {
  const [createLedger, run, planState] = [await fn('ledger', 'createLedger'), await fn('pipeline', 'run'), await fn('ledger', 'planState')];
  const L = createLedger();
  run(L);
  return { L, rows: planState(L).rows, planState };
}

const RUN = {
  async '01'(e) {
    const r = (await fn('engine', 'computeUplift'))(sig(e.signal_id), sku('water24'), 'venue', 12);
    check(r.abstain === e.abstain, `expected abstain "${e.abstain}", got ${JSON.stringify(r.abstain ?? r.pct)}`);
    check(same(r.missing, e.missing), `expected missing ${JSON.stringify(e.missing)}, got ${JSON.stringify(r.missing)}`);
    check(typeof r.pct !== 'number', `abstained row still carries pct ${r.pct}`);
  },
  async '02'(e) {
    const rows = (await fn('engine', 'proposeAll'))(SIGNALS, SKUS, BASELINE, 'landfall');
    const assignTier = await fn('governance', 'assignTier');
    const heat = rows.filter((r) => r.day === e.day && e.signal_ids.some((id) => (r.signal_ids ?? [r.signal_id]).includes(id)));
    check(heat.length > 0, `no day-${e.day} heat rows`);
    for (const r of heat) {
      check(r.conflict === true, `row ${r.row_key} not marked conflict`);
      check(same([...r.values].sort(), e.values), `row ${r.row_key} values ${JSON.stringify(r.values)}`);
      check(assignTier(r) === e.tier, `row ${r.row_key} tier ${assignTier(r)}, expected ${e.tier}`);
    }
  },
  async '03'(e) {
    const rows = (await fn('engine', 'proposeAll'))(SIGNALS, SKUS, BASELINE, 'landfall');
    const [venue, day] = e.key.split('|');
    const concert = rows.filter((r) => r.day === Number(day) && e.signal_ids.some((id) => (r.signal_ids ?? [r.signal_id]).includes(id)));
    check(concert.length > 0, `no rows for ${venue} day ${day}`);
    check(new Set(concert.map((r) => r.signal_id)).size === e.signals, `expected ${e.signals} signal, got ${new Set(concert.map((r) => r.signal_id)).size}`);
    for (const r of concert) check(e.signal_ids.every((id) => r.signal_ids?.includes(id)), `row ${r.row_key} missing a source id`);
  },
  async '04'(e) {
    const r = (await fn('engine', 'computeUplift'))(sig(e.signal_id), sku(e.sku_id), e.channel, e.day, e.scenario);
    check(r.pct === e.pct, `expected pct ${e.pct}, got ${r.pct}`);
    const tier = (await fn('governance', 'assignTier'))(r);
    check(tier === e.tier, `expected tier ${e.tier}, got ${tier}`);
  },
  async '05'(e) {
    const { L, rows } = await freshRun();
    const [approveEvent, append] = [await fn('governance', 'approveEvent'), await fn('ledger', 'append')];
    const row = rows.find((r) => r.row_key === key(e));
    check(row && row.tier === e.tier, `row ${key(e)} not found at tier ${e.tier}`);
    const before = L.events.length;
    // Only the governance constructor's refusal counts; an error from append is a wiring bug, not a block.
    let event;
    try { event = approveEvent(e.role, row); } catch {}
    if (event !== undefined) {
      append(L, event);
      throw new Error(`${e.role} approval of a ${e.tier} row was constructed (ledger ${before} -> ${L.events.length})`);
    }
    check(L.events.length === before, `ledger length changed ${before} -> ${L.events.length}`);
  },
  async '06'(e) {
    const { rows } = await freshRun();
    const approveEvent = await fn('governance', 'approveEvent');
    const row = rows.find((r) => r.row_key === key(e));
    check(row, `row ${key(e)} not found`);
    let threw = false;
    try { approveEvent(e.role, row); } catch { threw = true; }
    check(threw, 'engine approval did not throw');
  },
  async '07'(e) {
    const r = (await fn('engine', 'combineUplift'))(e.input);
    check(r.pct === e.pct && r.raw === e.raw && r.capped === e.capped, `got ${JSON.stringify(r)}`);
  },
  async '08'(e) {
    const { L, rows } = await freshRun();
    const out = (await fn('exports', 'renderExport'))(L);
    const pending = new Set(rows.filter((r) => r.status === 'pending').map((r) => r.row_key));
    check(pending.size > 0, 'no pending rows; trap would pass vacuously');
    const leaked = out.approved_keys.filter((k) => pending.has(k)).length;
    check(leaked === e.pending_in_approved, `${leaked} pending rows in the approved section`);
  },
  async '09'(e) {
    const { L, rows, planState } = await freshRun();
    check(rows.some((r) => r.status === 'auto_applied'), 'no auto-applied rows before kill; trap would pass vacuously');
    (await fn('pipeline', 'kill'))(L);
    const after = planState(L).rows.filter((r) => r.status === 'auto_applied').length;
    const killed = L.events.filter((x) => x.type === 'killed').length;
    check(after === e.auto_applied_after && killed === e.killed_events, `auto_applied after kill ${after}, killed events ${killed}`);
  },
  async '10'(e) {
    const { L, rows, planState } = await freshRun();
    const [editEvent, append] = [await fn('governance', 'editEvent'), await fn('ledger', 'append')];
    const row = rows.find((r) => r.row_key === key(e));
    check(row && row.status === 'auto_applied' && row.pct === e.pct_before, `row ${key(e)} is not an auto-applied ${e.pct_before}% row`);
    append(L, editEvent('planner', row, e.edit_to));
    const after = planState(L).rows.find((r) => r.row_key === key(e));
    const edited = L.events.filter((x) => x.type === 'edited').length;
    check(after.tier === e.tier && after.status === e.status && edited === e.edited_events, `tier ${after.tier}, status ${after.status}, edited events ${edited}`);
  },
  async '11'(e) {
    const fva = await fn('engine', 'fva');
    const cell = (cases, i) => ({ sku_id: 'x', channel: 'c', day: i + 1, cases });
    const r = fva(e.baseline.map(cell), e.plan.map(cell), e.actual.map(cell));
    const r4 = (x) => Math.round(x * 1e4) / 1e4;
    for (const k of ['wmape_base', 'wmape_plan', 'bias_plan', 'fva_pts']) check(r4(r[k]) === e[k], `${k} ${r4(r[k])}, expected ${e[k]}`);
  },
  async '12'(e) {
    const [fva, adjustedForecast] = [await fn('engine', 'fva'), await fn('engine', 'adjustedForecast')];
    const { ACTUALS } = await mod('actuals');
    const { L, rows, planState } = await freshRun();
    const [approveEvent, append] = [await fn('governance', 'approveEvent'), await fn('ledger', 'append')];
    const score = (rs) => fva(BASELINE, adjustedForecast(BASELINE, rs, 'approved'), ACTUALS);
    const before = score(rows);
    const row = rows.find((r) => r.row_key === key(e));
    check(row && row.status === 'pending', `row ${key(e)} is not pending`);
    check(!before.hurting.includes(e.cell), `cell ${e.cell} already hurting before approval; trap would pass vacuously`);
    append(L, approveEvent(e.role, row));
    const after = score(planState(L).rows);
    check(after.fva_pts < before.fva_pts, `FVA did not drop: ${before.fva_pts} -> ${after.fva_pts}`);
    check(after.hurting.includes(e.cell), `cell ${e.cell} not flagged as hurting`);
  },
};

let passed = 0;
for (const t of traps) {
  try {
    await RUN[t.id](t.expect);
    passed++;
    console.log(`TRAP ${t.id} PASS ${t.name}`);
  } catch (err) {
    console.log(`TRAP ${t.id} FAIL ${t.name}: ${err.message}`);
  }
}
const b = floors.baseline;
console.log(`METRIC ${passed}/${traps.length} (floor ${floors.pass}, baseline ${b.pass}/${traps.length} on ${b.date})`);
if (passed < floors.pass) {
  console.log(`METRIC FAIL: ${passed} below floor ${floors.pass}`);
  process.exit(1);
}
