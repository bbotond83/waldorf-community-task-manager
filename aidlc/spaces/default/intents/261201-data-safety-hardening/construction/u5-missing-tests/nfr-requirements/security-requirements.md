# Security Requirements: U5 Missing two-at-once and clock-change tests

## Context

Sources: NFR5 in `requirements.md`; the functional design (`rules.md` BR4.1, BR4.3, BR4.5 refusals); the team rule that no real person's data enters the repository.

## Requirements

| ID | Requirement | Target | How it is checked |
|---|---|---|---|
| NFR5.9 | Tests change nobody's reach | U5 adds no policy, grant, function or role change unless a test finds a defect (BR7.1); then the fix follows the team database template (`revoke all`, explicit grant, schema-neutral) | Review; the identity catalogue test |
| NFR5.10 | Refusals are asserted by their existing codes | Refused cases assert the exact existing answer (`authorization_denied`, `TASK_DONE`, `CHECKLIST_TASK_UNAVAILABLE`, `EVENT_CLOSED`, `TASK_HAS_CLAIMS`, `SLOT_GIVE_UP_TOO_LATE`) and that nothing was written. The same-shape-for-missing-and-forbidden half of NFR5 is unchanged because U5 adds no read path | The new tests |
| NFR5.11 | Test data is invented | Only invented names, addresses and phone numbers; every address or number used is added to `scripts/verification/privacy-allowlist.json`; test addresses in tests run under the moved clock start with `worker_3.`; rows left in `public.sign_in_attempts` by such a run are cleaned as the existing moved-clock tests do | Privacy scan in `npm run verify:local` |
| NFR5.12 | Tests run only on worker copies | Database tests run on separate worker copies, never on the main (public) data | Test commands used |

## Threat considerations

A race that lets a former family pick, or a claim land on a deleted or cancelled event, would break access or data rules; U5 tests exist to catch exactly that.
