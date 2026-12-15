# Monitoring Design: free hosting

## Sources

- NFR design: `construction/nfr-design/observability-design.md`, `reliability-design.md`, `scalability-design.md`, `security-design.md`
- Pipeline: `construction/infrastructure-design/cicd-pipeline.md`

## Metrics & KPIs

| Metric | Source | Threshold | Why it matters |
|---|---|---|---|
| Uptime check result | `hosted-uptime` run list | Any failure alerts; 95% passing over 30 days | Availability SLO (NFR4.7) |
| Page median (smoke) | Release run output | Under 3 s | Speed target (NFR6.1) |
| Timed-run outcome and start time | Timed-run logs (`timed_run_done ... sent= failed=`) | Any failure alerts; start within 3 hours of Budapest time | Notices arrive (NFR4.2) |
| Failed sends | Timed-run logs (`failed=` count) | Above 0 on two runs in a row: check Gmail | Gmail limit or refusal (NFR1.3) |
| New error kinds | Sentry issues | Any new issue alerts | App health (NFR5.4) |
| Database size | Supabase dashboard, monthly | Above 250 MB: act | Free limit 500 MB (NFR1.2) |
| Daily e-mails | Gmail sent folder, monthly | Near 500 a day: act | Free limit (NFR1.3) |
| Sentry usage | Sentry dashboard, monthly | Near quota | Reports dropped beyond it (NFR1.4) |
| Vercel usage | Vercel dashboard, monthly | Near Hobby limits | NFR1.7 |

## Alerts

| Alert | Condition | Severity | Routes to |
|---|---|---|---|
| Release failed | Any release step fails | High | GitHub e-mail to the owner |
| Timed run failed | A timed run exits non-zero | Medium | GitHub e-mail to the owner (last editor of the schedule lines) |
| Site not ready | One uptime check fails | High | GitHub e-mail to the owner |
| New error kind | First occurrence of a Sentry issue | Medium | Sentry e-mail to the owner |
| Database paused | Supabase pause e-mail | High | Supabase e-mail to the owner |
| Schedules turned off | GitHub notice after 60 days without activity | Medium | GitHub e-mail to the owner |

Every alert has a runbook section; there is no escalation beyond the owner.

**Schedules turned off (runbook step):** GitHub turns off every scheduled workflow after 60 days without repository activity. That would stop the timed runs, the hourly deliver and the uptime check together. No code change is needed to recover:

1. Open the repository's Actions tab.
2. For each of `timed-daily`, `timed-friday-noon`, `timed-deliver` and `hosted-uptime`, choose the workflow and click "Enable workflow".
3. Start `timed-deliver` and `hosted-uptime` once by hand ("Run workflow"), and confirm both pass.

The runbook also reminds the owner that any merge to `main` counts as activity. No automatic keep-alive commit is added: it would put bot commits on `main` for little gain during a short test phase.

## SLIs / SLOs

| SLI | SLO target | Measurement window |
|---|---|---|
| Uptime checks passing (readiness with database query) | 95% (at most 6 failures) | 30 days, 4 checks a day |
| Timed runs starting within 3 hours of their Budapest time | Best effort, no numeric target | Per run |
| Smoke page median | Under 3 s | Per release |

## Logs & Tracing

| Source | Holds | Retention | Access |
|---|---|---|---|
| GitHub Actions logs and job summaries | Counts, step results, timings; no personal data | 90 days | Public (public repository) |
| Vercel runtime logs | Request lines with IP addresses | About 1 hour on Hobby | Owner |
| Sentry | Scrubbed errors tagged with release SHA, `hosted` environment and Vercel request id | Free-plan default | Owner |
| Supabase logs | Database and sign-in logs | Free-plan default | Owner |

- No log shipping or aggregation: each source is read in its own page, using the runbook.
- No distributed tracing.
- No dashboards. The owner's views are the GitHub Actions page (filtered per workflow), Sentry's issue list and the provider usage pages.
