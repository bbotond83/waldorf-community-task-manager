# Observability Requirements: U5 Missing two-at-once and clock-change tests

## Context

Sources: NFR1 and NFR6 in `requirements.md`; the functional design (`rules.md` BR4.3, BR4.4, BR5.3, BR6.3 on notices). No hosted monitoring exists.

## Requirements

| ID | Requirement | Target | How it is checked |
|---|---|---|---|
| NFR1.3 | Failures explain themselves | Each assertion names the case, the order and the expected code or state so a failing run shows which overlap broke | Review of test messages |
| NFR6.15 | Notices are checked by their kind and once-key | Tests that expect or forbid a notice (`weekend_pick_reminder`, lead notices, empty-slot messages) count rows by kind and once-key, and check a second run creates none | The new tests |
| NFR6.16 | No new log or audit kind | U5 adds none; existing audit behaviour is unchanged | Review |

## Dashboards and alerts

None: no hosted site exists (team deployment rule).
