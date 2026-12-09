**Collaborator:** developer-agent

# Developer Code Scan (Focused)

## Developer Code Scan Results

### Run Record
- Intent: 261209-fresh-qa-seed (scope bugfix, Minimal depth); Breadth: FOCUSED
- Snapshot head_commit: f46ab04745a4168ac857abd6cda113cc9408ec60
- Read only; no tests or builds run. Observed counts (19 families) come from the task brief and were not re-measured.

### Scan Coverage
- Deep: scripts/qa/cli.ts (prepare, lines 328-492), playwright.independent.config.ts, package.json (qa:* scripts), verification/independent/config.json, tests/independent/browser/complete-visible.spec.ts (lines 50-75), complete-routes.spec.ts (lines 30-75), targeted greps over tests/independent and support/pilot-fixtures.ts.
- Skimmed only (outside the snapshot paths, as the brief allowed): scripts/db/seed.ts (arguments, size choice), scripts/db/seed/data.ts (SEED_SHAPES, buildSeedPlan, rotaPlan), scripts/db/seed/write.ts (rota_plans insertion via grep).
- Not scanned: .claude/, aidlc/, supabase migrations, the remaining spec bodies.

### Findings

**1. How the QA stack is seeded** (scripts/qa/cli.ts `prepare`)
- Migrates schemas public and worker_1..worker_4, then runs `scripts/db/seed.ts --schema worker_1` with no `--large` flag (cli.ts lines 468-471). In seed.ts the size is "large" only if the `large` flag is present, otherwise "small" (seed.ts line 110).
- Then writes `actors.json` for parent-1, parent-2, group-admin-1, teacher-1 and super-admin using `fixture.seedAccount(schema, tag, "small")` (cli.ts lines 472-482). The small size is hard-coded in two places.
- `qa:reset` only clears the mail queue (cli.ts lines 322-326). It does not reseed.

**2. What each seed size contains** (scripts/db/seed/data.ts)
- `SEED_SHAPES`: small = 6 families, 2 groups; large = 30 families, 3 groups (lines 31-34).
- `buildSeedPlan` default rota plan state: "draft" for small, "published" for large (line 574). A published plan gets 6 weekend picks (lines 1311-1318). The small plan has no published rota plan, so no rota_weeks tasks with `p.status='published'`.

**3. Where the expectations come from**
- COMP-NFR (complete-visible.spec.ts line 63): `count(*) from families where status='active'` must be >= 20, plus at least one school year of >= 280 days (the seed's year is 2026-09-01 to 2027-06-30, so that part is satisfied). The 20 is a hard-coded literal that the small seed (6 families) cannot meet alone. The brief reports 19, so about 13 families come from earlier specs: tests run in file order with workers=1 and fullyParallel=false (playwright.independent.config.ts), and `familyFixture` in support/pilot-fixtures.ts inserts a new family for every call. The count therefore depends on how many fixture families earlier specs created, which varies with test order, run history and Chromium-only runs. This 6 + 13 split is an inference.
- COMP-ROUTE (complete-routes.spec.ts lines 49-55): `one(...)` joins tasks, assignments, rota_weeks and rota_plans and requires a task for parent-1's family with `origin_kind='rota_week'`, assignment active, plan `status='published'` and `starts_at>now()`. A small seed has only a draft plan, so the query returns no row and the helper fails. This is a hard dependency on seed data, with no fixture creating it in that spec.
- The published-plan fixtures that do exist are in complete-workflows.spec.ts (line 654) and pilots-duty.spec.ts (line 553). They insert their own plan for a new family (not parent-1's) and run after complete-routes alphabetically, or are scoped to other families.

**4. Likely root cause**
- Earlier QA stacks passed because their data was not a pristine small seed: the dataset had either the large seed (30 active families, published plan with picks) or leftovers from earlier runs. A fresh `qa:prepare` seeds only the small set, so both preconditions fail. All four failures (COMP-NFR x3 viewports/projects and COMP-ROUTE) share this single cause: the seed size.
- The check is not date-dependent for the family count, but the route check relies on `starts_at>now()`, so a published plan must also have future weeks. Whether the large seed's published weeks are in the future at today's date (2026-12-09) was not verified; the school year runs to 2027-06-30. The seed has a moved-clock helper (scripts/db/moved-clock*.ts) that was not inspected.

**5. Options for the Plan stage (not decided)**
- A. Seed worker_1 with the large size in `prepare` (add `--large` in cli.ts line 470 and use "large" in `seedAccount` calls at line 478). Need to confirm the large set keeps the tags parent-1, parent-2, group-admin-1, teacher-1 and super-admin, that parent-1's family has a future published rota week, and that other tests (for example full-operations rota_plan_publish, which may expect a draft plan) do not assume a draft plan. Seed.ts documents that the rota timing spec asks for a draft on the large set via `rotaPlanState`.
- B. Keep the small seed and have the specs create their own prerequisites (active families up to 20, a published future rota week for parent-1's family). This is more code and changes test semantics.
- C. Relax or change the 20 threshold (not preferred: weakens an NFR check).

**6. Existing tests touching this area**
- scripts/qa/environment.test.ts, evidence.test.ts, docker-shim.test.ts, deliver-until.test.ts and retire-queued-mail.test.ts cover the QA scripts. None was seen asserting the seed size (grep not exhaustive; cli.ts itself has no colocated test). scripts/db/seed/data.test.ts and accounts.test.ts cover the seed shapes.
- verification/independent/RUNBOOK.md says "seeds its worker_1 with invented data" and does not state the size. It should be updated if the size changes. CHARTER.md was not read.

## Handoff Summary
- Cause: `qa:prepare` runs `db seed` with the default small size (6 families, draft rota plan). The independent tests need at least 20 active families and a published future rota week for parent-1's family, which only the large seed (30 families, published plan) provides, or leftovers from earlier runs.
- Change points: scripts/qa/cli.ts lines 470 and 478 (size), possibly verification/independent/RUNBOOK.md, plus a unit test for the QA command arguments if the project wants a regression test.
- Open checks for later stages: large seed account tags and parent-1 family future published week; effect on tests expecting a draft plan; the stale sourceSha in verification/independent/config.json (currently ce966c7, head is f46ab04), which may need updating by the QA tooling.
