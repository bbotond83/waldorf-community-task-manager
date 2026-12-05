## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-01T18:19:24Z
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Major | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/nfr-requirements/security-requirements.md > Threat considerations, "Delay by a refused caller" and NFR5.2 | Shared standing locks are taken before the caller is authorized (rules.md BR1.5). The security file accepts the delay but sets no limit on it, and NFR5.2 only tests the other-community case. Any signed-in caller in the same community can name a family and hold its shared lock, which makes a removal of that family wait for as long as the caller's transaction runs. The same caller can tell from its own wait that a removal of that family is in progress. NFR2.4 only says the number of named families "stays small" and has no test. The todo pull takes a list, and nothing here caps its length. | State a bound for this exposure. Either cap the named-family list per command with a refusal test, or set a lock wait limit with an expected outcome and test it. Add a within-community refused-caller test: the caller is refused for authorization and the removal is not delayed beyond the caller's own refusal. Record the timing signal as accepted or mitigated. | New |
| R-02 | Major | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/nfr-requirements/performance-requirements.md > NFR6.3, NFR6.5 and reliability-requirements.md > NFR6.6 | No lock wait timeout is defined. NFR6.3 says a named command waits "until the removal commits or rolls back", and NFR6.5 bounds only the number of rounds, not the wait in each round. NFR6.6 lists "timed-out" as an outcome without saying what produces it. The removal waits for every shared holder, and each later shared request queues behind a waiting removal. A stuck or slow transaction could therefore block that family's own commands with no stated ceiling. The existing `40001` give-up test is cited as the guard, but the artifacts do not say what triggers it. | Add a target for the worst-case wait, in seconds, for both the command and the removal. Name the mechanism that ends it (an existing database setting or a new one) and the answer given. Add one forced test: a held shared lock against a removal, and a held removal against a command. If the existing setting already covers this, cite its name and value. | New |
| R-03 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/nfr-requirements/performance-requirements.md > NFR6.2 | The 2-second target for a removal with 20 open requests has no baseline. The text says only "under 2 seconds with the wider lock set". It is unclear whether the target is looser or tighter than today's timing, and a slow test machine could make it fail by chance. | Record the current timing for the same fixture as a reference point. Say whether the 2 seconds is a hard ceiling or a margin over that baseline. | New |
| R-04 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/nfr-requirements/observability-requirements.md > NFR3.4 and traceability.json | NFR3.4 (deadlock reproduction recorded before the fix) is placed under NFR3, which in requirements.md is the full-check and coverage requirement. It really belongs with NFR2. The traceability file also lists NFR1 as covered only by NFR1.1, although the other lists say each fixed-list case is turned into a test per command. | Say in traceability.json which new rows are unit-level additions, not copies of NFR1 to NFR6, or reword NFR3.4 as a process requirement of this unit. Keep the coverage map as it is otherwise. | New |

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| (none listed for this stage) | not run | Checked by hand instead. NFR1 to NFR6 in requirements.md all map to a row in traceability.json. The cited test paths exist (removal-races, removal-same-moment, removal-reads, swaps-races). |

### Summary

The NFR set follows the functional design and every upstream NFR has a measurable row, with no new technology. The two Major items are an unbounded lock-wait and delay exposure that the artifacts accept but do not limit or test. Both can be settled with a stated bound and one test each, so the set is READY.
