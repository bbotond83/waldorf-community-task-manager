# Entities: U1 Removal races and lock order

## Entity model

U1 adds no table and no column. It changes when existing records may be linked to a person and in which order they are locked. The entities below are the existing ones these rules act on, limited to the attributes the rules read. Inputs: `unit-of-work.md` (U1 boundary), `unit-of-work-story-map.md` (FR1 and FR2 rows), `requirements.md`. No `components.md` exists for this work (Domain Design did not apply); the existing code structure, as recorded in the code knowledge base, stands in for it.

```yaml
entities:
  - name: FamilyStandingLock
    description: >
      A logical lock, one per family, held to the end of a transaction. Not stored as a row.
      Removals and the later lifecycle run hold their subject's lock exclusively; every command of a
      parent holds its own family's lock shared. U1 extends the shared use to families a command names.
    attributes:
      - { name: family_id, type: identifier, required: true, references: Family.id }
      - { name: mode, type: enum, required: true, allowed: [shared, exclusive] }
      - { name: key, type: integer, required: true, constraints: "derived from schema name and family_id; defines the order in which several are taken" }
    constraints:
      - "Taken before any row lock of the same transaction."
      - "Several in one transaction are taken in ascending key order, in one pass."

  - name: Family
    description: A household. Removal sets it to archived; restore sets it back to active.
    attributes:
      - { name: id, type: identifier, required: true, unique: true }
      - { name: status, type: enum, required: true, allowed: [active, archived] }
      - { name: anonymized_at, type: timestamp, required: false }
      - { name: version, type: integer, required: true, min: 1 }
    relationships:
      - { to: Parent, cardinality: one-to-many }
      - { to: Assignment, cardinality: one-to-many }

  - name: Parent
    description: A parent record in a family. Removal alone sets it to archived and cuts the account link.
    attributes:
      - { name: id, type: identifier, required: true, unique: true }
      - { name: family_id, type: identifier, required: true, references: Family.id }
      - { name: account_id, type: identifier, required: false, references: Account.id }
      - { name: status, type: enum, required: true, allowed: [active, archived] }

  - name: Account
    description: A sign-in account. Removal deactivates the accounts of the removed people.
    attributes:
      - { name: id, type: identifier, required: true, unique: true }
      - { name: status, type: enum, required: true, allowed: [active, deactivated], constraints: "a deactivated account may not gain a role" }

  - name: RoleGrant
    description: A role given to an account (parent in a family, teacher, super admin).
    attributes:
      - { name: subject_id, type: identifier, required: true, references: Account.id }
      - { name: role, type: enum, required: true, allowed: [parent, kindergarten_teacher, super_admin, group_admin] }
      - { name: scope_type, type: enum, required: true, allowed: [family, organization, group] }
      - { name: scope_id, type: identifier, required: true }
      - { name: revoked_at, type: timestamp, required: false }

  - name: Duty
    description: A task row (duty) that families take places on. Locked before its places.
    attributes:
      - { name: id, type: identifier, required: true, unique: true }
      - { name: status, type: enum, required: true }
      - { name: version, type: integer, required: true }

  - name: Place
    description: An assignment row, one family's place on a duty.
    attributes:
      - { name: id, type: identifier, required: true, unique: true }
      - { name: task_id, type: identifier, required: true, references: Duty.id }
      - { name: family_id, type: identifier, required: true, references: Family.id }
      - { name: status, type: enum, required: true, allowed: [active, swap_pending, cancellation_pending, removed] }
      - { name: version, type: integer, required: true }

  - name: ChangeRequest
    description: A swap or cancellation request between families, open until answered, expired or cancelled.
    attributes:
      - { name: id, type: identifier, required: true, unique: true }
      - { name: kind, type: enum, required: true, allowed: [swap, cancellation] }
      - { name: status, type: enum, required: true }
      - { name: source_family_id, type: identifier, required: true, references: Family.id }
      - { name: target_family_id, type: identifier, required: false, references: Family.id }
      - { name: source_task_id, type: identifier, required: true, references: Duty.id }
      - { name: target_task_id, type: identifier, required: false, references: Duty.id }
      - { name: assignment_id, type: identifier, required: true, references: Place.id }
      - { name: target_assignment_id, type: identifier, required: false, references: Place.id }

  - name: PersonLinkedRecord
    description: >
      The records a named command links to a person, grouped because U1 treats them alike: a book's
      owner, an event role's named parent, a checklist claim's claimant (through pulling a to-do into an
      event), and a place given by reassignment. None has a foreign key to the person, so only command
      checks and locks protect the link.
    attributes:
      - { name: kind, type: enum, required: true, allowed: [book_owner, event_role_parent, checklist_claimant, reassigned_place] }
      - { name: parent_id, type: identifier, required: false, references: Parent.id }
      - { name: family_id, type: identifier, required: false, references: Family.id }
    constraints:
      - "May be created only while the named parent and family are active, checked after their standing lock is held."
```

## Summary

- One logical entity carries the change: the per-family standing lock, now also taken shared by commands that name a family or parent other than the caller's own.
- Family, Parent and Account supply the status that decides. RoleGrant is the record FR1.7 protects.
- Duty, Place and ChangeRequest are the rows whose lock order FR2 fixes.
- PersonLinkedRecord groups the four links the FR1 commands create; no schema change is made to them.
