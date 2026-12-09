# Requirements: Fresh QA stack seed

Depth: Minimal. Scope: bugfix. Sources: [desc] Initial description (four Chromium cases fail on a freshly seeded independent QA stack); [Q1] and [Q2] in `requirements-analysis-questions.md`; the focused code knowledge base for `scripts/qa`, `tests/independent` and `verification/independent`; `scripts/db/seed/data.ts` and `data.test.ts`.

## Intent analysis

On a fresh `qa:prepare` stack the first Chromium run fails four cases: COMP-NFR list response and narrow layout for parent-1, teacher-1 and super-admin (they need at least 20 active families; an earlier run observed 19 on a fresh stack, not re-measured here), and COMP-ROUTE administrator pages 1–11 (`tests/independent/browser/complete-routes.spec.ts` line 49 finds no published future rota week for parent-1's family; the 32 cases after it do not run). They pass once earlier runs have added data, so the December 9 retest on a long-lived stack did not see it.

Cause (confirmed in the seed code): `scripts/qa/cli.ts` runs `scripts/db/seed.ts` without `--large`, so the QA schema gets the small set (6 families, a draft rota plan). The large set (30 families, a published plan with picks) meets both needs. Account ids and addresses depend on schema and tag only, so the five QA actors keep working with either set.

## Functional requirements

**FR1 — A clean QA stack carries the data the independent suite needs.**
- FR1.1 `qa:prepare` seeds the large set (30 families, published rota plan) into the QA schema [Q1].
- FR1.2 The QA actor list written by `qa:prepare` is built from the same set size, so the seed and the list cannot drift apart [Q1]. A unit test of the QA tooling fails if the size passed to `seed.ts` and the size used for the actor list differ.
- FR1.3 After a fresh `qa:prepare`, the QA schema holds at least 20 active families, and parent-1's family has an active assignment on a published rota week that starts in the future (the exact condition of `complete-routes.spec.ts` line 49: `assignments.status='active'`, `origin_kind='rota_week'`, plan `published`, `starts_at > now()`). A check on a fresh stack proves both [Q1].
- FR1.4 The large plan has a fixed start date (`startsOn: 2026-09-01`, changeover 2027-07-01 in `scripts/db/seed/data.ts`), so the future published week exists only inside that school year. The check of FR1.3 fails with a message that names this date window when no such week exists, so the failure after the school year is clear rather than mysterious. Moving the plan dates is out of scope (see Out of scope).

**FR2 — No independent case depends on the draft plan.**
- FR2.1 Every independent case that reads the rota plan or the family count is checked against the large set; any case that expects a draft plan or exactly 6 families is changed in the same pull request, and the change is listed in the summary [Q1].

**FR3 — Proof on a clean stack.**
- FR3.1 `verify:local` passes with the local settings loaded [Q2].
- FR3.2 A fresh `qa:prepare` (archived runtime, removed QA volume) followed by one full `npm run qa:browser` run passes in Chromium, Firefox and mobile Chrome, with no second run. "Clean" means the previous runtime is archived and the QA database volume removed beforehand, so the stack holds only the seed's data at the start. The result per browser is reported as it is [Q2].

## Non-functional requirements

- **NFR1 — Seed time.** The large seed finishes within the repository's own large-seed target of 120 s (`SEED_TARGETS_MS.seedLarge`); the measured time is reported next to the small seed's (target 60 s). No timeout of the independent suite changes.
- **NFR2 — Quality gates.** Strict type checking, ESLint, Prettier, the 80/80/80 coverage floor, the privacy scan and the dependency pins stay green.
- **NFR3 — Privacy.** Only invented data; no real person's name or contact details appear in the code, tests or workflow record.
- **NFR4 — No product change.** No application code, migration or database function changes; QA setup and test code only.
- **NFR5 — Test isolation.** Changed tests do not depend on today's date or on data left by earlier runs; new test files are listed by hand in their `test:*` scripts and the files exist.

## Constraints

- English technical identifiers; the frozen QA app stays at `verification/independent/config.json` `sourceSha` (`ce966c7`). Its copy of `scripts/db/seed.ts` already supports `--large` (confirmed by the reviewer), and `scripts/qa` runs from the working tree, so no SHA move is needed.
- The whole piece of work lands as one short-lived branch and one squash-merged pull request through the required `Validate` check.
- Leftover app servers are stopped before a full `verify:local`; `TMPDIR` is set for the full check.

## Assumptions

- The large plan (6 picks across 30 families) gives parent-1's family an active assignment on a future published week. Not yet checked; FR1.3 proves it, and if parent-1's family has none the build stops to ask (basis: `data.test.ts` BR61.1; the plan starts 2026-09-01, so today, 2026-12-09, is inside it).
- Both the small and the large set keep the same five actor tags (parent-1, parent-2, group-admin-1, teacher-1, super-admin) (basis: `seedAccount` derives ids from the tag only; not yet run).

## Out of scope

- Any product, migration or delivery change.
- Making each of the 4 cases create its own data (option B of Q1 was not chosen).
- Changing the seed plan's dates so it stays current after July 2027; FR1.4 only makes the failure clear.
- Deployment, hosting and the later real-data load.

## Open questions

- None that block the build; FR1.3 and FR2.1 confirm the two assumptions with evidence.
