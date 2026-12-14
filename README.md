# Spike Planner

A concept demand-spike planner on synthetic data. Built by Lakshya Jain; not a product of any company.

## Red metric

10 traps frozen in `metric/traps.json` (sha256 in `metric/FROZEN`). Run `npm run metric`.

| Date | Passing | Note |
| --- | --- | --- |
| 2026-12-13 | 0/10 | Baseline. Trap 1 fails on behavior (missing attendance becomes 0%); the rest fail on missing modules. |
| 2026-12-13 | 9/10 | Slice 3: ledger, governance, engine abstain/conflict/dedupe/cap, run and kill. Floor raised to 9. Trap 8 waits for exports (slice 6). |
