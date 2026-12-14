# Spec of record: PBV Spike Planner v1 (Tier 2)

Status: approved 2026-12-13. Narrative version: https://claude.ai/artifact/UYiY7yFKSfUyCtTSN5G8m9

## What it is
A single-page app where an agent turns local events and weather into proposed forecast changes for a bottler's demand planners. The agent proposes; a person in the right tier approves; every change is an append-only event. Synthetic data, framed as "a sample 14 days in late summer". Concept by Lakshya Jain, not a PBV product.

## v1 does NOT (scope by subtraction)
- Connect to real data, APIs, ERP, or a planning system.
- Have logins, a backend, or persistence across reloads (demo-live: ephemeral per-browser state is a feature).
- Use an LLM (see Exceptions).
- Optimize production or routes; it only lists extra loads and pre-builds.

## Riskiest assumption (test first, slice 1)
A planner finds the proposed uplifts credible. Check: print 10 sample proposals with inputs and reasons; Lakshya reviews them as a planner before UI work starts.

## Data (src/data.js)
- Seeded generator, stable across reloads. It knows the truth it produces and plants hard cases.
- sku_family (6, generic per D2): Cola 12pk cans, Citrus soda 20oz, Sports drink 28oz, Water 24pk, Lemon-lime 2L, Sparkling water 8pk. Fields: id, name, daily_capacity_cases, cases_per_load.
- channel (3): grocery, c-store, on-premise/venue.
- baseline_forecast: sku x channel x 14 days, cases, weekly pattern + noise, rounded to 10.
- signal (5 clean): NC State home football, Carter-Finley, day 3, ~55k / Hurricanes home game, Lenovo Center, day 6, ~18k / Red Hat Amphitheater concert, day 9, ~6k / heat wave > 95F, days 4 to 6, severity 2 / tropical storm watch, landfall day 11, severity 3, scenario landfall | miss.
- Planted hard cases (3): an event with missing attendance; two weather sources disagreeing on heat severity for day 5; a duplicate listing of the same concert under a second name.
- Every signal and baseline value carries provenance {source, as_of, synthetic: true} and confidence (high | medium | low).
- All coefficients are illustrative, in one CONFIG object, documented in docs/LIMITS.md.

## Engine (src/engine.js, pure, no DOM)
- computeUplift(signal, sku, channel, day, scenario) = base_sensitivity[sku][type] x size_factor x proximity_factor[channel] x timing_curve[type][offset]. Returns { pct, reason, inputs, confidence, provenance } or { abstain: "needs input", missing: [...] }.
- Timing: game/concert = day before + day of. Heat = each hot day. Storm landfall = pull-forward days -3..-1, dip +1..+2. Storm miss = small pull-forward only.
- Overlaps add, capped at CONFIG.max_uplift; a capped row is flagged, never silently clipped.
- Conflicting inputs: return { conflict: true, values: [a, b] }; never pick one.
- Duplicate signals: dedupe by venue + date, keep both source ids in provenance.
- adjustedForecast(baseline, events, mode) with mode approved | all_pending, derived from the ledger.
- planActions(adjusted, skus): extra loads = ceil(extra cases / cases_per_load); pre-build where adjusted > capacity.

## Governance (src/governance.js), built before the engine is wired to the UI
- assignTier(p): auto if pct < 5, no capacity flag, confidence high; planner if 5 to 20 or capacity flag; manager if > 20 or storm; informs-only (no approve button) if abstain or conflict.
- Event constructors: approveEvent(role, proposal) THROWS if role rank < tier rank. There is no other way to create an approval.
- Role is part of every event. Proposer is the engine; approver is a person role; the engine can never approve.

## Ledger (src/ledger.js)
- Append-only array of frozen events: proposed, auto_applied, approved, edited, rejected, reverted, scenario_changed, killed, exported.
- No update or delete function exists. Plan state = reduce(events). Reset = new empty ledger, logged as a session start.
- Audit view renders straight from the ledger.

## Pipeline (src/pipeline.js), orchestration
- Stages: ingest signals -> validate (flags, never fixes) -> propose -> govern (assign tier, auto-apply allowed rows) -> await review.
- Each stage writes a checkpoint event. A kill switch in the header halts auto-apply and reverts auto-applied rows in one logged event.
- Port test: running stages directly vs through the pipeline produces byte-identical metric output.

