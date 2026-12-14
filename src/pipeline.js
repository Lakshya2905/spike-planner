// D11: plain run with a checkpoint event per stage, plus the kill switch.
import { SIGNALS, SKUS, BASELINE } from './data.js';
import { proposeAll, learn } from './engine.js';
import { HISTORY } from './history.js';
import { assignTier, checkpointEvent, proposedEvent, autoAppliedEvent, killedEvent, scenarioChangedEvent, coefficientProposedEvent, coefficientApprovedEvent } from './governance.js';
import { append, planState } from './ledger.js';

export function run(L, { signals = SIGNALS, skus = SKUS, baseline = BASELINE, scenario = planState(L).scenario } = {}) {
  append(L, checkpointEvent('ingest', { signals: signals.length, scenario }));
  // D43: learning from history is logged once per session as proposals; nothing changes until a manager approves.
  if (planState(L).learning.length === 0) for (const p of learn(HISTORY)) if (p.material) append(L, coefficientProposedEvent(p));
  const { coeffs } = planState(L);

  const rows = proposeAll(signals, skus, baseline, scenario, coeffs).map((r) => ({ ...r, tier: assignTier(r) }));
  append(L, checkpointEvent('validate', {
    abstains: rows.filter((r) => r.abstain).length,
    conflicts: rows.filter((r) => r.conflict).length,
    merged_duplicates: new Set(rows.filter((r) => r.signal_ids.length > 1 && !r.conflict).map((r) => r.signal_id)).size,
  }));

  for (const r of rows) append(L, proposedEvent(r));
  append(L, checkpointEvent('propose', { rows: rows.length }));

  // D9: once killed, nothing is auto-applied again in this session. Only still-pending auto rows are applied.
  const state = planState(L);
  const auto = state.killed ? [] : state.rows.filter((r) => r.tier === 'auto' && r.status === 'pending');
  for (const r of auto) append(L, autoAppliedEvent(r));
  append(L, checkpointEvent('govern', { auto_applied: auto.length, killed: state.killed }));
}

// D30: log the person's scenario choice, then re-run; storm rows whose number changed reopen.
export function setScenario(L, scenario, role) {
  if (planState(L).scenario === scenario) return;
  append(L, scenarioChangedEvent(role, scenario));
  run(L);
}

// D25: any person role may pull it; it reverts every auto-applied row in one logged event. One-way until reset.
export function kill(L, role = 'planner') {
  const state = planState(L);
  if (state.killed) return;
  append(L, killedEvent(role, state.rows.filter((r) => r.status === 'auto_applied').map((r) => r.row_key)));
  if (Object.keys(state.coeffs).length) run(L); // D44: re-propose on the original coefficients
}

// D43: a manager approves one logged learning proposal; affected rows re-propose and, if their number changed, reopen.
export function approveCoefficient(L, role, segment) {
  const state = planState(L);
  if (state.killed) throw new Error('kill switch is on: learned coefficients stay off until Reset');
  const p = state.learning.find((x) => x.segment === segment);
  if (!p) throw new Error(`no logged learning proposal for ${segment}`);
  append(L, coefficientApprovedEvent(role, p));
  run(L);
}
