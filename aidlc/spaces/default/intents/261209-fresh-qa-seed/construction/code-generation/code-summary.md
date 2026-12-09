# Code Summary: Fresh QA stack seed

## What changed

A freshly prepared QA stack now passes the whole independent suite in one run. Cause: `qa:prepare` loaded the small seed (6 families, a draft rota plan), but four Chromium cases (COMP-NFR ×3, COMP-ROUTE administrator pages) need at least 20 active families and a published future rota week. QA setup and test code only; no product code, migration or database function changed.

- `scripts/qa/seed-plan.ts` (new): `QA_SEED_SIZE = "large"`, `seedArguments(schema)` (adds `--large`) and `actorsFor(fixture, schema)`. The seed command, the actor list and the evidence record's fixture size all read this one value (FR1.1, FR1.2).
- `scripts/qa/seed-check.ts` (new): after seeding, `prepare` checks for at least 20 active families and an active assignment for parent-1's family on a published rota week in the future. Failure messages name the count or the plan's date window (`2026-09-01` to the `2027-07-01` changeover) (FR1.3, FR1.4).
- `scripts/qa/cli.ts`: uses both; logs the seed time; `evidence` records the real seed size instead of a hard-coded `"small"`.
- `tests/coverage/production-inventory.test.ts`: file count 435 to 437 for the two new files.

## Tests

- `scripts/qa/seed-plan.test.ts` (3): large size and `--large` flag, small set has no flag, actor list is built for the same size the seed loads.
- `scripts/qa/seed-check.test.ts` (3): passes with 30 families and a future week; fails on 6 families and names the count; fails with no future week and names the date window.

## Spec audit (FR2.1)

Searched `tests/independent` for draft-plan and small-family-count assumptions (draft, `rota_plans`, family counts, "small"). Cases that touch plans (`FULL-B04`, `COMP-ROTA-DISCARD`, `pilots-duty`) create their own plan or school year. No spec changed; the clean-stack run below confirms none depended on the draft plan.

Search used: `grep -rn -i "draft\|rota_plans\|small"` over `tests/independent`. Hits: `full-operations.spec.ts` (FULL-B04 reads its own new draft plan), `complete-workflows.spec.ts` (COMP-ROTA-DISCARD makes and discards its own draft), `pilots-duty.spec.ts` (inserts its own published plan), `complete-routes.spec.ts` (the published-week lookup this fix satisfies). None reads the seed's plan state as a draft.

## Reviewer follow-ups (advisory, READY, 4 minor)

- The drift test checks `seedArguments` and `actorsFor` against each other but not their wiring in `cli.ts`; that wiring is proven by the clean-stack run.
- The seed-check unit test uses a fake client, so its SQL joins are proven only by the live clean-stack run (30 families, future week found).
- `COMP-NFR` also needs a school year of at least 280 days (`complete-visible.spec.ts` line 62); the seed check does not test it. The clean-stack run passed it, so the large seed has one. Not added, to keep the change small.
- The audit record now names its search and hits (above).

## Proof

- Unit tests: 6 new pass; ESLint and `tsc` clean.
- `verify:local`: `LOCAL_VERIFICATION_PASS` (sha `9396435`, working tree). Two earlier attempts failed for reasons that were mine, not the code: the file-count test (fixed above) and `APP_PUBLIC_URL` set to port 3100 instead of 3000.
- Clean stack: stopped, runtime archived (`.qa/archive/runtime-ce966c7-run2`), volume `supabase_db_waldorf-independent-qa` removed, `npm run qa:prepare`. Seed took about 1 s (target 120 s, NFR1). Seed check: 30 active families, a future published week.
- One full `npm run qa:browser` on that stack: **468 passed, 0 failed** (14.5 min): qa-chromium 156, qa-firefox 156, qa-mobile-chrome 156. Log: `.qa/full-retest-fresh.log`.

## Limits

- The seed plan's dates are fixed (2026-09-01 start), so after July 2027 the seed check fails with a message naming that window; moving the dates is out of scope (FR1.4).
- CI runs `verify:local`, not the independent suite, so the clean-stack proof is a local run on the owner's computer.
