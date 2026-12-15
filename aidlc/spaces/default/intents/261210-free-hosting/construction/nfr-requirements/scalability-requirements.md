# Scalability and Capacity Requirements: free hosting

## Sources

- Inception requirements: `inception/requirements-analysis/requirements.md` (NFR1 Cost, FR6.3, FR1)
- Technology stack: `aidlc/spaces/default/codekb/waldorf-community-task-manager/technology-stack.md` (PostgREST `max_rows = 1000`, mail pass limits)
- Owner answers: `inception/requirements-analysis/requirements-analysis-questions.md` (Q1: up to about 20 testers) and `construction/nfr-requirements/nfr-requirements-questions.md` (Q1 uptime check every 6 hours, Q3 error reporting)

## Load projection

| Measure | Projection for the test phase |
|---|---|
| Tester accounts | About 20, plus the owner and one invented smoke account |
| People signed in at the same time | Up to about 10 |
| Notice e-mails | Well under 300 a day (assumption from Q1, to be watched in the first weeks) |
| Scheduled GitHub runs | 3 timed-run modes, each scheduled twice for summer and winter time (one of the pair skips), plus 4 uptime checks a day |
| Database content | The invented test set plus about 20 tester accounts and their activity |

The site does not scale beyond this on purpose: it is a zero-cost test. Growth is not planned; reaching a free limit is accepted (NFR1).

## Capacity requirements (NFR1)

| ID | Requirement | Pass/fail check |
|---|---|---|
| NFR1.1 | Every service stays on its free plan: Vercel Hobby, Supabase Free, Gmail (free), GitHub Actions for a public repository, and the error-reporting service's free plan. No service is upgraded during the test phase; a reached limit is accepted. | Each provider's billing page shows a zero monthly charge and the free plan. |
| NFR1.2 | The hosted database stays under half of the free 500 MB (250 MB) after the invented test set is loaded, leaving room for test activity. | The owner reads the database size in the Supabase dashboard after the first load and records it in the release notes; above 250 MB, the invented set is trimmed before inviting testers. |
| NFR1.3 | Notice e-mails stay within Gmail's 500 a day. If Gmail refuses a message because the daily limit is reached, the existing retry and failure handling applies and the remaining notices go out on a later run (FR6.3). | Gmail's dashboard shows daily sends; a refused send is counted, not lost. |
| NFR1.4 | Error reports stay within the error-reporting service's free monthly quota. Repeated identical errors are grouped by the service; if the quota runs out, further reports are dropped until the next month and this is accepted. | The service's usage page shows usage within the free quota; reaching it does not break the app. |
| NFR1.5 | GitHub schedules run no more often than needed: the uptime check every 6 hours, the timed runs at their defined Budapest times only. | Workflow cron lines match these intervals. |
| NFR1.6 | Hosted queries keep the existing page limit (`max_rows = 1000`) and the teacher schedule paging (PR 43), so no single request reads the whole database. | Hosted Data API setting shows 1000 rows; the paging tests stay green. |
| NFR1.7 | Vercel's Hobby limits (bandwidth, function invocations and duration, deployments a day) are not a design driver for about 20 testers; the release runs at most a few times a day. | Vercel usage page stays well within the Hobby limits during the test. |

## Scaling triggers

There is no automatic scaling beyond what the free platforms do on their own. The owner decides, outside this work, when any of these happen:

- More than about 25 testers are wanted.
- Notice e-mails approach 250 a day.
- The database passes 400 MB.
- The error-reporting quota runs out two months in a row.

The decision options are: stay within the limit (accept), reduce use, or start a separate piece of work. Paid plans stay out of the test phase (project rule).
