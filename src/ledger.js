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

export function planState(L) {
  const rows = new Map();
  let killed = false;
  for (const e of L.events) {
    const row = rows.get(e.row_key);
    switch (e.type) {
      case 'proposed': {
        const r = structuredClone(e.payload.row);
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
      case 'edited':
        if (row) Object.assign(row, { pct: e.payload.pct, tier: e.payload.tier, status: 'pending', edited_by: e.role });
        break;
      case 'killed':
        killed = true;
        for (const k of e.payload.row_keys) if (rows.get(k)?.status === 'auto_applied') rows.get(k).status = 'reverted';
        break;
    }
  }
  return { rows: [...rows.values()], killed };
}
