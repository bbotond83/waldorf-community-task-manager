# Contract Summary

How the units in `unit-of-work.md` connect, one contract for each kind of boundary in `unit-of-work-dependency.md`. Entity shapes come from `components.md`; rules and non-functional targets come from `requirements.md`. Function names are proposed here and may be refined in Functional Design, but what crosses each boundary may not change without updating this document.

## Overview

All units live in one application and one database. Every boundary is a call to a named Postgres function inside the same database, so a whole operation succeeds or fails in one transaction. Nothing is sent over a network between units. There is **no public or external API**: the app has none today, and this work adds none. The screens call their own unit's functions through a facade; that is inside a unit and is not listed.

A consumer may only rely on a provider it reaches through `unit-of-work-dependency.md`, directly or through another unit.

## Contracts

| # | Provider Unit | Consumer | Mechanism | Owner |
|---|---|---|---|---|
| C1 | U1 | All units | Shared function convention | U1 |
| C2 | U1 | All units | Database functions (who is calling, what they may reach, admin grants) | U1 |
| C3 | U2 | U6, U8, U9, U13 | Database functions (school calendar) | U2 |
| C4 | U2 | U6, U8, U9, U10 | Internal database function (create duties and places) | U2 |
| C5 | U2 | U7, and U8's function in C19 | Internal database functions (change who holds a place) | U2 |
| C6 | U1 | U2 to U13 | Database functions (how a person or family is shown) | U1 |
| C7 | U4 | U8, U9, U10, U11, U12 | Database functions (membership and coordinators) | U4 |
| C8 | U5 | U6, U7, U8, U9, U10, U11, U12, U13 | Internal database function (send a notice or reminder) | U5 |
| C9 | U5 | U6, U7, U8, U9, U10, U11, U13 (contribute checks); External: the hosting schedule (later work) | Registry table and database function (the daily run) | U5 |
| C10 | U6 | U7, U8, U9, U10 | Database function (may this family hold a duty) | U6 |
| C11 | U6 | U7 | Internal database functions (rota rules and picks) | U6 |
| C12 | U6 | U9 | Database function (family on a rota week) | U6 |
| C13 | U10 | U11 | Database functions (event facts) | U10 |
| C14 | U9, U10, U11 | U12 | Database functions (coordinator page lists) | Each provider |
| C15 | U11 | U12 | Internal database function (add a task to a checklist) | U11 |
| C16 | U1, U2, U3, U4, U5, U6, U7, U9, U10, U11, U12, U13 | U14 | Internal database functions (preview and apply removal) | Each provider |
| C17 | U3, U12, U13 | U15 | Database functions (one-off load) | Each provider |
| C18 | U2 | U6, U8, U9, U10, U12 | Database functions (sign-up and done mark) | U2 |
| C19 | U8, inside the DutyChanges block of U7 | U8's screens | Database function (give up a slot) | U8 |
| C20 | U6 | U8, U13 | Database functions (family standing) | U6 |

## Contract Specs

### C1 Function convention

```yaml
shared-schema: function-convention
access: every new function starts with revoke all, then an explicit grant execute
callable_by_a_signed_in_user:
  command_inputs:
    p_idempotency_key: text, required
    p_expected_version: integer, required when changing an existing record
  result_envelope:
    state: success | validation | denied | conflict | invalidated | retryable | terminal
    reference: id of the affected record, or null
    code: stable refusal code, or null
  repeat_rule: a repeated key returns the stored result
  list_functions: return rows; a caller without access gets a denied refusal, never an empty list
internal_functions:
  meaning: called only from other functions and never granted to signed-in users
  idempotency: comes from the calling command
  shape: as stated in each contract
refusals: raised through U3R00 and rolled back
locks:
  order: within each step by ascending id
  steps: [family, rota week, weekend pick, change request, duty, place, checklist task, to-do task, book]
  who: every function that changes data takes its own locks in this order; a function touching two families locks both first
  naming: duty and place are the rows that team.md calls task and assignment
audit: role, consent, publishing, administrator interventions and migration runs (NFR4)
```

### C2 Caller, reach and admin grants

```yaml
shared-schema: caller-and-reach
functions:
  current_parent_id: returns uuid or null; null when the parent or grant is no longer active
  current_family_id: returns uuid or null
  has_community_admin: returns boolean; super admin
  can_manage_group(group_id): returns boolean; super admin or that group's coordinator
  can_read_community: returns boolean; every signed-in role in the community
internal_functions:
  grant_admin(parent_id, group_id): adds the working-group admin grant
  end_admin(parent_id, group_id): ends it
  rule: both run in the same transaction as the membership change; if one fails, the membership does not change
roles:
  parent: reads the community; writes for their own family and their own profile, claims and sign-ups
  kindergarten_teacher: reads the community; writes nothing; has no family
  group_admin: everything a parent may do, and manages their own working group
  super_admin: administers the whole community
  service_role: the existing Supabase service role; never available to a signed-in session; the only role granted C9's entry point and C17
rules:
  - A revoked right applies at the next request (NFR3)
  - A stale link never grants access (ADR-010)
  - A caller with no current_family_id gets the C1 denied refusal from every family-based command, including sign-up, swaps and done marks for a family's place
```

