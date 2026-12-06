# Entities: U5 Missing two-at-once and clock-change tests

## Context

U5 adds tests and changes no rule. It adds no entity and no attribute. The block lists the existing entities the tests act on and the attributes whose values the expected results name, so the rules in `rules.md` can point at them. Names are the existing logical names; the code owns the physical shape.

```yaml
entities:
  - name: Event
    description: A community event that can carry a checklist. Existing.
    attributes:
      - { name: status, type: enum, required: true, allowed: [planned, cancelled], note: "a checklist is open only while planned and not yet ended" }
      - { name: starts_at, type: instant, required: true }
      - { name: ends_at, type: instant, required: true }
      - { name: signup_deadline, type: calendar_date, required: false, note: "Hungarian calendar day" }
      - { name: notice_lead_days, type: integer, required: false }
    relationships:
      - { to: ChecklistTask, cardinality: one-to-many }
  - name: ChecklistTask
    description: One task on an event's checklist. Existing.
    attributes:
      - { name: deadline, type: calendar_date, required: false, constraints: ["not after the event's end day in Hungarian time"] }
      - { name: time_matters, type: boolean, required: true, default: false }
      - { name: helpers_needed, type: integer, required: true, min: 1, max: 20 }
      - { name: done_at, type: instant, required: false }
      - { name: done_by_parent, type: reference, references: Parent, required: false }
      - { name: version, type: integer, required: true }
    relationships:
      - { to: ChecklistClaim, cardinality: one-to-many }
  - name: ChecklistClaim
    description: A parent's claim on a checklist task. Existing.
    attributes:
      - { name: parent, type: reference, references: Parent, required: true }
      - { name: chosen_at, type: instant, required: false, note: "only for a task whose time matters; inside the event" }
  - name: PickingWeek
    description: A rota week of the indoor-cleaning or front-garden job; the family holding it owes one weekend pick. Existing.
    attributes:
      - { name: job, type: enum, allowed: [indoor_cleaning, front_garden] }
      - { name: family, type: reference, references: Family, required: false, note: "empty after an approved cancellation" }
  - name: WeekendPick
    description: The slot a picking week's family chose on the weekend. At most one per picking week. Existing.
    attributes:
      - { name: picking_week, type: reference, references: PickingWeek, required: true, unique: true }
      - { name: weekend_slot, type: reference, references: WeekendSlot, required: true }
  - name: WeekendSlot
    description: One slot of the weekend animal-care week, held by exactly one family through its place. Existing.
    attributes:
      - { name: holder_family, type: reference, references: Family, required: true }
      - { name: source, type: enum, allowed: [rota_publish, weekend_pick] }
  - name: AnimalCareSlot
    description: A morning or afternoon animal-care slot on a calendar day. Existing.
    attributes:
      - { name: slot_date, type: calendar_date, required: true }
      - { name: part, type: enum, allowed: [morning, afternoon] }
      - { name: starts_at, type: instant, required: true, note: "slot_date plus the calendar's local start time, in Hungarian time" }
      - { name: give_up_cut_off, type: instant, derived: true, note: "24 hours before starts_at; slots exist only Monday to Friday, so this equals the start's clock time on the previous Hungarian day" }
  - name: Notice
    description: A message to a parent, sent at most once per once-key. Existing.
    attributes:
      - { name: kind, type: text }
      - { name: once_key, type: text, unique: true }
```

## Summary

No new entity or attribute, and no changed meaning. The give-up cut-off stays 24 hours before the start.
