# Reliability, Verification and Operability Requirements: free hosting

## Sources

- Inception requirements: `inception/requirements-analysis/requirements.md` (NFR4 Reliability, NFR7 Verification, NFR8 Operability, FR2, FR3, FR8.5, FR9)
- Technology stack: `aidlc/spaces/default/codekb/waldorf-community-task-manager/technology-stack.md`
- Owner answers for this stage: `construction/nfr-requirements/nfr-requirements-questions.md` (Q1 uptime check every 6 hours with a 95% target, Q2 same-day recovery)
- Code read: `app/api/readiness/route.ts`

## Availability target (SLO)

The free plans give no uptime promise, so the target is set for what the owner can see and fix.

| ID | Requirement | Pass/fail check |
|---|---|---|
| NFR4.6 | Availability SLI: the share of scheduled uptime checks that pass. A check passes when the hosted readiness address answers within 10 seconds with a ready status that includes a successful database query. | Uptime check job result per run. |
| NFR4.7 | Availability SLO: at least 95% of uptime checks pass over a rolling 30-day window (about 120 checks; at most 6 failures, roughly 1.5 days of outage). | The owner can count failed checks on the GitHub Actions page for the uptime workflow. |
| NFR4.8 | The uptime check runs every 6 hours and fails as soon as one check fails, so GitHub e-mails the owner well before the 30-day target is at risk. | Workflow schedule and failure behaviour as stated. |
| NFR4.9 | The readiness address used by the check confirms the database answers. If the current readiness address (`app/api/readiness/route.ts`) only checks configuration, it is extended, or a separate address is added, so a paused or unreachable database makes the check fail. Its answer holds a status only, no data or server text. | Test: with the database stopped, the readiness answer is not ready and the check fails. |

## Recovery target

| ID | Requirement | Pass/fail check |
|---|---|---|
| NFR4.10 | An outage the owner can fix (a paused database, a bad release, a turned-off schedule) is fixed the same day it is noticed during waking hours, best effort, by following the runbook (NFR8). This is a goal, not a promise to testers. | Each runbook procedure can be completed by the owner in under an hour in a dry run. |
| NFR4.11 | A bad release is rolled back by promoting the previous Vercel deployment (FR2.7); this works because every migration keeps the previous app working (FR2.10). | Runbook rollback dry run on the first release. |

## Fault tolerance

| ID | Requirement | Pass/fail check |
|---|---|---|
| NFR4.1 | The daily timed run and the 6-hourly uptime check both touch the database, so the free project does not pause from inactivity during normal use. If it pauses, the owner restores it with no data loss. | No pause e-mail during the first weeks; if one arrives, the restore procedure works. |
| NFR4.2 | Timed runs tolerate GitHub schedule delays of several hours: each mode counts as on time within 3 hours of its Budapest time (FR3.5), still completes correctly when later (FR3.2), and never runs before its Budapest time (FR3.1). | Tests for the time-window skip logic; run logs show actual start time. |
| NFR4.3 | The owner is told when a scheduled workflow fails or is turned off (GitHub's notices). Because GitHub sends scheduled-run failure notices to the person who last changed the schedule, the owner is that person, and the runbook says so. Scheduled runs do not count as repository activity, so a schedule turned off after 60 days without commits is re-enabled through the runbook. | Owner receives a failure e-mail from a deliberately failed manual run during setup. |
| NFR4.4 | A failed migration stops the release before the app deploy; the live app keeps working against the database (FR2.10). | Release workflow test with a failing migration in a disposable database: the deploy step does not run. |
| NFR4.5 | The free plan has no backups. If the database is lost, it is rebuilt from the migration files and the invented test set, and testers are invited again. A paused project is restored before Supabase's restore window ends (shown in the pause e-mail). | Runbook rebuild procedure exists and is dry-run once against a disposable database. |
| NFR4.12 | Only one release deploys at a time; approving the newest waiting release cancels older waiting runs, and a run older than the deployed commit refuses to deploy (FR2.9). Timed runs of the same mode never overlap: a second run of a mode waits for the first. | Workflow concurrency settings as stated; tests for the "older than deployed" refusal. |
| NFR4.13 | While the free database is paused or unreachable, testers see the Hungarian "temporarily unavailable" page instead of an error (FR8.5). | Browser test with the database stopped. |
| NFR4.14 | A failure to send an error report never breaks a page or a request; reporting failures are ignored silently by the app. | Test: with the reporting address unreachable, the critical flow still passes. |

## Verification (NFR7)

| ID | Requirement | Pass/fail check |
|---|---|---|
| NFR7.1 | `npm run verify:local` and the 80/80/80 coverage thresholds stay green on every pull request. | `Validate` passes. |
| NFR7.2 | New code (SMTP login, 30-day sign-out, notice acceptance, hosted migration path, readiness database check, error reporting setup, time-window skip logic) gets tests in the same change; new database rules get the fixed list of must-have tests. | Pull request review against the team checklist; coverage stays at or above 80%. |
| NFR7.3 | Hosted integrations count as verified only after the hosted smoke check passes against the hosted site (FR9.1), and, for the first release, after the owner's check of one notice e-mail through Gmail and one scheduled timed run (FR9.2). One deliberately raised test error reaching the error-reporting service is added to that first-release check. | First-release checklist signed off by the owner. |

## Operability (NFR8)

| ID | Requirement | Pass/fail check |
|---|---|---|
| NFR8.1 | A short runbook in the repository explains, for a non-developer owner: approve a release; roll back; restore a paused database; rebuild a lost database; re-enable a turned-off schedule; run a timed run by hand; rotate each secret; read an error report; and delete all hosted data at the end. | Runbook has a section for each item. |
| NFR8.2 | Each runbook procedure uses the providers' web pages or one copy-paste command, and says how to confirm it worked. | Owner dry run of rollback, restore and re-enable during the first weeks. |

## Related observability requirements

The SLO above is measured with the observability requirements NFR5.1 to NFR5.7 in `observability-requirements.md` (run logs, last successful run, uptime check results, error reports and alerts).
