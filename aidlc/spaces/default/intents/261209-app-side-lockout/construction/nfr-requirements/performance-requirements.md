# Performance Requirements: app-side sign-in lockout

## Sources

`requirements.md` NFR4 and FR2; answers Q4 and Q6 in `nfr-requirements-questions.md`; current call order in `src/identity/sign-in.ts` and `src/identity/account-changes.ts`.

## Requirements

| ID | Requirement | Pass / fail check |
|---|---|---|
| NFR4.1 | Database calls per sign-in, by outcome: locked 1 (reserve); wrong password, unknown address or deactivated account 1 (reserve, which is also the failure record); success 2 (reserve, clear); sign-in service unavailable or rate-limited 2 (reserve, release). Today a locked address costs 1 and every other path 2, so no sign-in path makes more calls than today. | App tests assert the exact list of admin calls per outcome (as `sign-in.test.ts` does today). |
| NFR4.2 | Lockout calls of the current-password check (`verifyCurrentPassword`), by outcome: locked 1 (reserve); wrong password 1 (reserve); service unavailable 2 (reserve, release); success 2 (reserve, clear). The clear moves into `verifyCurrentPassword`, and `changePassword` no longer calls `sign_in_attempt_clear` after the password update. A password change therefore still makes 2 lockout calls, as today; a confirmed e-mail change goes from 1 to 2 (accepted, because without the clear, correct confirmations would pile up and lock the person out). | `account-changes.test.ts` asserts the call lists per outcome, including that `changePassword` makes no second clear. |
| NFR4.3 | No separate timing target (Q6). The per-address lock is held only inside one short database transaction (reserve: one count query on the existing `(email_hash, attempted_at)` index and one insert; release and clear: one delete), never across the call to the sign-in service. A request waits at most 5 seconds for the lock (NFR1.5). | Code review of the functions; the 10-at-once database test finishes within the normal test run time. |
| NFR4.4 | Sign-ins for different addresses never wait for each other: the lock key is the e-mail hash, not a table lock. | Database test: two different addresses reserving at the same moment both answer `reserved` without one blocking on the other's open transaction. |
| NFR3.1 | Speed-related tests set up their own attempt times and do not depend on today's date (project rule). | Test review. |
