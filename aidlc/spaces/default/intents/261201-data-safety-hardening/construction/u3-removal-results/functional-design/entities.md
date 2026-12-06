# Entities: U3 Removal results and small leaks

Source: `unit-of-work.md` (U3), `requirements.md` (FR6, FR7, FR11, NFR1 to NFR6), answer Q4 in `requirements-analysis-questions.md`. There is no `components.md` for this work (Domain Design did not apply); existing records are named by their current role in the app. U3 adds no table. The YAML block is the source of truth; `functional-spec.md` carries a derived diagram.

```yaml
entities:
  - name: LifecycleCandidate
    status: changed
    description: >
      A removed family on the data protection admin page, with the outcome a run would produce today (FR7.1).
      Today its state says "anonymise" when the plain reference check finds something, before the run's own clean-up
      steps have cleared what they clear.
    attributes:
      - {name: family_id, type: identifier, required: true, references: Family}
      - {name: version, type: integer, required: true, constraints: "the version the run must match"}
      - {name: state, type: text, required: true, allowed: [eligible-delete, eligible-anonymize, blocked], constraints: "eligible-* is the outcome a run would produce (BR5.1); blocked carries the blockers"}
    constraints:
      - "state is never 'eligible-anonymize' for a family the run would delete, and never 'eligible-delete' for a family the run would anonymise, as far as the list can tell at the moment it is read (BR5.1, BR5.2)"
    relationships:
      - {to: Family, cardinality: "1 to 1", direction: "candidate describes one removed family"}

  - name: LifecycleRunRequest
    status: changed
    description: >
      The anonymise-or-delete command. It now carries the outcome the screen showed, so the run can tell when the
      outcome has changed (FR7.2).
    attributes:
      - {name: family_id, type: identifier, required: true, references: Family}
      - {name: expected_version, type: integer, required: true}
      - {name: expected_outcome, type: text, required: false, allowed: [delete, anonymise], constraints: "sent by the app on every run; absent means no comparison (BR5.4)"}
      - {name: confirmed, type: boolean, required: true}
    constraints:
      - "expected_outcome is part of the repeated-click fingerprint, so the same key with another outcome is a conflict (BR5.4)"
    relationships:
      - {to: LifecycleCandidate, cardinality: "1 to 1", direction: "built from the candidate the screen showed"}

  - name: LifecycleRunResult
    status: changed
    description: >
      The answer of a run. A refused run because the outcome changed carries the two outcomes; a finished run states
      what happened and says it again on a repeated click.
    attributes:
      - {name: outcome, type: text, required: false, allowed: [deleted, anonymized], constraints: "present on success, also when a repeated click returns the stored answer (BR5.5)"}
      - {name: expected_outcome, type: text, required: false, constraints: "present on LIFECYCLE_OUTCOME_CHANGED"}
      - {name: actual_outcome, type: text, required: false, constraints: "present on LIFECYCLE_OUTCOME_CHANGED"}
    constraints:
      - "LIFECYCLE_OUTCOME_CHANGED changes nothing: no step, no audit row, no stored result (BR5.3)"
    relationships: []

  - name: RemovalReadState
    status: new
    description: >
      What a removal result page knows about the subject: removed, not removed, or unknown because the record could
      not be read (FR6.3). A screen model only, no stored data.
    attributes:
      - {name: removed, type: text, required: true, allowed: [removed, not_removed, unknown], constraints: "unknown only when the read of the record failed (BR3.1)"}
      - {name: flagged_items, type: text, required: true, allowed: [read, unreadable], constraints: "a failed read never hides the other parts of the page (BR4.1)"}
    constraints:
      - "the page shows the success message, the sign-out warning, the erasure warning and the group list by what the address and their own reads say, not by the flagged-items read (BR4.1)"
    relationships: []

  - name: RemovalRequestKey
    status: changed
    description: >
      The request key of a removal form. It is made from the subject and its version, so the same form, shown again or
      sent twice, reuses it and a second send returns the stored answer (FR6.2).
    attributes:
      - {name: key, type: text, required: true, constraints: "'remove:<subject kind>:<subject id>:v<version>'; at most 150 characters (BR2.1)"}
    constraints:
      - "a new version (after the removal, a restore or any other change) gives a new key (BR2.1)"
    relationships: []

  - name: RecurringOccurrence
    status: changed
    description: >
      One due date of a recurring duty. A skipped occurrence keeps the account that skipped it; when that person is
      removed, the account id leaves the row (FR11.2).
    attributes:
      - {name: skipped_by_account_id, type: identifier, required: false, constraints: "cleared by a removal of the person who skipped (BR7.1, BR7.2)"}
      - {name: skipped_by_removed, type: boolean, required: true, constraints: "true when the person who skipped was removed"}
    constraints:
      - "a skipped row needs its time, a reason, and either an account id or the removed flag; the removed flag still excludes a parent id (BR7.3)"
    relationships: []
```

The entity set is small: one list item that now means what the run will do, one command that carries what the screen showed, one answer that says what happened, a screen model for the three states of a result page, a stable request key, and one table constraint that lets a removal clear an account id.
