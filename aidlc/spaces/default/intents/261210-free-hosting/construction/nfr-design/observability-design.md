# Observability Design: free hosting

## Sources

- NFR requirements: `construction/nfr-requirements/observability-requirements.md` (NFR5), `reliability-requirements.md`, `security-requirements.md`, `performance-requirements.md`, `scalability-requirements.md`, `tech-stack-decisions.md`
- Components: `construction/nfr-design/logical-components.md`
- Code read: `scripts/timed-run.ts` (counts-only `key=value` log lines)

## Logging design (NFR5.1 to NFR5.3)

- **Format:** every workflow script writes one-line `key=value` records in the style the timed run already uses (for example `timed_run_done mode=daily sent=12 failed=0`). Steps also write a short counts-only summary to the GitHub job summary.
- **Never logged:** addresses, names, titles, database or server text, secrets.
- **Separate workflows:** release, each timed-run mode and the uptime check are separate named workflows, so the GitHub Actions page filter shows the last successful run of each (NFR5.2).
- **Retention:** GitHub's default 90 days (NFR5.3).

## Error reporting design (NFR5.4, NFR5.5, NFR5.7)

| Setting | Value |
|---|---|
| Service | Sentry free plan, EU region (D7) |
| Captured | Server errors (Vercel functions) and browser errors; no traces, profiling or replays |
| Release tag | The deployed git SHA, set at build time |
| Environment tag | `hosted` (local runs send nothing; reporting is off when `SENTRY_DSN` is unset) |
| Correlation | Vercel's request id is added as a tag, so a report can be matched to Vercel's short logs if checked soon |
| Scrubbing | As in `security-design.md`: no e-mail addresses, cookies, bodies, query strings, user fields or IP addresses |
| Alert | Sentry's "new issue" alert e-mails the owner the first time a kind of error appears; repeats are grouped (NFR5.5) |
| Who was affected | Not recorded; the tester tells the owner, or the owner checks the app's admin screens (NFR5.7) |

## Alerting design (NFR5.6)

| Signal | Alert | Threshold |
|---|---|---|
| Release run fails | GitHub e-mail to the owner | Any failure |
| Timed run fails | GitHub e-mail to the owner (last editor of the schedule) | Any failure |
| Uptime check fails | GitHub e-mail to the owner | Any single failed check, far below the 95% SLO breach of 7 failures in 30 days |
| New kind of error | Sentry e-mail to the owner | First occurrence |

There is no escalation path beyond the owner; the runbook says what to do for each alert.

## SLI and SLO tracking

| SLI | Source | Tracking |
|---|---|---|
| Availability | Uptime workflow run list | Owner counts failed runs over 30 days (runbook section) against 95% |
| Timed-run punctuality | Timed-run logs (actual start time) | Read when a tester reports a late notice |
| Page speed | Release smoke check output (five times and median) | Every release, fails at 3 s or more |

## Dashboards

None built. The owner's views are the GitHub Actions page and Sentry's issue list; the runbook explains both.

## Distributed tracing

Not used: one app, one database, about 20 testers, and traces would consume the free Sentry quota.
