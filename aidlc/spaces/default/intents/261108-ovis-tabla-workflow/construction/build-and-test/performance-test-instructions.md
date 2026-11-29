# Performance Test Instructions

Targets come from each Unit's `performance-requirements.md`. Related files: each Unit's `code-generation-plan`, `unit-test-instructions` and `code-summary`.

## Database timings

These tests fail above their limit and run inside the full check: the `*-timing.test.ts` files, plus timing cases in `rota-plan`, `rota-checks`, `working-groups`, `recurring-check`, `todo-*`, `removal-reads` and `checklist-checks`. Measured values are in `.verification/logs/database-directory.log`.

## Page timings

The full check **skips** most of these (`sign-in-timing` has no switch and also runs without one). With the stack running, the settings loaded (see `build-instructions.md`) and a fresh production build, after `pkill -f next-server`:

```bash
ANIMAL_TIMING=1 CHECKLIST_TIMING=1 COMMUNITY_TIMING=1 DIRECTORY_TIMING=1 EVENT_TIMING=1 LIBRARY_TIMING=1 NOTICES_TIMING=1 RECURRING_TIMING=1 REMOVAL_TIMING=1 ROTA_TIMING=1 SWAP_TIMING=1 TODO_TIMING=1 WORKING_GROUP_TIMING=1 npx playwright test --config playwright.config.ts --project=chromium --workers=1 tests/browser/{animal-care,checklists,community,directory,events,library,notices,recurring-page,removal,rota,sign-in,swaps,todo,working-groups}-timing.spec.ts
```

Each spec fills its own worker copy with invented data. One extra test, the every-weekday setup check in `recurring-page-timing` (`RECURRING_TIMING_WEEKDAYS=1`), is not a speed target and is skipped by this command.

## Limits

Timings are from the owner's computer, in Chromium only. They say nothing about a hosted site.
