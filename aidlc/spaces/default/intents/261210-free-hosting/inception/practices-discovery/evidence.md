# Practices Discovery Evidence

> Lead: aidlc-pipeline-deploy-agent. Re-run on a brownfield project; baseline is the affirmed
> `aidlc/spaces/default/memory/team.md`. Scope `infra` has collaborators off, so no support-agent review ran;
> the lead draft went straight to the interview and was then integrated with the owner's answers. Method: reading and text search only; no tests, builds or
> deploys were run.

## What was inspected

| Source | What it shows | Effect on the draft |
|---|---|---|
| `git log --oneline -40` (HEAD `49cc950`) | Every change lands as one squash-merged pull request (`#6` to `#45`), with conventional prefixes (`feat`, `fix`, `test`, `ci`, `docs`, `chore`). Fix PRs carry their tests (#39, #43, #45 migration plus test file). The Ovis tábla units merged as #9 to #24. | Way of Working and Testing Posture unchanged; Ovis tábla noted as finished. |
| `.github/workflows/ci.yml` | Triggers: pull requests to `main`, push to `main`, weekly Monday 03:00 UTC, manual. Five parallel parts (checks, shuffled database, three browsers) behind the required `Validate` job. Push to `main` only records unsigned build evidence (SBOM, build archive with placeholder settings, checksums, 14-day retention). Actions pinned to commit SHAs, `contents: read` only. **No deploy job, no environments, no secrets used.** | Confirms nothing deploys today; new deploy and scheduled workflows must keep the same pinning and least-permission style. |
| `.github/workflows/independent-qa.yml` | Manual-only job that builds an isolated QA copy of the stack and app on a runner, then stops it. | Shows the team already runs a full stack inside GitHub Actions; not a hosting path. |
| `package.json` scripts | `verify:local` runs everything; `verify:security` includes `verify:no-deploy`; `db:migrate`, `timed:run -- --mode <daily\|friday_noon\|deliver>`, `db:first-super-admin`, `db:seed` exist. No deploy script. | The timed run is a ready command for a scheduled workflow. |
| `scripts/verification/scan-core.ts` (`scanNoDeploy`) | Fails the check when the repository contains `vercel deploy/promote/rollback` or `supabase db push / functions deploy / link`. | This guard must be changed in this work, together with the rule it enforces, or every deploy workflow will fail `Validate`. |
| `scripts/db/common.ts`, `scripts/db/migrate.ts` | `db:migrate` applies `supabase/migrations/` (81 files, latest `20261087_lockout_followups.sql`) in file-name order, skips applied files, stops if an applied file changed, and **refuses any `DATABASE_URL` that is not on this machine**. | Hosted migrations need a new, deliberate path (open point 3 in Deployment). |
| `supabase/config.toml` | Local stack only: `site_url` is `http://127.0.0.1:3000`, open sign-up off, `[auth.sessions] inactivity_timeout = "720h"` (30 days), local mail catcher, storage, edge functions and analytics off. No password-verification hook section any more (PR 45 moved the lockout into the app). | The config file sets the local stack; a hosted Supabase project is configured in its dashboard, so the 30-day setting does not carry over by itself. |
| `scripts/timed-run.ts` | Three modes; acts as the service; sends at most 50 e-mails per pass in batches of 10, no new batch after 2 minutes; output holds counts only; non-zero exit on a failed check or send. | Fits a scheduled workflow well: short, bounded, and its failure shows as a failed run. |
| `app/admin/adatvedelem/page.tsx` | Existing admin page for family removal and anonymisation, not a notice for testers. | The tester privacy notice is new work. |
| `.claude/scopes/aidlc-infra.md` | `skeleton: on`, `collaborators: off`. | Walking Skeleton section proposes a thin hosted slice. |

## Inferences

- **Branching**: trunk-based with squash-merged short-lived branches, enforced by branch protection and the required `Validate` check. Unchanged.
- **Deployment cadence today**: none. The tested git SHA is the only provenance claim. This work introduces the first deploy path.
- **Environment topology today**: one local stack per developer machine, plus throwaway stacks inside CI and the independent QA job. No hosted environment.
- **Rollback today**: not applicable. On Vercel, promoting the prior immutable deployment is the planned app rollback; the database has no rollback other than a new forward migration.
- **Note on CodeKB freshness**: `technology-stack.md` still lists the `password_verification_attempt` hook. The CodeKB was taken at commit `7646f32` (before PR 45 merged as `49cc950`); `supabase/config.toml` at HEAD has no hook. Current files are taken as authoritative.

## Facts to check during design (not settled by repository evidence)

These depend on the providers' current free-plan terms, which the repository cannot show. They are written as assumptions to verify against the providers' own documentation in Infrastructure Design:

- **30-day inactivity timeout on Supabase Free** `[assumption]`: hosted Supabase documents session limits (time-box, inactivity timeout) as a paid-plan feature, so the 30-day sign-out may not be available on Free. If not, the app may need its own inactivity check, or the requirement is relaxed for the test phase.
- **Supabase Free pausing** `[assumption]`: inactive Free projects are paused after about a week without activity; whether scheduled timed runs keep the project awake needs checking.
- **GitHub scheduled workflows** `[assumption]`: in a public repository they are disabled after 60 days without repository activity, and start times can be delayed at busy times. The `friday_noon` run may not fire exactly at noon.
- **Vercel Hobby terms** `[assumption]`: the Hobby plan is meant for personal, non-commercial use. Whether a free, nonprofit school community test fits is a judgement for the owner, not something to decide here.
- **Brevo free SMTP** `[assumption]`: has a daily sending limit; the timed run's cap of 50 per pass should stay well inside it, but the number of passes per day decides the real total.

## Interview decisions

The owner answered all five questions (`practices-discovery-questions.md`) and confirmed the summary ("Looks correct").

| # | Question | Owner's answer | Where it lands |
|---|---|---|---|
| Q1 | One hosted site or two? | A: one hosted copy only, no staging; changes go live only after the owner's approval. | Deployment |
| Q2 | Who approves a release, and how? | A: the owner alone, with the approve button of a protected GitHub environment. | Deployment; Mandated rule |
| Q3 | How do migrations reach the hosted database? | A: automatically, in the same approved GitHub release run, before the app deploy; the database password is kept in GitHub's secret store. | Deployment; Mandated rule |
| Q4 | What may be merged to `main` once testers use the site? | A: only finished work. | Way of Working; Forbidden rule |
| Q5 | Invented data only and zero cost as standing rules? | A: yes to both; free-tier limits such as pausing are accepted rather than upgrading. | Deployment; Forbidden rules |

## Effect on existing project rules (memory not edited here)

- `project.md` Forbidden, "NEVER enable executable deployment workflows before a deployable application and linked target project exist": this work creates the deployable app and the linked hosted projects, so the rule's condition will be met and the rule stays true. `npm run verify:no-deploy` (`scanNoDeploy` in `scripts/verification/scan-core.ts`) is changed in the same change that adds the deploy workflow, not before.
- `project.md` Mandated, "ALWAYS automatically deploy eligible changes to staging and require protected manual approval before immutable production promotion" and "ALWAYS apply the rule to deploy eligible changes to staging automatically only once a hosted site exists": with one hosted site and no staging (Q1), the staging part is replaced for the test phase by "every release, including its migrations, waits for the owner's GitHub approval, then goes to the one hosted site". The protected manual approval part still holds. The `project.md` Deployment learnings (Vercel immutable promotion with prior-deployment rollback; manual production approval) stay consistent.
- `project.md` Forbidden rules on the real workbook and real people's details in the repository are unchanged; the new Forbidden rule extends the same protection to the hosted site.

## Notes for later stages (not team practices)

Technical items the interview did not need to settle; they belong to Infrastructure Design and the deployment stages:

1. Change `verify:no-deploy` together with the deploy workflow, so `Validate` passes without bypassing the rule.
2. Build the hosted migration path: `db:migrate` refuses non-local databases (`scripts/db/common.ts`), so the approved release run needs a deliberate, secret-backed way to apply migrations before the Vercel deploy.
3. Check whether the 30-day inactivity sign-out is available on Supabase Free; if not, decide between an app-side check and a relaxed test-phase target.
4. Check how Supabase Free pausing interacts with the scheduled timed runs, and how the owner notices a pause.
5. Plan for GitHub disabling scheduled workflows after 60 days without repository activity, and for delayed start times (`friday_noon`).
6. Write the short privacy notice for testers (new; `app/admin/adatvedelem/page.tsx` is an admin removal page, not a notice).

## Sources

- `aidlc/spaces/default/codekb/waldorf-community-task-manager/business-overview.md`
- `aidlc/spaces/default/codekb/waldorf-community-task-manager/architecture.md`
- `aidlc/spaces/default/codekb/waldorf-community-task-manager/dependencies.md`
- `aidlc/spaces/default/codekb/waldorf-community-task-manager/code-quality-assessment.md`
- `aidlc/spaces/default/codekb/waldorf-community-task-manager/technology-stack.md`
- `aidlc/spaces/default/codekb/waldorf-community-task-manager/code-structure.md`
- `aidlc/spaces/default/memory/team.md`, `aidlc/spaces/default/memory/project.md`
- Initial description: `aidlc/spaces/default/intents/261210-free-hosting/project-description.json`
- Interview answers: `aidlc/spaces/default/intents/261210-free-hosting/inception/practices-discovery/practices-discovery-questions.md`