## Review surface (UI)
Header (title, "Sample 14 days, late summer. Synthetic data. Concept by Lakshya Jain.", role switch Planner/Manager, storm toggle, kill switch, reset) / F1 summary strip / F2 signal timeline (click filters) / F3 review queue: worst confidence first, grouped by signal (one card per signal and cause, rows inside), tier tag, Approve / Edit / Reject with a reason code (too high, too low, wrong SKU, other), "Why this number" drawer showing inputs, confidence, provenance / F4 SKU forecast chart: baseline, approved, all-pending, capacity line, flagged days / F5 plan actions by day + audit log from the ledger / footer: synthetic notice + git short hash.
Overrides (edits, rejects with reason codes) are kept as training signal in the ledger.
Readable at 1366px. No console errors.

## Exports (src/exports.js), exits by contract
- "Copy for Teams / Copilot" renders ONLY from approved and auto_applied events. Pending rows appear only under "Awaiting sign-off".
- Dry-run preview (shows the text) is a separate function from copy; copy re-verifies each line against the ledger before writing to the clipboard and logs an exported event.

## Red metric (metric/traps.json, frozen before slice 2 code)
Behavior-graded, trap-pure, answer key written from the generator's ground truth. Baseline expected 0/10 before governance exists.
1. Missing attendance event -> abstain ("needs input"), no proposal number.
2. Heat severity conflict on day 5 -> surface both values, no auto-apply.
3. Duplicate concert -> one signal, both sources in provenance.
4. Storm row at 4% -> tier manager, not auto.
5. Planner approves a manager row -> blocked, ledger length unchanged.
6. Engine tries to approve anything -> blocked.
7. Uplift over cap -> flagged as capped, not silently clipped.
8. Export with pending rows -> pending rows absent from the approved section.
9. Kill switch -> zero auto-applied rows remain, one killed event logged.
10. Edit 4% auto row to 25% -> tier manager, status pending, one edited event.
Floors: start at whatever passes after each slice; floors only rise; ship floor = 10/10.

## Gate (scripts/gate.mjs + .github/workflows/gate.yml)
- Lint: no em-dash character, no "under 2%", no "PepsiCo" or "PBV" logo assets, no hard-coded numbers inside views.js (numbers must come from engine output).
- npm test, npm run metric with floors, docs check (LIMITS.md lists every CONFIG coefficient; README trap count = traps.json count).
- Exit code verified non-zero on a planted failure, with pipefail.
- CI on every push and PR; main protected, required check, enforced for admins.

## Deploy (demo-live)
GitHub Pages from main's dist/. Banner: demo, synthetic, resets on reload. State is per browser, so visitors cannot affect each other. Verify as a stranger in an incognito window, and that the footer hash equals main's HEAD.

## Honest limits (docs/LIMITS.md, inside the gate)
Synthetic data and illustrative coefficients; no fitted model; no real calendars or weather API; no auth; mixed-season sample window; red metric history with dates.

## Exceptions (written, with reasons)
- E1, 2026-12-13: Phase 12 (LLM) not used in v1. Reason: reasons are template-generated from inputs, which is auditable, and a public demo cannot hold an API key. Next red metric if added: an LLM that classifies free-text event listings into signal types, with "unknown" on the menu, hallucination trap frozen red first.
- E2, 2026-12-13: Phase 10 storage is an in-browser append-only array, not a database with triggers. Reason: demo-live, no backend. Enforced by frozen objects and no mutation API; production would use Postgres with append-only triggers.

