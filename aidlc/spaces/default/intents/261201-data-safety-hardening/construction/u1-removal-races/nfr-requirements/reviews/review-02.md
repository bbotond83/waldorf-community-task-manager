## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-01T18:27:11Z
**Iteration:** 2
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Major | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/nfr-requirements/security-requirements.md > Threat considerations, "Delay by a refused caller" and NFR5.2 | Shared standing locks are taken before the caller is authorized (rules.md BR1.5). The security file accepts the delay but sets no limit on it, and NFR5.2 only tests the other-community case. Any signed-in caller in the same community can name a family and hold its shared lock, which makes a removal of that family wait for as long as the caller's transaction runs. The same caller can tell from its own wait that a removal of that family is in progress. NFR2.4 only says the number of named families "stays small" and has no test. The todo pull takes a list, and nothing here caps its length. | State a bound for this exposure. Either cap the named-family list per command with a refusal test, or set a lock wait limit with an expected outcome and test it. Add a within-community refused-caller test: the caller is refused for authorization and the removal is not delayed beyond the caller's own refusal. Record the timing signal as accepted or mitigated. | Resolved (reviewer) |
| R-02 | Major | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/nfr-requirements/performance-requirements.md > NFR6.3, NFR6.5 and reliability-requirements.md > NFR6.6 | No lock wait timeout is defined. NFR6.3 says a named command waits "until the removal commits or rolls back", and NFR6.5 bounds only the number of rounds, not the wait in each round. NFR6.6 lists "timed-out" as an outcome without saying what produces it. The removal waits for every shared holder, and each later shared request queues behind a waiting removal. A stuck or slow transaction could therefore block that family's own commands with no stated ceiling. The existing `40001` give-up test is cited as the guard, but the artifacts do not say what triggers it. | Add a target for the worst-case wait, in seconds, for both the command and the removal. Name the mechanism that ends it (an existing database setting or a new one) and the answer given. Add one forced test: a held shared lock against a removal, and a held removal against a command. If the existing setting already covers this, cite its name and value. | Resolved (reviewer) |
| R-03 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/nfr-requirements/performance-requirements.md > NFR6.2 | The 2-second target for a removal with 20 open requests has no baseline. The text says only "under 2 seconds with the wider lock set". It is unclear whether the target is looser or tighter than today's timing, and a slow test machine could make it fail by chance. | Record the current timing for the same fixture as a reference point. Say whether the 2 seconds is a hard ceiling or a margin over that baseline. | Resolved (reviewer) |
| R-04 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/nfr-requirements/observability-requirements.md > NFR3.4 and traceability.json | NFR3.4 (deadlock reproduction recorded before the fix) is placed under NFR3, which in requirements.md is the full-check and coverage requirement. It really belongs with NFR2. The traceability file also lists NFR1 as covered only by NFR1.1, although the other lists say each fixed-list case is turned into a test per command. | Say in traceability.json which new rows are unit-level additions, not copies of NFR1 to NFR6, or reword NFR3.4 as a process requirement of this unit. Keep the coverage map as it is otherwise. | Resolved (reviewer) |
| R-05 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/nfr-requirements/performance-requirements.md > NFR6.10 and NFR6.5 | The 5-second limit applies per lock wait. A removal with up to five stable-set rounds per step and several steps has no stated total ceiling, so the worst case is a multiple of 5 seconds. | State the intended total worst case, or say that only the per-wait limit is promised. | New |
| R-06 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/nfr-requirements/scalability-requirements.md > NFR2.2 and NFR2.3 | NFR2.2 says shared locks never block each other. In Postgres a shared advisory request queues behind a waiting exclusive request, so the claim holds only while no removal is waiting. Only the test is scoped that way. The order in which a command takes its several named-family locks is not stated. | Reword NFR2.2 to "while no removal is waiting". Require named-family locks to be taken in ascending id order so the multi-family case cannot cross. | New |
| R-07 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/nfr-requirements/security-requirements.md > NFR5.8 | A to-do pull with more than 50 claimant families is now refused. That is a behaviour change, while NFR6.8 says existing behaviour is unchanged. Whether a real community can reach 50 claimants is not shown. | Add a note that 50 is above any realistic claimant count, or record the refusal as a deliberate exception to NFR6.8. | New |

> R-01 Reviewer note: NFR5.7 bounds the hold by the 5-second limit and adds a same-community refused-caller test (teacher calling duty_reassign). NFR5.8 caps named families at 50, refused before any lock. The timing hint is recorded as accepted with reasons in the threat list.

> R-02 Reviewer note: NFR6.10 sets a 5-second lock wait limit on every changed function, names the mechanism (lock_timeout, function-level), the rollback and retry behaviour, and has two forced tests, one per direction. The tech-stack row agrees. Only a small residual is left, in the first new finding.

> R-03 Reviewer note: NFR6.2 now requires the same fixture to be run against current code first and the baseline recorded in the code generation notes, with 2 seconds as a stated hard ceiling.

> R-04 Reviewer note: The deadlock-reproduction requirement is now NFR2.5 in scalability-requirements.md and is cross-referenced from observability. NFR1.1 is listed in traceability.json and covers the six commands separately.

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| none listed | not run | The stage lists no validation tools. IDs NFR1 to NFR6 in traceability.json were checked by hand against the NFR rows and all resolve. |

### Summary

All four prior findings are fixed. Three Minor wording gaps remain, none blocking. A developer could build from these requirements.
