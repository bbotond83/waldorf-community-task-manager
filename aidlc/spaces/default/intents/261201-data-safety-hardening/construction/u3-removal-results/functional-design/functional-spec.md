# Functional Specification: U3 Removal results and small leaks

## Scope and sources

U3 owns FR6, FR7 and FR11 (issues #7, #8, #18). Sources: `requirements.md`, `unit-of-work.md`, answer Q4 (option A: the list shows what the run will really do, the run stops if the outcome would differ, the result says which happened). No `components.md` or `stories.md` exists. U2 is merged: U3 keeps U2's removal, restore and parent-entry wording and its erasure-failure notice. Screen texts are Hungarian, identifiers English. No new screens, no new tables; one table constraint changes.

## What the code does today

- `app/admin/_lib/removal.ts` (`removalFailed`): any unexpected failure of a removal says "Az eltávolítás nem sikerült, semmi sem változott." A lost answer after a real commit is told as "nothing changed".
- The two removal pages draw the form with `randomUUID()` in the request key, so a redraw gives a new key.
- The two result pages (`eredmeny`) read the record and the flagged items. `removed` is false when the record read fails, so the page says "nincs eltávolítva". The success message, warnings and group list sit inside the panel of the flagged-items read, so a failed flagged read hides them all.
- `lifecycle_list` decides "anonymise" or "delete" from `lifecycle_family_still_referenced` before the eleven removal steps; `lifecycle_run_core` runs the steps first and checks again, so the steps can turn "anonymise" into "delete". The page shows one fixed confirmation sentence and the result message is one fixed sentence.
- `assignment_assign` (wrapper) runs the standing check for any admin (super admin or coordinator) before the command; for a caller who is not a super admin an existing family can answer with a standing refusal while a missing one is denied.
- `recurring_duties_removal_apply` clears the parent id and sets the removed flag on rows the removed parent skipped, but leaves `skipped_by_account_id`.

## Design decisions

### D1 How the list predicts the outcome (FR7.1, Q4)
The run's answer depends on what the steps clear, and many steps exist. Copying each step's effect into a read-only check would drift. The list therefore reuses the steps themselves: for a candidate whose plain check says "anonymise", it runs the steps and the same check inside a sub-step that is rolled back, and reports what the run would do. Candidates the plain check calls "delete" stay delete, because steps never add references. The trial is bounded (BR5.2): a small number of families per read, the run's lock wait, and a safe fallback to the plain check on any trouble. The run's own check (D2) is the guard that makes a wrong prediction harmless.

### D2 The run refuses a changed outcome (FR7.2)
The command gets an optional expected outcome. After the steps, when the actual outcome is another, the run aborts as a whole (the steps roll back with it), stores no answer and returns LIFECYCLE_OUTCOME_CHANGED with both outcomes. The caller can read the list again and decide. A call without an expected outcome behaves as today; the app always sends one. The abort comes after the steps because only then is the outcome known; nothing of the run survives it.

### D3 Texts that name the action (FR7.3)
The confirmation checkbox and the button name "törlés" or "anonimizálás" by the candidate's outcome. The success message is chosen from the result's `outcome`, also on a repeated click (the stored answer carries it). The changed-outcome refusal says nothing changed and asks the super admin to reload the list.

### D4 Honest removal messages (FR6.1, FR6.3, FR6.4)
Refusals the database chose keep their own words. An unexpected failure says the outcome is unknown, where to check (the family or parent record) and that trying again is safe, because the form reuses its key (D5). The result pages get a three-way read of the record (removed, not removed, could not check), and each part (success message, sign-out warning, erasure warning, group list, flagged items) stands on its own read.

### D5 A key that survives a redraw (FR6.2)
The key is `remove:<kind>:<id>:v<version>`. The same form, drawn again or sent twice, reuses it; any change of version gives a new key. The commands already replay a stored answer for a repeated key (BR2.2); U3 adds the tests with the form's own key and the replayed answer's sign-out and erasure follow-up.

### D6 A missing family and the caller's reach (FR11.1)
Assumption for the owner to confirm at review: "out of reach" means the caller does not reach the duty's group. For such a caller the standing check is not run before the command, so a missing and an existing family get the command's one denial. A caller who does reach the group, or a super admin, sees today's behaviour.

### D7 The removed parent's account id (FR11.2)
The removal step also clears the account id on rows the removed parent skipped and sets the removed flag, which the table's existing rule already ties to a cleared parent id. The table constraint for skipped rows is replaced so an account id is required only while the removed flag is false. The anonymise-or-delete run does the same for the family's parents before the accounts are erased (U2 erases them). The family removal step is unchanged, because the family can still be restored.

### D8 The open-request answer (FR11.3)
No behaviour change. A test pins that the answer carries the code only.

## Workflows

### W1 Reading the data protection list (FR7.1)
1. A super admin opens the page; the list reads the removed families and their blockers.
2. For each family: blocked stays blocked; a plain-check "delete" is delete; a plain-check "anonymise" is tried by the rolled-back trial (BR5.1, BR5.2).
3. The page shows the outcome per family and a button and confirmation that name it (BR5.5).

### W2 Running anonymise or delete (FR7.2, FR7.3)
1. The form sends the family, its version, the outcome the screen showed and the confirmation.
2. The run checks session, key, rights, version, blockers and confirmation as today, then the steps.
3. It decides the outcome from the same check. If it differs from the expected one: abort, nothing changes, answer LIFECYCLE_OUTCOME_CHANGED (BR5.3).
4. Otherwise it finishes as today and answers the outcome; the message names it (BR5.5).

### W3 Removing a family or a parent (FR6.1, FR6.2)
1. The confirmation page draws the form with the stable key (BR2.1).
2. A send removes, or replays the stored answer when the key was seen (BR2.2).
3. A refusal reads as its own words. An unexpected failure says the outcome is unknown and where to check (BR1.1).

### W4 A removal result page (FR6.3, FR6.4)
1. The page reads the record and the flagged items separately.
2. The record read gives removed, not removed or could not check (BR3.1).
3. When removed: the success message and warnings by the address, the groups by the address, flagged items by their own read (BR4.1).

### W5 Assigning a duty place (FR11.1)
1. A caller who is not a super admin and does not reach the task's group gets the command's denial for any family (BR6.1).

### W6 Removing a parent alone, or a family's run (FR11.2)
1. The step clears the account id and sets the removed flag on the rows the parent skipped (BR7.1, BR7.2).

## State transitions

### LifecycleCandidate (as read)
- `blocked` (blockers present) stays until the blockers go.
- `eligible-delete` or `eligible-anonymize` is a prediction at read time; it ends at a run (deleted or anonymised) or when the version changes (the screen is outdated, LIFECYCLE_STALE).

### Lifecycle run
- `requested` goes to `refused (LIFECYCLE_OUTCOME_CHANGED)` with no change, or to `deleted` or `anonymized`. A refusal can be tried again after a reload; it stores nothing.

### Removal result page
- `unknown` (record unreadable), `not removed`, `removed`: only the first read decides; nothing is claimed beyond it.

## Entity relationships (derived from entities.md)

```mermaid
erDiagram
  LifecycleCandidate ||--|| LifecycleRunRequest : "builds"
  LifecycleRunRequest ||--o| LifecycleRunResult : "answers"
  RemovalReadState }o--|| LifecycleCandidate : "screen model beside"
  RemovalRequestKey ||--o| LifecycleRunResult : "replays"
  RecurringOccurrence }o--|| LifecycleRunRequest : "cleared by the run"
```

## Rules summary (derived from rules.md)

| Rules | Subject |
|---|---|
| BR1, BR2, BR3, BR4 | Removal messages and result pages (FR6) |
| BR5 | Predicted outcome, changed-outcome refusal, texts (FR7) |
| BR6, BR7, BR8 | Small leaks (FR11) |

## Tests the design asks for (NFR1, NFR2)

Each database rule has the fixed list: allowed, refused, out of reach, outdated screen, repeated click, two at once.

- **BR5 (list and run):** allowed (list matches run for a delete family, an anonymise family, and a family whose steps clear its only references: shown delete, run deletes); refused (blocked family; no confirmation; changed outcome refused with both outcomes and nothing changed, including no audit row and no stored result); out of reach (a caller who is not a super admin is denied the list and the run); outdated screen (version changed gives LIFECYCLE_STALE, as today); repeated click (same key and outcome replays the stored answer with its `outcome`; same key with another expected outcome is a reused key); two at once (a run against a command that adds a reference between the list and the run: forced overlap, both orders; the run either finishes with the shown outcome or refuses; trial and run at once with no deadlock).
- **BR6:** allowed (super admin and a reaching coordinator unchanged); refused; out of reach (missing family and existing family answer identically for a caller without reach, compared field by field); outdated screen; repeated click; two at once (family removed during the assign: no new answer shape).
- **BR7:** allowed (clears the id and sets the flag, the row passes the new constraint); refused (a row with neither id nor flag is refused by the table); out of reach (an account id never shows to others); outdated screen not applicable (removal's own version check, unchanged); repeated click (removal replays); two at once (skip against removal of the same parent, forced overlap, both orders: no row keeps the id). The guard test also matches columns ending in account id.
- **BR8:** a test pins that the answer's body has no name, reason or family id.
- **Screens (BR1 to BR5.5):** unit and browser tests for the unknown-outcome message, the three-way read, each part of the result page alone, the stable key, the named confirmation and the result message. Owner review by screenshots of the changed messages and labels, as the bolt plan says.

## Delivery order

1. Database migration: trial and expected outcome in the lifecycle list and run, the wrapper change, the recurring-duty change and constraint.
2. Application layer and copy: facade carries the outcome, messages, key.
3. Screens: lifecycle page, removal pages, result pages.
4. Tests for each layer next to it.

## Points for code generation

- Start from the latest definitions: `lifecycle_run_core` (`20261082_sign_in_erasure.sql`), `lifecycle_list` (`20261073`), `assignment_assign` (`20261053`), `recurring_duties_removal_apply` (`20261079`). The next migration number is after `20261083`.
- New or changed functions start with `revoke all` and an explicit `grant execute`, stay schema-neutral, and follow the lock order (family row, tasks ascending, assignments ascending). No wrapper row lock just to check standing.
- Extend `tests/database/identity-catalogue.test.ts` and `src/data/notification-use-cases.test.ts` when a function is added; check every test file listed in `test:database:*` exists; add test e-mail addresses to `scripts/verification/privacy-allowlist.json`.
- The existing lifecycle tests that pin the old fixed result message or the old confirmation text change in the same pull request (NFR6 permits it for replaced behaviour).
- Changed screens keep class names and measurements; the owner checks screenshots for error pages before they are sent.
