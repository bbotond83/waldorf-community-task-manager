# NFR Requirements Questions: app-side sign-in lockout

Context: the approved requirements already fix the main quality targets (5 wrong passwords in 15 minutes, at most 2 database calls per sign-in, the fixed database test list, 80/80/80 coverage, privacy by keyed hash). The code scan shows how today's sign-in behaves when something fails: if the lockout check cannot reach the database, the person sees "try again later" and is not signed in; lockouts already write one `lockout` event line to the server output. These questions settle the few failure cases the requirements leave open.

## Q1. [Security] The database cannot be reached for the lockout step

Before every sign-in the app must reserve an attempt in the database. If that database call fails or times out (8 seconds), the app cannot know whether the address is locked.

A. Refuse the sign-in with the existing "try again later" answer, as today (safe: no guess slips past the lockout during a database problem)
B. Let the sign-in through without the lockout (parents are never blocked by a database hiccup, but the lockout is off while it lasts)
X. Other (please specify)

[Answer]: A

## Q2. [Reliability] The clean-up after a successful sign-in fails

After a successful sign-in the app clears the address's attempts. If that one call fails, the reservation just made stays counted as a failure for 15 minutes, although the person signed in correctly.

A. Accept it: the person is signed in anyway, and one extra counted try can only matter if they also mistype 4 more times within 15 minutes; the failure is written to the server output
B. Retry the clear call once before giving up (one more database call, only on this rare path)
X. Other (please specify)

[Answer]: A

## Q3. [Operations] What the server output shows

Today the server writes one line per security event (`sign_in_failure`, `lockout`, `sign_in_success`), with a keyed hash instead of the address. The new step adds two cases that write nothing today: a reservation released because the sign-in service was down, and a failed release or clear.

A. Keep today's event lines unchanged and add one new event, `lockout_step_failed`, for a failed reserve, release or clear call, so a database problem is visible in the output
B. Keep today's event lines exactly as they are and add nothing
X. Other (please specify)

[Answer]: A

## Assumptions

- [assumption] Load: a school community of a few hundred families signs in rarely; the design target is 10 simultaneous attempts on one address (the concurrency test) and normal sign-ins of different addresses never wait for each other, because the lock is per address.
- [assumption] No new technology: the step is a PL/pgSQL function in the existing Postgres, called through the existing admin client; no new library, service or setting.
- [assumption] No separate timing target beyond the call count: the 10-at-once test must finish within its normal test time, and a sign-in makes no more database calls than today.
- [assumption] The lock decision reads only attempts from the last 15 minutes (the existing rule), so the clean-up schedule changes table size only, never who is locked.

## Assumption Confirmation

A. Accept assumptions
B. Convert to follow-up questions

[Answer]: B

## Q4. [Architect] Follow-up to the assumptions: expected load

The lock is per address, so different parents never wait for each other; only tries for the same address queue up. The community has a few hundred families, and sign-ins are rare (most people stay signed in for 30 days).

A. Design for 10 simultaneous attempts on one address (the concurrency test) and up to 50 sign-ins a minute across the community; no load test beyond the concurrency test
B. Add a separate load test with many addresses at once (for example 100 sign-ins in a minute) before the hosting work
X. Other (please specify)

[Answer]: A

## Q5. [Architect] Follow-up to the assumptions: technology

A. No new technology: one new PL/pgSQL function in the existing Postgres, called through the existing admin client; no new library, service or setting
B. Something else (please describe under X)
X. Other (please specify)

[Answer]: A

## Q6. [Performance] Follow-up to the assumptions: speed target

A. No timing target beyond the call count: a sign-in makes no more database calls than today, and the 10-at-once test finishes within the normal test time
B. Add a timing target: the lockout step answers within 200 ms on the local stack, checked by a test
X. Other (please specify)

[Answer]: A

## Q7. [Security] Follow-up to the assumptions: which attempts count

A. Only attempts from the last 15 minutes count toward a lock (today's rule); the clean-up schedule changes only how many old rows are kept, never who is locked
B. Something else (please describe under X)
X. Other (please specify)

[Answer]: A

## Consolidated Summary Confirmation

- Q1: If the database cannot be reached for the lockout step, the sign-in is refused with the existing "try again later" answer, as today.
- Q2: If clearing the attempts after a successful sign-in fails, the person stays signed in and the reservation stays counted for 15 minutes; the failure is written to the server output.
- Q3: Today's event lines stay unchanged; one new event, `lockout_step_failed`, is written when a reserve, release or clear call fails.
- Q4: Design for 10 simultaneous tries on one address and up to 50 sign-ins a minute overall; no load test beyond the concurrency test.
- Q5: No new technology: one new PL/pgSQL function in the existing Postgres, called through the existing admin client.
- Q6: No timing target beyond the call count: no more database calls per sign-in than today.
- Q7: Only attempts from the last 15 minutes count toward a lock; clean-up only changes how many old rows are kept.

Does this all look correct before I generate the artifact?

- Looks correct
- Request changes

[Answer]: Looks correct
