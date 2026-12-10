# Code Generation Plan Approval

AI-DLC writes this file when it asks you to approve the plan. To answer here
instead of in chat, write your answer after `[Answer]:` and tell me in chat when you are done.

## Plan Approval

Approve the code plan?

- Builds: a database step that decides "locked or allowed" and reserves the attempt in one go, used by sign-in and the current-password check, replacing the Supabase password hook.
- Touches: one new migration (`supabase/migrations/20261086_app_side_lockout.sql`), `src/identity/` (sign-in, account-changes, reset, events, admin-client, one new shared helper), `supabase/config.to...
- Tests: about 20 tests, mostly real-database tests (10 simultaneous attempts, locked, expired lock, release, clear, out of reach) plus app tests with call lists per outcome and the new event line.

Full plan: aidlc/spaces/default/intents/261209-app-side-lockout/construction/code-generation/code-generation-plan.md
Test instructions: aidlc/spaces/default/intents/261209-app-side-lockout/construction/code-generation/unit-test-instructions.md

[Approval Fingerprint]: sha256:v3:9102357bdd472f6e6a53b2af5f8b338bd5648829b876da5a0b727a190794ee97
[Planned Source]: a4d2d8f33bd2b8dd0920d6a19c69078396fde34a3cedc8cea5b487deebc86650

- A. Approve Plan
- B. Request Changes
- C. I'll edit the files

[Answer]: A. Approve Plan
