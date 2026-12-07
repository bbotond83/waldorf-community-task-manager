# Independent QA setup — 2026-12-07

Status: **READY for independent testing**. Business campaign: **NOT_RUN**.

## Installed capabilities

- Four project-local skills: `waldorf-qa`, `waldorf-qa-domain`, `waldorf-qa-explore`, `waldorf-qa-evidence`.
- BMAD TEA 4.10.3 at `bd8a25f701103bd2e4804068477f20ce35aa2599`; BMAD core tooling 7.2.1 at `5b9138e610fb5f9d16e302b4be3f5f031f440864`.
- Playwright 1.62.1 planner and generator with the independent config and seeded-state contract; no healer.
- Upstream files and license notices preserved. `_bmad/skill-sources.json` pins every installed vendor file; guard tests reject edits and unexpected additions. Narrow privacy exceptions cover only public upstream manuals and the TEA knowledge catalog.
- Native BMAD setup reports `current: true`, no pending configuration questions or unmet requirements. Existing `DESIGN.md` is the established project design reference. `uv` has a managed Python 3.14 interpreter for the upstream scripts.

## Application and isolation

- Frozen application: `42a805a368bd9d1c0857cbdfec92c1b4a902d1ea`; source tree `fd0a949ea68272c74d1dd2fdb70733197fe088cf`.
- Dependency lock SHA-256: `cae087f30d1dd8ee46c18325dc4520c8f37f7e16e2bee75e23f86f89345a1a02`.
- Actual QA harness SHA-256: `a42edaf9d3cdc0c0ea766249645a4c2c2202f73c6d8b71f7cba4f9a4e2708a08` (covers working-tree files and directly imported shared helpers).
- A dedicated application export and normal `next build`, with its own `.next` output; source modules are unchanged.
- App: http://127.0.0.1:3200. QA API: 55321; database: 55322; mail catcher: 55324; SMTP: 55325.
- Actual Docker publications inspected: loopback only. A narrow Docker argument adapter supplies explicit 127.0.0.1 bindings for the pinned Supabase CLI.
- Named QA data volume: `supabase_db_waldorf-independent-qa`; developer data volume: `supabase_db_waldorf-community-task-manager`. No shared data volume.
- Fictitious small seed in the separate QA database's worker_1; no original workbook or developer data imported. Private runtime files are ignored by Git and restricted to the owner.
- Stop/reprepare verified. Existing developer container identities and environment-file hashes were preserved.

## Validation

- QA safety and provenance guards: 16 passed, 0 failed.
- Real browser preparation smoke: 6 passed, 0 failed, 0 skipped, 0 retries (Chromium, Firefox and mobile Chrome).
- `npm test`: passed (domain, scripts, and 92 delivery test files / 1452 delivery tests).
- `npm run test:coverage`: passed. Lines 92.42%, branches 87.11%, functions 93.33%; each exceeds the existing 80% floor.
- ESLint, TypeScript and Prettier checks: passed.
- Privacy, secret, SAST and no-deploy scans over tracked and proposed files: no findings.
- Fresh-context read-only skill review checked authority boundaries and counterexamples. Reports reject unrelated/stale results, changed harness dependencies, missing reports, skips and retries. The native planner's save destination is constrained by instructions; its tool supports any workspace-relative path.

The general `verify:local` database phases were not run on the developer stack: those can clear its public schema. No independent business acceptance, real-device Safari or hosted integration test is claimed.

## Next use

Start the next QA request with `$waldorf-qa`. Use `npm run qa:status` to inspect the prepared environment and `npm run qa:stop` to stop only QA. The initial proposed business charters are IQA-01 invitation/revocation, IQA-02 competing task claims and IQA-03 removal/restore/reload, in `verification/independent/CHARTER.md`.

Select a dedicated QA intent through AI-DLC before beginning a business campaign, then run `qa:context`. This setup record uses the currently selected completed intent as its artifact destination and does not reopen or advance its workflow.
