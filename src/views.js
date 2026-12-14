// Pure render functions: model in, HTML string out. No DOM, no state, no numbers of their own (D10):
// every displayed number comes from the model, and layout values live in LAYOUT.
export const LAYOUT = Object.freeze({
  chart: Object.freeze({ width: 460, height: 240, padLeft: 48, padRight: 8, padTop: 12, padBottom: 38, tickCount: 4, labelGap: 6, lineGap: 14, bandCenter: 0.5 }),
  queueCols: 8,
  auditRows: 40,
  fvaDecimals: 2, // one learned segment moves FVA by hundredths of a point
});

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (n) => Number(n).toLocaleString('en-US');
const pct = (p) => `${p > 0 ? '+' : ''}${p}%`;
const CONF_ORDER = ['low', 'medium', 'high']; // worst first
const NEED_ORDER = ['manager', 'pending', 'none']; // D38 card order
const TIER_LABEL = { auto: 'Auto', planner: 'Planner', manager: 'Manager', informs: 'Informs only' };
const REASONS = { too_high: 'Too high', too_low: 'Too low', wrong_sku: 'Wrong SKU', other: 'Other' };

export function renderPage(m) {
  return `${header(m)}<main>${notice(m)}${start()}${kpis(m)}${summary(m)}${timeline(m)}<div class="cols"><section class="queue">${queue(m)}</section><aside>${chart(m)}${actions(m)}${exportPanel(m)}</aside></div>${learning(m)}${audit(m)}</main>${footer(m)}`;
}

function start() {
  return `<p class="start"><b>Demand sensing for event spikes, with override governance.</b> Local events and weather become proposed forecast overrides; the right planner or manager signs off; every approved override is scored against actuals (forecast value add). Try it: open the <b>Tropical storm watch</b> card, switch to <b>Manager</b>, approve a row and watch Plan quality move, then pull the <b>Kill switch</b>. Everything resets on reload.</p>`;
}

function header(m) {
  const roleBtn = (r, label) => `<button data-action="role" data-value="${r}" class="${m.ui.role === r ? 'on' : ''}" aria-pressed="${m.ui.role === r}">${label}</button>`;
  const scen = (s, label) => `<button data-action="scenario" data-value="${s}" class="${m.state.scenario === s ? 'on' : ''}" aria-pressed="${m.state.scenario === s}">${label}</button>`;
  return `<header><div class="brand"><h1>Spike Planner <span class="tag">concept</span></h1>
<p>Demand sensing and override governance. Sample ${esc(m.days)} days, late summer. Synthetic data. Concept by Lakshya Jain; not affiliated with any company.</p></div>
<div class="controls"><span class="lbl">Acting as</span><div class="seg" role="group" aria-label="Role">${roleBtn('planner', 'Planner')}${roleBtn('manager', 'Manager')}</div>
<span class="lbl">Storm scenario</span><div class="seg" role="group" aria-label="Storm scenario" title="Re-forecasts the storm rows; rows whose number changes reopen for review">${scen('landfall', 'Storm lands')}${scen('miss', 'Storm misses')}</div>
<button data-action="kill" class="danger" ${m.state.killed ? 'disabled' : ''}>${m.state.killed ? 'Auto-apply stopped' : 'Kill switch'}</button>
<button data-action="reset">Reset</button></div></header>`;
}

function notice(m) {
  return m.ui.message ? `<div class="msg toast ${esc(m.ui.message.kind)}" aria-hidden="true">${esc(m.ui.message.text)}</div>` : '';
}

function kpis(m) {
  const k = m.kpi;
  const tiles = [
    ['Forecast error (WMAPE)', `${k.wmape_plan}%`, `baseline-only ${k.wmape_base}%`, ''],
    ['Bias', pct(k.bias_plan), 'negative means under-forecast', ''],
    ['Forecast value add', `${k.fva_pts > 0 ? '+' : ''}${k.fva_pts} pts`, 'error removed vs baseline-only', k.fva_pts > 0 ? 'good' : k.fva_pts < 0 ? 'bad' : ''],
    ['Overrides hurting accuracy', num(k.hurting), 'cells now further from actual', k.hurting > 0 ? 'bad' : ''],
    ['Peak line utilization', `${k.peak_util}%`, 'busiest SKU-day, approved plan', ''],
    ['Pre-build days', num(k.prebuild_days), 'days a line must build ahead', ''],
  ];
  return `<section class="kpis"><h2>Plan quality <small>approved plan scored against synthetic actuals, in which the storm landed${m.state.scenario === 'miss' ? '; you are planning for a miss, so storm rows score worse' : ''}</small></h2><div class="kpirow">${tiles.map(([label, v, sub, cls]) => `<div class="kpi ${cls}"><div class="v">${esc(v)}</div><div class="k">${esc(label)}</div><div class="s">${esc(sub)}</div></div>`).join('')}</div></section>`;
}

