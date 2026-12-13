# PBV Spike Planner: standards (Tier 2)

Read PROJECT_MEMORY.md first, then specs/spike-planner-v1.md. Files are the source of truth; this chat is not.

## Hard rules
- Tier 2 professional project (project-creator skill). Strangers and skeptics will read it; every claim needs a mechanism.
- Spec before code. Propose-first: for each slice, post a 3 to 8 bullet plan against the spec and flag deviations BEFORE writing code. One-way doors (data schemas, event log format, export format, anything public) always wait for my OK. Reversible internals may proceed with the assumption stated inline. Approved deviations go in the spec under "Deviations" with date and reason.
- Ask, do not assume. Batch questions into one round, each as a fork with options and a recommendation.
- Red metric first. Each capability slice starts by freezing a trap test that the current code FAILS, printed red with its baseline every run. It becomes a gating floor only after it passes.
- Gates before claims. Never say "works", "passes", or "deployed" before the gate has run and you have shown its output. Floors rise and never lower.
- Structural safety over instructions. Make forbidden states unreachable: the event log is append-only (frozen objects, no update or delete API); the plan state is a pure function of the event log; an approval event below the row's tier cannot be constructed (the constructor throws).
- Abstention beats a defended guess. Missing or conflicting inputs produce "needs input" or "conflict: both values shown", never a silent default.
- Every value carries confidence and provenance from day one.
- Never fake data behavior. Every number on screen is computed by src/engine on seeded synthetic data. No hard-coded display numbers.
- Synthetic data only, labeled in header and footer. No PepsiCo or PBV logos or trademarks. Never use "under 2% defects" or any real PBV metric. The page says it is a concept built by Lakshya Jain, not by PBV.
- No em-dashes anywhere (CI checks).
- Record before act, govern before think: the audit log and tier governance exist before any proposal logic.

## Workflow
- One slice at a time on a branch, merged to main only on a green gate via PR. Never commit to main directly.
- Plumbing slices must leave the metric output byte-identical, so later movement is attributable.
- Every new check must be seen to FAIL once before it is trusted: break it on purpose, show the red output, restore.
- Verify by mechanism (gate output, rendered page, browser console), never by your own summary.
- For any UI change, open the page in a browser and check console errors before calling the slice done.
- At the end of every slice, update PROJECT_MEMORY.md (Current state, Decisions log, Next steps, Scars).

## Commands
- `npm test` runs unit tests (node:test, no framework).
- `npm run metric` runs the red metric suite, prints PASS/FAIL per trap with the baseline.
- `npm run gate` = lint (no em-dashes, no banned phrases) + test + metric floors + docs check. Exit code non-zero on any failure (verify both directions).
- `npm run build` writes dist/index.html, single file, everything inlined, footer shows the git short hash.

## Layout
src/data.js (seeded generator with planted hard cases) / src/engine.js (pure decision functions) / src/governance.js (tiers, autonomy table, event constructors) / src/ledger.js (append-only event log) / src/pipeline.js (stage runner with checkpoints and kill switch) / src/exports.js (Teams/Copilot text, dry-run vs copy) / src/views.js / index.html / tests/ / metric/traps.json + metric/run.mjs / scripts/gate.mjs / docs/LIMITS.md / .github/workflows/gate.yml
