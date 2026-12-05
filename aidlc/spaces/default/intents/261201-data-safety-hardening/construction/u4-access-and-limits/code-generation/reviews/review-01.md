## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-05T10:18:47Z
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Minor | tests/database/notes-privacy.test.ts > "reader and writer catalogue (NFR5.4)" test, reader and writer assertions | For the two readers, the check only confirms that one guarded `'note', case when` appears somewhere in the body. If a second, unguarded `'note', s.note` key were added to `event_get` or `checklist_get` (for example in a new nested list), the test would still pass. For writers, it only catches the literal key `'note',`. A writer that returns the note under another key (`'comment', c.note`) or through a `returns table (note text)` would not be caught. Today no such leak exists: I checked every function that names either table. | In each reader, require that every `'note'` key is the guarded form, for example by checking that the count of `'note',` equals the count of `'note', case when`. For writers, fail on any `.note` or `v_note` inside a `jsonb_build_object(` and on a `returns table` that lists `note`. | New |
| R-02 | Minor | tests/database/notes-privacy.test.ts > "the tables stay closed (BR2.3, NFR5.4)" and catalogue check | BR2.3 says no new policy, view or function may return the note column. The catalogue only scans function bodies, and the direct-read test only reads the two base tables. A future view over `event_signups` or `checklist_claims`, or a read policy, granted to `authenticated` would leak notes and neither check would fail. No such view or policy exists today: grep finds no `create view` or `create policy` naming either table. | Extend the catalogue test so it fails when any migration has a `create [or replace] view` or `create policy` that names `event_signups` or `checklist_claims`, or add such objects to a pinned list on purpose. | New |
| R-03 | Minor | supabase/migrations/20261080_access_and_limits.sql > 1a `event_get` (v_note_family / v_note_team) and 1b `checklist_get` | The family half of the note rule uses `identity_linked_parent()`, which needs no parent grant. The team half uses `checklist_in_team(event, current_parent_id())`, which does need one. So a coordinator with no parent grant (exactly the FR8 population) whose parent record is marked organiser on another group's event is not treated as part of that event's team and gets no notes there. This matches how `checklist_get` already decides team membership (D1), so it shares too little rather than too much, and it is not a leak. But no test pins it, and code-summary.md does not mention it. | Decide whether this is intended. If it is, note it in code-summary.md and add a test case to notes-privacy.test.ts. If it is not, base the organiser-list check on the linked parent in both reads. | New |
| R-04 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u4-access-and-limits/code-generation/unit-test-instructions.md > line 29 (session and notification command) | The instructions run `tests/unit/current-role-session.test.ts` with `node --test`, but it is a Vitest file. code-summary.md records that it was run with `npx vitest run`, yet the instructions were not updated, so Build and Test would follow a wrong command. | Split the command: run `npx vitest run tests/unit/current-role-session.test.ts` separately, and keep `src/data/notification-use-cases.test.ts` under `node --test`. | New |

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| (none declared) | not applicable | The brief declares no validation tools. As instructed, I ran no database tests. Findings come from reading the migration, the helper functions (`identity_linked_parent`, `current_parent_id`, `checklist_in_team`, `has_core_scope`, `platform_abort`), every `insert`/`update` on `checklist_claims` and `event_checklist_tasks` in the migrations, and the new and changed tests. |

**Checks that held up**

- **Note rule.** `v_note_family is not null and s.family_id = v_note_family` means a missing family never matches on either side: a teacher, a super admin with no parent record, an anonymised row or a typed-name claim. Only `event_get` and `checklist_get` return either note column (grep over all migrations).
- **Claim guard.** It fires on `before insert or update of task_id`, so the removal anonymisation (`set parent_id, family_id, note`) never reaches it. It locks the task row first, then counts. It is volatile, so the count after waiting for the lock sees claims committed in the meantime. Every function writer (`checklist_claim`, `checklist_claim_typed`, `checklist_add_task`) already holds the task row or has just created it, so the lock order family, then task, then claims holds.
- **Limit guard.** The `UPDATE` already holds the task row, so a lowered limit and a new claim take turns on that row.
- **Forced two-at-once tests.** They prove the guard itself. Without the trigger, the second insert would take only the foreign key's key-share lock and would not wait, so `start(..., mustWait=true)` would fail.
- **Test registration.** The three new files are registered in `test:database:directory` and in `shuffled-tests.ts`. Both guards are listed as `INTERNAL` in `identity-catalogue.test.ts`.
- **Seed re-run.** The `where not exists` insert avoids the before-insert trigger firing before `on conflict` is judged.
- **Fixed test list.** It is complete for BR2.1, BR2.4, BR3.1/BR3.3 and BR3.2. Where a case does not apply (BR1 two-at-once, W5), the functional spec's test table explains why.

### Summary

The note rule, both helper-limit guards and the forced two-at-once tests match the design, and I found no leak, lock-order problem or wrong refusal. The four Minor findings tighten the leak catalogue, pin one under-sharing edge case for coordinators without a parent grant, and correct one test command in the instructions.
