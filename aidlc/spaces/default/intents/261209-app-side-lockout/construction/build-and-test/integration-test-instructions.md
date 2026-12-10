# Integration Test Instructions: app-side sign-in lockout

Strategy is Minimal; the one boundary that matters here is the app talking to the real database and the real sign-in service, plus the server actions.

## Boundaries covered

| Boundary | Check | Command |
|---|---|---|
| App to database functions (reserve, release, clear) as the real roles | `tests/database/identity-lockout.test.ts`, `identity-catalogue.test.ts` | `node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern="in worker_3" tests/database/identity-lockout.test.ts tests/database/identity-catalogue.test.ts` |
| App modules to the real sign-in service and database (sign-in, reset, current-password check) | `tests/database/identity-server.test.ts` | `node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern="in worker_3" tests/database/identity-server.test.ts` |
| Clean-up of attempt rows | `tests/database/identity-housekeeping.test.ts` | same pattern, that file |
| Server actions and screens | `tests/integration/identity-actions.test.ts`, `tests/integration/directory.test.tsx` | `npx vitest run tests/integration/identity-actions.test.ts tests/integration/directory.test.tsx` |
| Browser sign-in flow | `tests/browser/identity.spec.ts`, independent `complete-identity.spec.ts` | part of `npm run verify:local` |

## Setup and data

- Local stack running; run `npm run db:worker -- worker_3 --reset` first. Invented `example.test` addresses only; each address is in `scripts/verification/privacy-allowlist.json`.
- Tests move attempt times themselves; none depends on today's date.

## Expected result

All pass; no database test touches the main (public) data when run with the worker pattern.
