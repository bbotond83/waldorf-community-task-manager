## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-14
**Iteration:** 2
**Verdict Dictated:** no

### Findings

**Prior findings**

| ID | Now | Severity | Note |
|---|---|---|---|
| R-01 | Fixed | Critical | The deploy passes `--token="$VERCEL_TOKEN"` on the deploy line; a workflow rule and its failing fixture cover it. The pinned CLI itself has not been tried against Vercel. |
| R-02 | Fixed | Critical | The address is read with `jq` from the event file and masked before any step has it in `env:`; rule and fixture added. |
| R-03 | Fixed | Critical | `SMTP_FROM` and `SMTP_USER` are `secrets.*` in all three timed workflows; rule refuses `vars.`; runbook and both design tables updated. |
| R-04 | Fixed | Critical | Migration `20261089` creates or finds the organization under an advisory lock, operator only; the hosted command calls it before making the admin. The five must-have database tests passed on `worker_2`. |
| R-05 | Fixed | Major | `DATABASE_CA_CERT` reaches both migration steps and the first-admin step; `sslmode` is removed so the `ssl` option is kept. Checked with the installed `pg`: the certificate and `rejectUnauthorized: true` survive. Not yet tried against the real Supabase certificate. |
| R-06 | Fixed | Major | The three timed jobs and the uptime job have `if: vars.HOSTED_RELEASE_ENABLED == 'true'`; rule added; runbook tells the owner to create both environments before merging. |
| R-07 | Fixed | Minor | The guard compares the git tree of the merge commit with that of the pull request head; runbook asks for up-to-date branches. |
| R-08 | Fixed | Minor | A missing `targets` field now refuses; tested. |
| R-09 | Fixed | Minor | Rules check the release job's `if:` and `ref:`, with failing fixtures. |
| R-10 | Fixed | Minor | Runbook now says the first run ends red at the smoke check; the smoke script was tried against a local production build (as reported by the builder). |
| R-11 | Fixed | Minor | `noindex` page metadata added; the Vercel CLI version is in the dependency-pins test. |
| R-12 | Fixed | Minor | The builder reports `npm run verify:local` passed (not re-run here; the saved report shows 31 PASS, 0 FAIL, 6 OUTSTANDING); the fake-timers line is corrected. |

**New findings**

| Severity | Location | Finding | Required action |
|---|---|---|---|
| Major | docs/hosting-runbook.md > section 1, "Vercel (Hobby plan)" step 2, `SUPABASE_SERVICE_ROLE_KEY` "(only if a server flow needs it)" | The key is required, not optional. `getIdentityRuntime()` (`src/identity/runtime.ts`) always calls `getAdminAccess()`, which throws `ADMIN_ACCESS_UNAVAILABLE` without the key, and the sign-in, current-session, invitation and password-reset server code all go through it. An owner who leaves it out gets a site where nobody can sign in, while the readiness address still answers ready. | In the runbook, list `SUPABASE_SERVICE_ROLE_KEY` as a required Vercel Production value and remove "only if a server flow needs it". Make the same correction in the secret placement table of `construction/nfr-design/security-design.md`. |
| Minor | docs/hosting-runbook.md > section 4 step 1; scripts/db/first-super-admin.ts > `--hosted` path | There is no way back from a typing mistake. A mistyped e-mail address creates the super admin for the wrong mailbox and every later run refuses because an admin exists. A mistyped organization name stays, because a different name is refused (also after a run that failed before creating the admin). Nobody confirms the typed values in the hosted run, and the runbook gives no recovery. | Add a short runbook paragraph on recovering from a wrong address or name (for example: rebuild the empty hosted database as in section 9, or the exact steps to remove the wrong rows), and tell the owner to check both inputs before starting the run. |
| Minor | aidlc/spaces/default/intents/261210-free-hosting/construction/code-generation/traceability.json > `coverage` | Many requirements that this code implements are marked `N/A` with "no Piece 1 code", for example NFR2.9, NFR2.13, NFR2.15, NFR3.1, NFR4.9, NFR6.1 and NFR6.3 (release guard, workflow rules, `noindex`, address masking, readiness probe, smoke timing). The record therefore hides where they are built and tested. | Mark the implemented requirements `OK` with their file as target, and keep `N/A` only for the provider settings that really have no code. |

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| `node --experimental-strip-types --test` (15 files from unit-test-instructions) | 229 pass, 0 fail | The units behave as written. |
| `npx vitest run` (the 6 files from unit-test-instructions) | 97 pass, 0 fail | Readiness route, entry points, dependency pins and README checks pass. |
| `first-organization.test.ts`, `platform-readiness.test.ts` (worker_2) | 10 pass, 0 fail | The two new database functions meet the must-have list. |
| `identity-catalogue.test.ts`, pattern "in worker_3" | 9 pass, 0 fail | Grants of the new functions match the authoritative list. |
| `npm run verify:workflows` | OK, 8 files | Real workflows satisfy the extended rules. |
| `npm run verify:no-deploy` | PASS, 962 files | The only deploy command is the allowed one. |
| `npm run verify:local` (recorded verification command) | Not re-run, per the review brief | The builder reports it passed (231 files, 2968 tests, 867 browser cases). |

### Summary

All twelve earlier findings are fixed, and the organization migration, certificate handling and workflow gating hold up in the checks run here. One runbook line must be corrected before the owner sets up Vercel, because following it would leave sign-in broken; the hosted checks against real services are still outstanding.
