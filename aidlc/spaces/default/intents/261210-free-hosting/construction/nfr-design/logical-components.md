# Logical Components: free hosting

## Sources

- NFR requirements: `construction/nfr-requirements/performance-requirements.md`, `security-requirements.md`, `scalability-requirements.md`, `reliability-requirements.md`, `observability-requirements.md`, `tech-stack-decisions.md`
- Owner answers: `construction/nfr-design/nfr-design-questions.md`
- Code read: `src/runtime/config.ts`, `src/runtime/composition.ts`, `src/identity/service.ts`, `app/api/readiness/route.ts`, `scripts/timed-run.ts`, `next.config.ts`, `proxy.ts`

Functional Design does not run in the infra scope; the components below come from the NFR requirements and the existing code.

## Component inventory

| ID | Component | Runs on | Holds | NFRs it carries |
|---|---|---|---|---|
| LC1 | Web app (Next.js, server functions and static files) | Vercel Hobby, Production only, functions in `fra1` | No data; signed session cookie in the browser | NFR2.2, NFR2.12, NFR2.14, NFR2.15, NFR4.9, NFR4.13, NFR4.14, NFR6.1 to NFR6.4, NFR6.8 |
| LC2 | Hosted database and sign-in service | Supabase Free, Frankfurt | All hosted data, tester accounts, applied-migration record | NFR1.2, NFR1.6, NFR2.3, NFR2.10, NFR2.11, NFR4.1, NFR4.5 |
| LC3 | Mail relay | Gmail SMTP (free) | Tester addresses and sent notices | NFR1.3, NFR6.4 |
| LC4 | Error reporting | Sentry free plan, EU region | Scrubbed error reports, tagged with release SHA | NFR1.4, NFR3.4, NFR3.5, NFR5.4, NFR5.5 |
| LC5 | Release workflow | GitHub Actions, environment `hosted-release` | Release logs (counts and step results) | NFR2.4, NFR2.9, NFR4.4, NFR4.11, NFR4.12, NFR6.6, NFR7.3 |
| LC6 | Timed-run workflows (`daily`, `friday_noon`, `deliver`) | GitHub Actions, environment `hosted-scheduled` | Run logs (counts only) | NFR4.2, NFR4.3, NFR4.12, NFR6.5, NFR1.5 |
| LC7 | Uptime check workflow | GitHub Actions, no environment, no secrets | Check logs (pass or fail, response time) | NFR4.6 to NFR4.8, NFR6.3, NFR6.7 |
| LC8 | Secret stores | GitHub environments, Vercel Production settings, provider dashboards | Every credential, one copy per consumer | NFR2.1, NFR2.6, NFR2.7, NFR2.8 |
| LC9 | Runbook | Repository (`docs/`) | Procedures only, no secrets or real names | NFR8.1, NFR8.2, NFR4.10 |

Observability across components: run logs NFR5.1, last-success views NFR5.2, 90-day retention NFR5.3 and NFR3.6, error reports NFR5.4, new-error e-mails NFR5.5, failure e-mails NFR5.6, no tester data in reports NFR5.7 (details in `observability-design.md`).

## Interactions

```mermaid
flowchart LR
  Tester["Tester browser"] -->|HTTPS| LC1["LC1 Web app (Vercel fra1)"]
  LC1 -->|server-only key| LC2["LC2 Database and sign-in (Supabase Frankfurt)"]
  LC1 -->|SMTP TLS| LC3["LC3 Mail relay (Gmail)"]
  LC2 -->|password-reset mail| LC3
  Tester -->|error reports via same-site route| LC1
  LC1 -->|fixed address| LC4["LC4 Error reporting (Sentry EU)"]
  LC5["LC5 Release workflow"] -->|migrations via pooler| LC2
  LC5 -->|deploy| LC1
  LC6["LC6 Timed runs"] -->|service key| LC2
  LC6 -->|SMTP TLS| LC3
  LC7["LC7 Uptime check"] -->|readiness, no secret| LC1
```

<!-- Text fallback: Testers use the web app on Vercel. The app talks to the Supabase database and sign-in with a key only the server holds, and sends mail through Gmail; Supabase also sends password-reset mail through Gmail. Browser error reports go through a same-site route of the app, which forwards them to a fixed Sentry EU address. The release workflow applies migrations to Supabase through the pooler and then deploys the app. The timed-run workflows reach Supabase with the service key and send mail through Gmail. The uptime check calls the app's readiness address and holds no secret. -->

## Failure domains and blast radius

| Failure | Blast radius | Isolation |
|---|---|---|
| LC2 paused or down | Whole site unusable; timed runs fail | App shows the Hungarian "temporarily unavailable" page (NFR4.13); uptime check and timed runs fail and e-mail the owner |
| LC3 refuses or is down | Notices and invitations delayed | Existing retry; nothing else affected (NFR1.3) |
| LC4 down or quota spent | Error reports lost | App ignores report failures (NFR4.14) |
| LC5 migration fails | Release stops before deploy | Live app keeps working thanks to compatible migrations (NFR4.4) |
| LC5 deploy is bad | Site broken until rollback | Previous deployment promoted (NFR4.11) |
| LC6 schedule delayed or turned off | Notices late | Idempotent runs and 3-hour window (NFR4.2); owner re-enables (NFR4.3) |
| A GitHub environment secret leaks | `hosted-scheduled`: service key and SMTP login. `hosted-release`: database login, Sentry upload token and, through `VERCEL_TOKEN`, every Vercel Production value | Secrets split per consumer (NFR2.6); token expiry and rotation runbook (NFR2.7); owner-only approval and `main`-only trigger checks guard `hosted-release` |

## Shared resources

- LC2 is shared by LC1, LC5 and LC6. Only LC5 changes the schema; LC1 and LC6 change data only through named functions.
- LC3 is shared by LC1, LC2 and LC6 under one 300-a-day limit (NFR1.3).
- No other resource is shared; each workflow has its own concurrency group (NFR4.12).
