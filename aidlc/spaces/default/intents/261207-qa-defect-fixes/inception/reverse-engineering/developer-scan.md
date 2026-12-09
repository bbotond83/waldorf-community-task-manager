# Developer Code Scan: QA defect fixes

Repository: waldorf-community-task-manager. Commit: 8fffe356ee4e777909478ed6b1bc2e66b47fc421. Breadth: focused scan of the code behind the seven defects QA-36-01 to QA-36-07. Depth: Minimal. Method: reading and text search only; no tests, builds or programs were run.

Revision (owner feedback "Read migrations in full"): the eight key migrations behind sign-up, cancellation, `family_restore` and notices were read in full and each root cause was checked again against the full text. What the full reading changed or added is marked **Revision** below.

Migration shorthand: `Mnnn` is the file in `supabase/migrations/` whose name starts with `20261nnn`. Only the latest definition of a database function is live; every location below is the latest one found by searching all migration files.

## Developer Code Scan Results

### Scan Coverage
- **Analyzed deeply**:
  - app/szulo/feladatok/ (duty list, duty detail, cancellation page, swap page)
  - app/szulo/actions.ts
  - app/admin/jovahagyasok/ (approvals list and detail)
  - app/admin/archivum/ (archive list and detail)
  - app/admin/adatvedelem/ (data lifecycle page)
  - app/admin/_components/AdminMutationForm.tsx
  - src/data/parent-port.ts
  - supabase/migrations/20261038_notifications_hooks.sql
  - **Revision, read in full**: supabase/migrations/20261032_lifecycle.sql, 20261047_community_foundation.sql, 20261050_notices_and_timed_run.sql, 20261053_full_rotas_and_weekend_picks.sql, 20261059_swaps_and_duty_changes.sql, 20261062_swap_review_fixes.sql, 20261073_removal_and_anonymisation.sql, 20261075_swap_pick_race_fixes.sql
- **Read only in the sections the defects depend on** (not claimed as deep): M048 `duty_list`, `duty_rota_managed` and the `assignment_remove` notice call; M056 `duty_get` (1704-1743); M079 `platform_idempotency_check` (34 onward); M083 restore comment (210-215); M084 `lifecycle_list`, `lifecycle_candidate`, `lifecycle_run_core`, `lifecycle_run` and `assignment_assign` (219-312, 320-561, 569-604); src/data/admin-tasks.ts `listApprovals` (300-336); src/data/admin-records.ts (25-175, 460-500); src/application/parent-facade.ts (207-228); src/application/admin-facade.ts (126-194); src/application/contracts.ts model types (141-162, 1219-1229); app/admin/actions.ts restore path (82-87, 230-250).
- **Read outside the snapshot set** (needed to locate QA-36-06; not claimed): app/admin/advanced-actions.ts `runLifecycleAction` (68-108).
- **Skimmed only**: the rest of app/szulo/, app/admin/_lib/, app/admin/_components/, app/admin/nyilvantartasok/, app/admin/parent-actions.ts, app/admin/rota-actions.ts, src/, the other files in supabase/migrations/, tests/database/ (test files located by text search; a few assertions read in excerpt).
- **Left out**: node_modules/, .next/, coverage/ and other build output; AI-DLC's own install (.claude/, aidlc/).

### Packages Found
- waldorf-community-task-manager — one npm package — TypeScript, SQL — Next.js web app over a local Supabase stack. Unchanged from the existing CodeKB (`code-structure.md`).

### Build System
- **Type**: npm scripts (unchanged; see the existing CodeKB `technology-stack.md`)
- **Config Files**: package.json, vitest.config.ts, playwright.config.ts (not re-read)
- **Build Dependencies**: none new

### APIs Discovered
- Server actions — app/szulo/actions.ts (`signUpAction`, `requestCancellationAction`, `requestSwapAction` and others); app/admin/actions.ts (`restoreRecordAction`, `decideApprovalAction`); app/admin/advanced-actions.ts (`runLifecycleAction`).
- Database functions on the defect paths — `duty_get`, `duty_list`, `duty_sign_up`, `assignment_assign`, `cancellation_request`, `cancellation_list`, `cancellation_decide`, `family_restore`, `lifecycle_list`, `lifecycle_run`, plus internal `coordination_duty_view`, `duty_sign_up_core`, `duty_standing_check`, `notification_after_place_added`, `notification_notify_family`, `notice_send`/`notice_send_core`, `dutychanges_notify`, `rota_notice_parents`, `lifecycle_blockers`.