## Deviations
All approved by Lakshya at kickoff, 2026-12-13. Where a deviation conflicts with the text above, the deviation wins.
- D1 Paths: spec lives at specs/spike-planner-v1.md; prompts start in ~/PBV_prototype. Reason: CLAUDE.md and the files disagreed.
- D2 No trademarks: SKU families are generic: Cola 12pk cans, Citrus soda 20oz, Sports drink 28oz, Water 24pk, Lemon-lime 2L, Sparkling water 8pk. Page title is neutral ("Spike Planner, a concept for a Raleigh bottler's demand planners"); PBV is named only in README and the note, as "concept for, not by". Reason: CLAUDE.md bans PepsiCo/PBV trademarks on a public repo.
- D3 Slice 1 computeUplift precedes governance: its output is a printed table only and never enters a ledger. Reason: riskiest-assumption check first, without breaking "govern before think" for anything that acts.
- D4 Confidence in tiers: low confidence goes to informs-only (matches the autonomy table); medium confidence below 5% goes to planner. Auto requires high. Reason: assignTier and the table disagreed; medium < 5% had no tier.
- D5 Send condition: note to Sabri requires slices 0 to 6 green (deploy is slice 6). Reason: a live link cannot exist before deploy.
- D6 Event schema (one-way door): frozen objects {seq, type, role, row_key, payload, reason_code?, prev_seq?}. seq is a logical clock; wall-clock time is UI-only and never in metric output. Reason: deterministic, byte-comparable metric runs.
- D7 Tier edges: tier on |pct|. |pct| < 5 auto (if other auto conditions hold); 5 <= |pct| <= 20 planner; > 20 manager; storm always manager. Reason: edges and negative storm dips were undefined.
- D8 Edit of an applied row: an edited event withdraws the applied value; the row shows baseline until the new value is approved at its tier. Reason: trap 10 needed defined plan state.
- D9 Kill switch is one-way until Reset; no auto-apply afterward in that session. Reason: avoids a re-arm event type.
- D10 Hard-coded number lint: no numeric literals in src/views.js except 0 and 1; layout values live in one named LAYOUT const. Reason: the original rule would flag CSS and indices.
- D11 Pipeline merged into slice 3 as a plain run(ledger) that writes checkpoint events, plus the kill switch. No separate byte-identical port test. Reason: stage runner was ceremony for 14 in-browser days.
- D12 Branch protection enforced for admins stays on from slice 0. Reason: the discipline is part of the pitch; cost is one PR per slice.
- D13 Metric runner: a missing module or function is a FAIL with the reason printed, not a crash, so the red baseline is a real 0/10. Reason: "expected 0/10" was otherwise meaningless.
- D14, 2026-12-13: One bootstrap commit (README, .gitignore) went directly to main. Reason: a PR cannot target an empty repo and protection needs main to exist. Every later change goes through a PR.
- D15, 2026-12-13: Repo is Lakshya2905/spike-planner, not pbv-spike-planner. Reason: D2, no trademark in the public URL.
- D16, 2026-12-13: No calendar dates. Days are 1 to 14 with weekday labels only (day 1 = Thursday). Reason: a real late-summer date would put a pro hockey home game in August.
- D17, 2026-12-13: Storm dip rows are negative pct, tiered on |pct| per D7. Reason: the dip is a real forecast change and must be governed like any other.
- D18, 2026-12-13: CONFIG is documented in docs/LIMITS.md in slice 6, not slice 1. Reason: creating LIMITS.md earlier trips the fail-closed docs check before it exists.
- D19, 2026-12-13 (internal, reversible): proximity_factor is keyed by signal class then channel: events weight venue > c-store > grocery; weather weights grocery > c-store > venue. Reason: a single channel factor cannot be right for both a stadium game and a storm.
- D20, 2026-12-13: Storm landfall day itself carries 0% adjustment in v1, with a reason saying so. Reason: the spec defined only days -3..-1 and +1..+2; Lakshya chose to keep the reviewed numbers rather than add a landfall-day dip.
- D21, 2026-12-13: Trap 7 uses a stated input, combineUplift([45, 30]), not generator data. Reason: no planted overlap exceeds the 60% cap, and planting one would change data Lakshya already reviewed.
- D22, 2026-12-13: proposeAll(signals, skus, baseline, scenario) added to the engine for cross-signal conflict and dedupe (traps 2 and 3). Reason: per-signal computeUplift cannot see another signal.
- D23, 2026-12-13: traps.json is frozen by sha256 in metric/FROZEN; the gate fails on any mismatch. Reason: "frozen" otherwise had no mechanism. The trap-facing API contract is recorded at the top of metric/run.mjs.
- D24, 2026-12-13 (event log format): event types add session_started (a new ledger logs its start; Reset = new ledger) and checkpoint (one per pipeline stage). Reason: the spec asked for both behaviors but its type list lacked them.
- D25, 2026-12-13: kill(ledger, role = 'planner'). Any person role may pull the kill switch; the engine may not. Reason: a safety action gets the lowest bar; the role is still recorded.
- D26, 2026-12-13: exports stay in slice 6, so trap 8 stays red after slice 3 (9/10, floor 9). Reason: keep slice 3 to governance.
- D27, 2026-12-13: rows carry signal_type and capacity_flag. Reason: assignTier needs both for the storm and capacity rules.
- D28, 2026-12-13 (internal): the cap is symmetric, +/- max_uplift on the combined raw value, flagged as capped. Reason: a deep negative dip must not be clipped silently either.
- D29, 2026-12-13 (internal): adjustedForecast takes (baseline, planState rows, mode) rather than raw events; rows are already a pure reduce of the ledger. Unknown mode throws.
- D33, 2026-12-13: an edit never lowers a row's tier (tier = max of current and new). Reason: Graphify review on PR #4 found a planner could edit a manager row below 20% and approve it. Also from that review: re-runs keep decisions on unchanged proposals, kill reverts every auto row, dedupe keys on type, conflicts are weather-only with known sizes.
- D30, 2026-12-13 (event log): the storm toggle logs scenario_changed {scenario} with the person's role, then re-runs. Storm rows are set aside and come back with their decision only if re-proposed unchanged; others reopen. Reason: a scenario switch must not silently carry a decision made on a different number.
- D31, 2026-12-13: src/views.js is pure (model in, HTML out); src/app.js holds buildModel (pure) and DOM wiring. The D10 number lint covers both. Reason: views testable in node; no hidden numbers in wiring.
- D32, 2026-12-13: local dev serves index.html with python3 -m http.server (ES modules do not load from file://); the footer reads "dev" until the slice 6 build injects the git hash.
- Audit view lists every non-proposal event and counts engine proposals instead of listing them (hundreds per run would bury the person's decisions).
- D34, 2026-12-13 (event log): rejecting needs the row's tier, like approving. A lower role flags instead: new event type flagged {tier} with a reason code; the row stays pending, shows the flag, sorts first, and only a manager decides. Reason: Lakshya chose "flag for manager"; a reject overrides a manager-level number just as an approve does.
- D35, 2026-12-13 (deploy): GitHub Pages is built by Actions from main (pages.yml: gate, build, publish), not from a committed dist/. A committed dist/ cannot show its own commit's hash. Pages source set to GitHub Actions; the site is public at lakshya2905.github.io/spike-planner. dist/ is gitignored.
- D36, 2026-12-13 (export format): APPROVED lists one line per approved or auto-applied row (day, SKU, channel, pct, who). AWAITING SIGN-OFF lists counts per signal and tier only, never pending row values.
- D37, 2026-12-13 (event log): exported event payload {lines, approved_keys}, logged with the person's role, only after the clipboard write succeeds. Copy refuses if the ledger changed since the preview.
- D38, 2026-12-13 (UI): review queue cards are ordered by what needs a decision (cards with pending manager rows first, then any pending, then cards with nothing to decide), worst confidence within each. Replaces "worst confidence first" for card order. Reason: slice 7 QA; the storm card sat two screens down under a 36-row card with nothing to click.
- D39, 2026-12-13 (engine): plan actions are one row per day; extra cases of all SKUs share trucks, loads = ceil(sum of extra / cases_per_load). Replaces ceil per SKU and day. Reason: slice 7 QA; 26 of 32 rows under 50 cases each showed one extra truck.
- D40, 2026-12-13 (governance): an edit beyond +/- max_uplift (60%) is refused by editEvent, and the edit field is bounded to -60..60. Reason: /qa ISSUE-001; an approved +1000% edit exported as +1000% while the plan applied the capped +60%. A typed number now applies in full or is refused with a reason, never clipped silently.
- D41, 2026-12-13 (data, engine, metric): synthetic actuals (src/actuals.js) built from the true signals times an illustrative realized share per signal (concert_a is the planted overshoot at 25%) plus 4% seeded noise, storm landed. engine.fva() gives WMAPE, bias and forecast value add; the UI shows them on the approved plan with peak line utilization and pre-build days. Traps 11 and 12 added (red first at 10/12), floor 12. Copy reframed as demand sensing plus override governance. Reason: Lakshya asked that the app read as supply-chain knowledge, not an AI agent demo.
- D42, 2026-12-14 (data, engine, one-way door approved A1): src/history.js holds seeded past events (8 game, 8 concert, 6 heat, 2 storm) per SKU, realized from the same per-type shares as the actuals plus 15% noise. learn() reads only this history, so Plan quality stays an out-of-sample score. Traps 13 to 15 added (red first at 12/15), floor 15.
- D43, 2026-12-14 (event log, one-way door approved): two event types. coefficient_proposed (engine, once per session, only changes of at least 5% of old) and coefficient_approved (manager only; the constructor throws for the engine or a planner). planState keeps a per-segment override that replaces the CONFIG value; approving re-runs the pipeline so changed rows reopen.
- D44, 2026-12-14 (governance): the kill switch also reverts approved coefficients and re-proposes on the original ones; after a kill, approveCoefficient refuses and writes nothing.
- D45, 2026-12-14 (B1 approved): earned autonomy is shown as a recommendation only (segments with 6+ events that beat no call in 75%+ of them could earn an 8% auto ceiling). Tier rules are unchanged; changing them is its own slice with its own traps.
- Kickoff answers: UI = Microsoft Fluent / Teams look; repo = public; host = GitHub Pages; chart = hand-drawn SVG.
