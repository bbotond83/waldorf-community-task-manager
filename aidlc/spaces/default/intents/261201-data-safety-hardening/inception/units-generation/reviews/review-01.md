## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-01T16:48:23Z
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Major | aidlc/spaces/default/intents/261201-data-safety-hardening/inception/units-generation/unit-of-work-dependency.md > Dependency Graph (U2 on U1) | The "never load a deleted family again" block (FR3), which must be merged before any real data is loaded, is inside U2, and U2 cannot start until all of U1 (size L, lock design still open) is done. "FR3 goes first" only puts it first within U2. The stated reason for the dependency is that both units redefine removal functions. That is plausible for erasure and restore (FR4, FR5), but nothing shows FR3 needs any U1 behaviour. FR3 changes permanent deletion and the spreadsheet load. If both change the same function, the one merged second can start from the first one's version, in either order. U2 also holds 19 of the 55 sub-requirements and already expects it may not fit one pull request. U3 then waits behind all of U2, including its two small leak fixes. | Choose one. (a) Make FR3 its own unit with no dependency on U1, noting that whichever merges second starts from the latest function definitions, and decide whether erasure and restore stay dependent on U1. Update the unit table, edge block, requirement map and traceability.json. (b) Keep the graph, and record that the owner accepts that the pre-real-data block waits for U1. | New |
| R-02 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/inception/units-generation/unit-of-work-dependency.md > Integration Points and Parallel Opportunities (U4 with U1 and U5) | U4 is declared independent. Its database helper limit on every write path (FR10.1) affects claim inserts in `checklist_add_task`, which U1 changes (FR1.5), and the claim update made by the checklist removal step (`checklists_removal_apply` in migration 20261073). Holding the limit when two people act at once may need a new lock, which would have to follow the team lock order (FR2.4, mapped only to U1). U5's claim tests (FR12.1 to FR12.3) can also finish before the guard exists. The note names only the first overlap and says nothing about what the later unit must re-check. | Add to U4's notes that any lock its guard takes follows the FR2.4 order. State that whichever of U1 and U4 merges second re-runs the other's checklist and two-at-once tests, and the same for U4 and U5's claim tests (or add the dependency). If U4 adds a lock, show U4 against FR2.4 in the "Also touches" column, which is empty on every row. | New |
| R-03 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/inception/units-generation/unit-of-work.md > U2 Boundary | U2's boundary lists the database, sign-in service, spreadsheet load and data protection admin page. U2 also owns the removal and restore screen texts (FR4.4), the refusal messages (FR4.5, FR5.8) and telling the super admin that an erasure failed after a removal (FR5.6). The removal and lifecycle screens appear only in U3's boundary, and U3 later rewrites those result messages (FR6, FR7). | Add the affected removal, restore and parent-entry screens to U2's boundary. Note that U3 must keep U2's erasure-failure notice and restore wording when it rewrites the removal result messages. | New |

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| Manual check of the dependency edge block | PASS | Five units, every referenced name is declared, no cycle or self-dependency. |
| Manual comparison of requirements, requirement map and traceability.json | PASS | All 55 functional sub-requirements are assigned, targets agree, and every unit has rows. The automatic checks were not run in this review. |

### Summary

The units can be built from: the graph has no cycle and every requirement is assigned. The main point to weigh before approving is that the block required before any real data is loaded has to wait for all of the lock-order work; the other two points are small clarifications about overlaps between units.
