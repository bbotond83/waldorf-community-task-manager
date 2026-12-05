# Security Requirements: U1 Removal races and lock order

## Context

Sources: NFR5 in `requirements.md` (no change widens anyone's reach; refusals do not reveal whether a record exists), the constraints in `requirements.md` (`revoke all` then explicit `grant execute`), the team code style (business rules in named database functions behind row-level security), and the functional design (`functional-spec.md` D1, D5, W1; `rules.md` BR1.5, BR2.5, BR2.6).

## Authorization model

Unchanged. Each command keeps its own authorization check. U1 adds a lock and a status re-check after it; it adds no new caller, no new right and no new readable data. FR1.7 narrows what a super admin may do: no role for the account of a removed parent or removed family's member, and no parent role in a removed family.

## Requirements

| ID | Requirement | Target | How it is checked |
|---|---|---|---|
| NFR5.1 | No widening of reach | Every changed command refuses exactly the callers it refuses today | The "out of reach" case of the fixed test list for each changed command |
| NFR5.2 | A family or parent of another community is indistinguishable from an unknown one | Same answer, same lock behaviour (no standing lock taken) as for an id that matches nothing | Test from the functional design: another community's id with a removal of that family held open; the command does not wait and answers as for an unknown id |
| NFR5.3 | Refusals for a removed person reveal nothing new | Each command answers with its existing code and screen text (BR2.6); `grant_change` answers `account_not_found` or `scope_not_found` | The "refused" case for each command asserts the exact code |
| NFR5.4 | New and changed functions keep the database permission pattern | Each starts with `revoke all` and an explicit `grant execute` to the roles that may call it; the new overload of the shared entry gets its own revoke and grant | `tests/database/identity-catalogue.test.ts` (elevated-function list, scope-probe decisions) extended in the same change |
| NFR5.5 | No role on an ended account | `grant_change` adds no role to a deactivated account or to a parent or family that is not active, including when it overlaps a removal | FR1.7 forced-overlap test, both orders and afterwards |
| NFR5.6 | Refused callers write nothing | A caller refused after taking shared standing locks leaves every table unchanged | Snapshot comparison in the refused-case tests |
| NFR5.7 | A refused caller in the same community cannot hold off a removal | The caller holds the shared locks only while its own call runs (the refusal comes in the same call), and never longer than the 5-second limit of NFR6.10 in `performance-requirements.md`. A removal waits at most that long | Forced test: a same-community caller without the right (for example a teacher calling `duty_reassign`) names a family while a removal of that family is ready; the caller is refused, and the removal completes right after the refusal, well inside its 2-second timing |
| NFR5.8 | One call names a bounded number of families | The named-family list is de-duplicated and capped at 50. A longer list (only possible through a to-do pull with more than 50 claimant families) is refused as an invalid request before any lock is taken | Test: a to-do pull naming 51 claimant families is refused with the existing invalid-request answer, takes no lock and changes nothing |

## Threat considerations

- **Revived access.** A role written on a removed person's account would come back if the account were later reactivated. NFR5.5 closes this.
- **Probing by timing.** A lock taken on another community's family could let a caller learn that the family exists from the wait. NFR5.2 closes this by reading named ids only within the caller's community.
- **Delay by a refused caller.** A caller who will be refused still takes shared standing locks for the length of its own refusal. Bounded by NFR5.7 and NFR5.8: one call only, at most 50 families, at most 5 seconds. It writes nothing.
- **Timing hint inside the community.** A signed-in person in the same community who names a family can notice a short wait while that family is being removed. Accepted: the removal is visible to the same person a moment later anyway (the family shows as "korábbi család"), the hint lasts no more than the removal itself, and it says nothing about anyone outside their community (NFR5.2).

## Data protection

U1 stores no new personal data and moves none. No real names or contact details appear in tests (project rule); any test phone number or e-mail address goes into `scripts/verification/privacy-allowlist.json`.
