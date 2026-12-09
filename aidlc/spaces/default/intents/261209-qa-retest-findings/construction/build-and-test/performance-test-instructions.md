# Performance Test Instructions: QA retest findings

**Collaborator:** aidlc-quality-agent

## Target

The unfiltered `/teacher/schedule` must stay light: at most 50 rows and 50 cards per page, a DOM well under 5,000 elements, and its accessibility scan inside the 30 s test budget (before the fix: about 120,000 elements, a 15 MB page, a scan of 3+ minutes).

## How to check

```bash
npx vitest run tests/integration/teacher-schedule-paging.test.tsx
npm run qa:browser -- --grep "COMP-A11Y"
```

The first asserts row, card and DOM-element counts with 3,000 entries. The second measures the real page on the QA stack (scan time about 1 s).

## Limits

- Paging happens after `schedule_get` returns the whole list (about 2,800 entries), so the server read is not reduced; no load test was run against it.
- The before-fix measurements are in `construction/code-generation/schedule-measurement.md` (Firefox figures not captured).
