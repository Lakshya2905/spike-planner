import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLedger, planState } from '../src/ledger.js';
import { run, kill } from '../src/pipeline.js';
import { buildModel } from '../src/app.js';
import { renderPage } from '../src/views.js';

const ui = (o = {}) => ({ role: 'planner', sku: 'water24', filter: '', open: null, editing: null, rejecting: null, message: null, openCards: new Set(), ...o });
const fresh = () => { const L = createLedger(); run(L); return L; };

test('renders with no NaN or undefined and says synthetic in header and footer', () => {
  const html = renderPage(buildModel(fresh(), ui()));
  assert.ok(!/NaN|undefined/.test(html));
  assert.match(html, /<header>[\s\S]*Synthetic data[\s\S]*<\/header>/);
  assert.match(html, /<footer>Synthetic data only/);
});

test('summary tiles equal counts computed from the ledger', () => {
  const L = fresh();
  const s = planState(L).rows;
  const html = renderPage(buildModel(L, ui()));
  const tile = (k) => Number(html.match(new RegExp(`<div class="v">([\\d,]+)</div><div class="k">${k}</div>`))[1].replace(/,/g, ''));
  assert.equal(tile('Pending, manager'), s.filter((r) => r.status === 'pending' && r.tier === 'manager').length);
  assert.equal(tile('Auto-applied'), s.filter((r) => r.status === 'auto_applied').length);
});

test('a planner sees Approve disabled on every pending manager row; a manager sees none disabled', () => {
  const L = fresh();
  const managerPending = planState(L).rows.filter((r) => r.status === 'pending' && r.tier === 'manager').length;
  const disabled = (role) => (renderPage(buildModel(L, ui({ role }))).match(/data-action="approve"[^>]*disabled/g) ?? []).length;
  assert.ok(managerPending > 0);
  assert.equal(disabled('planner'), managerPending);
  assert.equal(disabled('manager'), 0);
});

test('reject form needs a reason; informs rows get no decision buttons', () => {
  const L = fresh();
  const s = planState(L).rows;
  const pending = s.find((r) => r.status === 'pending');
  const html = renderPage(buildModel(L, ui({ rejecting: pending.row_key })));
  assert.match(html, /<select name="reason" required/);
  const informs = s.find((r) => r.status === 'informs');
  const tr = html.split('<tr').find((t) => t.includes(`data-key="${informs.row_key}"`));
  assert.ok(!/data-action="(approve|edit|reject)"/.test(tr));
});

test('after kill the header shows auto-apply stopped and plan actions are empty', () => {
  const L = fresh();
  kill(L);
  const html = renderPage(buildModel(L, ui()));
  assert.match(html, /data-action="kill" class="danger" disabled>Auto-apply stopped/);
  assert.match(html, /No extra loads yet/);
});

test('D34: a planner sees Flag for manager, not Reject, on manager rows; a manager sees Reject', () => {
  const L = fresh();
  const r = planState(L).rows.find((x) => x.tier === 'manager' && x.status === 'pending');
  const trOf = (role) => renderPage(buildModel(L, ui({ role }))).split('<tr').find((t) => t.includes(`data-action="approve" data-key="${r.row_key}"`));
  assert.match(trOf('planner'), /data-action="flag"/);
  assert.doesNotMatch(trOf('planner'), /data-action="reject"/);
  assert.match(trOf('manager'), /data-action="reject"/);
  assert.doesNotMatch(trOf('manager'), /data-action="flag"/);
});

test('D38: the first queue card is the one with the most manager decisions; cards with nothing to decide come last', () => {
  const html = renderPage(buildModel(fresh(), ui()));
  const cards = [...html.matchAll(/<details class="card" data-card="([^"]+)" (open)?/g)].map((x) => [x[1], !!x[2]]);
  assert.deepEqual(cards[0], ['storm_d11|proposal', true]);
  const firstIdle = cards.findIndex(([id]) => !id.endsWith('|proposal'));
  assert.ok(firstIdle > 0 && cards.slice(firstIdle).every(([id]) => !id.endsWith('|proposal')), cards.map((c) => c[0]).join(' '));
});

test('the start line names a real signal, and the chart axis uses the same weekday labels as the timeline', async () => {
  const { SIGNALS } = await import('../src/data.js');
  const html = renderPage(buildModel(fresh(), ui()));
  const named = html.match(/<p class="start">[\s\S]*?open the <b>([^<]+)<\/b>/)[1];
  assert.ok(SIGNALS.some((s) => s.name === named), named);
  assert.match(html, /<text class="ax x"[^>]*><tspan>Thu<\/tspan><tspan[^>]*>1<\/tspan><\/text>/);
  assert.match(html, /<div class="day"><b>Thu<\/b> 1<\/div>/);
});

test('the audit log lists people and system events, and only counts engine proposals and auto-applies', () => {
  const L = fresh();
  const html = renderPage(buildModel(L, ui()));
  const log = html.slice(html.indexOf('<section class="audit">'));
  assert.doesNotMatch(log, /<td>auto applied<\/td>|<td>proposed<\/td>/);
  const n = L.events.filter((e) => e.type === 'auto_applied').length;
  assert.ok(n > 0);
  assert.match(log, new RegExp(`and ${n} auto-applies counted`));
});

test('a11y: messages go to one permanent live region outside the redrawn app; the visual toast is hidden from screen readers', async () => {
  const { readFileSync } = await import('node:fs');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<div id="status" class="sr-only" role="status" aria-live="polite"><\/div>\s*<div id="app">/);
  const page = renderPage(buildModel(fresh(), ui({ message: { kind: 'ok', text: 'Approved by manager.' } })));
  assert.match(page, /<div class="msg toast ok" aria-hidden="true">Approved by manager\.<\/div>/);
  assert.doesNotMatch(page, /role="status"|aria-live/);
});