### C3 School calendar

```yaml
shared-schema: school-calendar
kind: internal
functions:
  school_year_for(date): returns school year id, or null when none
  school_weeks(year_id): returns rows of week_start, is_break; no rows for an unknown year
  changeover_date(year_id): returns date, or null for an unknown year
```

### C4 Create duties and places

```yaml
shared-schema: duty-create
function: duty_create
kind: internal
inputs:
  origin_kind: rota_week | weekend_slot | animal_slot | recurring_occurrence | event_task
  origin_id: uuid
  title: text
  category: text
  starts_at: timestamptz
  ends_at: timestamptz
  working_group_id: uuid or null
  place_holders: array with one entry per place; a family id, or null for an open place
  source: rota_publish | slot_generated | recurring | event_task | a value of the place source list
returns: { duty_id: uuid, place_ids: uuid array in place_holders order }
capacity: the length of place_holders
idempotency: exempt from a key; the same origin_kind and origin_id returns the existing duty and places
caller_rule: the caller checks eligibility before naming a family (C10 once U6 exists)
new_values: origin_kind and source are extended by the unit that needs one
```

Rota publishing passes the family; animal-care slots and event tasks pass null.

### C5 Change who holds a place

```yaml
shared-schema: place-holder-change
kind: internal
called_from: functions in the DutyChanges block only
functions:
  place_exchange(place_a, version_a, place_b, version_b): swaps the two families
  place_reassign(place, version, family): gives the place to another family
  place_release(place, version): frees the place
returns: the C1 envelope
refusal_codes: [VERSION_CONFLICT, DUTY_CLOSED]
rule: a duty that has passed cannot change
```

### C6 How a person or family is shown

```yaml
shared-schema: display-name
kind: internal
functions:
  parent_display_name(parent_id): returns the full name, or "korábbi tag" when the parent is removed
  family_display_name(family_id): returns the family name, or "korábbi család" when the family is removed or anonymised
rules:
  - Returns names only; contact details come only from U3's directory reads (ADR-008)
  - Never returns a child's name (FR5.6)
  - U14 sets the status these functions read
  - From the removal on, parent_display_name answers "korábbi tag" when the parent is removed or their family is removed or anonymised (U14, BR204.1)
```

### C7 Membership and coordinators

```yaml
shared-schema: working-group-facts
kind: internal
functions:
  group_members(group_id): returns parent ids of active members
  group_coordinators(group_id): returns parent ids of active coordinators
names: the two functions are named group_members and group_coordinators (fixed by U4's migration 20261051_working_groups.sql); both return a uuid array ordered by id, nothing for an unknown group, and neither is granted to signed-in users
uses: C2 grant_admin and end_admin
screens: read members through U4's own list function, which applies the directory rules (ADR-008)
```

### C8 Send a notice or reminder

```yaml
shared-schema: notice-send
function: notice_send
kind: internal
inputs:
  recipient_parent_ids: uuid array
  kind: a value of the notice kind list
  target_type: duty | change_request | todo_task | recurring_duty | event | book
  target_id: uuid
  once_key: text; the same key never sends twice to the same parent
returns: number of notices created
delivery: an in-app notice now, and an email through the job queue
failure:
  email: at most 3 tries, 15 minutes apart; the in-app notice remains; failure shown to the administrator
  caller: a failed email never fails the caller's transaction
content: no other family's contact details (NFR10)
new_values: kind and target_type are extended by the unit that needs a new value
```

U2 uses today's notice function until U6 moves its publishing notice onto `notice_send`.

