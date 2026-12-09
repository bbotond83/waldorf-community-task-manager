# Code Quality Assessment

All findings come from reading and text search at commit fee83a1. No test, build or program was run, so test results and coverage figures are unknown. Row counts of the QA database were NOT measured. Test file names without a folder are in `tests/database/`.

## Test Setup

- `node --test` for domain, script and database tests; Vitest (jsdom) for delivery tests; Playwright (Chromium, Firefox, mobile Chrome) with axe.
- Coverage: Istanbul, thresholds 80/80/80 (lines, branches, functions) over app/, src/, scripts/, proxy.ts, next.config.ts (vitest.config.ts); `test:coverage:domain` enforces 80 through node's flags. SQL is not measured.
- Database tests use the real local stack and real roles (189 files). Team rule: each database rule has six cases (allowed, refused, out of reach, outdated screen, repeated click, two at once).
- Timeouts: independent config `timeout: 30_000` per test, `retries: 0`; main config default 30 s, `retries: 2` on CI. The QA retest suite runs against a long-lived stack and schema `worker_1`; the main suite uses its own seeded schema and server per browser project.
- `test:database:moved-clock` exists but is not a step of `verify:local`.

## Gates, CI and Documentation

- Format (Prettier), lint (ESLint, zero warnings), Stylelint on app/globals.css, strict typecheck, manifest checks, privacy, secret, SAST and no-deploy scans, `npm audit --audit-level=high` are steps of `verify:local`.
- CI (ci.yml) runs the steps in parts behind the `Validate` job with actions pinned to commit SHAs; a push to main records build evidence; there is no deployment job. independent-qa.yml prepares the QA environment on request.
- README.md, SECURITY.md, DESIGN.md and a Hungarian user guide exist; migrations carry long header comments with rule IDs.

## Retest Findings

From intent `261209-qa-retest-findings`, based on the independent QA retest of 2026-12-09 (`aidlc/spaces/default/intents/261207-qa-defect-fixes/qa-setup/independent-retest-2026-12-09.md`).

### IQA-02-08 Sign-up and rejection mail not delivered in one timed-run pass
- Symptom: tests/independent/browser/pilots-duty.spec.ts (IQA-02-08, about lines 395-470) calls `timed.main(["--mode","deliver","--schema","worker_1"], ...)` once, then expects both new `email_deliveries` rows `sent` and two messages in the catcher. In the full suite both rows stayed `queued`. The report counted 6,658, 6,612 and 6,566 older processable emails ahead of the two new rows (one count per browser project); a targeted run that moved only the two new rows forward sent both. Row counts were not measured here.
- Root cause (from code): `notice_email_claim` takes rows `order by next_attempt_at, id` (M050:760); a deliver pass takes at most `PASS_LIMIT` 50 rows (scripts/timed-run.ts:34, loop about 188-226) in batches of 10 within 2 minutes. New rows get `next_attempt_at = now()` (M050:136), so every older due row is served first. Nothing in the QA setup removes or retires old rows (no reset in scripts/qa/), and the mail catcher is searched by recipient address, not by a per-run marker. The test assumes an empty queue.
- Not a product defect: the claim order is deliberate (oldest first, skip locked); the job and the application behave as designed.
- Aggravating: full-data.spec.ts inserts a delivery with `next_attempt_at = now() - interval '1 day'`; complete-integrations.spec.ts and full-data.spec.ts also run the job. The test shares the 30-second limit with sign-in, UI steps and SMTP sends, so draining thousands of rows inside it cannot fit.
- Fix options for the next stage (not decided): (a) test side: retire or push back older due rows in the QA schema before the pass, or give the test its own parent and drain until its rows are `sent`, with a per-test timeout; (b) QA environment: reset or purge the `worker_1` queue at `qa:prepare` or `qa:start`; (c) product side: an option to claim only given rows (changes a service function; needs a new migration, grants and the catalogue and use-case test updates).

