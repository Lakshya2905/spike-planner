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