function summary(m) {
  const rows = m.state.rows;
  const count = (f) => rows.filter(f).length;
  const tiles = [
    ['Pending, planner', count((r) => r.status === 'pending' && r.tier === 'planner')],
    ['Pending, manager', count((r) => r.status === 'pending' && r.tier === 'manager')],
    ['Flagged for manager', count((r) => r.status === 'pending' && r.flagged_by)],
    ['Auto-applied', count((r) => r.status === 'auto_applied')],
    ['Approved', count((r) => r.status === 'approved')],
    ['Needs input or conflict', count((r) => r.status === 'informs')],
    ['SKU-days over capacity (all pending)', m.overDays],
  ];
  return `<section class="strip">${tiles.map(([k, v]) => `<div class="tile"><div class="v">${num(v)}</div><div class="k">${esc(k)}</div></div>`).join('')}
${m.state.killed ? '<div class="tile warn"><div class="v">Off</div><div class="k">Auto-apply (kill switch)</div></div>' : ''}</section>`;
}

function timeline(m) {
  const cols = m.dayList.map((d) => `<div class="day"><b>${esc(d.weekday)}</b> ${esc(d.day)}</div>`).join('');
  const lanes = m.signals.map((s) => {
    const on = m.ui.filter === s.id;
    const cells = m.dayList.map((d) => `<div class="cell ${d.day >= s.day_start && d.day <= s.day_end ? `hit ${esc(s.type)}` : ''}"></div>`).join('');
    return `<button class="lane ${on ? 'on' : ''}" data-action="filter" data-value="${esc(s.id)}" aria-pressed="${on}"><span class="name">${esc(s.name)}</span><span class="cells">${cells}</span></button>`;
  }).join('');
  return `<section class="timeline"><h2>Signals <small>click one to filter the queue</small></h2><div class="lane head"><span class="name"></span><span class="cells">${cols}</span></div>${lanes}
${m.ui.filter ? '<button data-action="filter" data-value="" class="link">Show all signals</button>' : ''}</section>`;
}

function queue(m) {
  const groups = new Map();
  for (const r of m.state.rows) {
    if (m.ui.filter && !(r.signal_ids ?? [r.signal_id]).includes(m.ui.filter)) continue;
    const cause = r.abstain ? 'needs input' : r.conflict ? 'conflict' : 'proposal';
    const k = `${r.signal_id}|${cause}`;
    if (!groups.has(k)) groups.set(k, { signal: m.signalById[r.signal_id], cause, rows: [] });
    groups.get(k).rows.push(r);
  }
  const cardId = (g) => `${g.rows[0].signal_id}|${g.cause}`;
  const worst = (g) => Math.min(...g.rows.map((r) => CONF_ORDER.indexOf(r.confidence)));
  const pending = (g, tier) => g.rows.filter((r) => r.status === 'pending' && (!tier || r.tier === tier)).length;
  // D38: cards that need a decision come first (manager rows, then any pending), worst confidence within each.
  const need = (g) => NEED_ORDER.indexOf(pending(g, 'manager') ? 'manager' : pending(g) ? 'pending' : 'none');
  const cards = [...groups.values()].sort((a, b) => need(a) - need(b) || pending(b, 'manager') - pending(a, 'manager') || pending(b) - pending(a) || worst(a) - worst(b));
  return `<h2>Review queue <small>cards needing a decision first, one card per signal and cause</small></h2>${cards.map((g, i) => card(m, g, cardId(g), i === 0 && !cards.some((c) => m.ui.openCards.has(cardId(c))))).join('') || '<p>No rows.</p>'}`;
}

function card(m, g, id, openByDefault) {
  const pending = g.rows.filter((r) => r.status === 'pending').length;
  const rows = [...g.rows].sort((a, b) => !!b.flagged_by - !!a.flagged_by || Math.abs(b.pct ?? 0) - Math.abs(a.pct ?? 0));
  return `<details class="card" data-card="${esc(id)}" ${m.ui.openCards.has(id) || openByDefault ? 'open' : ''}><summary><span class="sig">${esc(g.signal?.name ?? g.rows[0].signal_id)}</span>
<span class="cause ${g.cause.replace(' ', '-')}">${esc(g.cause)}</span><span class="muted">${num(g.rows.length)} rows, ${num(pending)} pending</span></summary>
<table><thead><tr><th>SKU</th><th>Channel</th><th>Day</th><th>Change</th><th>Tier</th><th>Confidence</th><th>Status</th><th></th></tr></thead><tbody>
${rows.map((r) => row(m, r)).join('')}</tbody></table></details>`;
}

