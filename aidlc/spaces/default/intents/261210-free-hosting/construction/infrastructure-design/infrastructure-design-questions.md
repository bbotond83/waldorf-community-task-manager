# Infrastructure Design Questions: free hosting

Settled already (not asked again): every service, plan, region and control in `construction/nfr-design/` (approved 2026-12-10). The app is built on Vercel, and releases go through the protected `hosted-release` environment. Migrations reuse the existing runner (`scripts/db/runner.ts`), which records each applied file and its SHA-256 checksum in `migration_runner.applied_migrations`. Timed runs keep their defined Budapest times: `daily` at 07:00 and `friday_noon` at 12:00 on Fridays. The first super admin is created once with the existing `db:first-super-admin` command through a hand-started, owner-approved workflow.

## Q1. [Data] How the invented test set reaches the hosted database
The local seed and reset commands are deliberately locked to the local stack, and they stay that way. FR8.2 says the owner can fill the hosted database with the invented test set.

A. A hand-started workflow that needs your approval loads the existing invented test set once. It refuses unless the hosted database has no families yet, and it never deletes anything.
B. Start empty: only the first super admin is created, and you and the testers create everything else in the app.
X. Other (please specify)

[Answer]: B

## Q2. [Schedule] How often the `deliver` run sends queued e-mails
Locally the notice system sends queued e-mails every 15 minutes. GitHub runs scheduled jobs free on a public repository, but under load it delays or drops runs, especially frequent ones. The daily and Friday runs also send due e-mails.

A. Every 15 minutes, as today (96 runs a day; some may be late or skipped)
B. Every 30 minutes
C. Every hour
X. Other (please specify)

[Answer]: C

## Consolidated Summary Confirmation

- **Hosting:** the app is built and run on Vercel Hobby, with functions in `fra1` and Production only (no previews or git deploys). The database and sign-in run on Supabase Free in Frankfurt, mail goes through Brevo SMTP, and error reports go to Sentry EU. Every resource is set up by the owner in the providers' web pages, following a setup checklist in the runbook. There is no infrastructure-as-code tool, because none of these free plans needs one.
- **Data:** the hosted database starts empty (Q1). A hand-started, owner-approved workflow creates the first super admin once, and the owner and testers create everything else in the app. The owner invites two invented accounts for the smoke check and the lockout check. The local seed and reset stay locked to the local stack.
- **Release pipeline:** `Validate` passes on a push to `main`, then the trigger checks run, then the owner approves. The release then refuses a commit older than the deployed one, applies pending migrations with the existing runner (checksums recorded) through the session pooler, deploys with `vercel deploy --prod` so Vercel builds the app, and runs the hosted smoke check. The lockout step passes when its last attempt shows the lockout message, even if the account was already locked (R-08).
- **Scheduled runs (UTC cron, Budapest gate):** `daily` at 07:00 and `friday_noon` at 12:00 on Fridays, each with a winter line and a summer line. `deliver` runs every hour (Q2). The uptime check runs every 6 hours. Each workflow has its own concurrency group.
- **Monitoring:** GitHub failure e-mails for releases, timed runs and the uptime check; Sentry new-issue e-mails; a monthly owner check of the provider dashboards; no dashboards built.

Does this all look correct before I generate the artifact?

- Looks correct
- Request changes

[Answer]: Looks correct