### COMP-A11Y Axe scan of the unfiltered teacher schedule exceeds 30 seconds
- Symptom: `COMP-A11Y serious and critical rules on /teacher/schedule for teacher-1` (tests/independent/browser/complete-visible.spec.ts, about lines 124-146) loads the page, then runs `new AxeBuilder({page}).analyze()`; it exceeded the 30 s test timeout in all three browsers. The same page filtered to one group and one week (`COMP-A11Y-FILTER`) passes. The COMP-NFR list test visits the unfiltered page four times and passed (warm median under 2 s), so the server answers fast and the cost is axe on a very large DOM.
- Root cause (from code): `schedule_get` has no limit or paging (M073 body about 164-240); the facade and page return the whole list; the default filters are the whole community with no date limit (app/teacher/_lib/filters.ts, comment W6); the 31-day cap applies only when both dates are given. `ScheduleCollection.tsx` renders every entry as a table row (8 cells, a link, a status badge) and as a card (heading link, 5 fields, a badge): about 2 links, 2 badges and 13 cells per task, both copies in the DOM. `worker_1` grows on every QA run (fixtures insert tasks and never remove them). Axe cost scales with node count.
- Not measured: the number of tasks in `worker_1`; that accumulated fixtures drive the size is an inference from the code and from the queue size in IQA-02-08.
- `getScheduleEntry` (detail page) also reads the whole schedule and picks one entry.
- Timeout setting: playwright.independent.config.ts `timeout: 30_000`; no `expect.timeout`, `actionTimeout`, `test.setTimeout` or `test.slow()`.
- Fix options (not decided): (a) test side: a per-test timeout for the scan, or scan a bounded window; this leaves the unbounded page; (b) product side: limit or page the unfiltered list (changes behaviour the teacher specs read), or render one layout; (c) QA data: keep `worker_1` small. If `schedule_get` changes, a new forward-only migration after M085 is needed.

### Constraints for the retest fixes
- Teacher test ids and classes to keep: `teacher-schedule-page`, `-collection`, `-table`, `-card-list`, `-row-<id>`, `-open-<id>`, `-card-<id>`, `-card-open-<id>`, the filter ids (`-from-input`, `-to-input`, `-group-select`, `-filter-submit-button`, `-filter-form`, `-clear-link`), `-empty`, `-validation`, `-denied`, `-detail-fields`, `-detail-back-link`; classes `.teacher-collection`, `.teacher-table-wrapper`, `.teacher-table`, `.teacher-card-list`, `.teacher-card`, `.teacher-row-link`, `.teacher-card-link`, `.status-badge`.
- Both the table and the card list must stay in the DOM (hidden by CSS) unless teacher-style.spec.ts (about lines 124-143, `toBeHidden`) changes in the same pull request. Seed entries `task:1:1` and `task:1:3` and the texts "Közös pakolás" and "Sütés" are read on the unfiltered page; a limit must keep them visible.
- A new test needing a phone number or e-mail adds it to scripts/verification/privacy-allowlist.json; new database test files are added by hand to the `test:database:*` scripts and the shuffled run; a changed or new database function extends tests/database/identity-catalogue.test.ts and src/data/notification-use-cases.test.ts (project rules). Applied migrations are never edited.
- Coverage stays at 80/80/80; scripts/timed-run.ts is counted.

## Fresh QA Seed Findings

From intent `261209-fresh-qa-seed` (bugfix). Read only; 19 active families is the brief's figure, not re-measured. Scan was focused on scripts/qa, tests/independent, verification/independent, package.json and playwright.independent.config.ts; seed code under scripts/db/ was skimmed only.

