# Dependencies

## External Dependencies

Versions are listed in `technology-stack.md`. Production dependencies are `next`, `@next/env`, `react`, `react-dom`, `@supabase/supabase-js`, `nodemailer` and `zod`, all on exact versions. Runtime services are the Supabase stack and an SMTP server (a local mail catcher in development).

## Version Policy

- `tests/unit/dependency-pins.test.ts` keeps a listed set on exact versions and the Excel reader on its maker's exact download address, as a development dependency.
- `@testing-library/jest-dom`, `@testing-library/react`, `@types/react`, `@types/react-dom`, `eslint`, `jsdom` and `prettier` are declared `latest`. CI installs from `package-lock.json`, so they move only when the lockfile is refreshed.
- One override replaces `fast-glob` under `@next/eslint-plugin-next` with `tinyglobby` 0.2.17 to avoid a vulnerable `braces` dependency; `tests/unit/eslint-glob-compatibility.test.ts` checks it.

## Lint Dependency Chain (Current Intent)

| Package (all development only) | Locked | Uses |
|---|---|---|
| eslint-config-next | 16.3.8 | pulls in the typescript-eslint packages |
| typescript-eslint and `@typescript-eslint/*` | 8.67.0 | |
| @typescript-eslint/typescript-estree | 8.67.0 | `minimatch ^10.2.2` |
| its nested minimatch / brace-expansion | 10.2.6 / 5.0.12 | |
| top-level minimatch (ESLint and its plugins) | 3.1.5, with brace-expansion 1.1.21 | |

### Audit Result (2026-12-01)

Run read-only by the workflow coordinator, not by this scan; recorded as reported.

- `npm audit`: 7 moderate, 0 high, 0 critical. The security gate (`npm audit --audit-level=high`) does not block moderate findings.
- One root advisory, GHSA-g3hv-75wg-m249 (denial of service through "globparts" amplification), affects `minimatch` 7.0.0 to 11.0.0, here the copy nested under `@typescript-eslint/typescript-estree`. The other findings are packages that depend on it: `typescript-estree`, `parser`, `utils`, `type-utils`, `eslint-plugin` and `typescript-eslint`.
- All are marked fixable with `npm audit fix`, without `--force`.

`npm audit fix --dry-run` reports 1 added and 15 changed:

| Package | Change |
|---|---|
| @isaacs/nonrecursive-glob-match | added, 1.1.0 |
| typescript-eslint and all `@typescript-eslint/*` | 8.67.0 to 8.74.0 |
| minimatch | 10.2.6 to 11.0.10 (a new major version) |
| brace-expansion | 5.0.12 to 5.1.2 |
| semver | 7.8.5 to 7.8.6 |
| ignore | 7.0.6 to 7.0.17 |

- None of the packages the team keeps on exact versions appears. 8.74.0 is within the `^8.46.0` range `eslint-config-next` declares.
- 11.0.10 is just above the advisory range, which ends at 11.0.0. The dry run does not prove that the audit is clean afterwards; run `npm audit` again after the fix.
- npm also warned that three packages have install scripts not covered by `allowScripts` (two `fsevents` copies and `unrs-resolver`). All are already in the lockfile and not in the change list.

`tests/unit/eslint-glob-compatibility.test.ts` is not directly affected. It checks the `fast-glob` to `tinyglobby` 0.2.17 override and one Next lint rule under ESLint without the TypeScript parser. The dry run lists no change to `eslint`, `@next/eslint-plugin-next`, `fast-glob` or `tinyglobby`. It therefore does not test the upgraded packages either: lint (`npm run lint`) is the check that exercises the new TypeScript parser. Also rerun the unit tests, formatting and type check, and review the lockfile diff. None of these has been run on the upgraded versions.

## Internal Dependencies

```mermaid
flowchart LR
  app --> application[src/application]
  app --> runtime[src/runtime]
  app --> identity[src/identity]
  runtime --> application
  runtime --> data[src/data]
  application --> access[src/access]
  data --> runtime
  data --> sql[supabase migrations]
  identity --> sql
  scripts --> sql
```

Text fallback: screens use the application, runtime and identity layers. Runtime builds facades from application and data. Application uses access. Data uses the runtime database client and calls the database. Identity and scripts also use the database. Browser test support also imports the seed and reset scripts and one year-moving helper from `tests/database/`.
