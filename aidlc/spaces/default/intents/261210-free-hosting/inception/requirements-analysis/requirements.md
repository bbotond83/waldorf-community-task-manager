# Requirements: free hosting for the community test phase

## Sources

- Initial description: `aidlc/spaces/default/intents/261210-free-hosting/project-description.json` [desc]
- Workflow-selected scope: `infra` [scope]
- Owner answers: `inception/practices-discovery/practices-discovery-questions.md` (Q1 to Q5) and `inception/requirements-analysis/requirements-analysis-questions.md` (Q1 to Q7) [Q1]–[Q7]
- Review of the first draft: `inception/requirements-analysis/reviews/review-01.md`
- Team practices: `inception/practices-discovery/team-practices.md`, `discovered-rules.md`, `evidence.md`
- CodeKB: `aidlc/spaces/default/codekb/waldorf-community-task-manager/business-overview.md`, `architecture.md`, `code-structure.md`
- Code read: `scripts/timed-run.ts`, `src/identity/mail.ts`, `src/identity/refresh.ts`, `supabase/config.toml`, `scripts/verification/scan-core.ts`, `scripts/db/common.ts`
- Provider documentation checked on 2026-12-10: Supabase sessions (inactivity timeout and time-boxed sessions are Pro-plan features), Supabase project pausing (Free projects pause after 7 days of low activity; data kept), GitHub Actions (scheduled workflows in a public repository are turned off after 60 days without repository activity), Gmail SMTP (free) (500 e-mails a day).

## Intent analysis

