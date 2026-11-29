# Infrastructure Specification: u15-spreadsheet-migration

Sources: the six NFR design files of this Unit (`performance-design.md`, `security-design.md`, `scalability-design.md`, `reliability-design.md`, `observability-design.md`, `logical-components.md`), its `functional-spec.md`, `components.md` (SpreadsheetMigration) and `contract-summary.md` (C17). Nothing is hosted in the Ovis tábla work (`team.md`). This Unit adds a command the owner runs by hand and database function changes; it adds no service. Contains no names or contact details.

## Deployment

| Facet | Choice | Rationale |
|---|---|---|
| Compute model | One hand-run Node 24 process on the owner's computer, from `scripts/spreadsheet-load/`, started like the other scripts (TypeScript type stripping, no build step) | `logical-components.md`; one run at a time (`scalability-design.md`) |
| Networking | One database connection to the local stack through the existing local-stack guard; the script makes no other network call | NFR3.2 |
| Database identity | The script connects as the local database owner, as the other database scripts do. Grants therefore do not limit the script: "only the five named functions" is held by the Loader's code, its tests and code review | NFR3.1, NFR1.7 |
| Storage | New forward-only migration files, numbered after the latest one (`20261073` today): the changed and new functions of `functional-spec.md` "Changes to earlier units", the `migration.run` audit action and the grants. No new table. The script writes no file | `security-design.md` Database access; NFR1.2 |
| Environments | The owner's computer and the check machines, each with its own local stack. The invented workbook is the only input in checks; trial runs with the owner-checked anonymised workbook happen on the owner's computer only | `team.md` Testing Posture |
| Infrastructure as code | The migration files; deployment workflows stay disabled (`npm run verify:no-deploy`) | `project.md` Forbidden |
| Inputs | The workbook and the mapping file stay outside the repository; the invented ones live in `tests/fixtures/fictitious/` | NFR1.3, NFR1.4 |
| Sizing | None beyond the size and row limits of the design | NFR1.6, NFR6.5 |

## Infrastructure Services

| Service | Role | Configuration | Notes |
|---|---|---|---|
| Local Postgres (Supabase CLI stack) | Database | `execute` for the service role on the five `migration_*` functions only; `library_owner_has_rights` granted to no role | Existing service. The grants limit other callers; they do not limit the script (Deployment, Database identity) |
| Package download from the library's maker | Dependency source for `xlsx` 0.20.3 | Development dependency at the exact address, with the lockfile checksum | New: installing needs this site as well as the npm registry. A run of the script does not |
| Cache, queue, search, CDN, load balancer, scheduler | None | Not needed | `performance-design.md` |

## Shared Infrastructure

| Shared Resource | Owner Unit | Consumer Units | Access Boundary |
|---|---|---|---|
| Local-stack guard and shared database tooling (`scripts/db/`) | Earlier database work | U15 | Used as they are; the script passes its own connect function (`reliability-design.md`) |
| `migration_load_family`, `migration_load_todo`, `migration_load_book` (C17) | U3, U12, U13; changed here | U15 | Service role only |
| `library_owner_has_rights` | U13; changed here | Library functions | Internal; no grant |
| Audit log | Platform | `migration_record_run` | Append only, through the existing audit write function |

## Running It

| Step | How |
|---|---|
| Command | One new `package.json` entry; its name is set in the code plan |
| What the owner types | The documented form must not make npm repeat the input file paths on screen: `npm run` echoes the command line before the script's silent shell starts. The code plan uses the silent form or calls `node` directly |
| Settings | The existing local settings written by `npm run db:start`; no new setting or secret |
| Preparation | W2 of `functional-spec.md` |
| After a trial run, or to start over | The recovery steps below |

## Starting Over

Used after a trial run, or when wrong records are too many to correct in the app.

1. Run `npm run db:reset -- --yes`. It first runs the daily timed checks once if a community exists, then empties every table of the default schema except the lists the migrations wrote. This includes the audit log (so the record of earlier runs goes too) and everything entered by hand in the app. It removes only the sign-in accounts whose address starts with `public.`; removing other leftover accounts is settled in the code plan (R-11).
2. No community is left, so a load would stop at the one-community check. Prepare the database again as in W2 of `functional-spec.md`: today `npm run db:seed` creates the community, with invented sample families; then a super admin adds any missing working group the mapping file names, and any administrator account gets an address that is not in the parent tab.
3. Run the script again.
