# Security Design: U4 Access, privacy and helper limit

## Context

Implements NFR5.1 to NFR5.8 (`security-requirements.md`, `observability-requirements.md`) on top of the functional design (`functional-spec.md` D1 to D4; `rules.md` BR2.1 to BR3.4). Settles the NFR review's points on the catalogue check, refusal codes, the version number and the notification test.

## S1 Note rule inside the two read functions (NFR5.1, NFR5.2)

At the start of `event_get` and `checklist_get`, after the existing session, community and event checks, compute two values once:

- `v_my_family`: the caller's family from the linked active parent, or null (teacher, super admin without a parent record).
- `v_note_team`: `checklist_in_team(event)` (edit rights, or the organiser list including event-role organisers; the super admin passes through edit rights).

Per row the note is included only when allowed:

```sql
case when v_note_team
       or (v_my_family is not null and s.family_id = v_my_family)
     then s.note end            -- null otherwise
```

`v_my_family is not null` makes a missing family on either side a non-match (NFR5.2); `=` with a null `family_id` is never true, so a typed-name claim's note reaches only the team. `checklist_get` already computes the team flag for the organisers' section; it reuses that value instead of calling the helper twice.

## S2 Tables stay closed (NFR5.4, part 1)

No policy, view or grant changes on `event_signups` or `checklist_claims`. A new test reads each table directly as `anon`, `authenticated` and `service_role` and gets no row (or a permission refusal for `service_role`, whose table rights are revoked).

## S3 What a hidden note reveals (NFR5.3)

The answer for a not-allowed reader is the allowed reader's answer with `note` null. The test compares both answers key by key, except `note`.

Accepted residual risk: each row's `version` rises when the row is edited (the touch-version trigger). A reader without note rights can see that a sign-up or claim was edited, not which field changed nor whether a note exists, because the same number rises for any other edit (adults count, typed name). Hiding `version` would break the outdated-screen protection the forms rely on, so it stays.

## S4 Catalogue check: readers versus writers (NFR5.4, part 2)

A test in `tests/database/` reads the final definition of every function from the migrations (the same file-order parsing `src/data/notification-use-cases.test.ts` uses) and lists every function whose body mentions a note column of either table. Each must be on a pinned list with a kind:

| Kind | Functions | Meaning |
|---|---|---|
| reader | `event_get`, `checklist_get` | may return a note; both apply S1 |
| writer | the sign-up insert and change functions, `checklist_claim`, `checklist_claim_typed`, the claim change function, the removal steps | write or empty a note; must not return it |

For writers, the test asserts that the body contains no `'note',` key in a built answer (the shape every read answer uses). A new function that mentions a note column fails until someone puts it on the list, which forces the reader-or-writer decision. Code generation fills in the exact writer names from the latest definitions.

## S5 Guard functions (NFR5.6)

Two trigger functions, `checklist_claims_check_limit` and `checklist_tasks_check_limit`, `security definer` with a fixed `search_path`, `revoke all ... from public, anon, authenticated, service_role`, no grant. They count every claim of the task whatever the writer could read.

- `tests/database/identity-catalogue.test.ts`: both added to the elevated-function list as `INTERNAL`, the same way as the existing `assignments_check_capacity`, so the existing "trigger functions out of reach" check covers them.
- `src/data/notification-use-cases.test.ts`: no change. It lists functions a signed-in account can call that change assignments; the guards are not callable and touch claims and tasks only.

## S6 Exact refusals (NFR5.7, NFR6.11)

Both guards raise through `platform_abort`, so callers answer with their existing envelope. Tests assert state, code and extra fields:

| Case | State | Code | Extra |
|---|---|---|---|
| New claim above the limit (insert, or claim moved to a full task) | `conflict` | `TASK_TAKEN` | none |
| New claim with neither parent nor typed name | `validation` | `request_invalid` | none |
| Limit lowered below the claim count | `validation` | `field_invalid` | `field: helpers_needed`, `reason: below_claims`, `claims: <count>` |

These are the same calls the functions already make (`20261067`: `TASK_TAKEN` in the claim functions, `field_invalid`/`below_claims` in the task save), so no new code reaches a caller. Through the functions the guard never fires first (BR3.4), so their answers are unchanged.

## S7 Coordinator rule (NFR5.5)

No code change. Database tests and page-level authorization tests pin BR1.1 and BR1.2 as listed in the functional design.

## Alternatives rejected

- A column-hiding view: needs a second read path to keep in step (functional design D2).
- Hiding the version number: breaks the outdated-screen check (S3).
- A catalogue check that allows note mentions only in the two readers: fails on the existing writers (NFR review, Major finding).
