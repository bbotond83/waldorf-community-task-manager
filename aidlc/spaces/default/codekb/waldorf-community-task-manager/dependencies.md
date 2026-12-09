# Dependencies

## External Dependencies

Names and versions are in `technology-stack.md`. Points that matter for change:

- Runtime packages are pinned exactly; tests/unit/dependency-pins.test.ts guards react, react-dom, zod, @axe-core/playwright, @playwright/test, stylelint and stylelint-config-standard.
- `xlsx` is installed from the SheetJS CDN URL.
- package.json has one override (`fast-glob` replaced by `tinyglobby` under `@next/eslint-plugin-next`).
- Several development tools are `latest`; CI installs from package-lock.json.
- No vulnerability audit was run in this scan (`verify:security` runs `npm audit --audit-level=high`).

## External Services

- Supabase local stack: Postgres 17, sign-in service, data API (PostgREST), mail catcher; the independent QA stack is a second copy on other ports.
- An SMTP server (`SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`).
- No hosted environment is configured.

## Internal Module Dependencies

From the layering seen in proxy.ts, composition, services.ts and imports read: app/ composes everything; src/runtime/production wires data ports into facades; src/data imports application types, access types and the runtime database client; src/application imports src/access; src/identity imports application and runtime; src/access imports no other src module (from earlier import searches; not recounted in this run).

## Cross-component Data Dependencies

- Notice e-mail: only `notice_send` writes `email_deliveries`. Since M085 sign-up confirmation, administrator assignment and administrator place removal also go through it, with kinds `sign_up_confirmed`, `assigned_by_admin` and `place_removed`.
- `scripts/timed-run.ts` depends on the service-role RPCs `notice_email_sweep`, `timed_checks_run_system`, `notice_email_claim`, `notice_email_record`, on src/identity mail and admin client, and on `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `APP_PUBLIC_URL`, `SMTP_*`, `DATABASE_SCHEMA`.
- The QA retest tests import scripts/timed-run.ts directly (`timed.main(...)`), so a change to its exports, constants or log lines reaches `pilots-duty`, `full-data` and `complete-integrations`.
- The delivery queue is global: every test and every earlier QA run share one `email_deliveries` table in `worker_1`; nothing resets it (see `code-quality-assessment.md`, Retest Findings).
- The teacher schedule list and detail both depend on `getSchedule`; `getScheduleEntry` reads the whole list.
- The teacher specs depend on seed ids (`task:1:1`, `task:1:3`) and the seeded group count (8 group options).
- Every person-linked domain supplies a removal step that M073 calls in a fixed order; a new person-linked table needs a step and an entry in `lifecycle_family_still_referenced`.
- A new database test file depends on a manual entry in a `test:database:*` script in package.json.
- Screens depend on read models carrying the fields their offers need (for example the duty view's `state`).
