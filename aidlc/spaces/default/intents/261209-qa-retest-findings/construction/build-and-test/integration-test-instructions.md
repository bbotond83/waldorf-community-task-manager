# Integration Test Instructions: QA retest findings

**Collaborator:** aidlc-quality-agent

## Framework and setup

- Component test of the paging: `tests/integration/teacher-schedule-paging.test.tsx` (Vitest), 3,000 synthetic entries, no database.
- Independent browser suite (Playwright, `playwright.independent.config.ts`) against the isolated QA stack at the frozen commit.

## Commands

```bash
npx vitest run tests/integration/teacher-schedule-paging.test.tsx
npm run qa:prepare && npm run qa:start
npm run qa:browser
```

Targeted: `npm run qa:browser -- --grep "COMP-A11Y|IQA-02-08"`.

## Expected result

- All 468 cases pass in qa-chromium, qa-firefox and qa-mobile-chrome.
- IQA-02-08: both new emails `sent`, delivered within the 5-pass / 20 s bound.
- COMP-A11Y on the unfiltered `/teacher/schedule`: no serious or critical findings, well inside the 30 s test budget.

## Test data

Invented data only. The suite relies on data that builds up over a run; on a freshly seeded stack, COMP-NFR and COMP-ROUTE (Chromium) fail because fewer than 20 active families exist. Run the full suite twice, or on a stack that has already been used, until that dependency is fixed separately.
