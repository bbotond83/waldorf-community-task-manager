# Security Test Instructions: app-side sign-in lockout

Included although the strategy is Minimal, because the change is a security patch with explicit security requirements (NFR1, NFR2).

## What is tested

| Concern | Test |
|---|---|
| No more than 5 password checks per address in 15 minutes, even for simultaneous requests (NFR1.1) | `identity-lockout.test.ts` (10 simultaneous reserves with 4 counted: 1 `reserved`, 9 `locked`); `sign-in.test.ts` (10 simultaneous guesses, 1 reaches the service) |
| Locked requests store nothing; a lock cannot extend itself (NFR1.2) | `identity-lockout.test.ts` |
| The functions are reachable only by the server-only service role; signed-in accounts, anonymous callers and the table are refused (NFR1.3) | `identity-lockout.test.ts`, `identity-catalogue.test.ts` |
| Fail closed: an unreachable or odd reserve answer refuses the sign-in without calling the service (NFR1.5) | `sign-in.test.ts`, `account-changes.test.ts`, held-lock tests in `identity-lockout.test.ts` |
| Hook removed, old functions dropped, schema access revoked (NFR1.6, NFR1.7) | `identity-lockout.test.ts`, `identity-config.test.ts` |
| Same answers for known and unknown addresses (NFR1.8) | `sign-in.test.ts`, `identity-server.test.ts` |
| Only keyed hashes stored and logged; no address or secret in event lines (NFR2.1, NFR2.3) | `events.test.ts`, `sign-in.test.ts` |
| Dependency and secret scans, privacy scan | `npm run verify:local` (scan steps) |

## Run

```bash
export TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"
node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern="in worker_3" tests/database/identity-lockout.test.ts tests/database/identity-catalogue.test.ts
node --experimental-strip-types --test src/identity/sign-in.test.ts src/identity/events.test.ts src/identity/lockout.test.ts
npm run verify:local
```

## Not covered (accepted residual risks, NFR1.9)

Direct calls to the sign-in service with the server-only key bypass the app lockout and are limited only by Supabase's 30-per-5-minutes limit; anyone who knows an address can lock it for 15 minutes; an 8-second timeout on the sign-in service releases the reservation. To be revisited in the hosting work.