Amended in U5 code generation: target type `duty` is stored as `task` (the duty's own task row), and `rota_plan` is a registered target type; kinds and target types are registered values (`notice_kinds`, `notice_targets`) added by each unit's migration. The email is a queued `email_deliveries` row; the delivery pass (claim, sweep, record) is service-role only and is run by `npm run timed:run`.

### C9 The daily run

```yaml
shared-schema: timed-checks
provider: U5 owns the run and the registry, and is complete with no checks registered
registry:
  table: timed_check_registry
  columns: [check_name, function_name, run_kind, is_active]
  run_kind: daily | friday_noon
  added_by: each contributing unit's own migration inserts its row; U5's function is not edited
entry_point:
  name: timed_checks_run_system(run_kind)
  callable_by: service_role only (ADR-006)
  triggered_by: a local command now; a real schedule in the hosting work
  time_zone: Europe/Budapest
each_check:
  signature: <feature>_due_check(now timestamptz)
  returns: { created: integer, skipped: integer }
  rule: safe to run twice on the same day
failure:
  a_failing_check: recorded, and the others still run
  a_registered_function_that_is_missing: recorded as failed, and the others still run
  record:
    table: timed_check_runs
    columns: [check_name, run_kind, started_at, outcome, created, skipped]
    visible_to: super admins, on the same screen as failed emails (C8)
checks: [weekend picks reminder, weekend picks alert (friday_noon), swap expiry, empty slots, fair share, recurring occurrences, event notices, unclaimed tasks, books held by leaving families]
```

Amended in U5 code generation (C9): the registry also holds `lock_step` (the order checks run in); `timed_checks_run_system(run_kind, moment)` takes an optional moment (default: now); a check record also keeps the SQLSTATE `error_code` of a failed check; a registered function that does not exist is recorded with outcome `missing`; and the delivery pass (`notice_email_sweep`, `notice_email_claim`, `notice_email_record`) is service-role only beside the run.

### C10 May this family hold a duty

```yaml
shared-schema: duty-eligibility
kind: internal
function: family_may_hold_duty(family_id, on_date)
returns: { allowed: boolean, code: text or null }
refusal_code: DUTY_INELIGIBLE
used_by: planning, assignment, sign-up and swaps (FR4.4)
read_only: true
```

### C11 Rota rules and picks

```yaml
shared-schema: rota-change-rules
kind: internal
called_from: functions in the DutyChanges block only, in the same transaction as the change
functions:
  rota_check_change(changes):
    changes: array of { place_id, new_family_id }
    returns: { allowed: boolean, code: text or null }
    refusal_code: ROTA_SAME_WEEK_CLASH
  rota_adjust_picks_after_change(changes):
    effect: moves the pick when the slot is still valid, otherwise asks the new family to pick
    returns: number of picks reopened
order: check before the change, adjust after it (ADR-011)
```

### C12 Family on a rota week

```yaml
shared-schema: rota-week-family
kind: internal
function: rota_family_for(job, week_start)
returns: family id, or null when no published week exists
consumer_rule: null means no occurrence is created for that week
```

### C13 Event facts

```yaml
shared-schema: event-facts
kind: internal
functions:
  event_is_summer(event_id): returns boolean, or null for an unknown event
  event_deadline(event_id): returns date or null
  event_organisers(event_id):
    returns: parent ids; the coordinators of the event's working group, or the super admins for a community event
    extension: the organiser list may grow in U10's Functional Design (see Open Questions)
```

### C14 Coordinator page lists

```yaml
shared-schema: group-work-lists
functions:
  recurring_list(group_id): provided by U9
  event_list(group_id): provided by U10
  template_list(group_id): provided by U11
returns: rows of id, title, status
access: can_manage_group(group_id); otherwise the C1 denied refusal
```

### C15 Add a task to a checklist

```yaml
shared-schema: checklist-add-task
provider_function:
  name: checklist_add_task(event_id, task_fields, source_ref)
  kind: internal, provided by U11
  inputs:
    task_fields: section, title, place, props, priority, materials
    source_ref: text or null; lets a repeat of the same source return the existing task
  returns: checklist task id
  rule: knows nothing about to-do tasks
consumer_function:
  name: todo_pull_to_event(event_id, todo_ids, p_idempotency_key)
  kind: signed-in command, provided by U12
  effect: selects the tasks, calls checklist_add_task for each, carries over an existing claim, and adds a history row naming the event
  original_task: stays on the to-do list with its status unchanged (AC14.3.1)
  access: can_manage_group for the event's group, or a super admin
  returns: the C1 envelope
```

### C16 Preview and apply removal

```yaml
shared-schema: removal
kind: internal
called_from: Lifecycle functions only
each_provider:
  <block>_removal_preview(subject_kind, subject_id): returns { to_clear: integer, to_flag: integer }
  <block>_removal_apply(subject_kind, subject_id): clears or flags, returns the same counts
  subject_kind: parent | family
  rule: a block returns zero counts for a subject kind it does not hold
providers:
  U1: ends a removed parent's sign-in and clears the account link
  U14: the duties step in U2's place (U2 did not build it); frees a removed family's future manual places and keeps and flags its rota-week, weekend-slot and animal-slot places; done marks keep their person
  U3: directory record, profile and sharing choice
  U4: memberships and coordinator role
  U5: notices and reminder recipients
  U6: flags future RotaWeek and WeekendPick rows; past rows stay and show through C6
  U7: ends pending swaps; clears the requester and decidedBy on decided requests
  U9: flags family-owned schedules
  U10: anonymises food offers and sign-ups; clears EventRole.personName where it exactly matches the removed person's name; the removal screen also lists other typed names on event roles for a super admin, who can clear any that refer to this person with event_role_clear_name(role_id, p_expected_version, p_idempotency_key), a signed-in command returning the C1 envelope
  U11: clears claimedBy and doneBy on checklist tasks
  U12: clears claimedBy, doneBy and changedBy; flags claimed open tasks and family-owned tasks
  U13: flags held books; removes return watches
needs_no_function:
  U8: SlotCalendar holds no person; slots are places, covered by U2
  U15: holds no records
display_after: "korábbi tag" for a parent and "korábbi család" for a family, through C6
audit: every apply is recorded; the audit log's actor id is never rewritten
order:
  - Preview first, then apply, in one transaction
  - U14 locks the family row first, also when removing one parent
  - Apply runs in the C1 lock order, so blocks run as U6, U7, U2, U11, U12, U13, then U10, U9, U5, U4, U3 and last U1
  - The rows changed by U10, U9, U5, U4, U3 and U1 during removal are never locked by another block, so they need no C1 step; within a block, each kind of row is locked by ascending id
  - U4's block (working_groups_removal_preview and working_groups_removal_apply) must run before U3's directory block, because U3's block clears the parent's account link and the coordinator grants can then no longer be found; U14's design has to call the blocks in this order
```

### C17 One-off load

```yaml
shared-schema: migration-load
functions:
  migration_load_family: provided by U3, changed by U15
  migration_load_todo: provided by U12, changed by U15
  migration_load_book: provided by U13, changed by U15
  migration_find_parent: provided by U15
  migration_record_run: provided by U15
callable_by: service_role only
load_inputs:
  source_key: text; stable key from the row, so a second run creates no duplicates
  organization_id: uuid
  payload: json
returns: the C1 envelope, with no cell values
failure: a bad row returns a refusal; the script reports its position and carries on
family_load:
  parent_optional_details: occupation (max 100), hobby (max 200), how_i_support (max 500); never a sharing choice
  changed_payload: conflict with code idempotency_key_reused; the reference is the stored family id, only when the stored record belongs to the community given, otherwise null
todo_load:
  family_owner: an active family of the community, share-locked before any task row; a repeated key still answers replayed first
book_load:
  parent_owner: an active parent of an active family of the community, with or without an account; the family row is share-locked and both are checked again before the insert
  rights: a book owner has rights only when also holding an account
find_parent:
  signature: migration_find_parent(organization_id uuid, full_name text)
  match: active parents of active families of the community, by name in NFC, white space runs as one space, trimmed, lower case; accents kept
  one_match: success with that parent id as the reference
  otherwise: success with no reference and code parent_not_single
  refusal: request_invalid for an empty or over-200-character name or an unknown community
record_run:
  signature: migration_record_run(organization_id uuid, counts text)
  counts: exactly families:L.A.C.R_todo:L.A.R_books:L.A.R, each letter a number, max 500 characters
  effect: one audit entry with action migration.run, target the community, the counts as details
  returns: success with the audit entry id; request_invalid for any other text or an unknown community
```

### C18 Sign-up and done mark

```yaml
shared-schema: place-signup-and-done
functions:
  duty_sign_up:
    provided_by: U2, keeping the existing function
    kind: signed-in command
    inputs: [duty_id, p_expected_version, p_idempotency_key]
    effect: fills one open place with the caller's family
    refusal_codes: [DUTY_VERSION_STALE, DUTY_CLOSED, DUTY_ALREADY_ASSIGNED, DUTY_INELIGIBLE, DUTY_FULL]
    eligibility: U6 adds the C10 check
  place_mark_done:
    provided_by: U2, in the Duties block; U9 delivers the story (US9.2) on top of it
    kind: signed-in command
    inputs: [place_id, p_expected_version, p_idempotency_key]
    effect: records who and when
    refusal_codes: [VERSION_CONFLICT, DUTY_CLOSED]
    access: a parent of the holding family, or a coordinator of the owning group
returns: the C1 envelope
```

### C19 Give up a slot

```yaml
shared-schema: slot-give-up
function: slot_give_up(place_id, p_expected_version, p_idempotency_key)
kind: signed-in command
delivered_by: U8, as a function in the DutyChanges block (ADR-012)
rests_on: U7's DutyChanges block and C5 place_release
access: a parent of the holding family only
rules:
  only_slots: refused unless the place's duty has origin_kind animal_slot; every other duty is cancelled only by an administrator's decision (A6)
  cutoff: refused from 24 hours before the slot starts, enforced in this function
  pending_swap: refused while the place is in a pending swap
returns: the C1 envelope
refusal_codes: [SLOT_NOT_RELEASABLE, SLOT_GIVE_UP_TOO_LATE, REQUEST_CONFLICT, VERSION_CONFLICT, DUTY_CLOSED]
```

### C20 Family standing

```yaml
shared-schema: family-standing
kind: internal
functions:
  family_standing(family_id, year_id):
    returns: { standing: staying | leaving | new, active_weeks: integer }, or null when the family has no row for that year
  families_with_standing(year_id, standing): returns family ids
active_weeks: computed, not stored; counts the rows of C3 school_weeks, all of them for staying, those before changeover_date for leaving, those from changeover_date for new
read_only: true
used_by:
  U8: fair share in proportion to active weeks (AC7.2.1)
  U13: reminder to leaving families holding a book (AC16.3.2), with C3 changeover_date
```

## Contract Ownership Rules

- The unit that delivers a function owns its contract. Units named in the Consumer column may rely on nothing beyond what is written here.
- There is one repository, so a breaking change updates the provider, every caller and this document in the same pull request.
- Database changes are new forward-only migration files. A migration that has been applied is never edited (`team.md`).
- Additive changes stay safe: callers ignore fields they do not know, and new list values are added by the unit that needs them.
- Every contract's database rules get the fixed test list. Where a case has no meaning for a rule, the test plan records why.

## Open Questions

| Contract | Question | Blocks |
|---|---|---|
| C16 | What is the requester field on a swap request called, and can a super admin with no parent record be `decidedBy`? | U7, U14 |
| C16 | What happens when the removed person is a family's only parent or a group's only coordinator? | U14 |
| C5 | Which existing swap function names are kept when they move into the DutyChanges block? | U7 |
| C13 | Besides coordinators and super admins, can an event name other organisers, and in which record? | U10 |
| C15 | When a pulled task is marked done on the checklist, does its to-do task also become done? | U12 |
| C8 | Which notice kinds does each unit add? Settled unit by unit in Functional Design | U5 to U13 |
| C17 | How does the invented workbook stay faithful to the real layout without personal data? | U15 |
| C1 | How is a fixed-list test case with no meaning for a rule recorded? | U1 |

## Deltas from U6 (full rotas and weekend picks)

- C5: the weekend pick functions may call `place_reassign` for weekend-slot places (BR63.9).
- C20: an active family with no standing row counts as staying; nothing is returned only for an unknown family or year (BR60.6).
- C10: the answer also carries a reason.
- C9: the check `rota_week_reminder` joins the list of checks.
- C11: `rota_adjust_picks_after_change` also keeps the rota week's family in step with the duty; a weekend family's week is named by its shelter-cleaning place (BR66.2).
- C8: this unit's open question is settled by its six notice kinds (see the unit's `entities.md`).
- C16: U14 decides what happens to the standings, slots and picks of a deleted or anonymised family.

