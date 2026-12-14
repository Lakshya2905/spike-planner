// Append-only event log. There is no update or delete function; plan state is a pure reduce over events.
import { isDraft, consumeDraft, sessionStartedEvent } from './governance.js';

const STORE = new WeakMap(); // ledger -> private event array

export function createLedger() {
  const L = Object.freeze({ get events() { return Object.freeze([...STORE.get(L)]); } });
  STORE.set(L, []);
  append(L, sessionStartedEvent()); // Reset = new ledger, logged as a session start (D24)
  return L;
}

export function append(L, draft) {
  const events = STORE.get(L);
  if (!events) throw new Error('append: not a ledger');
  if (!isDraft(draft)) throw new Error('append: only unused events built by governance constructors are accepted');
  consumeDraft(draft); // one use per draft: a captured approval cannot be replayed
  const event = Object.freeze({ seq: events.length, ...draft });
  events.push(event);
  return event;
}

const same = (a, b) => a.pct === b.pct && a.tier === b.tier && a.confidence === b.confidence && a.abstain === b.abstain && a.conflict === b.conflict && String(a.values) === String(b.values);

export function planState(L) {
  const rows = new Map();
  const proposals = new Map(); // last engine proposal per row, so a re-run compares against it, not a person's edit
  const parked = new Map(); // D30: storm rows set aside by a scenario change until re-proposed
  let killed = false;
  let scenario = 'landfall';
  const learning = new Map(); // segment -> logged proposal (D43)
  const coeffs = {}; // segment -> manager-approved sensitivity
  for (const e of L.events) {
    const row = rows.get(e.row_key);
    switch (e.type) {
      case 'proposed': {
        const r = structuredClone(e.payload.row);
        // A re-proposal with the same number keeps its decision; a changed number reopens the row (D8 rule).
        const prev = proposals.get(e.row_key);
        proposals.set(e.row_key, r);
        const old = row ?? parked.get(e.row_key);
        parked.delete(e.row_key);
        if (old && prev && same(prev, r)) { rows.set(e.row_key, old); break; }
        rows.set(e.row_key, { ...r, status: r.tier === 'informs' ? 'informs' : 'pending' });
        break;
      }
      case 'auto_applied':
        if (row && row.status === 'pending' && !killed) row.status = 'auto_applied';
        break;
      case 'approved':
        if (row && row.status === 'pending' && row.tier === e.payload.tier) Object.assign(row, { status: 'approved', decided_by: e.role });
        break;
      case 'rejected':
        if (row && row.status === 'pending') Object.assign(row, { status: 'rejected', decided_by: e.role, reason_code: e.reason_code });
        break;
      case 'flagged':
        if (row && row.status === 'pending') Object.assign(row, { flagged_by: e.role, flag_reason: e.reason_code });
        break;
      case 'edited':
        if (row) Object.assign(row, { pct: e.payload.pct, tier: e.payload.tier, status: e.payload.tier === 'informs' ? 'informs' : 'pending', edited_by: e.role });
        break;
      case 'scenario_changed':
        scenario = e.payload.scenario;
        for (const [k, r] of rows) if (r.signal_type === 'storm') { parked.set(k, r); rows.delete(k); }
        break;
      case 'coefficient_proposed':
        if (!learning.has(e.payload.segment)) learning.set(e.payload.segment, e.payload);
        break;
      case 'coefficient_approved': {
        const p = learning.get(e.payload.segment);
        if (p && p.new === e.payload.new && !killed) coeffs[e.payload.segment] = e.payload.new;
        break;
      }
      case 'killed':
        killed = true;
        for (const k of Object.keys(coeffs)) delete coeffs[k]; // D44: the kill switch also reverts learned coefficients
        for (const r of rows.values()) if (r.status === 'auto_applied') r.status = 'reverted'; // row_keys kept for the audit view
        break;
    }
  }
  return { rows: [...rows.values()], killed, scenario, learning: [...learning.values()], coeffs: { ...coeffs } };
}
