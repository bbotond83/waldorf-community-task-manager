# CI Pipeline: questions

## Already settled (not asked again)

- CI tool: GitHub Actions (`.github/workflows/ci.yml`, required check `Validate`).
- Branch strategy: trunk-based, short-lived branches, squash-merge to `main` through a pull request.
- Quality gates before merge: `npm run verify:local`, which now also runs the workflow rules and the client-key scan.
- Artifacts: unsigned build records kept as Actions artifacts for 14 days. No artifact repository.

## Q1. [developer] Scope of CI changes for hosting

The hosting code already adds its two checks to `Validate`. Does the CI pipeline need anything more?

A. No. Keep `Validate` as it is now, with the two added checks.
B. Yes. Add something (say what).
X. Other (please specify)

[Answer]: A

## Q2. [operations] Branches up to date before merging

The release refuses a merge whose files differ from the files `Validate` checked. Should GitHub require a branch to be up to date before it can be merged?

A. Yes. I turn on that GitHub setting before releases are switched on.
B. No. Leave it off; when a release is refused, I fix it then.
X. Other (please specify)

[Answer]: A

## Consolidated Summary Confirmation

Does this all look correct before I generate the artifact?

- Looks correct
- Request changes

[Answer]: Looks correct
