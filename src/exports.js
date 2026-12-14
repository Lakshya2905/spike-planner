// Exits by contract: the export text is built ONLY from approved and auto-applied rows (D36).
// Pending rows appear only as counts under "Awaiting sign-off". Dry run and copy are separate functions.
import { SKUS, SIGNALS, weekdayOf } from './data.js';
import { exportedEvent } from './governance.js';
import { append, planState } from './ledger.js';

const LIVE = new Set(['approved', 'auto_applied']);
const skuName = Object.fromEntries(SKUS.map((s) => [s.id, s.name]));
const signalName = Object.fromEntries(SIGNALS.map((s) => [s.id, s.name]));
const pct = (p) => `${p > 0 ? '+' : ''}${p}%`;

// Dry run: returns the text and the keys in each section. Writes nothing.
export function renderExport(L) {
  const state = planState(L);
  const live = state.rows
    .filter((r) => LIVE.has(r.status) && typeof r.pct === 'number')
    .sort((a, b) => a.day - b.day || a.sku_id.localeCompare(b.sku_id) || a.channel.localeCompare(b.channel));
  const pending = state.rows.filter((r) => r.status === 'pending');

  const bySignal = new Map();
  for (const r of pending) {
    const g = bySignal.get(r.signal_id) ?? { manager: 0, planner: 0, auto: 0, flagged: 0 };
    g[r.tier] += 1;
    if (r.flagged_by) g.flagged += 1;
    bySignal.set(r.signal_id, g);
  }
  const awaiting = [...bySignal].map(([id, g]) => {
    const parts = ['manager', 'planner', 'auto'].filter((t) => g[t]).map((t) => `${g[t]} ${t}`);
    return `- ${signalName[id] ?? id}: ${parts.join(', ')}${g.flagged ? ` (${g.flagged} flagged for a manager)` : ''}`;
  });

  const text = [
    'Spike Planner (concept, synthetic data): approved demand changes',
    `Storm scenario: ${state.scenario}. Auto-apply: ${state.killed ? 'stopped by kill switch' : 'on'}.`,
    '',
    'APPROVED',
    ...(live.length ? live.map((r) => `- ${weekdayOf(r.day)} ${r.day}, ${skuName[r.sku_id]}, ${r.channel}: ${pct(r.pct)} (${r.status === 'approved' ? `approved by ${r.decided_by}` : 'auto-applied'})`) : ['- none yet']),
    '',
    'AWAITING SIGN-OFF (not in the plan)',
    ...(awaiting.length ? awaiting : ['- none']),
  ].join('\n');
  return { text, approved_keys: live.map((r) => r.row_key), pending_keys: pending.map((r) => r.row_key) };
}

// Copy: re-verifies every approved line against the ledger, writes, then logs one exported event.
// write is the clipboard writer (navigator.clipboard.writeText in the page); nothing is logged if it fails.
export async function copyExport(L, role, preview, write) {
  const now = new Map(planState(L).rows.map((r) => [r.row_key, r]));
  for (const k of preview.approved_keys) {
    if (!LIVE.has(now.get(k)?.status)) throw new Error(`line ${k} is no longer approved; refresh the preview`);
  }
  if (renderExport(L).text !== preview.text) throw new Error('the ledger changed since the preview; refresh it');
  await write(preview.text);
  append(L, exportedEvent(role, preview.approved_keys));
  return preview.text;
}
