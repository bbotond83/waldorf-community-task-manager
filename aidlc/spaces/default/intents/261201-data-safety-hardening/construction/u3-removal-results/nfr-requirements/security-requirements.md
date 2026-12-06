# Security Requirements: U3 Removal results and small leaks

## Context

Sources: NFR5 and NFR6 in `requirements.md`; the functional design (`rules.md` BR1, BR5, BR6, BR7, BR8) and its review (D6 and the family-hold gap). No new role, table or screen; every change narrows what a caller can learn or leaves less personal data behind.

## Requirements

| ID | Requirement | Target | How it is checked |
|---|---|---|---|
| NFR5.1 | The list and the run stay super-admin only | A caller who is not a super admin is denied the list (with its trial) and the run exactly as today; the trial adds no read or write path for anyone else | Out-of-reach tests for BR5 |
| NFR5.2 | The trial cannot be used to probe or change data | It runs inside the list for a super admin, changes nothing that lasts, writes no audit row and sends no notice; its result is only the outcome word, never a count or a name | Review of the migration; the trial-leaves-nothing test (NFR6.8) |
| NFR5.3 | A missing family does not differ from an unreachable one | For a caller who is not a super admin and does not reach the task's group, assigning to a missing family, to an existing family and to a family of another community all give the same answer, compared field by field. For a caller who reaches the group, the standing check does not reveal a family of another community either (it is scoped to the caller's community). The wrapper reads the task's group without a lock and takes no row lock to check standing | Out-of-reach tests for BR6 |
| NFR5.4 | The open-request answer stays minimal | The body of the duplicate-request answer holds the code only: no name, reason or family id | The pinning test (BR8.1) |
| NFR5.5 | Less personal data stays on recurring rows | After a parent is removed alone, no recurring-duty row keeps that parent's account id; after a family is anonymised or deleted, none keeps the id of a parent of that family. A guard test matches every column ending in account id | Tests for BR7 and the extended guard test |
| NFR5.6 | Messages and logs carry no personal data | The unknown-outcome message, the changed-outcome message and the result-page states contain no name, address or record text; the server log keeps the operation, the code and the request key only | Unit tests on the messages; review of the log calls |
| NFR5.7 | New or replaced functions start with no rights | Each starts with `revoke all` and an explicit `grant execute` to the same roles as before; the catalogue tests (elevated-function list, policy tests, scope-probe decisions) are extended | `tests/database/identity-catalogue.test.ts` and `src/data/notification-use-cases.test.ts` |
| NFR5.8 | A stored removal answer cannot be read by another caller | The replayed answer of a removal or a run is returned only to the caller who made the request, as today; the stable key (BR2.1) does not change who may replay | A repeated-click test as another super admin |

## Threats considered

- A coordinator probing family ids through the assign wrapper (NFR5.3). Rated low in the review; closed by this unit.
- Two super admins acting on the same family at once: the run's checks and locks decide; the loser gets a normal refusal.
- A forged expected outcome in the form: the run compares it with the real outcome and refuses a difference; sending the wrong outcome cannot make a run do something the confirmation did not name.
