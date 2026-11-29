# U11 Checklists and templates: code summary

Unit U11 gives every event a checklist of tasks that parents can take, give back and mark done, and gives administrators and working-group coordinators reusable templates to start an event's checklist from. All names in tests and seeds are invented; no real names or contact details are used.

## What changed

- **Database** (`supabase/migrations/20261067_checklists_and_templates.sql`, forward-only, one migration): tables for checklist sections, tasks, claims and templates; named functions behind row-level security for every read and change (claim, withdraw, mark done, undo, section and task edit, reorder, template save, copy, remove and restore); the event link of a duty is retired (BR169.1); starting templates are seeded.
- **Application layer**: `ChecklistApplicationFacade` (`src/application/checklist-facade.ts`) over the data port `src/data/checklists.ts`; Hungarian wording in `src/data/copy.ts`; role policy, authorization, navigation (a "Sablonok" item for the super admin) and `verification/authorization-matrix.json` extended.
- **Screens** (`app/_checklists/`, route pages under `app/*/esemenyek/[id]/feladatlista`, `app/*/munkacsoportok/[id]/sablonok` and `app/admin/sablonok`): the checklist block on the event page, the checklist editor, the template list and template editor, a template choice on the new-event form (the chosen template is copied right after the event is saved), and a "Sablonok" link on the group's events section. New CSS uses the `checklist-` prefix.
- **Seed and tests support**: invented template and checklist data; `tests/database/checklist-support.ts`.

## Tests added

- Database (real local stack, run through the `test:database:*` scripts and the shuffled run): `checklist-claims`, `checklist-claims-races` (two at once), `checklist-edit`, `checklist-templates`, `checklist-copy-read`, `checklist-removal`, `checklist-checks`, `checklist-migration`, `checklist-starting-templates`, `checklist-for-later-units`, `task-event-link-retired`. Each rule has the fixed list: allowed, refused, out of reach, outdated screen, repeated click, two at once.
- Application and data: `src/application/checklist-facade.test.ts`, `src/data/checklists.test.ts`.
- Screens and actions: `tests/integration/checklist-actions.test.ts` (14), `tests/integration/checklist-screens.test.tsx` (18), `tests/unit/checklist-form.test.ts` (7); `event-actions` and `event-screens` extended for the template copy on create.
- Browser: `tests/browser/checklists.spec.ts` (2 flows, all three browsers, with axe and sideways-overflow checks): a coordinator starts an event from a template, a parent takes a task and gives it back, the team marks it done and takes it back; the administrator lists, creates, edits and removes a template. The Step 21 repair added a third flow (see "Speed checks (loop-back 1 repair)"). `tests/browser/checklists-screenshots.spec.ts` runs only when `CHECKLIST_SCREENSHOTS=<folder>` is set.

## Other existing tests updated

Menu counts (super admin 16), the navigation access test (new route and menu item), the production file count (335), the identity catalogue, notification use-case and seed tests for the new database objects, and a mock of the checklist block in the event-offer test.

## Checks run (real numbers)

