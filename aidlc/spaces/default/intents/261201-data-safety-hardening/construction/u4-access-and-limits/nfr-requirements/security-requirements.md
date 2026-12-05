# Security Requirements: U4 Access, privacy and helper limit

## Context

Sources: NFR5 in `requirements.md` (no change widens anyone's reach; refusals do not reveal whether a record exists), FR8 to FR10 and answers Q5, Q6, Q10, Q13 there; the functional design (`functional-spec.md` D1 to D4, W1 to W3; `rules.md` BR1.1 to BR3.4); the team code style (business rules in named database functions behind row-level security, `revoke all` then explicit `grant execute`).

## Authorization model

- **Coordinators:** unchanged (BR1.1, BR1.2). U4 adds tests only.
- **Notes:** narrowed. A sign-up note or checklist claim note goes only to a member of the writer's family, the event's organising team (edit rights or the organiser list, including event-role organisers) and the super admin (BR2.1, BR2.4). Everyone else still sees the row and the names.
- **Helper limit:** a data rule, not an access rule. It refuses an over-limit write whoever makes it.

## Requirements

| ID | Requirement | Target | How it is checked |
|---|---|---|---|
| NFR5.1 | Notes reach only the allowed readers | For each of the two read functions: own family (both parents), coordinator of the event's group, event-role organiser parent and super admin get the note; another family, a teacher, an organiser of another event and a parent whose organiser mark was removed get no note | Allowed and refused cases of the fixed test list for BR2.1 and BR2.4 |
| NFR5.2 | An empty family never matches | A caller with no family (teacher, super admin without a parent record) never matches a sign-up or claim on family; a typed-name claim (no family) shows its note only to the team and super admin. The comparison treats a missing family on either side as no match, never as equal | Test: a teacher reads a checklist with a typed-name claim carrying a note and gets no note; a super admin with no parent record still gets it through the team rule |
| NFR5.3 | A hidden note leaves no trace | The answer for a not-allowed reader has the same shape and the same other values as today; the note field is empty exactly as for a row without a note | Test compares a not-allowed reader's answer with an allowed reader's answer, field by field except the note |
| NFR5.4 | No direct table path to a note | Each application role (anonymous, signed-in, service) gets no row from a direct read of `event_signups` or `checklist_claims`; no new policy, view or function returns either note column without the rule | Direct-read test per role and table; a catalogue check that only `event_get` and `checklist_get` mention the note columns among callable functions |
| NFR5.5 | Coordinator rule holds in both places | Database and pages agree: linked active parent in an active family, no parent grant needed; refused when the parent or family is not active or no parent is linked | BR1 cases of the fixed test list, in the database tests and in the page-level authorization tests |
| NFR5.6 | Guard code keeps the database permission pattern | The guard functions run with the owner's rights (so they count every claim regardless of the writer's read rules), set a fixed search path, start with `revoke all`, and are granted to no application role (only the database calls them) | `tests/database/identity-catalogue.test.ts` extended in the same change (elevated-function list, scope-probe decisions) |
| NFR5.7 | Refusals reveal nothing new | The guard answers with existing codes only (`TASK_TAKEN`, `below_claims`, `request_invalid`); a claim on a task of another community is refused by the functions exactly as today | Refused and out-of-reach cases assert the exact code |

## Threat considerations

- **Sensitive notes.** A parent may write health or child details in a note (Q6). NFR5.1 to NFR5.4 confine them to people who need them.
- **Inference from absence.** If hidden notes were marked, a reader would learn that a note exists. NFR5.3 and answer Q1 A rule this out.
- **Over-claiming.** A write path that skips the claim functions could put more helpers on a task than planned. The guard refuses it (BR3.1 to BR3.3).

## Data protection

U4 stores no new personal data and moves none. Anonymisation still empties a claim's parent, family and note (unchanged). No real names or contact details appear in tests (project rule); any test phone number or e-mail address goes into `scripts/verification/privacy-allowlist.json`.
