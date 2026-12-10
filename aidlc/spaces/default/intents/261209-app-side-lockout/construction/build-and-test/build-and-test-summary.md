# Build and Test Summary: app-side sign-in lockout

## Overall status

Build and full local check passed (`LOCAL_VERIFICATION_PASS`, `npm run verify:local`). Scope `security-patch`, test strategy Minimal, with security and performance instruction files added because the NFRs name explicit security risks. No CI Pipeline stage is planned, so the CI-before-merge obligation is `N/A` here (the plan runs no CI Pipeline).

## Test type inventory

Build instructions; integration, security and performance test instructions; unit tests per module; database tests on a worker copy; server-action and browser flows through `verify:local`.

## Coverage expectations

At least 80% lines, branches and functions. Actual: 90.99% statements, 87.34% branches, 93.36% functions, 92.36% lines (2859 tests in 222 files).

## Target Verification Matrix

| Target ID | Source | Expected | Actual | Evidence | Owning Stage | Verdict |
|---|---|---|---|---|---|---|
| NFR1.1 | security-requirements.md | 10 simultaneous reserves with 4 counted: 1 reserved, 9 locked; app: 1 service call | 1 / 9; 1 service call | identity-lockout.test.ts, sign-in.test.ts | build-and-test | Met |
| NFR1.2 | security-requirements.md | Rule unchanged; locked stores nothing | holds | identity-lockout.test.ts | build-and-test | Met |
| NFR1.3 | security-requirements.md | Service role only; others refused (42501); catalogue lists them | holds | identity-lockout.test.ts, identity-catalogue.test.ts | build-and-test | Met |
| NFR1.4 | security-requirements.md | Release removes only its own row; twice is harmless | holds | identity-lockout.test.ts | build-and-test | Met |
| NFR1.5 | security-requirements.md | Fail closed; lock timeout 5 s for all three steps | RETRY, no service call; 55P03 for reserve, release, clear | sign-in.test.ts, identity-lockout.test.ts | build-and-test | Met |
| NFR1.6 | security-requirements.md | Old functions dropped | none left | identity-lockout.test.ts | build-and-test | Met |
| NFR1.7 | security-requirements.md | Hook dropped, config block removed, schema access revoked, no applied file edited | holds | identity-config.test.ts, identity-lockout.test.ts, git diff | build-and-test | Met |
| NFR1.8 | security-requirements.md | Same answers as before | holds | sign-in.test.ts, identity-server.test.ts | build-and-test | Met |
| NFR1.9 | security-requirements.md | Residual risks recorded | recorded (plus the 8-second timeout note) | requirements.md, code-summary.md | build-and-test | Met |
| NFR2.1 | security-requirements.md | Only hashed addresses stored | schema unchanged | migration, privacy scan | build-and-test | Met |
| NFR2.2 | security-requirements.md | Invented, allow-listed addresses | privacy scan passes | verify:local PRIVACY_SCAN_PASS | build-and-test | Met |
| NFR2.3 | security-requirements.md | lockout_step_failed line carries hash and reason only | holds | events.test.ts, sign-in.test.ts | build-and-test | Met |
| NFR2.4 | observability-requirements.md | Existing event lines unchanged | holds | sign-in.test.ts, account-changes.test.ts | build-and-test | Met |
| NFR2.5 | observability-requirements.md | New event for each failing step | reserve, release, clear covered | lockout.test.ts, events.test.ts, reset.test.ts | build-and-test | Met |
| NFR2.6 | observability-requirements.md | No new destinations | none added | code review | build-and-test | Met |
| NFR3.1 | performance-requirements.md | Tests do not depend on today's date | tests set their own times | identity-lockout.test.ts | build-and-test | Met |
| NFR3.2 | reliability-requirements.md | Release on outage or rate limit | holds | sign-in.test.ts, account-changes.test.ts | build-and-test | Met |
| NFR3.3 | reliability-requirements.md | Session-active retryable failure releases; inactive keeps | holds | sign-in.test.ts | build-and-test | Met |
| NFR3.4 | reliability-requirements.md | Failed clear or release keeps the action, writes one line | holds | sign-in.test.ts, account-changes.test.ts, reset.test.ts | build-and-test | Met |
| NFR3.5 | reliability-requirements.md | Five correct confirmations never lock | holds | account-changes.test.ts | build-and-test | Met |
| NFR3.6 | reliability-requirements.md | Unreleased reservation counts | holds | identity-lockout.test.ts | build-and-test | Met |
| NFR3.7 | reliability-requirements.md | Reset clears; failed clear changes nothing | holds | reset.test.ts, identity-server.test.ts | build-and-test | Met |
| NFR3.8 | reliability-requirements.md | Repeated click harmless | holds | identity-lockout.test.ts | build-and-test | Met |
| NFR3.9 | reliability-requirements.md | Fixed database test list; files in lists exist | all listed files exist, CI config test passes | package.json, ci-config.test.ts | build-and-test | Met |
| NFR3.10 | reliability-requirements.md | Coverage at least 80/80/80; verify passes | 90.99 / 87.34 / 93.36; pass | coverage run, verify:local | build-and-test | Met |
| NFR4.1 | performance-requirements.md | Calls per sign-in outcome | asserted per outcome | sign-in.test.ts | build-and-test | Met |
| NFR4.2 | performance-requirements.md | Calls per current-password outcome | asserted per outcome | account-changes.test.ts | build-and-test | Met |
| NFR4.3 | performance-requirements.md | Lock held only in a short transaction, 5 s wait | holds | migration review, identity-lockout.test.ts | build-and-test | Met |
| NFR4.4 | performance-requirements.md | Different addresses do not block each other | holds | identity-lockout.test.ts | build-and-test | Met |
| NFR4.5 | scalability-requirements.md | 10 simultaneous attempts on one address | holds | identity-lockout.test.ts, sign-in.test.ts | build-and-test | Met |
| NFR4.6 | scalability-requirements.md | At most 20 rows after 25 cycles | holds | identity-lockout.test.ts | build-and-test | Met |
| CI-1 | Testing Contract: run tests in CI before merge | N/A | N/A | the plan runs no CI Pipeline | build-and-test | N/A |

## Readiness

Build-ready: yes. Test-ready: yes. Deployment-ready: not applicable yet; there is no hosted site, and the hosting work must deploy the database change and the app together.

## Known limitations

- The 8-second sign-in-service timeout releases the reservation (review R-03, required by FR1.5).
- No test drives the sign-in service's own database role through the e-mail-change trigger after the schema-access revoke; the full check passes.
- The independent QA stack's browser spec (`complete-identity.spec.ts`) was edited but not run here; it runs on the QA stack.
