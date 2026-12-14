# Spike Planner

A concept demand-spike planner on synthetic data. Built by Lakshya Jain; not a product of any company.

**Live demo:** https://lakshya2905.github.io/spike-planner/ (synthetic data, resets on reload)

## What it shows
Demand sensing for event-driven spikes: local events and weather become proposed forecast overrides, the right planner or manager signs off, and every approved override is scored against synthetic actuals with WMAPE, bias and forecast value add (FVA). Every change is an append-only event.

- **Tiers:** small, high-confidence changes auto-apply; 5 to 20% needs a planner; over 20% or any storm row needs a manager. Missing or conflicting inputs get no number ("needs input", "conflict: both values shown").
- **Governance in code, not just the UI:** an approval or rejection below a row's tier cannot be constructed; the engine can propose but never approve; a planner can only flag a manager row.
- **Kill switch:** reverts every auto-applied row in one logged event and stops auto-apply until reset.
- **Export:** "Copy for Teams / Copilot" text is built only from approved and auto-applied rows; pending rows appear only as counts.
- **Every number on screen is computed by `src/engine.js`** on seeded synthetic data. A lint blocks hard-coded numbers in view code.

Limits are listed in [docs/LIMITS.md](docs/LIMITS.md).

## Run it
```bash
npm run gate      # lint + tests + red metric floor + docs check
npm run build     # writes dist/index.html, one self-contained file
python3 -m http.server 8765   # then open http://localhost:8765
```
Node 20 or newer. No dependencies.

## Red metric

15 traps frozen in `metric/traps.json` (sha256 in `metric/FROZEN`). Run `npm run metric`.

| Date | Passing | Note |
| --- | --- | --- |
| 2026-12-13 | 0/10 | Baseline. Trap 1 fails on behavior (missing attendance becomes 0%); the rest fail on missing modules. |
| 2026-12-13 | 9/10 | Slice 3: ledger, governance, engine abstain/conflict/dedupe/cap, run and kill. Floor raised to 9. Trap 8 waits for exports (slice 6). |
| 2026-12-13 | 10/10 | Slice 6: exports built only from approved and auto-applied rows (trap 8). Floor raised to 10. |
| 2026-12-13 | 12/12 | Slice 8: synthetic actuals and FVA, WMAPE and bias (traps 11 and 12, red first at 10/12). Floor raised to 12. |
| 2026-12-14 | 15/15 | Slice 9: learning loop from seeded past events, manager-approved coefficients, out-of-sample scoring (traps 13 to 15, red first at 12/15). Floor raised to 15. |
