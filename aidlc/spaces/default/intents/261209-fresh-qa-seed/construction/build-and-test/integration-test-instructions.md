# Integration Test Instructions: Fresh QA stack seed

**Collaborator:** aidlc-quality-agent

The integration proof is the independent browser suite against a clean QA stack, because it is the only run that uses the real seed, the real database and the real application together.

## How to run

Prepare a clean stack (see `build-instructions.md`), then `npm run qa:browser`. Projects: `qa-chromium`, `qa-firefox`, `qa-mobile-chrome` (156 cases each).

## Expected

468 of 468 pass in one run, with no data left by earlier runs. The four cases that failed before the fix are COMP-NFR (3, need at least 20 active families) and COMP-ROUTE administrator pages (needs a future published rota week for parent-1's family).

## Test data

The `qa:prepare` seed (large set, 30 families, published rota plan with picks) and the cases' own fixtures. Fictitious data only.

## Coverage target

None additional: this suite is not part of the 80/80/80 figure. The unit tests `scripts/qa/seed-plan.test.ts` and `scripts/qa/seed-check.test.ts` run in `npm run qa:test` and in `verify:local`.
