# Project-Level Rules

> Project-specific specialisation and corrections. Loaded after `org.md` and
> `team.md` as strict-additive guidance; contradictions with broader policy
> are rejected. Populated by practices-discovery and the self-learning loop.
>
> Use sparingly: most teams don't need a project layer. Reach for it
> only when this specific project needs stable, durable guidance beyond the
> team practice (for example, package-specific release checks or an additional
> regression suite for a legacy component).

## Way of Working

<!-- Project-specific specialisation. Example: -->
<!-- This monorepo requires package-scoped branch names and a package owner -->
<!-- review in addition to the team's normal merge policy. -->

## Walking Skeleton

<!-- Project-specific specialisation. Example: -->
<!-- The walking skeleton must exercise the legacy service adapter as well -->
<!-- as the new service boundary. -->

## Testing Posture

<!-- Project-specific specialisation. -->

- ALWAYS treat current executable test and coverage results as authoritative when historical summaries contain stale counts (learned 2026-08-06) <!-- cid:build-and-test:c1 -->
- ALWAYS include security and performance instructions when explicit NFR or privacy risks require them, even under Standard strategy (learned 2026-08-06) <!-- cid:build-and-test:c2 -->
- ALWAYS report provisioned environment checks as outstanding evidence until they are executed against real integrations (learned 2026-08-06) <!-- cid:build-and-test:c3 -->
- ALWAYS block CI on high and critical dependency vulnerabilities (learned 2026-08-06) <!-- cid:ci-pipeline:c3 -->
- ALWAYS stop leftover app servers (pkill -f next-server) before a full npm run verify:local, because a leftover server on port 3100 can block the browser runs. (learned 2026-11-14) <!-- cid:261108-ovis-tabla-workflow:code-generation:32c4bcc6cc93abc2d3da4058217965f36a1f5a181f24e3b357b3a302eaa5d02e -->

- ALWAYS add every phone number or e-mail address used in a test to scripts/verification/privacy-allowlist.json, or the privacy scan fails the verification run. (learned 2026-11-14) <!-- cid:261108-ovis-tabla-workflow:code-generation:26ab28ca7937e98833227c851b205fbd62e7d72f01fa21e00ddea1d839ccfb82 -->

- ALWAYS check owner-review screenshots for error pages before sending them, because a wrong address in the screenshot script silently shows an error screen instead of the intended screen. (learned 2026-11-14) <!-- cid:261108-ovis-tabla-workflow:code-generation:be1fb7af972058101a51643f40419529287edf164d3f275b419eac82e0476c6a -->

- ALWAYS extend tests/database/identity-catalogue.test.ts (elevated-function list, policy-test list, scope-probe decisions) and src/data/notification-use-cases.test.ts when a new database function or table is added, or they fail on the new objects. (learned 2026-11-17) <!-- cid:261108-ovis-tabla-workflow:code-generation:8c0c296623456e1e5d281cc17df14c664633d7c0a80001079d3d9e9b18a425be -->

- ALWAYS check that every file listed in the test:* scripts exists after editing those lists, because node --test skips a mistyped path without failing. (learned 2026-11-26) <!-- cid:261108-ovis-tabla-workflow:code-generation:e00cf16766d90cce83db917f11f68f42fe9d77706a4732253529545548bb9218 -->

- ALWAYS set TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)" before the full check on the owner's Mac, because a long session TMPDIR likely stops the temporary test database from starting. (learned 2026-11-27) <!-- cid:261108-ovis-tabla-workflow:code-generation:be398eb2b757f0836d3b83ca2fef89642357219e5dc534bca4d2bc4aa84b81de -->

- ALWAYS run a unit's database tests only on separate worker copies unless the owner approves wiping the main (public) data, because an unfiltered test file can empty it. (learned 2026-11-27) <!-- cid:261108-ovis-tabla-workflow:code-generation:e4e7bbd5e48cfbab652a572465aed9a7d7381b1497daec43aa0930c3874d2c88 -->

- Speed checks must not depend on today's date: set up the dates they need in their own test data (learned 2026-11-28) <!-- cid:261108-ovis-tabla-workflow:code-generation:77dbe06d5d183ccf1349abd2a30a4e8b32bbf81c36f212b96acca216ac59919b -->

## Deployment

<!-- Project-specific specialisation. -->

