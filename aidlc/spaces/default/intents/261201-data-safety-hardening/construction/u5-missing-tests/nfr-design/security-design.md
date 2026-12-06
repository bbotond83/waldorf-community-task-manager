# Security Design: U5 Missing two-at-once and clock-change tests

## Context

Implements NFR5.9 to NFR5.12 (`security-requirements.md`).

## S1 No change to reach (NFR5.9)

No policy, grant or function changes. If a test finds a defect, the fix is a new migration that follows the team template (`revoke all`, explicit `grant execute`, schema-neutral), with `tests/database/identity-catalogue.test.ts` extended in the same change.

## S2 Exact refusals (NFR5.10)

Each refused case asserts the exact existing answer and that nothing was written: mark-done twice `TASK_DONE`; claim after delete `CHECKLIST_TASK_UNAVAILABLE`; claim after cancellation `EVENT_CLOSED`; delete after claim `TASK_HAS_CLAIMS`; pick after the week moved `authorization_denied`; late give-up `SLOT_GIVE_UP_TOO_LATE`. The tests act as the real signed-in roles, as the existing race tests do.

## S3 Invented data (NFR5.11)

Names, addresses and numbers come from the existing support generators. Addresses and numbers a new test writes are added to `scripts/verification/privacy-allowlist.json`. Each new file's test addresses start with the `worker_N.` prefix of the worker copy it runs in (N = 1 to 4). A moved-clock run can leave future-dated rows in `public.sign_in_attempts`; the code summary records whether it did, and if so the owner is told to clear them with `delete from sign_in_attempts` on the local database (the lockout test does the same in its own cleanup), since the moved-clock command does not.

## S2a Nothing new to leak

U5 changes no refusal code or text and adds no read path, so refusals reveal no more about whether a record exists than today (NFR5, second half).

## S4 Worker copies only (NFR5.12)

Each new file is run on worker copies; the main (public) data is touched only by the full check the owner approves. That check runs with the local settings loaded, `TMPDIR` set to the Mac's user temp folder, and leftover app servers stopped.
