# PROJECT_MEMORY: PBV Spike Planner

## Tier line
Tier 2 professional project (upgraded from Tier 1 on 2026-12-13 at Lakshya's request). Audience: Sabri Kundakcioglu (SVP, Chief Supply Chain Officer, PBV), the Raleigh demand planning team, and public portfolio readers. Promote to Tier 3 if it becomes part of the decision-authority research.

## Goal as a number
- Red metric: 10 of 10 frozen traps pass (baseline 0 of 10 before slice 2), every run printed.
- 100% of displayed numbers computed by src/engine; 0 hard-coded display numbers (gate check).
- Gate green on main; CI required; demo-live URL serves the same commit hash as main.
- Full loop (signal, proposal with reason, sign-off, plan update, audit entry) clickable in under 2 minutes by a stranger, no instructions.
- Note to Sabri sent Mon Dec 14 2026, 8:30 to 9:30 AM ET, with the live link, if slices 0 to 6 are green (D5); otherwise send Tue Dec 15 with whatever is green and LIMITS.md honest.

## Research (A4)
- Use case: PBV Raleigh corporate has demand planning (Demand Planning Manager, Sr Demand Planning Analyst, Demand Planner, SC Planners) and a Routing Team Lead. Source: LinkedIn, Dec 11 2026; Dec 11 call with Emmie Cumby (P&C).
- Tools: PBV uses Microsoft Copilot and Teams; some teams have Claude (Emmie, Dec 11).
- Local signals: NC State football (Carter-Finley Stadium), Carolina Hurricanes (Lenovo Center), Red Hat Amphitheater, summer heat, hurricane season.
- The one insight: an agent can propose spike adjustments, but who approves depends on size, reversibility, and blast radius (decision-authority research).
- Design tokens: not captured. See Open questions.

## Autonomy table (phase 3, this is the design)
Level = MIN(decision ceiling, earned ceiling). Earned ceiling for everything in v1 = recommends, except where noted, because there is no track record yet.
| Judgment | Decision ceiling | v1 level | Why |
| --- | --- | --- | --- |
| Detect a signal, list affected SKUs | executes | executes | Read-only |
| Propose uplift % with reason | recommends | recommends | Planner judges it |
| Apply uplift < 5%, no capacity flag, confidence high | executes | executes, logged, reversible | Small and reversible |
| Apply uplift 5 to 20% or capacity flag | recommends | recommends, planner approves | Moderate impact |
| Apply uplift > 20% or any storm signal | recommends | recommends, manager approves | Large blast radius |
| Any proposal with low confidence or missing input | informs | informs (abstains, "needs input") | Never a defended guess |
| Export to Teams/Copilot | executes on approved records only | executes | Exits by contract |
| Write to a real planning system | owns by humans | never | Out of scope, permanent human gate |

## Decisions log
- 2026-12-13: Prototype idea = event and weather demand spike planner.
- 2026-12-13: Build in Claude Code from this folder; spec of record specs/spike-planner-v1.md.
- 2026-12-13: Upgraded to Tier 2 (Lakshya). All 13 phases owed; exceptions written in the spec.
- 2026-12-13: Graduation date used anywhere = May 2027. Co-op ask: spring 2027, offer by Jan 10.
- 2026-12-13: Kickoff. All 13 critique forks taken as recommended; recorded as spec Deviations D1 to D13 (generic SKUs and neutral title, logical-clock event schema, |pct| tiers, pipeline merged into slice 3, missing module = FAIL in the metric). Slice 4 merged into slice 3.
- 2026-12-13: Slice 0. D14 (single bootstrap commit to main) and D15 (repo named spike-planner). Banned-phrase lint applies only to shipped files (src, docs, dist, index.html, README) because CLAUDE.md and the spec must name the phrase to ban it. Em-dash lint applies everywhere. Views lint and docs check are stubs that fail closed if their input files appear before they are implemented.
- 2026-12-13: Lakshya chose to commit PROJECT_MEMORY.md to the public repo (names and outreach plan included, risk flagged). CLAUDE_CODE_PROMPTS.md stays local (gitignored).
- 2026-12-13: Slice 1. Schema approved as proposed; D16 (no calendar dates, day 1 = Thu), D17 (negative storm dips), D18 (LIMITS.md in slice 6), D19 (proximity keyed by signal class then channel, internal). Capacities set to about 1.4x typical demand after the first draft flagged plain Saturdays. Riskiest assumption: Lakshya reviewed the 10 sample proposals (scripts/sample.mjs) as a planner; all 10 judged credible, reason wording kept as is.
- 2026-12-13: Graphify review on PR #2: landfall-day reason fixed, SKU mutation test added. Missing attendance treated as 0 (not NaN) left on purpose as trap 1. D20: landfall day stays 0%.
- 2026-12-13: Slice 2. Trap API contract approved (header of metric/run.mjs). D21 (trap 7 stated input), D22 (proposeAll), D23 (sha256 freeze). Red baseline 0/10: trap 1 on behavior, traps 2 to 10 on missing modules. Traps 5, 6 and 8 to 10 refuse to pass vacuously (they assert their precondition exists first).
- 2026-12-13: Slice 3. D24 to D29. Metric 0/10 -> 9/10, floor 9; trap 8 waits for exports (D26). Full run: 288 rows (60 auto, 78 planner, 96 manager, 54 informs), 15 capacity-flagged, 1 merged duplicate. Sample table byte-identical to the one reviewed.
- 2026-12-13: Slice 3.1. Graphify reviewed PR #4 after merge: 10 findings. Fixed 9 (D33 governance hole, re-run wiping decisions, kill scope, edit-to-informs, dedupe type, conflict scope, 3 weak tests); declined 1 (edit reopening a decided row is D8 as approved). Each fix undone once in a scratch copy: a test fails.
- 2026-12-13: Slice 5. D30 to D32. UI built and clicked through: storm filter, planner blocked on manager approve, D33 edit held at manager, manager approve, reject needs a reason, storm miss, kill, reset. Fixed during click-through: status message moved to a fixed toast (it shifted the page and made clicks land on the wrong row), filtered card opens, queue overflow, audit hid the person's events. Graphify on PR #5: 10 more findings, 9 fixed, 1 declined (kill reverts all; #4 asked for that).
- 2026-12-13: Lakshya decided: no Loom video. The note goes out with the live link only.
- 2026-12-13: /qa (gstack) found ISSUE-001: edits beyond 60% exported the typed number but the plan applied the capped 60%. Fixed as D40 (edit refused beyond the cap). One-page handout added at docs/handout.html; its PDF stays local in handout/.
- 2026-12-13: Deployed to Vercel (https://spike-planner-sigma.vercel.app, prebuilt from main so the footer hash matches). Slice 8 (D41): synthetic actuals, WMAPE, bias, FVA; formula in the Why drawer; S&OP reframe. Handout numbers (4.9% baseline under-forecast, WMAPE 6.4 to 3.1, +3.4 pts, 12 of 12 traps) are pinned by a test in tests/fva.test.mjs, which fails if they drift from the engine; reprint the PDF after any change. Second recipient is Emmie Cumby. Slice 9 proposed: learning loop (smoothed sensitivity updates as manager-approved proposals; earned autonomy by FVA).
- 2026-12-13: Slice 7.1. Lakshya asked whether UI/UX skills were used (they were not); audit run with ui-ux-pro-max, web-design-guidelines and ecc:accessibility; all 5 findings fixed at Lakshya's pick. No engine, event or export change; metric byte-identical.
- 2026-12-13: Slice 7 QA. Lakshya chose to fix all 5 findings. D38 (queue card order by pending decisions), D39 (loads consolidated per day across SKUs). Metric unchanged, byte-identical to main.
- 2026-12-13: Slice 6. D35 deploy via Actions (Pages source set to GitHub Actions, site public), D36 export format, D37 exported event. Trap 8 green: 10/10, floor 10.
- 2026-12-13: D34. Lakshya: a planner cannot reject a manager-tier row, only flag it for a manager (new flagged event).
- 2026-12-13: Open questions answered: Fluent/Teams look, public repo, GitHub Pages, hand-drawn SVG chart.

## Current state
| Piece | Built | Green |
| --- | --- | --- |
| Spec | yes | approved |
| Repo, CI, branch protection | yes (github.com/Lakshya2905/spike-planner, public; main protected, required check gate, enforced for admins, PR required) | yes: PR #1 CI gate green on Node 20 (f505bc0), merged to main as 921e523 |
| Red metric frozen | yes: 10 traps, sha256-frozen, baseline 0/10 on 2026-12-13 | floor 0 (rises in slice 3) |
| Data generator + engine | slice 1: seeded data, 3 planted cases, TRUTH, CONFIG, formula-only computeUplift | PR #2 CI green, merged to main as 4511279; planted cases still wrong until slice 3 |
| Governance + ledger | slice 3: constructors throw below tier; append accepts only unused governance drafts; no update/delete export | 41 tests; 6 deliberate mutations all caught |
| Pipeline + kill switch | slice 3: run with 4 checkpoints; kill one-way, one event | metric 9/10, floor 9 |
| Review surface (UI) | slice 5: header, F1 to F5, footer; D10 lint live; click-through as Planner and Manager at 1366px, zero console errors | 57 tests; metric byte-identical to main |
| UI + review surface | no | no |
| Exports | no | no |
| docs/LIMITS.md | no | no |
| Demo-live deploy | no | no |
| Learning loop (slice 9) | src/history.js (seeded past events), engine.learn() (smoothing alpha 0.3, step cap 25%, abstain under 3 events), coefficient events manager-only (D42 to D45), 'What the model learned' panel | metric 15/15, floor 15, 82 tests; all 6 concert changes lift FVA on the unseen fortnight 3.38 to 3.48 pts |
| Sent to Sabri | no | no |

## Open questions (ANSWERED 2026-12-13: 1A, 2 public, 3 GitHub Pages, 4 SVG)
1. UI look. A (recommended): Microsoft Fluent / Teams look, so it reads as "a tab in our Teams". B: house prototype style (Sofia Sans Condensed + Instrument Sans, one vermilion accent). C: colors from a PBV site screenshot.
2. Repo visibility: public portfolio repo (recommended, it is synthetic) or private until Sabri replies.
3. Host: GitHub Pages (recommended, static, free) or Vercel.
4. Chart: hand-drawn SVG (recommended, no dependency) or Chart.js.

## Next steps
1. Kickoff done 2026-12-13.
2. Slices 0 to 7 in CLAUDE_CODE_PROMPTS.md (slice 4 merged into 3). Slices 0 to 5 built (4 merged into 3). Slices 0 to 6 merged and live at https://lakshya2905.github.io/spike-planner/ (metric 10/10, floor 10). Stranger check 2026-12-13: fresh tab, footer hash cc80e0c = main HEAD, demo banner, zero console errors, manager approve shows in the export, reload resets. Slice 7 QA done: top 5 fixed (D38 card order, start line, audit counts auto-applies, D39 loads per day, weekday axis and storm scenario label). Slice 7.1 accessibility pass done (ui-ux-pro-max, web-design-guidelines, ecc:accessibility): focus kept after every redraw, permanent status region, 24px targets, white header focus ring, 12px minimum text, phone timeline and header. Next: send the note (no Loom). D34: planners flag manager rows, only managers reject them.
3. Publish, verify as a stranger, send note; log SENT in Session_Log.md and here.
4. Slice 9 (2026-12-14): learning loop built on branch slice-9-learn. Earned autonomy is a recommendation only (D45); changing tier ceilings from track record is a future slice with its own traps.

## Scars
- 2026-12-14, slice 9: my hand-worked test expected 0 of 3 past calls to beat no call; the engine said 2, and the engine was right (+20 vs actual 12 errs by 8, under 12). Check the arithmetic of a fixture before blaming the code. The D10 lint also caught learning parameters typed into view copy; they now come from engine LEARNING.
- 2026-12-13: The slice 7 plan promised the review and QA skills and they were not run until Lakshya asked. When a plan names a skill, invoke it in that step.
- 2026-12-13: Clicking by screen position after the kill switch missed Reset: the button's longer label shifted the header. Click by element reference after any label change.
- 2026-12-13: PRs 5, 6, 7 merged with the Graphify check still pending (Lakshya asked to merge; CI green on all three). Graphify findings, if any arrive, go into slice 7.
- 2026-12-13: `node --test tests/` fails on Node 25 (directory treated as a module). Use bare `node --test`, which auto-discovers *.test.mjs on Node 20 and 25.
- 2026-12-13: Writing a JS string escape for an em-dash produced the literal character in the file, and the gate caught it. Check bytes with od -c when a test needs a banned character; keep it as an escape.
- 2026-12-13: Trap 05 first wrapped approveEvent and append in one catch-all, so a wiring TypeError would have read as "planner blocked" (false PASS, proven with stubs, caught by Graphify on PR #3). Catch only the exception you mean; let everything else fail loudly.
- 2026-12-13: Merged PR #4 while the non-required Graphify review was pending; it then found a real governance hole (planner edits a manager row down, then approves it). Wait for the review before merging, even when it is not a required check.
- 2026-12-13: An in-flow status banner re-rendered above the content shifted every row, so the next click hit a different row. Feedback that appears after an action must not move the layout (use a fixed toast).
- 2026-12-13: zsh has no PIPESTATUS; verify exit codes with a direct run, not through a pipe.
