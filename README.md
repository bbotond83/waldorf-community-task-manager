# Waldorf Kindergarten Community Task Manager

A responsive web application for replacing the current Excel-based kindergarten parent community coordination workflow.
The application has one runtime: it talks to a database (Supabase: Postgres, the sign-in service and a local mail
catcher). On a developer machine the database runs in Docker. There is no demo mode and no profile picker: everybody
signs in with an e-mail address and a password.

- Code and technical artifacts: English. User-facing UI: Hungarian.
- MVP: users, families, children, school years, groups, tasks, events, signups, swaps, cancellations and notifications.
- A personal learning project, built to help one kindergarten parent community with its task planning. Every name,
  address and telephone number in this repository is invented. If you run it for real people, you handle their (and
  their children's) personal data and are responsible for data protection (GDPR) yourself. See [SECURITY.md](./SECURITY.md).
- For a Hungarian hands-on walkthrough and test checklist, see [HASZNALATI_UTMUTATO_HU.md](./HASZNALATI_UTMUTATO_HU.md).

## Independent QA with Codex

The independent QA skills and BMAD TEA use a frozen application checkout and a separate local Supabase project.
Run `npm run qa:prepare`, then `npm run qa:status` and `npm run qa:smoke`. The QA app is at
`http://127.0.0.1:3200`; its mail catcher is at `http://127.0.0.1:55324`. `npm run qa:stop` stops only QA.
Start a QA conversation with `$waldorf-qa`. Setup smoke results establish environment readiness, not business acceptance.
See [the independent QA runbook](verification/independent/RUNBOOK.md) for isolation, evidence and source-version details.

## Prerequisites

- **Docker Desktop** (or another Docker engine the Supabase command line tool supports). It runs the local database
  stack. Docker Desktop is free for personal use, education and small businesses, but larger organizations need a paid
  subscription: check the licence terms that apply to your organization before you install it, and keep it running
  while you work.
- **Node.js 24.x** (`.nvmrc`) and **npm 11.x**. The Supabase command line tool is a pinned development dependency; it
  is installed by `npm ci` and needs no global install.
- Enough free memory for Docker Desktop to run the stack, and the local ports 54320 to 54325 free
  (`supabase/config.toml`: database, data API, mail catcher and its SMTP port).
- On macOS, PostgreSQL 18 command line tools (`brew install postgresql@18`) for the disposable role-migration check
  (see the last section).

Select the supported tools for the current terminal. If nvm is installed:

```bash
nvm install 24
nvm use 24
```

If Node 24 is already installed through Homebrew at `/opt/homebrew/opt/node@24/bin`, use it without installing nvm:

```bash
export PATH="/opt/homebrew/opt/node@24/bin:$PATH"
```

This PATH selection applies only to the current terminal. Verify the selected versions before installing:

```bash
node --version                  # must report v24.x
npm --version                   # must report 11.x
npm run check:toolchain
npm ci
```

Install and start commands fail closed with a stable `TOOLCHAIN_*_UNSUPPORTED` code when the Node or npm major does not
match. Configuration values are never part of that output.

## Start the local stack

| Command                                     | What it does                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run db:start`                          | Starts the stack (Postgres, sign-in service, data API gateway, mail catcher) and waits until it is healthy. It writes the git-ignored files `.env.database.local` (address and public key) and `.env.service.local` (tooling values only).                                                                                                                     |
| `npm run db:migrate`                        | Applies every migration to the default schema and to the worker schemas. Run it after `db:start` and after pulling new migrations.                                                                                                                                                                                                                             |
| `npm run db:stop`                           | Stops the stack. The database volumes are kept, so the data is still there after the next start.                                                                                                                                                                                                                                                               |
| `npm run db:worker -- <worker_N> [--reset]` | Prepares one test schema (`worker_1` to `worker_4`): creates it, applies the migrations, empties it, and removes its accounts. `--reset` drops it first. Like the seed and the reset, it refuses any database that is not the local stack (loopback address, the Supabase CLI's default local password, a database that identifies itself as the local stack). |

The Supabase command line tool publishes its ports on all network interfaces and the stack uses well-known default keys.
`db:start` therefore checks that the ports cannot be reached from other machines, on both the IPv4 and the IPv6 addresses of your machine. If they can, it stops the stack and
fails. Block inbound connections to those ports with a host firewall rule on your machine, then acknowledge it with
`DB_ALLOW_ALL_INTERFACES=1 npm run db:start` (or `npm run db:start -- --allow-all-interfaces`). Never set this on a
machine that is reachable from an untrusted network.

The mail catcher shows every message the application sends (invitations, password reset) at
`http://127.0.0.1:54324`. Nothing is delivered to a real mailbox.

## Seed, large seed and reset

The seed and the reset change only the local stack: they refuse any database whose address is not a loopback address
or that does not identify itself as the local stack, and they change nothing when they refuse.

| Command                 | What it does                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run db:seed`       | Fills one schema with invented data: the small set (the six working groups, 6 families with parents and children, a super admin, two group admins who are also parents, one of them holding two groups, a teacher of the whole community, a few group and community-wide events and tasks) and creates the sign-in accounts. One transaction: all of it or nothing. Running it again changes nothing. |
| `npm run db:seed:large` | The 30-family set made by the same rules (used by the timing tests).                                                                                                                                                                                                                                                                                                                                  |
| `npm run db:reset`      | Empties one schema (every table, the audit log included) and removes only the sign-in accounts whose address starts with `<schema>.`. For the default `public` schema it needs `--yes` (`npm run db:reset -- --yes`), because that is the data you work with; the test schemas need none. It first runs the daily timed checks once when the schema still holds an organization.                      |

### The schema selector

All three commands take `--schema <name>`: `public` (the default, what `npm run dev` uses), or `worker_1` to
`worker_4` (the test schemas). Any other name is refused. Example: `npm run db:seed -- --schema worker_2`.

The seed and the reset also refuse a database whose connection password is not the local stack's default, so a hosted database reached through a tunnel on this machine is never touched. This means the seed and the reset work only with the Supabase CLI's default local database password; a stack started with a custom password has to be restarted with the default one to use them.

The seeded sign-in addresses are `<schema>.<tag>@example.test` with the tags `super-admin`, `group-admin-1`,
`group-admin-2`, `teacher-1` and `parent-1` to `parent-6` (`parent-1` to `parent-30` in the large set). The fictitious
test passwords, one per role, are kept only in `scripts/db/seed/data.ts`; no command prints them. The prefix `<schema>.`
is the same namespace `db:worker` uses, so a reset of one schema never removes another schema's accounts.

To make the first real super admin of an organization on a developer machine, use
`npm run db:first-super-admin -- --organization <id> --email <address>` (it asks for the password twice, without echo).

## Run the application locally

The application reads its settings from the environment. After `db:start`, load the stack's file into the terminal,
add a session secret and the public address, and start the server:

```bash
set -a; . ./.env.database.local; set +a
export APP_SESSION_SECRET="$(openssl rand -hex 32)"
export APP_PUBLIC_URL="http://127.0.0.1:3000"
export SMTP_FROM="no-reply@example.test"
npm run db:seed
npm run dev
```

Open `http://127.0.0.1:3000`: the first page points to the sign-in screen (`/bejelentkezes`). Sign in with a seeded
account: after a successful sign-in the app opens the home page of the role (administrators `/admin`, teachers
`/teacher/schedule`, parents `/szulo/ertesitesek`), and a signed-in visit to the sign-in screen is sent there too. A missing or invalid setting stops startup with a message that names the setting.
`.env.example` lists every setting name, with no values. If the development watcher reports `EMFILE: too many open
files, watch`, start it with `WATCHPACK_POLLING=true npm run dev`.

### Notices, emails and the timed run

A notice is saved in the database first and an email is queued with it. Nothing is sent from a web page: the command
`npm run timed:run -- --mode <daily|friday_noon|deliver>` does it. It sweeps emails stuck in sending, runs the checks of
the mode (`daily` or `friday_noon`; `deliver` runs none) and then sends the due emails: batches of 10, at most 50 in one
run, no new batch after 2 minutes. Each email has three tries in a round, 15 minutes apart; after that it shows on
**Kézbesítési hibák** (`/admin/emlekeztetok`, super admin only) with the reason in words, and **Újrapróbálás** starts a
new round. The command prints counts only (never an address, a name or a mail-server message) and exits with a non-zero
code when a check failed or an email could not be sent. Locally, mail goes to the mail catcher of the stack
(`http://127.0.0.1:54324`). It needs the same settings as the app (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
`APP_PUBLIC_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`, optional `DATABASE_SCHEMA`) from the environment or from the
two `.env` files `db:start` writes. Nothing runs it on a schedule yet: that belongs to the hosting work.

### The school calendar, the four rotas and the weekend picks

Sign in as the super admin to plan the four rotas of the year: indoor cleaning, front garden, water carrying and the
weekend animal care. The seed gives the 2026-2027 year a changeover date and four invented break weeks, one family that
leaves after the changeover date and one that is new from it, and a **draft** of the four rotas (the large seed holds a
published plan with six weekend picks instead). The draft is part of the seed: a database made before this version has to
be reset for it (`npm run db:reset`, then `npm run db:seed`), because the migration only adds `not_drafted` rows to an
existing plan.

| Screen             | Address                                | Who                                  | What it does                                                                                                                                                                                      |
| ------------------ | -------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tanév              | `/admin/tanev`                         | super admin                          | year dates, changeover date, break weeks, the list of school weeks, each family's standing (Marad, Távozik, Új) and the duties that standing flags                                                |
| Beosztás tervezése | `/admin/beosztas`                      | super admin                          | one tab per rota: make a draft, change a week, discard, publish; per-rota counts, what blocks publishing (empty weeks, clashes, flagged families) and the warning for one family in two rotas     |
| Áttekintés         | `/admin`                               | super admin                          | the list "Ki nem választott?": the weekend picks nobody has made, the free openings and closings, and the assign action                                                                           |
| Beosztás           | `/szulo/beosztas`, `/teacher/beosztas` | parent, group administrator, teacher | the published rota: one section per rota and the five weekend duties of each week; week cards on a phone, a table on a computer, a family filter; "Még nincs közzétett beosztás." until published |
| Feladatlap (card)  | `/szulo/beosztas/[id]`                 | the family that holds the week       | the family, the week and the fixed text of the rota; for the week's inside-cleaning and front-garden family the weekend picker, for the week's families the weekend list and who picked what      |

A draft is visible to the super admin only. Publishing creates one duty and one place for each week of the three weekly
rotas, five weekend duties for each week (all with the weekend family until someone picks) and a notice for each parent.
The weekend picker is a set of native radio buttons: a family chooses until Friday noon and can change it until then; a
super admin can assign a free slot until the weekend begins. A published plan cannot be changed or discarded in this
version; to start over on your computer, reset the local database (`npm run db:reset`, then `npm run db:seed`).

What the timed runs now send: the **daily run** also sends the Wednesday reminder to families that owe a weekend pick, the
notice to the weekend family when a picker is missing and the weekly rota reminder, and raises the alert for a pick still open
after Friday noon; the **Friday-noon run** sends the overdue-pick alert to the super admin. `npm run timed:run -- --mode daily`
(or `friday_noon`) runs a mode once by hand. The pages, the draft and the publish are timed on the 30-family set by
`ROTA_TIMING=1 npx playwright test --project=chromium tests/browser/rota-timing.spec.ts`.
Screenshots for the owner's comparison with Stitch: `ROTA_SCREENSHOTS=<folder> npx playwright test --project=chromium tests/browser/rota-screenshots.spec.ts`.

### The parent directory, "Fiókom" and the family records

The seed shares the first parent of family 1 only; every other parent shows by name. Sign in as the matching seeded account to see each screen.

| Screen                  | Address                                                            | Who                                                                 | What it does                                                                                                                                                                                                                                                                                                |
| ----------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Szülők                  | `/szulo/szulok`, `/teacher/szulok`, `/admin/szulok`                | parent, group administrator, teacher, super admin (own area's page) | family cards with the details each parent chose to share (name only otherwise; teachers also see phone and email); a hint under the search, "Aktív családok (N bejegyzés)" with a legend for the voluntarily shared data; search runs in the browser with no request; "Nincs találat" and "Keresés törlése" |
| Fiókom                  | `/szulo/fiokom`                                                    | parent                                                              | own details with the green "Hitelesített szülő" and "Megerősített e-mail" badges, the sharing tick box, new e-mail address (link sent to the new address, "Mégse", "Új levél") and password change                                                                                                          |
| E-mail-cím megerősítése | `/email-megerosites/<token>`                                       | anyone with the link                                                | a button spends the link once; "A hivatkozás már nem érvényes" afterwards                                                                                                                                                                                                                                   |
| Nyilvántartások         | `/admin/nyilvantartasok/<family>` and `.../szulo/<id>/eltavolitas` | super admin                                                         | add family and parents (e-mail on record required), invitation state per parent, "Meghívó küldése" or "Új meghívó", removal with confirmation (the only parent of a family is refused)                                                                                                                      |

Removing a parent ends their sign-in after the database change is saved. If the sign-in service cannot be reached, the screen says the follow-up is still pending and a failure line is logged. After a removal the page shows "Ez a szülő már nem szerepel a családban."

Timing of these pages on the 30-family seed: `DIRECTORY_TIMING=1 npx playwright test --project=chromium tests/browser/directory-timing.spec.ts`. Screenshots for the owner's comparison with Stitch: `DIRECTORY_SCREENSHOTS=<folder> npx playwright test --project=chromium tests/browser/directory-screenshots.spec.ts`.

Build and run the production-compatible output locally with the same environment:

```bash
npm run build
npm run start
curl http://127.0.0.1:3000/api/readiness    # {"status":"ready","marker":"waldorf-local-ready"}
```

## One-off spreadsheet load

A command you run by hand loads the parent, to-do and library tabs of the community's workbook into the **local**
database. It loads families first, then to-do tasks, then books, and ignores every other tab and column. It never
changes a record it loaded earlier, sends no invitation or e-mail, and writes no file. The tab names and column headers
it looks for are listed in [`scripts/spreadsheet-load/layout.ts`](./scripts/spreadsheet-load/layout.ts).

The automatic checks use only the invented workbook in `tests/fixtures/fictitious/`. Whether the command reads the real
layout is shown only by a trial run by hand on the anonymised workbook, and that workbook is used only after the
anonymiser has been fixed, run again and its output checked. Never put the real workbook, your mapping file, or any real
name or contact in this repository.

### The family fingerprint key

When a family is permanently deleted or anonymised, the database keeps a keyed fingerprint of its name, so a later load
cannot create that family again. The fingerprint is made with a secret key that only your computer holds; without the
same key, neither a load nor an anonymise-or-delete run works.

1. Create the key once, after the first `npm run db:start`: `npm run fingerprint-key:create`. It writes
   `FAMILY_FINGERPRINT_KEY` into the git-ignored `.env.database.local` and never prints it. It refuses to overwrite a
   key that is already there. `db:start` keeps the key when it rewrites that file.
2. Keep a private copy: open `.env.database.local`, copy the `FAMILY_FINGERPRINT_KEY=` line into your password manager,
   and never commit, paste or send it anywhere else. If the file is lost, put that line back into it.
3. The app server reads the same setting: load `.env.database.local` before starting it (see "Run the application
   locally").
4. Only if the key is truly lost: create a new one, then run `npm run fingerprint-key:replace`. The earlier blocks were
   made with the old key and stop working, so while any block exists the command is refused unless you add
   `-- --confirm-blocks-lost`.

The automatic checks never use your key: the database tests use an invented key, and each browser run generates its own.

### Before the run

1. Start and migrate the local stack (`npm run db:start`, `npm run db:migrate`), and have the fingerprint key (above).
2. The database must hold exactly one community and every working group your mapping file names. Today only
   `npm run db:seed` creates a community locally, so a trial run sits beside its invented sample families. A super admin
   can add a missing group in the app.
3. No sign-in account may use an address that appears in the parent tab, or that parent's whole family is refused, and
   so are the tasks it owns. Give an administrator account a separate address first.
4. Keep the workbook and the mapping file **outside the repository**. The workbook may be at most 5 MB, the mapping file
   at most 1 MB, and each of the three tabs may hold at most 2000 non-empty rows.

On the three tabs, a cell merged down several rows of one column counts as filled in each of those rows (the two parents
of a family share their child cell, and sometimes their residence). A merge over more than one column below the header
row stops the run. Rows with no value of their own are skipped.

### The mapping file

The mapping file is JSON. Every table is a **list** of entries. `familyByChildCell`, `parentCountByFamily` and
`ownerByTopic` are required (they may be empty lists); the others may be left out. An unknown key, a key written twice
in one object, or two entries about the same thing stop the run. Texts are compared ignoring letter case and spacing;
accents count. All names below are invented.

| Table                 | One entry                                                                | What it says                                                                                                                     |
| --------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `familyByChildCell`   | `{ "childCell", "family" }`                                              | The family of the parent rows with this child cell.                                                                              |
| `parentCountByFamily` | `{ "family", "count" }`                                                  | How many of the family's parents are listed in the parent tab. Required for every family.                                        |
| `familyByParentRow`   | `{ "row", "family", "parentName", "childCell" }`                         | The family of one row, for an empty child cell or two families with the same child cell. Names the cells expected on that row.   |
| `ownerByTopic`        | `{ "topic", "ownerKind", "owner" }`                                      | The owner of the tasks with this Téma cell. `ownerKind` is `group` (a working group's name) or `family` (a family of this file). |
| `ownerByTodoRow`      | `{ "row", "ownerKind", "owner", "tema", "reszfeladat" }`                 | The owner of one to-do row; wins over the topic. Names the two cells expected on that row.                                       |
| `doneStatusPhrases`   | a text                                                                   | A status that also means done, besides "kész".                                                                                   |
| `bookOwnerByCell`     | `{ "ownerCell", "parentName" }` or `{ "ownerCell", "keepAsText": true }` | For an owner cell that is not exactly one parent's full name: whose it is, or that the cell is kept as typed text.               |

```json
{
  "familyByChildCell": [{ "childCell": "Kitalált Gomba", "family": "Kitalált Szeder család" }],
  "parentCountByFamily": [
    { "family": "Kitalált Szeder család", "count": 1 },
    { "family": "Kitalált Dió család", "count": 1 }
  ],
  "familyByParentRow": [
    {
      "row": 8,
      "family": "Kitalált Dió család",
      "parentName": "Kitalált Dió Dani",
      "childCell": ""
    }
  ],
  "ownerByTopic": [
    { "topic": "Kitalált kerítés", "ownerKind": "group", "owner": "Kitalált kertész csoport" }
  ],
  "doneStatusPhrases": ["megvan"],
  "bookOwnerByCell": [{ "ownerCell": "Kitalált óvoda könyve", "keepAsText": true }]
}
```

Work out each parent count from your own knowledge of who is listed, never by copying it from a run's report. It is the
check that two families have not been read as one. It cannot catch a row override that swaps equal numbers of parents
between two families. Two families with the same surname need two different names. After sorting, inserting or deleting
rows, correct the row numbers the run reports as mismatched.

### Running it

```bash
npm run --silent migration:load -- --workbook <path> --mapping <path>
```

`--silent` stops npm repeating the two paths. The command runs only against the local stack: it uses the same guard as
the seed and the reset.

### Reading the report

The report holds only counts, fixed tab, column and field names, row numbers as the spreadsheet shows them, positions
in the mapping file and fixed codes. It never shows a cell value. A run ends with exit code 0 only when nothing was
refused or failed and the run record was written.

| Line                                               | Meaning                                                                                                                 |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `todo: read …, loaded …, already loaded …, …`      | One line per tab. For families the numbers count families; "changed and not updated" means a loaded family now differs. |
| `layout todo column "Prio": header_missing`        | A tab or column header is missing or repeated, or a tab has too many rows. Nothing was written.                         |
| `mapping file table …, mapping file position 3: …` | The third entry of that table of the mapping file (counted from 1). Nothing was written.                                |
| `families rows 4, 9: …`                            | Those spreadsheet rows, with the field where one is to blame.                                                           |
| `information: book owners kept as typed text …`    | The rows whose owner stayed typed text because the mapping file said so. Not a problem.                                 |
| `failed while loading: todo rows 7`                | The record being sent when the run stopped, or the books whose owner was being looked up. Check those rows.             |
| `run failure: …`                                   | Why the run stopped.                                                                                                    |
| `run record: written / not_written / not_due`      | Whether the run was noted in the audit log. `not_due` means loading never started.                                      |

| Code                                                                                            | What to do                                                                                                                                  |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `family_not_mapped`, `mapping_row_mismatch`, `family_parent_count_mismatch`                     | Nothing was written. Add or correct the mapping entries for the listed rows.                                                                |
| `merge_spans_columns`                                                                           | Nothing was written. Unmerge the cells on those rows.                                                                                       |
| `parent_rows_conflict`                                                                          | Two rows of one parent give different values (letter case counts). The whole family is refused.                                             |
| `invalid`, `empty`, `required`, `too_many`, `request_invalid`, `refused`                        | Correct the named field on the listed rows.                                                                                                 |
| `phone_leading_digit_lost`                                                                      | The phone cell is a number that lost its leading zero or plus. Make it a text cell.                                                         |
| `email_unavailable`                                                                             | The address is used twice, or by an existing parent or account.                                                                             |
| `family_blocked`                                                                                | The family was permanently deleted or anonymised earlier, so it is not loaded again. If it should come back, add it by hand in the app.     |
| `fingerprint_key_invalid`                                                                       | Nothing was written. The fingerprint key is missing, malformed, or not the one this database knows. See "The family fingerprint key".       |
| `owner_not_mapped`, `owner_not_found`                                                           | Add the owner to the mapping file, or check that the group or family exists and was loaded. A book needs exactly one parent with that name. |
| `duplicate_key_rows`                                                                            | Rows with the same key cells (to-do: Téma and Részfeladat; book: title and authors) differ elsewhere. Make the key cells different.         |
| `usage_invalid`, `…_inside_repository`, `…_unreadable`, `…_too_large`                           | Check the command and the two files.                                                                                                        |
| `mapping_invalid`, `mapping_repeated_entry`, `mapping_repeated_key`                             | Correct the mapping file at the listed positions.                                                                                           |
| `local_stack_refused`, `community_not_single`                                                   | Check the local stack, and that it holds exactly one community.                                                                             |
| `database_failed`, `connection_lost`, `unexpected_error`                                        | Loading stopped. What was stored is whole; running again is safe.                                                                           |
| `tab_missing`, `tab_repeated`, `header_missing`, `header_repeated`                              | Nothing was written. Make each named tab and column header appear exactly once.                                                             |
| `too_many_rows`, `layout_invalid`                                                               | Nothing was written. Follow the `layout …` lines: reduce the rows, or correct the tabs, headers or merged cells.                            |
| `mapping_incomplete`                                                                            | Nothing was written. Correct the mapping entries or rows listed in the other lines.                                                         |
| `mapping_missing_table`, `mapping_unknown_key`                                                  | Add the missing table to the mapping file, or remove the key it does not know.                                                              |
| `not_found`, `not_a_parent`, `unknown`, `one_only`, `one_required`, `not_before_after_deadline` | The database refused the row. Check the named field, such as the owner or the dates, on the listed rows.                                    |

Fix what is reported and run again until nothing is refused. Records already loaded are left alone, so change a loaded
record in the app. A to-do or book row whose key cells you edit counts as a new one.

**After a family is permanently deleted or anonymised in the app**, a later run does not create it again: its rows are
refused as `family_blocked`, under its loaded name and under the name it had at the end. If the family really should
come back, add it by hand in the app.

### Starting over

Use this after a trial run, or when too much is wrong to correct in the app. It erases **all** local data of the default
schema, the audit log and everything entered by hand included.

1. `npm run db:reset -- --yes`. The reset removes only the sign-in accounts whose address starts with `public.`. It
   keeps accounts whose address does not, such as one made by accepting an invitation with an address from the parent
   tab, and such an account would make that parent's family be refused.
2. Delete each leftover account by its exact address. First check the name of the database container (it should be
   `supabase_db_waldorf-community-task-manager`), then run one command per address:

   ```bash
   docker ps --format '{{.Names}}'
   ```

   ```bash
   docker exec supabase_db_waldorf-community-task-manager psql -U postgres -d postgres \
     -c "delete from auth.users where lower(email) = lower('<address>')"
   ```

   It answers `DELETE 1` when the account was removed and `DELETE 0` when no account has that address. This deletion
   cannot be undone, and it is only for the local stack.

3. `npm run db:seed` to create the community (with its invented sample families), add any working group the mapping file
   names that the seed did not create, and give any administrator account an address that is not in the parent tab.
4. Run the load again.

## Test phases and quality checks

The phases run one after the other, and each one resets the schemas it uses, so no two runs share a schema at the same
time. Unit and component tests need no stack: they use injected test doubles. Only the database tests and the browser
specs use the stack.

| Phase                   | Commands                                                                                                                                                       | Schemas                            |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| Static checks           | `npm run format:check`, `npm run lint`, `npm run typecheck`                                                                                                    | none                               |
| Stack-free tests        | `npm test` (domain, scripts and delivery tests), `npm run test:coverage` (at least 80% lines, branches and functions across all production source)             | none                               |
| Database tests          | `npm run test:database:roles`, `test:database:stack`, `test:database:identity`, `test:database:directory`, `test:database:notifications`, `test:database:seed` | `public`, `worker_1` to `worker_4` |
| Shuffled database run   | `npm run test:database:shuffled` (every database test file in random order, to find hidden order dependence)                                                   | `public`, `worker_1` to `worker_4` |
| Build, bundle and smoke | `npm run build`, `npm run test:bundle` (the seed module and the service-role key are absent from the browser output), `npm run smoke:start`                    | none                               |
| Browser phase           | `npm run test:browser` (all three browsers), `npm run test:a11y` (only the accessibility checks)                                                               | `worker_1` to `worker_3`           |
| Security scans          | `npm run verify:security` (privacy, secrets, SAST, no-deploy, dependency audit with high and critical blocking)                                                | none                               |

**Warning: the database tests empty the database copies they use, and these include `public`, which holds your local
app data.** This applies to `test:database:stack`, `test:database:identity`, `test:database:directory`,
`test:database:notifications`, `test:database:seed`, `test:database:shuffled` (it runs whole files) and
`npm run verify:local`. Run them only when you agree to lose that data. To check the one-off load alone, run its
database test files (the ones named `tests/database/migration-…` in `test:database:directory`) on one separate worker
copy, one file or several at a time; without the name pattern they empty `public` too. Do not assume the pattern
protects any other test file.

```bash
node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern="in worker_3" tests/database/migration-run.test.ts
```

`npm run test:database:moved-clock -- <YYYY-MM-DD>` runs database tests as if today were that later date (by hand only;
CI does not run it). With a pretend clock in place, every SQL clock in the local stack's database container and the
JavaScript date of the test processes move; the clock starts at 12:00 Budapest time. The sign-in service, the data API,
the mail catcher, timers and the Mac's and Docker's clocks stay real. The command checks each moved clock before it runs
a test. It restarts the database container twice, so do not use the app while it runs.

Because the sign-in service keeps the real clock, for the length of a run a database trigger moves the session times that
service writes for test accounts to the pretend date. Addresses that start with `public.` (the groups that run "in
public", and the app's own seeded accounts) are included only with `--wipe-app-data`. It changes no app rule (the 30-day
session limit stays), and the command runs no test unless a probe shows that a new session is moved and a 31-day-old one
stays old. To stay on a worker copy:

```bash
npm run test:database:moved-clock -- 2027-07-06 --name-pattern "in worker_3" tests/database/weekend-picks.test.ts
```

A run without file names covers every file of the `test:database:*` lists. The command refuses to start without
`--wipe-app-data` (your agreement that the run may empty or change `public`) unless both of these hold: the name pattern
is exactly `in worker_1`, `in worker_2`, `in worker_3` or `in worker_4`, and you name the test files. Even then it
refuses `seed.test`, `reset.test`, `identity-config.test`, `identity-email-change.test` and `identity-password-rule.test`, which
work on the app data. That list is kept by hand: before you name a new file without the flag, check that it stays on a
worker copy.

**What a run leaves behind in your app data.** The cleanup removes the pretend clock, the trigger and future-dated test
sign-in sessions. It does not remove other rows written under the pretend date.

- **After a worker-copy run:** the app's own sign-in lockout writes to `sign_in_attempts` in the schema it runs against,
  so wrong-password attempts made by test users can stay there, dated in the future. They can only lock that test
  address (five within 15 minutes), not the app's seeded accounts; the daily check only deletes old rows from the
  table. You can keep using the app. To remove the rows, reset the app data as below (this also removes everything else
  in it).
- **After a run with `--wipe-app-data`:** `public` holds whatever the last tests wrote, and any of those rows may be dated
  in the future, including the records of the daily checks, reminders and emails. Their effect on the app was not
  checked. Reset before you use the app again: `npm run db:reset -- --yes`, then `npm run db:seed`. **This empties your
  local app data**, which such a run has already replaced with test data.

Only one run or cleanup can be active at a time: the command keeps a lock file,
`~/.cache/waldorf-moved-clock/run.lock`, and a second start (also `--cleanup`) refuses and changes nothing. After the
tests, and before the cleanup, it checks the clocks again; if any is back on the real date, the run fails whatever the
tests said.

The command needs one extra file, which it does not download: Debian's
`libfaketime_0.9.10-2.1_arm64.deb` (arm64 only,
`http://ftp.debian.org/debian/pool/main/f/faketime/libfaketime_0.9.10-2.1_arm64.deb`). Put it in
`~/.cache/waldorf-moved-clock/`, or set `MOVED_CLOCK_LIBFAKETIME_DEB` to its path. The command checks its SHA256 and uses
it only inside the database container.

The pretend clock is removed after a passed, failed or interrupted run. If the command was killed, it also leaves its
lock behind. First make sure no moved-clock command or test process is still running (the refusal names the process
number), then remove what is left with `npm run test:database:moved-clock -- --cleanup --override-lock`. If the command
itself cannot run, remove the clock by hand, delete the lock file, and check that the date shown is today's:

```bash
docker exec supabase_db_waldorf-community-task-manager rm -rf /etc/ld-nix.so.preload /etc/faketimerc /var/tmp/moved-clock
docker restart --timeout 60 supabase_db_waldorf-community-task-manager
docker exec supabase_db_waldorf-community-task-manager psql -U supabase_admin -d postgres -c "drop schema if exists moved_clock cascade"
docker exec supabase_db_waldorf-community-task-manager psql -U postgres -c "select now()"
rm -f ~/.cache/waldorf-moved-clock/run.lock
```

The pieces behind these commands can be run alone: `npm run test:domain` (the node test runner over `src/`),
`npm run test:scripts` (the tooling tests), `npm run test:delivery` (the component and page tests),
`npm run test:coverage:domain` and `npm run test:coverage:delivery` (coverage of each part), `npm run verify:manifests`
(the verification contracts), `npm run verify:evidence` (the aggregate report) and `npm run verify:no-deploy` (the
no-deployment scan).

Playwright runs Chromium against `worker_1` (port 3100), Firefox against `worker_2` (3101) and mobile Chrome against
`worker_3` (3102), one project after the other, each with its own production server. A shared helper resets and seeds the
project's schema before each spec file, and the specs sign in for real with the seeded accounts. Run `npm run build`
with the stack settings loaded first, and install the browsers once with `npx playwright install chromium firefox`.
If a browser run was interrupted, make sure ports 3100 to 3102 are free and retry. Set
`VERIFY_BROWSER_PROJECTS` to a comma-separated list (for example `chromium`) to run only those projects; the evidence then
names only the browsers that ran.

`npm run verify:local` is the canonical local acceptance command. It checks the toolchain and the verification
manifests, runs formatting, lint and types, all tests, every database stage, coverage, the scans, the build, the bundle
check, the start smoke and the full browser phase, and writes SHA-bound reports under `verification/reports/`. It exits
non-zero when any mandatory local evidence is missing, stale, malformed, unsafe or failing. The stack must be running
and its settings loaded into the terminal (see above) before you run it.

`npm run smoke:start` expects an existing `.next` build, starts it on a loopback port, polls readiness, checks that the
removed demo routes answer "not found", and always stops the server. Override the port or timeout with `SMOKE_PORT` and
`SMOKE_TIMEOUT_MS`.

Current Safari desktop and mobile Safari evidence is not produced here and stays `OUTSTANDING` until recorded on a
supported Apple environment. Supabase hosted-target checks, the scheduler, e-mail provider behaviour and Vercel
preview or staging also stay `OUTSTANDING` until a separate, approved, linked-target workflow runs them. The local
command accepts no target credentials and calls no hosted target.

### CI runs

This is a public repository, so GitHub Actions minutes are free. A pull request runs `npm run verify:local`, including
the full browser phase (Chromium, Firefox and mobile Chrome); a draft pull request is checked once it is marked ready for
review. CI runs the same steps as five parts at the same time, each on its own machine: the quick checks with the
database stages in order, the shuffled database run, and one part for each of the three browsers. The required
`Validate` check passes only when every part passed; it then builds the evidence report from their results. To run a
failed part again, use **Re-run failed jobs**; evidence older than 24 hours is refused, so after a day use **Re-run all
jobs**. On your own computer `npm run verify:local` still runs everything in order. The same full check runs every Monday at 03:00 UTC and whenever the workflow is started by hand from the
**Actions** tab (**Run workflow**). A push to `main` does not repeat the validation: the squash-merged change was
validated on its pull request. Changes that touch only `aidlc/` workflow records start no run.

### CI build evidence

After a change is merged to `main`, CI rebuilds the application with build-only placeholder settings and uploads a `build-evidence-<commit>-<attempt>` Actions artifact (synthetic build only; anyone signed in to GitHub can download artifacts of a public repository). It contains
`next-build.tar.gz`, the CycloneDX `sbom.cdx.json`, `build-metadata.json` with the commit and workflow run details, and
`SHA256SUMS`. Download it from the workflow run's **Artifacts** section and run `sha256sum -c SHA256SUMS` in the
extracted directory to check the files. Evidence expires after 14 days.

These files are unsigned build records. They do not provide cryptographic provenance attestations; signed attestations
are not set up. The workflow uses ordinary Actions artifact storage.

## Hosting

The hosted test site (Vercel, Supabase, Gmail SMTP, GitHub Actions) is set up and run by hand from
[docs/hosting-runbook.md](docs/hosting-runbook.md). Releases are off until the repository variable
`HOSTED_RELEASE_ENABLED` is `true`; each release then waits for the owner's approval of the `hosted-release`
environment, applies the migrations first and deploys after them. Local commands never deploy anywhere.

| Command                        | What it does                                                                                                         |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `npm run db:migrate:hosted`    | Release workflow only: applies the migrations to the hosted database (`-- --check` applies nothing and counts them). |
| `npm run hosted:release-guard` | Release workflow only: the switch, trigger, validated-commit, reachability and not-older checks.                     |
| `npm run hosted:smoke`         | Release workflow only: the hosted smoke check.                                                                       |
| `npm run hosted:uptime`        | The six-hourly readiness check of the hosted site.                                                                   |
| `npm run hosted:time-gate`     | Lets a timed run go on only at its Budapest time.                                                                    |
| `npm run verify:client-keys`   | Scans the built browser files for Supabase keys (part of `verify:local`).                                            |
| `npm run verify:workflows`     | Checks the workflow files: pinned actions, read-only permissions, guard and environments (part of `verify:local`).   |

## Real personal data

The real parent workbook must never be committed. It is listed in `.gitignore`, the privacy scan fails when a workbook
or other file with personal data is tracked, and the report
[`verification/reports/u5-workbook-and-known-limits.md`](./verification/reports/u5-workbook-and-known-limits.md) states
how the git history was cleaned and the known limits.

## AI DLC Version

[2.5.11] - 2026-07-24

## Disposable current-role database verification

Use Node24/npm11 and PostgreSQL18 tools (`psql`, `initdb`, `pg_ctl`). On macOS the approved Homebrew package is
`postgresql@18`; the harness locates `/opt/homebrew/opt/postgresql@18/bin` directly. On Linux expose PostgreSQL18's
binary directory on `PATH`. Missing tools or a different major version fail verification; checks are never skipped. CI
installs the PostgreSQL18 packages using the
[official PostgreSQL Apt instructions](https://www.postgresql.org/download/linux/ubuntu/) and disables creation of a
default package cluster before installation.

```sh
npm run test:database:roles
```

This mandatory check is also part of `npm run verify:local`. It creates only a fresh temporary cluster with a private Unix
socket, no TCP listener and invented supported-schema records. It executes the actual current-role migration and asserts
preservation, generation/repeat behavior, negative preflight, instrumented rollback, observed concurrent lock exclusion,
scoped RLS and redacted governance evidence. Each command and SQL statement has a deadline; the runner stops its owned
cluster and removes its temporary data in cleanup. It never reads deployment connection strings or uses an existing
cluster. Sandbox environments must permit PostgreSQL shared memory.

This proves actual disposable PostgreSQL behavior for the declared supported schema. It does not prove compatibility with
an unlinked deployment, issuer configuration or privileged production writer.

## License

The code of this project is released under the [MIT License](./LICENSE). The AI-DLC workflow files in `.claude/`,
`.codex/`, `.agents/` and `.aidlc-archive/` come from [awslabs/aidlc-workflows](https://github.com/awslabs/aidlc-workflows),
which is published under the MIT-0 licence. Third-party packages keep their own licences.
