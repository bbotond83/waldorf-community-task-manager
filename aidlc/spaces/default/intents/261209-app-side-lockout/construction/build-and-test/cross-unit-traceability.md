# Cross-Unit Traceability: app-side sign-in lockout

**Verdict: PASS.** `aidlc engine sensor-traceability --stage build-and-test` reports pass with no uncovered ID. This is a zero-Unit security patch, so the owning unit is the stage-level Code Generation (`code-generation`).

## Sources

`construction/code-generation/traceability.json` and `inception/requirements-analysis/requirements.md`.

## Coverage per ID

| ID | Covered | Owning stage | Target file |
|---|---|---|---|
| FR1.1, FR1.2, FR6.1 | yes | code-generation | supabase/migrations/20261086_app_side_lockout.sql |
| FR1.3, FR1.4, FR3.1, FR3.2 | yes | code-generation | src/identity/sign-in.ts |
| FR1.5 | yes | code-generation | src/identity/lockout.ts |
| FR1.6 | yes | code-generation | tests/database/identity-lockout.test.ts |
| FR2.1 | yes | code-generation | src/identity/account-changes.ts |
| FR2.2 | yes | code-generation | src/identity/account-changes.test.ts |
| FR2a.1 | yes | code-generation | src/identity/reset.ts |
| FR4.1 | yes | code-generation | supabase/migrations/20261086_app_side_lockout.sql |
| FR4.2, FR5.1 | yes | code-generation | supabase/config.toml |
| FR4.3 | yes | code-generation | tests/database/identity-password-rule.test.ts |
| NFR1.1, 1.2, 1.4, 1.6, 2.1, 4.3, 4.6 | yes | code-generation | supabase/migrations/20261086_app_side_lockout.sql |
| NFR1.3 | yes | code-generation | src/identity/admin-client.ts |
| NFR1.5, 2.6, 3.4 | yes | code-generation | src/identity/lockout.ts |
| NFR1.7 | yes | code-generation | supabase/migrations/20261087_lockout_followups.sql |
| NFR1.8, 3.2, 3.3 | yes | code-generation | src/identity/sign-in.ts |
| NFR1.9 | yes | code-generation | code-summary.md (residual risks) |
| NFR2.3, 2.4, 2.5 | yes | code-generation | src/identity/events.ts |
| NFR2.2 | yes | code-generation | scripts/verification/privacy-allowlist.json |
| NFR3.1, 3.6, 3.8, 4.4, 4.5 | yes | code-generation | tests/database/identity-lockout.test.ts |
| NFR3.5 | yes | code-generation | src/identity/account-changes.ts |
| NFR3.7 | yes | code-generation | src/identity/reset.ts |
| NFR3.9 | yes | code-generation | package.json |
| NFR3.10 | yes | code-generation | vitest.config.ts |
| NFR4.1 | yes | code-generation | src/identity/sign-in.test.ts |
| NFR4.2 | yes | code-generation | src/identity/account-changes.test.ts |

Parent IDs FR1 to FR6 and NFR1 to NFR4 are covered through their sub-IDs. Uncovered elements: none.