- ALWAYS use the tested git SHA as artifact provenance while the repository contains domain modules without a deployable application bundle (learned 2026-08-06) <!-- cid:ci-pipeline:c1 -->
- NEVER publish a package artifact unless the project explicitly adopts package distribution (learned 2026-08-06) <!-- cid:ci-pipeline:c2 -->
- ALWAYS use Vercel immutable deployment promotion and prior-deployment rollback as the application release strategy (learned 2026-08-06) <!-- cid:deployment-pipeline:c1 -->
- NEVER create an executable deployment workflow before a deployable application and linked target project exist (learned 2026-08-06) <!-- cid:deployment-pipeline:c2 -->
- ALWAYS require manual production approval from development for the two-environment MVP (learned 2026-08-06) <!-- cid:deployment-pipeline:c3 -->
## Code Style

<!-- Project-specific specialisation. -->

## Tech Stack

<!-- Technology choices locked for this project. -->

## Decided

<!-- Decisions made in earlier stages that should not be re-asked. -->
<!-- Format: DECIDED: [decision] (Stage [slug], [date]) -->

## Scope Overrides

<!-- Custom scope rules for this project. -->

## Forbidden

<!-- Populated by practices-discovery affirmation gate. -->
<!-- Format: NEVER [behavior] (affirmed [date]) -->
<!-- Example: NEVER throw exceptions across service layer boundaries (affirmed 2026-05-17) -->

- NEVER enable executable deployment workflows before a deployable application and linked target project exist. (affirmed 2026-08-12)
- NEVER enable executable deployment workflows before a deployable application and linked target project exist. (affirmed 2026-11-04)

- NEVER put the real workbook, or any real person's name or contact details, in the repository. (affirmed 2026-11-08)

- NEVER use the anonymised workbook until the owner has checked the re-run anonymiser's output. (affirmed 2026-11-08)

- NEVER put real families' or real people's details on the hosted site during the test phase. (affirmed 2026-12-10)

- NEVER upgrade a hosting service to a paid plan during the test phase; accept the free-tier limits instead. (affirmed 2026-12-10)

- NEVER merge unfinished work to `main` once testers use the hosted site. (affirmed 2026-12-10)

## Mandated

<!-- Populated by practices-discovery affirmation gate. -->
<!-- Format: ALWAYS [behavior] (affirmed [date]) -->
<!-- Example: ALWAYS use Result<T,E> for fallible operations in service layer (affirmed 2026-05-17) -->
- ALWAYS keep each requirements-analysis answer directly attached to its corresponding question and retain a single current consolidated confirmation (learned 2026-08-04)
- ALWAYS express user stories as independently testable Given/When/Then slices with explicit authorization, privacy, and audit outcomes (learned 2026-08-05)
- ALWAYS represent privacy-sensitive or approval workflows with explicit detail-screen states, access boundaries, and recovery outcomes (learned 2026-08-05)
- ALWAYS document module data ownership, public contracts, and transactional/event boundaries before engineering handoff (learned 2026-08-05)
- ALWAYS keep dependency topology separate from economic delivery sequencing and make durable event dependencies explicit (learned 2026-08-05)
- ALWAYS use a walking skeleton to validate end-to-end boundaries before parallelizing independent delivery work (learned 2026-08-05)

- ALWAYS require green automated checks before merge. (affirmed 2026-08-12)
- ALWAYS run a gated first Bolt when the active scope enables a walking skeleton. (affirmed 2026-08-12)
- ALWAYS write tests in the same change as the code and add a regression test for every defect. (affirmed 2026-08-12)
- ALWAYS enforce at least 80% line, branch, and function coverage across all production source. (affirmed 2026-08-12)
- ALWAYS block delivery on failed type checking, tests, production build, start smoke, critical browser-flow checks, serious or critical accessibility violations in that flow, or high and critical dependency findings. (affirmed 2026-08-12)
- ALWAYS automatically deploy eligible changes to staging and require protected manual approval before immutable production promotion. (affirmed 2026-08-12)
- ALWAYS use Prettier and ESLint as blocking checks. (affirmed 2026-08-12)
- ALWAYS use English technical identifiers and Hungarian user-facing copy. (affirmed 2026-08-12)
- ALWAYS preserve module ports, injection, and colocated tests. (affirmed 2026-08-12)
- ALWAYS map expected application failures to explicit result states and unexpected infrastructure errors at the application boundary. (affirmed 2026-08-12)
- ALWAYS run CI secret scanning and SAST, with high and critical SAST findings blocking delivery. (affirmed 2026-08-12)
- ALWAYS pin CI actions to immutable revisions. (affirmed 2026-08-12)
None. (affirmed 2026-10-06)