### Frameworks & Libraries
- No change from the existing CodeKB.

### Test Coverage
- **Test Directories**: tests/database/ (node --test on the real local stack), tests/browser/ (Playwright), tests/independent/ (QA harness, not scanned)
- **Test Frameworks**: node --test, Vitest, Playwright
- **Coverage Config**: present (vitest.config.ts; SQL not measured)
- Tests touching the defect areas (located, not read in full): kernel-signup.test.ts (asserts the `signup_open` field of the duty view), notices-send.test.ts and notifications-adapters.test.ts (notice and delivery rows), notifications-handoff.test.ts (sign-up notices, restore), restore-reinvite.test.ts, removal-commands.test.ts, kernel-family.test.ts, lifecycle.test.ts (restore, all shortly after archiving), swaps-support.ts and swaps-*.test.ts (cancellation requests), identity-catalogue.test.ts (lists `notification_notify_family` and `notification_after_place_added` as internal).

### Code Quality Indicators
- **Linting**: unchanged (ESLint, Prettier, Stylelint as blocking scripts)
- **CI/CD**: unchanged (.github/workflows/ci.yml, not re-read)
- **Documentation**: migration headers carry rule IDs; the M038 header table states the old notice design that predates email delivery.

### Technical Debt Signals
- Two notice producers coexist: the U4 helper `notification_notify_family` (M038:45-57) writes only the in-app notice; the U5 `notice_send_core` (M050:306-381) writes the notice and its queued email. Sign-up confirmation, admin assignment and admin place removal still use the old helper, although `sign_up_confirmed` and `place_removed` are already registered notice kinds for `notice_send` (M050:66, 70).
- The duty view computes `signup_open` (M047:1727) but its `state` ignores it, and the TypeScript model drops the field. The model also allows an `ineligible` state that no database code produces, although the sign-up wrapper refuses ineligible families (M053).
- The approval list adapter discards fields the database already returns (reason, creation time, duty start).
- The lifecycle page keeps each run's result inside a form that disappears once the run succeeds.
- The 30-day archive window exists only in `lifecycle_blockers` (M032:8-19); restore does not use it.

## Per-defect Root Causes

### QA-36-01: sign-up offered after start or closure (confirmed; Revision: extended)
- Screen: app/szulo/feladatok/[id]/page.tsx:74 shows the sign-up form whenever `duty.state === "available"`.
- Database: `coordination_duty_view` (only definition, M047:1718-1743) returns `state = 'available'` for any task that is not full and has no own place (M047:1735), even when `status <> 'open'` or `starts_at <= now()`. It computes `signup_open` for exactly that condition (M047:1727) but does not use it in `state`. `duty_get` (M056:1704-1743) and `duty_list` (M048:1367-1388) pass the view through and leave out cancelled tasks.
- Adapter: src/data/parent-port.ts `toDetail`/`toListItem` (58-85) do not map `signup_open`, so the screen cannot tell.
- The command already refuses: `duty_sign_up_core` (only definition, M047:1805-1887) aborts with `DUTY_CLOSED` when `status <> 'open' or starts_at <= now()` (M047:1865-1866).
- **Revision**: the live `duty_sign_up` wrapper (M053:309-331) refuses two more cases before the core runs: `DUTY_ROTA_MANAGED` for rota duties (`duty_rota_managed`, latest M068) and `DUTY_INELIGIBLE` from the family standing check (`duty_standing_check`, M053). The view reflects neither, which is why the model's `ineligible` state is unused. A closed or started duty that is also full shows `full`, not `available`, so it is not affected. A cancelled event sets its tasks to `closed` (M047 `event_save_core`), so those duties are also offered today.
- Fix direction: either derive a closed state in the view (new migration after M084) or map `signup_open` into the model and gate the form on it. kernel-signup.test.ts already asserts `signup_open` is present.

### QA-36-02: blank cancellation reason cannot be submitted (confirmed)
- Browser: app/szulo/feladatok/[id]/lemondas/page.tsx:72-79, the textarea has `required` (line 76).
- Server action: app/szulo/actions.ts:139 calls `validateProtectedReason` (275-278), which uses `normalizeRequiredText`, so a blank reason is a validation error even without the browser check.
- The database already allows it: `cancellation_request` (latest M075:271-366) stores `nullif(btrim(coalesce(p_reason,'')),'')` (M075:319) and only refuses a reason over 500 characters; the facade and port pass `reason` as optional. **Revision**: no database change is needed; the full reading found no other check on the reason, and `swap_request` (M075) treats its reason the same way.
- Note: `requestSwapAction` (actions.ts:35) and the swap page (csere/page.tsx textarea `required`) share the same helper. Only the cancellation rule is in this intent's queue.

