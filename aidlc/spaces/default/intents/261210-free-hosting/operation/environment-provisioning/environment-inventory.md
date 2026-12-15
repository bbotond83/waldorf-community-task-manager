# Environment inventory: free hosting

## Sources

- `construction/infrastructure-design/infrastructure-specification.md` (the design this inventory is checked against).
- `operation/deployment-pipeline/cd-config.md` (workflows, environments and secret placement).
- `docs/hosting-runbook.md`, section 1 (the setup checklist the owner followed).
- `environment-provisioning-questions.md` (Q1 = A).
- Settings the owner reported in the conversation on 2026-12-15, and names and settings read back from the GitHub API (names only, never values).

## Scope of this stage

There is no infrastructure code and no AWS: the owner set up each provider by hand. The only hosted environment is one production site. Nothing was provisioned from the repository, and nothing is committed yet.

## Inventory

| Item | State | How known |
|---|---|---|
| Supabase project, Free plan, Frankfurt | Created | Owner report; project address seen on the owner's screen |
| Supabase sign-ups off, e-mail confirmation off, password rule (8 characters, letters and digits) | Set | Owner report |
| Supabase refresh-token rotation and rate limits (30 each) | Set | Owner report |
| Supabase custom SMTP | Set to Gmail (`smtp.gmail.com`, 587) | Owner report |
| Supabase password-reset e-mail template (Hungarian) | Pasted from `supabase/templates/recovery.html` | Owner report |
| Supabase site URL and redirect URLs | Set to the Vercel address in the next step of the runbook | Owner report to confirm |
| Gmail account, 2-Step Verification, app password | Created | Owner report |
| Vercel project `waldorf-community-task-manager` (linked, no Git connection) | Created | `.vercel/project.json`; owner declined the Git connection |
| Vercel Production-only variables (11) | Entered | Owner report |
| Vercel access token, with expiry | Created | Owner report |
| GitHub environment `hosted-release` | Exists; `main` only; one required reviewer; self-review allowed | GitHub API read-back |
| GitHub environment `hosted-scheduled` | Exists; `main` only; no reviewer | GitHub API read-back |
| `hosted-release` secrets | `DATABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `VERCEL_TOKEN` | GitHub API read-back (names) |
| `hosted-release` variables | `APP_PUBLIC_URL`, `DATABASE_CA_CERT`, `SUPABASE_URL`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | GitHub API read-back (names) |
| `hosted-scheduled` secrets | `SMTP_FROM`, `SMTP_PASSWORD`, `SMTP_USER`, `SUPABASE_SERVICE_ROLE_KEY` | GitHub API read-back (names) |
| `hosted-scheduled` variables | `APP_PUBLIC_URL`, `DATABASE_SCHEMA`, `SMTP_HOST`, `SMTP_PORT`, `SUPABASE_URL` | GitHub API read-back (names) |
| Repository variable `APP_PUBLIC_URL` | Set | GitHub API read-back (name) |
| Ruleset "Protect main": pull request, `Validate`, branches up to date | Active | GitHub API read-back |
| `HOSTED_RELEASE_ENABLED` | Not set (intended) | GitHub API read-back |

Not provisioned yet, by design: the smoke accounts (`SMOKE_EMAIL`, `SMOKE_PASSWORD`, `SMOKE_LOCKOUT_EMAIL`; they need the running app), Sentry and its variables (Piece 2), the first super admin.

## Differences from the design

- **Mail provider: Gmail instead of Brevo.** Brevo rewrites or spam-filters mail sent from a free Gmail address. The app now sends through the owner's Gmail account (`smtp.gmail.com`, 587, STARTTLS, app password). `SMTP_FROM` and `SMTP_USER` are the same Gmail address. The limit is about 500 e-mails a day instead of 300. The earlier records, `docs/hosting-runbook.md` and `README.md` were corrected in this stage (Q1 = A). The team and project memory files still name Brevo and change only through the learnings step.
- **Vercel project name.** It carries the repository name (`waldorf-community-task-manager`), so the public address does too. The owner chose to keep it.
- **Vercel CLI version.** The release pins CLI 48.12.0; the current version is 69.x. The pin is to be reviewed before the first release (Deployment Execution).
- **Up-to-date rule.** "Require branches to be up to date before merging" is now on in the ruleset (CI Pipeline Q2 = A).

## Assumptions & Open Questions

- [assumption] Each value the owner entered matches its name; GitHub and Vercel show names, not values. A typo shows up at the first release.
- [assumption] Gmail accepts the app password for SMTP from Supabase and from GitHub runners. Not yet exercised.
- Open: Supabase site URL and redirect URLs must be set to the final Vercel address. The owner confirms this in the runbook.
- Open: whether Gmail delivers the notice e-mail to testers' inboxes rather than spam. Checked with the one real notice e-mail in Deployment Execution.
