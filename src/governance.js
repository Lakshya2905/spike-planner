// Tiers, roles and the only constructors that can create ledger events.
// A forbidden event cannot be built: the constructor throws, so append never sees it.

import { CONFIG } from './engine.js';

const BRAND = new WeakSet(); // drafts built here; ledger.append accepts nothing else, once each
export const isDraft = (e) => BRAND.has(e);
export const consumeDraft = (e) => BRAND.delete(e);

const ROLE_RANK = Object.freeze({ engine: 0, planner: 1, manager: 2 });
const TIER_RANK = Object.freeze({ auto: 0, planner: 1, manager: 2 });
const PEOPLE = new Set(['planner', 'manager']);
export const REASON_CODES = Object.freeze(['too_high', 'too_low', 'wrong_sku', 'other']);

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o)) deepFreeze(v);
  }
  return o;
}

function draft(type, role, row_key, payload, reason_code) {
  const e = Object.freeze({
    type, role, row_key: row_key ?? null,
    payload: deepFreeze(structuredClone(payload ?? {})),
    ...(reason_code ? { reason_code } : {}),
  });
  BRAND.add(e);
  return e;
}

function requirePerson(role) {
  if (!PEOPLE.has(role)) throw new Error(`role "${role}" is not a person role; only planner or manager may decide`);
}

// D4, D7, D27. Abstain, conflict or low confidence: informs. Storm or |pct| > 20: manager.
// |pct| >= 5, capacity flag or less than high confidence: planner. Otherwise auto.
export function assignTier(row) {
  if (row.abstain || row.conflict || row.confidence === 'low') return 'informs';
  if (typeof row.pct !== 'number') throw new Error(`row ${row.row_key ?? ''} has no pct and is not an abstain or conflict`);
  const size = Math.abs(row.pct);
  if (row.signal_type === 'storm' || size > 20) return 'manager';
  if (size >= 5 || row.capacity_flag || row.confidence !== 'high') return 'planner';
  return 'auto';
}

// The stored tier must be a real tier name; an inherited property such as "constructor" is refused.
function tierOf(row) {
  const t = row.tier ?? assignTier(row);
  if (t !== 'informs' && !Object.hasOwn(TIER_RANK, t)) throw new Error(`row ${row.row_key} has unknown tier "${t}"`);
  return t;
}

export const sessionStartedEvent = () => draft('session_started', 'engine', null, {});
export const checkpointEvent = (stage, payload) => draft('checkpoint', 'engine', null, { stage, ...payload });
export const proposedEvent = (row) => draft('proposed', 'engine', row.row_key, { row });

export function autoAppliedEvent(row) {
  // Both the stored tier (which an edit may hold higher, D33) and the recomputed tier must be auto.
  if (tierOf(row) !== 'auto' || assignTier(row) !== 'auto') throw new Error(`row ${row.row_key} is not auto tier; only auto rows may be auto-applied`);
  return draft('auto_applied', 'engine', row.row_key, { pct: row.pct });
}

export function approveEvent(role, row) {
  requirePerson(role);
  const tier = tierOf(row);
  if (tier === 'informs') throw new Error(`row ${row.row_key} is informs-only and cannot be approved`);
  if (ROLE_RANK[role] < TIER_RANK[tier]) throw new Error(`${role} cannot approve a ${tier}-tier row`);
  return draft('approved', role, row.row_key, { pct: row.pct, tier });
}

export function rejectEvent(role, row, reason_code) {
  requirePerson(role);
  if (!REASON_CODES.includes(reason_code)) throw new Error(`reason code must be one of ${REASON_CODES.join(', ')}`);
  // D34: rejecting is a decision too, so it needs the row's tier; a lower role flags instead.
  const tier = tierOf(row);
  if (tier !== 'informs' && ROLE_RANK[role] < TIER_RANK[tier]) throw new Error(`${role} cannot reject a ${tier}-tier row; flag it for a manager instead`);
  return draft('rejected', role, row.row_key, { pct: row.pct }, reason_code);
}

// D34: a planner who disagrees with a manager-tier row flags it with a reason; only a manager decides.
export function flaggedEvent(role, row, reason_code) {
  requirePerson(role);
  if (!REASON_CODES.includes(reason_code)) throw new Error(`reason code must be one of ${REASON_CODES.join(', ')}`);
  const tier = tierOf(row);
  if (tier === 'informs' || ROLE_RANK[role] >= TIER_RANK[tier]) throw new Error(`${role} can decide this ${tier}-tier row; no flag needed`);
  return draft('flagged', role, row.row_key, { tier }, reason_code);
}

// D8: an edit withdraws any applied value; the row goes back to pending at its new tier.
export function editEvent(role, row, pct) {
  requirePerson(role);
  if (!Number.isFinite(pct)) throw new Error('edited pct must be a number');
  // D40: the plan caps at +/- max_uplift, so a bigger edit would be clipped silently; refuse it instead.
  if (Math.abs(pct) > CONFIG.max_uplift) throw new Error(`edited pct must be between -${CONFIG.max_uplift}% and +${CONFIG.max_uplift}%`);
  // D33: an edit never lowers the tier, so a planner cannot edit a manager row down and approve it.
  const next = assignTier({ ...row, pct });
  const cur = tierOf(row);
  const tier = next === 'informs' || cur === 'informs' || TIER_RANK[next] >= TIER_RANK[cur] ? next : cur;
  return draft('edited', role, row.row_key, { from_pct: row.pct, pct, tier });
}

// D30: switching the storm scenario is a person's decision, logged before the re-run.
export function scenarioChangedEvent(role, scenario) {
  requirePerson(role);
  if (!['landfall', 'miss'].includes(scenario)) throw new Error(`unknown storm scenario "${scenario}"`);
  return draft('scenario_changed', role, null, { scenario });
}

// D37: an export is a person's act, logged with what left the tool.
export function exportedEvent(role, approved_keys) {
  requirePerson(role);
  return draft('exported', role, null, { lines: approved_keys.length, approved_keys });
}

// D9, D25: any person may pull the kill switch; one event reverts every auto-applied row.
export function killedEvent(role, row_keys) {
  requirePerson(role);
  return draft('killed', role, null, { row_keys });
}

// Slice 9 (D43): learning is proposed by the engine and approved only by a manager. A coefficient
// change moves many rows at once, so it sits above any single row: no planner, never the engine.
export function coefficientProposedEvent(p) {
  if (!p || p.abstain || !Number.isFinite(p.new) || !Number.isFinite(p.old)) throw new Error('coefficient proposal needs old and new values');
  return draft('coefficient_proposed', 'engine', null, { segment: p.segment, old: p.old, new: p.new, n_events: p.n_events, mean_realized: p.mean_realized });
}

export function coefficientApprovedEvent(role, p) {
  requirePerson(role);
  if (role !== 'manager') throw new Error(`a ${role} cannot approve a learned coefficient; it needs a manager`);
  if (!p || !Number.isFinite(p.new)) throw new Error('coefficient approval needs a logged proposal');
  return draft('coefficient_approved', role, null, { segment: p.segment, old: p.old, new: p.new });
}