- Cause: `prepare` (scripts/qa/cli.ts, about lines 468-471) runs `scripts/db/seed.ts --schema worker_1` without `--large`; seed.ts picks size "large" only when that flag is present (about line 110). The `actors.json` accounts (parent-1, parent-2, group-admin-1, teacher-1, super-admin) are made with `fixture.seedAccount(schema, tag, "small")` (about lines 472-482), so "small" is hard-coded in two places. `qa:reset` only clears the mail queue and does not reseed.
- Seed shapes (scripts/db/seed/data.ts `SEED_SHAPES`, about lines 31-34): small is 6 families and 2 groups; large is 30 families and 3 groups. `buildSeedPlan` defaults the rota plan to `draft` for small and `published` (with 6 weekend picks) for large (about line 574).
- COMP-NFR (tests/independent/browser/complete-visible.spec.ts, about line 63): needs `count(*) from families where status='active'` of at least 20 (hard-coded) and a school year of at least 280 days (met). A small seed has 6; earlier specs add families through `familyFixture` (support/pilot-fixtures.ts), with workers=1 and fullyParallel=false, so the total depends on test order and run history. The split of about 13 fixture families is an inference.
- COMP-ROUTE (complete-routes.spec.ts, about lines 49-55): a helper joins tasks, assignments, rota_weeks and rota_plans and needs a task for parent-1's family with `origin_kind='rota_week'`, an active assignment, plan `status='published'` and `starts_at>now()`. A draft-only small seed returns no row. Published-plan fixtures in complete-workflows.spec.ts (about line 654) and pilots-duty.spec.ts (about line 553) use other families.
- Not verified: whether the large seed keeps the five actor tags; whether parent-1's family has a future published week at 2026-12-09 (school year ends 2027-06-30; scripts/db/moved-clock*.ts not read); whether specs such as full-operations expect a draft plan (seed.ts notes a `rotaPlanState` option for the rota timing spec).
- Fix options (not decided): (A) pass `--large` at the seed call and use "large" in the `seedAccount` calls in cli.ts; (B) keep small and let the specs create their own prerequisites; (C) lower the 20 threshold, which weakens an NFR check.
- Related: scripts/qa/ has colocated tests (environment, evidence, docker-shim, deliver-until, retire-queued-mail); none was seen asserting seed size, and cli.ts has no colocated test. verification/independent/RUNBOOK.md says only "invented data" for worker_1 and should be updated if the size changes. `sourceSha` in verification/independent/config.json is `ce966c7` while the head is f46ab04; the QA tooling may need to refresh it. CHARTER.md was not read.

## Tests That Pin or Constrain a Fix

| Tests | Effect |
|---|---|
| scripts/timed-run.test.ts:135-145 | 60 due emails give 5 claims of 10 and 50 records; no new batch after 2 minutes (IQA-02-08) |
| notices-delivery, notices-run, notices-failures, notices-mail-catcher (`.test.ts`, named in the `test:database:notifications` script, not read) | Claim behaviour and order if the claim changes |
| tests/browser/teacher-web.spec.ts | 2-second list load, filter and return, 40-day range is a validation state, denied states, no mutating controls, `@a11y` on the unfiltered page (card height at least 44 px, axe) (COMP-A11Y) |
| tests/browser/teacher-style.spec.ts | `.teacher-table-wrapper` look, header font and colour, 44 px links, status pill, cards at 600 px and table at 1280 px with the other hidden (COMP-A11Y) |
| tests/browser/community-roles.spec.ts (about 172-190) | Teacher sees 8 group options, finds two seeded titles unfiltered, filter `community` hides "Sütés" |
| tests/independent/browser/complete-visible.spec.ts | COMP-NFR list median under 2 s and no overflow at 390 px; COMP-A11Y-FILTER passes |
| tests/unit/teacher-filters.test.ts, teacher-schedule.test.ts; tests/integration/teacher-*.test.ts; tests/coverage/teacher-pages.test.tsx | Teacher filter, schedule helper and page behaviour (names only; not read) |
| tests/unit/design-tokens.test.ts, dependency-pins.test.ts, css-lint.test.ts | Colour token format, exact pins, stylesheet lint |

## State of Earlier Findings

Earlier runs recorded data-safety findings (removal races, lock order, restore, small leaks) and the QA-36 defects. This rescan did not re-verify them. The QA-36 fixes are in the tree at this commit (M085 for QA-36-01, 05, 07; src/application/approval-urgency.ts for the urgency label; PRs 38 and 39 per git history); only the M085 header and function list were read. Treat any older claim that is not repeated here as unverified.

## Technical Debt

- Many functions have several historical definitions; only the latest is live.
- Very large files: app/globals.css (5,078 lines), M067 (3,486), M047 (2,755), M053 (2,506), M049 (2,102).
- `qa:prepare` seeds a small dataset (6 families, draft rota plan) that the independent specs cannot pass on alone (Fresh QA Seed Findings).
- The QA stack's mail queue, tasks and notices are never reset, so tests assuming a clean queue or a small list fail as data grows (IQA-02-08, COMP-A11Y).
- `schedule_get` is unpaged and the schedule page renders each entry twice; the unfiltered default is deliberate (W6).
- One global 30 s Playwright timeout in the independent config.
- Hand-kept database test lists in the `test:database:*` scripts; `node --test` skips a mistyped path without failing.
- Eight development packages are `latest`, fixed only by the lockfile.
