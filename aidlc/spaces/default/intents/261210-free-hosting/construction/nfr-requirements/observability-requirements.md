# Observability Requirements: free hosting

## Sources

- Inception requirements: `inception/requirements-analysis/requirements.md` (NFR5 Observability, NFR3.1, FR3.3)
- Technology stack: `aidlc/spaces/default/codekb/waldorf-community-task-manager/technology-stack.md`
- Owner answers for this stage: `construction/nfr-requirements/nfr-requirements-questions.md` (Q1 uptime check, Q3 error reporting, Q4 90-day log retention)

## What the owner can see

There is no paid monitoring. The owner watches three places: the GitHub Actions page (releases, timed runs, uptime checks), the error-reporting service's issue list, and, right after a report, Vercel's short server logs.

## Requirements (NFR5)

| ID | Requirement | Pass/fail check |
|---|---|---|
| NFR5.1 | Every release, timed run and uptime check leaves a GitHub run log with counts and step results only: no address, name, title, database text or secret. | Sample of logs from the first release and first week of timed runs passes a manual privacy read. |
| NFR5.2 | The owner can see the last successful release, the last successful run of each timed-run mode, and the last uptime check from the GitHub Actions page, filtered by workflow. | Each concern is its own named workflow (or job) so the page filter shows it. |
| NFR5.3 | Run logs are kept for GitHub's default 90 days (owner answer Q4). | Repository Actions settings show 90 days. |
| NFR5.4 | Server and browser errors on the hosted site are sent to the free error-reporting service, with personal details removed (NFR3.4) and stored in an EU region (NFR3.5). Each report carries the release's git SHA so an error can be tied to a release. | A test error raised on the hosted site appears in the service with the deployed SHA and without personal details. |
| NFR5.5 | The error-reporting service e-mails the owner when a new kind of error first appears; repeats of the same error are grouped and do not send a new e-mail each time. | Service alert rule set to "new issue" with the owner's address as recipient; set up from the service's own settings, not stored in the repository. |
| NFR5.6 | The owner is e-mailed by GitHub when a release, timed run or uptime check fails (NFR4.3, NFR4.8). Any single failure alerts, which is well below the 95% availability target (NFR4.7), leaving time to act. | A deliberately failed manual run during setup produces a GitHub e-mail. |
| NFR5.7 | Error reports and run logs hold no tester-identifying data; when the owner needs to know who was affected, the tester tells the owner, or the owner looks it up in the app's own admin screens. | Review of the error report and log content during the first-release check. |

## SLI and SLO definitions

| SLI | How it is measured | SLO |
|---|---|---|
| Availability | Passing uptime checks / all uptime checks, over a rolling 30 days (NFR4.6) | At least 95% (NFR4.7) |
| Timed-run punctuality | Runs of each mode that start within 3 hours after their Budapest time / all runs of that mode, over a rolling 30 days (FR3.5) | Tracked from the run logs; no fixed SLO for the test phase, because GitHub schedule delays are outside the owner's control |
| Page speed | Median of five signed-in page loads after a warm-up, at each release (NFR6.1) | Under 3 seconds at every release |

## Dashboards

No dashboard is built. The GitHub Actions page and the error-reporting service's issue list are the owner's views; the runbook (NFR8.1) explains how to read both.

## Not included

- Distributed tracing and performance traces: not needed for about 20 testers, and they would use up the free error-reporting quota (NFR6.8).
- Keeping Vercel's server logs longer: not possible on the free plan; error reports (NFR5.4) cover the need.
