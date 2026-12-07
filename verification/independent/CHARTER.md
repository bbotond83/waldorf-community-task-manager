# Independent Waldorf QA

## Purpose and authority

Validate the Waldorf task manager independently of its AI-DLC builder. The current authorized work is skill installation and environment preparation. Environment smoke tests establish that testing can start; the business campaign is **NOT_RUN** until separately performed. Installing a skill is not a quality sign-off.

The application under test is the full commit in `verification/independent/config.json`, exported into `.qa/runtime/app`. Its dependencies must match the pinned application's lockfile. The application gets its own build, Supabase database and Auth service, mail catcher, Docker network and volumes. No developer data or real workbook is copied.

## Sources and expected behavior

- Form expectations from the owner's confirmed intent, business rules and primary domain sources. Record source path/revision, origin, confidence and open questions.
- Treat AI-DLC requirements, designs, CodeKB, existing test expectations and old passing reports as claims to compare with independent observations. A running application's behavior establishes what happened, not what ought to happen.
- Reuse audited fixture and environment plumbing. Do not import production COPY, policy, validators or calculations to compute expected acceptance-test outcomes.
- Keep requirements with uncertain authority explicit. Ask the owner only where a business decision affects the verdict; do independent work in the meantime.
- Use only fictitious data. The real workbook stays outside the repository. The anonymised workbook requires the owner's previously mandated validation before use.

## Execution boundary

1. Run `npm run qa:context` to bind TEA output to the active intent's `qa-setup/` directory. This reads the engine-owned cursors and never changes lifecycle state.
2. Read `npm run qa:status`. Prepare or restart only through `qa:prepare` / `qa:start` when authorized. Never replace these with the developer stack's `db:start`, `db:reset`, `verify:local`, default Playwright configuration, or moved-clock runner.
3. Use `playwright.independent.config.ts`, app `http://127.0.0.1:3200`, API port 55321, database port 55322, mail catcher 55324 and SMTP 55325. The application schema is `worker_1` inside **the separate QA database**.
4. Credentials and fictitious actors are in mode-0600 files under ignored `.qa/runtime/`. Never put keys, cookies or passwords in committed evidence or chat. Do not inherit developer/hosted credentials.
5. CLI guard tests run with `npm run qa:test`. Environment smoke: `npm run qa:smoke`; individual browser: `npm run qa:smoke -- --project=qa-chromium`. Wider independent browser suites: `npm run qa:browser`.
6. New tests belong in `tests/independent/`. Environment tooling belongs in `scripts/qa/`. Do not repair product code in `app/`, `src/` or `supabase/` while acting as the independent tester. Report the defect and retain the failing case.

The primary stack and its `public` schema are outside this run's authority. Even worker-only tests in the old stack can affect shared Auth bookkeeping. Run database or clock-changing experiments only after designing a QA-specific path that rechecks the dedicated stack identity; existing moved-clock tooling names the developer container and must not be used here.

## Findings and review

For every finding, preserve an identifier, source SHA, source of the expected result, actors/preconditions, exact steps, expected and actual effects, affected data/permission boundary, evidence and severity rationale. Distinguish reproduced defects, suspected defects, known issues and environment failures.

Review each plan and result with a fresh context and raw sources: coverage gaps, adversarial behavior, cross-surface effects and time/concurrency boundaries. A separate human QA reviewer provides organizational independence; changing models alone does not.

Do not weaken assertions, change the acceptance criteria, add skips, raise a timeout or accept a visual baseline to hide a product failure. Automatic healing is disabled. A legitimate test repair needs its own explanation and retained original failure evidence.

## Evidence and verdicts

- Record the application SHA and tree, test/harness revision (or an explicit working-tree digest), dependency lock hash, fixture/time/browser context, commands and artifacts.
- Case outcomes: PASS, FAIL, BLOCKED or NOT_RUN. Retries and skips remain visible. Missing or stale evidence cannot become PASS.
- `npm run qa:evidence` writes **environment-preparation** evidence only. It refuses failed, skipped, flaky or stale smoke evidence and records `businessCampaign: NOT_RUN`.
- Business acceptance needs independently sourced expectations, critical-risk coverage, actual execution and a fresh review. The owner makes the final acceptance decision.
- Safari on actual Apple devices and hosted Supabase/scheduler/mail/Vercel integrations remain unverified until separately executed. No deployment, external issue posting or real mail delivery is authorized by this setup.

## Initial pilot charters

| Charter | Behavior to investigate                                         | Main risks                                                                                   |
| ------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| IQA-01  | Invitation → sign-in → grant revocation → next protected action | Expired/reused links, stale navigation/session, direct denied mutations, disclosure          |
| IQA-02  | Task claim → simultaneous last-place claim → cancellation       | Capacity, duplicate clicks, outdated version, UI/database/notification consistency           |
| IQA-03  | Removal → restore → fictitious spreadsheet reload               | Orphan references, resurrected identities, repeated operation outcomes, partial Auth failure |

These are planned business charters, not executed or passing tests. Confirm their detailed oracles before generating their acceptance suites.
