# Requirements Analysis Questions

Intent: a freshly seeded independent QA stack fails 4 Chromium cases. Depth: Minimal. The focused code scan (2026-12-09) and my own read of the seed show: `qa:prepare` runs `scripts/db/seed.ts` without `--large`, so it loads the small set (6 families, a draft rota plan). The large set has 30 families and a published rota plan with picks (`scripts/db/seed/data.test.ts`, BR61.1). Account ids and addresses depend only on the schema and the tag, not on the set size.

## Question 1 — How should a clean QA stack get the data the 4 Chromium cases need?

COMP-NFR (3 cases) needs at least 20 active families; the small set has 6 (a fresh stack showed 19 after fixtures from earlier specs). COMP-ROUTE administrator pages needs a published rota week in the future for parent-1's family; the small set's plan is a draft.

A. Seed large: `qa:prepare` seeds the 30-family set with a published plan, and the QA actor list is built from the same set. Then show that no other independent case expects the draft plan.
B. Tests create data: each failing case creates the families and the published rota week it needs.
C. Both A and B.
X. Other (please specify)

[Answer]: A. Seed large (qa:prepare seeds the 30-family set; the actor list follows it; show that no other independent case expects the draft plan).

## Question 2 — What counts as done?

A. Clean-stack retest: `verify:local` green, then a fresh `qa:prepare` followed by one full `qa:browser` run passes in all three browsers, with no second run and no data left by earlier runs.
B. Only the 4 cases pass on a fresh stack; you run the full suite later.
X. Other (please specify)

[Answer]: A. Clean-stack retest (verify:local green, then a fresh qa:prepare and one full qa:browser run in all three browsers).
