# Ovis tábla work: open issues and follow-up plan

Source: the finished AI-DLC intent `261108-ovis-tabla-workflow` (all 18 stages completed, merged to `main` up to commit `64187013`, PR #24). Prepared 2026-11-29.

## How this list was made

- Read the Build and Test record (`build-and-test-summary.md`, `test-results.md`, `cross-unit-traceability.md`), every Unit's `code-summary.md`, every stage's `memory.md`, and the **last** review of every stage and Unit.
- Review findings: 458 rows in last reviews are not marked "Resolved". Spot checks showed that findings marked `New` in a last code review were normally fixed afterwards without a fresh review (for example U4 R-01, U5 R-01, U6 R-01, U11 R-04, U12 R-01 are fixed). So this list concentrates on findings marked **`Accepted risk`** or **`Unresolved`**, plus open items named in the summaries. The 350 design-stage `New` findings were not re-checked one by one; the later code reviews cover the built result.
- "Verified" below means the item was checked against the current code on 2026-11-29. "Record" means it comes from the workflow record and was not re-checked.

## Rating scale

- **Severity**: how bad it is when it happens. Critical / High / Medium / Low.
- **Impact**: who or what is affected.
- **Priority**: P1 = do next (time limit or cheap and visible); P2 = before real data or a hosted site; P3 = backlog, do when convenient.

## Issues

### P1 — do next

| # | Issue | Source | Severity | Impact | State |
|---|---|---|---|---|---|
| 1 | **Database tests use fixed 2027 dates.** `swaps-propose-answer.test.ts` (2027-03-01) and `swaps-for-later-units.test.ts` (2027-03-28) will fail from those dates; `seed.test.ts` fails before 2027-06-30 once too few future weekend picks remain. 29 test files under `tests/database/` contain 2027/2028 dates; most were never analysed. | U7 review-05 R-19; U7 code-summary | **High** | The required `Validate` check fails on every pull request although the app has not changed: nothing can be merged. **Deadline 2027-03-01.** | Verified |
| 2 | **Admin weekend pick can go to the wrong family.** `weekend_pick_assign` (only defined in `20261053`) reads the week before locking. If a swap or reassignment moves the week at the same moment, the pick lands on the new family and the "you got a weekend duty" notice can reach the former family. The same gap was fixed for parents in `20261075`. | U7 review-05 R-23 | Medium | Wrong family is told it has a weekend duty; rare (needs two actions at once). | Verified |
| 3 | **"All done" message has the wrong wording.** Shows "Minden feladat kész! Köszönjük a közösség munkáját." Rule and mockup say "Minden kész: jöhet a záró kör." (closing round can start). | AC13.1.4 / FR13.5, cross-unit traceability | Low | Organisers are not told the closing round can start. One-line fix plus a test that checks the text. | Verified |

### P2 — before real data or a hosted site

| # | Issue | Source | Severity | Impact | State |
|---|---|---|---|---|---|
| 4 | **Removal races left open.** Commands that name a person or family without locking them can attach a just-removed parent or family: `duty_reassign`, `library_book_add`, `library_book_change`, `event_role_save`, `checklist_add_task`; also a sign-up during an event removal. A parent removed alone gets no later clean-up run. | U14 code-summary "open limitations"; U10 R-02 | Medium–High | Privacy: a removed (anonymised) person can stay linked to new records. Needs two actions at once, so rare in a small community. | Verified (no later migration changes these functions) |
| 5 | **Re-running the spreadsheet load could recreate a deleted family.** The delete outcome also deletes the family's load record, which is what stops duplicates. Re-running the load with the same row recreates the family with real names and contact details. | U14 review-02 R-05 | High | Privacy / right to erasure. Matters only when the real load runs (hosting work), but must be fixed before it. | Record |
| 6 | **Restoring a removed family cannot give a parent their sign-in back at the same e-mail address** (`EMAIL_UNAVAILABLE`). Undoing a mistaken removal is incomplete. | U14 review-02 R-02 | Medium | Super admin cannot fully undo a mistake. **Needs an owner decision** on the intended behaviour. | Verified (test pins current behaviour) |
| 7 | **Removal result messages can be untrue.** Every failure says "semmi sem változott" even when the database may have committed; each submit makes a new idempotency key, so a second click is not a safe replay. | U14 review-02 R-03 | Medium | Super admin may believe nothing happened after a partial success. | Record |
| 8 | **"Anonymise" label can end in permanent deletion.** The list checks links before the removal steps, the run after them. | U14 review-02 R-04 | Medium | Irreversible outcome differs from what the screen promised. | Record |
| 9 | **Database is looser than the pages for group admins.** A group-admin grant works in the database without a parent grant; the pages require both. | U1 review-02 R-01 (accepted risk) | Medium | Defence in depth only (pages fail closed). Decide the rule and pin it with a test. | Record |
| 10 | **Sign-up notes are visible to everyone, teachers included,** and the hint does not say so. A parent could write health or child details. | U10 review-04 R-04 (accepted risk) | Medium | Privacy of sensitive notes. Likely a text change on the form. | Record |
| 11 | **Missing "two people at once" tests.** U11: two helpers marking one task done, deleting a task while it is taken, cancelling an event while a task is taken (5.9, 5.11, 5.12). U10: removal pair has no outdated-screen or two-at-once case (R-01). U7: first pick against acceptance/reassignment/cancellation, swap of a picking week (R-10, R-26). | cross-unit traceability; U10 R-01; U7 R-10, R-26 | Medium | Unknown bugs may hide in these paths; the coverage figure cannot see SQL. | Record ("no test found" by text search) |
| 12 | **Missing clock-change tests.** Checklist dates (U11 7.13) and animal-care time limits and reminder windows (U8 7.3) are not tested in the March and October clock-change weeks. | cross-unit traceability | Medium | Reminders or limits could be one hour off twice a year. | Record |
| 13 | **Lock order gaps that can cause a deadlock abort** (not data damage): family removal/archive versus swap commands (U7 R-24), batch lock set computed before locking (U7 R-12), recurring mark does not lock the rota week as designed (U9 R-01). | U7 review-05; U9 review-04 | Low–Medium | One of two simultaneous actions fails with a database error. | Record |
| 14 | **Spreadsheet load not proven on the real layout** (FR18.3). The owner's trial run on the anonymised workbook is blocked until the anonymiser is fixed, re-run and checked. | traceability; project rules | Medium | Go-live risk for the hosting work. **Owner's manual step.** | Record |
| 15 | **Not run at all:** Safari/WebKit, and the 6 outstanding evidence items for hosted targets. Hosting settings (`SUPABASE_SERVICE_ROLE_KEY`, `APP_PUBLIC_URL`, mail) are needed but not documented as new dependencies. | build-and-test summary; U3 infra R-04 | Medium | Belongs to the separate hosting work. | Record |

### P3 — backlog

| # | Issue | Source | Severity | Impact |
|---|---|---|---|---|
| 16 | Checklist helper limit is enforced only by the two claim functions, not the table; a claim with neither parent nor name is allowed (may be needed for anonymised parents). | U11 7.11 | Low | App roles cannot write the table directly, so no current exposure. |
| 17 | Typed-name claim and claim-note edit exist in the database but no screen calls them. | U11 R-01 | Low | Feature gap; **owner decides** whether it is needed. |
| 18 | Small information leaks: family-id existence probe (U1 R-04); `REQUEST_DUPLICATE` reveals another family's open swap (U7 R-25); removed parent's account id left on recurring rows (U9 R-06); a parent removed alone keeps their name on the archived row (U14 design memory, **owner to confirm**). | various | Low | Minor privacy. |
| 19 | Screen texts and accessibility: identical "Visszavonom" buttons without row names (U10 R-12); "Érvénytelen időszak." too vague and worded differently in two lists (U10 R-15, R-16); `EVENT_CLOSED` text wrong for editors (U10 R-06); Undo shown to a marker who left the group (U9 R-02). | U10, U9 reviews | Low | Usability and screen-reader users. |
| 20 | Database robustness: two first calendar saves at once give a raw error instead of a version conflict (U8 R-02); section row locked before the caller is checked (U8 R-03); replaced functions do not restate their grants (U8 R-04); direct call can name a parent not visible to the caller (U10 R-13). | U8, U10 reviews | Low | Edge cases; no data damage. |
| 21 | Tests that do not measure what they claim: no data-call count per swap page (U7 R-21, NFR9.4); no teacher read test for animal slots (U8 R-06); browser flow never saves notices, roles or the tale (U10 R-11); timed family page depends on the weekday (U9 R-11). | reviews | Low | Weaker safety net. |
| 22 | Records out of date: 32 IDs uncovered by the traceability check (mostly recording gaps in U11 and U13); 390 quality sub-requirements with no row; unit test instructions that skip files or point to missing ones (U7 R-22, U10 R-07, U14 R-06). | cross-unit traceability; reviews | Low | Misleads whoever reruns or audits the work. |
| 23 | 7 moderate dependency findings, development tools only (`minimatch` via typescript-eslint); `npm audit fix` is available. | `npm audit` | Low | Not shipped to users. |
| 24 | Admin templates list varies 350–849 ms; cause not investigated (limit 2000 ms). | build-and-test summary | Low | Watch item. |
| 25 | Pending owner decisions in U12: keep "Átadás másik családnak" and the "Csak figyelmet igénylők" filter (not in the approved screens); confirm a task with a future "not before" date cannot be claimed and that coordinators cannot create family-owned tasks. | U12 code-summary; functional-design memory | Low | Product decisions, no code risk. |

## Plan: how to run this through AI-DLC

Four pieces of work, each a separate AI-DLC intent with its own branch and pull request, in this order. Each starts with `/aidlc` plus the description below; this document is the input. Use `/aidlc compose "<description>"` first if you want AI-DLC to propose the stage list, and approve or edit it at the gate.

### Intent 1 — Date-independent tests (P1, finish before mid-December 2026)

- **Covers:** #1.
- **Scope:** `bugfix` (Minimal depth; reverse engineering, requirements, code generation, build and test).
- **Work:** find every test that depends on today's date or the seed's fixed school year; make each set up its own dates relative to "now" (the project rule from 2026-11-28 already says this); add a check that runs the database suite with the clock moved past 2027-06-30.
- **Done when:** `npm run verify:local` passes today and with the clock moved past 2027-06-30.
- **Why first:** it has a hard deadline and would block every later pull request.

### Intent 2 — Quick fixes (P1)

- **Covers:** #2, #3, #10 (text only) and #23.
- **Scope:** `bugfix`.
- **Work:** lock before reading in `weekend_pick_assign` (new forward-only migration, mirroring the parent fix in `20261075`) with its two-at-once test; fix the "all done" text and test it; add "everyone signed in can see this" to the sign-up note hint; `npm audit fix`.
- **Done when:** the fixed list of database tests passes for the changed function, and the full check passes.

### Intent 3 — Data safety hardening (P2, before the hosting work)

- **Covers:** #4 to #13, plus #16 and #18.
- **Scope:** `classic`, Standard depth (the same scope as the Ovis tábla work, because it changes many database rules and needs owner decisions). Skip the user-stories and mockup stages if AI-DLC offers to.
- **Suggested units:**
  1. *Removal races and lock order* (#4, #13): lock the named person or family in each command, follow the fixed lock order, add the missing two-at-once tests.
  2. *Removal, restore and load safety* (#5 to #8, #18): keep a "never load again" marker after deletion; decide and build the restore path for sign-in addresses; honest result messages with a reused idempotency key; consistent anonymise/delete labelling.
  3. *Access and privacy rules* (#9, #10 rule part, #16): one group-admin rule in both places; decide note visibility.
  4. *Missing tests* (#11, #12): two-at-once and clock-change tests for U7, U8, U10 and U11.
- **Owner decisions needed at requirements analysis:** #6 restore behaviour, #9 group-admin rule, #10 who may read notes, #18 removed-alone parent's name.
- **Done when:** every changed rule has the fixed test list; the full check and the shuffled run pass.

### Intent 4 — Polish and records (P3)

- **Covers:** #17, #19 to #22, #24, #25.
- **Scope:** `refactor` for the code items; the owner decisions (#17, #25) can be settled at its requirements step.
- **Done when:** the traceability check passes with 0 uncovered IDs and the unit test instructions match the files.

### Outside these intents

- **#14 and #15** belong to the planned hosting work. Before it starts: the owner fixes and re-runs the anonymiser, checks the output, then does the trial load on their own computer. Intent 3's unit 2 (#5) must be merged before any real data is loaded.

## Model choice (from your personal rules)

- Intent 1, 2 and 4: Sonnet, medium effort, throughout.
- Intent 3: Opus, medium effort, for the design stages of units 1 and 2 (locking and removal are hard to catch by tests); Sonnet, medium effort, for Code Generation and Build and Test.
