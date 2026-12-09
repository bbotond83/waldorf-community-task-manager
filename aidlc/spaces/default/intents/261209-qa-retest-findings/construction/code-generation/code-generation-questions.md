# Code Generation Plan Approval

AI-DLC writes this file when it asks you to approve the plan. To answer here
instead of in chat, write your answer after `[Answer]:` and tell me in chat when you are done.

## Plan Approval

Approve the code plan?

- Builds: a mail test that waits for its own two emails, a QA reset that retires old queued mail, then a measured fix for the slow unfiltered teacher schedule, chosen by the owner
- Touches: `tests/independent/browser/pilots-duty.spec.ts`, `scripts/qa/cli.ts` (+ new `scripts/qa/*.test.ts`), later possibly `supabase/migrations/` after M085, `app/teacher/schedule`, `verification...
- Tests: about 6 new tests (regression for the mail wait, regression for the queue retirement, regression for the schedule fix), plus the existing suite kept green
- Scope: bugfix, zero-Unit, brownfield. Requirements: FR1-FR5, NFR1-NFR5 in `inception/requirements-analysis/requirements.md`.

Full plan: aidlc/spaces/default/intents/261209-qa-retest-findings/construction/code-generation/code-generation-plan.md
Test instructions: aidlc/spaces/default/intents/261209-qa-retest-findings/construction/code-generation/unit-test-instructions.md

[Approval Fingerprint]: sha256:v3:4c3b0b1ebfa843db209428a3b4d9ae711723023e4225ab078e57db950a034130
[Planned Source]: 346a99296b35c47065ddc10209fbcb4f6a0c93a86b019d03565afea65fbb44fa

- A. Approve Plan
- B. Request Changes
- C. I'll edit the files

[Answer]: A. Approve Plan