### QA-36-03: approver does not see the reason (confirmed; Revision: supported)
- Database already returns it: `cancellation_list` (latest M059:1484-1520) includes `reason` (1510) to super admins and to group admins within reach of non-rota duties; everyone else is denied.
- **Revision**: M059:86 revokes table reads on `change_requests` and states the reason is shown to the two families and administrators only, so showing it to the deciding administrator matches the database design. `cancellation_decide` (latest M062) does not read the reason; family removal (M073 `family_archive_core`) clears request reasons.
- Adapter drops it: src/data/admin-tasks.ts `listApprovals` (312-336) maps only id, title, state and version into `AdminItemModel` (contracts.ts:1219-1227, which has no field for it).
- Screen: app/admin/jovahagyasok/[id]/page.tsx reads the item from the list (26-29) and shows a fixed text that says the details contain no personal data (60-63) instead of the reason. The approvals list header (jovahagyasok/page.tsx) also says protected reasons are hidden. This copy reflects an earlier design choice that QA now treats as superseded (QA source S-07 Q12).

### QA-36-04: no urgent label for cancellations under 48 hours (confirmed)
- Not implemented anywhere: no `urgent` field, flag, or label exists in app/, src/ or supabase/migrations/ (text search).
- The inputs exist: `cancellation_list` returns `created_at` and `task_starts_at` (M059:1508-1510); the adapter drops both (admin-tasks.ts:320-331).
- **Revision**: `cancellation_list` shows an open request whose duty has started as `expired`, so the urgent label applies only to open requests whose duty has not started. `cancellation_request` sends no notice to administrators (M075), so the label is the only urgency signal.
- Rule as QA records it (domain-map O-09, oracle-gaps C-05): a request submitted before the duty start and within 48 hours of it is urgent, boundary at 48 hours inclusive, owner-confirmed on 2026-12-07. Where the rule is computed (database or adapter) is a design choice.

### QA-36-05: sign-up confirmation has an in-app notice but no email row (confirmed; Revision: refined)
- `duty_sign_up` (M053:309-331) calls `notification_after_place_added` (M038:60-72) after a success that is not a replay. That function calls `notification_notify_family` (M038:45-57), which inserts into `notifications` only, and also calls the reminder planner, which a fix must keep.
- The email outbox row is written only by `notice_send_core` (only definition, M050:306-381, the `queued` insert into `email_deliveries` at 374-377). The cancellation decision reaches it through `dutychanges_notify` → `notice_send` (M059:417-426), which is why the rejection mail arrived in the same QA run.
- **Revision**: the `sign_up_confirmed` and `place_removed` notice kinds are already registered for `notice_send` with the task facts function (M050:66, 70; facts latest M053:2059-2098). The same pattern is used by rota publishing and weekend picks in M053: `notice_send(rota_notice_parents(family), kind, 'task', task, once_key)`. So the fix needs no new kind, only a new producer call and a once key.
- Same gap, not in the queue: `assignment_assign` (latest M084:569-604) uses the same hook, and admin place removal (`assignment_remove`, latest M048, via `notification_after_place_removed`, M038:75-87) uses the same helper. `duty_create` adds places with no notice at all.
- Differences to keep in mind when switching producers: dedupe keys differ (`kind:target_type:ref:parent:suffix` vs `once_key:parent`); `notice_send_core` also requires the parent and the parent's account to be active (M050:349-353; `rota_notice_parents` adds the active-family check), while the old helper only needs an account id; `notice_send` is granted to no role, so only definer functions can call it.

### QA-36-06: finalisation shows no result message (confirmed; Revision: extended)
- The action builds an outcome-specific message: app/admin/advanced-actions.ts `runLifecycleAction` (68-108) picks `LIFECYCLE_TEXTS.success.deleted` or `.anonymized` (89-94).
- The same action calls `revalidatePath("/admin/adatvedelem")` (line 88). The page re-renders its list; the run family is no longer archived-and-unanonymised, so `lifecycle_list` no longer returns it.
- The form and its status message live inside that family's list item: app/admin/adatvedelem/page.tsx:47-66 renders `LifecycleRunForm` per candidate; the message is rendered inside the form (AdminMutationForm.tsx:77-109). When the item disappears the message disappears with it.
- **Revision**: the database keeps the outcome for repeats. M073 added stored result details; the live `lifecycle_run_core` (M084:320-524) stores `{outcome, audit_event_id, steps}` (515-518) and a repeat with the same key returns them with code `replayed` (359-360). So the fix is a screen change; the repeat can show the same result. A repeat currently has no wording that tells it from a first success.

