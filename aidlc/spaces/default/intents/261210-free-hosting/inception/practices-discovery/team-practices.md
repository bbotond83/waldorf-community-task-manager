# Team Practices

> Integrated by aidlc-pipeline-deploy-agent for the free-hosting work (scope `infra`) from the lead draft and the
> owner's interview answers (`practices-discovery-questions.md`). Baseline: the affirmed
> `aidlc/spaces/default/memory/team.md`. Technical items still to settle are recorded in `evidence.md` for later
> stages; they are not team practices.

## Way of Working

We use trunk-based development. We work in short-lived feature branches, squash-merge to `main` through a pull request, and require green automated checks before merge. GitHub enforces the pull request and the required `Validate` check on `main` and refuses force pushes and deleting the branch; squash-merging is our habit rather than something GitHub enforces. Since #35, `Validate` runs on every pull request, including ones that change only AI-DLC records.

We split larger work into Bolts (small, separately merged pieces) that each fit a short-lived branch and become one squash commit. The Ovis tábla work is finished and merged (#9 to #24, with follow-up fixes up to #45).

While only the owner ran the app, half-finished features could be visible on `main`, so we used no feature switches. Once testers use the hosted site, we merge only finished work to `main`. We still use no feature switches: an unfinished feature stays on its branch until it is ready.

## Walking Skeleton

We use a scope-dependent walking skeleton, which means a thin first slice that runs the whole way through, built first to prove the pieces connect. When the active scope enables it, we run a gated first Bolt that proves the browser, composition, production-build, start and smoke-test boundaries before broader delivery proceeds.

The `infra` scope of this work turns the skeleton on. The suggested thin slice for hosting is: the migrations applied to the hosted database, the app deployed to the hosted site, one invented test account signing in there, one notice e-mail reaching an inbox through the free mail service, and one timed run started by a scheduled workflow. The owner checks this slice before the rest is built.

## Testing Posture

- **Methodology**: test-after
- **Ordering**: Implement each testable layer, then write and run its tests before moving to the next layer.
- **Methodology evidence**: Unchanged. Tests sit next to the code or in `tests/` in the same pull request, and each fix commit carries its regression test. Recent merges show this for screens (#2, #3, #6, #38, #43) and for the database (#39 and #45 added migrations and test files together). No history shows tests written ahead of the code as a rule.
- **Hosted checks (new for this work)**: provisioned integrations do not count as verified until exercised against their real targets, so the hosted database, sign-in, mail service and scheduled runs each need a check run against the hosted site itself, not only the local stack. A release counts as done only when that smoke check passes on the hosted site.

We write tests in the same change as the code and add a regression test for every defect. We enforce at least 80% line, branch, and function coverage across all production source (Vitest with the Istanbul provider, thresholds 80/80/80 in `vitest.config.ts`). That figure counts application code, meaning TypeScript and JavaScript under `app/`, `src/` and `scripts/`; it does not see SQL.

Before merge, we require strict type checking, tests, a production build, deterministic start smoke, the critical browser flow, and dependency scanning that blocks high and critical findings. All of these run through `npm run verify:local`, which the `Validate` job runs on every pull request in Chromium, Firefox and mobile Chrome. The critical browser flow must have no serious or critical automated accessibility violations.

Our database rules are tested on the real local database stack in `tests/database/`, with the tests acting as the real database roles and signed-in accounts. Each new test file must be added by hand to its `test:database:*` script and to the shuffled run; a file listed in neither never runs.

Because the coverage figure cannot see the database, every database rule gets a fixed list of must-have tests: allowed; refused; out of reach; outdated screen; repeated click; and two people acting at once.

The one-off spreadsheet migration script lives in the repository. Its automatic checks use only an invented workbook in `tests/fixtures/fictitious/`. The owner additionally does trial runs against the anonymised workbook, on the owner's computer only, to prove the script reads the real layout. The anonymised workbook stays outside the repository and is not used for anything until the anonymiser has been fixed and re-run and the owner has checked the result.

The existing gates react to styling: browser specs assert computed styles, element sizes, layout at several widths and class hooks, and `tests/unit/design-tokens.test.ts` reads colour tokens only in the form `--name: #rrggbb` inside `:root` of `app/globals.css`. Changed screens keep those class names, measurements and token format, or the matching tests change in the same pull request. New screens follow `DESIGN.md`.

We design new screens in Stitch before building them. We check how new or restyled screens look by owner review: the owner compares each built screen with its Stitch design using screenshots provided by the assistant. We do not add automatic picture-comparison tests.

Stylelint checks `app/globals.css` as a blocking step of `npm run verify:local`. `react`, `react-dom`, `zod`, `@axe-core/playwright`, `@playwright/test`, `stylelint` and `stylelint-config-standard` stay on exact versions, guarded by `tests/unit/dependency-pins.test.ts`. CI installs from `package-lock.json`, so the development tools still marked `latest` change only when the lockfile is refreshed.

## Deployment

We run one hosted site for the school community test phase, with no separate staging copy. The Next.js app runs on Vercel (Hobby plan), the database and sign-in on Supabase (Free plan, Frankfurt region), notice e-mail goes through Brevo's free SMTP, and GitHub Actions scheduled workflows start the timed runs (`daily`, `friday_noon`, `deliver`).

For the test phase, our earlier practice of deploying eligible changes to staging automatically is replaced: every release, including its migrations, waits for the owner's GitHub approval and then goes to the one hosted site. The owner alone approves each release with the approve button of a protected GitHub environment. Within that one approved release run, the database migrations are applied first and the app is deployed after them, so the app never runs against a database it does not match. The hosted database password lives only in GitHub's secret store.

Database changes reach a database only as forward-only migration files, applied in file-name order. A file that has been applied is never edited; a change means a new file. Rolling back the app means promoting the prior immutable Vercel deployment, which works only while that deployment still matches the database; a database problem is fixed with a new forward migration, released and approved like any other change.

The hosted site holds invented data only, never real families' or real people's details. The real workbook stays out of it, and loading real data is a later, separate decision. We stay at zero cost: when we reach a free-tier limit, such as the database pausing after inactivity, we accept the limit rather than upgrading to a paid plan.

Until the deployable app and the linked hosted projects exist, executable deployment workflows stay disabled and `npm run verify:no-deploy` checks this. This work creates both, and changes that check together with the rule it enforces, so neither is bypassed. The deployed commit's tested git SHA remains our provenance record.

## Code Style

We use strict, idiomatic TypeScript with English technical identifiers and Hungarian user-facing copy. We use Prettier and ESLint as blocking checks. We preserve functional module boundaries, explicit ports, constructor injection at infrastructure seams, and colocated `*.test.ts` files.

We represent expected application failures as explicit result states and map unexpected infrastructure errors at the application boundary. CI includes secret scanning and SAST, with high and critical SAST findings blocking delivery. We pin CI actions to immutable revisions; new deploy and scheduled workflows follow the same rule and keep the least permissions they need. Hosting secrets (database keys, session secret, SMTP credentials) live only in the hosting providers' and GitHub's secret stores, never in the repository. For this repository, each commit merged to `main` produces a CycloneDX SBOM, a build archive made with placeholder settings, explicitly unsigned commit/run metadata and SHA256 checksums retained as Actions artifacts for 14 days. These are unsigned build records only, not cryptographic artifact attestations, and we do not add signing or attestation.

Prettier formats `app/globals.css` and Stylelint checks it; ESLint does not read CSS. CSS classes are kebab-case with an area prefix (`parent-`, `teacher-`, `admin-`, `filter-`), and new areas get their own prefix.

Business rules live in the database as named Postgres functions behind row-level security; the TypeScript layers authorize, translate and present. Application roles hold read access only, and every change to data goes through a named function. New functions follow the existing use-case template (active session, idempotency, result envelope, refusals through `U3R00`), start with `revoke all` followed by an explicit `grant execute`, and stay schema-neutral. Bulk work follows the fixed lock order: family row, then task rows ascending, then assignment rows ascending. A role change updates the grant constraint, the reach helpers, `role-policy.ts`, `authorization.ts`, navigation and `verification/authorization-matrix.json` together.

The real workbook and any real person's name or contact details stay out of the repository, including its tests and workflow records.

## Sources

- `aidlc/spaces/default/memory/team.md` (affirmed baseline, all five sections)
- `aidlc/spaces/default/codekb/waldorf-community-task-manager/business-overview.md` (runs on a developer machine; no deployment job)
- `aidlc/spaces/default/codekb/waldorf-community-task-manager/architecture.md` (one Next.js app over one Supabase stack; timed run not scheduled yet)
- `aidlc/spaces/default/codekb/waldorf-community-task-manager/dependencies.md` (SMTP settings; no hosted environment configured; timed-run settings)
- `aidlc/spaces/default/codekb/waldorf-community-task-manager/code-quality-assessment.md` (steps of `verify:local`; CI has no deployment job)
- `aidlc/spaces/default/codekb/waldorf-community-task-manager/technology-stack.md` (sign-in settings incl. 720 h inactivity timeout; mail pass limits)
- `aidlc/spaces/default/codekb/waldorf-community-task-manager/code-structure.md` (location of `scripts/timed-run.ts`, runtime and identity modules)
- Initial description: `aidlc/spaces/default/intents/261210-free-hosting/project-description.json`
- Interview answers: `aidlc/spaces/default/intents/261210-free-hosting/inception/practices-discovery/practices-discovery-questions.md`
- Repository evidence: see `evidence.md`
