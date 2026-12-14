// D11: plain run with a checkpoint event per stage, plus the kill switch.
import { SIGNALS, SKUS, BASELINE } from './data.js';
import { proposeAll } from './engine.js';
import { assignTier, checkpointEvent, proposedEvent, autoAppliedEvent, killedEvent } from './governance.js';
import { append, planState } from './ledger.js';

export function run(L, { signals = SIGNALS, skus = SKUS, baseline = BASELINE, scenario = 'landfall' } = {}) {
  append(L, checkpointEvent('ingest', { signals: signals.length }));

  const rows = proposeAll(signals, skus, baseline, scenario).map((r) => ({ ...r, tier: assignTier(r) }));
  append(L, checkpointEvent('validate', {
    abstains: rows.filter((r) => r.abstain).length,
    conflicts: rows.filter((r) => r.conflict).length,
    merged_duplicates: new Set(rows.filter((r) => r.signal_ids.length > 1 && !r.conflict).map((r) => r.signal_id)).size,
  }));

  for (const r of rows) append(L, proposedEvent(r));
  append(L, checkpointEvent('propose', { rows: rows.length }));

  // D9: once killed, nothing is auto-applied again in this session.
  const killed = planState(L).killed;
  const auto = killed ? [] : rows.filter((r) => r.tier === 'auto');
  for (const r of auto) append(L, autoAppliedEvent(r));
  append(L, checkpointEvent('govern', { auto_applied: auto.length, killed }));
}

// D25: any person role may pull it; it reverts every auto-applied row in one logged event. One-way until reset.
export function kill(L, role = 'planner') {
  const state = planState(L);
  if (state.killed) return;
  append(L, killedEvent(role, state.rows.filter((r) => r.status === 'auto_applied').map((r) => r.row_key)));
}
