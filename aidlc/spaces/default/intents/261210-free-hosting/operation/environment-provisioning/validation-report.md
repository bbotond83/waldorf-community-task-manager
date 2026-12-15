# Validation report: free hosting

## Sources

- `environment-inventory.md` (what exists).
- `construction/infrastructure-design/infrastructure-specification.md`, `construction/nfr-design/security-design.md` (what should exist).
- GitHub API read-backs on 2026-12-15 (environments, protection, names of secrets and variables).
- Project rule: a hosted integration is outstanding evidence until it is exercised against the real service.

## Checks that passed

| Check | Result |
|---|---|
| `hosted-release` needs the owner's approval before a job runs | Pass: required reviewer present (a user) |
| Both environments accept only `main` | Pass: branch policy `main` on both |
| `hosted-scheduled` has no reviewer | Pass, as designed |
| `main` requires a pull request, `Validate`, and an up-to-date branch | Pass: ruleset active, strict policy on |
| Every secret and variable name in the runbook table exists in its environment | Pass for the two environments and the repository variable |
| The release switch is off | Pass: `HOSTED_RELEASE_ENABLED` not set |
| Secrets are placed only in provider and GitHub stores | Pass for what was read back; the repository scans (secrets, privacy) passed on 2026-12-15 |
| Vercel project is not connected to Git | Pass: owner declined the connection during `link` |
| Security posture (secret placement, `SMTP_FROM` and `SMTP_USER` as secrets, service key only in two environments) | Pass against `security-design.md` placement table, by name |

## Outstanding evidence (not yet exercised against the real service)

| Item | Needed to close it |
|---|---|
| Values of secrets and variables are correct | First release and smoke check |
| Migrations apply to the hosted database over the session pooler with the Supabase certificate | First release |
| Vercel CLI 48.12.0 deploys with the token; Production-only variables reach the app | First release |
| Hosted smoke check (readiness, sign-in, lockout) | First release |
| One notice e-mail arrives through Gmail, and password-reset mail through Supabase | Hand-started "Timed run deliver"; owner checks the inbox |
| One scheduled timed run completes | Deployment Execution |
| First-admin workflow | Deployment Execution |
| Release guard against the real GitHub and Vercel APIs | First release |
| Supabase custom SMTP works with the Gmail app password | A password reset on the hosted site |
| Rollback by promoting the previous deployment | Rollback drill (not possible on the first release) |

## Verdict

Provider setup is complete as designed, with the mail-provider change recorded. No hosted check has been run, so none is claimed as passing.

## Assumptions & Open Questions

- [assumption] The owner's reports of settings in provider dashboards (Supabase, Vercel, Google) are accurate; they could not be read back from here.
- Open: the hosting code is not committed or merged. The release cannot run until it is merged and `HOSTED_RELEASE_ENABLED` is set (Deployment Execution).
