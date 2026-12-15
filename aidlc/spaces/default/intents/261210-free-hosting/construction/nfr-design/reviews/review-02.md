## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-10T09:26:35Z
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Major | aidlc/spaces/default/intents/261210-free-hosting/construction/nfr-design/security-design.md > Sign-in protection (R-02) item 2, and Secret placement table | The release is said to scan the built client files for the sign-in public key value before deploying. The placement table gives `hosted-release` neither `SUPABASE_ANON_KEY` nor `APP_SESSION_SECRET`, so the release job has no value to scan for. The design also never says where the app is built. If the build runs on the runner, the Vercel CLI pulls the Production variables, including those two secrets, into the release job through `VERCEL_TOKEN`, and the table's "no" is wrong. If the build runs on Vercel, there are no client files on the runner to scan before the deploy. The control that protects the sign-in key (and so the lockout) cannot be built as written. | Say where the build runs. Then either scan for the key's shape (JWT pattern or key prefix) and the secret names, or list the values the release job holds. If the runner builds, correct the table to show that `VERCEL_TOKEN` gives the release job read access to every Production secret, and use that in the blast-radius reasoning. | Resolved (reviewer) |
| R-02 | Major | aidlc/spaces/default/intents/261210-free-hosting/construction/nfr-design/security-design.md > GitHub environments and workflows (Triggers); reliability-design.md > Release workflow | The release starts on `workflow_run` of `Validate` "succeeding on `main`". The repository is public and `Validate` runs on every pull request. A `workflow_run` event from a fork pull request carries the fork's branch name. A fork branch called `main` can therefore look like a successful run on `main`. Nothing says the release must check that the triggering run was a `push` on this repository, or that it checks out only the SHA that run validated. The `main`-only deployment-branch rule on `hosted-release` does not help here, because `workflow_run` workflows run from the default branch. The owner's approval is the only remaining guard, and the approval screen would look normal. | Require the release to check `workflow_run.event == 'push'`, `head_repository.full_name` equal to this repository, and `head_branch == 'main'`. Require it to check out exactly `head_sha` and refuse a SHA that is not on `main`. Add a workflow review check for these conditions. | Resolved (reviewer) |
| R-03 | Minor | aidlc/spaces/default/intents/261210-free-hosting/construction/nfr-design/security-design.md > Privacy controls, Scrubbing before send | The scrub removes e-mail-shaped text only. NFR3.4 also forbids names and form contents. Error messages built from server or data text can carry names, and the unit test checks only an e-mail address and a cookie. The earlier review asked for the residual risk to be recorded if messages are not fully covered, and the design does not record it. | Record the residual risk for names in error messages, or add a rule that exception messages are truncated or replaced with a fixed code for server-side errors. Extend the unit test to cover a name. | Resolved (reviewer) |
| R-04 | Minor | aidlc/spaces/default/intents/261210-free-hosting/construction/nfr-design/security-design.md > Error-report route (R-05), Size row | "Refused before reading further" works only if the request declares a length. A chunked body has no `Content-Length`. The route is open to signed-out visitors. | State that the body is read through a byte-capped stream, and that a body that exceeds 64 KB or has no length is refused. Add a test for each case. | Resolved (reviewer) |
| R-05 | Minor | aidlc/spaces/default/intents/261210-free-hosting/construction/nfr-design/reliability-design.md > Health check design | The readiness address is public and now runs a database query on every call, with no rate limit. Anyone can hold open many connections on the free database for 5 seconds each. The design does not mention this exposure. | Add a limit, for example a short cache of the last answer (10 to 30 seconds), or accept the risk in writing. | Resolved (reviewer) |
| R-06 | Minor | aidlc/spaces/default/intents/261210-free-hosting/construction/nfr-design/security-design.md > Sign-in protection item 5, and Secret placement table | The hosted smoke check deliberately gives the smoke account six wrong passwords. That locks the account for 15 minutes. The same account is also used for the page-speed and sign-in smoke steps. The design does not fix the order or use a separate account for the lockout test. | State that the lockout test runs last or uses its own invented account. Add that account to the placement table if it is separate. | Resolved (reviewer) |
| R-07 | Minor | aidlc/spaces/default/intents/261210-free-hosting/construction/nfr-design/security-design.md > Secret placement table | `scripts/timed-run.ts` reads `APP_PUBLIC_URL`, `SMTP_HOST`, `SMTP_PORT` and `SMTP_FROM` as well as the keys listed. These non-secret settings are missing from the table, so the "one copy per consumer" inventory is incomplete for `hosted-scheduled` and the rotation and setup checklist. | Add the non-secret settings each workflow reads to the table, as variables. | Resolved (reviewer) |
| R-08 | Minor | aidlc/spaces/default/intents/261210-free-hosting/construction/nfr-design/security-design.md > Sign-in protection item 5 | The lockout step gives the second invented account six wrong passwords, which locks it for 15 minutes. If the owner approves two releases within 15 minutes, or re-runs a failed release, the account is still locked from the earlier run. The step's expected result ("the sixth attempt is refused with the lockout message") is then ambiguous, because earlier attempts are refused too. The design does not say how the step tells these cases apart. | State that the step passes when the final attempt returns the lockout message, whether or not the account was already locked. Alternatively, say it first waits out any earlier lockout. | New |

> R-01 Reviewer note: The design now says the app is built on Vercel with its own Production values, so the release job holds no app runtime secrets. The key scan moved into the `Validate` build, which uses unique marker strings plus key-shaped patterns (`eyJ`, `sb_publishable_`, `sb_secret_`) over `.next/static`. The placement table now states that `VERCEL_TOKEN` exposes every Production value, and the blast-radius table in `logical-components.md` repeats this.

> R-02 Reviewer note: The release proceeds only when the run succeeded, its event is `push`, `head_repository.full_name` is this repository and the branch is `main`. Manual runs need `refs/heads/main`. The job checks out `head_sha` and requires it to be reachable from `origin/main`. A unit test reads the workflow file and fails if a condition is missing.

> R-03 Reviewer note: Server-side error messages are replaced by the error type and code. Browser errors keep their message but get e-mail replacement. The residual risk is recorded, and the scrub test now includes a name.

> R-04 Reviewer note: The route reads through a stream capped at 64 KB. Declared and chunked oversize bodies are both refused, and tests cover both plus a normal report.

> R-05 Reviewer note: The readiness address reuses its last database answer for 30 seconds per instance, with at most one query in flight. The remaining exposure across many instances is accepted in writing.

> R-06 Reviewer note: The lockout step uses its own invented account and runs last. The account is listed in the placement table.

> R-07 Reviewer note: The table now lists the non-secret settings each consumer reads (`APP_PUBLIC_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`, SMTP user name, `DATABASE_SCHEMA`, `SUPABASE_URL`, `SENTRY_DSN`).

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| aidlc engine sensor-traceability --stage nfr-design | `{"pass":true,"gaps":[],"orphans":[],"missing_from_table":[],"missing_from_upstream_ids":[],"invalid_entries":[],"invalid_targets":[],"findings_count":0}` | Every upstream NFR ID is covered and every entry is valid. |

### Summary

All seven prior findings are fixed in the revised documents. The build location, the release trigger guard, the secret table and the blast-radius reasoning are now consistent with each other. One Minor ambiguity remains in the lockout smoke step. It does not block READY.
