# Security Design: U1 Removal races and lock order

## Sources

`security-requirements.md` (NFR5.1 to NFR5.8), `tech-stack-decisions.md`, `functional-spec.md` (D1, D5, W1; rules BR1.5, BR2.5, BR2.6 in `rules.md`). Also read for context: `performance-requirements.md`, `scalability-requirements.md`, `reliability-requirements.md`, `observability-requirements.md`.

## Design

### Authorization model (NFR5.1, NFR5.3)

Unchanged. Each command keeps its own reach check after the shared entry. The only new refusals are status checks made after the locks (BR2.1 to BR2.5), and each answers with the command's existing code. `grant_change` answers `account_not_found` for a deactivated account or a subject whose parent or family is not active, and `scope_not_found` for a parent role in a family that is not active.

### Named-family resolution (NFR5.2, NFR5.8)

- Each command resolves the named family ids with one read filtered by the caller's organization. Ids that match nothing there are dropped silently, so another community's family behaves exactly like an unknown id: no lock, same answer.
- A parent's family never changes: no function in the migrations updates a parent's family link (they change only status), so the family read before the locks is the family locked. Code generation keeps a guard test that fails if a later change ever lets a parent move between families.
- The list is de-duplicated and capped at 50. Over the cap, the shared entry refuses: it takes no lock at all (not the caller's either) and returns the status `too_many_named`. It never truncates the list, because a dropped family would be left unlocked.
- The to-do pull is the only command that can name more than two families. Its own "more than 50 to-dos" check runs after the shared entry today, so the shared-entry cap is what binds first. On `too_many_named` the pull answers with the same result it already gives for more than 50 to-dos, so a person sees no new message; a request of 50 to-dos or fewer can never reach 51 families, so normal behaviour does not change (NFR6.8 holds). The other FR1 commands name at most two families and treat `too_many_named` as an invalid request.
- Test: a pull with 51 to-dos claimed by 51 different families gets the existing too-many answer, takes no standing lock (a removal of one of those families held open does not make it wait) and changes nothing.

### Refused callers (NFR5.6, NFR5.7)

A refused caller takes its shared locks inside its own call and releases them when the call ends with the refusal. The 5-second lock wait limit (`performance-design.md`) caps how long it can ever hold them while waiting. Refusals roll back, so nothing is written.

### Database permissions (NFR5.4)

- The new overload of `platform_idempotency_check` gets its own `revoke all` and `grant execute` to the same roles as the existing form.
- A test calls the shared entry with three inputs and checks it resolves to the existing form without ambiguity (the new form has a fourth input with no default).
- `tests/database/identity-catalogue.test.ts` lists the new overload in the elevated-function list and the scope-probe decisions.

### Revived access (NFR5.5)

`grant_change` checks account, parent and family status after taking the subject's and the scope's standing locks, so a role can never be written for a person being removed at that moment or already removed.

### Accepted residual

The short wait a same-community caller may notice while a family is being removed is accepted, as recorded in `security-requirements.md`.
