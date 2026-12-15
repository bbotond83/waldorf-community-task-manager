# CD configuration: free hosting

## Sources

- `construction/ci-pipeline/ci-config.md` and `quality-gates.md` (checks before merge).
- `construction/infrastructure-design/infrastructure-specification.md` and `cicd-pipeline.md` (design).
- `.github/workflows/hosted-*.yml` and `timed-*.yml` (the workflows as built), `docs/hosting-runbook.md` (setup).
- `deployment-pipeline-questions.md` (Q1 = A).

## Workflows

The files are written and not yet committed. They stay off until the repository variable `HOSTED_RELEASE_ENABLED` is
`true` (the first-admin workflow is hand-started and approval-gated instead).

| Workflow | Starts | GitHub environment |
|---|---|---|
| `hosted-release` | After `CI` succeeds on `main`, or by hand on `main` | `hosted-release` (owner approves) |
| `hosted-first-admin` | By hand, once | `hosted-release` |
| `timed-daily`, `timed-friday-noon`, `timed-deliver` | Schedule, or by hand | `hosted-scheduled` |
| `hosted-uptime` | Every 6 hours, or by hand | None |

## Release steps

| Step | Gate | Time limit |
|---|---|---|
| Guard: switch on, trigger valid, commit validated | Otherwise the run ends with nothing changed | 5 min |
| Approval | The owner approves `hosted-release` | GitHub default |
| Refuse a commit not on `main` or older than the deployed one | Otherwise stop | 2 min |
| Apply database migrations | A failure stops before the deploy | 10 min |
| Deploy to Vercel production (CLI 48.12.0) | A build failure leaves the old version live | 15 min |
| Check the latest migration is applied | Otherwise the run fails | 2 min |
| Hosted smoke check | Otherwise the run fails and GitHub e-mails the owner | 5 min |

Releases never overlap and a running release is never cancelled. GitHub keeps only the newest waiting release.

## Environment promotion

| From | To | Gate |
|---|---|---|
| Branch | `main` | Pull request with `Validate` passing |
| `main` | Hosted site (production) | Release guard and the owner's approval |

There is no staging copy.

## Secrets

Placement per workflow is in `docs/hosting-runbook.md`, section 1. No secret is in the repository.

## Differences from the design

- The release listens for the workflow named `CI` (its required job is `Validate`).
- Error reporting (Sentry) and the privacy notice page belong to Piece 2; the smoke check skips that page for now.
