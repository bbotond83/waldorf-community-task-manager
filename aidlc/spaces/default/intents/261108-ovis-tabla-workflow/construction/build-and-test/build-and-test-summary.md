# Build and Test Summary

Sources: every Unit's `code-generation-plan`, `unit-test-instructions`, `code-summary` and quality requirements.

## Status

- **Build and all executed checks: passed** (2026-11-29).
- **Stage result: passed.** Every applicable target is `Met`. The 13 speed targets that were unmeasured on 2026-11-27 are now measured.
- Strategy: Standard. Integration, performance and security instructions were written.
- Coverage expectation: at least 80% lines, branches and functions across application code (not SQL). It is measured for the project as a whole, not per Unit.

## Target Verification Matrix

Evidence "full" means `npm run verify:local` on 2026-11-29 (`.verification/logs/`). "Pages" means the opt-in page timing run (14 spec files) the same day (output in `test-results.md`). Targets are `NFR9.x` in the named Unit unless stated.

| Target ID | Source | Expected | Actual | Evidence | Owning Stage | Verdict |
|---|---|---|---|---|---|---|
| COV | team.md Testing Posture | lines, branches, functions at least 80% | 94.78 / 88.12 / 95.16 % | full: coverage | build-and-test | Met |
| STATIC | team.md | format, lint, CSS lint, type check pass | passed | full | build-and-test | Met |
| TESTS | team.md, NFR6 | all tests and the shuffled run pass | passed, 0 failed | full | build-and-test | Met |
| DBRULES | NFR1, 3, 4, 5, 10, 11 | database rule tests pass | passed; the per-rule case list was not re-audited here | full: database steps | build-and-test | Met |
| DELIVERY | NFR7 | build, bundle check, start smoke pass | passed | full | build-and-test | Met |
| BROWSER | NFR7, NFR8 | browser flow passes, no serious or critical accessibility findings | 840 passed, 102 skipped, 0 failed | full: browser | build-and-test | Met |
| SEC | team.md | no high or critical dependency or SAST finding; secret, privacy, no-deploy scans pass | passed; 7 moderate dependency findings | full: security | build-and-test | Met |
| CI | Testing Contract | tests run in CI before merge | not applicable: the plan runs no CI Pipeline | aidlc-state.md | ci-pipeline | N/A |
| P-U2 | U2 9.1, 9.2 | pages under 2 s; draft and publish under 5 s | worst page 974 ms; publish 226 ms | pages, full | build-and-test | Met |
| P-U3 | U3 9.1, 9.2 | under 2 s | worst page 85 ms; directory call within limit | pages, full | build-and-test | Met |
| P-U4 | U4 9.8 to 9.10 | under 2 s | worst page 882 ms; commands within limit | pages, full | build-and-test | Met |
| P-U5 | U5 9.1, 9.6 | pages under 2 s; daily run under 30 s | 99 ms; run 124 ms | pages, full | build-and-test | Met |
| P-U6 | U6 9.1 to 9.3 | pages and checks under 2 s; publish under 5 s | worst page 974 ms; publish 226 ms; checks within limit | pages, full | build-and-test | Met |
| P-U7-DAILY | U7 9.3 | daily check under 5 s | within the test limit | full: swaps-timing | build-and-test | Met |
| P-U9-DB | U9 9.2, 9.3 | save and mark under 2 s; daily check under 5 s | within limits | full: recurring-timing, recurring-check | build-and-test | Met |
| P-U10-PAGES | U10 9.1 | under 2 s | worst 362 ms | pages | build-and-test | Met |
| P-U11-DAILY | U11 9.9 | two daily checks under 10 s | under 5 s; the "adds no measurable time to other checks" clause has no separate assertion | full: checklist-checks | build-and-test | Met |
| P-U12 | U12 9.11 to 9.16 | pages under 2 s; commands under 1 s; check limits | worst page 166 ms, command 114 ms; database limits passed | pages, full | build-and-test | Met |
| P-U13 | U13 9.1 to 9.3 | under 2 s; check under 5 s | worst page 172 ms; limits passed | pages, full | build-and-test | Met |
| P-U14 | U14 9.1 to 9.5 | under 2 s | preview 842, removal 230, result 834 ms | pages, full | build-and-test | Met |
| P-U15 | U15 NFR6.5 | load under 60 s | about 0.2 s | full: migration-load-timing | build-and-test | Met |
| U-U1-PAGES | U1 9.1 | 4 pages under 2 s | worst 847 ms | pages: community | build-and-test | Met |
| U-U7-PAGES | U7 9.1 | swap pages under 2 s | parent 99, admin list 394 ms | pages: swaps | build-and-test | Met |
| U-U7-CMDS | U7 9.2 | 5 actions under 2 s | worst 7.0 ms | full: swaps-timing | build-and-test | Met |
| U-U8-PAGES | U8 9.1 | 3 pages under 2 s | worst 131 ms | pages: animal-care | build-and-test | Met |
| U-U8-CMDS | U8 9.2 | 4 actions under 2 s | worst 6.6 ms | full: animal-timing | build-and-test | Met |
| U-U8-SLOTS | U8 9.3 | year of slots under 10 s; repeat under 2 s; move under 5 s | create 10.4, repeat 3.7, move 14.1 ms | full: animal-timing | build-and-test | Met |
| U-U8-DAILY | U8 9.4 | each daily check under 5 s | worst 51.7 ms | full: animal-timing | build-and-test | Met |
| U-U9-PAGES | U9 9.1 | 3 pages under 2 s | worst 74 ms | pages: recurring | build-and-test | Met |
| U-U10-CMDS | U10 9.2 | save and cancel event under 2 s | worst 6.2 ms | full: events-timing | build-and-test | Met |
| U-U11-EVENT | U11 9.5 | full-checklist event page under 2 s | parent 150, admin 392 ms | pages: checklists | build-and-test | Met |
| U-U11-TEMPL | U11 9.6 | template pages under 2 s | worst 849 ms | pages: checklists | build-and-test | Met |
| U-U11-EDIT | U11 9.7 | copy and save template under 2 s | copy 3.9, save 9.7 ms | full: checklist-timing | build-and-test | Met |
| U-U11-ROW | U11 9.8 | take, give up, done under 1 s | worst 3.3 ms | full: checklist-timing | build-and-test | Met |

## Readiness

| Area | State |
|---|---|
| Build-ready | Yes |
| Test-ready | Yes |
| Deployment-ready | Not applicable: no hosted site exists |

## Known limitations and outstanding items

- The tested tree is commit `eb016c4` **plus uncommitted U15 and speed-check repair changes**, so no commit identifies it yet.
- The evidence report lists 6 outstanding items for hosted targets and Safari, which were not run.
- Whether the spreadsheet load reads the real workbook layout is not verified (owner's trial run).
- Requirement tracing has uncovered IDs. Investigated on 2026-11-29: one screen wording gap (AC13.1.4), one partly built database safeguard (U11 7.11) and missing tests in U11 and U8; 245 quality sub-requirements were not verified one by one. See `cross-unit-traceability.md`.
- The page timings ran in Chromium only, on the owner's computer, after the full check on the same code.
- The admin templates list took 849 ms here and varied between 350 and 848 ms during U11's repair; the cause was not investigated. It is within the 2000 ms limit.
- The 102 skipped browser tests were not listed one by one.
