# Code Generation Plan Approval

AI-DLC writes this file when it asks you to approve the plan. To answer here
instead of in chat, write your answer after `[Answer]:` and tell me in chat when you are done.

## Plan Approval

Approve the code plan for u1-removal-races?

- Builds: one new migration (the new named-family standing lock, status re-checks, the complete clean-up loops and the single lock order for removals) and the retry mapping for "lock not available".
- Touches: `supabase/migrations/20261079_removal_races_lock_order.sql`, `src/runtime/database/client.ts` and its test, three new database test files, the `test:database:directory` script, the shuffle...
- Tests: about 40 database tests (forced two-at-once, both orders, fixed list per rule, timing) plus 2 unit tests for the retry mapping; no screen changes.

Full plan: aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/code-generation/code-generation-plan.md
Test instructions: aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/code-generation/unit-test-instructions.md

[Approval Fingerprint]: sha256:v3:bfe5f32cecb4678695ac1d51c483c2f7ca2c1733d9d6344138eb06a5bb1d5477
[Planned Source]: d1777cecf179b9cb6c203eac356aea2dbc0525ef813a23cedbb8f4ede4f0e5f5

- A. Approve Plan
- B. Request Changes
- C. I'll edit the files

[Answer]: A. Approve Plan
