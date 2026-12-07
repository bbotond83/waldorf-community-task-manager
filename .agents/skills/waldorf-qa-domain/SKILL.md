---
name: waldorf-qa-domain
description: Build independent business oracles, role boundaries and a risk model for the Waldorf task manager before QA; challenge AI-DLC claims against independently sourced expectations.
---

# Waldorf domain and test oracles

Read `verification/independent/CHARTER.md`. Run `npm run qa:context` for the output directory and frozen source SHA. This skill plans and reads; it does not launch a test campaign or change product code.

## Establish the model

- Inventory primary domain inputs, owner-confirmed rules, observed behavior and build-side claims separately. Tag every source with origin, revision/hash, authority and confidence. AI-authored requirements or a running feature cannot establish their own correctness.
- Build the capability map for parent, kindergarten teacher, coordinator and super administrator; include signed-out, revoked, archived and cross-family/group cases. Reconstruct states, permission boundaries and data ownership from the frozen source, then verify the intended rules against primary inputs.
- For each high-risk workflow state what must always hold, who may act, which data may be exposed, and how repeated/stale/concurrent actions should behave. Cover SQL invariants as well as browser behavior.
- Compare that independent model with existing AI-DLC requirements, authorization matrices and tests. Label each discrepancy as a claim to investigate, a confirmed conflict or an unanswered business decision. Retain known issues as regression targets rather than assuming they remain present.
- Ask only decision-relevant questions. Continue independent mapping while answers are pending; do not generate a passing oracle for an unresolved critical rule.

## Deliver

Write `sources.json`, `domain-map.md`, `risks.md` and `oracle-gaps.md` under the bound QA record only when they materially help the requested work. Use stable IDs to link source → risk → scenario → expected effects. Feed this into TEA test design/trace. Keep product changes and business acceptance outside this skill.
