---
name: waldorf-qa-evidence
description: Audit independent Waldorf QA evidence and produce an honest readiness or acceptance recommendation, keeping environment smoke, business outcomes and unexecuted targets distinct.
---

# Waldorf QA evidence and review

Read `verification/independent/CHARTER.md`. Run `qa:context` to bind the record. Independently inspect raw reports and target provenance before relying on narrative summaries.

## Environment preparation

Run `npm run qa:evidence` only after a real `qa:smoke` run. It validates freshness and actual pass/failure/skip/flaky counts, runtime readiness and preservation of the developer resources. The generated `environment-preparation.json` explicitly says `businessCampaign: NOT_RUN`.

## Business QA

- Require source SHA/tree, harness/test revision or working-tree digest, lockfile hash, fixture/time/browser context and actual execution results. An old passing report cannot validate a new source or harness.
- Map risks and independent requirements to cases and their observed outcomes. Include failed, blocked, skipped and not-run cases, not just successes. Explain all claimed reuse or non-impact.
- Read each claimed defect's reproduction and expected-result authority. Distinguish reproduced/known/suspected issues and environment failures. Use TEA test review, trace and NFR skills as applicable; missing measurements remain concerns.
- Request a fresh review grounded in primary inputs and raw evidence for a business acceptance recommendation. Keep its unresolved challenges and the human's acceptance decision visible. A role label or model change alone does not supply independent evidence.
- Preserve the original failure when a test is legitimately repaired. Test repair, code repair and product acceptance are distinct events.

## Report

Lead with the result and its exact scope, then defects, evidence and uncovered targets. Environment readiness is not release readiness. Safari and hosted integrations remain unverified until run. Do not post issues, send messages, publish artifacts or deploy unless that external action was separately authorized.
