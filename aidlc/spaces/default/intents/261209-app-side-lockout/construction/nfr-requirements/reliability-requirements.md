# Reliability Requirements: app-side sign-in lockout

## Sources

`requirements.md` FR1.3–FR1.6, FR2 and FR2a; answers Q1 and Q2 in `nfr-requirements-questions.md`; current failure handling in `src/identity/sign-in.ts`, `src/identity/account-changes.ts` and `src/identity/reset.ts`.

## Requirements

| ID | Requirement | Pass / fail check |
|---|---|---|
| NFR3.2 | Sign-in service unavailable or rate-limited after a successful reserve: the app releases that reservation, answers `RETRY` (or `SIGN_IN_RATE_LIMITED` as today), and the address's count is unchanged. The current-password check does the same for an unavailable service. | App and database tests. |
| NFR3.3 | The session-active check after a successful sign-in fails for a database reason (retryable): the session is ended as today, the reservation is released (the person is not at fault), and the answer is `RETRY`. A deactivated account (the check answers "not active") keeps the reservation as a failure, as today. | App tests for both branches. |
| NFR3.4 | The clear call after a successful sign-in or a successful current-password check fails: the person's action goes ahead (signed in, or the password or e-mail change continues), the reservation stays counted until the 15-minute rule expires it, and a `lockout_step_failed` line with reason `clear` is written (Q2). The release call fails: the answer to the person is unchanged, the reservation stays counted, and a `lockout_step_failed` line with reason `release` is written. Neither failure is retried. | App tests with a failing admin client. |
| NFR3.5 | A correct current password never counts against the person: on success `verifyCurrentPassword` clears the address's attempts (the same clear as a successful sign-in), so five correct password or e-mail changes in 15 minutes never lock the account. | App test: five successful confirmations in a row, then a sign-in, is not answered `SIGN_IN_LOCKED`. |
| NFR3.6 | The server stops between reserve and the outcome call (crash or timeout): the reservation stays counted as a failure and expires with the 15-minute rule; it can only bring a lock one attempt sooner, never let an extra guess through. | Database test: a reserved row with no follow-up call counts toward the lock. |
| NFR3.7 | Password reset keeps clearing the address's attempts after the new password is set; a failed clear never changes the reset outcome (unchanged from `reset.ts`). | Existing `reset.test.ts` keeps passing; acceptance test from FR2a. |
| NFR3.8 | Repeated click: sending the same sign-in twice counts as two attempts (each is a separate password check); releasing or clearing twice is harmless. | Database tests. |
| NFR3.9 | The fixed database test list applies to the reserve and release functions: allowed, refused (locked), out of reach, outdated screen (expired lock), repeated click, and two people at once (10 simultaneous). Each new test file is added to its `test:database:*` script and to the shuffled run, and the test lists are checked for typos after editing. | `npm run verify:local` runs the files; a file-existence check of the lists passes. |
| NFR3.10 | Coverage stays at or above 80% lines, branches and functions, and `npm run verify:local` passes. | Coverage report and verify run. |
