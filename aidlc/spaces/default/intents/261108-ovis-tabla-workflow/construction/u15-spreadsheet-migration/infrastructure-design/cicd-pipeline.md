# CI/CD Pipeline: u15-spreadsheet-migration

Sources: `team.md` (Testing Posture, Deployment, Code Style), `project.md`, and this Unit's `reliability-design.md`, `security-design.md`, `performance-design.md`, `scalability-design.md`, `observability-design.md`, `logical-components.md`, `functional-spec.md`, `components.md` and `contract-summary.md`. The pipeline is the existing one; this Unit adds files and one dependency and changes no workflow. Contains no names or contact details.

## Pipeline

The required `Validate` check runs `npm run verify:local` in parts on every ready pull request, in Chromium, Firefox and mobile Chrome. This Unit is one short-lived branch, one pull request and one squash commit.

| Stage | What runs | Gate for this Unit |
|---|---|---|
| Install | `npm ci` from the lockfile | Now also downloads `xlsx` from the maker's site and checks it against the lockfile checksum. If the site is unavailable and no cached copy is usable, the install and the check fail; they are run again later, with no other source substituted |
| Format and lint | Prettier, ESLint | The new `scripts/spreadsheet-load/` folder is already covered |
| Types | Strict type checking | The closed report types |
| Script tests | `test:scripts` (picks up `scripts/**/*.test.ts` by itself) and coverage 80/80/80 | Fakes stand in for the file system, readers, database client and output |
| Delivery tests | Vitest | Dependency pin (exact address), the `xlsx` import allowlist and the invented-fixtures folder guard |
| Database tests | `test:database:directory` and the shuffled run | Every new database test file is added by hand to `test:database:directory` in `package.json` and to `DATABASE_TEST_FILES` in `scripts/db/shuffled-tests.ts`, then each listed path is checked to exist. They hold the fixed list for each new or changed function, the removal race tests, the real lost-connection test and a full run over the invented workbook. The full run needs exactly one community and the working groups its mapping names, which the test sets up itself. `identity-catalogue.test.ts` and `notification-use-cases.test.ts` are extended. The timed run is one of these files (see Timed Run) |
| Build and start smoke | Production build, start smoke | Unchanged; nothing under `app/` or `src/` may import `xlsx` |
| Browser | The existing flows | Unchanged; the Unit adds no screen |
| Security | Privacy, secret and SAST scans, no-deploy check, `npm audit --audit-level=high`. Today the repository's SAST scan reads only `app/` and `src/`; in this pull request it is widened to also read the non-test files of `scripts/spreadsheet-load/`, with the same patterns and a test for the new folder. Other scripts stay outside it | The privacy scan skips `tests/fixtures/fictitious/`, so the folder guard is what checks that folder. Test contacts elsewhere go on the privacy allowlist. First build step: prove that the audit reports advisories for this kind of `xlsx` install; if it does not, work on the reader stops and the choice returns to the owner |
| Build evidence | SBOM, build archive, unsigned metadata, checksums | Unchanged; the SBOM job installs the same way |

No real or anonymised workbook ever reaches a check machine.

The SAST scan looks for a few risky code patterns only. It does not judge how the workbook is read or how values are kept out of the output; the script tests, the database tests and code review cover those.

## Timed Run

`tests/database/migration-load-timing.test.ts` measures NFR6.5. It builds data for 20 families, 200 to-do rows and 100 books in a temporary folder with the test workbook helper, and runs the script's Runner in its worker schema, passing a connect function that selects that schema. It checks that the run succeeds and prints the time; it does not fail on the time. It is added to both database test lists, so it runs after the database is migrated, not among the script tests. The time measured on the owner's computer is written into the Unit's Code Generation test results.

## Outside the Pipeline

The owner's trial run with the anonymised workbook is not an automatic check. It happens only after the owner has re-run the anonymiser and checked its output, on the owner's computer. Until it has run, reading the real layout is reported as not verified.

## Deployment and Rollback

Nothing deploys. The change reaches the local database through `npm run db:migrate` after the merge.

| Problem | Way back |
|---|---|
| A fault in the script | Revert or fix through a pull request; the script runs only when started by hand |
| A fault in a changed database function | A new forward-only migration; an applied file is never edited |
| Wrong records loaded | The script has no undo and never changes a loaded record. Correct them in the app, or follow "Starting Over" in `infrastructure-specification.md`, which erases the whole local data set, audit log included (`reliability-requirements.md`) |
| The dependency must go | Remove it with the reader in one pull request; the app does not use it |

Secrets: no new one. Checks use the existing per-run local keys.