## Deltas from U10 (events, sign-ups and roles)

- C1: the event row sits first in the lock order of every event path; its notice, role, sign-up and offer rows follow by ascending id, then its task rows by ascending id. Sign-up and offer commands never lock a family row (BR122.1). The audit action list gains `event.cancelled`, `event.organiser_marked`, `event.organiser_unmarked`, `event.signup_removed`, `event.offer_removed`, `event.name_cleared` and `event.removal_applied`.
- C4: unchanged in shape. A sign-up with a note is not a duty and never calls it (BR112.1). A cancelled event closes its open tasks (BR118.1), as before.
- C8: the notice registry gains the target `event` (facts function `notice_facts_event`) and the kinds `event_new`, `event_cancelled` and `event_changed`. The once key of a cancellation and of a change carries the event version.
- C13: `event_organisers(event_id)` returns the coordinators of the event's group, or the super admins who hold a parent record for a community event, plus every active parent whose role on the event is marked organiser; no duplicates, empty for an unknown event. This settles the open question on other organisers. `event_is_summer` and `event_deadline` are as written. All three are internal.
- C14: the list for a group is `event_list_for_group(group_id, past)`, not `event_list(group_id)`; the name `event_list(past)` is the community reader list. Both are readable by every signed-in reader of the community, not only by `can_manage_group`, because the event pages are public to the community (BR104.1); a group of another community answers denied. The caller block of each says what the caller may manage.
- C16: `events_removal_preview(kind, id)` and `events_removal_apply(kind, id)` clear the links of sign-ups, offers and roles to a removed parent or family and keep the rows; the organiser mark goes with the link and an exactly matching typed name is cleared. A new read for the removal screen, `event_typed_roles_list(kind, id)`, is callable by a super admin only and lists the other typed names so they can be cleared one by one with `event_role_clear_name`.
- C6: unchanged; sign-ups, offers and roles show people through `parent_display_name` and `family_display_name`, and a cleared role shows korábbi tag.
- Removed: `event_save_notes` and the columns `allergen_note`, `supply_note`, `food_note` and `coordinator_name` of `events`. The event's notices (`event_notices_save`) replace the three notes, and `duty_get` returns them as `event_notices`.

