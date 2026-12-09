# Security Test Instructions: QA retest findings

**Collaborator:** aidlc-quality-agent

## Scope

No authorization, session or database rule changed. Two points need a check:

- **Page parameter:** `?page=` is user input. `parseSchedulePage` accepts only a positive whole number and falls back to page 1; the page is clamped to the last page. Covered in `tests/integration/teacher-schedule-paging.test.tsx`.
- **QA queue retirement:** `retireQueuedMail` uses a fixed list of schema names (never input) and runs only through the QA CLI against the isolated QA database (`assertRunningStack`, `qaEnvironment`).

## Commands

```bash
npx vitest run tests/integration/teacher-schedule-paging.test.tsx
npm run qa:test
npm run scan:privacy
```

Dependency and secret scanning run inside `npm run verify:local`.

## Privacy

No real name, e-mail address or phone number was added. Test addresses are invented and in `scripts/verification/privacy-allowlist.json`; the privacy scan passed (2,196 files).
