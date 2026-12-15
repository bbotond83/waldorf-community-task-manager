# Infrastructure Specification: free hosting

## Sources

- NFR design: `construction/nfr-design/` (logical-components, security, reliability, performance, scalability, observability designs; approved 2026-12-10, open finding R-08 carried here)
- NFR requirements and tech-stack decisions D1 to D8: `construction/nfr-requirements/`
- Owner answers: `construction/infrastructure-design/infrastructure-design-questions.md` (Q1 start empty, Q2 deliver hourly)
- Code read: `scripts/db/runner.ts` (applied-migration record with SHA-256 checksums in `migration_runner.applied_migrations`), `scripts/db/local-guard.ts` (seed and reset locked to the local stack), `scripts/db/first-super-admin.ts`, `scripts/timed-run.ts`, `supabase/config.toml`, `supabase/roles.sql`

The infra scope has no domain components or functional spec; the topology comes from `logical-components.md` (LC1 to LC9).

## Deployment

| Facet | Choice | Rationale |
|---|---|---|
| Compute model | Serverless: Next.js on Vercel Hobby, functions in `fra1` (Frankfurt), Node 24 | Free, no servers to run; same region as the database (NFR6.2, NFR1.7) |
| Build | On Vercel, from `vercel deploy --prod` run by the release workflow on the checked-out commit | Runtime secrets never reach the GitHub runner (security-design R-01) |
| Networking | Public HTTPS only: `<project>.vercel.app` for the app, the Supabase project address for the Data API and sign-in, Gmail SMTP on port 587 with STARTTLS, Sentry EU ingest through the app's own route | No private network exists on these free plans; every hop is TLS |
| Database access | App and timed runs: HTTPS Data API with keys. Release: Postgres through the Supabase session pooler (IPv4) | The direct database address is IPv6-only and GitHub runners lack IPv6 (D3) |
| Storage | Supabase Postgres 17 (500 MB) only; no file storage used | The app stores no files |
| Environments | One hosted environment (Production) plus the existing local stack | Team rule: one hosted site, no staging copy |
| Infrastructure as code | None. The owner sets up each provider in its web page by following the runbook's setup checklist. Workflows, `vercel.json` and `supabase/config.toml` live in the repository | The free plans offer no stable free provisioning API worth the extra moving parts; every setting is listed in the checklist so it can be recreated (NFR4.5) |
| Sizing | Free-plan defaults throughout; no paid add-ons | NFR1.1; about 20 testers |
| Vercel project settings | Git integration disconnected (no automatic deploys); Preview and Development have no values; Deployment Protection standard; function region `fra1`; Node 24 | FR2.8, NFR2.8 |
| GitHub environments | `hosted-release` (owner as required reviewer, `main` only) and `hosted-scheduled` (no reviewer, `main` only) | security-design.md |

## Infrastructure Services

| Service | Role | Configuration | Notes |
|---|---|---|---|
| Vercel Hobby | App hosting, CDN for static files | Project linked by `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` (variables); `X-Robots-Tag: noindex, nofollow` | Rollback: promote the previous deployment |
| Supabase Free, Frankfurt | Database and sign-in | Postgres 17; Data API exposes `public` only (not the local worker schemas); `max_rows` 1000; sign-ups off; password rule, refresh-token rotation and rate limits copied from `config.toml`; password-verification hook off; custom SMTP set to Gmail; site URL and redirect URLs set to the Vercel address | Pauses after 7 days of low activity; no backups |
| Supabase session pooler | Database connection for migrations | `DATABASE_URL` in `hosted-release` only; 10-minute migration step timeout | IPv4 |
| `migration_runner.applied_migrations` | Applied-migration record | File name, SHA-256 checksum, time applied; written only by the existing runner | A changed applied file stops the release |
| Gmail (free) | SMTP relay | `smtp.gmail.com:587` STARTTLS; sender is the owner's verified address (`SMTP_FROM`); 500 e-mails a day | Used by the app, the timed runs and Supabase's own password-reset mail |
| Sentry free, EU | Error reporting | One project; IP storage off; per-key rate limit 100 an hour; new-issue alert e-mail; source maps uploaded at build with `SENTRY_AUTH_TOKEN` | Tracing and replay off |
| GitHub Actions | Release, timed runs, uptime check | Public repository: minutes free; all actions pinned to commit SHAs | Schedules turn off after 60 days without repository activity |

## Data setup (owner answer Q1)

| Step | How | Guard |
|---|---|---|
| Schema | Every release applies pending migrations | Checksums; forward-only |
| First super admin | Hand-started workflow `hosted-first-admin` in `hosted-release` (needs approval) runs `npm run db:first-super-admin` with an invented organisation and the owner-given address as inputs | The command refuses when a super admin already exists; the address is a workflow input, never stored in the repository, and is masked in the log |
| Smoke and lockout accounts | The owner invites two invented accounts through the app's invitation flow and stores their logins in `hosted-release` | Invented addresses only (an inbox the owner controls) |
| Everything else | Owner and testers create it in the app | The hosted database starts empty; the local seed and reset stay locked to the local stack and are never pointed at it |

## Shared Infrastructure

Not applicable: the infra scope has a single unit of work. Resource sharing between components is listed in `logical-components.md` (Shared resources).

## Cost

| Service | Plan | Monthly cost |
|---|---|---|
| Vercel | Hobby | 0 |
| Supabase | Free | 0 |
| Gmail | Free | 0 |
| Sentry | Developer (free) | 0 |
| GitHub Actions | Public repository | 0 |

Reaching a limit is accepted rather than upgraded (team rule).