## Deltas from U13 (lending library)

- C1: the book row is the last step of the lock order before the loan row and the watch rows (ascending id); the removal block locks the family row first, then books ascending. The audit action list gains `library_book_returned_by_admin`, `library_book_changed_by_admin`, `library_book_removed_by_admin`, `library_owner_changed_by_admin` and `library_removal_applied`; each audit row is written in the same transaction, so a failed write rolls the change back.
- C8: the notice registry gains the target `book` (facts function `book_notice_facts`, which names the book and the changeover date and its page path, never a holder, owner, other watcher or contact detail) and the kinds `book_returned` and `book_return_due`.
- C9: the check `library_return_due` is registered with run kind `daily` and the last run order (`lock_step` 4, after the existing checks; ties break by name). It takes no book lock, an accepted exception: a reminder for a book returned during the run is a harmless extra notice.
- C16: `library_removal_preview(kind, id)` and `library_removal_apply(kind, id)` also delete the subject's return watches, clear closed-loan borrower links and clear the owner link of the subject's books, besides flagging held books. Both return `held_loan_ids` (opaque open-loan ids, no names or titles) beside `to_clear` and `to_flag`. A subject that holds nothing returns zero counts and an empty list.
- C17: `migration_load_book(source_key, organization_id, payload)` takes a title, authors, an optional description and either an owner parent (`owner_parent_id`) or a typed owner name (`owner_name`). A second call with the same source key creates nothing. The refusal fields are `title`, `authors`, `description`, `owner` (`one_only` or `one_required`), `owner_name` and `owner_parent_id`; the answer carries no cell value. Reads of a removed, missing or other-community book answer the same BOOK_UNAVAILABLE refusal.
- C3 and C20: used unchanged (the changeover date and the family standing).

## Deltas from U7 (swaps and duty changes)

