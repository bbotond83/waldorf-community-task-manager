# Reliability Design: U2 Spreadsheet load and sign-in after removal

## Context

Implements NFR1.1, NFR2.1, NFR3.1, NFR4.1 and NFR6.9 to NFR6.13 (`reliability-requirements.md`) on top of the functional design (W1 to W8, the test table, BR2.5, BR4.4, BR5.3, BR5.4). Settles the NFR requirements review's points R-01 (time limit) and R-02 (already gone).

## R1 Commit first, then call the sign-in service (NFR6.4, NFR6.9)

```
command (run | removal alone | acceptance at another address)
  -> one transaction: change + placeholder + SignInErasure rows -> COMMIT
  -> answer carries erasure list [{erasureId, userId}]
server, for each listed erasure, one at a time, within the P4 budget:
  deleteUser(userId) -> admin call: erasure_done | erasure_failed(kind)
```

No database transaction is open while the sign-in service is called, so a slow or stopped service holds no lock. A failure at any point after commit leaves the change committed and the erasure pending; the command's answer is already decided and only its message gains the pending count.

## R2 Time limit per call (NFR6.4; review R-01)

Each call uses the admin client's existing limit, `SERVICE_TIMEOUT_MS` (8 seconds, `src/identity/service.ts`). `AdminAccess.deleteUser` does not change. The 10 seconds in NFR6.4 and NFR6.9 is read as "at most 10 seconds"; the existing 8 seconds meets it, and adding a separate limit for one call would make two limits to keep in step. The existing admin-client tests already cover the timeout path, which maps to `unavailable`.

## R3 Reading the delete answer (NFR6.10; review R-02)

| Admin client answer | Meaning | Database step |
|---|---|---|
| `ok` | deleted | `erasure_done` |
| `rejected` with status 404 | already gone | `erasure_done` |
| `rejected`, any other status | refused | `erasure_failed`, kind `rejected`, status kept |
| `unavailable` (network, timeout, 5xx, 429) | unavailable | `erasure_failed`, kind `unavailable` |

The rule lives in one small function next to the erasure code, with a unit test per row, including 404 counting as done and 400 and 403 staying `rejected`. A `rejected` erasure stays pending and can be retried; the page shows its kind and status so the super admin can see when retrying will not help.

## R4 Safe to repeat and two at once (NFR6.10, BR5.4)

- `erasure_done` locks the erasure row and deletes it; with no row it answers done. Done twice answers done.
- `erasure_failed` locks the row, adds one to the attempts and records time, kind and status; with no row (another retry already finished) it answers done, so a late failure never brings an erasure back.
- Two retries at once may both call the sign-in service; the second gets 404, which counts as done (R3), and the row lock makes the deletion happen once. The forced test holds the row lock in one session while the second retry runs, in both orders.
- Retry start (super admin) returns the erasure's user id only while the row exists; a gone erasure answers done and the server calls nothing.

## R5 Lock order (NFR6.11, BR2.5)

The per-key lock is a transaction-level advisory lock on the fingerprint (the same key derivation in both functions, in one shared internal helper).

- **Run:** family row, then the existing locks (duties and places, accounts from the kept links, parents, memberships), then the fingerprint locks in ascending fingerprint order, then task and assignment rows ascending, as the team's fixed order requires.
- **Load:** its one fingerprint lock before any row is created; it takes no family, task or assignment lock before that.

Neither side can wait on the other in a circle. The forced test holds the per-key lock in one session and starts the other side, in both orders; the existing lock timing tests pass unchanged.

## R6 Acceptance can be repeated (NFR6.12, NFR5.7)

The reuse path commits the database part first (`security-design.md`, S5). A failure after commit and before `setPassword` or `setBan(false)` leaves the invitation accepted, the account linked and the ban on. A second submit of the same invitation finds the acceptance already committed (the stored result of the same request key, or, for a new request key, the invitation accepted for this reused account) and repeats only the two service steps, both safe to repeat. Code generation checks which of the two the existing acceptance flow already gives and adds only the missing one. The test fails the service after commit, then submits again and signs in.

## R7 Unchanged behaviour (NFR6.13)

Only the tests that pin the replaced behaviour change in the same pull request: BR35.2 (accounts keep addresses after anonymisation) and the address staying taken after removal, plus the load tests that assert the old plain-hash family key. The pull request summary lists each changed existing test.

## R8 Checks (NFR1.1, NFR2.1, NFR3.1, NFR4.1)

- Each row of the functional design's test table becomes its six cases or the recorded reason one cannot apply.
- Two-at-once cases force the overlap by holding the lock named in R4 or R5; none relies on timing.
- New test files go into their `test:database:*` script and the shuffled run; every listed path is checked to exist. Test addresses go into `scripts/verification/privacy-allowlist.json`.
- New tests set up their own dates or use the shared date helpers and pass in `test:database:moved-clock`.
- `npm run verify:local` and the shuffled database run pass, with coverage at least 80% for lines, branches and functions.

## Recovery

A refused write rolls back. A pending erasure is retried by the super admin. A lost key is handled by the replace command (`security-design.md`, S3). Local data is reset with the existing commands.
