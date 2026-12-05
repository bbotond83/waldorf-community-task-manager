# Dependencies

## External Dependencies

Names and versions are in `technology-stack.md`. Points that matter for change:

- Runtime packages are pinned exactly. A unit test guards the exact pins of several packages (team rule).
- `xlsx` is installed from the SheetJS CDN URL, not the npm registry.
- package.json has one override (`fast-glob` replaced by `tinyglobby` under `@next/eslint-plugin-next`).
- Several development tools are `latest`; CI installs from package-lock.json.
- No vulnerability audit was run in this scan.

## External Services

- Supabase local stack: Postgres, sign-in service, data API, mail catcher
- An SMTP server, configured by `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`
- No hosted environment is configured in the CI workflow

## Internal Module Dependencies

From a search for one-level relative imports (`../<module>/`) in src/, non-test files. Deeper paths such as those in src/runtime/production/ were not counted, so this list is not complete.

| From | To |
|---|---|
| src/application | src/access |
| src/data | src/application, src/runtime, src/access |
| src/identity | src/application, src/runtime |
| src/runtime | src/application |
| src/access | none found |

The data and runtime modules therefore refer to the application module's types or helpers, and app/ composes the layers.

## Cross-component Data Dependencies

- Every domain with links to people supplies a removal step that M073 calls in a fixed order. A new person-linked table needs a step, and an entry in `lifecycle_family_still_referenced` (M073:1154-1180). The removal tests also keep hand-written lists of these columns and steps (see `code-quality-assessment.md`, Tests That Pin or Constrain a Fix).
- Links from library, checklist, to-do, event sign-up and food offer rows to people have no foreign key (review record U14 R-01), so functions and locks protect them.
- The spreadsheet load depends on `migration_loads` and on `source_key` columns of to-dos and books. The key format must not change after a load (source-keys.ts:4-7).
- A new database test file depends on a manual entry in package.json.