- C1: every swap, cancellation and reassignment command locks the duty rows ascending, then the place rows ascending, then the request row, in one pass; no command locks a family row just to check a family's standing. The audit action list gains `swap.reversed` and `duty.reassigned`.
- C5: `place_add(task, family)` is added (internal): it gives a duty that has room a place for one family (BR74.1). A swap exchanges the family on the two place rows; the duty rows do not move.
- C8: the notice registry gains the target `change_request` (facts function `notice_facts_change_request`) and the kinds `swap_withdrawn`, `swap_expired`, `swap_cancelled`, `swap_reversed` and `duty_reassigned`.
- C9: the check `dutychanges_swap_expiry_check` joins the daily checks; it expires open swaps and cancellation requests whose earlier duty has started and returns their places to active.
- C11: `rota_check_change` accepts a change that names no new family; `rota_adjust_picks_after_change` follows an exchange of two places.
- C16: `dutychanges_removal_preview` and `dutychanges_removal_apply` end every open request of a removed family and tell the other family; closed requests keep their rows.
- C19: a duty with an open request cannot be changed by another command; the new block is `dutychanges_lock`.
- Reads: `swap_candidates`, `swap_incoming`, `swap_list`, `cancellation_list` and `rota_week_duties` (super admin only, for the rota hand-over panel) are new; `change_requests` stays closed to direct reads. `swap_decide` loses its grant (BR75.4); `dashboard_get` and `notification_list` read the open requests.
- Commands: `swap_request`, `swap_respond`, `swap_withdraw`, `cancellation_request`, `cancellation_decide`, `duty_reassign` and `swap_reverse`, each ending through the usual envelope with `revoke all` and an explicit `grant execute`.

## Deltas from U9 (recurring duties)

- C1: a recurring command locks the owner's family row first (the family itself, or the holder of the rota week; the holder is read before the lock and read again after it), then the schedule row, then the occurrence rows ascending. The audit action list gains `recurring.schedule_saved`, `recurring.schedule_switched`, `recurring.done`, `recurring.undone`, `recurring.skipped` and `recurring.removal_applied`; the skip reason is not written to the audit. The occurrence `version` moves only when a state column changes, never when a notice is marked sent.
- C4: unchanged in shape; a recurring occurrence is not a duty and never calls it.
- C8: the notice registry gains the target `recurring_duty` (facts function `recurring_notice_facts`, which names the title and the due date and its page path, never a person) and the kinds `recurring_due` and `recurring_overdue`. An occurrence due 0 to 2 days ago gets a due notice once; one due 3 days or more ago gets an overdue notice once; never both in one run.
- C9: the check `recurring_due_check` is registered with run kind `daily` and `lock_step` 4 (name order breaks the tie). It is reached only through `timed_checks_run_system`; no role holds it directly. `timed_check_runs` gains a `detail` column that holds a short line such as the ids of schedules that failed; a failing schedule does not stop the others.
- C14: `recurring_list(group_id)` is provided as `recurring_list_for_group` for the group page, with `recurring_list` kept for the plain list; both are readable by every signed-in reader of the community, and the caller block says what the caller may do. Added reads: `recurring_occurrence_get` (the card), `recurring_my_occurrences`, `recurring_bottle_for_duty` (the line on a rota duty card), `recurring_schedule_get` and `recurring_list_admin` (a coordinator's or super admin's list with switched-off schedules).
- C16: `recurring_duties_removal_preview` and `recurring_duties_removal_apply(subject_kind, subject_id)` return `{to_clear, to_flag}`. A removed parent is cleared from done and skipped marks and the removed flag is set; the rows stay. A removed family's schedules are counted and flagged. Both are granted to the service role only.
- C18: used unchanged for the shape of a done mark; `recurring_occurrence_mark_done`, `recurring_occurrence_undo_done` and `recurring_occurrence_skip` are new commands with the codes `VERSION_CONFLICT`, `RECURRING_CLOSED` and `RECURRING_UNDO_TOO_LATE` (state `conflict`). A super admin may read, undo and skip but cannot mark done (D-SEC-1). Undo is open to a manager, or to the parent who marked it while the 24 hours have not passed.
- Commands: `recurring_schedule_save` and `recurring_schedule_set_active`, each ending through the usual envelope with `revoke all` and an explicit `grant execute`.
- C3: used unchanged (the changeover date and published weeks decide which rota weeks are water weeks).


## Deltas from U8 (animal care and the information page)

