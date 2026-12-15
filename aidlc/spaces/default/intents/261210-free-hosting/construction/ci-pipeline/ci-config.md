# CI configuration: free hosting

## Sources

- `construction/code-generation/code-summary.md` (what the hosting code added).
- `construction/infrastructure-design/cicd-pipeline.md` (the designed workflows).
- `.github/workflows/ci.yml` and `scripts/verification/run-local-verification.ts` (the existing pipeline).
- `ci-pipeline-questions.md` (Q1 = A, Q2 = A).
- Build and Test is not part of this scope (`infra`), so there is no build-and-test summary or test-results file.

## Pipeline

| Item | Setting |
|---|---|
| Tool | GitHub Actions, `.github/workflows/ci.yml` (workflow `CI`) |
| Branch strategy | Trunk-based; short-lived branches; squash-merge to `main` through a pull request |
| Triggers | Pull request to `main`, push to `main` (skips `aidlc/`-only changes), weekly, by hand |
| Required check | `Validate`, which passes only when every parallel part passed |
| Parts | `checks`, `database-shuffled`, browser in Chromium, Firefox and mobile Chrome |
| Command | `npm run verify:local` (same command as on the owner's computer) |
| Permissions | `contents: read`; every action pinned to a commit |

## Changes for hosting

No new CI workflow or job. The hosting code, already written and not yet committed, adds:

1. `verify:workflows` as a step of `verify:local`: fails on an unpinned action, `pull_request_target`, a broken release
   condition and the other workflow rules.
2. `verify:client-keys` after the build, in `verify:local` and in the build-evidence job: fails if a key reaches the
   browser files. The build uses marker placeholder keys so a leak is detectable.
3. `verify:no-deploy` now allows one deploy command, in `hosted-release.yml` only.

The release, timed-run, first-admin and uptime workflows are delivery and operation workflows, not CI. They are covered
by the next stage, Deployment Pipeline.

## Artifacts

Each commit merged to `main` keeps a CycloneDX SBOM, a build archive made with placeholder settings, unsigned
commit and run metadata and SHA256 checksums as GitHub Actions artifacts for 14 days. There is no artifact
repository and no signing.

## Repository setting to change

Before releases are switched on, the owner turns on "Require branches to be up to date before merging" for `main`
(Q2). The release refuses a merge whose files differ from the files `Validate` checked. The runbook
(`docs/hosting-runbook.md`, section 2) lists this step.
