# CI/CD Pipeline: free hosting

## Sources

- NFR design: `construction/nfr-design/security-design.md` (secret placement, trigger checks, key scan in `Validate`), `reliability-design.md` (release flow, timed runs, rollback), `performance-design.md` (timeouts, smoke median), `observability-design.md`
- Owner answers: `construction/infrastructure-design/infrastructure-design-questions.md` (Q1 start empty, Q2 deliver hourly)
- Existing pipeline: `.github/workflows/ci.yml` (`Validate`, runs `npm run verify:local`), `npm run verify:no-deploy`

## Workflows

| Workflow | Trigger | Environment | Concurrency group |
|---|---|---|---|
| `Validate` (existing, extended) | Every pull request, push to `main`, weekly | None | Existing |
| `hosted-release` | `workflow_run` of `Validate` completed on `main`; by hand on `main` | `hosted-release` | `hosted-release`, no cancel |
| `hosted-first-admin` | By hand only | `hosted-release` | `hosted-release`, no cancel |
| `timed-daily`, `timed-friday-noon`, `timed-deliver` | Schedule; by hand | `hosted-scheduled` | One per mode, no cancel |
| `hosted-uptime` | Schedule; by hand | None | `hosted-uptime`, cancel older |

All workflows: default `permissions: contents: read`; every action pinned to a full commit SHA; the Vercel CLI and Sentry SDK pinned to exact versions.

## Validate additions

1. The client-file key scan: build with marker placeholders, then scan `.next/static` for the markers and for key-shaped strings (security-design R-01).
2. A workflow-rules unit test: reads the release workflow file and fails if a trigger check is missing, if any workflow uses `pull_request_target`, or if an action is not pinned to a SHA.
3. `verify:no-deploy` changes in the same pull request that adds the deploy workflows: it allows exactly the workflows listed above, only with the triggers, environments and permissions listed here, and still refuses any other deploy step.

## Release stages

| # | Stage | Gate | Timeout |
|---|---|---|---|
| 1 | Trigger checks. Automatic start: run concluded `success`, event `push`, source repository is this one, branch `main`. Hand start: ref `refs/heads/main`. Either way the release commit is fixed here: `head_sha` of the triggering run for an automatic start, the tip of `main` at start time for a hand start | Any mismatch ends the run as skipped, with nothing changed | 1 min |
| 2 | Validated-commit check: a `Validate` run for this exact commit, event `push` on `main` of this repository, concluded `success` (looked up through the GitHub API for a hand start; already proven for an automatic start). Only a `push` run on `main` counts; pull-request and weekly scheduled runs do not. If that run is still in progress, failed, or cannot be found, the hand start is refused with "re-run once `Validate` has passed for this commit". Branch protection alone is not relied on | Refuse, change nothing | 1 min |
| 3 | Owner approval (`hosted-release` required reviewer) | Owner clicks approve | GitHub default (30 days) |
| 4 | Check out exactly the release commit fixed in stage 1; refuse unless it is reachable from `origin/main` | Refuse | 1 min |
| 5 | Older-than-deployed check: read the current production deployment's commit (Vercel metadata `githubCommitSha`). No production deployment yet (first release): pass. A production deployment without that metadata: refuse, because its commit is unknown. Recovery (runbook): in Vercel's Deployments page, the owner promotes the most recent deployment that the pipeline made, which carries `githubCommitSha`. The next release then compares against that known commit and proceeds normally. If the pipeline has never made a deployment (for example, Vercel built one when the project was first linked), the owner deletes those deployments in Vercel's page instead. The project then has no production deployment, and the first-release rule applies. No override input exists, so the check can never be skipped. Deployments made outside the pipeline (from Vercel's page or CLI) are against the team rule, and the runbook says so. Otherwise refuse unless the release commit equals or descends from the deployed one | Refuse, change nothing | 2 min |
| 6 | Migrations: `npm run db:migrate` against the pooler; prints applied and up-to-date file names only | A failing or changed file stops the run before deploy (NFR4.4) | 10 min |
| 7 | Deploy: `vercel deploy --prod --meta githubCommitSha=<sha>`; Vercel builds with Production values and uploads source maps to Sentry | Build failure stops the run; the previous deployment stays live | 15 min |
| 8 | Hosted smoke check (below) | Any failed step fails the run and e-mails the owner | 5 min |