- C1: a slot give-up locks the place row (after a denied-alike read with no lock) and rechecks everything under it; the calendar commands lock the calendar row first, then the slot duty rows ascending, then place rows ascending. No animal-care path locks a family row. The audit action list gains `animal_calendar.saved` and `animal_slots.created`; audit details name no family or person.
- C4: the duty origin check gains `animal_slot`. A slot's id is its duty's origin id. `duty_rota_managed` lets a family sign up for an `animal_slot` duty through the ordinary sign-up; an administrator still cannot assign one in this unit. Swap behaviour for slot duties is U7's, unchanged.
- C8: the notice registry gains the target `animal_signup` (facts function `animal_notice_facts`, which computes its text from the slots as they are when read and names no family or person) and the kinds `animal_fair_share`, `animal_empty_slots`, `animal_empty_slots_alert` and `animal_slot_time_changed`.
- C9: the checks `animal_fair_share_check` (first weekday of the month, once per month through the round row) and `animal_empty_slots_check` (free slots on the next three days, one message per family a day, a day-before alert to the super admins and the alert group's coordinators) are registered with run kind `daily` and `lock_step` 4, `added_by` `u8-animal-care`. They are reached only through `timed_checks_run_system` and take no family, task or assignment row lock.
- C19: `slot_give_up(idempotency_key, place_id, expected_version)` is as specified, with the refusals `SLOT_NOT_RELEASABLE`, `SLOT_GIVE_UP_TOO_LATE`, `REQUEST_CONFLICT`, `VERSION_CONFLICT` and `DUTY_CLOSED`. A removed place reads as `VERSION_CONFLICT`. The family itself gets no "place removed" notice; the reminder plan of the duty is updated through `reminder_plan`.
- C3 and C20: used unchanged (school weeks and the changeover date; the family standing, where a family with no row counts as staying).
- Calendar: `animal_calendar_get(school_year_id)` and `animal_calendar_save(key, school_year_id, morning_start, afternoon_start, care_group_id, expected_version)` (version 0 means no calendar yet; slots dated after today move to the new times, one notice per holding parent) and `animal_slots_create(key, school_year_id)` (Monday to Friday of every school week, the missing slots only, returns the count) are super admin only.
- Reads for every signed-in reader of the community: `animal_slots_list(school_year_id, from_date, weeks)` (at most eight weeks, a holder shown by display name only) and `animal_fair_share(school_year_id)`.
- Information page: `info_sections_list`, `info_section_update` (a coordinator of the owning group changes the text only; a super admin changes everything), `info_section_create`, `info_section_set_hidden`, with the refusal `INFO_TEXT_INVALID`; the internal `info_links_for_duty(duty, date)` and `info_starting_sections_install(organization)` (service role only; installs the six starting sections once). Sections are never deleted.
- `rota_duty_card` is replaced from its latest definition and gains one field, `info_links`; every other field is unchanged.

## Deltas from U11 (event checklists and templates)

- C14: each `template_list(group_id)` item returns `name`, `working_group_id`, `group_name`, `task_count` and `version`, as `template_list_admin` does, beside the contract's `id`, `title` and `status` (migration `20261077_group_template_list_fields.sql`; the app's group template screens need them). Who may call it, the denied refusal (never an empty list), the order, the pinned search path and the grants are unchanged. Callers that read only `id`, `title` and `status` are unaffected.

## Deltas from U12 (the to-do list and My tasks)

- C1: a command on one to-do task locks that task row only, and the caller's active parent record and family are read again after the lock. The pull locks the event row, then the checklist rows inside `checklist_add_task`, then the selected to-do rows ascending. The removal block locks the family row (a no-op when U14 holds it), then the to-do rows ascending. No to-do command locks a family row and no checklist command locks a to-do row. Every update bumps `version` and `updated_at` through the shared trigger. The audit action list gains `todo.claim_freed`, `todo.done_undone`, `todo.pulled_to_event`, `todo.removal_applied` and `todo.migration_loaded`; audit details hold counts and codes only, never a name or text. Denied attempts are not audited.
- C2: used unchanged (`current_parent_id`, `current_family_id`, `can_manage_group`, `has_super_scope`). A manager of a to-do task is a super admin or, for a group-owned task, a coordinator of that group; a family-owned task is a super admin's.
- C6: used unchanged for names; a person who is gone reads `korábbi tag` and a family that is gone or anonymised reads `korábbi család`.
- C8: the notice registry gains the target `todo_task` (facts function `notice_facts_todo`, which names the topic, its deadline and the path `/szulo/teendok/<id>`, never the claimant, the owner family or a contact detail) and the kinds `todo_changed` and `todo_due`. `todo_changed` goes to the claimant when a manager changes a field, a status, the owner, frees the claim or undoes the done mark; a note-only edit and a change by the claimant send nothing. Its once key carries the task id and the version the change produced.
- C9: the check `todo_deadline_reminder` is registered with run kind `daily` and `lock_step` 4, `added_by` `u12-todo`. From three days before the deadline up to the deadline day the claimant of a task that is not done gets one `todo_due` notice; the once key carries the task, the claimant and the deadline date (the notice function adds the parent), so a new claimant or a moved deadline allows one new reminder. It is reached only through `timed_checks_run_system`, takes no task lock, notes a failing task in the run's `detail` and lets the others run, and is granted to no signed-in role.
- C14: `todo_list_for_group(group_id)` returns the group's open tasks and those done in the last 60 days to a caller who may manage the group, as `items` of `{id, title, status, priority, deadline, claimant_display_name, is_overdue, needs_attention, version}`, cut at 500 with `truncated`; any other caller gets the denied refusal, never an empty list. `todo_list(p_show_hidden, p_owner, p_status, p_priority, p_attention_only)` is the community list for every signed-in reader (a teacher too); its attention filter and `needs_attention` field are what U14's "Teendő a távozás miatt" list reads. `todo_get(task_id)` and `my_tasks_get()` are new reads; `my_tasks_get` answers the denied refusal to a teacher and to a caller without a family.
- C15: `todo_pull_to_event(p_idempotency_key, p_event_id, p_todo_ids uuid[], p_expected_versions integer[])` takes one expected version per task (the lists are the same length, at most 50 tasks) and adds each task through `checklist_add_task` with the source reference set to the task id, in the parents' section `Teendők`; the claimant of a claimed task comes along as the first helper. A task already on the event's list adds nothing and skips the version check; a link whose checklist task is gone is replaced. The result adds `added`, `already_on_list` and `claimants_carried`. The whole pull is one transaction; a failure on any task leaves nothing. Refusals: the denied refusal, `EVENT_CLOSED`, `TODO_DONE`, `too_many_tasks` and `VERSION_CONFLICT`. `checklist_task_done_state(task_ids)` is a new internal read of U11's tables used by `todo_list` and `todo_get`; U11's tables learn nothing of to-do tasks.
- C16: `todo_removal_preview` and `todo_removal_apply(subject_kind, subject_id)` return `{to_clear, to_flag}` and are granted to no role. A removed parent loses the done mark and the history names; a claim they hold on a task that is not done is released, the task is flagged, an in-progress status goes back to open and a `claimant_removed` history row (actor system) is written. A removed family's open tasks are flagged through the internal `todo_task_set_attention(task_ids, flag)`. Preview and apply return the same counts; a subject that holds nothing returns zeros.
- C17: `migration_load_todo(source_key, organization_id, todo)` is granted to the service role only. A source key that exists returns the stored task, so a second run adds nothing. A done row is stored done with the sheet's date and nobody on the mark. A bad row is refused with the field name only. One `migrated` history row (actor system) and one audit row are written per created task.
- Commands: `todo_task_save`, `todo_task_claim`, `todo_task_give_back`, `todo_task_free_claim`, `todo_task_update`, `todo_task_mark_done`, `todo_task_undo_done` and `todo_pull_to_event`, each taking the idempotency key first and a version where it changes one task, ending through the usual envelope with `revoke all` and an explicit `grant execute`. New refusal codes: `TODO_CLAIMED`, `TODO_DONE`, `TODO_NOT_DONE`, `TODO_NOT_CLAIMED`, `TODO_NOT_YET`, `EVENT_CLOSED`, `VERSION_CONFLICT`, `status_not_allowed`, `too_many_tasks` and `no_parent_record` (a super admin with no parent record cannot mark done).

