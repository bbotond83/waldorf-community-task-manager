# Code Summary: Ovis tábla quick fixes

All 15 plan steps are done (13 to 15 are the review changes). Nothing is committed, pushed or opened as a pull request.

## Review changes (R-02, R-03)

- `weekend_pick_assign` now checks the slot itself, after the access checks and before `weekend_pick_step`, so an input refusal comes first even for a week that needs no pick. The input-code exception in the refusal handler is gone, and the lock comment is corrected.
- New regression test: unknown, missing and `shelter_cleaning` slots on a week moved to a family that needs no pick. `weekend-picks-support.ts` accepts a null slot.
- `worker_3` was rebuilt with `npm run db:worker -- worker_3 --reset`. Reported results: five database files 100/100; data and middle-layer tests 50/50; lint, format check and type check pass. Public data, functions and migration records unchanged. `worker_1`, `worker_2` and `worker_4` were not rebuilt.
- Not rerun in this round (no application or dependency change): `npm test`, screen tests, `npm audit`, CSS lint. The new test was not run against the earlier migration text.
- The builder saw the plan's boxes for Steps 1 to 12 cleared during this round (likely when the revised plan was approved); they were ticked again.

## Files

New:
- `supabase/migrations/20261078_weekend_pick_assign_family.sql`

Changed (application):
- FR1: `src/application/contracts.ts`, `src/application/rota-facade.ts`, `src/data/rota.ts`, `app/admin/_components/UnpickedList.tsx`, `app/admin/rota-actions.ts`
- FR2: `app/_checklists/ChecklistScreens.tsx`
- FR3: `app/_events/EventForms.tsx`
- FR4: `package-lock.json` (`package.json` unchanged)

Changed (tests): `tests/database/weekend-picks.test.ts`, `tests/database/weekend-picks-races.test.ts`, `tests/database/weekend-picks-support.ts`, `tests/database/rota-contracts.test.ts`, `tests/database/data-adapters.test.ts`, `src/data/rota.test.ts`, `src/application/rota-facade.test.ts`, `tests/integration/rota-weekend.test.tsx`, `tests/integration/admin-extended-actions.test.ts`, `tests/integration/checklist-screens.test.tsx`, `tests/integration/event-screens.test.tsx`

## Decisions

- The four-input `weekend_pick_assign` is dropped. The new one requires the shown family, includes it in the repeated-request fingerprint, and compares it after `weekend_pick_step` (also when nothing changed). A step refusal becomes `VERSION_CONFLICT` when the family has moved, except input refusals. The notice goes to the shown family. No lock is added; `weekend_pick_step` and `weekend_pick_set` are unchanged.
- `weekend_unpicked_list` also returns `family_id`. The screen sends it back; the request key is `assign:<week>:<job>:<family>:v<version>`.
- The whole "all done" sentence is now bold (before, only its first sentence was). Display conditions are unchanged.
- Both sign-up forms share one hint text.

## Tests

- New database tests cover: family required, allowed, outdated screen, which refusal wins, repeated click, forced two-people-at-once order, and list-to-pick using the list's own `family_id` (NFR2.1).
- Screen and layer tests cover the sent family and key, the admin action, the conflict sentence, a missing or invalid family id, the exact checklist text and the hint on both forms.
- No new test file, so the `test:database:*` lists are unchanged. No new test e-mail address or phone number.

Runs, as reported by the builder:
- Five database test files on the `worker_3` copy only: 99/99 (baseline 91/91). Public data: content checksum identical before and after.
- `src/data/rota.test.ts`, `rota-facade.test.ts`, `notification-use-cases.test.ts`: 50/50.
- Six listed screen and pin test files: 91/91.
- `npm test`: exit 0 (789 `src`, 442 `scripts`, 1404 Vitest).
- Lint, CSS lint and type check pass. Format check failed once on one test file, which was reformatted; it then passed.
- `npm audit`: 7 moderate before, 0 after `npm audit fix` without `--force` (15 development packages changed, 1 added: `typescript-eslint` family 8.67.0 to 8.74.0, `minimatch` 10.2.6 to 11.0.10 and its dependencies).

## Tests not executed

- `npm run verify:local` (coverage floor, production build, start smoke, browser and accessibility tests, security and privacy scans, full and shuffled database runs): it wipes local `public` data and needs the owner's approval. It belongs to Build and Test.
- No screen was checked in a running app. Local `public` has no migration `20261078`, so the admin unpicked list and assignment do not work against it until it is migrated.

## Deviations

- `data-adapters.test.ts` first ran against the new code after Step 5 instead of Step 4, because it needs the Step 5 TypeScript changes.
- Test-after: the new regression tests were not run against the old function or screens to see them fail.
- The Step 6 box was ticked just before one test fixture gained `familyId`; that file passed in Step 8.
- The database first refused to start because its ports were reachable from the network. The builder stopped; the owner started it.
