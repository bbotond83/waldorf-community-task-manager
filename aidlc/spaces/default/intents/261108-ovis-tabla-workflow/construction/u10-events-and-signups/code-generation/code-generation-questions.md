# Code Generation Plan Approval

AI-DLC writes this file when it asks you to approve the plan. To answer here
instead of in chat, write your answer after `[Answer]:` and tell me in chat when you are done.

## Plan Approval

Approve the code plan for u10-events-and-signups?

- Builds: only the missing speed check (Steps 18 and 19): saving an event with its notices and cancelling an event with its open tasks each finish in under 2 seconds on the 30-family sample data. Ste...
- Touches: one new database speed test, the two lists that say which database tests run (`package.json`, `scripts/db/shuffled-tests.ts`) and this unit's records; no app code, database change or sampl...
- Tests: the new speed test, run on separate worker copies only, with no limit relaxed; the main local data is left alone

Full plan: aidlc/spaces/default/intents/261108-ovis-tabla-workflow/construction/u10-events-and-signups/code-generation/code-generation-plan.md
Test instructions: aidlc/spaces/default/intents/261108-ovis-tabla-workflow/construction/u10-events-and-signups/code-generation/unit-test-instructions.md

[Approval Fingerprint]: sha256:v3:72f1f6777aff8e877fd9a7e9021b170a29f060f7c84d06e8d35cb29b4d02fbe9
[Planned Source]: d53556dc3013d9cc5ea487809102ceec6288875972757ebabf5c15c728850fe2

- A. Approve Plan
- B. Request Changes
- C. I'll edit the files

[Answer]: A. Approve Plan