## Deltas from U14 (removal and anonymisation)

- C6: `family_display_name` answers `korábbi család` for a removed or anonymised family (it was written as `korábbi tag`), and `parent_display_name` answers `korábbi tag` for a removed parent and for every parent of a removed or anonymised family. Only the super admin's family record, archive and data-lifecycle screens read the stored name. A parent removed on their own has the stored name replaced with `Anonimizált szülő` in the removal's transaction. `schedule_get` now takes family names from the helper.
- C16, steps: the eleven blocks run in the order `rota_planning`, `dutychanges`, `duties`, `checklists`, `todo`, `library`, `events`, `recurring_duties`, `notifications`, `working_groups`, `directory`. The notifications step runs before working groups and directory. `duties_removal_preview` and `duties_removal_apply` are new and take U2's place. The events, checklists, recurring-duties and swap steps also empty the subject's own texts (a required text becomes "—"). No step function is granted to a signed-in role.
- C16, commands: `parent_remove` and `family_archive` run every step in one transaction after the family row is locked and write one audit row (`lifecycle.parent_removed`, `lifecycle.family_removed`) holding counts only. Their result adds `ended_account_ids`, `steps`, `groups_left_without_coordinator` and `audit_event_id`, and a replayed key returns the same stored result (`idempotency_records.result_details`). New refusal: `SELF_REMOVAL`; `last_super_admin` and `PARENT_LAST_IN_FAMILY` stay; the `DUTY_ROTA_MANAGED` refusal of family archiving is gone.
- C16, reads: `removal_preview(subject_kind, subject_id)` returns `subject`, `version`, `steps`, `totals`, `groups_left_without_coordinator` and `refusal` (the command's refusal, as a field of a successful read); it writes nothing and takes no lock. `removal_flagged_items(subject_kind, subject_id)` returns `items` of `{kind, item_id, label, on_date, link}` with the kinds `future_place`, `held_book`, `claimed_task`, `family_task` and `family_schedule`; no person's name. Both are super admin only.
- C16 and every command, standing lock: one advisory lock per family, taken before any row lock. `platform_idempotency_check` takes it shared for a calling parent's family (every operation except `swap.respond`, which is serialised by its duty and place locks); `parent_remove`, `family_archive` and `lifecycle_run` take the subject's family exclusive. A command must ask who the caller is only after the idempotency check, so that one that waited for a removal refuses it. An administrator's command that names another parent or family is only serialised if it locks that row itself; `duty_reassign`, `library_book_add`, `library_book_change`, `event_role_save` and `checklist_add_task` do not yet.
- C16, later run: `lifecycle_run` runs the steps again, then anonymises when `lifecycle_family_still_referenced` is true and deletes otherwise; leaving and new standings go in both cases; `lifecycle_list` uses the same check.
- C16, restore: `family_restore` also restores the family's directory record with empty contact details and no sharing. A sign-in account that was ended keeps its e-mail address, so a restored parent who had an account cannot be given that address again.
- Open question C16 on a family's only parent or a group's only coordinator: a family's only parent is not removed alone (`PARENT_LAST_IN_FAMILY`); removing a group's only coordinator goes ahead and the group is named before and after.
