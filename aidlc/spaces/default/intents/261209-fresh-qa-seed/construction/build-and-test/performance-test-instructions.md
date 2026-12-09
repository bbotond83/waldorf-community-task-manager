# Performance Test Instructions: Fresh QA stack seed

**Collaborator:** aidlc-quality-agent

The only performance target is the seed time of the QA prepare step (NFR1).

## How to run

`npm run qa:prepare` on a clean stack prints `[qa] Seeded the large set in <n> ms`.

## Expected

At most 120 s, the repository's large-seed target (`SEED_TARGETS_MS.seedLarge` in `scripts/db/seed-support.ts`). The small seed's target is 60 s.

## Measured

About 1 s for the large set on the owner's computer (see `test-results.md`).

## Not covered

No load or latency testing: this change touches QA tooling only, not product code.
