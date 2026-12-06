# Observability Design: U5 Missing two-at-once and clock-change tests

## Context

Implements NFR1.3, NFR6.15 and NFR6.16 (`observability-requirements.md`).

## Design

- Every assertion message names the rule ID, the case and the order ("BR4.3, indoor cleaning, pick first") so a failure points at one overlap.
- Notice checks count rows by kind and once-key for the family or parent concerned, and a second run of the daily check must add none.
- No new log or audit kind; the tests read existing tables only.
