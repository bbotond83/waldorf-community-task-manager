# Test Results

Commands come from each Unit's `unit-test-instructions`; scope and expectations from its `code-generation-plan` and `code-summary`.

## Build status

`npm run verify:local` **passed** on 2026-11-29: `LOCAL_VERIFICATION_PASS sha=eb016c4…`, plus uncommitted U15 and speed-check repair changes. The opt-in page speed checks then passed on the same code. The owner approved emptying the local `public` data, and starting the database although the network could reach its ports. The database was stopped afterwards.

The full check was run in place of the separate per-Unit commands: it runs the same test files as whole groups (the Units' worker-filtered forms are subsets).

## Results

| Check | Result |
|---|---|
| Node tests (`tests.log`, two groups) | 789 and 407 passed |
| Database groups: roles, stack, identity, directory, notifications, seed | 9, 131, 358, 2991, 199 and 61 passed |
| Vitest delivery tests | 1398 passed in 90 files |
| Vitest coverage run | 2594 passed in 200 files |
| Shuffled database run | passed, 141 files, seed 1736698821 |
| Browser, three projects | 840 passed, 102 skipped (not listed one by one; they include the opt-in timing and screenshot specs), 0 failed |
| Verification evidence | 31 passed, 0 failed, 6 outstanding |
| Privacy, secret, SAST, no-deploy scans | passed; 7 moderate dependency findings, none high or critical |

## Coverage

Lines 94.78% (9340/9854), branches 88.12% (8872/10067), functions 95.16% (2970/3121), statements 93.24%. Application code only; SQL is not counted.

## Page timings (milliseconds)

15 passed, 1 skipped (the every-weekday setup check, not a speed target), Chromium. Limit for each page: 2000.

| Spec | Timings (worst where the spec reports it) |
|---|---|
| animal-care | sign-up page 94, with family list 131, information page 121 |
| checklists | parent event 150, admin event 392, admin templates 849, admin editor 396, coordinator templates 55, coordinator editor 130 |
| community | parent groups 57, parent duties 53, teacher schedule 427, admin tasks 847 |
| directory | every measured page 85 or less (30 directory cards) |
| events | list 68, event 69, group 85, admin edit 362 |
| library | list 172, search 69, book 51, form 48 |
| notices | notice list 99, delivery problems 64, daily run 124 |
| recurring | group page 74, family page 65, duty card 62 |
| removal | preview 842, removal 230, result 834 |
| rota | draft 222, publish 226, admin dashboard 974, other pages under 100 |
| sign-in | each role 294 or less |
| swaps | parent page 99, admin list 394 |
| todo | pages 166 or less; claim 112, give back 114 |
| working groups | parent 82, teacher 882, admin 857 |

## Failures

None in this run.

**Earlier run (2026-11-27):** all commands passed, but 13 speed targets were `Unverified` because no test measured them. Loop-back 1 added the tests; all 13 are now measured.

## Loop-Back Log

### Loop-back 1 — 2026-11-27T17:40:47Z

- **Diagnosis:** 13 speed targets are `Unverified` because no current test measures them.
- **Root-cause stage:** code-generation (U1, U7, U8, U9, U10, U11).
- **Planned fix:** add the missing page and action timing tests, and any invented test data they need. U1: its four pages (U-U1-PAGES). U7: swap pages and the four untimed actions (U-U7-PAGES, U-U7-CMDS). U8: three pages, four actions, slot creation and move, daily checks (U-U8-PAGES, U-U8-CMDS, U-U8-SLOTS, U-U8-DAILY). U9: three pages (U-U9-PAGES). U10: save and cancel an event (U-U10-CMDS). U11: full-checklist event page, template pages, copy and save, row actions (U-U11-EVENT, U-U11-TEMPL, U-U11-EDIT, U-U11-ROW). A limit is never relaxed to make a test pass.
- **Estimated impact:** effort large (six Units, each with plan approval and review, then another full check and page timings); no money, substantial weekly model usage; low application risk, though a measurement may show something slow. The full check empties the local data again.

## Target Verification Matrix

The finalized matrix is in `build-and-test-summary.md`. Final verdicts: every applicable target `Met`; CI `N/A`; none `Unverified`, `Not Met` or `Pending`.
