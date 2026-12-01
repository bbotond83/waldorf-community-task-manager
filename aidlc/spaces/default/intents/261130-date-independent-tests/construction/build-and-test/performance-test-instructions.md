# Performance Test Instructions

No new performance requirement exists. The rule is that no time limit or threshold is relaxed (NFR1 in the requirements).

## Existing Speed Checks

- The database timing tests are part of the `test:database:*` lists, so the full moved-clock runs cover them on both pretend dates. `library-timing` and `removal-reads` now set up their own dates (`code-summary`).
- Commands and scope follow `unit-test-instructions` and plan steps 10 and 15 in `code-generation-plan`.

## Limits of the Evidence

The three browser timing specs that use the changed `prepareSwapTimingYear` helper (`swaps-timing`, `animal-care-timing`, `recurring-page-timing`) were not run in Code Generation. They are opt-in, so the full check skips them (see the test results).
