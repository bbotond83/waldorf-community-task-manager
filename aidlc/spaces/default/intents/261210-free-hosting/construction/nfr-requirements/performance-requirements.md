# Performance Requirements: free hosting

## Sources

- Inception requirements: `inception/requirements-analysis/requirements.md` (NFR6 Performance, FR3.5, FR9)
- Technology stack: `aidlc/spaces/default/codekb/waldorf-community-task-manager/technology-stack.md` (sign-in client timeout 8 s, timed-run mail pass limits)
- Owner answers for this stage: `construction/nfr-requirements/nfr-requirements-questions.md`

## Context

About 20 testers use the site lightly. The free plans have cold starts: the first request after quiet hours wakes the app's server functions and can be slow. The targets below measure normal use, not cold starts, and are measured from the GitHub runner so they need no paid monitoring.

## Response time targets (NFR6)

| ID | Requirement | Pass/fail check |
|---|---|---|
| NFR6.1 | After one warm-up request, the hosted smoke check loads a signed-in page five times; the median response time is under 3 seconds. The warm-up request is not counted. | Smoke check step prints the five times and the median; the step fails when the median is 3 seconds or more. |
| NFR6.2 | The app's server functions run in Vercel's Frankfurt region (`fra1`), next to the Supabase Frankfurt database, so each database call stays within one region. | Vercel project settings show the function region; NFR Design confirms the setting. |
| NFR6.3 | The readiness address answers within 10 seconds, including any database check; the uptime check treats a slower answer as a failure. | Uptime check uses a 10-second timeout. |
| NFR6.4 | Calls from the app to the Supabase sign-in service keep the existing 8-second client timeout (`SERVICE_TIMEOUT_MS`); calls to Gmail SMTP time out within 30 seconds so a stuck mail server cannot hang a timed run. | Existing timeout test stays green; mailer configuration shows a 30-second connection and send timeout. |

## Job duration limits

| ID | Requirement | Pass/fail check |
|---|---|---|
| NFR6.5 | A scheduled timed run (`daily`, `friday_noon`, `deliver`) finishes within 15 minutes; the workflow job has a 15-minute timeout. The mail pass keeps its existing limits (batches of 10, at most 50 per pass, no new batch after 2 minutes). | Job timeout set to 15 minutes; run logs show completion times well under it. |
| NFR6.6 | The release run's migration step has a 10-minute timeout, the deploy step a 15-minute timeout, and the smoke check a 5-minute timeout. A timeout fails the run (and, for the migration step, stops the deploy, FR2.4). | Workflow step timeouts set as stated. |
| NFR6.7 | The uptime check job finishes within 2 minutes. | Job timeout set to 2 minutes. |

## Resource limits

| ID | Requirement | Pass/fail check |
|---|---|---|
| NFR6.8 | Error reporting does not slow pages: it sends reports in the background and does not record performance traces or session replays. | SDK configuration has tracing and replay off; NFR6.1 still passes with the SDK installed. |

## Not targeted

- Cold-start time is not targeted on the free plans (NFR6 excludes it).
- No load test is run; about 20 testers do not justify one (see `scalability-requirements.md`).
