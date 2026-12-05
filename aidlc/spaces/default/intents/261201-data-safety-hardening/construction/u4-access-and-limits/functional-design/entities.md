# Entities: U4 Access, privacy and helper limit

## Entity model

U4 adds no table and no column. It changes who may read two existing note fields, and it makes the database itself hold a task's helper limit. The entities below are the existing ones these rules act on, limited to the attributes the rules read. Inputs: `unit-of-work.md` (U4 boundary), `unit-of-work-story-map.md` (FR8, FR9 and FR10 rows), `requirements.md`. No `components.md` exists for this work (Domain Design did not apply); the existing code structure, as recorded in the code knowledge base, stands in for it.

```yaml
entities:
  - name: CoordinatorGrant
    description: >
      An unrevoked group-admin role grant on an account, scoped to one group. It gives coordinator reach only
      while the account is linked to an active parent in an active family. No separate parent grant is needed.
    attributes:
      - { name: subject_id, type: identifier, required: true, references: Account.id }
      - { name: role, type: enum, required: true, allowed: [group_admin] }
      - { name: scope_id, type: identifier, required: true, references: Group.id }
      - { name: revoked_at, type: timestamp, required: false }
    relationships:
      - { to: Parent, cardinality: one-to-one, direction: "through Parent.account_id; must be active in an active family" }

  - name: Event
    description: An event of the community or of one group. Its organising team decides who reads notes.
    attributes:
      - { name: id, type: identifier, required: true, unique: true }
      - { name: group_id, type: identifier, required: false, references: Group.id, constraints: "empty for a community-wide event" }
    relationships:
      - { to: EventSignup, cardinality: one-to-many }
      - { to: ChecklistTask, cardinality: one-to-many }
      - { to: EventRole, cardinality: one-to-many }

  - name: OrganisingTeam
    description: >
      Derived, not stored. For one event: everyone who may edit it (the super admin, and for a group event the
      group's coordinators), plus the parents on the app's organiser list for it: the group's coordinators, the
      super admins' own parent records for a community-wide event, and parents marked as organiser on an event role.
      Only active parents in active families count. Today's helper for this question is the checklist team check.
    attributes:
      - { name: event_id, type: identifier, required: true, references: Event.id }
      - { name: member, type: identifier, required: true, constraints: "an account with edit rights, or a parent id on the organiser list" }

  - name: EventRole
    description: A named role on an event. A parent marked as organiser here joins the organising team without edit rights.
    attributes:
      - { name: parent_id, type: identifier, required: false, references: Parent.id }
      - { name: is_organiser, type: boolean, required: true, default: false }

  - name: EventSignup
    description: A parent's sign-up for an event, with an optional free-text note.
    attributes:
      - { name: id, type: identifier, required: true, unique: true }
      - { name: event_id, type: identifier, required: true, references: Event.id }
      - { name: parent_id, type: identifier, required: false, references: Parent.id, constraints: "empty after anonymisation" }
      - { name: family_id, type: identifier, required: false, references: Family.id, constraints: "the writer's family; empty after anonymisation" }
      - { name: note, type: text, required: false, max: 500, constraints: "private: see BR2.1" }

  - name: ChecklistTask
    description: One task in an event's checklist, with the number of helpers it needs.
    attributes:
      - { name: id, type: identifier, required: true, unique: true }
      - { name: helpers_needed, type: integer, required: true, min: 1, max: 20, default: 1 }
    constraints:
      - "Never fewer than the number of its claims (BR3.1, BR3.2)."
    relationships:
      - { to: ChecklistClaim, cardinality: one-to-many }

  - name: ChecklistClaim
    description: >
      A helper's place on a task: a parent (with family), or a typed name for someone without an account.
      Removal anonymisation empties the parent, family and note and keeps the row, so the place stays taken.
    attributes:
      - { name: id, type: identifier, required: true, unique: true }
      - { name: task_id, type: identifier, required: true, references: ChecklistTask.id }
      - { name: parent_id, type: identifier, required: false, references: Parent.id }
      - { name: family_id, type: identifier, required: false, references: Family.id }
      - { name: typed_name, type: text, required: false, max: 200 }
      - { name: note, type: text, required: false, max: 500, constraints: "private: see BR2.4" }
    constraints:
      - "parent_id and family_id are both set or both empty (existing)."
      - "Not both a parent and a typed name (existing)."
      - "A new claim has a parent or a typed name; an empty claim comes only from anonymisation (BR3.3)."
```

## Summary

- **CoordinatorGrant** is unchanged; U4 pins its existing rule with tests (FR8).
- **OrganisingTeam** is the one definition of "the event's organisers" for reading notes; it reuses the existing team check rather than adding a second list.
- **EventSignup.note** and **ChecklistClaim.note** become private to the writer's family, the organising team and the super admin.
- **ChecklistTask.helpers_needed** becomes a limit the database holds on every write, not only in the two claim functions.
