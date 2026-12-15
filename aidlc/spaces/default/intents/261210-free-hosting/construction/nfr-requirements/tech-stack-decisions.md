# Tech Stack Decisions: free hosting

## Sources

- Inception requirements: `inception/requirements-analysis/requirements.md` (FR1 hosted services, NFR1 cost, constraints)
- Existing stack: `aidlc/spaces/default/codekb/waldorf-community-task-manager/technology-stack.md`
- Owner answers: `inception/requirements-analysis/requirements-analysis-questions.md` (Q2 address, Q3 sender, Q5 Vercel Hobby) and `construction/nfr-requirements/nfr-requirements-questions.md` (Q1 uptime check, Q3 error reporting)
- Team practices: `aidlc/spaces/default/memory/team.md` (Deployment)

The hosting providers were chosen before this stage (team practices and FR1). This document records what each choice means for the build, the settings that follow from the NFRs, and the alternatives that were weighed. Provider limits quoted here were checked against the providers' documentation on 2026-12-10; Infrastructure Design rechecks any limit it depends on.

## Unchanged application stack

The app keeps its existing stack: TypeScript 5.9, Next.js 16.4.6, React 19.2.8, `@supabase/supabase-js` 2.117.3, zod 4.6.7 and nodemailer 10.2.1, on Node.js 24. No framework or language changes.

## Decisions

| # | Area | Decision | Rationale | Alternatives considered |
|---|---|---|---|---|
| D1 | App hosting | Vercel Hobby, one project, production only, functions in `fra1` (Frankfurt), Node.js 24 runtime. Git-triggered and preview deploys off; deploys come only from the release workflow with the Vercel CLI, pinned to an exact version. | Free; native Next.js support; Frankfurt keeps functions next to the database (NFR6.2). Owner accepted Hobby for the test (Q5). | Netlify free (Next.js support less direct for `proxy.ts` and server actions); a free container host (more setup, cold starts similar). |
| D2 | Database and sign-in | Supabase Free, one project, Frankfurt region, Postgres major version 17 to match the local stack. Sign-in settings copied from `supabase/config.toml` (NFR2.11) except the password-verification hook, which stays off. | Same platform as the local stack, so the migration files apply unchanged. | Neon free plus a separate sign-in service (the app's sign-in code would need rewriting). |
| D3 | Migrations from GitHub | The release run connects to the hosted database through Supabase's connection pooler in session mode, because the free plan's direct database address is IPv6-only and GitHub's hosted runners use IPv4. The applied-file record (FR2.6) is chosen in Infrastructure Design. | Lets the approved release run apply migrations before deploying (FR2.3). | Direct connection (not reachable from IPv4 runners); applying migrations by hand in the dashboard (breaks NFR2.3). |
| D4 | Notice e-mail | Gmail SMTP (free) through the existing nodemailer mailer, port 587 with STARTTLS required, login from secrets (FR6.1, FR6.2); Supabase's own password-reset e-mails use the same Gmail SMTP settings. | Free 500 e-mails a day; no code change beyond SMTP login and TLS. | Supabase's built-in mailer (not meant for real recipients, very low limit); another free SMTP service with lower limits. |
| D5 | Scheduled runs and uptime check | GitHub Actions scheduled workflows: the three timed-run modes (FR3) and a 6-hourly uptime check (NFR4.8), each job with its own timeout (NFR6.5 to NFR6.7) and only the secrets it needs (NFR2.6). Actions pinned to full commit SHAs. | Free for a public repository; failure e-mails come built in. | Vercel Cron (Hobby allows only daily jobs and gives fewer timing guarantees); Supabase `pg_cron` (would move the timed runs into the database and away from the existing `npm run timed:run` code). |
| D6 | Release control | A GitHub Actions release workflow on `main` after `Validate`, with a protected environment whose only required reviewer is the owner (FR2.2, NFR2.4), and concurrency control so one release deploys at a time (NFR4.12). | Matches the team's deployment practice; the approve button is the owner's single control. | Vercel's own git deploys (no approval step before migrations). |
| D7 | Error reporting | Sentry's free plan, a project in its EU data region, through `@sentry/nextjs` pinned to an exact version. Server and browser errors only: tracing and session replay off (NFR6.8); personal data sending off and a scrubbing step before send (NFR3.4); IP storage off; browser reports sent through a same-site tunnel route of the app so the content security policy stays strict (NFR2.14); each report tagged with the deployed git SHA (NFR5.4). The upload token for readable stack traces lives only in GitHub's release environment (NFR2.1); source maps are uploaded to Sentry and not served publicly. | Owner chose error reporting (Q3); Sentry has a free plan, an EU region and first-party Next.js support. Reaching its free quota is accepted (NFR1.4). | No error reporting, relying on Vercel's short logs (rejected by the owner, Q3); a self-made error table in the app's database (adds database rules and admin screens to build and test); other free error services (fewer Next.js integrations or no EU region). |
| D8 | Search engine visibility | A `noindex` signal on every page of the hosted site (NFR2.15). | The site is a private test on a public address. | Vercel password protection for production (a paid feature). |

## Accounts the owner creates

Vercel, Supabase, Gmail and Sentry accounts, and the GitHub environment settings. The owner creates them personally; the assistant never enters credentials (requirements.md, Assumptions).

## Decisions left to later stages

- How the hosted database records applied migration files (Infrastructure Design).
- Exact schedule times per timed-run mode in UTC (Infrastructure Design).
- Whether the release builds the app on the GitHub runner and uploads the result, or lets Vercel build it from the uploaded source (Infrastructure Design); either way, hosted keys stay in the Production environment only (NFR2.8).
