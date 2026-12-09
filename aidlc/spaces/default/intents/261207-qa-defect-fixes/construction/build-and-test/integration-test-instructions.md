# Integration test instructions — QA defect fixes

## Boundaries covered

The test strategy for this work is Minimal, so no separate integration test suite was written. The boundaries the fixes cross are already covered by the tests below, which run inside `npm run verify:local`:

| Boundary | Tests | Command |
|---|---|---|
| Database functions as the real roles (sign-up state, duty notices and e-mail queue, restore window) | `tests/database/qa36-signup-state.test.ts`, `qa36-duty-notices.test.ts`, `qa36-restore-window.test.ts` | `npm run test:database:directory`, `npm run test:database:notifications` (worker copies only) |
| Database results to the application (adapters) | `tests/database/data-adapters.test.ts`, `src/data/*-port.test.ts`, `src/data/results.test.ts` | as above, and `node --experimental-strip-types --test <file>` |
| Whole flow in the browser, including a real e-mail through the delivery run to the local mail catcher | `tests/browser/qa36-screen-fixes.spec.ts`, `tests/browser/qa36-database-fixes.spec.ts` | `npx playwright test --config playwright.config.ts <spec> --project=chromium` |

The independent QA harness (`tests/independent/`, `playwright.independent.config.ts`) runs against its own dedicated environment; see `verification/independent/RUNBOOK.md`. Its retest of the fixed build is tracked in `build-and-test-summary.md` (target T9).

## Sources

- `../code-generation/code-generation-plan.md` (Testing Contract and steps)
- `../code-generation/unit-test-instructions.md`
- `../code-generation/code-summary.md`