- ALWAYS require green automated checks before merge. (affirmed 2026-11-04)

- ALWAYS run a gated first Bolt when the active scope enables a walking skeleton. (affirmed 2026-11-04)

- ALWAYS write tests in the same change as the code and add a regression test for every defect. (affirmed 2026-11-04)

- ALWAYS enforce at least 80% line, branch, and function coverage across all production source. (affirmed 2026-11-04)

- ALWAYS block delivery on failed type checking, tests, production build, start smoke, critical browser-flow checks, serious or critical accessibility violations in that flow, or high and critical dependency findings. (affirmed 2026-11-04)

- ALWAYS automatically deploy eligible changes to staging and require protected manual approval before immutable production promotion. (affirmed 2026-11-04)

- ALWAYS use Prettier and ESLint as blocking checks. (affirmed 2026-11-04)

- ALWAYS use English technical identifiers and Hungarian user-facing copy. (affirmed 2026-11-04)

- ALWAYS preserve module ports, injection, and colocated tests. (affirmed 2026-11-04)

- ALWAYS map expected application failures to explicit result states and unexpected infrastructure errors at the application boundary. (affirmed 2026-11-04)

- ALWAYS run CI secret scanning and SAST, with high and critical SAST findings blocking delivery. (affirmed 2026-11-04)

- ALWAYS pin CI actions to immutable revisions. (affirmed 2026-11-04)

- ALWAYS check app/globals.css with an automated style check. (affirmed 2026-11-04)

- ALWAYS apply the rule to deploy eligible changes to staging automatically only once a hosted site exists. (affirmed 2026-11-08)

- ALWAYS test each database rule against the fixed list (allowed, refused, out of reach, outdated screen, repeated click, two people at once). (affirmed 2026-11-08)

- ALWAYS design new screens in Stitch before building them and compare the built screen with that design in the owner's screenshot review. (affirmed 2026-11-08)

- ALWAYS run the one-off migration script's automatic checks only with an invented workbook, and use the owner-checked anonymised workbook only for trial runs on the owner's computer. (affirmed 2026-11-08)

- ALWAYS require the owner's GitHub approval before a release or its migrations reach the hosted site. (affirmed 2026-12-10)

- ALWAYS apply database migrations in the same approved release run, before the app deploy. (affirmed 2026-12-10)

## Corrections