**Hosted smoke check steps, in order:**

1. The readiness address answers ready with `database: ok`.
2. The home page and the privacy notice page answer.
3. The latest applied migration equals the newest file in the repository.
4. Sign-in with the smoke account succeeds. One warm-up page load is discarded, then five loads are timed, and the median must be under 3 seconds.
5. A direct password attempt to Supabase's sign-in address without the key is refused.
6. Lockout, as the last step, with the lockout account: up to six wrong passwords through the app. The step passes when the final attempt shows the lockout message, whether or not the account was already locked by an earlier run within 15 minutes (NFR design finding R-08). It fails if the final attempt shows anything else.
   - Accepted trade-off: when the account was already locked, the step proves that the account is locked now, not that a fresh sixth attempt locks it. The lockout tests in `Validate` prove the fresh-lock behaviour on every pull request.
   - The lockout account is never signed in successfully, by any step or person, so a release can never reset its failure count.

Output: step names, pass or fail, the five times and the median; no addresses or server text.

## Deployment strategy and rollback

- **Strategy:** direct production deploy (no blue-green or canary). Vercel deployments are immutable, so the previous one stays available for promotion.
- **App rollback:** the owner promotes the previous production deployment in Vercel's web page (runbook). This works only while that deployment matches the database. Compatible migrations keep that true for one step back.
- **Database:** forward-only; a problem is fixed with a new migration released and approved like any other change.
- **Failed migration:** the deploy never starts; the live app keeps running on the compatible schema.
- **Waiting releases:** GitHub keeps at most one waiting run in the group, so the newest approved-or-waiting release wins and an older one is replaced.

## Timed-run schedules (UTC cron, Budapest gate)

| Workflow | Budapest time | Cron lines (UTC) | Gate |
|---|---|---|---|
| `timed-daily` | 07:00 every day | `3 6 * * *` (winter), `3 5 * * *` (summer) | First step ends the run as skipped unless the current Budapest offset matches the line |
| `timed-friday-noon` | 12:00 Friday | `3 11 * * 5` (winter), `3 10 * * 5` (summer) | Same gate, and the Budapest weekday must be Friday |
| `timed-deliver` | Every hour (owner answer Q2) | `7 * * * *` | No time gate; sends due e-mails only |
| `hosted-uptime` | Every 6 hours | `17 */6 * * *` | None |

- Minutes are offset from the hour because GitHub delays more at the top of the hour.
- Each timed run calls `npm run timed:run -- --mode <mode>` with the `hosted-scheduled` values and a 15-minute job timeout, and prints its counts and actual start time.
- Notices queued by the app now wait up to about an hour for `deliver`, or go out with the daily run. Invitations and password resets follow their existing send paths.

## Secrets in CI/CD

| Workflow | Reads |
|---|---|
| `hosted-release` | `DATABASE_URL`, `VERCEL_TOKEN`, `SENTRY_AUTH_TOKEN`, smoke and lockout logins; variables `SUPABASE_URL`, `APP_PUBLIC_URL`, `SENTRY_DSN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, `DATABASE_CA_CERT` |
| `hosted-first-admin` | `DATABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`; variables `SUPABASE_URL`, `DATABASE_CA_CERT`; inputs: organisation name and address (masked) |
| Timed runs | `SUPABASE_SERVICE_ROLE_KEY`, SMTP key, `SMTP_FROM`, SMTP user name (both secrets: the public log prints variables); variables `SUPABASE_URL`, `APP_PUBLIC_URL`, `SMTP_HOST`, `SMTP_PORT`, `DATABASE_SCHEMA` |
| `hosted-uptime` | Variable `APP_PUBLIC_URL` only |

Each job receives only the values its steps use; no job prints them. Full placement and rotation: `security-design.md`.

## Walking-skeleton slice

The first release proves the skeleton (team practice), in this order:

1. Migrations applied to the empty hosted database.
2. The app deployed.
3. The first super admin created.
4. The invented smoke account invited and signed in.
5. One notice e-mail delivered through Gmail by a hand-started `timed-deliver`.
6. One scheduled timed run completed.
7. One test error seen scrubbed in Sentry.

The owner checks this slice before the remaining work is built.
