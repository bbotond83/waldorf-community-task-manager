# Cross-Unit Traceability: QA retest findings

**Collaborator:** aidlc-quality-agent

## Verdict

PASS. `aidlc engine sensor-traceability --stage build-and-test` reports 24 of 24 requirement IDs covered and no uncovered element. The scope has no Units; all work is owned by the stage-level Code Generation record.

## Coverage per ID

| ID | Owning stage | Target file |
| --- | --- | --- |
| FR1.1 | code-generation | scripts/qa/deliver-until.ts |
| FR1.2 | code-generation | tests/independent/browser/pilots-duty.spec.ts |
| FR1.3, FR1.4 | code-generation | scripts/qa/deliver-until.test.ts |
| FR2.1, FR2.3 | code-generation | scripts/qa/retire-queued-mail.ts |
| FR2.2 | code-generation | scripts/qa/cli.ts |
| FR2.4 | code-generation | scripts/qa/retire-queued-mail.test.ts |
| FR3.1, FR3.2, FR3.3 | code-generation | construction/code-generation/schedule-measurement.md |
| FR4.1, FR5.2 | code-generation | tests/integration/teacher-schedule-paging.test.tsx |
| FR4.2, FR4.5 | code-generation | app/teacher/schedule/page.tsx |
| FR4.3 | code-generation | app/teacher/\_lib/paging.ts |
| FR4.4 | code-generation | app/teacher/schedule/\_components/SchedulePager.tsx |
| FR5.1 | build-and-test | verification/reports/local-acceptance.json |
| FR5.3 | build-and-test | build-and-test/test-results.md |
| NFR1 | code-generation | scripts/timed-run.ts (unchanged) |
| NFR2 | code-generation | tests/coverage/production-inventory.test.ts |
| NFR3 | code-generation | tests/integration/teacher-schedule-paging.test.tsx |
| NFR4 | code-generation | scripts/verification/privacy-allowlist.json |
| NFR5 | code-generation | package.json |

## Known gaps

- FR3.1: Firefox measurement figures were not captured (see `schedule-measurement.md`).
- FR2.4: the unit test uses a fake client; the real-database proof is the live QA run.
