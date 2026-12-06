# Entities: U2 No re-load, restore and e-mail erasure

Source: `unit-of-work.md` (U2), `requirements.md` (FR3, FR4, FR5, NFR1 to NFR6), answers Q1 to Q4 in `functional-design-questions.md`. There is no `components.md` for this work (Domain Design did not apply); existing records are named by their current role in the app. The YAML block is the source of truth; `functional-spec.md` carries a derived diagram.

```yaml
entities:
  - name: BlockedFamilyName
    status: new
    description: >
      A family name that the spreadsheet load may never create again, kept only as a keyed fingerprint (FR3.2).
      Saved by every anonymise-or-delete run (Q2), for the name the family was loaded under and its current name (Q1).
    attributes:
      - {name: organization_id, type: identifier, required: true, references: Community}
      - {name: fingerprint, type: text, required: true, constraints: "64 lower-case hex characters; keyed hash, see BR1.1"}
      - {name: blocked_at, type: timestamp, required: true, default: now}
    constraints:
      - "unique (organization_id, fingerprint): a second family with the same name adds nothing"
      - "holds no name, contact detail, family id or parent id (FR3.2)"
    relationships: []

  - name: FingerprintKeyCheck
    status: new
    description: >
      Proof of which secret key the saved fingerprints were made with, without holding the key. One per database copy.
    attributes:
      - {name: check_value, type: text, required: true, constraints: "64 lower-case hex characters; keyed hash of a fixed label, see BR1.3"}
      - {name: recorded_at, type: timestamp, required: true, default: now}
    constraints:
      - "at most one row; recorded by the first load run or anonymise-or-delete run, never changed afterwards"
    relationships: []

  - name: FamilyLoadRecord
    status: changed
    description: >
      The existing record of one family created by the spreadsheet load (today `migration_loads`). Its key for a family
      becomes the keyed fingerprint of the spreadsheet name instead of a plain hash of it (BR2.2).
    attributes:
      - {name: source_key, type: text, required: true, unique: true, constraints: "families: 'u15:family:' + fingerprint; to-dos and books unchanged"}
      - {name: organization_id, type: identifier, required: true, references: Community}
      - {name: family_id, type: identifier, required: true, references: Family}
      - {name: payload_hash, type: text, required: true, constraints: "hash of the loaded row, unchanged"}
      - {name: loaded_at, type: timestamp, required: true}
    constraints:
      - "deleted by the anonymise-or-delete run on both outcomes, after its fingerprint is blocked (BR3.3)"
    relationships:
      - {to: Family, cardinality: "many-to-one", direction: "record -> family"}

  - name: RemovedMemberAccount
    status: new
    description: >
      For a family that is removed but can still be restored, the link from each removed member to their sign-in
      account, kept because removal clears the parent's own account link (FR5.3).
    attributes:
      - {name: parent_id, type: identifier, required: true, unique: true, references: Parent}
      - {name: account_id, type: identifier, required: true, unique: true, references: Account}
      - {name: family_id, type: identifier, required: true, references: Family}
      - {name: organization_id, type: identifier, required: true, references: Community}
      - {name: removed_at, type: timestamp, required: true, default: now}
    constraints:
      - "written by family removal only, for each active parent that had an account at that moment"
      - "deleted when the parent accepts a new invitation (BR4.4, BR4.5) or when the family is anonymised or deleted (BR5.1)"
    relationships:
      - {to: Parent, cardinality: "one-to-one", direction: "link -> parent"}
      - {to: Account, cardinality: "one-to-one", direction: "link -> account"}

  - name: Account
    status: changed
    description: The existing application account of a sign-in user. Its address can now be erased.
    attributes:
      - {name: id, type: identifier, required: true, constraints: "same id as the sign-in user"}
      - {name: email, type: text, required: true, unique: true, constraints: "a real address, or the placeholder 'erased-<account id>@erased.invalid' once erased (BR5.6)"}
      - {name: status, type: enum, required: true, allowed: [active, deactivated]}
    constraints:
      - "an erased account stays deactivated for ever; only its id remains for history"
    relationships: []

  - name: SignInErasure
    status: new
    description: >
      One unfinished erasure of a sign-in user from the sign-in service, listed on the data protection page with a retry
      button until it succeeds (FR5.7). Stores no more than retrying needs.
    attributes:
      - {name: id, type: identifier, required: true}
      - {name: organization_id, type: identifier, required: true, references: Community}
      - {name: account_id, type: identifier, required: true, unique: true, references: Account}
      - {name: reason, type: enum, required: true, allowed: [family_anonymised, family_deleted, parent_removed, account_replaced]}
      - {name: created_at, type: timestamp, required: true, default: now}
      - {name: attempts, type: integer, required: true, default: 0, min: 0}
      - {name: last_attempt_at, type: timestamp, required: false}
      - {name: last_failure, type: enum, required: false, allowed: [unavailable, rejected]}
    constraints:
      - "no address, name, family id or parent id"
      - "deleted when the erasure succeeds; there is no 'done' state kept"
    relationships:
      - {to: Account, cardinality: "one-to-one", direction: "erasure -> account"}

  - name: Invitation
    status: changed
    description: The existing invitation of one address. A parent removed alone loses theirs at once (BR5.2).
    attributes:
      - {name: email, type: text, required: true}
      - {name: target_id, type: identifier, required: false, references: Parent}
      - {name: status, type: enum, required: true, allowed: [pending, accepting, accepted, revoked, replaced]}
    constraints:
      - "a parent removed alone: every invitation is deleted, not only revoked"
    relationships:
      - {to: Parent, cardinality: "many-to-one", direction: "invitation -> parent"}
```

## Summary

- Three new records support the re-load block: **BlockedFamilyName** (keyed fingerprint only), **FingerprintKeyCheck** (detects a missing or different key) and the changed **FamilyLoadRecord** key.
- **RemovedMemberAccount** keeps a removed member's account findable while the family can be restored; it is what lets restore bring the old sign-in back through a new invitation (FR4) and lets the later run find the accounts to erase (FR5.1).
- **Account** gains an erased form with a placeholder address; **SignInErasure** is the pending list with retry.
- **Invitation** behaviour changes only for a parent removed alone.
