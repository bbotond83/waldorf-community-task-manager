# Performance Test Instructions: app-side sign-in lockout

There is no timing target (NFR4.3) and no load test beyond the concurrency test (NFR4.5). The performance requirements are about call counts and lock behaviour, and they are checked by ordinary tests.

## Sources

`nfr-requirements/performance-requirements.md` and `scalability-requirements.md`; Code Generation `unit-test-instructions.md`.

## Targets and checks

| Target | Check |
|---|---|
| NFR4.1 database calls per sign-in outcome | exact call lists asserted in `src/identity/sign-in.test.ts` |
| NFR4.2 calls per current-password outcome | `src/identity/account-changes.test.ts` |
| NFR4.3 lock held only inside one short transaction; wait at most 5 s | `identity-lockout.test.ts` held-lock tests (reserve, release, clear fail with `55P03` within the limit); code review of the migration |
| NFR4.4 different addresses never wait for each other | `identity-lockout.test.ts` ("does not make a different address wait") |
| NFR4.5 10 simultaneous attempts on one address | `identity-lockout.test.ts`, `sign-in.test.ts` |
| NFR4.6 bounded table growth | `identity-lockout.test.ts` (20-row cap, 25 cycles, no rows while locked) |

```bash
export TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"
node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern="in worker_3" tests/database/identity-lockout.test.ts
node --experimental-strip-types --test src/identity/sign-in.test.ts src/identity/account-changes.test.ts
```