function row(m, r) {
  const key = esc(r.row_key);
  const value = r.abstain ? `<span class="na">needs input</span>` : r.conflict ? `<span class="na">conflict: ${r.values.map(esc).join(' vs ')}</span>` : `${pct(r.pct)}${r.capped ? ' <span class="flag">capped</span>' : ''}`;
  const canDecide = r.status === 'pending';
  const outranked = r.tier === 'manager' && m.ui.role === 'planner';
  let act = '';
  if (canDecide && m.ui.editing === r.row_key) {
    act = `<form data-action="save-edit" data-key="${key}"><input name="pct" type="number" step="any" min="${-m.maxUplift}" max="${m.maxUplift}" value="${esc(r.pct)}" aria-label="New percent, -${m.maxUplift} to ${m.maxUplift}" required><button>Save</button><button type="button" data-action="cancel">Cancel</button></form>`;
  } else if (canDecide && m.ui.rejecting === r.row_key) {
    act = reasonForm('save-reject', key, 'Reject');
  } else if (canDecide && m.ui.flagging === r.row_key) {
    act = reasonForm('save-flag', key, 'Flag');
  } else if (canDecide) {
    // D34: a planner cannot approve or reject a manager row; they can edit it (D33 holds the tier) or flag it.
    act = `<button data-action="approve" data-key="${key}" ${outranked ? 'disabled title="Manager approval required"' : ''}>Approve</button><button data-action="edit" data-key="${key}">Edit</button>`
      + (outranked ? `<button data-action="flag" data-key="${key}" ${r.flagged_by ? 'disabled' : ''}>Flag for manager</button>` : `<button data-action="reject" data-key="${key}">Reject</button>`);
  }
  const open = m.ui.open === r.row_key;
  return `<tr class="${esc(r.status)}"><td>${esc(m.skuById[r.sku_id].name)}</td><td>${esc(r.channel)}</td><td>${esc(m.weekdayOf(r.day))} ${esc(r.day)}</td>
<td class="num">${value}${r.capacity_flag ? ' <span class="flag">capacity</span>' : ''}</td><td><span class="tier ${esc(r.tier)}">${esc(TIER_LABEL[r.tier])}</span></td>
<td>${esc(r.confidence)}</td><td>${esc(r.status.replace('_', ' '))}${r.decided_by ? ` by ${esc(r.decided_by)}` : ''}${r.flagged_by && r.status === 'pending' ? ` <span class="flag">flagged: ${esc(REASONS[r.flag_reason])}</span>` : ''}</td>
<td class="act">${act}<button class="link" data-action="why" data-key="${key}" aria-expanded="${open}" aria-label="Why this number">Why</button></td></tr>
${open ? `<tr class="why"><td colspan="${LAYOUT.queueCols}">${why(m, r)}</td></tr>` : ''}`;
}

function reasonForm(action, key, label) {
  return `<form data-action="${action}" data-key="${key}"><select name="reason" required aria-label="Reason"><option value="">Reason...</option>${Object.entries(REASONS).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select><button>${label}</button><button type="button" data-action="cancel">Cancel</button></form>`;
}

function why(m, r) {
  const f = m.formula(r);
  const formula = f ? `<p class="formula"><code>${esc(f.uplift)}</code>${f.cases ? `<br><code>${esc(f.cases)}</code>` : ''}${f.pct !== r.pct && typeof r.pct === 'number' ? `<br><small>Current value ${pct(r.pct)}: edited, or combined with an overlapping signal.</small>` : ''}</p>` : '';
  const inputs = Object.entries(r.inputs ?? {}).map(([k, v]) => `<li><span>${esc(k)}</span> ${esc(v ?? 'missing')}</li>`).join('');
  const prov = (r.provenance ?? []).map((p) => `<li>${esc(p.source)}${p.as_of ? `, ${esc(p.as_of)}` : ''}${p.synthetic ? ' (synthetic)' : ''}</li>`).join('');
  return `${formula}<p>${esc(r.reason)}</p><div class="whygrid"><div><h4>Inputs</h4><ul>${inputs}</ul></div><div><h4>Confidence</h4><p>${esc(r.confidence)}</p><h4>Provenance</h4><ul>${prov}</ul></div></div>`;
}