Environment: local stack running, `.env.database.local` loaded, `APP_SESSION_SECRET` and `SMTP_FROM` set, `APP_PUBLIC_URL=http://127.0.0.1:3000` (the stack's own address), leftover servers stopped first.

`npm run verify:local` ran to the end in one piece: `LOCAL_VERIFICATION_PASS` at the tested commit. Earlier runs failed and were fixed: typecheck (two typing errors in new tests), five tests that counted the menu or loaded the event page without the checklist block, one identity test that needs the stack's own site address, and the super-admin menu count in `visual-overhaul.spec.ts`.

| Step | Result |
|---|---|
| format, lint, Stylelint, typecheck, manifests (37 scenarios) | pass |
| Vitest delivery tests | 80 files, 1228 tests, 0 failures |
| coverage | 92.15% statements, 86.66% branches, 94.08% functions, 93.7% lines (threshold 80) |
| database roles, identity, directory, notifications, seed, shuffled | pass |
| build, bundle, start smoke | pass |
| browser (Chromium, Firefox, mobile Chrome) | 801 passed, 66 skipped (timing and screenshot specs) |
| security scans (privacy, secrets, SAST, no-deploy, dependency audit) | pass |

The run also rewrote the tracked reports in `verification/reports/` (acceptance and outstanding targets); they are not part of the unit's source list.

## Not verified

- Real integrations: nothing was run against a hosted site or a real mail provider; six targets stay listed as outstanding in the evidence report.
- Look of the screens against the Stitch designs: screenshots were opened to confirm none is an error page; the comparison is the owner's. The two longest screens were also cropped for easier viewing.
- At the time of the run above no timing measurement was made for these screens; see "Speed checks (loop-back 1 repair)" below.
- The `verify:local` table above is from before the repair. The repair did not run `verify:local`, coverage or the shuffled database run.

## Speed checks (loop-back 1 repair)

**Status: finished (Steps 18 to 21). Every speed limit is met; no limit was changed.**

### Fault found and fixed (Step 21)

While building the page measurements, the group templates page showed the error page "Hiba történt" on the real database as soon as a group had a template. The database function `template_list` returned only `id`, `title` and `status`, while the app also needs `name`, `task_count`, `version` and `working_group_id`. The earlier tests used stand-in answers or checked only one side, and the owner-review picture `6-csoport-sablonok` showed only the empty list.

The fix is one forward-only migration, `supabase/migrations/20261077_group_template_list_fields.sql`. Each item now also carries `name`, `working_group_id`, `group_name`, `task_count` and `version`. Who may call it, the denied refusal, the order, the pinned search path and the grants are unchanged. No screen or other app code changed. The added fields are recorded under "Deltas from U11" in the contract summary.

Tests added:

- `tests/database/data-adapters.test.ts`: a regression test passes the real `template_list` answer through the app's adapter, before and after an edit. Run on `worker_3` it failed before the migration existed (`DATA_TERMINAL:UNEXPECTED_RESPONSE`) and passed after it was applied.
- `tests/database/checklist-templates.test.ts`: one new test for the added fields, including task count and version after an edit and a removal.
- `tests/browser/checklists.spec.ts`: a coordinator sees the group's template row, with its edit and remove buttons, on the group templates page and on the management page's template tab, with the serious or critical accessibility and sideways-overflow checks.
- `tests/browser/checklists-screenshots.spec.ts`: a separate screenshot test for the group templates page with a template.

Step 21 runs:

| Run | Result |
|---|---|
| `checklist-templates`, `data-adapters`, `identity-catalogue`, `worker_3` suites only | 61 passed, 0 failed |
| `migrations.test.ts`, the tests listed under "Limits of these runs" | 10 passed, 0 failed |
| `scripts/db/runner.test.ts`, `scripts/db/tooling.test.ts`, `scripts/verification/scan-artifacts.test.ts` (no database) | 71 passed, 0 failed |
| `tests/unit/current-role-references.test.ts` | 6 passed |
| `tests/browser/checklists.spec.ts` after a fresh production build, Chromium, Firefox and mobile Chrome | 9 passed |

### Database commands (`tests/database/checklist-timing.test.ts`, worker copy `worker_1`)

5 of 5 tests pass. Data measured: 10 sections, 94 tasks, 128 claims, 17 done, 32 parents with an account. One warm-up and 5 measured committed calls per command, each call checked for what it changed. Final run, with the new migration in place:

| Command | Median | Worst | Limit |
|---|---|---|---|
| copy the big-cleaning template (NFR9.7) | 3.7 ms | 3.7 ms | 2000 ms |
| take a task (NFR9.8) | 2.5 ms | 2.6 ms | 1000 ms |
| give a task back (NFR9.8) | 1.8 ms | 1.9 ms | 1000 ms |
| mark a task done (NFR9.8) | 2.6 ms | 2.8 ms | 1000 ms |
| save the big-cleaning template whole (NFR9.7) | 8.8 ms | 9.4 ms | 2000 ms |

### Pages (`tests/browser/checklists-timing.spec.ts`, Chromium, one worker, fresh production build)

The test passed in two runs, with all six measurements. Each value is the slowest of three loads; each limit is 2000 ms.

| Page (NFR9.5, NFR9.6) | First run | Second run |
|---|---|---|
| event page as a parent (85 tasks) | 156 ms | 165 ms |
| event page as a super admin (94 tasks) | 388 ms | 389 ms |
| templates list as a super admin (11 templates) | 350 ms | 848 ms |
| template editor as a super admin | 392 ms | 390 ms |
| group templates list as the coordinator (1 template) | 54 ms | 53 ms |
| template editor as the coordinator (the group's copy) | 118 ms | 112 ms |

The super admin's templates list varied between runs (350 ms and 848 ms; the cause was not investigated). Without `CHECKLIST_TIMING=1` the test is skipped (checked: 1 skipped).

### How the data is built

`tests/database/checklist-timing-support.ts` is shared by both tests (a third new file; the plan names two). It makes a summer community event on a Saturday five weeks ahead and copies the whole Nagytakarítás template into it. On the event's own copy, as the database owner, it changes the helpers needed on some tasks and writes claims and done marks, so that every task has a claim and 77 of 94 are full. It adds 10 notices, 4 roles (one organiser), and one sign-up and food offer per parent. The coordinator's template copy is saved through `template_save`. Building this data needed no app code, database or sample-data change.

### Other checks

Prettier and `npm run typecheck` pass; ESLint reports no errors for the changed files (it notes that it does not read `package.json`). When Step 18 added the new database test, all paths in the `test*` scripts (144) and in the shuffled list (141) existed, and the test was in both; those lists did not change afterwards. The local database stack was started with the owner's network-reachability acknowledgement (it reported its ports reachable on the local network while running) and was stopped afterwards.

### Limits of these runs

- Only worker copies, test schemas and a temporary empty test database were migrated, reset or filled. The new migration is not applied to the main `public` data; `npm run db:migrate` applies it when the owner wants. A read-only fingerprint of `public` (66 tables, 64 rows, 70 migrations, last `20261076`) taken before the Step 21 runs matched after the last run.
- Run as written, the plan's database command would also have run the `public` suites, which wipe or migrate the main data. The three suite files were therefore run with `--test-name-pattern='in worker_3' --test-skip-pattern='in public'`.
- From `migrations.test.ts` only these were selected by name: applies every file to an empty database; applies every file to a worker schema; pins the search path (the `public` case only reads, and `public` does not hold the new migration; and `worker_4`); follows the table conventions; gives application roles no rights; lets signed-in accounts call only the named hold functions; refuses a hard-coded schema name; stops at a failing file; fixed the reserved-word alias.
- Not run: the `public` suites of those database files; the `migrations.test.ts` tests that migrate `public` (the five "applies ... in the default and in a worker schema" tests for U3, U4 and the audit purge files, and "starts and migrates end to end with the real commands"); the other database test files; the shuffled run; coverage; `verify:local`; other browser specs; screenshots 1 to 6 were not retaken.

## Deferred (no screen yet)

- Naming a person who is not signed in (claim by typed name) for the team, and editing the note of an existing claim: both exist in the database and application layer, with no form on a screen.

## Owner-review screenshots

In `owner-review/`: `1-esemeny-feladatlista`, `2-uj-esemeny-sablonnal`, `3-feladatlista-szerkeszto` (and `-teteje`), `4-sablonok-lista`, `5-sablon-szerkeszto` (and `-teteje`), `6-csoport-sablonok` (the empty group list), and `7-csoport-sablonok-sablonnal` (the group templates page with a template, taken after the Step 21 fix; opened to confirm it is not an error page).
