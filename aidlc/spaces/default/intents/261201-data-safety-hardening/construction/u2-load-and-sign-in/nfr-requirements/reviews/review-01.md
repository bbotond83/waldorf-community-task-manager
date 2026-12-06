## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-05T11:05:34Z
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Major | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u2-load-and-sign-in/nfr-requirements/performance-requirements.md > NFR6.4; tech-stack-decisions.md > Sign-in deletion row | Both files say deletion uses the "existing" admin client with a 10-second limit per call. In `src/identity/admin-client.ts` every call, including `deleteUser`, uses the fixed `SERVICE_TIMEOUT_MS` (8000 ms, from `src/identity/service.ts`), and `AdminAccess.deleteUser(userId)` takes no timeout argument. The 10 s figure therefore matches nothing in the code and the design does not say whether the port changes. | Either state the limit as the existing 8 s, or record that `AdminAccess.deleteUser` gains a timeout option (and which tests cover it). Make NFR6.4, NFR6.9 and the tech-stack row agree. | New |
| R-02 | Major | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u2-load-and-sign-in/nfr-requirements/reliability-requirements.md > NFR6.10 | "Already gone counts as done" has no stated way to detect it. The existing client maps any 4xx, including a 404 for a missing user, to `{ok:false, kind:"rejected", status, code}`, and the failure kind recorded in NFR6.9 is only `unavailable` or `rejected`. Without a rule, an already-deleted user would stay pending as `rejected` forever, and retry would never succeed. | Add a requirement that a 404 (user not found) from `deleteUser` is treated as success, and add a test case for it. Say whether other 4xx answers count as `rejected` and stay pending. | New |
| R-03 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u2-load-and-sign-in/nfr-requirements/performance-requirements.md > NFR6.4; scalability-requirements.md > NFR6.7 | Deletions run one at a time after commit, each with its own time limit, but there is no limit on the whole action. A family of several members with the service hanging could keep the super admin's request open for several times the per-call limit. | Set a total time budget for the post-commit deletions, or state that the worst case (members x limit) is accepted for a few hundred parents. | New |
| R-04 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u2-load-and-sign-in/nfr-requirements/security-requirements.md > NFR5.1, NFR5.2 | "At least 32 random bytes" does not say how the key is written in the settings file (hex, base64 or raw text) or how "under 32 bytes" is measured. The key can silently differ between the load script and the app server. | State the encoding and the length check, with a test for each (missing, too short, wrong encoding). | New |
| R-05 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u2-load-and-sign-in/nfr-requirements/reliability-requirements.md > Recovery | A lost or replaced key silently turns off the do-not-reload protection for earlier deletions. The design only warns at replacement. Nothing asks for the key to be backed up, or for the load to fail loudly when blocked names exist but the key check value does not match. | Add a requirement for the owner to keep a copy of the key outside the repository. Confirm that a load with a different key is always refused (NFR5.3) and never treated as "no blocks". | New |
| R-06 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u2-load-and-sign-in/nfr-requirements/observability-requirements.md > NFR5.10 | The server error log is said to name only the erasure id. The existing admin client's error text and the `rejected` code are not checked for echoing the address or user id. | Add a test or review item that the logged failure holds only the erasure id, kind and status. | New |

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| Traceability check (by hand) | NFR1 to NFR6 all listed in traceability.json; every target ID (NFR1.1, NFR2.1, NFR3.1, NFR4.1, NFR5.1 to 5.10, NFR6.1 to 6.15) exists in one of the artifacts; IDs are unique across files | PASS |
| Code claims | `AdminAccess` and `deleteUser` exist; timeout is 8000 ms, not 10 s; 404 is mapped to `rejected` | Basis for the two Major findings |

### Summary

The requirements cover NFR1 to NFR6 with measurable targets, the traceability is complete, and the security and reliability design fits the functional design. Two Major findings (an invented 10 s limit that contradicts the existing client, and no way to detect "already gone" on deletion) are within the READY allowance but should be settled before Code Generation. The rest are Minor.