function chart(m) {
  const C = LAYOUT.chart;
  const series = m.chart;
  const max = Math.max(m.capacity, ...series.map((d) => d.all_pending));
  const w = C.width - C.padLeft - C.padRight;
  const h = C.height - C.padTop - C.padBottom;
  const band = w / series.length;
  const x = (i) => C.padLeft + band * (i + C.bandCenter);
  const y = (v) => C.padTop + h - (v / max) * h;
  const line = (k, cls) => `<polyline class="${cls}" points="${series.map((d, i) => `${x(i)},${y(d[k])}`).join(' ')}"/>`;
  const ticks = Array.from({ length: C.tickCount + 1 }, (_, i) => (max * i) / C.tickCount);
  const opts = m.skus.map((s) => `<option value="${esc(s.id)}" ${s.id === m.ui.sku ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
  return `<section class="chart"><h2>Forecast <select data-action="sku" aria-label="SKU">${opts}</select></h2>
<svg viewBox="0 0 ${C.width} ${C.height}" role="img" aria-label="Daily cases for the selected SKU: baseline, approved, all pending, capacity">
${ticks.map((t) => `<line class="grid" x1="${C.padLeft}" x2="${C.width - C.padRight}" y1="${y(t)}" y2="${y(t)}"/><text class="ax y" x="${C.padLeft - C.labelGap}" y="${y(t)}">${num(Math.round(t))}</text>`).join('')}
${series.map((d, i) => (d.over ? `<rect class="over" x="${C.padLeft + band * i}" width="${band}" y="${C.padTop}" height="${h}"/>` : '')).join('')}
<line class="cap" x1="${C.padLeft}" x2="${C.width - C.padRight}" y1="${y(m.capacity)}" y2="${y(m.capacity)}"/>
${line('baseline', 'base')}${line('all_pending', 'pend')}${line('approved', 'appr')}
${series.map((d, i) => `<text class="ax x" x="${x(i)}" y="${C.height - C.labelGap - C.lineGap}"><tspan>${esc(m.weekdayOf(d.day))}</tspan><tspan x="${x(i)}" dy="${C.lineGap}">${esc(d.day)}</tspan></text>`).join('')}
</svg><p class="legend"><span class="base">Baseline</span><span class="appr">Approved</span><span class="pend">All pending</span><span class="cap">Capacity ${num(m.capacity)}</span><span class="over">Over capacity</span></p></section>`;
}

function actions(m) {
  const sku = (s) => `${esc(m.skuById[s.sku_id].name)} +${num(s.extra)}${s.prebuild ? ` <span class="flag">pre-build ${num(s.over_by)}</span>` : ''}`;
  const rows = m.actions.map((a) => `<tr><td>${esc(m.weekdayOf(a.day))} ${esc(a.day)}</td><td class="skus">${a.skus.map(sku).join(', ')}</td><td class="num">+${num(a.extra_cases)}</td><td class="num">${num(a.extra_loads)}</td></tr>`).join('');
  return `<section class="actions"><h2>Plan actions <small>from approved and auto-applied rows; SKUs share trucks</small></h2>
${rows ? `<table><thead><tr><th>Day</th><th>SKUs</th><th>Extra cases</th><th>Extra loads</th></tr></thead><tbody>${rows}</tbody></table>` : '<p>No extra loads yet. Approve rows to see them here.</p>'}</section>`;
}

function learning(m) {
  const g = m.learning;
  const manager = m.ui.role === 'manager';
  const seg = (k) => { const [sku, type] = k.split('|'); return `${esc(m.skuById[sku].name)}, ${esc(type)}`; };
  const sign = (d) => (d > 0 ? 'good' : d < 0 ? 'bad' : '');
  const pts = (d) => `${d > 0 ? '+' : ''}${d} pts`;
  const rows = g.proposals.map((p) => {
    const btn = p.live ? '<span class="tier auto">Live</span>'
      : `<button data-action="approve-coef" data-key="${esc(p.segment)}" ${manager && !m.state.killed ? '' : 'disabled'} title="${manager ? (m.state.killed ? 'Kill switch is on until Reset' : 'Apply this sensitivity; affected rows reopen') : 'A learned coefficient changes many rows at once, so it needs a manager'}">Approve</button>`;
    return `<tr><td>${seg(p.segment)}</td><td class="num">${esc(p.old)}</td><td class="num"><b>${esc(p.new)}</b></td><td class="num">${esc(p.mean_realized)}</td><td class="num">${num(p.n_events)}</td>
<td class="num">${num(p.beat.beat_baseline)} of ${num(p.beat.records)}</td><td class="num ${sign(p.fva_delta)}">${pts(p.fva_delta)}</td><td>${btn}</td></tr>`;
  }).join('');
  const thin = [...new Set(g.abstained.map((a) => a.type))].map((t) => `${esc(t)} (${num(g.abstained.find((a) => a.type === t).n_events)} past events)`).join(', ');
  const types = [...new Set(g.eligible.map((e) => e.type))];
  return `<section class="learning"><h2>What the model learned <small>from ${num(g.events)} past synthetic events, never from this fortnight; scored on this fortnight as if every proposal were approved</small></h2>
<p class="formula">new sensitivity = old + ${esc(g.params.alpha)} &times; (realized &minus; old), each step capped at &plusmn;${esc(g.params.max_step_pct)}% of old; fewer than ${num(g.params.min_events)} past events abstains. Nothing changes until a manager approves; the kill switch reverts it.</p>
${rows ? `<p>FVA on this fortnight if every proposal is approved: <b>${pts(g.fva_now)}</b> now, <b class="${sign(g.fva_all - g.fva_now)}">${pts(g.fva_all)}</b> with all ${num(g.proposals.length)} learned changes.</p><table><thead><tr><th>Segment</th><th>Now</th><th>Proposed</th><th>Realized</th><th>Events</th><th>Beat no call</th><th>FVA change</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : '<p>No material changes to propose.</p>'}
${thin ? `<p class="muted">Needs more history, no proposal: ${thin}.</p>` : ''}
${types.length ? `<p class="muted">Track record (recommendation only, tiers unchanged): ${types.map(esc).join(', ')} segments beat no call in most past events and could earn an auto-apply ceiling of ${num(g.eligible[0].eligible_auto_ceiling)}% after review.</p>` : ''}</section>`;
}

function exportPanel(m) {
  return `<section class="export"><h2>Copy for Teams / Copilot <small>dry-run preview; only approved and auto-applied rows</small></h2>
<pre class="preview">${esc(m.export.text)}</pre><button data-action="copy" class="primary">Copy to clipboard</button> <span class="muted">${num(m.export.approved_keys.length)} approved lines; copying logs an export event</span></section>`;
}

function audit(m) {
  // Engine events (proposals, auto-applies) are hundreds per run; the log lists every other event and counts those.
  const ENGINE = new Set(['proposed', 'auto_applied']);
  const decisions = m.events.filter((e) => !ENGINE.has(e.type));
  const proposed = m.events.filter((e) => e.type === 'proposed').length;
  const autoApplied = m.events.filter((e) => e.type === 'auto_applied').length;
  const shown = decisions.slice(-LAYOUT.auditRows).reverse();
  const what = (e) => e.type === 'checkpoint' ? esc(e.payload.stage) : e.type === 'edited' ? `${pct(e.payload.from_pct)} to ${pct(e.payload.pct)}, tier ${esc(e.payload.tier)}`
    : e.type === 'coefficient_proposed' || e.type === 'coefficient_approved' ? `${esc(e.payload.segment)} ${esc(e.payload.old)} to ${esc(e.payload.new)}`
    : e.type === 'killed' ? `${num(e.payload.row_keys.length)} auto rows reverted` : e.type === 'scenario_changed' ? `storm ${esc(e.payload.scenario)}` : e.type === 'exported' ? `${num(e.payload.lines)} approved lines` : e.reason_code ? esc(REASONS[e.reason_code]) : '';
  return `<section class="audit"><h2>Audit log <small>append-only; latest ${num(shown.length)} of ${num(decisions.length)} events, plus ${num(proposed)} engine proposals and ${num(autoApplied)} auto-applies counted, not listed</small></h2>
<table><thead><tr><th>Seq</th><th>Event</th><th>Role</th><th>Row</th><th>Detail</th></tr></thead><tbody>
${shown.map((e) => `<tr><td class="num">${esc(e.seq)}</td><td>${esc(e.type.replaceAll('_', ' '))}</td><td>${esc(e.role)}</td><td class="key">${esc(e.row_key ?? '')}</td><td>${what(e)}</td></tr>`).join('')}</tbody></table></section>`;
}

function footer(m) {
  return `<footer>Synthetic data only. No real company data, logos or metrics. Concept by Lakshya Jain. Build ${esc(m.build)}</footer>`;
}
