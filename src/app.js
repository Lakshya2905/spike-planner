// DOM wiring only (D31). Every click goes through a governance constructor; the page re-renders from planState.
import { SKUS, SIGNALS, BASELINE, DAYS, weekdayOf, baselineFor } from './data.js';
import { ACTUALS } from './actuals.js';
import { CONFIG, adjustedForecast, dailyTotals, planActions, planKpis, upliftFormula } from './engine.js';
import { approveEvent, editEvent, rejectEvent, flaggedEvent } from './governance.js';
import { createLedger, append, planState } from './ledger.js';
import { run, kill, setScenario } from './pipeline.js';
import { renderPage } from './views.js';
import { renderExport, copyExport } from './exports.js';

// Pure: ledger + UI state in, everything the views need out. All numbers are computed here from engine output.
export function buildModel(L, ui) {
  const state = planState(L);
  const sku = SKUS.find((s) => s.id === ui.sku);
  const capOf = new Map(SKUS.map((s) => [s.id, s.daily_capacity_cases]));
  const approved = adjustedForecast(BASELINE, state.rows, 'approved');
  const pendingTotals = dailyTotals(adjustedForecast(BASELINE, state.rows, 'all_pending'));
  const approvedTotals = dailyTotals(approved);
  const pick = (totals, day) => totals.find((t) => t.sku_id === sku.id && t.day === day);
  const dayList = Array.from({ length: DAYS }, (_, i) => ({ day: i + 1, weekday: weekdayOf(i + 1) }));
  const actions = planActions(approved, SKUS);
  return {
    ui, state, events: L.events, days: DAYS, dayList, weekdayOf, maxUplift: CONFIG.max_uplift,
    skus: SKUS, skuById: Object.fromEntries(SKUS.map((s) => [s.id, s])),
    signals: SIGNALS, signalById: Object.fromEntries(SIGNALS.map((s) => [s.id, s])),
    capacity: sku.daily_capacity_cases,
    chart: dayList.map(({ day }) => {
      const p = pick(pendingTotals, day);
      return { day, baseline: p.baseline, all_pending: p.cases, approved: pick(approvedTotals, day).cases, over: p.cases > sku.daily_capacity_cases };
    }),
    overDays: pendingTotals.filter((t) => t.cases > capOf.get(t.sku_id)).length,
    actions,
    kpi: planKpis(BASELINE, approved, ACTUALS, SKUS, actions),
    formula: (r) => upliftFormula(r.inputs, baselineFor(r.sku_id, r.channel, r.day)?.cases),
    export: renderExport(L),
    build: globalThis.BUILD_HASH ?? 'dev',
  };
}

if (typeof document !== 'undefined') {
  const app = document.getElementById('app');
  const ui = { role: 'planner', sku: 'water24', filter: '', open: null, editing: null, rejecting: null, flagging: null, message: null, openCards: new Set() };
  let L;
  const reset = () => { L = createLedger(); run(L); };
  const rowOf = (key) => planState(L).rows.find((r) => r.row_key === key);
  let preview = null; // the export text the person last saw; copy verifies exactly this
  const status = document.getElementById('status'); // permanent live region: a fresh one each redraw is often not read out
  // The page is redrawn after every action, so put focus back where the person was (WCAG 2.4.3).
  const FORM_FOR = { edit: 'save-edit', reject: 'save-reject', flag: 'save-flag' };
  const focusAfter = (t) => {
    if (!t) return;
    const all = [...app.querySelectorAll('[data-action]')].filter((el) => !el.disabled);
    const same = (el, a) => el.dataset.action === a && el.dataset.key === t.key && el.dataset.value === t.value;
    const form = all.find((el) => same(el, FORM_FOR[t.action]));
    const el = (form && form.querySelector('input, select')) || all.find((x) => same(x, t.action)) || (t.key && all.find((x) => x.dataset.key === t.key && x.tagName === 'BUTTON'));
    if (el) el.focus();
  };
  const render = (trigger) => {
    const m = buildModel(L, ui);
    preview = m.export;
    app.innerHTML = renderPage(m);
    focusAfter(trigger);
    status.textContent = '';
    if (ui.message) setTimeout(() => { status.textContent = ui.message.text; });
  };
  const ok = (text) => { ui.message = { kind: 'ok', text }; };

  function act(action, d) {
    const trigger = { action, key: d.key, value: d.value };
    ui.message = null;
    try {
      switch (action) {
        case 'role': ui.role = d.value; break;
        case 'scenario': setScenario(L, d.value, ui.role); ok(`Storm scenario set to "${d.value}" by ${ui.role}; storm rows re-proposed.`); break;
        case 'kill': kill(L, ui.role); ok(`Kill switch pulled by ${ui.role}: auto-applied rows reverted, auto-apply off until Reset.`); break;
        case 'reset': reset(); Object.assign(ui, { filter: '', open: null, editing: null, rejecting: null, flagging: null }); ok('New session: fresh ledger, pipeline re-run.'); break;
        case 'filter': ui.filter = d.value; break;
        case 'sku': ui.sku = d.value; break;
        case 'why': ui.open = ui.open === d.key ? null : d.key; break;
        case 'edit': Object.assign(ui, { editing: d.key, rejecting: null, flagging: null }); break;
        case 'reject': Object.assign(ui, { rejecting: d.key, editing: null, flagging: null }); break;
        case 'flag': Object.assign(ui, { flagging: d.key, editing: null, rejecting: null }); break;
        case 'cancel': Object.assign(ui, { editing: null, rejecting: null, flagging: null }); break;
        case 'approve': append(L, approveEvent(ui.role, rowOf(d.key))); ok(`Approved by ${ui.role}.`); break;
        case 'save-edit': append(L, editEvent(ui.role, rowOf(d.key), Number(d.pct))); ui.editing = null; ok('Edited: row is pending again at its new tier.'); break;
        case 'save-reject': append(L, rejectEvent(ui.role, rowOf(d.key), d.reason)); ui.rejecting = null; ok('Rejected, reason logged.'); break;
        case 'save-flag': append(L, flaggedEvent(ui.role, rowOf(d.key), d.reason)); ui.flagging = null; ok('Flagged for a manager, reason logged.'); break;
        case 'copy':
          copyExport(L, ui.role, preview, (t) => navigator.clipboard.writeText(t))
            .then(() => ok(`Copied ${preview.approved_keys.length} approved lines; export logged by ${ui.role}.`))
            .catch((err) => { ui.message = { kind: 'error', text: `Not copied: ${err.message}` }; })
            .finally(() => render(trigger));
          return;
      }
    } catch (err) {
      ui.message = { kind: 'error', text: `Blocked: ${err.message}` };
    }
    render(trigger);
  }

  app.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el || el.tagName === 'FORM' || el.tagName === 'SELECT' || el.disabled) return;
    act(el.dataset.action, el.dataset);
  });
  app.addEventListener('submit', (e) => {
    e.preventDefault();
    act(e.target.dataset.action, { ...e.target.dataset, ...Object.fromEntries(new FormData(e.target)) });
  });
  app.addEventListener('change', (e) => { if (e.target.dataset.action === 'sku') act('sku', { value: e.target.value }); });
  app.addEventListener('toggle', (e) => {
    const id = e.target.dataset?.card;
    if (id) e.target.open ? ui.openCards.add(id) : ui.openCards.delete(id);
  }, true);

  reset();
  render();
}
