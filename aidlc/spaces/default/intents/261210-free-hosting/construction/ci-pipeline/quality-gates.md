# Quality gates: free hosting

## Before merge (blocking, inside `Validate`)

| Gate | Passes when |
|---|---|
| Toolchain, manifests, format, lint, style check, types | No findings |
| Workflow rules | No rule broken |
| Unit and component tests | All pass; coverage at least 80% lines, branches and functions |
| Database tests (worker schemas, default schema, shuffled) | All pass |
| Security | Privacy, secrets, SAST and no-deploy scans pass; no high or critical dependency finding |
| Build, client-key scan, bundle check, start smoke | All pass |
| Browser flow (three browsers) | All pass; no serious or critical accessibility violation |

## After merge (delivery gates, detailed in Deployment Pipeline)

| Gate | Passes when |
|---|---|
| Release guard | The switch is on and the commit is validated, on `main` and not older than the deployed one |
| Owner approval | The owner approves the `hosted-release` environment |
| Migrations | Applied before the deploy; a failure stops the release |
| Hosted smoke check | Every step passes on the hosted site |

## Status

`npm run verify:local` passed on the owner's computer on the uncommitted change (see
`construction/code-generation/code-summary.md`: 2968 tests, coverage above the floor, 867 browser tests). Later edits
were documentation only, and the full command was not repeated. `Validate` has not run on GitHub for this change,
and no hosted gate has run.
