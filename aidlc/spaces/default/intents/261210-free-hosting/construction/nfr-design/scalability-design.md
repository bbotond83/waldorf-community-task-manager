# Scalability Design: free hosting

## Sources

- NFR requirements: `construction/nfr-requirements/scalability-requirements.md` (NFR1), `performance-requirements.md`, `security-requirements.md`, `reliability-requirements.md`, `observability-requirements.md`, `tech-stack-decisions.md`
- Components: `construction/nfr-design/logical-components.md`

## Scaling approach

- **Stateless app:** the session lives in a signed cookie; any Vercel function instance can serve any request. Vercel starts and stops instances on its own; nothing is configured (NFR1.7).
- **No partitioning:** one small database; no sharding, replicas or queues.
- **No automatic scaling rules:** growth beyond the test is an owner decision (scaling triggers in `scalability-requirements.md`).

## Staying inside the free limits

| Limit | Design | Requirement |
|---|---|---|
| Every service on its free plan | No paid add-ons enabled; the runbook's setup checklist ticks the free plan for each provider | NFR1.1 |
| Database 500 MB | Owner reads the size after loading the invented set and records it in the release notes; above 250 MB the invented set is trimmed before inviting testers | NFR1.2 |
| Gmail 500 e-mails a day | Existing mail pass limits (at most 50 a pass); a refusal is counted as a failed send and retried by the existing logic on a later run | NFR1.3 |
| Sentry free quota | Errors only (no traces or replays); identical errors grouped by Sentry; per-key rate limit on the project (for example 100 an hour); reaching the quota drops reports until next month | NFR1.4 |
| GitHub schedules | Uptime check every 6 hours; timed runs only at their Budapest times (each mode has a summer and a winter line, one skips) | NFR1.5 |
| Query size | Hosted Data API row limit set to 1000, matching `max_rows`; teacher schedule paging kept | NFR1.6 |
| Vercel Hobby | Releases at most a few a day; no build on preview branches (previews off) | NFR1.7 |

## Concurrency

- Up to about 10 testers at the same time need no special handling: the database's existing lock order and named functions already handle "two people at once".
- Workflows do not compete: the release, each timed-run mode and the uptime check each have their own concurrency group (details in `reliability-design.md`).

## Capacity watch points

The owner checks these monthly from the provider dashboards, using the runbook: database size (NFR1.2), Gmail daily sends (NFR1.3), Sentry usage (NFR1.4) and Vercel usage (NFR1.7). Nothing is automated for this; the numbers are small and the dashboards are free.
