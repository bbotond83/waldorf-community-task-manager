---
name: waldorf-qa
description: Prepare or coordinate independent quality testing of this Waldorf repository with Codex, TEA and the isolated QA stack. Use for independent QA setup, test planning or a requested QA campaign.
---

# Independent Waldorf QA

Read `verification/independent/CHARTER.md` and the matching part of `verification/independent/RUNBOOK.md` first. They define the source, authority, target boundaries and evidence policy.

## Start

1. Run `npm run qa:context`. Record the frozen application SHA and the selected intent record; never edit AI-DLC state, diaries, scopes or cursors to make room for QA.
2. Classify the request: preparation, planning, exploration, automation or evidence/review. Keep the requested scope. Installation/preparation authorizes readiness checks, not a full business campaign, product fixes, publication or deployment.
3. For execution, inspect `npm run qa:status`. Use only the dedicated QA commands. If preparation is requested, run `qa:test`, `qa:prepare`, `qa:smoke`, then `qa:evidence`; keep failures visible. `qa:stop` affects only QA and retains its data.
4. For domain/oracles, load `$waldorf-qa-domain`. For actual exploratory testing, load `$waldorf-qa-explore`. For reporting/review, load `$waldorf-qa-evidence`.
5. Reuse installed TEA capabilities directly: `$bmad-tea-test-design`, `$bmad-tea-test-review`, `$bmad-tea-trace`, `$bmad-tea-nfr`, `$bmad-tea-automate`. Their project customizations load the shared charter and disable automatic healing. Do not initialize a second development lifecycle or replace existing frameworks.

## Hand off

Report the actual target and outcome, what ran, defects or blockers, and remaining scope. A smoke success means the environment is ready. It never means the application passed independent business acceptance. Preserve the owner's final acceptance authority.
