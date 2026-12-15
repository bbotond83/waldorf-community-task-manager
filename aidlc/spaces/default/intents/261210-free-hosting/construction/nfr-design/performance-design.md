# Performance Design: free hosting

## Sources

- NFR requirements: `construction/nfr-requirements/performance-requirements.md` (NFR6), `scalability-requirements.md`, `reliability-requirements.md`, `security-requirements.md`, `observability-requirements.md`, `tech-stack-decisions.md`
- Components: `construction/nfr-design/logical-components.md`
- Code read: `scripts/timed-run.ts` (mail pass limits), `src/identity/service.ts` (8-second timeout)

## Latency budget (NFR6.1, NFR6.2)

About 20 testers do not justify a cache layer. The budget is met by keeping every hop short:

| Hop | Design | Target share of 3 s median |
|---|---|---|
| Browser to Vercel | Static files from Vercel's edge; pages rendered by functions in `fra1` | under 0.5 s |
| Function to Supabase | Same region (Frankfurt); calls over HTTPS to the Data API and sign-in service | under 1 s total per page |
| Rendering | Existing server components; paged lists (teacher schedule, PR 43) | under 1 s |

- No application cache and no CDN caching of signed-in pages: data must be current for each tester, and the volume is tiny.
- No connection pool is configured: the app reaches the database over HTTP through the Data API, not with direct database connections. Only the release workflow opens a database connection, through the pooler in session mode (D3).

## Measuring the median (NFR6.1)

The smoke check step in the release run:

1. Signs in with the invented smoke account.
2. Loads one signed-in page once as a warm-up and discards the time.
3. Loads the same page five times in a row, records each total response time, and prints the five times and the median.
4. Fails when the median is 3 seconds or more.

The first request after quiet hours (cold start) is the warm-up and is never counted.

## Timeouts (NFR6.3 to NFR6.7)

| Where | Timeout |
|---|---|
| Uptime check request to the readiness address | 10 s (NFR6.3) |
| Readiness address's own database query | 5 s, so the route answers within 10 s |
| App calls to the sign-in service | 8 s, unchanged (NFR6.4) |
| SMTP connection, greeting and send | 30 s each (NFR6.4) |
| Timed-run job | 15 min; mail pass keeps its limits (batches of 10, at most 50 a pass, no new batch after 2 minutes) (NFR6.5) |
| Release: migration step / deploy step / smoke check | 10 min / 15 min / 5 min (NFR6.6) |
| Uptime check job | 2 min (NFR6.7) |

## Error reporting overhead (NFR6.8)

- Tracing, profiling and session replay are off; the SDK only captures errors.
- Browser reports are sent in the background through the same-site route; a page never waits for a report.
- The smoke median (NFR6.1) is measured with the SDK installed, so any overhead is inside the budget.

## Not designed

- No load test and no performance trace collection, matching the requirements.