The owner wants about 20 testers from the school community to use the app on a real hosted site, at zero cost, with invented data only (each tester's own e-mail address is the one exception). Today the app runs only on the owner's computer against a local backend. The goal is a single hosted site the owner fully controls: nothing reaches it without the owner's approval, database changes and app changes always arrive together, the timed notice runs keep working, and testers see a clear privacy notice. Behaviour that the local stack gets from Supabase settings must keep working on the free plans, or be rebuilt in the app.

## Functional requirements

### FR1 Hosted services
- FR1.1 One Supabase project on the Free plan in the Frankfurt (EU) region holds the database and sign-in for the test phase.
- FR1.2 One Vercel project on the Hobby plan serves the app at its free `.vercel.app` address [Q2]. Its server functions run in an EU region close to the database.
- FR1.3 The owner's own Gmail account sends e-mail through Gmail's SMTP (app password), with the sender address equal to that Gmail address [Q3]. Changed from Brevo during provisioning: Brevo rewrites or spam-filters mail sent from a free Gmail address.
- FR1.4 GitHub Actions runs the release and the scheduled timed runs.
- FR1.5 There is exactly one hosted site; no staging copy exists. [practices Q1]

### FR2 Release with owner approval
- FR2.1 A release workflow starts for a commit on `main` only after the `Validate` check has passed for that commit.
- FR2.2 The workflow waits on a protected GitHub environment whose only required reviewer is the owner; nothing touches the hosted database or the hosted app before the owner approves.
- FR2.3 After approval, the same run applies every not-yet-applied migration file to the hosted database, in file-name order, and only then deploys the app to the hosted site.
- FR2.4 If any migration fails, the app is not deployed and the run fails, naming the file that failed (not its contents or any database text).
- FR2.5 After the deploy, the run performs a hosted smoke check (FR9) and fails if it does not pass.
- FR2.6 The hosted database keeps a record of which migration files have been applied, so a file is never applied twice and an applied file that has been edited is refused.
- FR2.7 Rolling back the app means promoting the previous Vercel deployment; a database problem is fixed by a new forward migration released through FR2.
- FR2.8 Vercel's own automatic deploys from git pushes and its preview deployments are turned off; the release workflow is the only way anything reaches the hosted site, and no preview or branch build ever receives the hosted database's keys. [review-01]
- FR2.9 Only one release run deploys at a time. When several commits wait for approval, approving the newest one cancels the older waiting runs, and a run whose commit is older than the one already deployed refuses to deploy. A waiting run that is never approved expires (GitHub cancels it after 30 days) and changes nothing. [review-01]
- FR2.10 Every migration keeps working with the app version that is live while it is applied (add new things first, remove old things only in a later release once no live app uses them), so the previous app keeps working between the migrations and the deploy, after a failed deploy, and after a rollback. A migration that cannot meet this is released with the owner told in the release notes that a rollback past it is not possible. [review-01]

### FR3 Scheduled timed runs
- FR3.1 Scheduled GitHub workflows run `npm run timed:run` against the hosted site in its three modes `daily`, `friday_noon` and `deliver`, at the times the notice system already defines in Budapest local time. Because GitHub schedules run in UTC, each mode is scheduled for both summer and winter offsets and the run itself skips when the Budapest time does not match, so it never runs before its defined Budapest time. [review-01]
- FR3.5 Each mode's run counts as on time when it starts no earlier than its Budapest time and no more than 3 hours after it; a run that starts later still completes correctly (FR3.2) and its log shows the actual start time. [review-01]
- FR3.2 A timed run that starts late or twice still leaves the data correct (the run is already idempotent; the hosted schedule relies on that).
- FR3.3 A failed timed run makes its GitHub run fail, so the owner gets GitHub's failure notice. Its output keeps the current rule: counts only, no address, name, title or server text.
- FR3.4 The owner can start any mode by hand from GitHub.

### FR4 Sign-in on the hosted site
- FR4.1 The hosted sign-in matches the local configuration: no open sign-up, the same password rule, the site address and allowed return addresses set to the hosted address.
- FR4.2 Sign-in e-mails sent by Supabase itself (password reset) go through Gmail's SMTP, with the Hungarian template the app uses locally.
- FR4.3 The app-side sign-in lockout (5 wrong passwords in 15 minutes) works on the hosted site.

### FR5 Signed out after 30 days without use
- FR5.1 Because the Supabase inactivity timeout is a paid-plan feature, the app itself signs a person out when their session has not been used for 30 days [Q4].
- FR5.2 Any page load or action by a signed-in person counts as use and resets the 30 days.
- FR5.3 An expired session is ended on the server too, not only in the browser, and the person sees the normal sign-in screen.
- FR5.4 The 30-day behaviour is the same on the local stack and on the hosted site.

### FR6 Notice e-mail through Gmail
- FR6.1 The app's notice mailer can sign in to an SMTP server with a username and password and always uses TLS for a non-local server; the local mail catcher keeps working without them.
- FR6.2 The SMTP username and password come only from the hosting secret stores, never from the repository.
- FR6.3 Sending stays within Gmail's 500 e-mails a day for about 20 testers [Q1]; if Gmail refuses a message, the existing retry and failure handling applies.

### FR7 Privacy notice for testers
- FR7.1 A Hungarian privacy notice page is reachable from the sign-in screen without signing in [Q6].
- FR7.2 On first sign-in, a tester must accept the current notice before using the app; acceptance is recorded once per person with its time and the notice version.
- FR7.3 If the notice changes to a new version, each tester accepts it again once.
- FR7.4 The notice states: the site is a test with invented data; what the test records (the tester's own e-mail address, sign-in attempts as a keyed hash, actions in the app); which services hold what and where (database and sign-in: Supabase, Frankfurt; e-mail sending: Gmail; app hosting and its logs: Vercel; release and timed-run logs: GitHub, which hold no personal data); how long it is kept (until the end of the test phase, when the hosted data is deleted); how to ask for deletion; and the contact, given as a role and an address from the hosting settings, never a real name in the repository.
- FR7.5 A tester who does not accept the notice can only sign out; their account stays unused and is deleted on request or at the end of the test. [review-01]

### FR8 Invented data and tester accounts
- FR8.1 The hosted database holds invented data only, with one exception: each tester's own e-mail address, used for their account and notices [Q7]. Families, children, names shown and all other content are invented. The real or anonymised workbook is never loaded into it.
- FR8.2 The owner can fill the hosted database with the invented test set and create tester accounts through the app's existing invitation flow.
- FR8.3 Database test runs and resets are never pointed at the hosted database.
- FR8.4 The owner can delete one tester's account and e-mail address on request with the app's existing removal flow, and can delete all hosted data at the end of the test phase. The test phase ends on a date the owner sets; the runbook (NFR8) lists the steps. [review-01]
- FR8.5 While the free database is paused, testers see a Hungarian "temporarily unavailable" page instead of an error. [review-01]

### FR9 Hosted verification
- FR9.1 A hosted smoke check confirms, against the hosted site: the home page answers; sign-in with an invented smoke account succeeds; the privacy notice page answers; and the database reports the latest migration as applied.
- FR9.2 The first release also proves, once and by the owner's check, that a notice e-mail arrives through Gmail and that a scheduled timed run completes (walking skeleton).

### FR10 Repository guards
- FR10.1 The no-deploy check (`npm run verify:no-deploy`, `scanNoDeploy`) and the project rule it enforces are changed together so that only the approved release workflow may deploy; any other deploy command still fails the check.
- FR10.2 New workflows pin actions to immutable revisions and hold the least permissions they need.

## Non-functional requirements

- NFR1 Cost: the monthly bill for every service is 0. The setup stays within the free limits (Vercel Hobby, Supabase Free incl. 500 MB database, Gmail 500 e-mails a day, GitHub Actions for a public repository). No service is upgraded; a reached limit is accepted [practices Q5].
- NFR2 Security:
  - NFR2.1 Secrets (database password, Supabase service key, session secret, SMTP login) live only in GitHub's and the providers' secret stores; none appears in the repository, logs or run output.
  - NFR2.2 The Supabase service key never reaches the browser.
  - NFR2.3 The hosted database has the same row-level security, grants and named functions as the local one, produced only by the migration files.
  - NFR2.4 Only the owner can approve a release.
  - NFR2.5 Secret scanning, SAST and dependency scanning keep blocking merges as today.
- NFR3 Privacy:
  - NFR3.1 Invented data only on the hosted site, except each tester's own e-mail address [Q7]; no real person's name or contact details in the repository, workflow records or run output. The repository is public, so release and timed-run logs are public too: they hold counts and step results only.
  - NFR3.2 The database and sign-in data are stored in the EU (Supabase, Frankfurt). Google (Gmail) holds tester e-mail addresses and sent notices; Vercel holds request logs. The privacy notice names each service and what it holds (FR7.4). [review-01]
  - NFR3.3 At the end of the test phase the hosted data can be deleted completely.
- NFR4 Reliability:
  - NFR4.1 The daily timed run touches the database every day, so the Free project does not pause from inactivity during normal use; if it does pause, the owner can restore it with no data loss.
  - NFR4.2 Timed runs tolerate GitHub schedule delays of several hours.
  - NFR4.3 The owner is told when a scheduled workflow is turned off or fails (GitHub's notices).
  - NFR4.4 A failed migration stops the release before the app deploy; the live app keeps working against the database because of FR2.10.
  - NFR4.5 The free plan has no backups. The owner accepts this for invented test data; if the database is lost, it is rebuilt from the migrations and the invented test set, and testers are invited again. A paused project must be restored before Supabase's restore window ends (shown in the pause e-mail). [review-01]
- NFR5 Observability: every release and timed run leaves a GitHub run log with counts and step results only; the owner can see the last successful release and timed run from GitHub.
- NFR6 Performance: after one warm-up request, the hosted smoke check loads a signed-in page five times and the median response time is under 3 seconds, measured from the GitHub runner. The first request after quiet hours (a cold start) is not counted. [review-01]
- NFR7 Verification: the existing local checks (`npm run verify:local`, 80/80/80 coverage) stay green; new code (SMTP login, 30-day sign-out, notice acceptance, hosted migration path) gets tests in the same change, including the fixed database list for new database rules; hosted integrations count as verified only after the hosted smoke check passes.
- NFR8 Operability: a short runbook in the repository explains, for a non-developer owner, how to approve a release, roll back, restore a paused database, re-enable a turned-off schedule, rotate a secret, and delete the hosted data at the end.

## Constraints

- Zero cost; free plans only (Vercel Hobby, Supabase Free, Gmail (free), GitHub Actions).
- One hosted site; owner approval in GitHub for every release; migrations before the app in the same run.
- Forward-only migration files; applied files are never edited.
- Invented data only, except each tester's own e-mail address [Q7]; the real and anonymised workbooks stay out.
- Hungarian user-facing copy, English identifiers; existing code style and security practices apply.

## Assumptions

- [assumption] About 20 testers keep daily e-mail well under 300 [Q1].
- [assumption] The daily timed run is enough activity to keep the Supabase Free project awake; to be confirmed in the first weeks.
- [assumption] Commits during the test phase keep the repository active, so GitHub does not turn off the schedules; if it does, NFR4.3 and the runbook cover re-enabling.
- [assumption] Some notices sent from the owner's free mailbox may land in spam or be refused by the receiving mail server; testers are told to check their spam folder, and the owner sends a test notice to each tester's provider before inviting them [Q3]. If delivery fails badly, the fallback is in-app notices only, decided by the owner.
- [assumption] Vercel Hobby is acceptable for a free, nonprofit, small test; this is revisited before any real use [Q5].
- [assumption] The owner creates the four accounts (Vercel, Supabase, Gmail, GitHub settings) personally; the assistant never enters credentials.

## Out of scope

- Real data, the real or anonymised workbook, and the one-off spreadsheet load on the hosted site. These are the next piece of work after this trial, together with backups and a real privacy notice for families; the owner confirmed the app's purpose is to replace the spreadsheet with real data (owner decision 2026-12-10).
- A custom domain, a school-domain sender address, paid plans, and a staging site.
- Real-use launch decisions (terms review, data protection review for real families).

## Open questions

- Exact hosted schedule times per mode, taken from the notice system's design (Functional or Infrastructure Design).
- How the hosted migration path records applied files (a table in the hosted database or Supabase's own migration history) (Infrastructure Design).
- Where the 30-day last-use time is kept (session cookie or database) (Functional Design).
- How the invented test set is loaded into the hosted database without pointing reset scripts at it (Functional Design).
