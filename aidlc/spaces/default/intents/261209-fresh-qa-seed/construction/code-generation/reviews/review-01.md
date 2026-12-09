## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-09
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Minor | scripts/qa/seed-plan.test.ts > "the actor list is built for the same size the seed loads" | The drift test is only partly meaningful. It does catch `seedArguments` and `actorsFor` disagreeing with each other, because both default to `QA_SEED_SIZE`. It does not exercise `cli.ts`, which is where the two are wired, so a future hand-written size in `prepare` would pass. The first test (`QA_SEED_SIZE === "large"`) only restates the constant. | Optionally, have `prepare` take both values from one local variable, or add a check that `cli.ts` contains no literal `"small"`/`"large"` size. Not blocking. | New |
| R-02 | Minor | scripts/qa/seed-check.test.ts > fake `client` | The fake client branches on `sql.includes("count(*)")`, so no unit test checks the join and filter conditions of the future-week query. I compared that SQL by hand with `complete-routes.spec.ts` lines 49-53 and `pilot-fixtures.ts` `member()`, and it matches. Both use the parent-to-account join on email, active assignment, `rota_week` origin, published plan and `starts_at > now()`. The live clean-stack run is the only executable proof. | Accept, since the plan already says the live check is the real proof. Optionally assert in the test that the SQL string contains `published`, `rota_week` and `starts_at > now()`. | New |
| R-03 | Minor | scripts/qa/seed-check.ts > checkSeedData | `COMP-NFR` also asserts `full_year_count > 0` (a school year of at least 280 days, `complete-visible.spec.ts` line 63-64). The seed check covers the family count but not that second precondition. The 468-pass run shows the large set satisfies it today. | Optionally add the school-year check so a future seed change fails at `prepare` rather than in the browser run. | New |
| R-04 | Minor | aidlc/spaces/default/intents/261209-fresh-qa-seed/construction/code-generation/code-summary.md > Spec audit (FR2.1) | The audit says "No spec changed" and lists the search terms, but not the exact search command or hit list. The claim is plausible, because the 468-pass run on the large set shows no spec depended on the draft plan. | Optionally record the exact search so a reader can repeat it. | New |

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| Read of `.qa/full-retest-fresh.log` | `468 passed (14.5m)`, last case numbered 468, no failure lines | Matches code-summary.md. The split of 156 per project is plausible for 468. I did not re-run the suite. |
| `git status` outside `aidlc/` | Modified: `scripts/qa/cli.ts`, `tests/coverage/production-inventory.test.ts`, three `verification/reports/*` files. New: the four `scripts/qa/seed-*` files. | No file under `app/`, `src/`, `supabase/` or `db/` changed. `git diff --stat HEAD -- app src supabase db` is empty, so NFR4 holds. |
| `qa:test` glob in package.json | `scripts/qa/*.test.ts` | A glob, so the new tests are picked up with no hand-edited list (NFR5, Step 7). |
| Re-run of unit tests, `verify:local` | Not run by me | I took the reported results from the artifacts, apart from the log check above. |

### Requirement coverage

- **FR1.1:** `seedArguments` adds `--large`, and `cli.ts` uses it. Test: `seed-plan.test.ts` test 1.
- **FR1.2:** `actorsFor` and `evidence` both read `QA_SEED_SIZE`. Test: `seed-plan.test.ts` test 3. See the first Minor finding for its limit.
- **FR1.3:** `checkSeedData` runs right after seeding. It checks at least 20 active families, and its SQL matches the spec condition at line 49. Tests: `seed-check.test.ts` tests 1 and 2. Live proof: the log and the summary.
- **FR1.4:** `SEED_PLAN_WINDOW` is named in the error. Test: `seed-check.test.ts` test 3.
- **FR2.1:** Covered by the audit and the passing run.
- **FR3.1, FR3.2:** Reported in the summary, and the log confirms 468 passed.
- **NFR1:** Seed took about 1 s against the 120 s target (reported, not independently measured).
- **NFR2:** `production-inventory` count 435 to 437 matches the two new production files.
- **NFR3:** Only invented data; the test emails use `example.test`.
- **NFR4:** Confirmed above.
- **NFR5:** The tests use a fake client and no date dependence.

### Summary

The change is small and sound: one source of truth for the seed size, a post-seed check whose SQL matches the failing spec's conditions, no product code touched, and a clean-stack run that the log supports (468 passed). All findings are Minor test-strength or documentation points; none blocks approval.