<!-- Project-specific corrections from human feedback. -->
<!-- Format: NEVER/ALWAYS [behavior] (learned [date]) -->
- Reuse existing Code Generation artifacts when the recorded plan approval is explicit. (learned 2026-09-23) <!-- cid:code-generation:c1 -->
- Use the inline review fallback after two reviewer dispatch failures caused by an unsupported pinned model. (learned 2026-09-23) <!-- cid:code-generation:c2 -->
- The initial request authorizes a brownfield current-state investigation and a next-work plan (learned 2026-09-25) <!-- cid:260925-brownfield-roadmap:intent-capture:f2fed79211bd3f89e50f31181fac1973fa282c6c5aeeb8051e390b8d20ab1fba -->
- The approved intent keeps the product boundary open until reverse-engineering (learned 2026-09-25) <!-- cid:260925-brownfield-roadmap:scope-definition:91fc9d6dd5a95bcaad3b779b4f10be0e78f759f77d8276e9b7a00cdd26094bb5 -->
- ALWAYS capture the CodeKB source snapshot and publish the candidate using the same Git-access mode; reuse the exact snapshot store generation and source fingerprint for compare-and-swap publication. (learned 2026-09-29) <!-- cid:260925-brownfield-roadmap:reverse-engineering:3e4caaf567315f5e47f345882c623ba4cae38d4e0bb1ca20606d8c0348cfeba4 -->
- ALWAYS record all exact choices from one guided multi-question response in a single answer-log entry; do not submit one answer per question from the same user turn. (learned 2026-09-29) <!-- cid:260925-brownfield-roadmap:requirements-analysis:c10ea7bc5d18f30a38164573b329a8416aec91773ef434ae77ef659389e0a02c -->
- Keep Unit boundaries aligned with the owner's clarified outcomes, and resolve mismatches between requested parallelism and dependency prerequisites before generating the Unit graph. (learned 2026-09-29) <!-- cid:260925-brownfield-roadmap:units-generation:d6eb405ebfa3bba9f2361326cdcb49894127c80bce9985b192e187372ba51621 -->
- Human selected Retry with fix after unverified coverage/audit targets. Preserve the append-only loop-back ledger and replay Code Generation with fresh Plan Approval (learned 2026-10-01) <!-- cid:261001-local-startup-fix:build-and-test:21aacfd25e5ec4320e7b0a95376229a6b4595db9bf0bc33965e495dbe7eba1cf -->
- Key the requirement-to-unit map by functional requirement when a plan has no user stories, with an also-touches column for later units (learned 2026-10-12) <!-- cid:261012-real-backend-local:units-generation:382e81f03e0720f1c7c63200d0e9f815d9dc2b8a9660bc20ae5bf6ca27373cb1 -->
- When coarse XL units are chosen to limit construction rounds, split the largest unit by owning block in Functional Design (learned 2026-10-12) <!-- cid:261012-real-backend-local:units-generation:fc6df1e488571404b0291288bd9cbdc6cc1d22b2797da312c8afdd6d94abd383 -->
- The Supabase CLI local stack publishes ports on all interfaces; always have the start command verify that no non-loopback address answers and require an explicit acknowledgement flag, and treat the stack's well-known default keys as reachable from the network while it runs (learned 2026-10-12) <!-- cid:261012-real-backend-local:code-generation:1f344c7035e1c5e20342afcff4e20c88fbd901503f7c9133673cbabceb5439ae -->
- In a verification command, write export PATH=... before the && chain, because a leading PATH=... assignment applies only to the first command and later parts would run on the wrong Node version (learned 2026-10-12) <!-- cid:261012-real-backend-local:code-generation:381cbff5fad47f19462ab785735ce86ee8f3121cb7cdfeeb6e0f063dabf6adbc -->
- Keep no isCoordinator field on WorkingGroupMembership: the unrevoked group-admin grant is the single record, because ADR-010 keeps grants in Identity and a second copy could disagree. (learned 2026-11-10) <!-- cid:261108-ovis-tabla-workflow:functional-design:7ecc29ad8f42f661eebe4eae86d9135c370af5819bc25cc8e8700b8333904632 -->
- npm run verify:local needs the local settings loaded first: source .env.database.local and export APP_SESSION_SECRET, APP_PUBLIC_URL and SMTP_FROM, otherwise the build fails with an invalid APP_SESSION_SECRET error. (learned 2026-11-10) <!-- cid:261108-ovis-tabla-workflow:functional-design:b7c24f43b28a3d04c61ba3d31e5f45c81632cbe254e1cc1f2592e2c1a8b783c6 -->
- Once the Saturday of a weekend has begun, rota changes leave that weekend's picks alone. (learned 2026-11-17) <!-- cid:261108-ovis-tabla-workflow:code-generation:3bb983b7c1fc209681443c9585b24316f108de224c69d356818d5f11ffd76c60 -->
- NEVER add a row lock in a wrapper function just to check a family's standing, because it broke the timing of the existing lock tests; use a cheap guard that only checks when some family is not staying. (learned 2026-11-17) <!-- cid:261108-ovis-tabla-workflow:code-generation:2b2982ab0a4d97258a90c3103995e390bfeecfc732a8f3fbb9612a0355d4f3b0 -->
- ALWAYS have a new database function that records something about the calling parent call platform_idempotency_check before it checks the caller, because that shared entry takes the family's standing lock so a removal and the removed person's own action take turns (swap_respond is the one exemption). (learned 2026-11-26) <!-- cid:261108-ovis-tabla-workflow:code-generation:0fe2b91d934f24bcc109e50202c1612ee71de66ee8d3739b345558f8064652da -->
- Keep the sign-in public key server-only and treat it as a secret, so password guessing cannot skip the app's lockout by calling Supabase's sign-in address directly; prefer this over adding another rate-limit layer. (learned 2026-12-10) <!-- cid:261210-free-hosting:nfr-design:c6806dcf2433ab1bf31dfff853d9cd61c818f353854a790f51607ed2c6225589 -->
- Keep the 30-day last-use sign-out time in the signed session cookie rather than a database table, which would need new rules and the fixed must-have database tests. (learned 2026-12-10) <!-- cid:261210-free-hosting:nfr-design:71cb08a5d26d9b31cf84bb97299584d26dd51755c4788bf4323048acaf0cd61f -->
