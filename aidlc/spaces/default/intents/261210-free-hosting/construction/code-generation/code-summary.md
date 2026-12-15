# Code summary: free hosting, Piece 1 (walking skeleton)

## What was built
- Readiness: database function `platform_readiness` (migration 20261088), a cached 5 s probe, and `/api/readiness` now answers `database: ok` or 503 `unavailable`.
- Release: `hosted-release.yml` with a guard (switch, trigger, validated commit, reachable from main, not older than deployed), owner approval, migrations before deploy, deploy pinned to Vercel CLI 48.12.0, migration check, smoke check. `db:migrate:hosted` is the hosted migration tool.
- Timed runs: three workflows (`daily`, `friday_noon`, `deliver`) behind a Budapest time gate; hosted SMTP login (Gmail, STARTTLS) in mail, settings and timed-run.
- First admin: `hosted-first-admin.yml` and a `--hosted` mode of `db:first-super-admin`.
- Uptime workflow, smoke script, `vercel.json` (fra1, no git deploys, noindex), noindex header in `next.config.ts`.
- Checks added to `verify:local`: workflow rules and client-key scan (CI placeholder keys are unique markers). The no-deploy scan now allows `vercel deploy --prod --meta githubCommitSha` in `hosted-release.yml` only.
- Docs: `docs/hosting-runbook.md`, README "Hosting" section; `unit-test-instructions.md` corrected.

## New tests
Database readiness 5; probe 8; mail +5; config +2; timed-run +2; migrate-hosted 8; first-admin +3; release-guard 14; time-gate 7; smoke 9; uptime 5; readiness route 5; header/vercel +1; ci-config +6; client-keys 6; workflow-rules 9; notification catalogue +1. Existing tests updated: identity catalogue (anon may call the readiness function only), app entrypoints, production inventory (447 files).

## Review repair (iteration 1, findings in reviews/review-01.md)
- Vercel sign-in: the deploy passes `--token="$VERCEL_TOKEN"`; a workflow rule fails without it.
- First-admin address: read from the event file and masked before any step receives it; rule added.
- `SMTP_FROM` and `SMTP_USER` are `hosted-scheduled` secrets; rule refuses `vars.`; runbook, security design and CI/CD design tables updated.
- Organization: new migration 20261089 (`operator_first_organization`, operator only, repeatable, refuses a second name); the hosted first-admin run takes an organization name.
- TLS: `DATABASE_CA_CERT` (public variable, downloaded by the owner from Supabase) is passed as `ssl.ca` with verification on. No Supabase certificate was available offline to commit.
- Timed and uptime jobs wait for `HOSTED_RELEASE_ENABLED`; runbook: create both environments, `main` only, before merging.
- Release guard: the merge commit's files must equal the files Validate checked; a Vercel answer without `targets` is refused.
- Workflow rules also check the release job's condition and checkout.
- Page metadata `noindex`; Vercel CLI added to the dependency-pins test; runbook text on the first release corrected; fake-timers line corrected.
- Smoke script tried against a local production build with seeded worker-schema accounts. It found a real defect (a role whose "/" redirects failed the page-speed step), now fixed and tested. Readiness, home, sign-in, page speed (median 47 ms) and lockout passed. The "direct sign-in without key" step cannot pass locally: the local gateway answers 400, the hosted one is expected to answer 401.

Additional tests: database first-organization 5; first-admin +3; migrate-hosted +3; postgres option +1; release-guard +1; workflow rules +5; dependency pin +1; page metadata +1; smoke +1.

Additional deviations: (13) organization creation writes no audit row of its own (the first-admin audit row names the organization); (14) the certificate is a setting, not a committed file; (15) the hosting switch also gates the scheduled and uptime jobs.

## Verification (`npm run verify:local`, run on the local stack)
PASS. Vitest 231 files, 2968 tests. Coverage: statements 91.07%, branches 87.36%, functions 92.6%, lines 92.48% (floor 80/80/80). Browser: 867 passed. Run on the uncommitted change (the recorded commit id is the branch tip without it). Privacy, secrets, SAST, no-deploy and client-key scans pass; lint, types, format clean. Database tests ran on worker schemas.

## Deviations
1. Validated-commit check uses the CI push run plus the merged pull request's `Validate` check (plan deviation 1).
2. `db:migrate:hosted` is a separate tool.
3. First-admin secrets copy, plus a new unattended `--hosted` mode of `first-super-admin` (the interactive command cannot run in a workflow).
4. Uptime is a Node script.
5. Probe timeout tests use injected timers, not Vitest fake timers.
6. Release guard split into two phases (trigger in the unapproved guard job; reachable/not-older in the approved job, which holds the Vercel token).
7. Extra script `verify:workflows`.
8. SMTP login also enforced in `readIdentitySettings`.
9. Guard job has extra read-only API scopes (actions, checks, pull-requests).
10. Vitest `delivery` project also includes `app/**/*.test.*`.
11. Smoke lockout needs only the lockout account's e-mail.
12. Identity catalogue test: anon may execute `platform_readiness` only.

## Hosted checks still outstanding (not run; no hosted service was touched)
Hosted smoke check; one Gmail notice e-mail; one scheduled timed run; first-admin workflow; release guard against real GitHub and Vercel APIs.

## Risks to check on first hosted run
- Supabase pooler TLS: set `DATABASE_CA_CERT`; verification against the real certificate is untested.
- The pinned Vercel CLI version (48.12.0) and its deploy could not be tried offline.
- The Vercel project API field `targets.production.meta.githubCommitSha` and the no-JavaScript server-action sign-in post in the smoke script are unverified against real services.
- `vercel.json` and `next.config.ts` headers must stay consistent (a test checks it).
