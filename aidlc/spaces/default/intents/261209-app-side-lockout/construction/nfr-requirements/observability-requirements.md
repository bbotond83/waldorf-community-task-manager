# Observability Requirements: app-side sign-in lockout

## Sources

Answer Q3 in `nfr-requirements-questions.md`; `src/identity/events.ts` (one structured line per security event, keyed hash only, no dashboards or alerts).

## Requirements

| ID | Requirement | Pass / fail check |
|---|---|---|
| NFR2.4 | Existing event lines stay unchanged: `sign_in_failure` (with its codes), `lockout`, `sign_in_success`. A locked current-password check writes `lockout` as today. | Existing event assertions in `sign-in.test.ts` and `account-changes.test.ts` keep passing. |
| NFR2.5 | One new event code, `lockout_step_failed`, is added to `SecurityEventCode` and written when a reserve, release or clear call fails, with reason code `reserve`, `release` or `clear` and the keyed hash of the address. A released reservation after a sign-in service outage writes no extra line. | Unit tests for each reason; the event list test includes the new code. |
| NFR2.6 | No new dashboards, alerts, files or log destinations; the lines go to normal server output as today. | Code review. |