### QA-36-07: restore succeeds after the 30-day window (confirmed; Revision: extended)
- `family_restore` (latest M073:909-972; M083:213-215 only adds a comment) refuses only when the family is not archived or already anonymised (M073:954-955). It never reads `archived_at`, then clears it (961).
- The window exists only in `lifecycle_blockers` (only definition, M032:8-19): `archived_at > now() - interval '30 days'` is the grace period. Restoring should be refused exactly when that blocker is gone, so the two rules share one boundary (at 30 days the family is no longer restorable and becomes eligible for the lifecycle).
- **Revision**: `lifecycle_blockers` also returns `hold` for an open lifecycle hold; restore ignores both blockers. `family_restore` takes no standing lock of its own (M073). Archiving runs the eleven removal steps (M073 `family_archive_core`, latest M079): future places freed, open requests ended, reasons cleared, notices and deliveries deleted. Restore reactivates the family, its parents (except anonymised ones) and children, but none of that cleared data returns; this matches the existing restore rule and is not part of the defect.
- The archive detail offers restore to every super admin regardless of age: app/admin/archivum/[id]/page.tsx:78-96. The record read does not fetch `archived_at` (src/data/admin-records.ts:38, family columns `id,display_name,status,version`).
- The restore refusal maps through `RESTORE_CONFLICT` → `conflict` (src/data/results.ts:19); a new refusal code needs a mapping and Hungarian copy.
- Existing restore tests restore shortly after archiving, so a window check should not break them; restore-reinvite.test.ts sets `archived_at` 40 days back only before lifecycle runs.

## Handoff Summary
- **Intent-relevant finding**: the full reading of the eight migrations confirmed all seven root causes; none changed. Five defects are gaps between layers where one layer already has the right data or rule: the duty view computes `signup_open` but its state ignores it (M047:1727 vs 1735); the cancellation command accepts a blank reason but the form and action require one (lemondas/page.tsx:76, actions.ts:275-278); `cancellation_list` returns reason, request time and duty start but `listApprovals` drops them (M059:1508-1510 vs admin-tasks.ts:320-331); sign-up uses the old in-app-only notice helper instead of `notice_send`, although the `sign_up_confirmed` kind is already registered (M038:60-72 vs M050:66, 374-377); the 30-day window lives only in `lifecycle_blockers` and `family_restore` ignores it (M032:13 vs M073:954-961). QA-36-04 (urgent label) is not implemented at all, and QA-36-06 is a screen-structure problem (message inside an unmounted list item, adatvedelem/page.tsx:47-66 with advanced-actions.ts:88); the database already replays the stored outcome (M084:359-360).
- **What the full reading added**: QA-36-01, the wrapper's rota and standing refusals are also invisible to the view; QA-36-05, no new notice kind is needed and the M053 pattern can be followed; QA-36-06, repeats can show the stored outcome; QA-36-07, restore ignores the `hold` blocker as well.
- **Risks / follow-up**:
  - Database fixes must be new forward-only migrations after M084; redefined functions keep `revoke all` and explicit grants (team rule), and new functions must be added to tests/database/identity-catalogue.test.ts and, for notice producers, src/data/notification-use-cases.test.ts (project rule).
  - Any database rule change needs the six-case test list (allowed, refused, out of reach, outdated screen, repeated click, two at once); new database test files must be added to the `test:database:*` scripts by hand.
  - Showing the reason (QA-36-03) changes a privacy-related screen text and reach decision; group admins within reach already receive the reason from the database. Confirm with the owner that both super admins and in-reach group admins may see it.
  - The 48-hour rule (QA-36-04) has no BR ID in the code; it comes from an owner confirmation recorded in the QA material. The swap reason requirement shares code with the cancellation reason (QA-36-02) and is not in the queue.
  - Switching sign-up to `notice_send` will also add email for admin assignment unless scoped; admin place removal has the same in-app-only gap. Keep the reminder planner call.
  - The live `family_archive_core`, `platform_idempotency_check` (M079) and `lifecycle_*` functions (M084) were read only in sections; a restore check that takes locks must follow their lock order.
  - QA-36-06's root cause is in app/admin/advanced-actions.ts, which was outside the snapshot set; it was read but is not recorded as deep coverage.
